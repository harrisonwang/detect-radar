package handler

import (
	"context"
	"detect-radar/internal/ipintel"
	"detect-radar/internal/netprobe"
	"encoding/json"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/gofiber/fiber/v2"

	"detect-radar/internal/adapter"
	"detect-radar/internal/model"
)

type stubAdapter struct {
	name  string
	tier  string
	intel model.IPIntel
	calls atomic.Int32
}

func (s *stubAdapter) Name() string { return s.name }
func (s *stubAdapter) Tier() string { return s.tier }
func (s *stubAdapter) Lookup(_ context.Context, ip string) (*model.IPIntel, error) {
	s.calls.Add(1)
	cp := s.intel
	if cp.IP == "" {
		cp.IP = ip
	}
	return &cp, nil
}

func TestGetMyIPIntel_BackendAutoPolicyAndNoStoreHeader(t *testing.T) {
	local := &stubAdapter{
		name: "local",
		tier: "L1",
		intel: model.IPIntel{
			Country: "US",
			City:    "Los Angeles",
			ASN:     "AS64500",
			Org:     "Example Network",
			Source:  "local",
			Tier:    "L1",
		},
	}
	remote := &stubAdapter{
		name: "ipapiis",
		tier: "L3",
		intel: model.IPIntel{
			Country:      "US",
			City:         "San Jose",
			ASN:          "AS64500",
			Org:          "Example Network",
			UsageTypeRaw: "residential",
			IsVPN:        true,
			Source:       "ipapiis",
			Tier:         "L3",
		},
	}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	reg.AddRemote(remote)

	svc := ipintel.NewIPIntelService(reg, nil, nil, nil, nil)
	svc.SetL3DailyLimit(1)
	h := NewIPIntelHandler(svc)

	app := fiber.New(fiber.Config{
		EnableTrustedProxyCheck: true,
		TrustedProxies:          []string{"0.0.0.0/0"},
		ProxyHeader:             "X-Real-IP",
		EnableIPValidation:      true,
	})
	app.Get("/api/v1/ip", h.GetMyIPIntel)

	// 后端按离线判定与配额自行决策：忽略外部 ?deep=false，对未解析段自动补查一次 L3
	req := httptest.NewRequest("GET", "/api/v1/ip?deep=false&source=unknown", nil)
	req.Header.Set("X-Real-IP", "8.8.8.8")
	resp, err := app.Test(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != fiber.StatusOK {
		t.Fatalf("status = %d, want 200", resp.StatusCode)
	}
	if cc := resp.Header.Get("Cache-Control"); !strings.Contains(cc, "no-store") {
		t.Errorf("Cache-Control = %q, want no-store", cc)
	}
	if remote.calls.Load() != 1 {
		t.Fatalf("unresolved GET /api/v1/ip should auto-invoke L3 once under backend policy, got %d calls", remote.calls.Load())
	}

	var body model.IPIntel
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
		t.Fatal(err)
	}
	if body.IP != "8.8.8.8" || body.Tier != "L1+L3" {
		t.Errorf("got IP=%q Tier=%q, want 8.8.8.8 / L1+L3", body.IP, body.Tier)
	}

	// 配额耗尽后即便显式传 ?deep=true 也不得突破每日上限，平稳降级 L1
	deepReq := httptest.NewRequest("GET", "/api/v1/ip?deep=true", nil)
	deepReq.Header.Set("X-Real-IP", "8.8.4.4")
	deepResp, err := app.Test(deepReq)
	if err != nil {
		t.Fatal(err)
	}
	defer deepResp.Body.Close()
	if deepResp.StatusCode != fiber.StatusOK {
		t.Fatalf("quota-limited status = %d, want 200", deepResp.StatusCode)
	}
	if remote.calls.Load() != 1 {
		t.Fatalf("daily L3 limit = 1 must block further remote calls even with ?deep=true, got %d", remote.calls.Load())
	}
}

func TestGetMyIPText_PlainFormatAndAutoPolicy(t *testing.T) {
	ratio := 81.5
	local := &stubAdapter{
		name: "local",
		tier: "L1",
		intel: model.IPIntel{
			Country:     "US",
			CountryName: "美国",
			Region:      "California",
			City:        "Los Angeles",
			ASN:         "7922",
			Org:         "Comcast Cable",
			UsageType:   "isp",
			HumanRatio:  &ratio,
			Source:      "local",
			Tier:        "L1",
		},
	}
	remote := &stubAdapter{
		name: "ipapiis",
		tier: "L3",
		intel: model.IPIntel{
			Country:      "US",
			CountryName:  "美国",
			Region:       "California",
			City:         "San Jose",
			ASN:          "AS64500",
			Org:          "Example Hosting",
			UsageTypeRaw: "hosting",
			IsHosting:    true,
			IsVPN:        true,
			Source:       "ipapiis",
			Tier:         "L3",
		},
	}
	regLocal := adapter.NewRegistry()
	regLocal.SetLocal(local)

	svcLocal := ipintel.NewIPIntelService(regLocal, nil, nil, nil, nil)
	hLocal := NewIPIntelHandler(svcLocal)

	app := fiber.New(fiber.Config{
		EnableTrustedProxyCheck: true,
		TrustedProxies:          []string{"0.0.0.0/0"},
		ProxyHeader:             "X-Real-IP",
		EnableIPValidation:      true,
	})
	app.Get("/api/v1/ip/text", hLocal.GetMyIPText)

	// 1. 纯本地库场景：标准头 + 人类流量输出
	req := httptest.NewRequest("GET", "/api/v1/ip/text", nil)
	req.Header.Set("X-Real-IP", "73.162.1.1")
	resp, err := app.Test(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != fiber.StatusOK {
		t.Fatalf("status = %d, want 200", resp.StatusCode)
	}
	if ct := resp.Header.Get("Content-Type"); !strings.Contains(ct, "text/plain") || !strings.Contains(ct, "utf-8") {
		t.Errorf("Content-Type = %q, want text/plain; charset=utf-8", ct)
	}
	if cc := resp.Header.Get("Cache-Control"); !strings.Contains(cc, "no-store") {
		t.Errorf("Cache-Control = %q, want no-store", cc)
	}
	if xr := resp.Header.Get("X-Robots-Tag"); !strings.Contains(xr, "noindex") {
		t.Errorf("X-Robots-Tag = %q, want noindex", xr)
	}
	if vary := resp.Header.Get("Vary"); !strings.Contains(vary, "User-Agent") {
		t.Errorf("Vary = %q, want User-Agent", vary)
	}
	buf := make([]byte, 4096)
	n, _ := resp.Body.Read(buf)
	body := string(buf[:n])
	for _, want := range []string{
		"IP:       73.162.1.1",
		"地区:     美国 · California · Los Angeles (US)",
		"运营商:   Comcast (AS7922)",
		"类型:     综合运营商",
		"网段真人占比: 81.5%（Cloudflare Radar 近 30 天 ASN 统计）",
		"更多检测: https://detectradar.com/",
	} {
		if !strings.Contains(body, want) {
			t.Errorf("body missing %q:\n%s", want, body)
		}
	}

	// 2. 私有 IP 场景
	privReq := httptest.NewRequest("GET", "/api/v1/ip/text", nil)
	privReq.Header.Set("X-Real-IP", "192.168.1.1")
	privResp, err := app.Test(privReq)
	if err != nil {
		t.Fatal(err)
	}
	defer privResp.Body.Close()
	pn, _ := privResp.Body.Read(buf)
	privBody := string(buf[:pn])
	if !strings.Contains(privBody, "内网地址 (LOCAL)") || !strings.Contains(privBody, "类型:     内网地址") || strings.Contains(privBody, "(RSV)") {
		t.Errorf("unexpected private IP body:\n%s", privBody)
	}
	if strings.Contains(privBody, "网段真人占比") {
		t.Errorf("private IP should omit 网段真人占比 line:\n%s", privBody)
	}

	// 3. 配置远程适配器后，后端按策略自动对未解析段补查 L3 并附加 [VPN] 标记（无需传 ?deep=true）
	regRemote := adapter.NewRegistry()
	regRemote.SetLocal(local)
	regRemote.AddRemote(remote)
	svcRemote := ipintel.NewIPIntelService(regRemote, nil, nil, nil, nil)
	svcRemote.SetL3DailyLimit(1)
	hRemote := NewIPIntelHandler(svcRemote)
	appRemote := fiber.New(fiber.Config{
		EnableTrustedProxyCheck: true,
		TrustedProxies:          []string{"0.0.0.0/0"},
		ProxyHeader:             "X-Real-IP",
		EnableIPValidation:      true,
	})
	appRemote.Get("/api/v1/ip/text", hRemote.GetMyIPText)

	deepReq := httptest.NewRequest("GET", "/api/v1/ip/text", nil)
	deepReq.Header.Set("X-Real-IP", "8.8.4.4")
	deepResp, err := appRemote.Test(deepReq)
	if err != nil {
		t.Fatal(err)
	}
	defer deepResp.Body.Close()
	if remote.calls.Load() != 1 {
		t.Fatalf("unresolved GET /api/v1/ip/text should auto-invoke L3 once under backend policy, got %d", remote.calls.Load())
	}
	dn, _ := deepResp.Body.Read(buf)
	deepBody := string(buf[:dn])
	if !strings.Contains(deepBody, "数据中心 [VPN]") {
		t.Errorf("auto-deep body missing hosting + [VPN]:\n%s", deepBody)
	}

	enReq := httptest.NewRequest("GET", "/api/v1/ip/text?lang=en", nil)
	enReq.Header.Set("X-Real-IP", "73.162.1.1")
	enResp, err := app.Test(enReq)
	if err != nil {
		t.Fatal(err)
	}
	defer enResp.Body.Close()
	if vary := enResp.Header.Get("Vary"); vary != "User-Agent, Accept" {
		t.Errorf("Vary = %q, want %q", vary, "User-Agent, Accept")
	}
	enN, _ := enResp.Body.Read(buf)
	enBody := string(buf[:enN])
	for _, want := range []string{
		"DetectRadar · Terminal Egress",
		"IP:            73.162.1.1",
		"ISP / Org:     Comcast (AS7922)",
		"Type:          ISP",
		"ASN Human:     81.5% (Cloudflare Radar 30d ASN)",
		"Full Check:    https://detectradar.com/en/",
	} {
		if !strings.Contains(enBody, want) {
			t.Errorf("en body missing %q:\n%s", want, enBody)
		}
	}

	hdrReq := httptest.NewRequest("GET", "/api/v1/ip/text", nil)
	hdrReq.Header.Set("X-Real-IP", "73.162.1.1")
	hdrReq.Header.Set("Accept-Language", "en-US,en;q=0.9")
	hdrResp, err := app.Test(hdrReq)
	if err != nil {
		t.Fatal(err)
	}
	defer hdrResp.Body.Close()
	hdrN, _ := hdrResp.Body.Read(buf)
	if hdrBody := string(buf[:hdrN]); !strings.Contains(hdrBody, "DetectRadar 检测雷达 · 终端出口") {
		t.Errorf("Accept-Language without ?lang= should stay zh, got:\n%s", hdrBody)
	}
}

func TestGetMyIPIntel_RejectsSpoofedXFFWithXRealIP(t *testing.T) {
	local := &stubAdapter{
		name: "local",
		tier: "L1",
		intel: model.IPIntel{
			Country: "US",
			City:    "Los Angeles",
			ASN:     "AS7922",
			Org:     "Comcast",
			Source:  "local",
			Tier:    "L1",
		},
	}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	svc := ipintel.NewIPIntelService(reg, nil, nil, nil, nil)
	h := NewIPIntelHandler(svc)

	app := fiber.New(fiber.Config{
		EnableTrustedProxyCheck: true,
		TrustedProxies:          []string{"0.0.0.0", "127.0.0.1"},
		ProxyHeader:             "X-Real-IP",
		EnableIPValidation:      true,
	})
	app.Get("/api/v1/ip", h.GetMyIPIntel)

	req := httptest.NewRequest("GET", "/api/v1/ip", nil)
	req.Header.Set("X-Forwarded-For", "8.8.8.8")
	req.Header.Set("X-Real-IP", "73.162.1.1")
	resp, err := app.Test(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()

	var body model.IPIntel
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
		t.Fatal(err)
	}
	if body.IP != "73.162.1.1" {
		t.Fatalf("IP = %q, want 73.162.1.1 (spoofed XFF must be ignored)", body.IP)
	}

	reqNoReal := httptest.NewRequest("GET", "/api/v1/ip", nil)
	reqNoReal.Header.Set("X-Forwarded-For", "8.8.8.8")
	resp2, err := app.Test(reqNoReal)
	if err != nil {
		t.Fatal(err)
	}
	defer resp2.Body.Close()

	var body2 model.IPIntel
	if err := json.NewDecoder(resp2.Body).Decode(&body2); err != nil {
		t.Fatal(err)
	}
	if body2.IP == "8.8.8.8" {
		t.Fatalf("spoofed XFF leaked into IP lookup: %+v", body2)
	}
}

func TestGetMyIPIntelAndText_WithTCPConnectionMeta(t *testing.T) {
	local := &stubAdapter{
		name: "local",
		tier: "L1",
		intel: model.IPIntel{
			Country:     "JP",
			CountryName: "日本",
			City:        "Tokyo",
			ASN:         "AS212238",
			Org:         "Datacamp",
			IsHosting:   true,
			UsageType:   "hosting",
			Source:      "local",
			Tier:        "L1",
		},
	}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	svc := ipintel.NewIPIntelService(reg, nil, nil, nil, nil)
	h := NewIPIntelHandler(svc)

	var currentMeta *netprobe.TCPConnMeta
	h.inspectTCP = func(_ *fiber.Ctx) *netprobe.TCPConnMeta {
		return currentMeta
	}

	app := fiber.New(fiber.Config{
		EnableTrustedProxyCheck: true,
		TrustedProxies:          []string{"0.0.0.0/0"},
		ProxyHeader:             "X-Real-IP",
		EnableIPValidation:      true,
	})
	app.Get("/api/v1/ip", h.GetMyIPIntel)
	app.Get("/api/v1/ip/text", h.GetMyIPText)

	currentMeta = &netprobe.TCPConnMeta{
		PeerMSS:   1340,
		EstMTU:    1380,
		ServerMTU: 1500,
		IPVersion: 4,
	}

	req := httptest.NewRequest("GET", "/api/v1/ip", nil)
	req.Header.Set("X-Real-IP", "45.83.220.11")
	resp, err := app.Test(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()

	var body model.IPIntel
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
		t.Fatal(err)
	}
	if body.Connection == nil {
		t.Fatalf("expected connection info in /api/v1/ip response")
	}
	if body.Connection.EstMTU != 1380 || body.Connection.PeerMSS != 1340 || body.Connection.Characteristic != model.ConnCharSuspectedTunneling {
		t.Fatalf("unexpected connection info: %+v", body.Connection)
	}

	buf := make([]byte, 4096)
	txtReq := httptest.NewRequest("GET", "/api/v1/ip/text", nil)
	txtReq.Header.Set("X-Real-IP", "45.83.220.11")
	txtResp, err := app.Test(txtReq)
	if err != nil {
		t.Fatal(err)
	}
	defer txtResp.Body.Close()
	n, _ := txtResp.Body.Read(buf)
	zhBody := string(buf[:n])
	if !strings.Contains(zhBody, "估算 MTU: 1380（MSS 1340 · 疑似 VPN）") {
		t.Errorf("zh text missing Est. MTU line:\n%s", zhBody)
	}

	enReq := httptest.NewRequest("GET", "/api/v1/ip/text?lang=en", nil)
	enReq.Header.Set("X-Real-IP", "45.83.220.11")
	enResp, err := app.Test(enReq)
	if err != nil {
		t.Fatal(err)
	}
	defer enResp.Body.Close()
	enN, _ := enResp.Body.Read(buf)
	enBody := string(buf[:enN])
	if !strings.Contains(enBody, "Est. MTU:      1380 (MSS 1340 · Suspected VPN)") {
		t.Errorf("en text missing Est. MTU line:\n%s", enBody)
	}

	currentMeta = &netprobe.TCPConnMeta{
		PeerMSS:    1420,
		EstMTU:     1460,
		ServerMTU:  1460,
		MTUClamped: true,
		IPVersion:  4,
	}
	clampedReq := httptest.NewRequest("GET", "/api/v1/ip", nil)
	clampedReq.Header.Set("X-Real-IP", "45.83.220.11")
	clampedResp, err := app.Test(clampedReq)
	if err != nil {
		t.Fatal(err)
	}
	defer clampedResp.Body.Close()
	var clampedBody model.IPIntel
	if err := json.NewDecoder(clampedResp.Body).Decode(&clampedBody); err != nil {
		t.Fatal(err)
	}
	if clampedBody.Connection == nil || !clampedBody.Connection.MTUClamped || clampedBody.Connection.Characteristic != "" {
		t.Fatalf("clamped connection should suppress characteristic, got: %+v", clampedBody.Connection)
	}
}

func TestGetMyIPText_MarkdownBBCodeAndReputation(t *testing.T) {
	ratio := 29.0
	local := &stubAdapter{
		name: "local",
		tier: "L1",
		intel: model.IPIntel{
			Country:     "US",
			CountryName: "美国",
			Region:      "California",
			City:        "Los Angeles",
			ASN:         "AS906",
			ISP:         "DMIT",
			Org:         "DMIT Cloud Services",
			IsHosting:   true,
			UsageType:   "hosting",
			HumanRatio:  &ratio,
			Source:      "local",
			Tier:        "L1",
		},
	}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	svc := ipintel.NewIPIntelService(reg, nil, nil, nil, nil)
	h := NewIPIntelHandler(svc)
	h.reputationCheck = func(_ context.Context, ip string) *model.ReputationResult {
		return &model.ReputationResult{
			IP:               ip,
			BlacklistHit:     false,
			BlacklistSources: nil,
		}
	}

	app := fiber.New(fiber.Config{
		EnableTrustedProxyCheck: true,
		TrustedProxies:          []string{"0.0.0.0/0"},
		ProxyHeader:             "X-Real-IP",
		EnableIPValidation:      true,
	})
	app.Get("/api/v1/ip/text", h.GetMyIPText)

	readBody := func(target string) (string, string) {
		req := httptest.NewRequest("GET", target, nil)
		req.Header.Set("X-Real-IP", "69.63.208.30")
		resp, err := app.Test(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		buf := make([]byte, 4096)
		n, _ := resp.Body.Read(buf)
		return string(buf[:n]), resp.Header.Get("Content-Type")
	}

	plainZH, _ := readBody("/api/v1/ip/text")
	if !strings.Contains(plainZH, "黑名单:   未命中") || !strings.Contains(plainZH, "?format=md") {
		t.Errorf("plain ZH missing blocklist or forum hint:\n%s", plainZH)
	}

	mdZH, mdCT := readBody("/api/v1/ip/text?format=md")
	if !strings.Contains(mdCT, "text/markdown") {
		t.Errorf("md Content-Type = %q, want text/markdown", mdCT)
	}
	for _, want := range []string{
		"| 项目 | 结果 |",
		"`69.63.*.*`",
		"DMIT (`AS906`)",
		"29.0%（Cloudflare Radar）",
		"| 黑名单 | 未命中 |",
		"[DetectRadar 检测雷达](https://detectradar.com/)",
	} {
		if !strings.Contains(mdZH, want) {
			t.Errorf("md ZH missing %q:\n%s", want, mdZH)
		}
	}
	if strings.Contains(mdZH, "69.63.208.30") {
		t.Errorf("md ZH leaked unmasked IP:\n%s", mdZH)
	}

	mdUnmasked, _ := readBody("/api/v1/ip/text?format=md&mask=0")
	if !strings.Contains(mdUnmasked, "`69.63.208.30`") {
		t.Errorf("md mask=0 should include full IP:\n%s", mdUnmasked)
	}

	bbcEN, _ := readBody("/api/v1/ip/text?lang=en&format=bbcode")
	for _, want := range []string{
		"[b]DetectRadar · Exit Check[/b]",
		"Exit IP: 69.63.*.*",
		"Blocklists: Clean",
		"[url=https://detectradar.com/en/]DetectRadar[/url]",
	} {
		if !strings.Contains(bbcEN, want) {
			t.Errorf("bbcode EN missing %q:\n%s", want, bbcEN)
		}
	}

	if got := maskDisplayIP("2400:cb00:1407:1024::6816:c29b"); got != "2400:cb00:*" {
		t.Errorf("maskDisplayIP IPv6 = %q, want 2400:cb00:*", got)
	}
}
