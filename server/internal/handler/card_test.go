package handler

import (
	"detect-radar/internal/ipintel"
	"detect-radar/internal/netprobe"
	"encoding/xml"
	"io"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gofiber/fiber/v2"

	"detect-radar/internal/adapter"
	"detect-radar/internal/model"
)

func newCardTestApp(t *testing.T, localIntel model.IPIntel, tcpMeta *netprobe.TCPConnMeta) (*fiber.App, *stubAdapter) {
	t.Helper()
	local := &stubAdapter{
		name:  "local",
		tier:  "L1",
		intel: localIntel,
	}
	remote := &stubAdapter{
		name: "ipapiis",
		tier: "L3",
		intel: model.IPIntel{
			Country: "US",
			City:    "RemoteCity",
			Source:  "ipapiis",
			Tier:    "L3",
		},
	}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)
	reg.AddRemote(remote)

	svc := ipintel.NewIPIntelService(reg, nil, nil, nil, nil)
	svc.SetL3DailyLimit(10)
	h := NewIPIntelHandler(svc)
	h.inspectTCP = func(*fiber.Ctx) *netprobe.TCPConnMeta {
		return tcpMeta
	}

	app := fiber.New(fiber.Config{
		EnableTrustedProxyCheck: true,
		TrustedProxies:          []string{"0.0.0.0/0"},
		ProxyHeader:             "X-Real-IP",
		EnableIPValidation:      true,
	})
	app.Get("/api/v1/card.svg", h.GetMyIPCardSVG)
	return app, remote
}

func assertValidSVG(t *testing.T, body string) {
	t.Helper()
	var doc struct {
		XMLName xml.Name `xml:"svg"`
	}
	if err := xml.Unmarshal([]byte(body), &doc); err != nil {
		t.Fatalf("invalid SVG XML: %v\n%s", err, body)
	}
}

func TestGetMyIPCardSVG_LocalOnlyAndHeaders(t *testing.T) {
	ratio := 42.6
	app, remote := newCardTestApp(t, model.IPIntel{
		Country:      "US",
		CountryName:  "United States",
		City:         "Los Angeles",
		GeoZH:        &model.LocalizedGeo{CountryName: "美国", City: "洛杉矶"},
		GeoEN:        &model.LocalizedGeo{CountryName: "United States", City: "Los Angeles"},
		ASN:          "AS64500",
		Org:          "Example & Sons <Cloud>",
		UsageType:    "hosting",
		UsageTypeRaw: "datacenter",
		IsHosting:    true,
		HumanRatio:   &ratio,
		Source:       "local",
		Tier:         "L1+L2",
	}, &netprobe.TCPConnMeta{
		PeerMSS:   1460,
		EstMTU:    1500,
		ServerMTU: 1500,
		IPVersion: 4,
	})

	req := httptest.NewRequest("GET", "/api/v1/card.svg?deep=true&lang=zh&theme=dark&style=card", nil)
	req.Header.Set("X-Real-IP", "203.0.113.42")
	resp, err := app.Test(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != fiber.StatusOK {
		t.Fatalf("status = %d, want 200", resp.StatusCode)
	}
	if remote.calls.Load() != 0 {
		t.Fatalf("remote L3 adapter calls = %d, want 0 even when deep=true", remote.calls.Load())
	}
	if ct := resp.Header.Get("Content-Type"); !strings.Contains(ct, "image/svg+xml") {
		t.Fatalf("Content-Type = %q, want image/svg+xml", ct)
	}
	if cc := resp.Header.Get("Cache-Control"); !strings.Contains(cc, "no-store") {
		t.Fatalf("Cache-Control = %q, want no-store", cc)
	}
	if xr := resp.Header.Get("X-Robots-Tag"); xr != "noindex, nofollow" {
		t.Fatalf("X-Robots-Tag = %q, want noindex, nofollow", xr)
	}
	if corp := resp.Header.Get("Cross-Origin-Resource-Policy"); corp != "cross-origin" {
		t.Fatalf("Cross-Origin-Resource-Policy = %q, want cross-origin", corp)
	}
	if vary := resp.Header.Get("Vary"); strings.Contains(strings.ToLower(vary), "accept-language") {
		t.Fatalf("Vary = %q must not advertise Accept-Language when lang is query-only", vary)
	}

	raw, _ := io.ReadAll(resp.Body)
	body := string(raw)
	assertValidSVG(t, body)

	for _, want := range []string{
		"203.0.113.42",
		"AS64500",
		"Example &amp; Sons &lt;Cloud&gt;",
		"42.6%",
		"1500",
		"detectradar.com",
	} {
		if !strings.Contains(body, want) {
			t.Errorf("SVG missing %q", want)
		}
	}
}

func TestGetMyIPCardSVG_CompactLightMaskedEN(t *testing.T) {
	ratio := 81.2
	app, _ := newCardTestApp(t, model.IPIntel{
		Country:      "JP",
		CountryName:  "Japan",
		City:         "Tokyo",
		GeoEN:        &model.LocalizedGeo{CountryName: "Japan", City: "Tokyo"},
		ASN:          "AS64512",
		ISP:          "Example Fiber",
		UsageType:    "isp",
		UsageTypeRaw: "residential",
		HumanRatio:   &ratio,
		Source:       "local",
		Tier:         "L1",
	}, &netprobe.TCPConnMeta{
		PeerMSS:   1452,
		EstMTU:    1492,
		ServerMTU: 1500,
		IPVersion: 4,
	})

	req := httptest.NewRequest("GET", "/api/v1/card.svg?lang=en&theme=light&style=compact&mask=1&radar=0&mtu=0", nil)
	req.Header.Set("X-Real-IP", "198.51.100.77")
	resp, err := app.Test(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()

	raw, _ := io.ReadAll(resp.Body)
	body := string(raw)
	assertValidSVG(t, body)

	if strings.Contains(body, "198.51.100.77") {
		t.Errorf("masked SVG leaked full IP")
	}
	if !strings.Contains(body, "198.51.*.*") {
		t.Errorf("masked SVG missing masked IP")
	}
	if !strings.Contains(body, `height="92"`) {
		t.Errorf("compact SVG missing height 92")
	}
	if strings.Contains(body, "81%") || strings.Contains(body, "MTU") {
		t.Errorf("SVG should omit radar and mtu when radar=0&mtu=0")
	}
	if !strings.Contains(body, "detectradar.com/en/") {
		t.Errorf("EN SVG missing detectradar.com/en/")
	}
}

func TestGetMyIPCardSVG_PrivateIP(t *testing.T) {
	app, _ := newCardTestApp(t, model.IPIntel{}, nil)
	req := httptest.NewRequest("GET", "/api/v1/card.svg?lang=en", nil)
	req.Header.Set("X-Real-IP", "127.0.0.1")
	resp, err := app.Test(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()

	raw, _ := io.ReadAll(resp.Body)
	body := string(raw)
	assertValidSVG(t, body)
	if !strings.Contains(body, "127.0.0.1") || !strings.Contains(body, "Private") {
		t.Errorf("private IP SVG missing expected fallback labels")
	}
}
