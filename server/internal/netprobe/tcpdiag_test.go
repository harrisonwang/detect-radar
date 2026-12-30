package netprobe

import (
	"encoding/binary"
	"net"
	"testing"
)

func TestParseTCPTupleHeaders(t *testing.T) {
	tuple, ok := ParseTCPTupleHeaders("111.23.174.118", "59697", "104.194.84.113", "443")
	if !ok {
		t.Fatal("expected valid IPv4 tuple")
	}
	if tuple.ClientIP != "111.23.174.118" || tuple.ClientPort != 59697 || tuple.ServerIP != "104.194.84.113" || tuple.ServerPort != 443 {
		t.Fatalf("unexpected tuple: %+v", tuple)
	}

	mapped, ok := ParseTCPTupleHeaders("::ffff:111.23.174.118", "59697", "104.194.84.113", "443")
	if !ok || mapped.ClientIP != "111.23.174.118" {
		t.Fatalf("expected IPv4-mapped IPv6 canonicalization, got (%+v, %v)", mapped, ok)
	}

	v6, ok := ParseTCPTupleHeaders("2403:71c0:2000:118b::a", "51234", "2607:8700:5501:bc06::2", "443")
	if !ok || v6.ClientIP != "2403:71c0:2000:118b::a" || v6.ServerIP != "2607:8700:5501:bc06::2" {
		t.Fatalf("expected valid IPv6 tuple, got (%+v, %v)", v6, ok)
	}

	badCases := [][4]string{
		{"", "59697", "104.194.84.113", "443"},
		{"not-an-ip", "59697", "104.194.84.113", "443"},
		{"111.23.174.118", "0", "104.194.84.113", "443"},
		{"111.23.174.118", "65536", "104.194.84.113", "443"},
		{"111.23.174.118", "abc", "104.194.84.113", "443"},
		{"111.23.174.118", "59697", "2403:71c0:2000:118b::a", "443"},
	}
	for _, tc := range badCases {
		if _, ok := ParseTCPTupleHeaders(tc[0], tc[1], tc[2], tc[3]); ok {
			t.Fatalf("expected invalid tuple for %v", tc)
		}
	}
}

func TestBuildSockDiagRequest(t *testing.T) {
	req4, ver, err := BuildSockDiagRequest(TCPTuple{
		ClientIP:   "144.34.228.39",
		ClientPort: 58710,
		ServerIP:   "104.194.84.113",
		ServerPort: 443,
	})
	if err != nil {
		t.Fatalf("v4 BuildSockDiagRequest error: %v", err)
	}
	if ver != 4 || len(req4) != 72 {
		t.Fatalf("got ver=%d len=%d, want 4/72", ver, len(req4))
	}
	if binary.LittleEndian.Uint32(req4[0:4]) != 72 || binary.LittleEndian.Uint16(req4[4:6]) != sockDiagByFamily || binary.LittleEndian.Uint16(req4[6:8]) != nlmFRequest {
		t.Fatalf("unexpected nlmsghdr: %x", req4[0:16])
	}
	if req4[16] != afInet || req4[17] != ipProtoTCP || req4[18] != inetDiagInfoExt {
		t.Fatalf("unexpected inet_diag_req_v2 header: %x", req4[16:20])
	}
	if binary.BigEndian.Uint16(req4[24:26]) != 443 || binary.BigEndian.Uint16(req4[26:28]) != 58710 {
		t.Fatalf("ports must be big-endian: sport=%x dport=%x", req4[24:26], req4[26:28])
	}
	if !net.IP(req4[28:32]).Equal(net.ParseIP("104.194.84.113")) || !net.IP(req4[44:48]).Equal(net.ParseIP("144.34.228.39")) {
		t.Fatalf("unexpected src/dst IP bytes")
	}
	for i := 64; i < 72; i++ {
		if req4[i] != 0xff {
			t.Fatalf("expected INET_DIAG_NOCOOKIE at offset %d", i)
		}
	}

	req6, ver6, err := BuildSockDiagRequest(TCPTuple{
		ClientIP:   "2403:71c0:2000:118b::a",
		ClientPort: 50000,
		ServerIP:   "2607:8700:5501:bc06::2",
		ServerPort: 443,
	})
	if err != nil || ver6 != 6 || req6[16] != afInet6 {
		t.Fatalf("v6 BuildSockDiagRequest got ver=%d family=%d err=%v", ver6, req6[16], err)
	}
}

func makeTestTCPInfo(sndMSS int, ts bool, peerWS, srvWS uint8, pmtu, advmss int) []byte {
	info := make([]byte, 96)
	if ts {
		info[5] |= 1
	}
	info[6] = (peerWS & 0x0f) | ((srvWS & 0x0f) << 4)
	binary.LittleEndian.PutUint32(info[16:20], uint32(sndMSS))
	if pmtu > 0 {
		binary.LittleEndian.PutUint32(info[60:64], uint32(pmtu))
	}
	if advmss > 0 {
		binary.LittleEndian.PutUint32(info[84:88], uint32(advmss))
	}
	return info
}

func TestDecodeTCPInfo(t *testing.T) {
	cases := []struct {
		name       string
		sndMSS     int
		ts         bool
		peerWS     uint8
		ipVer      int
		pmtu       int
		advmss     int
		wantMSS    int
		wantMTU    int
		wantPMTU   int
		wantAdvmss int
		wantOK     bool
	}{
		{"v4_ethernet_ts", 1448, true, 6, 4, 1500, 1460, 1460, 1500, 1500, 1460, true},
		{"v4_pppoe_ts", 1440, true, 7, 4, 1492, 1460, 1452, 1492, 1492, 1460, true},
		{"v4_wireguard_ts", 1368, true, 7, 4, 1420, 1408, 1380, 1420, 1420, 1408, true},
		{"v4_pppoe_no_ts", 1452, false, 6, 4, 1492, 1460, 1452, 1492, 1492, 1460, true},
		{"v6_ethernet_ts", 1428, true, 7, 6, 1500, 1440, 1440, 1500, 1500, 1440, true},
		{"v6_pppoe_ts", 1420, true, 7, 6, 1492, 1440, 1432, 1492, 1492, 1440, true},
		{"implausible_pmtu_advmss_cleared", 1448, true, 6, 4, 128, 30000, 1460, 1500, 0, 0, true},
		{"loopback_rejected", 32768, true, 7, 4, 0, 0, 0, 0, 0, 0, false},
		{"tiny_rejected", 400, false, 7, 4, 0, 0, 0, 0, 0, 0, false},
		{"bad_ip_ver", 1448, true, 6, 5, 0, 0, 0, 0, 0, 0, false},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			meta, ok := DecodeTCPInfo(makeTestTCPInfo(tc.sndMSS, tc.ts, tc.peerWS, 7, tc.pmtu, tc.advmss), tc.ipVer)
			if ok != tc.wantOK {
				t.Fatalf("ok = %v, want %v", ok, tc.wantOK)
			}
			if !ok {
				return
			}
			if meta.PeerMSS != tc.wantMSS || meta.EstMTU != tc.wantMTU || meta.PMTU != tc.wantPMTU || meta.Advmss != tc.wantAdvmss || meta.PeerWScale != int(tc.peerWS) || meta.Timestamps != tc.ts {
				t.Fatalf("unexpected meta: %+v", meta)
			}
		})
	}
}

func TestApplyServerMTU(t *testing.T) {
	cases := []struct {
		name        string
		estMTU      int
		pmtu        int
		ifaceMTU    int
		wantServer  int
		wantClamped bool
	}{
		{"gcp_1460_clamped_ethernet_or_pppoe", 1460, 1460, 1460, 1460, true},
		{"gcp_1460_clamped_minor_slack", 1456, 1460, 1460, 1460, true},
		{"gcp_1460_real_wireguard_not_clamped", 1420, 1420, 1460, 1460, false},
		{"gcp_1460_cellular_v6_not_clamped", 1372, 1460, 1460, 1460, false},
		{"eth_1500_remote_pmtud_1420_not_clamped", 1420, 1420, 1500, 1500, false},
		{"eth_1500_pppoe_not_clamped", 1492, 1492, 1500, 1500, false},
		{"iface_missing_falls_back_to_pmtu", 1460, 1460, 0, 1460, true},
		{"iface_and_pmtu_missing_noop", 1460, 0, 0, 0, false},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			meta := TCPConnMeta{PeerMSS: tc.estMTU - 40, EstMTU: tc.estMTU, PMTU: tc.pmtu}
			ApplyServerMTU(&meta, tc.ifaceMTU)
			if meta.ServerMTU != tc.wantServer || meta.MTUClamped != tc.wantClamped {
				t.Fatalf("got (ServerMTU=%d, MTUClamped=%v), want (%d, %v)", meta.ServerMTU, meta.MTUClamped, tc.wantServer, tc.wantClamped)
			}
		})
	}
}

func TestParseSockDiagReply(t *testing.T) {
	info := makeTestTCPInfo(1368, true, 7, 7, 1420, 1408)

	// Add a 4-byte aligned dummy attr before INET_DIAG_INFO to verify attribute traversal.
	dummyAttrLen := 6 // padded step = 8
	infoAttrLen := 4 + len(info)
	totalLen := 88 + 8 + infoAttrLen
	reply := make([]byte, totalLen)
	binary.LittleEndian.PutUint32(reply[0:4], uint32(totalLen))
	binary.LittleEndian.PutUint16(reply[4:6], sockDiagByFamily)
	reply[16+1] = 1 // TCP_ESTABLISHED

	off := 88
	binary.LittleEndian.PutUint16(reply[off:off+2], uint16(dummyAttrLen))
	binary.LittleEndian.PutUint16(reply[off+2:off+4], 1)
	off += 8
	binary.LittleEndian.PutUint16(reply[off:off+2], uint16(infoAttrLen))
	binary.LittleEndian.PutUint16(reply[off+2:off+4], inetDiagInfoAttr)
	copy(reply[off+4:], info)

	meta, err := ParseSockDiagReply(reply, 4)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if meta.PeerMSS != 1380 || meta.EstMTU != 1420 || meta.PeerWScale != 7 {
		t.Fatalf("unexpected reply meta: %+v", meta)
	}

	errReply := make([]byte, 20)
	binary.LittleEndian.PutUint32(errReply[0:4], 20)
	binary.LittleEndian.PutUint16(errReply[4:6], nlmsgTypeError)
	binary.LittleEndian.PutUint32(errReply[16:20], uint32(-2&0xffffffff)) // -ENOENT
	if _, err := ParseSockDiagReply(errReply, 4); err == nil {
		t.Fatal("expected error for NLMSG_ERROR")
	}

	if _, err := ParseSockDiagReply(reply[:40], 4); err == nil {
		t.Fatal("expected error for truncated reply")
	}
}

func TestInspectTCPConnection_UsesHook(t *testing.T) {
	orig := lookupTCPConnMeta
	t.Cleanup(func() { lookupTCPConnMeta = orig })

	var gotTuple TCPTuple
	lookupTCPConnMeta = func(tuple TCPTuple) (TCPConnMeta, bool) {
		gotTuple = tuple
		return TCPConnMeta{PeerMSS: 1452, EstMTU: 1492, IPVersion: 4, SndMSS: 1440, Timestamps: true, PeerWScale: 6}, true
	}

	meta, ok := InspectTCPConnection("::ffff:111.23.174.118", "59697", "104.194.84.113", "443")
	if !ok {
		t.Fatal("expected InspectTCPConnection ok")
	}
	if gotTuple.ClientIP != "111.23.174.118" || gotTuple.ClientPort != 59697 || gotTuple.ServerPort != 443 {
		t.Fatalf("unexpected tuple passed to lookup: %+v", gotTuple)
	}
	if meta.EstMTU != 1492 || meta.PeerMSS != 1452 {
		t.Fatalf("unexpected meta: %+v", meta)
	}
}
