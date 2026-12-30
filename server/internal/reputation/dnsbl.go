package reputation

import (
	"context"
	"errors"
	"fmt"
	"net"
	"strings"
	"sync"
	"time"
)

var dnsblZones = []string{
	"zen.spamhaus.org",
	"bl.spamcop.net",
	"b.barracudacentral.org",
	"dnsbl.dronebl.org",
}

func resolveDNSBLZones(configured []string) []string {
	if len(configured) == 0 {
		return append([]string{}, dnsblZones...)
	}
	out := make([]string, 0, len(configured))
	for _, z := range configured {
		clean := strings.TrimSuffix(strings.TrimPrefix(strings.TrimSpace(z), "."), ".")
		if clean != "" {
			out = append(out, clean)
		}
	}
	if len(out) == 0 {
		return append([]string{}, dnsblZones...)
	}
	return out
}

func newDNSBLResolver(addr string) *net.Resolver {
	target := strings.TrimSpace(addr)
	if target == "" {
		return nil
	}
	if _, _, err := net.SplitHostPort(target); err != nil {
		target = net.JoinHostPort(target, "53")
	}
	dialer := &net.Dialer{Timeout: 2 * time.Second}
	return &net.Resolver{
		PreferGo: true,
		Dial: func(ctx context.Context, network, _ string) (net.Conn, error) {
			return dialer.DialContext(ctx, network, target)
		},
	}
}

func isDNSBLIncompleteErr(ctx context.Context, err error) bool {
	if err == nil {
		return false
	}
	if ctx.Err() != nil || errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled) {
		return true
	}
	var dnsErr *net.DNSError
	if errors.As(err, &dnsErr) {
		return !dnsErr.IsNotFound
	}
	var netErr net.Error
	if errors.As(err, &netErr) && netErr.Timeout() {
		return true
	}
	return false
}

func (s *ReputationService) checkDNSBL(ctx context.Context, ip string) []string {
	sources, _ := s.checkDNSBLWithStatus(ctx, ip)
	return sources
}

func (s *ReputationService) effectiveDNSBLZones() []string {
	if len(s.dnsblZones) > 0 {
		return s.dnsblZones
	}
	return dnsblZones
}

func (s *ReputationService) checkDNSBLWithStatus(ctx context.Context, ip string) (sources []string, complete bool) {
	return s.checkDNSBLWithCallback(ctx, ip, nil)
}

func (s *ReputationService) checkDNSBLWithCallback(
	ctx context.Context,
	ip string,
	onHit func(orderedSources []string),
) (sources []string, complete bool) {
	rev, ok := reverseIPv4(ip)
	if !ok {
		return nil, true
	}
	lookup := s.lookupHostFunc
	if lookup == nil {
		if s.dnsblResolver != nil {
			lookup = s.dnsblResolver.LookupHost
		} else {
			lookup = net.DefaultResolver.LookupHost
		}
	}
	zones := s.effectiveDNSBLZones()
	hits := make([]bool, len(zones))
	incomplete := make([]bool, len(zones))
	var hitMu sync.Mutex
	var wg sync.WaitGroup
	for i, zone := range zones {
		if ctx.Err() != nil {
			incomplete[i] = true
			continue
		}
		wg.Add(1)
		go func(idx int, z string) {
			defer wg.Done()
			addrs, err := lookup(ctx, rev+"."+z)
			if err != nil {
				if isDNSBLIncompleteErr(ctx, err) {
					incomplete[idx] = true
				}
				return
			}
			if DNSBLHit(z, addrs) {
				hitMu.Lock()
				hits[idx] = true
				var current []string
				if onHit != nil {
					for j, zz := range zones {
						if hits[j] {
							current = append(current, publicDNSBLSource(zz))
						}
					}
				}
				hitMu.Unlock()
				if onHit != nil {
					onHit(current)
				}
			}
		}(i, zone)
	}
	wg.Wait()
	complete = true
	for i, zone := range zones {
		if incomplete[i] {
			complete = false
		}
		if hits[i] {
			sources = append(sources, publicDNSBLSource(zone))
		}
	}
	return sources, complete
}

func reverseIPv4(ip string) (string, bool) {
	p := net.ParseIP(ip)
	if p == nil {
		return "", false
	}
	p4 := p.To4()
	if p4 == nil {
		return "", false
	}
	return fmt.Sprintf("%d.%d.%d.%d", p4[3], p4[2], p4[1], p4[0]), true
}

var zenPBLCodes = map[string]struct{}{
	"127.0.0.10": {},
	"127.0.0.11": {},
}

func isSpamhausZenZone(zone string) bool {
	z := strings.ToLower(strings.TrimSuffix(strings.TrimSpace(zone), "."))
	return z == "zen.spamhaus.org" || strings.HasSuffix(z, ".zen.dq.spamhaus.net")
}

func publicDNSBLSource(zone string) string {
	z := strings.ToLower(strings.TrimSuffix(strings.TrimSpace(zone), "."))
	if strings.HasSuffix(z, ".zen.dq.spamhaus.net") {
		return "zen.spamhaus.org"
	}
	return z
}

func DNSBLHit(zone string, addrs []string) bool {
	for _, a := range addrs {
		if !strings.HasPrefix(a, "127.0.0.") {
			continue
		}
		if isSpamhausZenZone(zone) {
			if _, isPBL := zenPBLCodes[a]; isPBL {
				continue
			}
		}
		return true
	}
	return false
}

func normalizeDNSBLName(zone string) string {
	clean := strings.TrimSpace(zone)
	if clean == "" {
		return ""
	}
	lower := strings.ToLower(clean)
	switch {
	case strings.Contains(lower, "spamhaus"):
		return "Spamhaus"
	case strings.Contains(lower, "spamcop"):
		return "SpamCop"
	case strings.Contains(lower, "barracuda"):
		return "Barracuda"
	case strings.Contains(lower, "dronebl"):
		return "DroneBL"
	default:
		return clean
	}
}

func NormalizeDNSBLHits(sources []string) []string {
	if len(sources) == 0 {
		return []string{}
	}
	seen := make(map[string]struct{}, len(sources))
	out := make([]string, 0, len(sources))
	for _, src := range sources {
		label := normalizeDNSBLName(src)
		if label == "" {
			continue
		}
		key := strings.ToLower(label)
		if _, dup := seen[key]; dup {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, label)
	}
	return out
}
