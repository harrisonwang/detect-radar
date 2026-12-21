package service

import (
	"strings"

	"detect-radar/internal/adapter"
	"detect-radar/internal/model"
)

func detectGreaterChinaCode(fields ...string) string {
	for _, field := range fields {
		lower := strings.ToLower(field)
		switch {
		case strings.Contains(lower, "香港") || strings.Contains(lower, "hong kong"):
			return "HK"
		case strings.Contains(lower, "澳门") || strings.Contains(lower, "澳門") || strings.Contains(lower, "macau") || strings.Contains(lower, "macao"):
			return "MO"
		case strings.Contains(lower, "台湾") || strings.Contains(lower, "臺灣") || strings.Contains(lower, "taiwan"):
			return "TW"
		}
	}
	return "CN"
}

func detectGreaterChinaGeo(cn *adapter.CNGeoResult) (code, zhCountry, enCountry, tz string) {
	switch detectGreaterChinaCode(cn.Province, cn.City) {
	case "HK":
		return "HK", "中国香港", "Hong Kong", "Asia/Hong_Kong"
	case "MO":
		return "MO", "中国澳门", "Macao", "Asia/Macau"
	case "TW":
		return "TW", "中国台湾", "Taiwan", "Asia/Taipei"
	default:
		return "CN", "中国", "China", "Asia/Shanghai"
	}
}

func defaultGreaterChinaTimezone(code string) (string, bool) {
	switch code {
	case "CN":
		return "Asia/Shanghai", true
	case "HK":
		return "Asia/Hong_Kong", true
	case "MO":
		return "Asia/Macau", true
	case "TW":
		return "Asia/Taipei", true
	default:
		return "", false
	}
}

func healGreaterChinaTimezone(intel *model.IPIntel) bool {
	if intel == nil {
		return false
	}
	defaultTZ, ok := defaultGreaterChinaTimezone(intel.Country)
	if !ok || isValidGreaterChinaTimezone(intel.Country, intel.Timezone) {
		return false
	}
	intel.Timezone = defaultTZ
	return true
}

func isValidGreaterChinaTimezone(code, tz string) bool {
	tz = strings.TrimSpace(tz)
	if tz == "" {
		return false
	}
	if tz == "+08:00" || tz == "+0800" {
		return true
	}
	switch code {
	case "HK":
		return tz == "Asia/Hong_Kong"
	case "MO":
		return tz == "Asia/Macau" || tz == "Asia/Macao"
	case "TW":
		return tz == "Asia/Taipei"
	default:
		return tz == "Asia/Shanghai" || tz == "Asia/Chongqing" || tz == "Asia/Harbin" || tz == "Asia/Urumqi"
	}
}

func applyCNGeo(intel *model.IPIntel, cn *adapter.CNGeoResult) {
	prevEN := intel.GeoEN
	code, zhCountry, enCountry, defaultTZ := detectGreaterChinaGeo(cn)
	intel.Country = code
	intel.CountryName = zhCountry
	intel.Region = cn.Province
	intel.City = cn.City

	zhGeo := &model.LocalizedGeo{
		CountryName: zhCountry,
		Region:      cn.Province,
		City:        cn.City,
	}
	enGeo := &model.LocalizedGeo{
		CountryName: enCountry,
	}
	if cn.Province != "" {
		enGeo.Region = translateCNProvinceEN(cn.Province)
	}
	if cn.City != "" {
		enGeo.City = translateCNCityEN(cn.City)
	}
	if cn.ISP != "" {
		intel.ISP = cn.ISP
		zhGeo.ISP = cn.ISP
		enGeo.ISP = translateCNISPEN(cn.ISP)
	} else if prevEN != nil && !containsCJK(prevEN.ISP) {
		enGeo.ISP = prevEN.ISP
	}
	if intel.GeoZH != nil && zhGeo.ISP == "" {
		zhGeo.ISP = intel.GeoZH.ISP
	}
	intel.GeoZH = zhGeo
	intel.GeoEN = enGeo
	if !isValidGreaterChinaTimezone(code, intel.Timezone) {
		intel.Timezone = defaultTZ
	}
	intel.Postal = ""
	intel.Latitude = 0
	intel.Longitude = 0
	intel.Source = "ip2region-cn"
	if !strings.Contains(intel.Tier, "CN") {
		intel.Tier = appendTier(intel.Tier, "CN")
	}

	if cn.CloudProvider() != "" {
		if !intel.IsHosting {
			intel.IsHosting = true
			intel.UsageTypeRaw = "hosting"
			intel.DetectMethod = "ip2region_cn_cloud"
		}
		if intel.Confidence < 95 {
			intel.Confidence = 95
		}
		intel.NeedsDeepScan = false
		return
	}

	if intel.IsHosting {
		if intel.Confidence < 95 {
			intel.Confidence = 95
		}
		return
	}

	if usage := cn.ConsumerUsageRaw(); usage != "" {
		if intel.UsageTypeRaw == "" || (usage == "education" && intel.UsageTypeRaw != "education") || (usage == "mobile" && intel.UsageTypeRaw == "isp") {
			intel.UsageTypeRaw = usage
		}
		if usage == "mobile" && intel.UsageTypeRaw == "mobile" {
			intel.IsMobile = true
		}
		if intel.DetectMethod == "" || intel.NeedsDeepScan {
			intel.DetectMethod = "ip2region_cn_isp"
		}
		if intel.Confidence < 95 {
			intel.Confidence = 95
		}
		intel.NeedsDeepScan = false
		return
	}

	if intel.InferUsageType() != model.UsageTypeUnknown && intel.Confidence < 95 {
		intel.Confidence = 95
	}
}

func canonicalCNProvinceKey(region string) string {
	s := strings.TrimSpace(region)
	if s == "" {
		return ""
	}
	if !containsCJK(s) {
		low := strings.ToLower(s)
		switch {
		case low == "beijing" || low == "peking":
			return "北京"
		case low == "shanghai":
			return "上海"
		case low == "tianjin":
			return "天津"
		case low == "chongqing":
			return "重庆"
		case low == "shaanxi":
			return "陕西"
		case low == "shanxi":
			return "山西"
		case low == "inner mongolia" || low == "nei mongol" || low == "neimenggu":
			return "内蒙古"
		case low == "tibet" || low == "xizang":
			return "西藏"
		default:
			return low
		}
	}
	return normalizeCNRegion(s)
}

func sameCNProvince(a, b string) bool {
	ka := canonicalCNProvinceKey(a)
	kb := canonicalCNProvinceKey(b)
	if ka == "" || kb == "" {
		return false
	}
	if ka == kb {
		return true
	}
	enA := strings.ToLower(strings.TrimSpace(translateCNProvinceEN(a)))
	enB := strings.ToLower(strings.TrimSpace(translateCNProvinceEN(b)))
	return enA != "" && enA == enB
}

func isCNHQProvince(region string) bool {
	k := canonicalCNProvinceKey(region)
	return k == "北京" || k == "上海"
}

func applyCNCalibration(intel *model.IPIntel, cal *adapter.CNGeoCalibration, l1Region string) {
	if intel == nil || cal == nil {
		return
	}
	if intel.Country == "HK" || intel.Country == "MO" || intel.Country == "TW" {
		return
	}

	prevRegion := intel.Region
	prevCity := intel.City
	prevEN := intel.GeoEN

	if cal.Country == "CN" {
		intel.Country = "CN"
		intel.CountryName = "中国"
	}

	geoModified := false
	switch {
	case cal.OverrideGeo:
		intel.Region = cal.Province
		if cal.ProvinceOnly || cal.Province == "" {
			intel.City = ""
		} else if cal.City != "" {
			intel.City = cal.City
		} else if !sameCNProvince(prevRegion, cal.Province) {
			intel.City = ""
		}
		geoModified = true
	case cal.LockProvince && cal.Province != "":
		if intel.Region == "" || !sameCNProvince(intel.Region, cal.Province) {
			intel.Region = cal.Province
			intel.City = cal.City
			geoModified = true
		} else {
			intel.Region = cal.Province
			if cal.ProvinceOnly {
				intel.City = ""
				geoModified = true
			}
		}
	case cal.HQGuard:
		if isCNHQProvince(intel.Region) && !sameCNProvince(l1Region, intel.Region) {
			intel.Region = ""
			intel.City = ""
			geoModified = true
		}
	}

	if cal.ISP != "" && !intel.IsHosting {
		if intel.ISP == "" || cal.OverrideGeo || cal.Source == "zx_ipv6" {
			intel.ISP = cal.ISP
		}
	}

	if cal.NetworkType == "idc" {
		intel.IsHosting = true
		intel.IsMobile = false
		intel.UsageTypeRaw = "hosting"
		intel.NeedsDeepScan = false
		if intel.DetectMethod == "" || intel.DetectMethod == "ip2region_cn_isp" || intel.DetectMethod == "access_asn" {
			intel.DetectMethod = "cn_geo_idc"
		}
	} else if !intel.IsHosting {
		switch cal.NetworkType {
		case "mobile":
			intel.IsMobile = true
			intel.UsageTypeRaw = "mobile"
			intel.NeedsDeepScan = false
			if intel.DetectMethod == "" || intel.DetectMethod == "ip2region_cn_isp" {
				intel.DetectMethod = "cn_geo_mobile"
			}
		case "broadband":
			intel.IsMobile = false
			intel.UsageTypeRaw = "residential"
			intel.NeedsDeepScan = false
			if intel.DetectMethod == "" || intel.DetectMethod == "ip2region_cn_isp" || intel.DetectMethod == "access_asn" {
				intel.DetectMethod = "cn_geo_broadband"
			}
		case "business":
			intel.IsMobile = false
			intel.UsageTypeRaw = "business"
			intel.NeedsDeepScan = false
			if intel.DetectMethod == "" || intel.DetectMethod == "ip2region_cn_isp" || intel.DetectMethod == "access_asn" {
				intel.DetectMethod = "cn_geo_business"
			}
		case "education":
			intel.IsMobile = false
			intel.UsageTypeRaw = "education"
			intel.NeedsDeepScan = false
			if intel.DetectMethod == "" || intel.DetectMethod == "ip2region_cn_isp" || intel.DetectMethod == "access_asn" {
				intel.DetectMethod = "cn_geo_education"
			}
		}
	}

	if geoModified || intel.Region != prevRegion || intel.City != prevCity || intel.GeoZH == nil || intel.GeoEN == nil {
		zhGeo := &model.LocalizedGeo{
			CountryName: intel.CountryName,
			Region:      intel.Region,
			City:        intel.City,
			ISP:         intel.ISP,
		}
		enGeo := &model.LocalizedGeo{
			CountryName: "China",
		}
		if intel.Region != "" {
			enGeo.Region = translateCNProvinceEN(intel.Region)
		}
		if intel.City != "" {
			enGeo.City = translateCNCityEN(intel.City)
		}
		if intel.ISP != "" {
			enGeo.ISP = translateCNISPEN(intel.ISP)
		} else if prevEN != nil && !containsCJK(prevEN.ISP) {
			enGeo.ISP = prevEN.ISP
		}
		intel.GeoZH = zhGeo
		intel.GeoEN = enGeo
		if geoModified {
			intel.Postal = ""
			intel.Latitude = 0
			intel.Longitude = 0
		}
	}

	if !isValidGreaterChinaTimezone("CN", intel.Timezone) {
		intel.Timezone = "Asia/Shanghai"
	}
	if (cal.NetworkType != "" || intel.IsHosting || intel.InferUsageType() != model.UsageTypeUnknown) && intel.Confidence < 95 {
		intel.Confidence = 95
	}
	if !strings.Contains(intel.Tier, "CN") {
		intel.Tier = appendTier(intel.Tier, "CN")
	}
}
