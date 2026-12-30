package scoring

import (
	"detect-radar/internal/testutil"
	"encoding/json"
	"testing"

	"detect-radar/internal/model"
)

func mustJSON(t *testing.T, ev map[string]any) []byte {
	t.Helper()
	b, err := json.Marshal(ev)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	return b
}

func buildScanLine(t *testing.T, scanID string, a model.ScanAnalysis, intel *model.IPIntel) []byte {
	t.Helper()
	g, diag := Grade(a, intel)
	return mustJSON(t, map[string]any{
		"event":    "scan",
		"scan_id":  scanID,
		"scenario": ScenarioStrict,
		"grade":    g,
		"identity": map[string]any{
			"fraud_score": intel.FraudScore,
		},
		"intel": map[string]any{
			"is_mobile":    intel.IsMobile,
			"is_vpn":       intel.IsVPN,
			"is_proxy":     intel.IsProxy,
			"is_tor":       intel.IsTor,
			"is_relay":     intel.IsRelay,
			"is_anonymous": intel.IsAnonymous,
		},
		"diagnosis": FiredRules(diag),
		"analysis":  a,
	})
}

func TestReplayLine_SelfConsistent(t *testing.T) {
	cases := []struct {
		name  string
		a     model.ScanAnalysis
		intel *model.IPIntel
	}{
		{
			name:  "clean-residential",
			a:     testutil.CleanAnalysis(),
			intel: &model.IPIntel{},
		},
		{
			name: "dirty-datacenter-proxy-fraud",
			a: func() model.ScanAnalysis {
				a := testutil.CleanAnalysis()
				a.Identity.IPType = "datacenter"
				a.Identity.Verdict = "datacenter_fail"
				a.Identity.FraudScore = 85
				return a
			}(),
			intel: &model.IPIntel{IsVPN: true, FraudScore: 85},
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			line := buildScanLine(t, "scan_"+c.name, c.a, c.intel)
			res := ReplayLine(line)
			if !res.Replayable {
				t.Fatalf("expected replayable, skipped: %s", res.SkipReason)
			}
			if res.Changed {
				t.Fatalf("expected zero diff, got: %+v", res)
			}
			if res.OldGrade != res.NewGrade {
				t.Fatalf("grade drift old=%s new=%s", res.OldGrade, res.NewGrade)
			}
			if len(res.AddedCodes) != 0 || len(res.RemovedCodes) != 0 {
				t.Fatalf("codes mismatch added=%v removed=%v", res.AddedCodes, res.RemovedCodes)
			}
		})
	}
}

func TestReplayLine_FraudScoreReconstructedExactly(t *testing.T) {
	a := testutil.CleanAnalysis()
	a.Identity.FraudScore = 85
	intel := &model.IPIntel{FraudScore: 85}

	g, diag := Grade(a, intel)
	if g != GradeB || firedStatus(diag)["IP_FRAUD"] == "" {
		t.Fatalf("precondition failed: grade=%s diag=%+v", g, diag)
	}

	res := ReplayLine(buildScanLine(t, "scan_fraud", a, intel))
	if !res.Replayable || res.Changed || res.NewGrade != GradeB {
		t.Fatalf("fraud replay mismatch: %+v", res)
	}
}

func TestReplayLine_OldRulesDivergence(t *testing.T) {
	line := mustJSON(t, map[string]any{
		"event":    "scan",
		"scan_id":  "scan_oldrules_blacklist",
		"grade":    GradeC,
		"identity": map[string]any{"fraud_score": 0},
		"intel": map[string]any{
			"is_vpn": false, "is_proxy": false, "is_tor": false,
			"is_relay": false, "is_anonymous": false,
		},
		"diagnosis": []map[string]any{{"code": "IP_BLACKLIST", "status": "error"}},
		"analysis":  testutil.CleanAnalysis(),
	})

	res := ReplayLine(line)
	if !res.Replayable || !res.Changed {
		t.Fatalf("expected replay divergence: %+v", res)
	}
	if res.OldGrade != GradeC || res.NewGrade != GradeSS {
		t.Fatalf("grade old→new = %s→%s, want C→SS", res.OldGrade, res.NewGrade)
	}
	if len(res.RemovedCodes) != 1 || res.RemovedCodes[0] != "IP_BLACKLIST" {
		t.Fatalf("expected removed [IP_BLACKLIST], got %v", res.RemovedCodes)
	}
}

func TestReplayLine_OldFormatSkipped(t *testing.T) {
	line := mustJSON(t, map[string]any{
		"event":     "scan",
		"scan_id":   "scan_oldformat",
		"grade":     GradeB,
		"identity":  map[string]any{"fraud_score": 0},
		"intel":     map[string]any{"country": "US", "asn": "15169"},
		"diagnosis": []map[string]any{{"code": "IP_DATACENTER", "status": "warning"}},
	})
	res := ReplayLine(line)
	if res.Replayable || res.SkipReason != SkipOldFormat {
		t.Fatalf("expected SkipOldFormat, got %+v", res)
	}
}

func TestReplayLine_DNSEventSkipped(t *testing.T) {
	line := mustJSON(t, map[string]any{
		"event":     "dns_leak",
		"scan_id":   "scan_dns",
		"test_id":   "t1",
		"leaked":    true,
		"level":     "danger",
		"resolvers": []map[string]string{{"ip": "1.1.1.1", "country": "US"}},
		"grade":     GradeC,
		"diagnosis": []map[string]any{{"code": "DNS_LEAK", "status": "error"}},
	})
	res := ReplayLine(line)
	if res.Replayable || res.SkipReason != SkipNotScanEvent {
		t.Fatalf("expected SkipNotScanEvent, got %+v", res)
	}
}

func TestReplayLine_GarbageSkipped(t *testing.T) {
	for _, junk := range [][]byte{
		[]byte("这不是 JSON {{{"),
		[]byte(""),
		[]byte("null"),
		[]byte("[1,2,3]"),
		[]byte(`{"event":"scan","analysis":"不是对象"}`),
	} {
		res := ReplayLine(junk)
		if res.Replayable || res.SkipReason == "" {
			t.Fatalf("garbage %q should skip cleanly, got %+v", junk, res)
		}
	}
}

func TestReplayLine_V1LegacyEventLabelsOldGradeV1(t *testing.T) {
	line := mustJSON(t, map[string]any{
		"event":      "scan",
		"scan_id":    "scan_v1_legacy",
		"score":      90,
		"risk_level": "safe",
		"identity":   map[string]any{"fraud_score": 0},
		"intel":      map[string]any{"ip": "116.230.1.1", "country": "CN"},
		"diagnosis":  []map[string]any{},
		"analysis":   testutil.CleanAnalysis(),
	})
	res := ReplayLine(line)
	if !res.Replayable || res.OldGrade != "v1" || res.NewGrade != GradeSS {
		t.Fatalf("v1 replay = %+v, want replayable OldGrade=v1 NewGrade=SS", res)
	}
}
