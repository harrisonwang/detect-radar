package service

import (
	"testing"
	"time"

	"detect-radar/internal/model"
)

func firedStatus(diag []model.DiagnosisItem) map[string]string {
	m := map[string]string{}
	for _, d := range diag {
		if d.Code != "" {
			m[d.Code] = d.Status
		}
	}
	return m
}

func TestGrade_CleanStrictIsSSAndDailyCapsAtS(t *testing.T) {
	g, diag := grade(cleanAnalysis(), &model.IPIntel{IP: "116.230.1.1", Country: "CN"})
	if g != GradeSS {
		t.Fatalf("clean strict grade = %q, want %q", g, GradeSS)
	}
	var hasSuccess bool
	for _, d := range diag {
		if d.Status == "success" {
			hasSuccess = true
		}
		if d.Status == "error" || d.Status == "warning" {
			t.Fatalf("clean result should have no negative diagnosis, got %+v", d)
		}
	}
	if !hasSuccess {
		t.Fatal("clean result should carry a success diagnosis")
	}

	gDaily, _ := gradeForScenario(cleanAnalysis(), &model.IPIntel{IP: "116.230.1.1", Country: "CN"}, ScenarioDaily)
	if gDaily != GradeS {
		t.Fatalf("clean daily grade = %q, want %q (daily caps at S)", gDaily, GradeS)
	}
}

func TestGrade_UnmeasuredRTTAndConnHintsCapAtS(t *testing.T) {
	noRTT := cleanAnalysis()
	noRTT.RTT = model.RTTAnalysis{Status: "unavailable"}
	g, _ := grade(noRTT, &model.IPIntel{IP: "116.230.1.1", Country: "CN"})
	if g != GradeS {
		t.Fatalf("strict without RTT = %q, want %q", g, GradeS)
	}

	hinted := cleanAnalysis()
	hinted.RTT = model.RTTAnalysis{
		Status:          "ok",
		Characteristics: []string{ConnCharSuspectedTunneling, ConnCharSuspectedProxyRelay},
	}
	gHint, _ := grade(hinted, &model.IPIntel{IP: "116.230.1.1", Country: "CN"})
	if gHint != GradeS {
		t.Fatalf("strict with proxy/VPN conn hints = %q, want %q (never downgrade to B)", gHint, GradeS)
	}
}

func TestGrade_InnerRedCountsMapToCAndD(t *testing.T) {
	a := cleanAnalysis()
	a.Privacy.DNS.Status = "danger"
	g1, diag1 := grade(a, &model.IPIntel{IP: "116.230.1.1", Country: "CN"})
	if g1 != GradeC {
		t.Fatalf("1 inner red (DNS leak) = %q, want %q", g1, GradeC)
	}
	if firedStatus(diag1)["DNS_LEAK"] != "error" {
		t.Fatalf("expected DNS_LEAK error diagnosis, got %+v", diag1)
	}

	a.Privacy.WebRTC.Status = "danger"
	g2, _ := grade(a, &model.IPIntel{IP: "116.230.1.1", Country: "CN"})
	if g2 != GradeD {
		t.Fatalf("2 inner reds (DNS + WebRTC) = %q, want %q", g2, GradeD)
	}
}

func TestGrade_UnknownItemsMapToAAndLimited(t *testing.T) {
	a := cleanAnalysis()
	a.Privacy.DNS.Status = "unknown"
	g1, _ := grade(a, &model.IPIntel{IP: "116.230.1.1", Country: "CN"})
	if g1 != GradeA {
		t.Fatalf("1 outer unknown = %q, want %q", g1, GradeA)
	}

	a.Privacy.WebRTC.Status = "warning"
	a.Privacy.IPv6.Status = "unknown"
	g3, _ := grade(a, &model.IPIntel{IP: "116.230.1.1", Country: "CN"})
	if g3 != GradeLimited {
		t.Fatalf("3 outer unknowns = %q, want %q", g3, GradeLimited)
	}

	gLocal, _ := grade(cleanAnalysis(), &model.IPIntel{IP: "127.0.0.1", Country: "LOCAL"})
	if gLocal != GradeLimited {
		t.Fatalf("local exit = %q, want %q", gLocal, GradeLimited)
	}

	failed := cleanAnalysis()
	failed.Identity.IPType = "unknown"
	failed.Identity.Verdict = "gray_unknown"
	gFailedDaily, _ := gradeForScenario(failed, &model.IPIntel{IP: "203.0.113.9"}, ScenarioDaily)
	if gFailedDaily != GradeLimited {
		t.Fatalf("failed IPIntel lookup in daily = %q, want %q", gFailedDaily, GradeLimited)
	}
}

func TestBuildAutomation_ZeroPluginsDoesNotPenalizeAndWebRTCLocalOnlyIsSafe(t *testing.T) {
	req := &model.ScanRequest{
		Environment: model.ScanEnvironment{
			Navigator: &model.CollectorResult[model.NavigatorData]{
				Status: "success",
				Data:   &model.NavigatorData{Platform: "iPhone", PluginsLength: 0},
			},
		},
		Leaks: model.ScanLeaks{
			WebRTC: &model.CollectorResult[model.WebRTCLeakData]{
				Status: "success",
				Data:   &model.WebRTCLeakData{LocalIPs: []string{"192.168.1.10"}, PublicIPs: []string{}},
			},
		},
	}
	auto := buildAutomation(req)
	if auto.OverallStatus != "safe" {
		t.Fatalf("plugins_length=0 must stay safe, got %+v", auto)
	}
	priv := buildPrivacy(req, "116.230.1.1", &model.IPIntel{IP: "116.230.1.1", Country: "CN", UsageType: model.UsageTypeISP})
	if priv.WebRTC.Status != "safe" {
		t.Fatalf("WebRTC local-only must be safe, got %+v", priv.WebRTC)
	}

	errReq := &model.ScanRequest{
		Leaks: model.ScanLeaks{
			WebRTC: &model.CollectorResult[model.WebRTCLeakData]{Status: "error", Error: "timeout"},
		},
	}
	errPriv := buildPrivacy(errReq, "116.230.1.1", &model.IPIntel{IP: "116.230.1.1", Country: "CN"})
	if errPriv.WebRTC.Status != "warning" {
		t.Fatalf("WebRTC error status must be warning (unknown), got %+v", errPriv.WebRTC)
	}

	hooked := cleanAnalysis()
	hooked.Automation.HookedMethods = []string{"CanvasRenderingContext2D.getImageData"}
	hooked.Automation.OverallStatus = "suspicious"
	gHook, diagHook := grade(hooked, &model.IPIntel{IP: "116.230.1.1", Country: "CN"})
	if gHook != GradeB || firedStatus(diagHook)["FP_HOOKED"] != "warning" {
		t.Fatalf("hooked methods = (%q, %+v), want B + FP_HOOKED warning", gHook, diagHook)
	}
}

func TestGrade_FraudLowHumanAndBlacklistRules(t *testing.T) {
	a := cleanAnalysis()
	gFraud, diagF := grade(a, &model.IPIntel{IP: "116.230.1.1", Country: "CN", FraudScore: 85})
	if gFraud != GradeB || firedStatus(diagF)["IP_FRAUD"] != "warning" {
		t.Fatalf("fraud 85 = (%q, %+v), want B + IP_FRAUD", gFraud, diagF)
	}
	gLowFraud, _ := grade(a, &model.IPIntel{IP: "116.230.1.1", Country: "CN", FraudScore: 40})
	if gLowFraud != GradeSS {
		t.Fatalf("fraud 40 = %q, want SS", gLowFraud)
	}

	hr := 4.0
	dc := cleanAnalysis()
	dc.Identity.IPType = "datacenter"
	dc.Identity.Verdict = "datacenter_fail"
	dc.Identity.HumanRatio = &hr
	gDcStrict, diagDcS := gradeForScenario(dc, &model.IPIntel{IP: "45.32.1.1", Country: "US", IsHosting: true}, ScenarioStrict)
	if gDcStrict != GradeB {
		t.Fatalf("strict datacenter low human = %q, want B", gDcStrict)
	}
	gotS := firedStatus(diagDcS)
	if gotS["IP_DATACENTER"] == "" || gotS["IP_LOW_HUMAN_ASN"] == "" {
		t.Fatalf("expected IP_DATACENTER + IP_LOW_HUMAN_ASN in strict, got %+v", gotS)
	}
	gDcDaily, diagDcD := gradeForScenario(dc, &model.IPIntel{IP: "45.32.1.1", Country: "US", IsHosting: true}, ScenarioDaily)
	if gDcDaily != GradeS {
		t.Fatalf("daily clean datacenter = %q, want S", gDcDaily)
	}
	if firedStatus(diagDcD)["IP_DATACENTER"] != "" || firedStatus(diagDcD)["IP_LOW_HUMAN_ASN"] != "" {
		t.Fatalf("daily must exempt datacenter & low-human ASN, got %+v", diagDcD)
	}

	bl := cleanAnalysis()
	bl.Identity.BlacklistHits = []string{"zen.spamhaus.org"}
	gBlStrict, _ := gradeForScenario(bl, &model.IPIntel{IP: "116.230.1.1", Country: "CN"}, ScenarioStrict)
	gBlDaily, _ := gradeForScenario(bl, &model.IPIntel{IP: "116.230.1.1", Country: "CN"}, ScenarioDaily)
	gBlMobile, diagMob := gradeForScenario(bl, &model.IPIntel{IP: "116.230.1.1", Country: "CN", IsMobile: true}, ScenarioStrict)
	if gBlStrict != GradeC || gBlDaily != GradeB || gBlMobile != GradeB {
		t.Fatalf("1-hit blacklist grades strict=%q daily=%q mobile=%q, want C/B/B", gBlStrict, gBlDaily, gBlMobile)
	}
	if firedStatus(diagMob)["IP_BLACKLIST_CGNAT"] != "warning" {
		t.Fatalf("mobile blacklist must fire IP_BLACKLIST_CGNAT, got %+v", diagMob)
	}
}

func TestNormalizeScenario(t *testing.T) {
	cases := map[string]string{
		"":          ScenarioStrict,
		"general":   ScenarioStrict,
		"ecommerce": ScenarioStrict,
		"strict":    ScenarioStrict,
		"STRICT":    ScenarioStrict,
		"daily":     ScenarioDaily,
		"  DAILY ":  ScenarioDaily,
	}
	for in, want := range cases {
		if got := NormalizeScenario(in); got != want {
			t.Fatalf("NormalizeScenario(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestGradeForScenario_DailyRelaxesNonLeakFriction(t *testing.T) {
	a := cleanAnalysis()
	a.Identity.IPType = "datacenter"
	a.Identity.Verdict = "datacenter_fail"
	a.Consistency.Timezone.Passed = false
	a.Consistency.Language.Passed = false
	a.Fingerprint.Canvas.IsHooked = true

	gS, _ := gradeForScenario(a, &model.IPIntel{IP: "45.32.1.1", Country: "US"}, ScenarioStrict)
	if gS != GradeB {
		t.Fatalf("strict = %q, want B", gS)
	}
	gD, diagD := gradeForScenario(a, &model.IPIntel{IP: "45.32.1.1", Country: "US"}, ScenarioDaily)
	if gD != GradeS {
		t.Fatalf("daily clean datacenter + tz/lang/hook = %q, want S", gD)
	}
	for _, d := range diagD {
		if d.Status == "error" || d.Status == "warning" {
			t.Fatalf("daily should emit no warning/error here, got %+v", d)
		}
	}
}

func TestGradeForScenario_DailyStillPenalizesLeaksDirtyIPAndAutomation(t *testing.T) {
	a := cleanAnalysis()
	a.Identity.IPType = "datacenter"
	a.Identity.Verdict = "datacenter_fail"
	a.Identity.BlacklistHits = []string{"zen.spamhaus.org", "bl.spamcop.net"}
	a.Privacy.DNS.Status = "danger"
	a.Privacy.WebRTC.Status = "danger"
	a.Privacy.IPv6.Status = "danger"
	a.Automation.WebdriverDetected = true
	intel := &model.IPIntel{IP: "45.32.1.1", Country: "US", IsProxy: true, FraudScore: 90}

	g, diag := gradeForScenario(a, intel, ScenarioDaily)
	if g != GradeD {
		t.Fatalf("daily dirty/leaked scan = %q, want D", g)
	}
	got := firedStatus(diag)
	for _, wantCode := range []string{"IP_BLACKLIST", "IP_PROXY", "IP_FRAUD", "DNS_LEAK", "WEBRTC_LEAK", "IPV6_LEAK", "AUTOMATION_DETECTED"} {
		if _, ok := got[wantCode]; !ok {
			t.Errorf("daily must still fire %q", wantCode)
		}
	}
	if _, ok := got["IP_DATACENTER"]; ok {
		t.Error("daily should not fire IP_DATACENTER separately")
	}
}

func TestScanService_GetWithScenarioDoesNotMutateCache(t *testing.T) {
	s := NewScanService(nil, nil, nil, 0, 0, nil)
	defer s.Close()

	base := &model.ScanResponse{
		ScanID:   "scn_test_1",
		Status:   "success",
		Scenario: ScenarioStrict,
		Analysis: func() model.ScanAnalysis {
			a := cleanAnalysis()
			a.Identity.IPType = "datacenter"
			a.Identity.Verdict = "datacenter_fail"
			a.Consistency.Timezone.Passed = false
			return a
		}(),
		ServerData: model.ScanServerData{IPIntel: &model.IPIntel{IP: "45.32.1.1", Country: "US"}},
	}
	base.Grade, base.Diagnosis = gradeForScenario(base.Analysis, base.ServerData.IPIntel, ScenarioStrict)

	s.mu.Lock()
	s.store["inst_1"] = storedScan{resp: base, createdAt: time.Now()}
	s.latest["scn_test_1"] = "inst_1"
	s.mu.Unlock()

	dailyResp, ok := s.GetWithScenario("scn_test_1", ScenarioDaily)
	if !ok || dailyResp.Scenario != ScenarioDaily || dailyResp.Grade != GradeS {
		t.Fatalf("GetWithScenario(daily) = (%v, %+v), want grade=S scenario=daily", ok, dailyResp)
	}
	strictResp, ok := s.GetWithScenario("scn_test_1", "")
	if !ok || strictResp.Scenario != ScenarioStrict || strictResp.Grade != GradeB {
		t.Fatalf("cached strict snapshot must remain unchanged (B), got %+v", strictResp)
	}
}
