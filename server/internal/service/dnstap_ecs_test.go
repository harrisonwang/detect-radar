package service

import (
	"encoding/binary"
	"testing"
)

func buildTestDNSQueryWithECS(qname string, family uint16, srcPrefix uint8, addrBytes []byte) []byte {
	var msg []byte
	// 12-byte DNS header: 1 question, 1 additional (OPT)
	hdr := make([]byte, 12)
	binary.BigEndian.PutUint16(hdr[0:2], 0x1234)
	binary.BigEndian.PutUint16(hdr[4:6], 1)
	if family != 0 {
		binary.BigEndian.PutUint16(hdr[10:12], 1)
	}
	msg = append(msg, hdr...)

	// QNAME
	for _, label := range splitLabels(qname) {
		msg = append(msg, byte(len(label)))
		msg = append(msg, []byte(label)...)
	}
	msg = append(msg, 0)
	// QTYPE=A, QCLASS=IN
	msg = append(msg, 0, 1, 0, 1)

	if family != 0 {
		// OPT RR: root name (0), type 41, UDP payload 4096, ext rcode/flags 0
		var optData []byte
		optData = binary.BigEndian.AppendUint16(optData, family)
		optData = append(optData, srcPrefix, 0)
		optData = append(optData, addrBytes...)

		var rdata []byte
		rdata = binary.BigEndian.AppendUint16(rdata, 8) // EDNS0_SUBNET
		rdata = binary.BigEndian.AppendUint16(rdata, uint16(len(optData)))
		rdata = append(rdata, optData...)

		msg = append(msg, 0)                           // root
		msg = binary.BigEndian.AppendUint16(msg, 41)   // OPT
		msg = binary.BigEndian.AppendUint16(msg, 4096) // class/UDP size
		msg = binary.BigEndian.AppendUint32(msg, 0)    // TTL
		msg = binary.BigEndian.AppendUint16(msg, uint16(len(rdata)))
		msg = append(msg, rdata...)
	}
	return msg
}

func splitLabels(qname string) []string {
	var out []string
	start := 0
	for i := 0; i <= len(qname); i++ {
		if i == len(qname) || qname[i] == '.' {
			if i > start {
				out = append(out, qname[start:i])
			}
			start = i + 1
		}
	}
	return out
}

func TestExtractEDNSClientSubnet(t *testing.T) {
	t.Run("no OPT record", func(t *testing.T) {
		msg := buildTestDNSQueryWithECS("abc.dns.detectradar.com", 0, 0, nil)
		if got := extractEDNSClientSubnet(msg); got != "" {
			t.Fatalf("expected empty ECS, got %q", got)
		}
	})

	t.Run("public IPv4 /24", func(t *testing.T) {
		msg := buildTestDNSQueryWithECS("abc.dns.detectradar.com", 1, 24, []byte{101, 88, 12})
		if got := extractEDNSClientSubnet(msg); got != "101.88.12.0/24" {
			t.Fatalf("expected 101.88.12.0/24, got %q", got)
		}
	})

	t.Run("IPv4 /0 suppressed", func(t *testing.T) {
		msg := buildTestDNSQueryWithECS("abc.dns.detectradar.com", 1, 0, nil)
		if got := extractEDNSClientSubnet(msg); got != "" {
			t.Fatalf("expected empty ECS for /0, got %q", got)
		}
	})

	t.Run("private IPv4 ignored", func(t *testing.T) {
		msg := buildTestDNSQueryWithECS("abc.dns.detectradar.com", 1, 24, []byte{192, 168, 1})
		if got := extractEDNSClientSubnet(msg); got != "" {
			t.Fatalf("expected empty ECS for RFC1918, got %q", got)
		}
	})

	t.Run("CGNAT and Fake-IP benchmark ranges ignored", func(t *testing.T) {
		for _, tc := range [][]byte{{100, 64, 1}, {198, 18, 0}} {
			msg := buildTestDNSQueryWithECS("abc.dns.detectradar.com", 1, 24, tc)
			if got := extractEDNSClientSubnet(msg); got != "" {
				t.Fatalf("expected empty ECS for non-public %v, got %q", tc, got)
			}
		}
	})

	t.Run("truncated address bytes rejected", func(t *testing.T) {
		msg := buildTestDNSQueryWithECS("abc.dns.detectradar.com", 1, 24, []byte{1})
		if got := extractEDNSClientSubnet(msg); got != "" {
			t.Fatalf("expected empty ECS for truncated /24 with 1 byte, got %q", got)
		}
	})

	t.Run("public IPv6 /56", func(t *testing.T) {
		msg := buildTestDNSQueryWithECS("abc.dns.detectradar.com", 2, 56, []byte{0x24, 0x0e, 0x03, 0xb1, 0x12, 0x34, 0x56})
		if got := extractEDNSClientSubnet(msg); got != "240e:3b1:1234:5600::/56" {
			t.Fatalf("expected 240e:3b1:1234:5600::/56, got %q", got)
		}
	})

	t.Run("truncated packet safe", func(t *testing.T) {
		if got := extractEDNSClientSubnet([]byte{1, 2, 3}); got != "" {
			t.Fatalf("expected empty ECS, got %q", got)
		}
	})
}
