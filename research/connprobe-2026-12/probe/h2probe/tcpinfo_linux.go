//go:build linux

package h2probe

import (
	"net"
	"time"

	"golang.org/x/sys/unix"
)

func readTCPSnapshot(conn *net.TCPConn) (*TCPSnapshot, error) {
	raw, err := conn.SyscallConn()
	if err != nil {
		return nil, err
	}
	var info *unix.TCPInfo
	var socketErr error
	if err := raw.Control(func(fd uintptr) {
		info, socketErr = unix.GetsockoptTCPInfo(int(fd), unix.IPPROTO_TCP, unix.TCP_INFO)
	}); err != nil {
		return nil, err
	}
	if socketErr != nil {
		return nil, socketErr
	}
	return &TCPSnapshot{
		CapturedAt:          time.Now().UTC(),
		RTTMicros:           info.Rtt,
		RTTVarMicros:        info.Rttvar,
		MinRTTMicros:        info.Min_rtt,
		TotalRetrans:        info.Total_retrans,
		CAState:             info.Ca_state,
		PMTU:                info.Pmtu,
		SendMSS:             info.Snd_mss,
		DeliveryRateBytesPS: info.Delivery_rate,
		BytesReceived:       info.Bytes_received,
	}, nil
}
