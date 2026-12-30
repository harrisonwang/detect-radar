package scan

import (
	"testing"

	"detect-radar/internal/model"
	"detect-radar/internal/util"
)

func TestGeoScan_HKConsistencyAndWebRTCCJKStrip(t *testing.T) {
	hk := &model.IPIntel{IP: "203.198.1.1", Country: "HK", CountryName: "中国香港", Timezone: "Asia/Hong_Kong"}
	cons := NewConsistencyService().Evaluate(model.BrowserInfo{Language: "en-HK", Timezone: "Asia/Hong_Kong"}, hk)
	if !cons.Language.Passed {
		t.Fatalf("HK English browser should pass language check: %+v", cons.Language)
	}
	filInFI := NewConsistencyService().Evaluate(model.BrowserInfo{Language: "fil-PH"}, &model.IPIntel{Country: "FI"})
	if filInFI.Language.Passed {
		t.Fatalf("fil-PH must not prefix-match FI (fi)")
	}
	wInfo := webrtcNetworkInfo("203.0.113.9", &model.IPIntel{
		IP: "203.0.113.9", Country: "CN", Org: "某地方未知公司",
	}, "leak", "en")
	if util.ContainsCJK(wInfo.Network) {
		t.Fatalf("unmapped CJK leaked in webrtcNetworkInfo: %q", wInfo.Network)
	}
}
