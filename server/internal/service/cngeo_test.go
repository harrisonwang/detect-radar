package service

import (
	"context"
	"testing"

	"detect-radar/internal/adapter"
	"detect-radar/internal/model"
)

type stubCNCalibrator struct {
	records map[string]*adapter.CNGeoCalibration
}

func (s *stubCNCalibrator) Lookup(ip string) (*adapter.CNGeoCalibration, bool) {
	if s == nil {
		return nil, false
	}
	rec, ok := s.records[ip]
	return rec, ok && rec != nil
}

func TestApplyCNCalibration_SuppressesTelecomMobileIPv6HQPoisoning(t *testing.T) {
	intel := &model.IPIntel{
		IP:          "240e:469:ea19:162c:e870:2e57:261f:6f31",
		Country:     "CN",
		CountryName: "中国",
		Region:      "北京市",
		City:        "北京市",
		ISP:         "电信",
		Latitude:    19.5,
		Longitude:   109.58,
		Postal:      "571700",
		GeoZH:       &model.LocalizedGeo{CountryName: "中国", Region: "北京市", City: "北京市", ISP: "电信"},
		GeoEN:       &model.LocalizedGeo{CountryName: "China", Region: "Beijing", City: "Beijing", ISP: "China Telecom"},
	}

	applyCNCalibration(intel, &adapter.CNGeoCalibration{
		Country:      "CN",
		Province:     "",
		ISP:          "中国电信",
		NetworkType:  "mobile",
		OverrideGeo:  true,
		ProvinceOnly: true,
		Source:       "apnic_hq_guard",
	}, "海南")

	if intel.Region != "" || intel.City != "" || intel.Postal != "" || intel.Latitude != 0 {
		t.Fatalf("poisoned Beijing/Hainan fields survived: %+v", intel)
	}
	if !intel.IsMobile || intel.UsageTypeRaw != "mobile" {
		t.Fatalf("expected mobile classification, got IsMobile=%v UsageTypeRaw=%q", intel.IsMobile, intel.UsageTypeRaw)
	}

	zh := ProjectIPIntel(intel, "zh")
	if zh.CountryName != "中国" || zh.Region != "" || zh.City != "" || zh.ISP != "中国电信" {
		t.Fatalf("zh projection mismatch: %+v", zh)
	}
	en := ProjectIPIntel(intel, "en")
	if en.CountryName != "China" || en.Region != "" || en.City != "" || en.ISP != "China Telecom" {
		t.Fatalf("en projection mismatch: %+v", en)
	}
}

func TestApplyCNCalibration_MobileProvinceOnlyAndZXOverride(t *testing.T) {
	intel := &model.IPIntel{
		IP:          "240e:469:ea19:162c:e870:2e57:261f:6f31",
		Country:     "CN",
		CountryName: "中国",
		Region:      "北京市",
		City:        "北京市",
		ISP:         "电信",
		GeoEN:       &model.LocalizedGeo{CountryName: "China", Region: "Beijing", City: "Beijing", ISP: "China Telecom"},
	}

	applyCNCalibration(intel, &adapter.CNGeoCalibration{
		Country:      "CN",
		Province:     "湖南省",
		ISP:          "中国电信",
		NetworkType:  "mobile",
		OverrideGeo:  true,
		ProvinceOnly: true,
		Source:       "zx_ipv6",
	}, "海南")

	zh := ProjectIPIntel(intel, "zh")
	if zh.Region != "湖南省" || zh.City != "" || zh.ISP != "中国电信" {
		t.Fatalf("zh projection mismatch: %+v", zh)
	}
	en := ProjectIPIntel(intel, "en")
	if en.Region != "Hunan" || en.City != "" || en.ISP != "China Telecom" {
		t.Fatalf("en projection mismatch: %+v", en)
	}
}

func TestApplyCNCalibration_HQGuardStripsUncorroboratedBeijingButKeepsCorroborated(t *testing.T) {
	uncorroborated := &model.IPIntel{
		IP: "240e:3ff::1", Country: "CN", CountryName: "中国", Region: "北京市", City: "北京市", ISP: "电信",
	}
	applyCNCalibration(uncorroborated, &adapter.CNGeoCalibration{
		Country: "CN", ISP: "中国电信", NetworkType: "broadband", HQGuard: true, Source: "apnic_carrier",
	}, "广东省")
	if uncorroborated.Region != "" || uncorroborated.City != "" {
		t.Fatalf("uncorroborated Beijing must be stripped, got %+v", uncorroborated)
	}

	corroborated := &model.IPIntel{
		IP: "240e:304::1", Country: "CN", CountryName: "中国", Region: "北京市", City: "北京市", ISP: "电信",
	}
	applyCNCalibration(corroborated, &adapter.CNGeoCalibration{
		Country: "CN", ISP: "中国电信", NetworkType: "broadband", HQGuard: true, Source: "apnic_carrier",
	}, "Beijing")
	if corroborated.Region != "北京市" || corroborated.City != "北京市" {
		t.Fatalf("corroborated Beijing must be preserved, got %+v", corroborated)
	}
}

func TestApplyCNCalibration_LockProvincePreservesMatchingCityAndClearsMismatch(t *testing.T) {
	matching := &model.IPIntel{
		IP: "111.23.133.85", Country: "CN", CountryName: "中国", Region: "湖南省", City: "常德市", ISP: "移动",
	}
	applyCNCalibration(matching, &adapter.CNGeoCalibration{
		Country: "CN", Province: "湖南省", ISP: "中国移动", LockProvince: true, Source: "bgp_asn",
	}, "北京")
	if matching.Region != "湖南省" || matching.City != "常德市" {
		t.Fatalf("matching province should keep city, got %+v", matching)
	}

	mismatch := &model.IPIntel{
		IP: "111.23.133.85", Country: "CN", CountryName: "中国", Region: "北京市", City: "北京市", ISP: "移动",
	}
	applyCNCalibration(mismatch, &adapter.CNGeoCalibration{
		Country: "CN", Province: "湖南省", ISP: "中国移动", LockProvince: true, Source: "bgp_asn",
	}, "北京")
	if mismatch.Region != "湖南省" || mismatch.City != "" {
		t.Fatalf("mismatched province should lock to 湖南省 and clear Beijing city, got %+v", mismatch)
	}
}

func TestLookupOfflineGeo_AppliesCNCalibrationAndLeavesHKOverseasUntouched(t *testing.T) {
	const v6Mobile = "240e:469:ea19:162c:e870:2e57:261f:6f31"
	const hkIP = "203.198.1.1"

	local := &fakeAdapter{
		name: "local",
		tier: "L1",
		intel: model.IPIntel{
			Country:     "CN",
			CountryName: "中国",
			Region:      "海南",
			City:        "Danzhou",
			ASN:         "AS4134",
			Org:         "China Telecom",
			GeoEN:       &model.LocalizedGeo{CountryName: "China", Region: "Hainan", City: "Danzhou"},
		},
	}
	reg := adapter.NewRegistry()
	reg.SetLocal(local)

	svc := NewIPIntelService(reg, nil, nil, nil, nil)
	svc.cnCal = &stubCNCalibrator{
		records: map[string]*adapter.CNGeoCalibration{
			v6Mobile: {
				Country:      "CN",
				Province:     "湖南省",
				ISP:          "中国电信",
				NetworkType:  "mobile",
				OverrideGeo:  true,
				ProvinceOnly: true,
				Source:       "zx_ipv6",
			},
		},
	}

	got := svc.LookupOfflineGeo(context.Background(), v6Mobile)
	zh := ProjectIPIntel(got, "zh")
	if zh.Region != "湖南省" || zh.City != "" || zh.ISP != "中国电信" || !zh.IsMobile {
		t.Fatalf("LookupOfflineGeo zh = %+v, want 湖南省 / empty city / 中国电信 / mobile", zh)
	}
	en := ProjectIPIntel(got, "en")
	if en.Region != "Hunan" || en.City != "" || en.ISP != "China Telecom" {
		t.Fatalf("LookupOfflineGeo en = %+v, want Hunan / empty city / China Telecom", en)
	}

	hkIntel := &model.IPIntel{Country: "HK", CountryName: "中国香港", Region: "香港特别行政区"}
	applyCNCalibration(hkIntel, &adapter.CNGeoCalibration{Country: "CN", Province: "广东省", OverrideGeo: true}, "")
	if hkIntel.Country != "HK" || hkIntel.Region != "香港特别行政区" {
		t.Fatalf("HK must never be overwritten by mainland calibration: %+v", hkIntel)
	}
	_ = hkIP
}

func TestApplyCNCalibration_BroadbandOverridesMobileAndHandlesIDCAndBusiness(t *testing.T) {
	cmccBroadband := &model.IPIntel{
		IP:           "2409:8a55:1::1",
		Country:      "CN",
		CountryName:  "中国",
		ISP:          "移动",
		IsMobile:     true,
		UsageTypeRaw: "mobile",
		DetectMethod: "ip2region_cn_isp",
	}
	applyCNCalibration(cmccBroadband, &adapter.CNGeoCalibration{
		Country:      "CN",
		Province:     "广东省",
		ISP:          "中国移动",
		NetworkType:  "broadband",
		LockProvince: true,
		Source:       "zx_ipv6",
	}, "")
	if cmccBroadband.IsMobile || cmccBroadband.UsageTypeRaw != "residential" || cmccBroadband.EffectiveIPType() != "residential" {
		t.Fatalf("CMCC broadband IPv6 must override mobile to residential, got %+v", cmccBroadband)
	}

	carrierIDC := &model.IPIntel{
		IP:           "240e:97c::1",
		Country:      "CN",
		CountryName:  "中国",
		ISP:          "电信",
		UsageTypeRaw: "isp",
		DetectMethod: "ip2region_cn_isp",
	}
	applyCNCalibration(carrierIDC, &adapter.CNGeoCalibration{
		Country:      "CN",
		Province:     "广东省",
		ISP:          "中国电信",
		NetworkType:  "idc",
		LockProvince: true,
		Source:       "zx_ipv6",
	}, "")
	if !carrierIDC.IsHosting || carrierIDC.UsageTypeRaw != "hosting" || carrierIDC.InferUsageType() != "hosting" || carrierIDC.EffectiveIPType() != "datacenter" {
		t.Fatalf("CN carrier IDC IPv6 must classify as hosting/datacenter, got %+v", carrierIDC)
	}

	leasedLine := &model.IPIntel{
		IP:           "240e:123::1",
		Country:      "CN",
		CountryName:  "中国",
		ISP:          "电信",
		UsageTypeRaw: "isp",
		DetectMethod: "ip2region_cn_isp",
	}
	applyCNCalibration(leasedLine, &adapter.CNGeoCalibration{
		Country:      "CN",
		Province:     "浙江省",
		ISP:          "中国电信",
		NetworkType:  "business",
		LockProvince: true,
		Source:       "zx_ipv6",
	}, "")
	if leasedLine.IsHosting || leasedLine.IsMobile || leasedLine.UsageTypeRaw != "business" || leasedLine.EffectiveIPType() != "business" || leasedLine.InferUsageType() != "isp" {
		t.Fatalf("CN business IPv6 must classify as business/isp, got %+v", leasedLine)
	}
}

func TestApplyCNGeo_ReplacesStaleOverseasTimezoneAndPreservesValidCNTimezone(t *testing.T) {
	hk := &model.IPIntel{
		IP:       "47.75.1.1",
		Country:  "JP",
		Timezone: "Asia/Tokyo",
	}
	applyCNGeo(hk, &adapter.CNGeoResult{Country: "中国", Province: "香港特别行政区"})
	if hk.Country != "HK" || hk.Timezone != "Asia/Hong_Kong" {
		t.Fatalf("HK stale Asia/Tokyo timezone must reset to Asia/Hong_Kong, got country=%q tz=%q", hk.Country, hk.Timezone)
	}

	tw := &model.IPIntel{
		IP:       "61.220.1.1",
		Country:  "US",
		Timezone: "-06:00",
	}
	applyCNGeo(tw, &adapter.CNGeoResult{Country: "中国", Province: "台湾省", ISP: "中华电信"})
	if tw.Country != "TW" || tw.Timezone != "Asia/Taipei" {
		t.Fatalf("TW stale -06:00 timezone must reset to Asia/Taipei, got country=%q tz=%q", tw.Country, tw.Timezone)
	}

	cnUrumqi := &model.IPIntel{
		IP:       "116.230.1.1",
		Country:  "CN",
		Timezone: "Asia/Urumqi",
	}
	applyCNGeo(cnUrumqi, &adapter.CNGeoResult{Country: "中国", Province: "新疆维吾尔自治区", ISP: "电信"})
	if cnUrumqi.Timezone != "Asia/Urumqi" {
		t.Fatalf("valid CN timezone Asia/Urumqi should be preserved, got %q", cnUrumqi.Timezone)
	}
}
