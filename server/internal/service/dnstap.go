package service

import (
	"encoding/binary"
	"io"
	"log"
	"net"
	"net/netip"
	"regexp"
	"strings"
	"sync"

	"detect-radar/internal/util"

	dnstap "github.com/dnstap/golang-dnstap"
	framestream "github.com/farsightsec/golang-framestream"
	"google.golang.org/protobuf/proto"
)

type DNSTapService struct {
	dnsService *DNSService
	dnsDomain  string
	listener   net.Listener
	mu         sync.Mutex
	running    bool
}

var (
	dnsIndexPrefix    = regexp.MustCompile(`^\d+$`)
	dnsEmbeddedTestID = regexp.MustCompile(`[0-9a-f]{32}`)
)

func NewDNSTapService(dnsDomain string, dnsService *DNSService) *DNSTapService {
	return &DNSTapService{dnsService: dnsService, dnsDomain: dnsDomain}
}

func (s *DNSTapService) Start(addr string) error {
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		return err
	}
	s.mu.Lock()
	s.listener = listener
	s.running = true
	s.mu.Unlock()

	log.Printf("[DNSTap] Listening on %s", addr)
	go s.acceptConnections()
	return nil
}

func (s *DNSTapService) Stop() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.running = false
	if s.listener != nil {
		s.listener.Close()
	}
}

func (s *DNSTapService) acceptConnections() {
	for {
		conn, err := s.listener.Accept()
		if err != nil {
			s.mu.Lock()
			running := s.running
			s.mu.Unlock()
			if !running {
				return
			}
			log.Printf("[DNSTap] Accept error: %v", err)
			continue
		}
		go s.handleConnection(conn)
	}
}

func (s *DNSTapService) handleConnection(conn net.Conn) {
	defer conn.Close()

	decoder, err := framestream.NewDecoder(conn, &framestream.DecoderOptions{
		ContentType:   []byte("protobuf:dnstap.Dnstap"),
		Bidirectional: true,
	})
	if err != nil {
		log.Printf("[DNSTap] Decoder error: %v", err)
		return
	}

	for {
		data, err := decoder.Decode()
		if err != nil {
			if err != io.EOF {
				log.Printf("[DNSTap] Read frame error: %v", err)
			}
			return
		}
		frame := make([]byte, len(data))
		copy(frame, data)
		s.processFrame(frame)
	}
}

func (s *DNSTapService) processFrame(frame []byte) {
	dt := &dnstap.Dnstap{}
	if err := proto.Unmarshal(frame, dt); err != nil {
		return
	}
	msg := dt.GetMessage()
	if msg == nil {
		return
	}

	msgType := msg.GetType()
	if msgType != dnstap.Message_CLIENT_QUERY && msgType != dnstap.Message_AUTH_QUERY {
		return
	}

	resolverIP := net.IP(msg.GetQueryAddress()).String()
	if resolverIP == "" || resolverIP == "<nil>" {
		return
	}

	rawQuery := msg.GetQueryMessage()
	queryName := extractQueryName(rawQuery)
	if queryName == "" {
		return
	}

	testID := s.extractTestID(queryName)
	if testID == "" {
		return
	}

	ecsSubnet := extractEDNSClientSubnet(rawQuery)
	if err := s.dnsService.RecordDNSQueryWithECS(testID, resolverIP, ecsSubnet); err != nil {
		return
	}
	if ecsSubnet != "" {
		log.Printf("[DNSTap] Recorded testID=%s resolver=%s ecs=%s", testID, resolverIP, ecsSubnet)
	} else {
		log.Printf("[DNSTap] Recorded testID=%s resolver=%s", testID, resolverIP)
	}
}

func skipDNSName(msg []byte, offset int) (int, bool) {
	n := len(msg)
	jumps := 0
	for offset < n {
		b := msg[offset]
		if b == 0 {
			return offset + 1, true
		}
		if b&0xc0 == 0xc0 {
			if offset+2 > n {
				return 0, false
			}
			return offset + 2, true
		}
		if b&0xc0 != 0 {
			return 0, false
		}
		labelLen := int(b)
		offset += 1 + labelLen
		jumps++
		if offset > n || jumps > 128 {
			return 0, false
		}
	}
	return 0, false
}

// extractEDNSClientSubnet parses RFC 7871 EDNS0 Client Subnet (OPT code 8)
// from a raw DNS wire-format query message. Returns canonical public CIDR or "".
func extractEDNSClientSubnet(msg []byte) string {
	if len(msg) < 12 {
		return ""
	}
	qdCount := int(binary.BigEndian.Uint16(msg[4:6]))
	anCount := int(binary.BigEndian.Uint16(msg[6:8]))
	nsCount := int(binary.BigEndian.Uint16(msg[8:10]))
	arCount := int(binary.BigEndian.Uint16(msg[10:12]))
	if arCount == 0 {
		return ""
	}

	offset := 12
	for i := 0; i < qdCount; i++ {
		next, ok := skipDNSName(msg, offset)
		if !ok || next+4 > len(msg) {
			return ""
		}
		offset = next + 4
	}

	skipRRs := anCount + nsCount
	for i := 0; i < skipRRs; i++ {
		next, ok := skipDNSName(msg, offset)
		if !ok || next+10 > len(msg) {
			return ""
		}
		rdLen := int(binary.BigEndian.Uint16(msg[next+8 : next+10]))
		offset = next + 10 + rdLen
		if offset > len(msg) {
			return ""
		}
	}

	for i := 0; i < arCount; i++ {
		next, ok := skipDNSName(msg, offset)
		if !ok || next+10 > len(msg) {
			return ""
		}
		rrType := binary.BigEndian.Uint16(msg[next : next+2])
		rdLen := int(binary.BigEndian.Uint16(msg[next+8 : next+10]))
		rdStart := next + 10
		rdEnd := rdStart + rdLen
		if rdEnd > len(msg) {
			return ""
		}
		offset = rdEnd

		if rrType != 41 { // OPT pseudo-RR
			continue
		}
		pos := rdStart
		for pos+4 <= rdEnd {
			optCode := binary.BigEndian.Uint16(msg[pos : pos+2])
			optLen := int(binary.BigEndian.Uint16(msg[pos+2 : pos+4]))
			pos += 4
			if pos+optLen > rdEnd {
				break
			}
			optData := msg[pos : pos+optLen]
			pos += optLen
			if optCode != 8 || len(optData) < 4 { // EDNS0_SUBNET
				continue
			}
			family := binary.BigEndian.Uint16(optData[0:2])
			srcPrefix := int(optData[2])
			if srcPrefix == 0 {
				continue
			}
			addrRaw := optData[4:]
			minBytes := (srcPrefix + 7) / 8
			var prefix netip.Prefix
			switch family {
			case 1: // IPv4
				if srcPrefix > 32 || len(addrRaw) < minBytes || len(addrRaw) > 4 {
					continue
				}
				var buf [4]byte
				copy(buf[:], addrRaw)
				prefix = netip.PrefixFrom(netip.AddrFrom4(buf), srcPrefix).Masked()
			case 2: // IPv6
				if srcPrefix > 128 || len(addrRaw) < minBytes || len(addrRaw) > 16 {
					continue
				}
				var buf [16]byte
				copy(buf[:], addrRaw)
				prefix = netip.PrefixFrom(netip.AddrFrom16(buf), srcPrefix).Masked()
			default:
				continue
			}
			if !util.IsGlobalPublicIP(prefix.Addr().String()) {
				continue
			}
			return prefix.String()
		}
	}
	return ""
}

func extractQueryName(msg []byte) string {
	if len(msg) < 12 {
		return ""
	}
	offset := 12
	var name strings.Builder
	for offset < len(msg) {
		labelLen := int(msg[offset])
		if labelLen == 0 {
			break
		}
		if labelLen > 63 || offset+1+labelLen > len(msg) {
			return ""
		}
		if name.Len() > 0 {
			name.WriteByte('.')
		}
		name.Write(msg[offset+1 : offset+1+labelLen])
		offset += 1 + labelLen
	}
	return strings.ToLower(name.String())
}

func (s *DNSTapService) extractTestID(queryName string) string {
	domain := strings.ToLower(s.dnsDomain)
	queryName = strings.ToLower(strings.TrimSuffix(queryName, "."))
	if !strings.HasSuffix(queryName, domain) {
		return ""
	}

	prefix := strings.TrimSuffix(queryName, "."+domain)
	if prefix == queryName {
		prefix = strings.TrimSuffix(queryName, domain)
	}

	parts := strings.Split(prefix, ".")
	for _, part := range parts {
		if id := dnsEmbeddedTestID.FindString(part); id != "" {
			return id
		}
	}
	if len(parts) >= 2 && dnsIndexPrefix.MatchString(parts[0]) {
		return parts[1]
	}
	if len(parts) >= 1 && parts[0] != "" {
		return parts[0]
	}
	return ""
}
