package service

import (
	"context"
	"strings"
	"testing"
	"time"

	"detect-radar/internal/adapter"
	"detect-radar/internal/config"
	"detect-radar/internal/model"
)

func TestDNSLeakageResult(t *testing.T) {
	exit := dnsExit(&model.IPIntel{IP: "203.0.113.1", Country: "US", Org: "DMIT", IsHosting: true})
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

func TestDNSRegionEvidenceReachesScanReport(t *testing.T) {
	journal, _ := newTestJournal(t)
	scan := NewScanService(nil, nil, nil, 0, 0, journal)
	t.Cleanup(func() { _ = scan.Close() })
	resp := &model.ScanResponse{
		ScanID: "dns-region-test", Analysis: cleanAnalysis(),
		ServerData: model.ScanServerData{IPIntel: &model.IPIntel{
			IP: "203.0.113.1", Country: "US", Org: "DMIT", IsHosting: true,
		}},
	}
	if _, err := scan.persistScan(resp, "test"); err != nil {
		t.Fatal(err)
	}
	dns := NewDNSService(config.DNSConfig{Domain: "leak.example.com", TTL: time.Minute}, nil, journal)
	t.Cleanup(func() { _ = dns.Close() })
	dns.SetScanService(scan)
	test, err := dns.CreateLeakTest(context.Background(), resp.ScanID)
	if err != nil {
		t.Fatal(err)
	}
	fullID := strings.SplitN(test.TestDomain, ".", 2)[0]
	dns.geoCache.Store("113.96.17.193", geoInfo{Country: "CN", ISP: "电信"})
	if err := dns.RecordDNSQuery(fullID, "113.96.17.193"); err != nil {
		t.Fatal(err)
	}
	result, err := dns.GetLeakResult(context.Background(), fullID)
	if err != nil {
		t.Fatal(err)
	}
	if result.ExpectedCountry != "US" || !result.Leaked {
		t.Fatalf("DNS result = %+v, want US exit with CN mismatch", result)
	}
	updated, ok := scan.Get(resp.ScanID)
	if !ok {
		t.Fatalf("scan %q not found", resp.ScanID)
	}
	got := updated.Analysis.Privacy.DNS
	if got.Status != "danger" || got.Country != "CN" || got.Assessment == nil ||
		got.Assessment.State != "suspected" || strings.Join(got.Assessment.Networks, ",") != "China Telecom" {
		t.Fatalf("report DNS = %+v, want suspected with China Telecom evidence", got)
	}
	if resp.Analysis.Privacy.DNS.Country != "" {
		t.Fatal("DNS update mutated the original scan response")
	}
	if updated.Grade != GradeC {
		t.Fatalf("post-DNS leak grade = %q, want %q", updated.Grade, GradeC)
	}
}

func TestDNSService_PublicDNSAndNoCJKLeakInEN(t *testing.T) {
	fakeCache := newFakeIntelCache()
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

	ipSvc := NewIPIntelService(adapter.NewRegistry(), nil, nil, nil, nil)
	ipSvc.cache = fakeCache
	dnsSvc := &DNSService{ipIntel: ipSvc}

	exit := dnsExit(&model.IPIntel{IP: "203.0.113.1", Country: "US", Org: "DMIT", IsHosting: true})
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
	if containsCJK(cjkRes.DNSServers[0].ISP) {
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

func TestDNSService_MultiPollUpdatesObservation(t *testing.T) {
	journal, _ := newTestJournal(t)
	scan := NewScanService(nil, nil, nil, 0, 0, journal)
	t.Cleanup(func() { _ = scan.Close() })
	resp := &model.ScanResponse{
		ScanID: "dns-multipoll", Analysis: cleanAnalysis(),
		ServerData: model.ScanServerData{IPIntel: &model.IPIntel{
			IP: "203.0.113.1", Country: "US", Org: "DMIT", IsHosting: true,
		}},
	}
	if _, err := scan.persistScan(resp, "test"); err != nil {
		t.Fatal(err)
	}
	dns := NewDNSService(config.DNSConfig{Domain: "leak.example.com", TTL: time.Minute}, nil, journal)
	t.Cleanup(func() { _ = dns.Close() })
	dns.SetScanService(scan)
	test, err := dns.CreateLeakTest(context.Background(), resp.ScanID)
	if err != nil {
		t.Fatal(err)
	}
	fullID := strings.SplitN(test.TestDomain, ".", 2)[0]
	dns.geoCache.Store("1.1.1.1", geoInfo{Country: "US", ISP: "Cloudflare", NetworkType: "public"})
	dns.geoCache.Store("113.96.17.193", geoInfo{Country: "CN", ISP: "电信", NetworkType: "access"})

	if err := dns.RecordDNSQuery(fullID, "1.1.1.1"); err != nil {
		t.Fatal(err)
	}
	r1, err := dns.GetLeakResult(context.Background(), fullID)
	if err != nil {
		t.Fatal(err)
	}
	if r1.Leaked {
		t.Fatalf("first poll unexpectedly leaked: %+v", r1)
	}

	if err := dns.RecordDNSQuery(fullID, "113.96.17.193"); err != nil {
		t.Fatal(err)
	}
	r2, err := dns.GetLeakResult(context.Background(), fullID)
	if err != nil {
		t.Fatal(err)
	}
	if !r2.Leaked {
		t.Fatalf("second poll should detect leaked CN ISP resolver: %+v", r2)
	}
	updated, ok := scan.Get(resp.ScanID)
	if !ok || updated.Analysis.Privacy.DNS.Status != "danger" {
		t.Fatalf("scan report DNS not refreshed on second poll: ok=%v dns=%+v", ok, updated.Analysis.Privacy.DNS)
	}
}

func TestDNSService_ExpireFlushesCapturedQueries(t *testing.T) {
	journal, _ := newTestJournal(t)
	scan := NewScanService(nil, nil, nil, 0, 0, journal)
	t.Cleanup(func() { _ = scan.Close() })
	resp := &model.ScanResponse{
		ScanID: "dns-expire-flush", Analysis: cleanAnalysis(),
		ServerData: model.ScanServerData{IPIntel: &model.IPIntel{
			IP: "203.0.113.1", Country: "US", Org: "DMIT", IsHosting: true,
		}},
	}
	if _, err := scan.persistScan(resp, "test"); err != nil {
		t.Fatal(err)
	}
	dns := NewDNSService(config.DNSConfig{Domain: "leak.example.com", TTL: time.Second}, nil, journal)
	t.Cleanup(func() { _ = dns.Close() })
	dns.SetScanService(scan)
	test, err := dns.CreateLeakTest(context.Background(), resp.ScanID)
	if err != nil {
		t.Fatal(err)
	}
	fullID := strings.SplitN(test.TestDomain, ".", 2)[0]
	dns.geoCache.Store("113.96.17.193", geoInfo{Country: "CN", ISP: "电信", NetworkType: "access"})
	if err := dns.RecordDNSQuery(fullID, "113.96.17.193"); err != nil {
		t.Fatal(err)
	}

	dns.expireTests(time.Now().Add(2 * time.Second))

	updated, ok := scan.Get(resp.ScanID)
	if !ok || updated.Analysis.Privacy.DNS.Status != "danger" {
		t.Fatalf("expireTests did not flush captured DNS queries: ok=%v dns=%+v", ok, updated.Analysis.Privacy.DNS)
	}
}

func TestDNSService_WaitForLeakResult(t *testing.T) {
	t.Run("wakes_on_arrival_settles_multiple_and_returns_scenario_scan", func(t *testing.T) {
		journal, _ := newTestJournal(t)
		scan := NewScanService(nil, nil, nil, 0, 0, journal)
		t.Cleanup(func() { _ = scan.Close() })
		resp := &model.ScanResponse{
			ScanID:   "dns-longpoll-hit",
			Scenario: ScenarioStrict,
			Analysis: cleanAnalysis(),
			ServerData: model.ScanServerData{IPIntel: &model.IPIntel{
				IP: "203.0.113.1", Country: "US", Org: "DMIT", IsHosting: true,
			}},
		}
		if _, err := scan.persistScan(resp, "test"); err != nil {
			t.Fatal(err)
		}
		dns := NewDNSService(config.DNSConfig{Domain: "leak.example.com", TTL: time.Minute}, nil, journal)
		t.Cleanup(func() { _ = dns.Close() })
		dns.SetScanService(scan)
		test, err := dns.CreateLeakTest(context.Background(), resp.ScanID)
		if err != nil {
			t.Fatal(err)
		}
		fullID := strings.SplitN(test.TestDomain, ".", 2)[0]
		dns.geoCache.Store("1.1.1.1", geoInfo{Country: "US", ISP: "Cloudflare", NetworkType: "public"})
		dns.geoCache.Store("113.96.17.193", geoInfo{Country: "CN", ISP: "电信", NetworkType: "access"})

		go func() {
			time.Sleep(40 * time.Millisecond)
			_ = dns.RecordDNSQuery(fullID, "1.1.1.1")
			time.Sleep(30 * time.Millisecond)
			_ = dns.RecordDNSQuery(fullID, "113.96.17.193")
		}()

		result, scanResp, err := dns.WaitForLeakResult(context.Background(), fullID, 1500*time.Millisecond, 80*time.Millisecond, true, ScenarioDaily)
		if err != nil {
			t.Fatalf("WaitForLeakResult: %v", err)
		}
		if len(result.DNSServers) != 2 || !result.Leaked {
			t.Fatalf("WaitForLeakResult = %+v, want 2 resolvers and Leaked=true", result)
		}
		if scanResp == nil || scanResp.Scenario != ScenarioDaily || scanResp.Analysis.Privacy.DNS.Status != "danger" {
			t.Fatalf("scanResp = %+v, want daily scenario with danger DNS status", scanResp)
		}
	})

	t.Run("timeout_returns_unobserved", func(t *testing.T) {
		journal, _ := newTestJournal(t)
		dns := NewDNSService(config.DNSConfig{Domain: "leak.example.com", TTL: time.Minute}, nil, journal)
		t.Cleanup(func() { _ = dns.Close() })
		test, err := dns.CreateLeakTest(context.Background(), "")
		if err != nil {
			t.Fatal(err)
		}
		fullID := strings.SplitN(test.TestDomain, ".", 2)[0]

		start := time.Now()
		result, scanResp, err := dns.WaitForLeakResult(context.Background(), fullID, 60*time.Millisecond, 30*time.Millisecond, false, "")
		if err != nil {
			t.Fatalf("WaitForLeakResult timeout: %v", err)
		}
		if time.Since(start) < 40*time.Millisecond {
			t.Fatalf("returned too early without waiting")
		}
		if result.Assessment == nil || result.Assessment.State != "unobserved" || len(result.DNSServers) != 0 || scanResp != nil {
			t.Fatalf("timeout result = %+v scan=%v, want unobserved with 0 servers", result, scanResp)
		}
	})
}

func TestDNSService_RecordNonBlockingAndReadTimeGeo(t *testing.T) {
	local := &fakeAdapter{
		name:  "local",
		tier:  "L1",
		delay: 150 * time.Millisecond,
		intel: model.IPIntel{
			IP: "113.96.17.193", Country: "CN", ISP: "电信", ASN: "AS4134",
			UsageType: "isp", UsageTypeRaw: "residential", Source: "local", Tier: "L1",
		},
	}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	ipSvc := NewIPIntelService(reg, nil, nil, nil, nil)
	journal, _ := newTestJournal(t)
	dns := NewDNSService(config.DNSConfig{Domain: "leak.example.com", TTL: time.Minute}, ipSvc, journal)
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
