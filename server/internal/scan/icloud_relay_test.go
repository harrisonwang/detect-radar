package scan

import (
	"testing"

	"detect-radar/internal/model"
	"detect-radar/internal/scoring"
)

func TestGradeICloudPrivateRelayStrictAndDaily(t *testing.T) {
	lowHuman := 4.0
	intel := &model.IPIntel{
		IP:            "172.224.226.10",
		Country:       "US",
		ASN:           "AS13335",
		Org:           "Cloudflare",
		IsRelay:       true,
		RelayProvider: "icloud_private_relay",
		UsageTypeRaw:  "relay",
		HumanRatio:    &lowHuman,
	}
	analysis := model.ScanAnalysis{
		Identity: buildIdentity(intel),
		Consistency: model.ConsistencyChecks{
			Timezone: model.TimezoneCheck{Passed: true, Browser: "America/Los_Angeles", Expected: "America/Los_Angeles"},
			Language: model.LanguageCheck{Passed: true, Browser: "en-US", IPCountry: "US", Expected: []string{"en"}},
		},
		Privacy: model.PrivacyAnalysis{
			WebRTC: model.PrivacyWebRTC{Status: "safe"},
			DNS:    model.PrivacyDNS{Status: "safe"},
			IPv6:   model.PrivacyIPv6{Status: "disabled"},
		},
		Fingerprint: model.FingerprintAnalysis{WebGL: model.FPWebGLAnalysis{Status: "match"}},
		RTT:         model.RTTAnalysis{Status: "ok", Characteristics: []model.ConnectionCharacteristic{model.ConnCharNoObviousAnomalies}},
	}

	if analysis.Identity.IPType != "relay" || analysis.Identity.Verdict != "relay_notice" {
		t.Fatalf("unexpected identity for iCloud Private Relay: %+v", analysis.Identity)
	}
	if intel.HasProxy() {
		t.Fatalf("iCloud Private Relay should not be treated as malicious proxy/VPN/Tor")
	}

	strictGrade, strictDiag := scoring.GradeForScenario(analysis, intel, scoring.ScenarioStrict)
	if strictGrade != scoring.GradeB {
		t.Fatalf("expected Strict grade B for iCloud Private Relay, got %s (diag=%+v)", strictGrade, strictDiag)
	}
	for _, d := range strictDiag {
		if d.Code == "IP_PROXY" || d.Code == "IP_LOW_HUMAN_ASN" || d.Code == "IP_DATACENTER" {
			t.Fatalf("unexpected diagnosis code %s for iCloud Private Relay", d.Code)
		}
	}

	dailyGrade, dailyDiag := scoring.GradeForScenario(analysis, intel, scoring.ScenarioDaily)
	if dailyGrade != scoring.GradeS {
		t.Fatalf("expected Daily grade S for iCloud Private Relay, got %s (diag=%+v)", dailyGrade, dailyDiag)
	}
	for _, d := range dailyDiag {
		if d.Code == "IP_ICLOUD_RELAY" {
			t.Fatalf("IP_ICLOUD_RELAY should be relaxed in Daily mode")
		}
	}

	syntheticCompare := &model.IPIntel{UsageTypeRaw: "relay"}
	if got := syntheticCompare.EffectiveIPType(); got != "relay" {
		t.Fatalf("EffectiveIPType() for UsageTypeRaw=relay = %q, want relay", got)
	}
}
