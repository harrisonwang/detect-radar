package handler

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http/httptest"
	"net/netip"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/gofiber/fiber/v2"
	_ "modernc.org/sqlite"

	"detect-radar/internal/adapter"
	"detect-radar/internal/model"
	"detect-radar/internal/service"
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

func TestGetMyIPIntel_DefaultLocalOnlyAndNoStoreHeader(t *testing.T) {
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

	svc := service.NewIPIntelService(reg, nil, nil, nil, nil)
	svc.SetL3DailyLimit(10)
	h := NewIPIntelHandler(svc)

	app := fiber.New(fiber.Config{
		EnableTrustedProxyCheck: true,
		TrustedProxies:          []string{"0.0.0.0/0"},
		ProxyHeader:             "X-Real-IP",
		EnableIPValidation:      true,
	})
	app.Get("/api/v1/ip", h.GetMyIPIntel)

	// 默认调用：禁止客户端缓存，且不得触发 L3 远程 API
	req := httptest.NewRequest("GET", "/api/v1/ip", nil)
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
	if remote.calls.Load() != 0 {
		t.Fatalf("default GET /api/v1/ip must not invoke L3 remote adapter, got %d calls", remote.calls.Load())
	}

	var body model.IPIntel
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
		t.Fatal(err)
	}
	if body.IP != "8.8.8.8" || body.Tier != "L1" {
		t.Errorf("got IP=%q Tier=%q, want 8.8.8.8 / L1", body.IP, body.Tier)
	}

	// 显式 ?deep=true 才允许触发 L3
	deepReq := httptest.NewRequest("GET", "/api/v1/ip?deep=true", nil)
	deepReq.Header.Set("X-Real-IP", "8.8.8.8")
	deepResp, err := app.Test(deepReq)
	if err != nil {
		t.Fatal(err)
	}
	defer deepResp.Body.Close()
	if remote.calls.Load() != 1 {
		t.Fatalf("GET /api/v1/ip?deep=true should invoke L3 once, got %d", remote.calls.Load())
	}
}

func TestGetMyIPText_PlainFormatLocalOnlyAndDeep(t *testing.T) {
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
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	reg.AddRemote(remote)

	svc := service.NewIPIntelService(reg, nil, nil, nil, nil)
	svc.SetL3DailyLimit(10)
	h := NewIPIntelHandler(svc)

	app := fiber.New(fiber.Config{
		EnableTrustedProxyCheck: true,
		TrustedProxies:          []string{"0.0.0.0/0"},
		ProxyHeader:             "X-Real-IP",
		EnableIPValidation:      true,
	})
	app.Get("/api/v1/ip/text", h.GetMyIPText)

	// 1. 默认仅走本地库 + 标准头 + 人类流量输出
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
	if remote.calls.Load() != 0 {
		t.Fatalf("default GET /api/v1/ip/text must not invoke L3, got %d", remote.calls.Load())
	}
	buf := make([]byte, 4096)
	n, _ := resp.Body.Read(buf)
	body := string(buf[:n])
	for _, want := range []string{
		"IP:       73.162.1.1",
		"地区:     美国 · California · Los Angeles (US)",
		"运营商:   Comcast (AS7922)",
		"类型:     ISP",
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

	// 3. 显式 ?deep=true 触发 L3 并附加 [VPN] 标记
	deepReq := httptest.NewRequest("GET", "/api/v1/ip/text?deep=true", nil)
	deepReq.Header.Set("X-Real-IP", "8.8.4.4")
	deepResp, err := app.Test(deepReq)
	if err != nil {
		t.Fatal(err)
	}
	defer deepResp.Body.Close()
	if remote.calls.Load() != 1 {
		t.Fatalf("GET /api/v1/ip/text?deep=true should invoke L3 once, got %d", remote.calls.Load())
	}
	dn, _ := deepResp.Body.Read(buf)
	deepBody := string(buf[:dn])
	if !strings.Contains(deepBody, "数据中心 [VPN]") {
		t.Errorf("deep body missing hosting + [VPN]:\n%s", deepBody)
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
	svc := service.NewIPIntelService(reg, nil, nil, nil, nil)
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
	svc := service.NewIPIntelService(reg, nil, nil, nil, nil)
	h := NewIPIntelHandler(svc)

	var currentMeta *service.TCPConnMeta
	h.inspectTCP = func(_ *fiber.Ctx) *service.TCPConnMeta {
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

	currentMeta = &service.TCPConnMeta{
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
	if body.Connection.EstMTU != 1380 || body.Connection.PeerMSS != 1340 || body.Connection.Characteristic != service.ConnCharSuspectedTunneling {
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

	currentMeta = &service.TCPConnMeta{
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
	svc := service.NewIPIntelService(reg, nil, nil, nil, nil)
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

func TestLookupIP_Handler(t *testing.T) {
	// 1. Unconfigured serving DB returns 503
	hUnavail := NewIPIntelHandler(nil)
	app := fiber.New()
	app.Get("/api/v1/ip/lookup", hUnavail.LookupIP)

	resp, err := app.Test(httptest.NewRequest("GET", "/api/v1/ip/lookup?ip=1.1.1.1", nil))
	if err != nil {
		t.Fatal(err)
	}
	if resp.StatusCode != fiber.StatusServiceUnavailable {
		t.Fatalf("unconfigured status = %d, want 503", resp.StatusCode)
	}
	resp.Body.Close()

	// 2. Configured Schema 5 serving DB handles public hosting IP & rejects private IP
	dbPath := filepath.Join(t.TempDir(), "serving_handler.sqlite")
	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`
		CREATE TABLE ip_intel_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
		CREATE TABLE ip_intel_providers (provider_id INTEGER PRIMARY KEY, provider_key TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL DEFAULT '');
		CREATE TABLE ip_intel_asns (
			asn INTEGER PRIMARY KEY, as_name TEXT NOT NULL DEFAULT '', org_name TEXT NOT NULL DEFAULT '',
			domain TEXT NOT NULL DEFAULT '', country TEXT NOT NULL DEFAULT '', rir TEXT NOT NULL DEFAULT '',
			asn_type TEXT NOT NULL DEFAULT 'unknown', asn_role TEXT NOT NULL DEFAULT 'unknown',
			is_mixed_asn TINYINT NOT NULL DEFAULT 0, canonical_brand TEXT NOT NULL DEFAULT '',
			bgp_customer_cnt INTEGER NOT NULL DEFAULT 0, bgp_v4_prefix_cnt INTEGER NOT NULL DEFAULT 0, bgp_v6_prefix_cnt INTEGER NOT NULL DEFAULT 0
		) WITHOUT ROWID;
		CREATE TABLE ip_intel_orgs (
			org_id INTEGER PRIMARY KEY, org_name TEXT NOT NULL, domain TEXT NOT NULL DEFAULT '',
			country TEXT NOT NULL DEFAULT '', org_type TEXT NOT NULL DEFAULT ''
		) WITHOUT ROWID;
		CREATE TABLE ip_intel_ranges (
			ip_version TINYINT NOT NULL, ip_start BLOB NOT NULL, ip_end BLOB NOT NULL,
			asn INTEGER NOT NULL DEFAULT 0, registrant_id INTEGER NOT NULL DEFAULT 0, provider_id INTEGER NOT NULL DEFAULT 0,
			rir_id TINYINT NOT NULL DEFAULT 0, reg_country TEXT NOT NULL DEFAULT '',
			network_usage TINYINT NOT NULL DEFAULT 0, access_type TINYINT NOT NULL DEFAULT 0, status_code TINYINT NOT NULL DEFAULT 0,
			trait_mask INTEGER NOT NULL DEFAULT 0, flags_mask TINYINT NOT NULL DEFAULT 0, verdict_scope TINYINT NOT NULL DEFAULT 0,
			fallback_reason TINYINT NOT NULL DEFAULT 0, side_tag_mask TINYINT NOT NULL DEFAULT 0,
			confidence TINYINT NOT NULL DEFAULT 0, source_mask INTEGER NOT NULL DEFAULT 0,
			PRIMARY KEY (ip_version, ip_start)
		) WITHOUT ROWID;
		CREATE TABLE ip_intel_overlays (
			ip_version TINYINT NOT NULL, ip_start BLOB NOT NULL, ip_end BLOB NOT NULL,
			trait_bit INTEGER NOT NULL, provider_key TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '',
			confidence TINYINT NOT NULL DEFAULT 100, last_seen INTEGER NOT NULL DEFAULT 0,
			PRIMARY KEY (ip_version, ip_start, trait_bit, source)
		) WITHOUT ROWID;
		INSERT INTO ip_intel_meta VALUES ('schema_version', '5'), ('built_at', '1798552598'), ('l1_range_count', '1'), ('l2_overlay_count', '0'), ('asn_dict_count', '1'), ('org_dict_count', '0');
		INSERT INTO ip_intel_asns VALUES (24940, 'HETZNER-AS', 'Hetzner Online GmbH', 'hetzner.com', 'DE', 'ripencc', 'hosting', 'hosting', 0, 'hetzner', 0, 186, 94);
	`)
	if err != nil {
		t.Fatal(err)
	}
	s4 := netip.MustParseAddr("138.201.0.0").As4()
	e4 := netip.MustParseAddr("138.201.255.255").As4()
	if _, err := db.Exec(`INSERT INTO ip_intel_ranges VALUES (4, ?, ?, 24940, 0, 0, 2, 'DE', 5, 0, 1, 0, 0, 3, 0, 0, 95, 1)`, s4[:], e4[:]); err != nil {
		t.Fatal(err)
	}
	_ = db.Close()

	reader, err := service.OpenServingReader(dbPath)
	if err != nil {
		t.Fatal(err)
	}
	defer reader.Close()

	lookupSvc := service.NewIPLookupService(reader, nil, nil)
	h := NewIPIntelHandler(nil)
	h.SetLookupService(lookupSvc)

	app2 := fiber.New()
	app2.Get("/api/v1/ip/lookup", h.LookupIP)

	// Private IP -> 400
	respPriv, err := app2.Test(httptest.NewRequest("GET", "/api/v1/ip/lookup?ip=10.0.0.1", nil))
	if err != nil {
		t.Fatal(err)
	}
	if respPriv.StatusCode != fiber.StatusBadRequest {
		t.Fatalf("private IP status = %d, want 400", respPriv.StatusCode)
	}
	respPriv.Body.Close()

	// Public hosting IP -> 200 with canonical usage_type=hosting
	respOK, err := app2.Test(httptest.NewRequest("GET", "/api/v1/ip/lookup?ip=138.201.81.199", nil))
	if err != nil {
		t.Fatal(err)
	}
	defer respOK.Body.Close()
	if respOK.StatusCode != fiber.StatusOK {
		t.Fatalf("public IP status = %d, want 200", respOK.StatusCode)
	}
	var body map[string]any
	if err := json.NewDecoder(respOK.Body).Decode(&body); err != nil {
		t.Fatal(err)
	}
	if body["usage_type"] != "hosting" || body["cidr"] != "138.201.0.0/16" {
		t.Fatalf("unexpected lookup body: %+v", body)
	}
}
