package dnsleak

import (
	"context"
	"path/filepath"
	"testing"

	"detect-radar/internal/adapter"
	"detect-radar/internal/ipintel"
	"detect-radar/internal/model"
	"detect-radar/internal/testutil"
)

func TestLookup_Schema5CloudflareIPv6AndDNS(t *testing.T) {
	serving := func() *ipintel.ServingReader {
		sr, err := ipintel.OpenServingReader(filepath.Join("..", "..", "data", "ip_intel_serving.sqlite"))
		if err != nil {
			t.Skipf("serving fixture unavailable: %v", err)
		}
		t.Cleanup(func() { _ = sr.Close() })
		return sr
	}()
	local := &testutil.FakeAdapter{NameVal: "local", TierVal: "L1", Intel: model.IPIntel{
		Country: "US", ASN: "AS0", Source: "local", Tier: "L1",
	}}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)

	ipSvc := ipintel.NewIPIntelService(reg, nil, serving, nil, nil)
	const cfV6 = "2400:cb00:1407:1024::6816:c29b"
	intel, err := ipSvc.Lookup(context.Background(), cfV6, ipintel.LookupOptions{LocalOnly: true})
	if err != nil {
		t.Fatalf("Lookup: %v", err)
	}
	if !intel.IsHosting || intel.UsageType != model.UsageTypeHosting || !intel.IsCDN {
		t.Fatalf("expected hosting+CDN, got %+v", intel)
	}
	if intel.ASN != "AS13335" || intel.Org != "Cloudflare, Inc." {
		t.Fatalf("unexpected ASN/Org: asn=%q org=%q", intel.ASN, intel.Org)
	}

	dnsSvc := &DNSService{ipIntel: ipSvc}
	geo := dnsSvc.getGeoInfo(cfV6)
	res := dnsSvc.analyzeLeakage(&model.DNSLeakTest{
		TestID:          "0123456789abcdef0123456789abcdef",
		ExpectedCountry: "US",
		Exit:            DNSExit(&model.IPIntel{IP: "203.0.113.1", Country: "US", Org: "DMIT", IsHosting: true}),
		DNSQueries: []model.DNSQuery{{
			IP: cfV6, Country: geo.Country, ISP: geo.ISP, ASN: geo.ASN, NetworkType: geo.NetworkType,
		}},
	})
	if res.Assessment == nil || res.Assessment.State != "clear" {
		t.Fatalf("Cloudflare IPv6 DNS assessment = %+v, want clear", res.Assessment)
	}
}
