package handler

import (
	"bytes"
	"detect-radar/internal/ipintel"
	"detect-radar/internal/journal"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gofiber/fiber/v2"

	"detect-radar/dnsassessment"
	"detect-radar/internal/adapter"
	"detect-radar/internal/config"
	"detect-radar/internal/dnsleak"
	"detect-radar/internal/model"
	"detect-radar/internal/scan"
	"detect-radar/internal/telemetry"
	"detect-radar/internal/testutil"
)

func TestMain(m *testing.M) {
	testutil.InitDefaultCatalog()
	os.Exit(m.Run())
}

func TestDNSHandler_AssessBilingual(t *testing.T) {
	h := NewDNSHandler(nil)
	app := fiber.New()
	app.Post("/api/v1/leaks/dns/assessment", h.Assess)

	payload := `{
		"exit": {"ip": "203.0.113.2", "country": "US", "network": "DMIT", "asn": "AS906", "type": "hosting"},
		"resolvers": [
			{"ip": "192.0.2.3", "country": "CN", "isp": "电信", "asn": "AS4134"},
			{"ip": "223.5.5.5", "country": "CN", "isp": "Alibaba", "network_type": "hosting"}
		],
		"observed_rounds": 3,
		"total_rounds": 3
	}`

	reqZH := httptest.NewRequest("POST", "/api/v1/leaks/dns/assessment?lang=zh", strings.NewReader(payload))
	reqZH.Header.Set("Content-Type", "application/json")
	respZH, err := app.Test(reqZH)
	if err != nil {
		t.Fatalf("app.Test zh: %v", err)
	}
	var gotZH dnsassessment.Result
	if err := json.NewDecoder(respZH.Body).Decode(&gotZH); err != nil {
		t.Fatalf("decode zh: %v", err)
	}
	if gotZH.Verdict.State != "suspected" || len(gotZH.Verdict.Networks) != 1 || gotZH.Verdict.Networks[0] != "中国电信" {
		t.Fatalf("zh verdict = %+v, want suspected/[中国电信]", gotZH.Verdict)
	}
	if gotZH.Resolvers[0].ISP != "中国电信" ||
		gotZH.Resolvers[1].ISP != "阿里 DNS" {
		t.Fatalf("zh resolvers = %+v", gotZH.Resolvers)
	}

	reqEN := httptest.NewRequest("POST", "/api/v1/leaks/dns/assessment?lang=en", strings.NewReader(payload))
	reqEN.Header.Set("Content-Type", "application/json")
	respEN, err := app.Test(reqEN)
	if err != nil {
		t.Fatalf("app.Test en: %v", err)
	}
	var gotEN dnsassessment.Result
	if err := json.NewDecoder(respEN.Body).Decode(&gotEN); err != nil {
		t.Fatalf("decode en: %v", err)
	}
	if gotEN.Verdict.State != "suspected" || len(gotEN.Verdict.Networks) != 1 || gotEN.Verdict.Networks[0] != "China Telecom" {
		t.Fatalf("en verdict = %+v, want suspected/[China Telecom]", gotEN.Verdict)
	}
	if gotEN.Resolvers[0].ISP != "China Telecom" ||
		gotEN.Resolvers[1].ISP != "AliDNS" {
		t.Fatalf("en resolvers = %+v", gotEN.Resolvers)
	}
}

func TestCreateScanWithDNSTestAndLongPollIncludeScan(t *testing.T) {
	store, err := telemetry.Open(telemetry.Options{Path: filepath.Join(t.TempDir(), "scans.db")})
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	journal := journal.NewJournal(store, nil)

	reg := adapter.NewRegistry()
	reg.SetLocal(&mapStubAdapter{
		byIP: map[string]model.IPIntel{
			"203.0.113.2": {
				Country:     "US",
				CountryName: "美国",
				GeoZH:       &model.LocalizedGeo{CountryName: "美国"},
				GeoEN:       &model.LocalizedGeo{CountryName: "United States"},
				ASN:         "AS906",
				Org:         "DMIT",
				IsHosting:   true,
				UsageType:   "hosting",
				Source:      "local",
				Tier:        "L1",
			},
			"192.0.2.3": {
				Country:     "CN",
				CountryName: "中国",
				GeoZH:       &model.LocalizedGeo{CountryName: "中国", ISP: "中国电信"},
				GeoEN:       &model.LocalizedGeo{CountryName: "China", ISP: "China Telecom"},
				ASN:         "AS4134",
				ISP:         "电信",
				UsageType:   "isp",
				Source:      "local",
				Tier:        "L1",
			},
		},
	})
	ipSvc := ipintel.NewIPIntelService(reg, nil, nil, nil, nil)
	consistencySvc := scan.NewConsistencyService()
	scanSvc := scan.NewScanService(ipSvc, consistencySvc, nil, 0, 0, journal)
	defer scanSvc.Close()

	dnsSvc := dnsleak.NewDNSService(config.DNSConfig{Domain: "leak.example.com", TTL: time.Minute}, ipSvc, journal)
	defer dnsSvc.Close()
	dnsSvc.SetScanService(scanSvc)

	scanHandler := NewScanHandler(scanSvc, journal)
	scanHandler.SetDNSService(dnsSvc)
	dnsHandler := NewDNSHandler(dnsSvc)

	app := fiber.New(fiber.Config{
		EnableTrustedProxyCheck: true,
		TrustedProxies:          []string{"127.0.0.1", "0.0.0.0/0"},
		ProxyHeader:             "X-Real-IP",
	})
	app.Post("/api/v1/scans", scanHandler.CreateScan)
	app.Get("/api/v1/leaks/dns/:id", dnsHandler.GetLeakResult)

	omitReq := httptest.NewRequest("POST", "/api/v1/scans?lang=zh", bytes.NewBufferString(`{"scan_id":"scan-no-dns-1","scenario":"strict"}`))
	omitReq.Header.Set("Content-Type", "application/json")
	omitReq.Header.Set("X-Real-IP", "203.0.113.2")
	omitResp, err := app.Test(omitReq)
	if err != nil {
		t.Fatalf("omit CreateScan: %v", err)
	}
	defer omitResp.Body.Close()
	if omitResp.StatusCode != 201 {
		t.Fatalf("omit status=%d, want 201", omitResp.StatusCode)
	}
	var omitBody model.ScanResponse
	if err := json.NewDecoder(omitResp.Body).Decode(&omitBody); err != nil {
		t.Fatal(err)
	}
	if omitBody.DNSTest != nil {
		t.Fatalf("expected nil DNSTest when create_dns_test omitted, got %+v", omitBody.DNSTest)
	}

	req := httptest.NewRequest("POST", "/api/v1/scans?lang=zh", bytes.NewBufferString(`{"scan_id":"scan-with-dns-1","scenario":"strict","create_dns_test":true}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Real-IP", "203.0.113.2")
	resp, err := app.Test(req)
	if err != nil {
		t.Fatalf("CreateScan: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 201 {
		t.Fatalf("status=%d, want 201", resp.StatusCode)
	}
	var created model.ScanResponse
	if err := json.NewDecoder(resp.Body).Decode(&created); err != nil {
		t.Fatal(err)
	}
	if created.DNSTest == nil || created.DNSTest.ID == "" || !strings.HasSuffix(created.DNSTest.TestDomain, ".leak.example.com") {
		t.Fatalf("created.DNSTest = %+v, want valid dns_test", created.DNSTest)
	}

	fullID := strings.SplitN(created.DNSTest.TestDomain, ".", 2)[0]
	go func() {
		time.Sleep(40 * time.Millisecond)
		_ = dnsSvc.RecordDNSQuery(fullID, "192.0.2.3")
	}()

	pollReq := httptest.NewRequest("GET", "/api/v1/leaks/dns/"+created.DNSTest.ID+"?wait_ms=1500&settle_ms=60&include_scan=1&scenario=daily&lang=en", nil)
	pollResp, err := app.Test(pollReq, 5000)
	if err != nil {
		t.Fatalf("GetLeakResult: %v", err)
	}
	defer pollResp.Body.Close()
	if pollResp.StatusCode != 200 {
		t.Fatalf("poll status=%d, want 200", pollResp.StatusCode)
	}
	var leakResult model.DNSLeakResult
	if err := json.NewDecoder(pollResp.Body).Decode(&leakResult); err != nil {
		t.Fatal(err)
	}
	if !leakResult.Leaked || len(leakResult.DNSServers) != 1 {
		t.Fatalf("leakResult = %+v, want Leaked=true with 1 server", leakResult)
	}
	if leakResult.Scan == nil || leakResult.Scan.Scenario != "daily" || leakResult.Scan.Analysis.Privacy.DNS.Status != "danger" {
		t.Fatalf("leakResult.Scan = %+v, want daily scenario with danger DNS", leakResult.Scan)
	}
}
