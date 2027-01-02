//go:build linux

package connprobe

import (
	"encoding/binary"
	"errors"
	"fmt"
	"net"
	"sync"
	"time"

	"golang.org/x/net/bpf"
	"golang.org/x/sys/unix"
)

type Capture struct {
	fd         int
	serverPort uint16
	frame      []byte
	oob        []byte
	closeOnce  sync.Once
}

type CaptureStats struct {
	Packets uint64
	Drops   uint64
}

func NewCapture(interfaceName string, serverPort uint16, snapLen, bufferBytes int) (*Capture, error) {
	if serverPort == 0 {
		return nil, fmt.Errorf("server port must be positive")
	}
	iface, err := net.InterfaceByName(interfaceName)
	if err != nil {
		return nil, err
	}
	if snapLen < 128 {
		snapLen = 128
	}
	protocol := htons(unix.ETH_P_ALL)
	fd, err := unix.Socket(unix.AF_PACKET, unix.SOCK_RAW|unix.SOCK_CLOEXEC, int(protocol))
	if err != nil {
		return nil, fmt.Errorf("open AF_PACKET socket: %w", err)
	}
	c := &Capture{fd: fd, serverPort: serverPort, frame: make([]byte, snapLen), oob: make([]byte, 256)}
	failed := true
	defer func() {
		if failed {
			_ = unix.Close(fd)
		}
	}()
	if err = unix.Bind(fd, &unix.SockaddrLinklayer{Protocol: protocol, Ifindex: iface.Index}); err != nil {
		return nil, fmt.Errorf("bind interface %s: %w", interfaceName, err)
	}
	if bufferBytes > 0 {
		if err = unix.SetsockoptInt(fd, unix.SOL_SOCKET, unix.SO_RCVBUF, bufferBytes); err != nil {
			return nil, err
		}
	}
	if err = unix.SetsockoptInt(fd, unix.SOL_SOCKET, unix.SO_TIMESTAMPNS, 1); err != nil {
		return nil, err
	}
	if err = unix.SetsockoptTimeval(fd, unix.SOL_SOCKET, unix.SO_RCVTIMEO, &unix.Timeval{Sec: 1}); err != nil {
		return nil, err
	}
	instructions, err := buildTCPPortFilter(serverPort)
	if err != nil {
		return nil, err
	}
	raw, err := bpf.Assemble(instructions)
	if err != nil {
		return nil, err
	}
	filters := make([]unix.SockFilter, len(raw))
	for i, instruction := range raw {
		filters[i] = unix.SockFilter{Code: instruction.Op, Jt: instruction.Jt, Jf: instruction.Jf, K: instruction.K}
	}
	program := &unix.SockFprog{Len: uint16(len(filters)), Filter: &filters[0]}
	if err = unix.SetsockoptSockFprog(fd, unix.SOL_SOCKET, unix.SO_ATTACH_FILTER, program); err != nil {
		return nil, fmt.Errorf("attach tcp port filter: %w", err)
	}
	failed = false
	return c, nil
}

func (c *Capture) Read() (Packet, error) {
	n, oobn, _, _, err := unix.Recvmsg(c.fd, c.frame, c.oob, 0)
	if err != nil {
		return Packet{}, err
	}
	ts := time.Now().UnixNano()
	if kernelTS, ok := parseTimestamp(c.oob[:oobn]); ok {
		ts = kernelTS
	}
	return ParsePacket(c.frame[:n], ts, c.serverPort)
}

func (c *Capture) Stats() (CaptureStats, error) {
	stats, err := unix.GetsockoptTpacketStats(c.fd, unix.SOL_PACKET, unix.PACKET_STATISTICS)
	if err != nil {
		return CaptureStats{}, err
	}
	return CaptureStats{Packets: uint64(stats.Packets), Drops: uint64(stats.Drops)}, nil
}

func (c *Capture) Close() error {
	var err error
	c.closeOnce.Do(func() {
		err = unix.Close(c.fd)
	})
	return err
}

func htons(value int) uint16 {
	return uint16(value>>8) | uint16(value<<8)
}

func parseTimestamp(oob []byte) (int64, bool) {
	messages, err := unix.ParseSocketControlMessage(oob)
	if err != nil {
		return 0, false
	}
	for _, message := range messages {
		if message.Header.Level != unix.SOL_SOCKET || message.Header.Type != unix.SO_TIMESTAMPNS || len(message.Data) < 16 {
			continue
		}
		sec := int64(binary.NativeEndian.Uint64(message.Data[0:8]))
		nsec := int64(binary.NativeEndian.Uint64(message.Data[8:16]))
		if nsec < 0 || nsec >= int64(time.Second) {
			return 0, false
		}
		return sec*int64(time.Second) + nsec, true
	}
	return 0, false
}

func IsCaptureTimeout(err error) bool {
	return errors.Is(err, unix.EAGAIN) || errors.Is(err, unix.EWOULDBLOCK) || errors.Is(err, unix.EINTR)
}
