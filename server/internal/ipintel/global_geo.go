package ipintel

import (
	"strings"

	"detect-radar/internal/adapter"
	"detect-radar/internal/model"
)

type globalGeoLookup interface {
	Lookup(ip string) (*adapter.GlobalGeoRecord, bool)
}

type ipinfoLiteLookup interface {
	Lookup(ip string) (*adapter.IPInfoLiteRecord, bool)
}

type countryMeta struct {
	zh        string
	en        string
	defaultTZ string // non-empty only for unambiguous single-timezone countries/territories
}

var countryMetaTable = map[string]countryMeta{
	"AE": {zh: "阿联酋", en: "United Arab Emirates", defaultTZ: "Asia/Dubai"},
	"AR": {zh: "阿根廷", en: "Argentina", defaultTZ: "America/Argentina/Buenos_Aires"},
	"AT": {zh: "奥地利", en: "Austria", defaultTZ: "Europe/Vienna"},
	"AU": {zh: "澳大利亚", en: "Australia"},
	"BE": {zh: "比利时", en: "Belgium", defaultTZ: "Europe/Brussels"},
	"BG": {zh: "保加利亚", en: "Bulgaria", defaultTZ: "Europe/Sofia"},
	"BH": {zh: "巴林", en: "Bahrain", defaultTZ: "Asia/Bahrain"},
	"BR": {zh: "巴西", en: "Brazil"},
	"CA": {zh: "加拿大", en: "Canada"},
	"CH": {zh: "瑞士", en: "Switzerland", defaultTZ: "Europe/Zurich"},
	"CL": {zh: "智利", en: "Chile"},
	"CN": {zh: "中国", en: "China", defaultTZ: "Asia/Shanghai"},
	"CO": {zh: "哥伦比亚", en: "Colombia", defaultTZ: "America/Bogota"},
	"CZ": {zh: "捷克", en: "Czechia", defaultTZ: "Europe/Prague"},
	"DE": {zh: "德国", en: "Germany", defaultTZ: "Europe/Berlin"},
	"DK": {zh: "丹麦", en: "Denmark", defaultTZ: "Europe/Copenhagen"},
	"EE": {zh: "爱沙尼亚", en: "Estonia", defaultTZ: "Europe/Tallinn"},
	"EG": {zh: "埃及", en: "Egypt", defaultTZ: "Africa/Cairo"},
	"ES": {zh: "西班牙", en: "Spain"},
	"FI": {zh: "芬兰", en: "Finland", defaultTZ: "Europe/Helsinki"},
	"FR": {zh: "法国", en: "France", defaultTZ: "Europe/Paris"},
	"GB": {zh: "英国", en: "United Kingdom", defaultTZ: "Europe/London"},
	"GR": {zh: "希腊", en: "Greece", defaultTZ: "Europe/Athens"},
	"HK": {zh: "中国香港", en: "Hong Kong", defaultTZ: "Asia/Hong_Kong"},
	"HR": {zh: "克罗地亚", en: "Croatia", defaultTZ: "Europe/Zagreb"},
	"HU": {zh: "匈牙利", en: "Hungary", defaultTZ: "Europe/Budapest"},
	"ID": {zh: "印度尼西亚", en: "Indonesia"},
	"IE": {zh: "爱尔兰", en: "Ireland", defaultTZ: "Europe/Dublin"},
	"IL": {zh: "以色列", en: "Israel", defaultTZ: "Asia/Jerusalem"},
	"IN": {zh: "印度", en: "India", defaultTZ: "Asia/Kolkata"},
	"IS": {zh: "冰岛", en: "Iceland", defaultTZ: "Atlantic/Reykjavik"},
	"IT": {zh: "意大利", en: "Italy", defaultTZ: "Europe/Rome"},
	"JP": {zh: "日本", en: "Japan", defaultTZ: "Asia/Tokyo"},
	"KH": {zh: "柬埔寨", en: "Cambodia", defaultTZ: "Asia/Phnom_Penh"},
	"KR": {zh: "韩国", en: "South Korea", defaultTZ: "Asia/Seoul"},
	"KZ": {zh: "哈萨克斯坦", en: "Kazakhstan"},
	"LT": {zh: "立陶宛", en: "Lithuania", defaultTZ: "Europe/Vilnius"},
	"LU": {zh: "卢森堡", en: "Luxembourg", defaultTZ: "Europe/Luxembourg"},
	"LV": {zh: "拉脱维亚", en: "Latvia", defaultTZ: "Europe/Riga"},
	"MD": {zh: "摩尔多瓦", en: "Moldova", defaultTZ: "Europe/Chisinau"},
	"MO": {zh: "中国澳门", en: "Macao", defaultTZ: "Asia/Macau"},
	"MX": {zh: "墨西哥", en: "Mexico"},
	"MY": {zh: "马来西亚", en: "Malaysia", defaultTZ: "Asia/Kuala_Lumpur"},
	"NG": {zh: "尼日利亚", en: "Nigeria", defaultTZ: "Africa/Lagos"},
	"NL": {zh: "荷兰", en: "Netherlands", defaultTZ: "Europe/Amsterdam"},
	"NO": {zh: "挪威", en: "Norway", defaultTZ: "Europe/Oslo"},
	"NZ": {zh: "新西兰", en: "New Zealand", defaultTZ: "Pacific/Auckland"},
	"PE": {zh: "秘鲁", en: "Peru", defaultTZ: "America/Lima"},
	"PH": {zh: "菲律宾", en: "Philippines", defaultTZ: "Asia/Manila"},
	"PK": {zh: "巴基斯坦", en: "Pakistan", defaultTZ: "Asia/Karachi"},
	"PL": {zh: "波兰", en: "Poland", defaultTZ: "Europe/Warsaw"},
	"PT": {zh: "葡萄牙", en: "Portugal"},
	"QA": {zh: "卡塔尔", en: "Qatar", defaultTZ: "Asia/Qatar"},
	"RO": {zh: "罗马尼亚", en: "Romania", defaultTZ: "Europe/Bucharest"},
	"RS": {zh: "塞尔维亚", en: "Serbia", defaultTZ: "Europe/Belgrade"},
	"RU": {zh: "俄罗斯", en: "Russia"},
	"SA": {zh: "沙特阿拉伯", en: "Saudi Arabia", defaultTZ: "Asia/Riyadh"},
	"SE": {zh: "瑞典", en: "Sweden", defaultTZ: "Europe/Stockholm"},
	"SG": {zh: "新加坡", en: "Singapore", defaultTZ: "Asia/Singapore"},
	"SI": {zh: "斯洛文尼亚", en: "Slovenia", defaultTZ: "Europe/Ljubljana"},
	"SK": {zh: "斯洛伐克", en: "Slovakia", defaultTZ: "Europe/Bratislava"},
	"TH": {zh: "泰国", en: "Thailand", defaultTZ: "Asia/Bangkok"},
	"TR": {zh: "土耳其", en: "Turkey", defaultTZ: "Europe/Istanbul"},
	"TW": {zh: "中国台湾", en: "Taiwan", defaultTZ: "Asia/Taipei"},
	"UA": {zh: "乌克兰", en: "Ukraine", defaultTZ: "Europe/Kyiv"},
	"US": {zh: "美国", en: "United States"},
	"VN": {zh: "越南", en: "Vietnam", defaultTZ: "Asia/Ho_Chi_Minh"},
	"ZA": {zh: "南非", en: "South Africa", defaultTZ: "Africa/Johannesburg"},
}

var multiTZSubdivisionMap = map[string]string{
	"US-VA": "America/New_York", "US-NY": "America/New_York", "US-NJ": "America/New_York",
	"US-FL": "America/New_York", "US-GA": "America/New_York", "US-MA": "America/New_York",
	"US-OH": "America/New_York", "US-PA": "America/New_York", "US-DC": "America/New_York",
	"US-NC": "America/New_York", "US-SC": "America/New_York", "US-MI": "America/New_York",
	"US-IL": "America/Chicago", "US-TX": "America/Chicago", "US-IA": "America/Chicago",
	"US-MN": "America/Chicago", "US-MO": "America/Chicago",
	"US-CO": "America/Denver", "US-UT": "America/Denver", "US-AZ": "America/Phoenix",
	"US-CA": "America/Los_Angeles", "US-WA": "America/Los_Angeles", "US-OR": "America/Los_Angeles",
	"US-NV": "America/Los_Angeles", "US-HI": "Pacific/Honolulu",
	"CA-ON": "America/Toronto", "CA-QC": "America/Toronto",
	"CA-AB": "America/Edmonton", "CA-BC": "America/Vancouver",
	"AU-NSW": "Australia/Sydney", "AU-VIC": "Australia/Melbourne", "AU-QLD": "Australia/Brisbane",
	"BR-SP": "America/Sao_Paulo", "BR-RJ": "America/Sao_Paulo",
	"CL-RM": "America/Santiago", "ES-MD": "Europe/Madrid", "ES-AR": "Europe/Madrid",
	"MX-CMX": "America/Mexico_City", "MX-QUE": "America/Mexico_City",
}

func localizedCountryNames(cc, fallbackEN string) (zh, en string) {
	cc = strings.ToUpper(strings.TrimSpace(cc))
	if m, ok := countryMetaTable[cc]; ok {
		return m.zh, m.en
	}
	en = strings.TrimSpace(fallbackEN)
	if en == "" {
		en = cc
	}
	return en, en
}

func resolveGeoTimezone(cc, regionCode string) string {
	cc = strings.ToUpper(strings.TrimSpace(cc))
	if m, ok := countryMetaTable[cc]; ok && m.defaultTZ != "" {
		return m.defaultTZ
	}
	rc := strings.ToUpper(strings.TrimSpace(regionCode))
	if tz, ok := multiTZSubdivisionMap[rc]; ok {
		return tz
	}
	return ""
}

func applyGlobalGeoRecord(intel *model.IPIntel, rec *adapter.GlobalGeoRecord) {
	if intel == nil || rec == nil || rec.Country == "" || rec.Country == "CN" {
		return
	}
	prevCC := strings.ToUpper(strings.TrimSpace(intel.Country))
	prevCity := strings.TrimSpace(intel.City)
	zhCountry, enCountry := localizedCountryNames(rec.Country, "")

	intel.Country = rec.Country
	intel.CountryName = zhCountry

	if prevCC != rec.Country {
		intel.Region = rec.Region
		intel.City = rec.City
		intel.Postal = rec.Postal
		intel.Latitude = 0
		intel.Longitude = 0
		intel.Timezone = resolveGeoTimezone(rec.Country, rec.RegionCode)
		intel.GeoZH = &model.LocalizedGeo{
			CountryName: zhCountry,
			Region:      rec.Region,
			City:        rec.City,
		}
		intel.GeoEN = &model.LocalizedGeo{
			CountryName: enCountry,
			Region:      rec.Region,
			City:        rec.City,
		}
		return
	}

	// Same country: upgrade city/region/postal from first-party geofeed.
	if rec.Region != "" {
		intel.Region = rec.Region
		if intel.GeoEN != nil {
			intel.GeoEN.Region = rec.Region
		}
		if intel.GeoZH != nil && intel.GeoZH.Region == "" {
			intel.GeoZH.Region = rec.Region
		}
	}
	if rec.City != "" {
		cityChanged := prevCity != "" && !strings.EqualFold(prevCity, rec.City)
		intel.City = rec.City
		if intel.GeoEN != nil {
			intel.GeoEN.City = rec.City
		}
		if intel.GeoZH != nil {
			if cityChanged || intel.GeoZH.City == "" {
				intel.GeoZH.City = rec.City
			}
		}
		if cityChanged {
			intel.Latitude = 0
			intel.Longitude = 0
		}
	}
	if rec.Postal != "" {
		intel.Postal = rec.Postal
	}
	if tz := resolveGeoTimezone(rec.Country, rec.RegionCode); tz != "" {
		intel.Timezone = tz
	}
}

func applyIPInfoLiteCountry(intel *model.IPIntel, rec *adapter.IPInfoLiteRecord) {
	if intel == nil || rec == nil || rec.CountryCode == "" || rec.CountryCode == "CN" {
		return
	}
	prevCC := strings.ToUpper(strings.TrimSpace(intel.Country))
	if prevCC == rec.CountryCode {
		return
	}

	zhCountry, enCountry := localizedCountryNames(rec.CountryCode, rec.Country)
	intel.Country = rec.CountryCode
	intel.CountryName = zhCountry
	// Country changed vs base city DB: clear mismatched city/region/coords rather than showing stale wrong-country data.
	intel.Region = ""
	intel.City = ""
	intel.Postal = ""
	intel.Latitude = 0
	intel.Longitude = 0
	intel.Timezone = resolveGeoTimezone(rec.CountryCode, "")
	intel.GeoZH = &model.LocalizedGeo{CountryName: zhCountry}
	intel.GeoEN = &model.LocalizedGeo{CountryName: enCountry}
}

// applyOverseasGeo applies first-party Geofeed calibration (global-geo.mmdb)
// and daily country arbitration (ipinfo_lite.mmdb) to non-mainland-CN IPs.
func (s *IPIntelService) applyOverseasGeo(intel *model.IPIntel, ip string) {
	if intel == nil {
		return
	}
	if strings.EqualFold(strings.TrimSpace(intel.Country), "CN") {
		return
	}
	if s.globalGeo != nil {
		if rec, ok := s.globalGeo.Lookup(ip); ok {
			applyGlobalGeoRecord(intel, rec)
			return
		}
	}
	if s.ipinfoLite != nil {
		if rec, ok := s.ipinfoLite.Lookup(ip); ok {
			applyIPInfoLiteCountry(intel, rec)
		}
	}
}
