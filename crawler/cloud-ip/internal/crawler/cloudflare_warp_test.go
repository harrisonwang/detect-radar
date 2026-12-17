package crawler

import (
	"net/netip"
	"testing"
)

func TestParseCloudflareWARPCSVExcludesCDNAndCollapses(t *testing.T) {
	sample := []byte(`# Cloudflare local IP ranges
104.22.0.0/24,US,US-GA,Atlanta,
104.28.20.0/24,US,US-CA,Los Angeles,
104.28.21.0/24,US,US-CA,Los Angeles,
2400:cb00:4::/48,SG,,Singapore,
2a09:bac5::/48,SG,,Singapore,
2a09:bac5:1::/48,SG,,Singapore,
`)
	cdnExclude := []netip.Prefix{
		netip.MustParsePrefix("104.16.0.0/13"),
		netip.MustParsePrefix("2400:cb00::/32"),
	}

	ranges, err := parseCloudflareWARPCSV(sample, cdnExclude)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(ranges) != 2 {
		t.Fatalf("expected 2 collapsed non-CDN WARP ranges, got %d: %+v", len(ranges), ranges)
	}
	if ranges[0].CIDR != "104.28.20.0/23" || ranges[0].Provider != "cloudflare_warp" || ranges[0].Service != "warp" {
		t.Fatalf("unexpected IPv4 WARP range: %+v", ranges[0])
	}
	if ranges[1].CIDR != "2a09:bac5::/47" || ranges[1].Provider != "cloudflare_warp" || ranges[1].Service != "warp" || ranges[1].IPVersion != 6 {
		t.Fatalf("unexpected IPv6 WARP range: %+v", ranges[1])
	}
}
