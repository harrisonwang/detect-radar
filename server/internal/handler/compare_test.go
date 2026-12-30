package handler

import (
	"bytes"
	"context"
	"detect-radar/internal/ipintel"
	"detect-radar/internal/netprobe"
	"encoding/json"
	"io"
	"net/http/httptest"
	"os/exec"
	"strings"
	"testing"

	"github.com/gofiber/fiber/v2"

	"detect-radar/internal/adapter"
	"detect-radar/internal/compare"
	"detect-radar/internal/model"
)

type mapStubAdapter struct {
	byIP map[string]model.IPIntel
}

func (m *mapStubAdapter) Name() string { return "local" }
func (m *mapStubAdapter) Tier() string { return "L1" }
func (m *mapStubAdapter) Lookup(_ context.Context, ip string) (*model.IPIntel, error) {
	if intel, ok := m.byIP[ip]; ok {
		cp := intel
		cp.IP = ip
		return &cp, nil
	}
	return &model.IPIntel{IP: ip, Source: "local", Tier: "L1"}, nil
}

func TestCompareHandler_EndToEndFlowZHAndEN(t *testing.T) {
	local := &mapStubAdapter{
		byIP: map[string]model.IPIntel{
			"45.83.220.11": {
				Country:     "JP",
				CountryName: "日本",
				City:        "Tokyo",
				GeoZH:       &model.LocalizedGeo{CountryName: "日本", City: "东京"},
				GeoEN:       &model.LocalizedGeo{CountryName: "Japan", City: "Tokyo"},
				ASN:         "AS212238",
				Org:         "Datacamp",
				IsHosting:   true,
				UsageType:   "hosting",
				Source:      "local",
				Tier:        "L1",
			},
			"113.87.12.34": {
				Country:     "CN",
				CountryName: "中国",
				Region:      "广东",
				City:        "深圳",
				ISP:         "中国电信",
				GeoZH:       &model.LocalizedGeo{CountryName: "中国", Region: "广东", City: "深圳", ISP: "中国电信"},
				GeoEN:       &model.LocalizedGeo{CountryName: "China", Region: "Guangdong", City: "Shenzhen", ISP: "China Telecom"},
				ASN:         "AS4134",
				Org:         "Chinanet",
				UsageType:   "isp",
				Source:      "local",
				Tier:        "L1",
			},
		},
	}

	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	ipSvc := ipintel.NewIPIntelService(reg, nil, nil, nil, nil)
	compareSvc := compare.NewCompareService()
	defer compareSvc.Close()

	h := NewCompareHandler(compareSvc, ipSvc, nil)
	h.inspectTCP = func(c *fiber.Ctx) *netprobe.TCPConnMeta {
		switch c.IP() {
		case "45.83.220.11":
			return &netprobe.TCPConnMeta{PeerMSS: 1340, EstMTU: 1380, ServerMTU: 1500, IPVersion: 4}
		case "113.87.12.34":
			return &netprobe.TCPConnMeta{PeerMSS: 1452, EstMTU: 1492, ServerMTU: 1500, IPVersion: 4}
		default:
			return nil
		}
	}

	app := fiber.New(fiber.Config{
		EnableTrustedProxyCheck: true,
		TrustedProxies:          []string{"0.0.0.0/0"},
		ProxyHeader:             "X-Real-IP",
		EnableIPValidation:      true,
	})
	app.Post("/api/v1/compare", h.CreateSession)
	app.Get("/api/v1/compare/:code", h.GetSession)
	app.Get("/c/:code", h.SubmitTerminal)

	createReq := httptest.NewRequest("POST", "/api/v1/compare", bytes.NewBufferString(`{"lang":"zh"}`))
	createReq.Header.Set("Content-Type", "application/json")
	createReq.Header.Set("X-Real-IP", "45.83.220.11")
	createResp, err := app.Test(createReq)
	if err != nil {
		t.Fatal(err)
	}
	defer createResp.Body.Close()

	if createResp.StatusCode != fiber.StatusCreated {
		t.Fatalf("create status = %d, want 201", createResp.StatusCode)
	}
	if cc := createResp.Header.Get("Cache-Control"); !strings.Contains(cc, "no-store") {
		t.Errorf("Cache-Control = %q, want no-store", cc)
	}
	if xr := createResp.Header.Get("X-Robots-Tag"); !strings.Contains(xr, "noindex") {
		t.Errorf("X-Robots-Tag = %q, want noindex", xr)
	}

	var created struct {
		Code    string                   `json:"code"`
		Status  string                   `json:"status"`
		Command string                   `json:"command"`
		URL     string                   `json:"url"`
		Browser *compare.CompareEndpoint `json:"browser"`
	}
	if err := json.NewDecoder(createResp.Body).Decode(&created); err != nil {
		t.Fatal(err)
	}
	if created.Code == "" || created.Status != "waiting" || created.Browser == nil || created.Browser.IP != "45.83.220.11" {
		t.Fatalf("unexpected create response: %+v", created)
	}
	if created.Browser.Connection == nil || created.Browser.Connection.EstMTU != 1380 {
		t.Fatalf("expected browser EstMTU=1380, got %+v", created.Browser.Connection)
	}

	if !strings.HasPrefix(created.Command, "curl -sS ") {
		t.Errorf("command = %q, want curl -sS prefix", created.Command)
	}

	termReq := httptest.NewRequest("GET", "/c/"+created.Code, nil)
	termReq.Header.Set("X-Real-IP", "113.87.12.34")
	termReq.Header.Set("Accept", "*/*")
	termResp, err := app.Test(termReq)
	if err != nil {
		t.Fatal(err)
	}
	defer termResp.Body.Close()

	if termResp.StatusCode != fiber.StatusOK {
		t.Fatalf("terminal status = %d, want 200", termResp.StatusCode)
	}
	if ct := termResp.Header.Get("Content-Type"); !strings.Contains(ct, "text/plain") {
		t.Errorf("Content-Type = %q, want text/plain", ct)
	}
	if xr := termResp.Header.Get("X-Robots-Tag"); !strings.Contains(xr, "noindex") {
		t.Errorf("X-Robots-Tag = %q, want noindex", xr)
	}
	termBytes, _ := io.ReadAll(termResp.Body)
	termBody := string(termBytes)
	for _, want := range []string{
		"DetectRadar 检测雷达 · 浏览器 vs 终端出口对比",
		"双端出口不一致（浏览器走机房/代理，终端走直连）",
		"45.83.220.11",
		"113.87.12.34",
		"MTU 差异: 浏览器 1380 vs 终端 1492",
		"HTTPS_PROXY/ALL_PROXY",
	} {
		if !strings.Contains(termBody, want) {
			t.Errorf("terminal ZH text missing %q:\n%s", want, termBody)
		}
	}

	pollReq := httptest.NewRequest("GET", "/api/v1/compare/"+created.Code, nil)
	pollResp, err := app.Test(pollReq)
	if err != nil {
		t.Fatal(err)
	}
	defer pollResp.Body.Close()
	if pollResp.StatusCode != fiber.StatusOK {
		t.Fatalf("poll status = %d, want 200", pollResp.StatusCode)
	}
	var polled compare.CompareSession
	if err := json.NewDecoder(pollResp.Body).Decode(&polled); err != nil {
		t.Fatal(err)
	}
	if polled.Status != "completed" || polled.Terminal == nil || polled.Comparison == nil {
		t.Fatalf("unexpected polled session: %+v", polled)
	}
	if polled.Comparison.Reason != "browser_proxy_terminal_direct" || !polled.Comparison.MTUAsymmetry {
		t.Fatalf("unexpected comparison: %+v", polled.Comparison)
	}

	enTermReq := httptest.NewRequest("GET", "/c/"+created.Code+"?lang=en", nil)
	enTermReq.Header.Set("X-Real-IP", "45.83.220.11")
	enTermResp, err := app.Test(enTermReq)
	if err != nil {
		t.Fatal(err)
	}
	defer enTermResp.Body.Close()
	enBytes, _ := io.ReadAll(enTermResp.Body)
	enBody := string(enBytes)
	for _, want := range []string{
		"DetectRadar · Browser vs. Terminal Egress",
		"Verdict:  Same exit IP",
		"45.83.220.11",
		"MTU 1380",
	} {
		if !strings.Contains(enBody, want) {
			t.Errorf("terminal EN text missing %q:\n%s", want, enBody)
		}
	}

	missingReq := httptest.NewRequest("GET", "/c/zzzz9999", nil)
	missingResp, err := app.Test(missingReq)
	if err != nil {
		t.Fatal(err)
	}
	defer missingResp.Body.Close()
	if missingResp.StatusCode != fiber.StatusNotFound {
		t.Fatalf("missing code status = %d, want 404", missingResp.StatusCode)
	}
}

func TestCompareHandler_PostDiagnosticsAndProbeScripts(t *testing.T) {
	local := &mapStubAdapter{
		byIP: map[string]model.IPIntel{
			"45.83.220.11": {
				Country: "JP", CountryName: "日本", City: "Tokyo",
				ASN: "AS212238", Org: "Datacamp", IsHosting: true, UsageType: "hosting", Source: "local", Tier: "L1",
			},
			"113.87.12.34": {
				Country: "CN", CountryName: "中国", Region: "广东", City: "深圳", ISP: "中国电信",
				ASN: "AS4134", UsageType: "isp", Source: "local", Tier: "L1",
			},
		},
	}

	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	ipSvc := ipintel.NewIPIntelService(reg, nil, nil, nil, nil)
	compareSvc := compare.NewCompareService()
	defer compareSvc.Close()

	h := NewCompareHandler(compareSvc, ipSvc, nil)
	app := fiber.New(fiber.Config{
		EnableTrustedProxyCheck: true,
		TrustedProxies:          []string{"0.0.0.0/0"},
		ProxyHeader:             "X-Real-IP",
		EnableIPValidation:      true,
	})
	app.Post("/api/v1/compare", h.CreateSession)
	app.Get("/api/v1/compare/:code", h.GetSession)
	app.Get("/c/probe.sh", h.ServeProbeScriptSH)
	app.Get("/c/probe.ps1", h.ServeProbeScriptPS1)
	app.Get("/c/:code", h.SubmitTerminal)
	app.Post("/c/:code", h.SubmitTerminal)

	createReq := httptest.NewRequest("POST", "/api/v1/compare", bytes.NewBufferString(`{"lang":"zh"}`))
	createReq.Header.Set("Content-Type", "application/json")
	createReq.Header.Set("X-Real-IP", "45.83.220.11")
	createResp, err := app.Test(createReq)
	if err != nil {
		t.Fatal(err)
	}
	defer createResp.Body.Close()

	var created struct {
		Code string `json:"code"`
	}
	if err := json.NewDecoder(createResp.Body).Decode(&created); err != nil {
		t.Fatal(err)
	}

	payload := `{
		"source": "script",
		"os": "macos",
		"proxy": {
			"mode": "system_proxy",
			"system_host": "http://u:p@127.0.0.1:7890",
			"tun_active": false,
			"cli_mismatch": true
		},
		"ai_probes": [
			{"id":"claude_code","status":"available","http_status":401,"latency_ms":186,"detail":"HTTP 401"},
			{"id":"gpt_api","status":"restricted","http_status":403,"latency_ms":154,"detail":"HTTP 403"}
		]
	}`
	postReq := httptest.NewRequest("POST", "/c/"+created.Code, bytes.NewBufferString(payload))
	postReq.Header.Set("Content-Type", "application/json")
	postReq.Header.Set("X-Real-IP", "113.87.12.34")
	postResp, err := app.Test(postReq)
	if err != nil {
		t.Fatal(err)
	}
	defer postResp.Body.Close()
	if postResp.StatusCode != fiber.StatusOK {
		t.Fatalf("POST /c/:code status = %d, want 200", postResp.StatusCode)
	}
	postBodyBytes, _ := io.ReadAll(postResp.Body)
	postBody := string(postBodyBytes)
	for _, want := range []string{"本机链路:", "127.0.0.1:7890", "AI 可用性:", "Claude Code", "可用", "访问受限"} {
		if !strings.Contains(postBody, want) {
			t.Errorf("POST text missing %q:\n%s", want, postBody)
		}
	}

	pollReq := httptest.NewRequest("GET", "/api/v1/compare/"+created.Code, nil)
	pollResp, err := app.Test(pollReq)
	if err != nil {
		t.Fatal(err)
	}
	defer pollResp.Body.Close()
	var sess compare.CompareSession
	if err := json.NewDecoder(pollResp.Body).Decode(&sess); err != nil {
		t.Fatal(err)
	}
	if sess.Diagnostics == nil || sess.Diagnostics.Proxy == nil || sess.Diagnostics.Proxy.SystemHost != "127.0.0.1:7890" {
		t.Fatalf("unexpected diagnostics in polled session: %+v", sess.Diagnostics)
	}
	if len(sess.Diagnostics.AIProbes) != 2 || sess.Diagnostics.AIProbes[1].Status != "restricted" {
		t.Fatalf("unexpected ai_probes: %+v", sess.Diagnostics.AIProbes)
	}

	badReq := httptest.NewRequest("POST", "/c/"+created.Code, bytes.NewBufferString("{bad"))
	badReq.Header.Set("Content-Type", "application/json")
	badReq.Header.Set("X-Real-IP", "113.87.12.34")
	badResp, err := app.Test(badReq)
	if err != nil {
		t.Fatal(err)
	}
	defer badResp.Body.Close()
	if badResp.StatusCode != fiber.StatusBadRequest {
		t.Fatalf("invalid JSON status = %d, want 400", badResp.StatusCode)
	}

	nfReq := httptest.NewRequest("POST", "/c/zzzzzz?lang=en-US", nil)
	nfResp, err := app.Test(nfReq)
	if err != nil {
		t.Fatal(err)
	}
	defer nfResp.Body.Close()
	nfBytes, _ := io.ReadAll(nfResp.Body)
	if nfResp.StatusCode != fiber.StatusNotFound ||
		!strings.Contains(string(nfBytes), "Pairing code not found") ||
		!strings.Contains(string(nfBytes), "curl https://detectradar.com/api/v1/ip") {
		t.Fatalf("lang=en-US not-found response = %d %q", nfResp.StatusCode, string(nfBytes))
	}

	shReq := httptest.NewRequest("GET", "/c/probe.sh", nil)
	shReq.Host = "detectradar.com"
	shResp, err := app.Test(shReq)
	if err != nil {
		t.Fatal(err)
	}
	defer shResp.Body.Close()
	shBytes, _ := io.ReadAll(shResp.Body)
	if shResp.StatusCode != fiber.StatusOK || !strings.Contains(shResp.Header.Get("Content-Type"), "text/plain") {
		t.Fatalf("probe.sh status=%d ct=%q", shResp.StatusCode, shResp.Header.Get("Content-Type"))
	}
	if !strings.Contains(string(shBytes), "https://detectradar.com") ||
		strings.Contains(string(shBytes), probeScriptOriginPlaceholder) ||
		strings.Contains(string(shBytes), probeScriptCodePlaceholder) {
		t.Fatalf("probe.sh placeholder substitution failed")
	}

	psReq := httptest.NewRequest("GET", "/c/probe.ps1", nil)
	psReq.Host = "detectradar.com"
	psResp, err := app.Test(psReq)
	if err != nil {
		t.Fatal(err)
	}
	defer psResp.Body.Close()
	psBytes, _ := io.ReadAll(psResp.Body)
	if psResp.StatusCode != fiber.StatusOK ||
		!strings.Contains(string(psBytes), "https://detectradar.com") ||
		strings.Contains(string(psBytes), probeScriptCodePlaceholder) {
		t.Fatalf("probe.ps1 failed: status=%d", psResp.StatusCode)
	}

	boundSHReq := httptest.NewRequest("GET", "/c/"+created.Code+".sh", nil)
	boundSHReq.Host = "detectradar.com"
	boundSHResp, err := app.Test(boundSHReq)
	if err != nil {
		t.Fatal(err)
	}
	defer boundSHResp.Body.Close()
	boundSHBytes, _ := io.ReadAll(boundSHResp.Body)
	if boundSHResp.StatusCode != fiber.StatusOK ||
		!strings.Contains(boundSHResp.Header.Get("Cache-Control"), "no-store") ||
		!strings.Contains(string(boundSHBytes), created.Code) ||
		strings.Contains(string(boundSHBytes), probeScriptOriginPlaceholder) ||
		strings.Contains(string(boundSHBytes), probeScriptCodePlaceholder) {
		t.Fatalf("bound .sh failed: status=%d cc=%q", boundSHResp.StatusCode, boundSHResp.Header.Get("Cache-Control"))
	}

	boundPSReq := httptest.NewRequest("GET", "/c/"+created.Code+".ps1", nil)
	boundPSReq.Host = "detectradar.com"
	boundPSResp, err := app.Test(boundPSReq)
	if err != nil {
		t.Fatal(err)
	}
	defer boundPSResp.Body.Close()
	boundPSBytes, _ := io.ReadAll(boundPSResp.Body)
	if boundPSResp.StatusCode != fiber.StatusOK ||
		!strings.Contains(boundPSResp.Header.Get("Cache-Control"), "no-store") ||
		!strings.Contains(string(boundPSBytes), `"`+created.Code+`"`) ||
		strings.Contains(string(boundPSBytes), probeScriptOriginPlaceholder) ||
		strings.Contains(string(boundPSBytes), probeScriptCodePlaceholder) {
		t.Fatalf("bound .ps1 failed: status=%d cc=%q", boundPSResp.StatusCode, boundPSResp.Header.Get("Cache-Control"))
	}

	badScriptReq := httptest.NewRequest("GET", "/c/bad!code.ps1", nil)
	badScriptResp, err := app.Test(badScriptReq)
	if err != nil {
		t.Fatal(err)
	}
	defer badScriptResp.Body.Close()
	if badScriptResp.StatusCode != fiber.StatusNotFound {
		t.Fatalf("bad bound script status = %d, want 404", badScriptResp.StatusCode)
	}

	localReq := httptest.NewRequest("GET", "/c/probe.sh", nil)
	localReq.Host = "127.0.0.1:4321"
	localResp, err := app.Test(localReq)
	if err != nil {
		t.Fatal(err)
	}
	defer localResp.Body.Close()
	localBytes, _ := io.ReadAll(localResp.Body)
	if !strings.Contains(string(localBytes), `BASE="http://127.0.0.1:4321"`) {
		t.Fatalf("local probe.sh origin failed:\n%s", string(localBytes[:min(200, len(localBytes))]))
	}

	injReq := httptest.NewRequest("GET", "/c/probe.sh", nil)
	injReq.Host = `127.0.0.1:4321";evil`
	injResp, err := app.Test(injReq)
	if err != nil {
		t.Fatal(err)
	}
	defer injResp.Body.Close()
	injBytes, _ := io.ReadAll(injResp.Body)
	if strings.Contains(string(injBytes), `evil`) {
		t.Fatalf("malicious Host leaked into probe.sh")
	}

	if shPath, lookErr := exec.LookPath("sh"); lookErr == nil {
		scriptSrc := string(shBytes)
		startIdx := strings.Index(scriptSrc, "json_escape() {")
		endIdx := strings.Index(scriptSrc, "sanitize_proxy_url() {")
		pjIdx := strings.Index(scriptSrc, "probe_json() {")
		pjEnd := strings.Index(scriptSrc, "PAYLOAD=")
		if startIdx < 0 || endIdx < 0 || pjIdx < 0 || pjEnd < 0 {
			t.Fatalf("could not locate shell JSON helpers in probe.sh")
		}
		harness := scriptSrc[startIdx:endIdx] + "\n" + scriptSrc[pjIdx:pjEnd] + "\n" +
			`probe_json claude_code timeout "000" "" "curl	\"28\"` + "\n" + `"`
		out, runErr := exec.Command(shPath, "-c", harness).CombinedOutput()
		if runErr != nil {
			t.Fatalf("shell helper execution failed: %v\n%s", runErr, string(out))
		}
		var item compare.AIProbeItem
		if err := json.Unmarshal(out, &item); err != nil {
			t.Fatalf("probe_json emitted invalid JSON for 000/empty latency: %v\nraw=%s", err, string(out))
		}
		if item.HTTPStatus != 0 || item.LatencyMS != 0 || item.Status != "timeout" {
			t.Fatalf("unexpected decoded probe item: %+v (raw=%s)", item, string(out))
		}
	}
}
