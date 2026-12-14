package service

import (
	"testing"

	"detect-radar/internal/adapter"
	"detect-radar/internal/model"
)

func TestProjectIPIntel_BilingualSingleCache(t *testing.T) {
	base := &model.IPIntel{
		IP:          "113.96.17.193",
		Country:     "CN",
		CountryName: "中国",
		Region:      "广东省",
		City:        "深圳市",
		ISP:         "电信",
		GeoZH: &model.LocalizedGeo{
			CountryName: "中国",
			Region:      "广东省",
			City:        "深圳市",
			ISP:         "电信",
		},
		GeoEN: &model.LocalizedGeo{
			CountryName: "China",
			Region:      "Guangdong",
			City:        "Shenzhen",
			ISP:         "China Telecom",
		},
	}

	en := ProjectIPIntel(base, "en")
	if en.CountryName != "China" || en.Region != "Guangdong" || en.City != "Shenzhen" || en.ISP != "China Telecom" {
		t.Fatalf("en projection mismatch: %+v", en)
	}
	if en.GeoEN != nil || en.GeoZH != nil {
		t.Fatalf("external projected IPIntel must strip internal GeoZH/GeoEN: %+v", en)
	}

	zh := ProjectIPIntel(base, "zh")
	if zh.CountryName != "中国" || zh.Region != "广东省" || zh.City != "深圳市" || zh.ISP != "中国电信" {
		t.Fatalf("zh projection mismatch: %+v", zh)
	}

	if base.GeoEN == nil || base.GeoZH == nil {
		t.Fatal("ProjectIPIntel must not mutate cached base IPIntel")
	}
}

func TestApplyCNGeo_PopulatesBothZHAndEN(t *testing.T) {
	intel := &model.IPIntel{
		IP: "113.96.17.193",
		GeoEN: &model.LocalizedGeo{
			CountryName: "China",
			Region:      "Shaanxi",
			City:        "Xi'an",
		},
	}
	applyCNGeo(intel, &adapter.CNGeoResult{
		Country:  "中国",
		Province: "陕西省",
		City:     "西安市",
		ISP:      "电信",
	})

	en := ProjectIPIntel(intel, "en")
	if en.CountryName != "China" || en.Region != "Shaanxi" || en.City != "Xi'an" || en.ISP != "China Telecom" {
		t.Fatalf("CN->EN projection mismatch: %+v", en)
	}
	zh := ProjectIPIntel(intel, "zh")
	if zh.CountryName != "中国" || zh.Region != "陕西省" || zh.City != "西安市" || zh.ISP != "中国电信" {
		t.Fatalf("CN->ZH projection mismatch: %+v", zh)
	}
}

func TestProjectIPIntel_LegacyCachedJSONWithoutGeoFields(t *testing.T) {
	legacy := &model.IPIntel{
		IP:          "113.96.17.193",
		Country:     "CN",
		CountryName: "中国",
		Region:      "北京市",
		City:        "北京市",
		ISP:         "联通",
	}

	en := ProjectIPIntel(legacy, "en")
	if en.CountryName != "China" || en.Region != "Beijing" || en.City != "Beijing" || en.ISP != "China Unicom" {
		t.Fatalf("legacy CN fallback to EN failed: %+v", en)
	}
}

func TestApplyCNGeo_ClearsStaleCityAndNormalizesHK(t *testing.T) {
	intel := &model.IPIntel{
		IP:          "223.104.1.1",
		Country:     "CN",
		CountryName: "中国",
		Region:      "北京市",
		City:        "北京市",
		GeoEN: &model.LocalizedGeo{
			CountryName: "China",
			Region:      "Beijing",
			City:        "Beijing",
		},
	}
	applyCNGeo(intel, &adapter.CNGeoResult{
		Country:  "中国",
		Province: "四川省",
		City:     "绵阳市",
		ISP:      "移动",
	})
	en := ProjectIPIntel(intel, "en")
	if en.Region != "Sichuan" || en.City != "Mianyang" || en.ISP != "China Mobile" {
		t.Fatalf("CN city projection mismatch: %+v", en)
	}

	unknownCity := &model.IPIntel{
		IP:      "223.104.1.2",
		Country: "CN",
		Region:  "北京市",
		City:    "北京市",
		GeoEN:   &model.LocalizedGeo{CountryName: "China", Region: "Beijing", City: "Beijing"},
	}
	applyCNGeo(unknownCity, &adapter.CNGeoResult{
		Country:  "中国",
		Province: "四川省",
		City:     "未知小镇",
		ISP:      "移动",
	})
	if en2 := ProjectIPIntel(unknownCity, "en"); en2.City != "" {
		t.Fatalf("stale L1 city leaked into EN: %+v", en2)
	}

	hk := &model.IPIntel{IP: "203.198.1.1"}
	applyCNGeo(hk, &adapter.CNGeoResult{
		Country:  "中国",
		Province: "香港特别行政区",
		City:     "",
		ISP:      "电讯盈科",
	})
	if hk.Country != "HK" {
		t.Fatalf("HK ip2region country = %q, want HK", hk.Country)
	}
	hkEN := ProjectIPIntel(hk, "en")
	if hkEN.CountryName != "Hong Kong" || hkEN.ISP != "PCCW / HKT" {
		t.Fatalf("HK EN projection mismatch: %+v", hkEN)
	}
	cons := NewConsistencyService().Evaluate(model.BrowserInfo{Language: "en-HK", Timezone: "Asia/Hong_Kong"}, hk)
	if !cons.Language.Passed {
		t.Fatalf("HK English browser should pass language check: %+v", cons.Language)
	}
	filInFI := NewConsistencyService().Evaluate(model.BrowserInfo{Language: "fil-PH"}, &model.IPIntel{Country: "FI"})
	if filInFI.Language.Passed {
		t.Fatalf("fil-PH must not prefix-match FI (fi)")
	}
}

func TestMerge_PreventsCrossCountryAndStaleGeoZH(t *testing.T) {
	svc := &IPIntelService{}
	local := &model.IPIntel{
		IP:          "1.2.3.4",
		Country:     "US",
		CountryName: "美国",
		Region:      "新泽西",
		City:        "马塔万",
		Timezone:    "America/New_York",
		Latitude:    40.4,
		Longitude:   -74.2,
		GeoZH:       &model.LocalizedGeo{CountryName: "美国", Region: "新泽西", City: "马塔万"},
		GeoEN:       &model.LocalizedGeo{CountryName: "United States", Region: "New Jersey", City: "Matawan"},
	}
	remote := &model.IPIntel{
		IP:          "1.2.3.4",
		Country:     "US",
		CountryName: "United States",
		Region:      "California",
		City:        "Los Angeles",
		Timezone:    "America/Los_Angeles",
	}
	merged := svc.merge(local, remote)
	zh := ProjectIPIntel(merged, "zh")
	if zh.City == "马塔万" {
		t.Fatalf("stale local ZH city survived L3 city override: %+v", zh)
	}

	crossLocal := &model.IPIntel{
		IP: "5.6.7.8", Country: "BR", City: "Rio", Region: "RJ", Timezone: "America/Sao_Paulo", Latitude: -22.9, Longitude: -43.1,
	}
	crossRemote := &model.IPIntel{
		IP: "5.6.7.8", Country: "JP", CountryName: "Japan",
	}
	crossMerged := svc.merge(crossLocal, crossRemote)
	if crossMerged.City != "" || crossMerged.Timezone != "" || crossMerged.Latitude != 0 {
		t.Fatalf("cross-country local geo contaminated remote: %+v", crossMerged)
	}
}

func TestGeoEN_CitiesPublicDNSAndAssessmentNetworks(t *testing.T) {
	for zh, want := range map[string]string{
		"绵阳市":  "Mianyang",
		"绍兴市":  "Shaoxing",
		"九龙":   "Kowloon",
		"塔城地区": "Tacheng",
		"彰化县":  "Changhua",
	} {
		if got := translateCNCityEN(zh); got != want {
			t.Fatalf("translateCNCityEN(%q) = %q, want %q", zh, got, want)
		}
	}

	if got := ProjectISP("阿里公共DNS", "en"); got != "AliDNS" {
		t.Fatalf("ProjectISP(阿里公共DNS) = %q, want AliDNS", got)
	}
	if got := ProjectISP("腾讯云公共DNS", "en"); got != "DNSPod" {
		t.Fatalf("ProjectISP(腾讯云公共DNS) = %q, want DNSPod", got)
	}
	if got := ProjectISP("电讯盈科", "en"); got != "PCCW / HKT" {
		t.Fatalf("ProjectISP(电讯盈科) = %q, want PCCW / HKT", got)
	}
	if got := ProjectISP("远传电信", "en"); got != "FarEasTone" {
		t.Fatalf("ProjectISP(远传电信) = %q, want FarEasTone", got)
	}

	scan := &model.ScanResponse{
		Analysis: model.ScanAnalysis{
			Privacy: model.PrivacyAnalysis{
				DNS: model.PrivacyDNS{
					ISP: "某未知地方宽带",
				},
			},
			Automation: model.AutomationAnalysis{
				WebdriverDetected: true,
				HookedMethods:     []string{"canvas.toDataURL", "audio.getChannelData"},
				AutomationTraces:  []string{"navigator.webdriver=true", "任意中文前缀: canvas.toDataURL,audio.getChannelData"},
			},
		},
	}
	proj := ProjectScanResponse(scan, "en")
	if containsCJK(proj.Analysis.Privacy.DNS.ISP) {
		t.Fatalf("unmapped CJK leaked in ProjectScanResponse DNS.ISP: %q", proj.Analysis.Privacy.DNS.ISP)
	}
	if len(proj.Analysis.Automation.AutomationTraces) != 2 ||
		proj.Analysis.Automation.AutomationTraces[0] != "navigator.webdriver=true" ||
		proj.Analysis.Automation.AutomationTraces[1] != "Native methods appear overridden: canvas.toDataURL,audio.getChannelData" {
		t.Fatalf("unexpected EN AutomationTraces: %+v", proj.Analysis.Automation.AutomationTraces)
	}

	wInfo := webrtcNetworkInfo("203.0.113.9", &model.IPIntel{
		IP: "203.0.113.9", Country: "CN", Org: "某地方未知公司",
	}, "leak", "en")
	if containsCJK(wInfo.Network) {
		t.Fatalf("unmapped CJK leaked in webrtcNetworkInfo: %q", wInfo.Network)
	}
}
