package service

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"testing"

	"detect-radar/internal/model"
)

type goldenExpect struct {
	Grade         string   `json:"grade"`
	MustFire      []string `json:"must_fire"`
	MustNotFire   []string `json:"must_not_fire"`
	ExpectSuccess bool     `json:"expect_success"`
}

type componentInputs struct {
	ExitIP           string                `json:"exit_ip,omitempty"`
	DNSBL            map[string][]string   `json:"dnsbl,omitempty"`
	IsTorExit        bool                  `json:"is_tor_exit,omitempty"`
	BrowserTimezone  string                `json:"browser_timezone,omitempty"`
	BrowserLanguage  string                `json:"browser_language,omitempty"`
	BrowserLanguages []string              `json:"browser_languages,omitempty"`
	Platform         string                `json:"platform,omitempty"`
	PluginsLength    int                   `json:"plugins_length,omitempty"`
	Webdriver        *bool                 `json:"webdriver,omitempty"`
	Mobile           bool                  `json:"mobile,omitempty"`
	WebRTC           *model.WebRTCLeakData `json:"webrtc,omitempty"`
	DNSLeaked        bool                  `json:"dns_leaked,omitempty"`
	IPv6             *model.IPv6LeakData   `json:"ipv6,omitempty"`
	Canvas           *model.CanvasData     `json:"canvas,omitempty"`
	Audio            *model.AudioData      `json:"audio,omitempty"`
	WebGL            *model.WebGLData      `json:"webgl,omitempty"`
	FPJSHook         *model.FPJSHookAudit  `json:"fpjs_hook,omitempty"`
	RTT              *model.RTTData        `json:"rtt,omitempty"`
	TCPRTTUS         string                `json:"tcp_rtt_us,omitempty"`
	TCPRTTVarUS      string                `json:"tcp_rttvar_us,omitempty"`
}

type goldenFixture struct {
	Kind        string              `json:"kind"`
	Name        string              `json:"name"`
	Description string              `json:"description"`
	Expect      goldenExpect        `json:"expect"`
	Intel       *model.IPIntel      `json:"intel,omitempty"`
	Component   *componentInputs    `json:"component,omitempty"`
	Analysis    *model.ScanAnalysis `json:"analysis,omitempty"`
}

type gradeResult struct {
	grade string
	diag  []model.DiagnosisItem
}

func TestGolden(t *testing.T) {
	paths, err := filepath.Glob(filepath.Join("testdata", "golden", "*.json"))
	if err != nil {
		t.Fatalf("glob golden fixtures: %v", err)
	}
	if len(paths) == 0 {
		t.Fatal("testdata/golden/ must not be empty")
	}
	sort.Strings(paths)

	for _, p := range paths {
		t.Run(filepath.Base(p), func(t *testing.T) {
			raw, err := os.ReadFile(p)
			if err != nil {
				t.Fatalf("read fixture: %v", err)
			}
			var fx goldenFixture
			dec := json.NewDecoder(bytes.NewReader(raw))
			dec.DisallowUnknownFields()
			if err := dec.Decode(&fx); err != nil {
				t.Fatalf("decode fixture: %v", err)
			}

			res := runFixture(t, &fx)
			assertExpect(t, &fx, res)
		})
	}
}

func runFixture(t *testing.T, fx *goldenFixture) gradeResult {
	t.Helper()
	switch fx.Kind {
	case "component":
		if fx.Component == nil {
			t.Fatalf("fixture %q kind=component missing component", fx.Name)
		}
		return runComponent(fx)
	case "replay":
		if fx.Analysis == nil {
			t.Fatalf("fixture %q kind=replay missing analysis", fx.Name)
		}
		intel := fx.Intel
		if intel == nil {
			intel = &model.IPIntel{}
		}
		g, diag := grade(*fx.Analysis, intel)
		return gradeResult{g, diag}
	default:
		t.Fatalf("fixture %q unknown kind=%q", fx.Name, fx.Kind)
		return gradeResult{}
	}
}

func runComponent(fx *goldenFixture) gradeResult {
	intel := fx.Intel
	if intel == nil {
		intel = &model.IPIntel{}
	}
	c := fx.Component

	var a model.ScanAnalysis
	a.Identity = buildIdentity(intel)
	a.Identity.BlacklistHits = blacklistFromDNSBL(c.DNSBL)
	a.Identity.IsTorExit = c.IsTorExit

	req := buildRequest(c)
	cs := NewConsistencyService()
	a.Consistency = cs.Evaluate(browserFrom(req), intel)

	exitIP := c.ExitIP
	if exitIP == "" {
		exitIP = intel.IP
	}
	a.Privacy = buildPrivacy(req, exitIP, intel)
	if c.DNSLeaked {
		a.Privacy.DNS = model.PrivacyDNS{Status: "danger", MatchesExitIP: false}
	} else {
		a.Privacy.DNS = model.PrivacyDNS{Status: "safe", MatchesExitIP: true}
	}
	a.Privacy.OverallStatus = privacyOverallStatus(a.Privacy)
	a.Fingerprint = buildFingerprint(req)
	a.Automation = buildAutomation(req)
	a.RTT = deriveRTT(c.RTT, c.TCPRTTUS, c.TCPRTTVarUS, intel, rttServerCoords{Lat: 34.0522, Lon: -118.2437})

	g, diag := grade(a, intel)
	return gradeResult{g, diag}
}

func blacklistFromDNSBL(dnsbl map[string][]string) []string {
	if len(dnsbl) == 0 {
		return nil
	}
	zones := make([]string, 0, len(dnsbl))
	for z := range dnsbl {
		zones = append(zones, z)
	}
	sort.Strings(zones)
	var hits []string
	for _, z := range zones {
		if dnsblHit(z, dnsbl[z]) {
			hits = append(hits, z)
		}
	}
	return hits
}

func buildRequest(c *componentInputs) *model.ScanRequest {
	req := &model.ScanRequest{}

	req.Environment.Timezone = &model.CollectorResult[model.TimezoneData]{
		Status: "success",
		Data:   &model.TimezoneData{Timezone: c.BrowserTimezone},
	}
	req.Environment.Navigator = &model.CollectorResult[model.NavigatorData]{
		Status: "success",
		Data: &model.NavigatorData{
			Language:      c.BrowserLanguage,
			Languages:     c.BrowserLanguages,
			Platform:      c.Platform,
			PluginsLength: c.PluginsLength,
			Webdriver:     c.Webdriver,
		},
	}
	if c.Mobile {
		req.Environment.UserAgentData = &model.CollectorResult[model.UserAgentDataInfo]{
			Status: "success",
			Data:   &model.UserAgentDataInfo{Mobile: true},
		}
	}
	if c.WebRTC != nil {
		req.Leaks.WebRTC = &model.CollectorResult[model.WebRTCLeakData]{Status: "success", Data: c.WebRTC}
	}
	if c.IPv6 != nil {
		req.Leaks.IPv6 = &model.CollectorResult[model.IPv6LeakData]{Status: "success", Data: c.IPv6}
	}
	if c.Canvas != nil {
		req.Fingerprint.Canvas = &model.CollectorResult[model.CanvasData]{Status: "success", Data: c.Canvas}
	}
	if c.Audio != nil {
		req.Fingerprint.Audio = &model.CollectorResult[model.AudioData]{Status: "success", Data: c.Audio}
	}
	if c.WebGL != nil {
		req.Fingerprint.WebGL = &model.CollectorResult[model.WebGLData]{Status: "success", Data: c.WebGL}
	}
	if c.FPJSHook != nil {
		req.FPJSAudit = &model.FPJSAudit{Hook: *c.FPJSHook}
	}
	return req
}

func assertExpect(t *testing.T, fx *goldenFixture, res gradeResult) {
	t.Helper()

	fired := map[string]bool{}
	hasSuccess := false
	for _, d := range res.diag {
		if d.Code != "" {
			fired[d.Code] = true
		}
		if d.Status == "success" {
			hasSuccess = true
		}
	}

	ctx := func() string {
		return fmt.Sprintf("\n  fixture: %s (%s)\n  desc:    %s\n  评级:    %s（预期 %s）\n  命中规则: %v",
			fx.Name, fx.Kind, fx.Description, res.grade, fx.Expect.Grade, sortedFired(fired))
	}

	if res.grade != fx.Expect.Grade {
		t.Errorf("评级不符: 得 %q 预期 %q%s", res.grade, fx.Expect.Grade, ctx())
	}
	for _, code := range fx.Expect.MustFire {
		if !fired[code] {
			t.Errorf("规则 %s 应命中但没有%s", code, ctx())
		}
	}
	for _, code := range fx.Expect.MustNotFire {
		if fired[code] {
			t.Errorf("规则 %s 不应命中却命中了（误报回归）%s", code, ctx())
		}
	}
	if fx.Expect.ExpectSuccess && !hasSuccess {
		t.Errorf("预期有正向 success 诊断但没有%s", ctx())
	}
}

func sortedFired(fired map[string]bool) []string {
	out := make([]string, 0, len(fired))
	for c := range fired {
		out = append(out, c)
	}
	sort.Strings(out)
	return out
}
