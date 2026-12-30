package dnsleak

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"detect-radar/internal/adapter"
	"detect-radar/internal/config"
	"detect-radar/internal/ipintel"
	"detect-radar/internal/journal"
	"detect-radar/internal/model"
	"detect-radar/internal/telemetry"
	"detect-radar/internal/testutil"
	"detect-radar/internal/util"
)

func TestMain(m *testing.M) {
	testutil.InitDefaultCatalog()
	os.Exit(m.Run())
}

func newTestJournal(t *testing.T) *journal.Journal {
	t.Helper()
	store, err := telemetry.Open(telemetry.Options{Path: filepath.Join(t.TempDir(), "scans.db")})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	return journal.NewJournal(store, nil)
}

type stubScanBridge struct {
	mu      sync.Mutex
	results []*model.DNSLeakResult
}

func (b *stubScanBridge) ResolveExitIntel(scanID string) (string, *model.IPIntel, error) {
	return "inst-" + scanID, &model.IPIntel{IP: "203.0.113.1", Country: "US", Org: "DMIT", IsHosting: true}, nil
}

func (b *stubScanBridge) GetWithScenario(string, string) (*model.ScanResponse, bool) {
	return nil, false
}

func (b *stubScanBridge) UpdateDNSObservation(_, _ string, result *model.DNSLeakResult) (*model.ScanResponse, error) {
	b.mu.Lock()
	b.results = append(b.results, result)
	b.mu.Unlock()
	return nil, nil
}

func (b *stubScanBridge) RefreshDNSObservation(_, _ string, result *model.DNSLeakResult) (*model.ScanResponse, error) {
	b.mu.Lock()
	b.results = append(b.results, result)
	b.mu.Unlock()
	return nil, nil
}

func TestDNSLeakageResult(t *testing.T) {
	exit := DNSExit(&model.IPIntel{IP: "203.0.113.1", Country: "US", Org: "DMIT", IsHosting: true})
	for _, tt := range []struct {
		name    string
		queries []model.DNSQuery
		want    string
	}{
		{"不同地区的宽带", []model.DNSQuery{{IP: "192.0.2.1", Country: "CN", ISP: "电信"}}, "danger"},
		{"跨地区公共 DNS", []model.DNSQuery{{IP: "192.0.2.1", Country: "JP", ISP: "Cloudflare, Inc."}}, "safe"},
		{"无查询", nil, "unknown"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			result := (&DNSService{}).analyzeLeakage(&model.DNSLeakTest{
				TestID: "0123456789abcdef0123456789abcdef", ExpectedCountry: exit.Country, Exit: exit, DNSQueries: tt.queries,
			})
			if result.Level != tt.want || result.Leaked != (tt.want == "danger") || result.Assessment == nil {
				t.Fatalf("DNS result = %+v, want level %q with an assessment", result, tt.want)
			}
		})
	}
}

func TestDNSService_PublicDNSAndNoCJKLeakInEN(t *testing.T) {
	fakeCache := testutil.NewFakeIntelCache()
	ctx := context.Background()
	_ = fakeCache.SetBasic(ctx, "223.5.5.5", &model.IPIntel{
		IP: "223.5.5.5", Country: "CN", ASN: "AS37963", ISP: "阿里云", IsHosting: true, UsageType: "hosting",
	})
	_ = fakeCache.SetBasic(ctx, "119.29.29.29", &model.IPIntel{
		IP: "119.29.29.29", Country: "CN", ASN: "AS45090", ISP: "腾讯云", IsHosting: true, UsageType: "hosting",
	})
	_ = fakeCache.SetBasic(ctx, "1.1.1.1", &model.IPIntel{
		IP: "1.1.1.1", Country: "US", ASN: "AS13335", Org: "Cloudflare", IsHosting: true, UsageType: "hosting",
	})
	_ = fakeCache.SetBasic(ctx, "8.8.8.8", &model.IPIntel{
		IP: "8.8.8.8", Country: "US", ASN: "AS15169", Org: "Google LLC", IsHosting: true, UsageType: "hosting",
	})

	ipSvc := ipintel.NewIPIntelService(adapter.NewRegistry(), nil, nil, nil, nil)
	ipSvc.SetCache(fakeCache)
	dnsSvc := &DNSService{ipIntel: ipSvc}

	exit := DNSExit(&model.IPIntel{IP: "203.0.113.1", Country: "US", Org: "DMIT", IsHosting: true})
	var queries []model.DNSQuery
	for _, ip := range []string{"1.1.1.1", "8.8.8.8", "119.29.29.29", "223.5.5.5"} {
		g := dnsSvc.getGeoInfo(ip)
		queries = append(queries, model.DNSQuery{
			IP: ip, Country: g.Country, ISP: g.ISP, ASN: g.ASN, NetworkType: g.NetworkType,
		})
	}
	raw := dnsSvc.analyzeLeakage(&model.DNSLeakTest{
		TestID: "0123456789abcdef0123456789abcdef", ExpectedCountry: "US", Exit: exit, DNSQueries: queries,
	})
	if raw.Assessment == nil || raw.Assessment.State != "clear" {
		t.Fatalf("public DNS assessment = %+v, want clear", raw.Assessment)
	}

	zh := dnsSvc.ProjectLeakResult(raw, "zh")
	en := dnsSvc.ProjectLeakResult(raw, "en")
	wantZH := map[string]string{
		"1.1.1.1":      "Cloudflare",
		"8.8.8.8":      "Google",
		"119.29.29.29": "腾讯 DNSPod",
		"223.5.5.5":    "阿里 DNS",
	}
	wantEN := map[string]string{
		"1.1.1.1":      "Cloudflare",
		"8.8.8.8":      "Google",
		"119.29.29.29": "DNSPod",
		"223.5.5.5":    "AliDNS",
	}
	for _, srv := range zh.DNSServers {
		if srv.NetworkType != "public" || srv.ISP != wantZH[srv.IP] {
			t.Fatalf("zh resolver %s = (%q, %q), want (%q, public)", srv.IP, srv.ISP, srv.NetworkType, wantZH[srv.IP])
		}
	}
	for _, srv := range en.DNSServers {
		if srv.NetworkType != "public" || srv.ISP != wantEN[srv.IP] {
			t.Fatalf("en resolver %s = (%q, %q), want (%q, public)", srv.IP, srv.ISP, srv.NetworkType, wantEN[srv.IP])
		}
	}

	cjkRes := dnsSvc.ProjectLeakResult(&model.DNSLeakResult{
		DNSServers: []model.DNSQuery{{IP: "192.0.2.88", Country: "CN", ISP: "某地方未知宽带"}},
		Assessment: raw.Assessment,
	}, "en")
	if util.ContainsCJK(cjkRes.DNSServers[0].ISP) {
		t.Fatalf("unmapped CJK leaked into en DNSServers: %q", cjkRes.DNSServers[0].ISP)
	}

	asnOnly := dnsSvc.analyzeLeakage(&model.DNSLeakTest{
		TestID: "0123456789abcdef0123456789abcdef", ExpectedCountry: "US", Exit: exit,
		DNSQueries: []model.DNSQuery{{IP: "192.0.2.99", Country: "CN", ISP: "Unknown", ASN: "AS4134"}},
	})
	if len(asnOnly.DNSServers) != 1 || asnOnly.DNSServers[0].ISP != "China Telecom" || asnOnly.DNSServers[0].NetworkType != "access" {
		t.Fatalf("ASN-only resolver not normalized: %+v", asnOnly.DNSServers)
	}
}

func TestDNSService_ExpireFlushesCapturedQueries(t *testing.T) {
	j := newTestJournal(t)
	bridge := &stubScanBridge{}
	dns := NewDNSService(config.DNSConfig{Domain: "leak.example.com", TTL: time.Second}, nil, j)
	t.Cleanup(func() { _ = dns.Close() })
	dns.SetScanService(bridge)

	test, err := dns.CreateLeakTest(context.Background(), "dns-expire-flush")
	if err != nil {
		t.Fatal(err)
	}
	fullID := strings.SplitN(test.TestDomain, ".", 2)[0]
	dns.geoCache.Store("113.96.17.193", geoInfo{Country: "CN", ISP: "电信", NetworkType: "access"})
	if err := dns.RecordDNSQuery(fullID, "113.96.17.193"); err != nil {
		t.Fatal(err)
	}

	dns.expireTests(time.Now().Add(2 * time.Second))

	bridge.mu.Lock()
	defer bridge.mu.Unlock()
	if len(bridge.results) != 1 || !bridge.results[0].Leaked {
		t.Fatalf("expireTests did not flush leaked DNS observation: %+v", bridge.results)
	}
}

func TestDNSService_RecordNonBlockingAndReadTimeGeo(t *testing.T) {
	local := &testutil.FakeAdapter{
		NameVal: "local",
		TierVal: "L1",
		Delay:   150 * time.Millisecond,
		Intel: model.IPIntel{
			IP: "113.96.17.193", Country: "CN", ISP: "电信", ASN: "AS4134",
			UsageType: "isp", UsageTypeRaw: "residential", Source: "local", Tier: "L1",
		},
	}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	ipSvc := ipintel.NewIPIntelService(reg, nil, nil, nil, nil)
	j := newTestJournal(t)
	dns := NewDNSService(config.DNSConfig{Domain: "leak.example.com", TTL: time.Minute}, ipSvc, j)
	t.Cleanup(func() { _ = dns.Close() })

	test, err := dns.CreateLeakTest(context.Background(), "")
	if err != nil {
		t.Fatal(err)
	}
	fullID := strings.SplitN(test.TestDomain, ".", 2)[0]

	start := time.Now()
	if err := dns.RecordDNSQuery(fullID, "113.96.17.193"); err != nil {
		t.Fatal(err)
	}
	if elapsed := time.Since(start); elapsed >= 30*time.Millisecond {
		t.Fatalf("RecordDNSQuery blocked for %v, expected non-blocking (<30ms)", elapsed)
	}

	result, _, err := dns.WaitForLeakResult(context.Background(), fullID, 500*time.Millisecond, 50*time.Millisecond, false, "")
	if err != nil {
		t.Fatalf("WaitForLeakResult error: %v", err)
	}
	if len(result.DNSServers) != 1 {
		t.Fatalf("DNSServers len = %d, want 1", len(result.DNSServers))
	}
	srv := result.DNSServers[0]
	if srv.Country != "CN" || srv.ASN != "AS4134" || srv.NetworkType != "access" {
		t.Fatalf("hydrated resolver = %+v, want CN / AS4134 / access", srv)
	}
}
