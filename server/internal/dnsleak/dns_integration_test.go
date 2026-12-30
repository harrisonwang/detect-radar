package dnsleak_test

import (
	"context"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"detect-radar/internal/adapter"
	"detect-radar/internal/config"
	"detect-radar/internal/dnsleak"
	"detect-radar/internal/ipintel"
	"detect-radar/internal/journal"
	"detect-radar/internal/model"
	"detect-radar/internal/scan"
	"detect-radar/internal/scoring"
	"detect-radar/internal/telemetry"
	"detect-radar/internal/testutil"
)

func setupDNSIntegration(t *testing.T, exitIP string) (*scan.ScanService, *dnsleak.DNSService, *ipintel.IPIntelService) {
	t.Helper()
	store, err := telemetry.Open(telemetry.Options{Path: filepath.Join(t.TempDir(), "scans.db")})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })
	j := journal.NewJournal(store, nil)

	fakeCache := testutil.NewFakeIntelCache()
	ctx := context.Background()
	_ = fakeCache.SetBasic(ctx, exitIP, &model.IPIntel{
		IP: exitIP, Country: "US", Timezone: "America/Los_Angeles", Org: "DMIT", IsHosting: true, UsageType: "hosting",
	})
	_ = fakeCache.SetBasic(ctx, "1.1.1.1", &model.IPIntel{
		IP: "1.1.1.1", Country: "US", ASN: "AS13335", Org: "Cloudflare", IsHosting: true, UsageType: "hosting",
	})
	_ = fakeCache.SetBasic(ctx, "113.96.17.193", &model.IPIntel{
		IP: "113.96.17.193", Country: "CN", ASN: "AS4134", ISP: "电信", UsageType: "isp", UsageTypeRaw: "residential",
	})

	ipSvc := ipintel.NewIPIntelService(adapter.NewRegistry(), nil, nil, nil, nil)
	ipSvc.SetCache(fakeCache)

	scanSvc := scan.NewScanService(ipSvc, scan.NewConsistencyService(), nil, 0, 0, j)
	t.Cleanup(func() { _ = scanSvc.Close() })
	dnsSvc := dnsleak.NewDNSService(config.DNSConfig{Domain: "leak.example.com", TTL: time.Minute}, ipSvc, j)
	t.Cleanup(func() { _ = dnsSvc.Close() })
	dnsSvc.SetScanService(scanSvc)
	return scanSvc, dnsSvc, ipSvc
}

func cleanScanReq(scanID, scenario string) *model.ScanRequest {
	return &model.ScanRequest{
		ScanID:   scanID,
		Scenario: scenario,
		Environment: model.ScanEnvironment{
			Timezone:  &model.CollectorResult[model.TimezoneData]{Status: "success", Data: &model.TimezoneData{Timezone: "America/Los_Angeles"}},
			Navigator: &model.CollectorResult[model.NavigatorData]{Status: "success", Data: &model.NavigatorData{Language: "en-US", Platform: "MacIntel"}},
		},
		Leaks: model.ScanLeaks{
			WebRTC: &model.CollectorResult[model.WebRTCLeakData]{Status: "success", Data: &model.WebRTCLeakData{}},
		},
	}
}

func TestDNSRegionEvidenceReachesScanReport(t *testing.T) {
	scanSvc, dnsSvc, _ := setupDNSIntegration(t, "203.0.113.1")
	resp, err := scanSvc.Analyze(context.Background(), cleanScanReq("dns-region-test", scoring.ScenarioStrict), "203.0.113.1", "HTTP/2.0", "", "", nil, "test-ua")
	if err != nil {
		t.Fatal(err)
	}
	test, err := dnsSvc.CreateLeakTest(context.Background(), resp.ScanID)
	if err != nil {
		t.Fatal(err)
	}
	fullID := strings.SplitN(test.TestDomain, ".", 2)[0]
	if err := dnsSvc.RecordDNSQuery(fullID, "113.96.17.193"); err != nil {
		t.Fatal(err)
	}
	result, err := dnsSvc.GetLeakResult(context.Background(), fullID)
	if err != nil {
		t.Fatal(err)
	}
	if result.ExpectedCountry != "US" || !result.Leaked {
		t.Fatalf("DNS result = %+v, want US exit with CN mismatch", result)
	}
	updated, ok := scanSvc.Get(resp.ScanID)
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
	if updated.Grade != scoring.GradeC {
		t.Fatalf("post-DNS leak grade = %q, want %q", updated.Grade, scoring.GradeC)
	}
}

func TestDNSService_MultiPollUpdatesObservation(t *testing.T) {
	scanSvc, dnsSvc, _ := setupDNSIntegration(t, "203.0.113.1")
	resp, err := scanSvc.Analyze(context.Background(), cleanScanReq("dns-multipoll", scoring.ScenarioStrict), "203.0.113.1", "HTTP/2.0", "", "", nil, "test-ua")
	if err != nil {
		t.Fatal(err)
	}
	test, err := dnsSvc.CreateLeakTest(context.Background(), resp.ScanID)
	if err != nil {
		t.Fatal(err)
	}
	fullID := strings.SplitN(test.TestDomain, ".", 2)[0]

	if err := dnsSvc.RecordDNSQuery(fullID, "1.1.1.1"); err != nil {
		t.Fatal(err)
	}
	r1, err := dnsSvc.GetLeakResult(context.Background(), fullID)
	if err != nil {
		t.Fatal(err)
	}
	if r1.Leaked {
		t.Fatalf("first poll unexpectedly leaked: %+v", r1)
	}

	if err := dnsSvc.RecordDNSQuery(fullID, "113.96.17.193"); err != nil {
		t.Fatal(err)
	}
	r2, err := dnsSvc.GetLeakResult(context.Background(), fullID)
	if err != nil {
		t.Fatal(err)
	}
	if !r2.Leaked {
		t.Fatalf("second poll should detect leaked CN ISP resolver: %+v", r2)
	}
	updated, ok := scanSvc.Get(resp.ScanID)
	if !ok || updated.Analysis.Privacy.DNS.Status != "danger" {
		t.Fatalf("scan report DNS not refreshed on second poll: ok=%v dns=%+v", ok, updated.Analysis.Privacy.DNS)
	}
}

func TestDNSService_WaitForLeakResult(t *testing.T) {
	t.Run("wakes_on_arrival_settles_multiple_and_returns_scenario_scan", func(t *testing.T) {
		scanSvc, dnsSvc, _ := setupDNSIntegration(t, "203.0.113.1")
		resp, err := scanSvc.Analyze(context.Background(), cleanScanReq("dns-longpoll-hit", scoring.ScenarioStrict), "203.0.113.1", "HTTP/2.0", "", "", nil, "test-ua")
		if err != nil {
			t.Fatal(err)
		}
		test, err := dnsSvc.CreateLeakTest(context.Background(), resp.ScanID)
		if err != nil {
			t.Fatal(err)
		}
		fullID := strings.SplitN(test.TestDomain, ".", 2)[0]

		go func() {
			time.Sleep(40 * time.Millisecond)
			_ = dnsSvc.RecordDNSQuery(fullID, "1.1.1.1")
			time.Sleep(30 * time.Millisecond)
			_ = dnsSvc.RecordDNSQuery(fullID, "113.96.17.193")
		}()

		result, scanResp, err := dnsSvc.WaitForLeakResult(context.Background(), fullID, 1500*time.Millisecond, 80*time.Millisecond, true, scoring.ScenarioDaily)
		if err != nil {
			t.Fatalf("WaitForLeakResult: %v", err)
		}
		if len(result.DNSServers) != 2 || !result.Leaked {
			t.Fatalf("WaitForLeakResult = %+v, want 2 resolvers and Leaked=true", result)
		}
		if scanResp == nil || scanResp.Scenario != scoring.ScenarioDaily || scanResp.Analysis.Privacy.DNS.Status != "danger" {
			t.Fatalf("scanResp = %+v, want daily scenario with danger DNS status", scanResp)
		}
	})

	t.Run("timeout_returns_unobserved", func(t *testing.T) {
		_, dnsSvc, _ := setupDNSIntegration(t, "203.0.113.1")
		test, err := dnsSvc.CreateLeakTest(context.Background(), "")
		if err != nil {
			t.Fatal(err)
		}
		fullID := strings.SplitN(test.TestDomain, ".", 2)[0]

		start := time.Now()
		result, scanResp, err := dnsSvc.WaitForLeakResult(context.Background(), fullID, 60*time.Millisecond, 30*time.Millisecond, false, "")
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
