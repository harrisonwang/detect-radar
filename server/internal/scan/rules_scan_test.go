package scan

import (
	"testing"
	"time"

	"detect-radar/internal/model"
	"detect-radar/internal/scoring"
	"detect-radar/internal/testutil"
)

func firedStatusScan(diag []model.DiagnosisItem) map[string]string {
	m := map[string]string{}
	for _, d := range diag {
		if d.Code != "" {
			m[d.Code] = d.Status
		}
	}
	return m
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

	hooked := testutil.CleanAnalysis()
	hooked.Automation.HookedMethods = []string{"CanvasRenderingContext2D.getImageData"}
	hooked.Automation.OverallStatus = "suspicious"
	gHook, diagHook := scoring.Grade(hooked, &model.IPIntel{IP: "116.230.1.1", Country: "CN"})
	if gHook != scoring.GradeB || firedStatusScan(diagHook)["FP_HOOKED"] != "warning" {
		t.Fatalf("hooked methods = (%q, %+v), want B + FP_HOOKED warning", gHook, diagHook)
	}
}

func TestScanService_GetWithScenarioDoesNotMutateCache(t *testing.T) {
	s := NewScanService(nil, nil, nil, 0, 0, nil)
	defer s.Close()

	base := &model.ScanResponse{
		ScanID:   "scn_test_1",
		Status:   "success",
		Scenario: scoring.ScenarioStrict,
		Analysis: func() model.ScanAnalysis {
			a := testutil.CleanAnalysis()
			a.Identity.IPType = "datacenter"
			a.Identity.Verdict = "datacenter_fail"
			a.Consistency.Timezone.Passed = false
			return a
		}(),
		ServerData: model.ScanServerData{IPIntel: &model.IPIntel{IP: "45.32.1.1", Country: "US"}},
	}
	base.Grade, base.Diagnosis = scoring.GradeForScenario(base.Analysis, base.ServerData.IPIntel, scoring.ScenarioStrict)

	s.mu.Lock()
	s.store["inst_1"] = storedScan{resp: base, createdAt: time.Now()}
	s.latest["scn_test_1"] = "inst_1"
	s.mu.Unlock()

	dailyResp, ok := s.GetWithScenario("scn_test_1", scoring.ScenarioDaily)
	if !ok || dailyResp.Scenario != scoring.ScenarioDaily || dailyResp.Grade != scoring.GradeS {
		t.Fatalf("GetWithScenario(daily) = (%v, %+v), want grade=S scenario=daily", ok, dailyResp)
	}
	strictResp, ok := s.GetWithScenario("scn_test_1", "")
	if !ok || strictResp.Scenario != scoring.ScenarioStrict || strictResp.Grade != scoring.GradeB {
		t.Fatalf("cached strict snapshot must remain unchanged (B), got %+v", strictResp)
	}
}
