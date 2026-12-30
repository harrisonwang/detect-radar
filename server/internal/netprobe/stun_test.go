package netprobe

import (
	"bytes"
	"encoding/binary"
	"net"
	"net/netip"
	"testing"
	"time"
)

func buildTestSTUNRequest(txID [12]byte) []byte {
	req := make([]byte, 20)
	binary.BigEndian.PutUint16(req[0:2], stunBindingRequest)
	binary.BigEndian.PutUint16(req[2:4], 0)
	binary.BigEndian.PutUint32(req[4:8], stunMagicCookie)
	copy(req[8:20], txID[:])
	return req
}

func decodeXORMappedAddress(t *testing.T, resp []byte, txID [12]byte) (netip.Addr, uint16) {
	t.Helper()
	if len(resp) < 32 {
		t.Fatalf("response too short: %d", len(resp))
	}
	if got := binary.BigEndian.Uint16(resp[0:2]); got != stunBindingSuccessResponse {
		t.Fatalf("message type = 0x%04x, want 0x%04x", got, stunBindingSuccessResponse)
	}
	msgLen := int(binary.BigEndian.Uint16(resp[2:4]))
	if 20+msgLen != len(resp) {
		t.Fatalf("message length mismatch: header=%d total=%d", msgLen, len(resp))
	}
	if got := binary.BigEndian.Uint32(resp[4:8]); got != stunMagicCookie {
		t.Fatalf("magic cookie = 0x%08x, want 0x%08x", got, stunMagicCookie)
	}
	if !bytes.Equal(resp[8:20], txID[:]) {
		t.Fatalf("transaction id mismatch: got %x, want %x", resp[8:20], txID)
	}
	if attrType := binary.BigEndian.Uint16(resp[20:22]); attrType != stunAttrXORMappedAddress {
		t.Fatalf("attr type = 0x%04x, want 0x%04x", attrType, stunAttrXORMappedAddress)
	}
	attrLen := binary.BigEndian.Uint16(resp[22:24])
	if resp[24] != 0 {
		t.Fatalf("reserved byte = %d, want 0", resp[24])
	}
	port := binary.BigEndian.Uint16(resp[26:28]) ^ uint16(stunMagicCookie>>16)

	switch resp[25] {
	case stunFamilyIPv4:
		if attrLen != 8 || len(resp) != 32 {
			t.Fatalf("unexpected IPv4 attrLen=%d total=%d", attrLen, len(resp))
		}
		var ip4 [4]byte
		for i := 0; i < 4; i++ {
			ip4[i] = resp[28+i] ^ resp[4+i]
		}
		return netip.AddrFrom4(ip4), port
	case stunFamilyIPv6:
		if attrLen != 20 || len(resp) != 44 {
			t.Fatalf("unexpected IPv6 attrLen=%d total=%d", attrLen, len(resp))
		}
		var ip6 [16]byte
		for i := 0; i < 16; i++ {
			ip6[i] = resp[28+i] ^ resp[4+i]
		}
		return netip.AddrFrom16(ip6), port
	default:
		t.Fatalf("unexpected family: 0x%02x", resp[25])
		return netip.Addr{}, 0
	}
}

func TestSTUNService_IPv4BindingAndInvalidPackets(t *testing.T) {
	svc := NewSTUNService()
	if err := svc.Start("127.0.0.1:0"); err != nil {
		t.Fatalf("Start: %v", err)
	}
	defer svc.Stop()

	serverAddr := svc.Addr().(*net.UDPAddr)
	conn, err := net.DialUDP("udp4", nil, serverAddr)
	if err != nil {
		t.Fatalf("DialUDP: %v", err)
	}
	defer conn.Close()

	badPackets := [][]byte{
		{0x00, 0x01, 0x00},
		make([]byte, 20),
		func() []byte {
			p := buildTestSTUNRequest([12]byte{1, 2, 3})
			binary.BigEndian.PutUint16(p[0:2], 0x0002)
			return p
		}(),
		func() []byte {
			p := buildTestSTUNRequest([12]byte{4, 5, 6})
			binary.BigEndian.PutUint32(p[4:8], 0xDEADBEEF)
			return p
		}(),
		func() []byte {
			p := buildTestSTUNRequest([12]byte{7, 8, 9})
			binary.BigEndian.PutUint16(p[2:4], 2)
			return p
		}(),
		func() []byte {
			p := buildTestSTUNRequest([12]byte{10, 11, 12})
			binary.BigEndian.PutUint16(p[2:4], 16)
			return p
		}(),
	}
	buf := make([]byte, 128)
	for i, pkt := range badPackets {
		if _, err := conn.Write(pkt); err != nil {
			t.Fatalf("write bad packet %d: %v", i, err)
		}
	}
	_ = conn.SetReadDeadline(time.Now().Add(80 * time.Millisecond))
	if n, err := conn.Read(buf); err == nil {
		t.Fatalf("expected malformed packets to be ignored, got %d bytes", n)
	}

	txID := [12]byte{0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef, 0x10, 0x20, 0x30, 0x40}
	req := buildTestSTUNRequest(txID)
	if _, err := conn.Write(req); err != nil {
		t.Fatalf("write binding request: %v", err)
	}
	_ = conn.SetReadDeadline(time.Now().Add(2 * time.Second))
	n, err := conn.Read(buf)
	if err != nil {
		t.Fatalf("read binding response: %v", err)
	}

	gotIP, gotPort := decodeXORMappedAddress(t, buf[:n], txID)
	local := conn.LocalAddr().(*net.UDPAddr)
	wantIP, _ := netip.AddrFromSlice(local.IP)
	if gotIP != wantIP.Unmap() || int(gotPort) != local.Port {
		t.Fatalf("XOR-MAPPED-ADDRESS = %s:%d, want %s:%d", gotIP, gotPort, wantIP.Unmap(), local.Port)
	}

	svc.Stop()
	svc.Stop()
}

func TestSTUNService_IPv6Binding(t *testing.T) {
	svc := NewSTUNService()
	if err := svc.Start("[::1]:0"); err != nil {
		t.Skipf("IPv6 loopback unavailable: %v", err)
	}
	defer svc.Stop()

	serverAddr := svc.Addr().(*net.UDPAddr)
	conn, err := net.DialUDP("udp6", nil, serverAddr)
	if err != nil {
		t.Skipf("IPv6 UDP dial unavailable: %v", err)
	}
	defer conn.Close()

	txID := [12]byte{0xfe, 0xdc, 0xba, 0x98, 0x76, 0x54, 0x32, 0x10, 0xaa, 0xbb, 0xcc, 0xdd}
	req := buildTestSTUNRequest(txID)
	if _, err := conn.Write(req); err != nil {
		t.Fatalf("write IPv6 binding request: %v", err)
	}

	buf := make([]byte, 128)
	_ = conn.SetReadDeadline(time.Now().Add(2 * time.Second))
	n, err := conn.Read(buf)
	if err != nil {
		t.Fatalf("read IPv6 binding response: %v", err)
	}

	gotIP, gotPort := decodeXORMappedAddress(t, buf[:n], txID)
	local := conn.LocalAddr().(*net.UDPAddr)
	wantIP, _ := netip.AddrFromSlice(local.IP)
	if gotIP != wantIP.Unmap() || int(gotPort) != local.Port {
		t.Fatalf("IPv6 XOR-MAPPED-ADDRESS = %s:%d, want %s:%d", gotIP, gotPort, wantIP.Unmap(), local.Port)
	}
}

func TestWriteSTUNBindingResponse_UnmapsIPv4InIPv6(t *testing.T) {
	txID := [12]byte{1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12}
	req := buildTestSTUNRequest(txID)
	var out [44]byte
	v4InV6 := net.ParseIP("::ffff:203.0.113.42")
	resp := writeSTUNBindingResponse(out[:], req, &net.UDPAddr{IP: v4InV6, Port: 54321})
	gotIP, gotPort := decodeXORMappedAddress(t, resp, txID)
	if !gotIP.Is4() || gotIP.String() != "203.0.113.42" || gotPort != 54321 {
		t.Fatalf("unmapped v4-in-v6 = %s:%d, want 203.0.113.42:54321", gotIP, gotPort)
	}
}
