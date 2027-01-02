package connprobe

import (
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"net"
	"strings"
	"time"
)

const (
	etherTypeIPv4 = 0x0800
	etherTypeIPv6 = 0x86dd
)

var ErrNotTCP = errors.New("not a supported tcp packet")

func ParsePacket(frame []byte, ts int64, serverPort uint16) (Packet, error) {
	var p Packet
	p.Timestamp = timeFromUnixNano(ts)
	if len(frame) < 14 {
		return p, ErrNotTCP
	}
	etherType := uint32(binary.BigEndian.Uint16(frame[12:14]))
	offset := 14
	for i := 0; i < 2 && (etherType == 0x8100 || etherType == 0x88a8); i++ {
		if len(frame) < offset+4 {
			return p, ErrNotTCP
		}
		etherType = uint32(binary.BigEndian.Uint16(frame[offset+2 : offset+4]))
		offset += 4
	}

	var src, dst net.IP
	var next uint8
	var payloadLen int
	switch etherType {
	case etherTypeIPv4:
		p.IPVersion = 4
		if len(frame) < offset+20 || frame[offset]>>4 != 4 {
			return p, ErrNotTCP
		}
		ihl := int(frame[offset]&0x0f) * 4
		if ihl < 20 || len(frame) < offset+ihl {
			return p, ErrNotTCP
		}
		fragment := binary.BigEndian.Uint16(frame[offset+6 : offset+8])
		if fragment&0x3fff != 0 {
			return p, ErrNotTCP
		}
		total := int(binary.BigEndian.Uint16(frame[offset+2 : offset+4]))
		if total < ihl+20 {
			return p, ErrNotTCP
		}
		next = frame[offset+9]
		p.TTL = frame[offset+8]
		src = net.IP(append([]byte(nil), frame[offset+12:offset+16]...))
		dst = net.IP(append([]byte(nil), frame[offset+16:offset+20]...))
		payloadLen = total - ihl
		offset += ihl
	case etherTypeIPv6:
		p.IPVersion = 6
		if len(frame) < offset+40 || frame[offset]>>4 != 6 {
			return p, ErrNotTCP
		}
		payloadLen = int(binary.BigEndian.Uint16(frame[offset+4 : offset+6]))
		next = frame[offset+6]
		p.TTL = frame[offset+7]
		src = net.IP(append([]byte(nil), frame[offset+8:offset+24]...))
		dst = net.IP(append([]byte(nil), frame[offset+24:offset+40]...))
		offset += 40
		baseOffset := offset
		var err error
		next, offset, err = skipIPv6Extensions(frame, offset, next, payloadLen)
		if err != nil {
			return p, ErrNotTCP
		}
		payloadLen -= offset - baseOffset
	default:
		return p, ErrNotTCP
	}
	if next != 6 || len(frame) < offset+20 || payloadLen < 20 {
		return p, ErrNotTCP
	}

	srcPort := binary.BigEndian.Uint16(frame[offset : offset+2])
	dstPort := binary.BigEndian.Uint16(frame[offset+2 : offset+4])
	switch {
	case dstPort == serverPort && srcPort != serverPort:
		p.Direction = ClientToServer
		p.Tuple = Tuple{ClientIP: src.String(), ClientPort: srcPort, ServerIP: dst.String(), ServerPort: dstPort}
	case srcPort == serverPort && dstPort != serverPort:
		p.Direction = ServerToClient
		p.Tuple = Tuple{ClientIP: dst.String(), ClientPort: dstPort, ServerIP: src.String(), ServerPort: srcPort}
	default:
		return p, ErrNotTCP
	}
	p.Seq = binary.BigEndian.Uint32(frame[offset+4 : offset+8])
	p.Ack = binary.BigEndian.Uint32(frame[offset+8 : offset+12])
	headerLen := int(frame[offset+12]>>4) * 4
	if headerLen < 20 || headerLen > payloadLen || len(frame) < offset+headerLen {
		return p, ErrNotTCP
	}
	p.Window = binary.BigEndian.Uint16(frame[offset+14 : offset+16])
	flags := frame[offset+13]
	p.FIN = flags&0x01 != 0
	p.SYN = flags&0x02 != 0
	p.RST = flags&0x04 != 0
	p.ACK = flags&0x10 != 0
	p.PayloadLen = payloadLen - headerLen
	payloadStart := offset + headerLen
	payloadEnd := offset + payloadLen
	if payloadEnd > len(frame) {
		payloadEnd = len(frame)
	}
	p.Payload = frame[payloadStart:payloadEnd]
	classifyTLSHello(&p)
	p.Options = parseTCPOptions(frame[offset+20 : offset+headerLen])
	return p, nil
}

var helloRetryRandom = []byte{
	0xcf, 0x21, 0xad, 0x74, 0xe5, 0x9a, 0x61, 0x11,
	0xbe, 0x1d, 0x8c, 0x02, 0x1e, 0x65, 0xb8, 0x91,
	0xc2, 0xa2, 0x11, 0x16, 0x7a, 0xbb, 0x8c, 0x5e,
	0x07, 0x9e, 0x09, 0xe2, 0xc8, 0xa8, 0x33, 0x9c,
}

func classifyTLSHello(p *Packet) {
	if len(p.Payload) < 6 || p.Payload[0] != 22 || p.Payload[1] != 3 {
		return
	}
	p.TLSClientHello = p.Payload[5] == 1
	p.TLSServerHello = p.Payload[5] == 2
	if p.TLSServerHello && len(p.Payload) >= 43 && bytes.Equal(p.Payload[11:43], helloRetryRandom) {
		p.HelloRetryRequest = true
	}
}

func skipIPv6Extensions(frame []byte, offset int, next uint8, payloadLen int) (uint8, int, error) {
	remaining := payloadLen
	for {
		switch next {
		case 0, 43, 60:
			if len(frame) < offset+2 || remaining < 2 {
				return 0, 0, ErrNotTCP
			}
			length := (int(frame[offset+1]) + 1) * 8
			if length < 8 || length > remaining || len(frame) < offset+length {
				return 0, 0, ErrNotTCP
			}
			next = frame[offset]
			offset += length
			remaining -= length
		case 44:
			return 0, 0, ErrNotTCP
		case 51:
			if len(frame) < offset+2 || remaining < 2 {
				return 0, 0, ErrNotTCP
			}
			length := (int(frame[offset+1]) + 2) * 4
			if length < 8 || length > remaining || len(frame) < offset+length {
				return 0, 0, ErrNotTCP
			}
			next = frame[offset]
			offset += length
			remaining -= length
		default:
			return next, offset, nil
		}
	}
}

func parseTCPOptions(raw []byte) []TCPOption {
	options := make([]TCPOption, 0, 6)
	for len(raw) > 0 {
		kind := raw[0]
		if kind == 0 {
			break
		}
		if kind == 1 {
			options = append(options, TCPOption{Kind: kind})
			raw = raw[1:]
			continue
		}
		if len(raw) < 2 || raw[1] < 2 || int(raw[1]) > len(raw) {
			break
		}
		length := int(raw[1])
		option := TCPOption{Kind: kind}
		if kind == 2 && length == 4 {
			option.MSS = binary.BigEndian.Uint16(raw[2:4])
			option.HasMSS = true
		}
		if kind == 3 && length == 3 {
			option.WScale = raw[2]
			option.HasWScale = true
		}
		options = append(options, option)
		raw = raw[length:]
	}
	return options
}

func timeFromUnixNano(ns int64) (t time.Time) {
	return time.Unix(0, ns).UTC()
}

func formatOUI(iid []byte) string {
	if len(iid) != 8 {
		return ""
	}
	oui := []byte{iid[0] ^ 0x02, iid[1], iid[2]}
	return fmt.Sprintf("%02x:%02x:%02x", oui[0], oui[1], oui[2])
}

func ClassifyIID(ipString string) (string, string) {
	ip := net.ParseIP(strings.TrimSpace(ipString))
	if ip == nil || ip.To4() != nil {
		return "not_applicable", ""
	}
	ip = ip.To16()
	iid := ip[8:16]
	if iid[3] == 0xff && iid[4] == 0xfe {
		oui := formatOUI(iid)
		switch oui {
		case "52:54:00", "00:50:56", "00:0c:29", "00:16:3e", "00:15:5d", "08:00:27", "00:1c:42":
			return "eui64_virtual", oui
		default:
			return "eui64", oui
		}
	}
	allZero := true
	for _, b := range iid {
		if b != 0 {
			allZero = false
			break
		}
	}
	if allZero {
		return "unspecified", ""
	}
	lowEntropy := true
	for _, b := range iid[:6] {
		if b != 0 {
			lowEntropy = false
			break
		}
	}
	if lowEntropy {
		return "low_entropy", ""
	}
	embeddedV4 := true
	for _, b := range iid[:4] {
		if b != 0 {
			embeddedV4 = false
			break
		}
	}
	if embeddedV4 {
		return "embedded_ipv4", ""
	}
	return "random_or_stable_privacy", ""
}
