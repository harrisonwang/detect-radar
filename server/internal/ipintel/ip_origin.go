package ipintel

import (
	"detect-radar/internal/netcatalog"
	"strconv"
	"strings"

	"detect-radar/internal/model"
)

var invalidOriginCountryCodes = map[string]struct{}{
	"":   {},
	"ZZ": {},
	"XX": {},
	"EU": {},
	"AP": {},
	"A1": {},
	"A2": {},
	"O1": {},
	"UN": {},
	"--": {},
}

var originCountryAliases = map[string]string{
	"UK": "GB",
	"FX": "FR",
}

// Domestic administrative territories that share RIR allocations with their
// sovereign parent without constituting cross-border broadcast routing.
// Greater China (HK/MO/TW) and offshore jurisdictions (VG/KY/BM/CW/SC/PA/BS)
// are intentionally excluded and always stay distinct buckets.
var originDomesticParent = map[string]string{
	"GG": "GB",
	"JE": "GB",
	"IM": "GB",
	"GI": "GB",
	"PR": "US",
	"VI": "US",
	"GU": "US",
	"MP": "US",
	"AS": "US",
	"GP": "FR",
	"MQ": "FR",
	"GF": "FR",
	"RE": "FR",
	"YT": "FR",
	"PM": "FR",
	"BL": "FR",
	"MF": "FR",
	"AX": "FI",
	"FO": "DK",
	"GL": "DK",
}

var anycastCloudProviders = map[string]struct{}{
	"cloudflare":      {},
	"cloudflare_warp": {},
	"fastly":          {},
	"bunny":           {},
}

var anycastASNs = map[uint64]struct{}{
	13335:  {}, // Cloudflare
	209242: {}, // Cloudflare Spectrum / WARP
	54113:  {}, // Fastly
	20940:  {}, // Akamai
	16625:  {}, // Akamai
	32787:  {}, // Akamai Prolexic
	200325: {}, // Bunny
	15133:  {}, // Edgio / Edgecast
	19551:  {}, // Imperva / Incapsula
}

var cloudRegionASNs = map[uint64]struct{}{
	16509:  {}, // AWS
	14618:  {}, // AWS
	15169:  {}, // Google
	396982: {}, // Google Cloud
	8075:   {}, // Microsoft Azure
	31898:  {}, // Oracle Cloud
	45102:  {}, // Alibaba Cloud International
	37963:  {}, // Alibaba Cloud China
	132203: {}, // Tencent Cloud International
	45090:  {}, // Tencent Cloud China
	14061:  {}, // DigitalOcean
	63949:  {}, // Akamai / Linode
	20473:  {}, // Vultr / Choopa
	16276:  {}, // OVH
	24940:  {}, // Hetzner
	136907: {}, // Huawei Cloud
	55990:  {}, // Huawei Cloud
	36351:  {}, // IBM Cloud / SoftLayer
	12876:  {}, // Scaleway
	199524: {}, // Gcore
	60781:  {}, // Leaseweb
	16265:  {}, // Leaseweb
	28753:  {}, // Leaseweb
}

var countryPrimaryRIR = map[string]string{
	// ARIN
	"US": "arin", "CA": "arin", "PR": "arin", "VI": "arin", "GU": "arin", "MP": "arin", "AS": "arin",
	"BM": "arin", "KY": "arin", "VG": "arin", "BS": "arin", "BB": "arin", "JM": "arin", "AG": "arin",
	"AI": "arin", "DM": "arin", "GD": "arin", "KN": "arin", "LC": "arin", "MS": "arin", "TC": "arin",
	"VC": "arin", "PM": "arin", "BL": "arin", "MF": "arin", "SX": "arin",
	// APNIC
	"CN": "apnic", "HK": "apnic", "MO": "apnic", "TW": "apnic", "JP": "apnic", "KR": "apnic",
	"SG": "apnic", "AU": "apnic", "NZ": "apnic", "IN": "apnic", "ID": "apnic", "MY": "apnic",
	"TH": "apnic", "VN": "apnic", "PH": "apnic", "PK": "apnic", "BD": "apnic", "LK": "apnic",
	"NP": "apnic", "KH": "apnic", "LA": "apnic", "MM": "apnic", "MN": "apnic", "BN": "apnic",
	"MV": "apnic", "BT": "apnic", "AF": "apnic", "FJ": "apnic", "PG": "apnic", "NC": "apnic",
	"PF": "apnic", "WS": "apnic", "TO": "apnic", "VU": "apnic", "SB": "apnic", "KI": "apnic",
	"NR": "apnic", "TV": "apnic", "FM": "apnic", "MH": "apnic", "PW": "apnic", "TL": "apnic",
	"KP": "apnic",
	// LACNIC
	"BR": "lacnic", "MX": "lacnic", "AR": "lacnic", "CL": "lacnic", "CO": "lacnic", "PE": "lacnic",
	"VE": "lacnic", "EC": "lacnic", "UY": "lacnic", "PY": "lacnic", "BO": "lacnic", "CR": "lacnic",
	"PA": "lacnic", "DO": "lacnic", "GT": "lacnic", "HN": "lacnic", "SV": "lacnic", "NI": "lacnic",
	"CU": "lacnic", "HT": "lacnic", "TT": "lacnic", "GY": "lacnic", "SR": "lacnic", "BZ": "lacnic",
	"CW": "lacnic", "AW": "lacnic", "BQ": "lacnic", "GF": "lacnic", "FK": "lacnic",
	// AFRINIC
	"ZA": "afrinic", "NG": "afrinic", "EG": "afrinic", "KE": "afrinic", "MA": "afrinic", "DZ": "afrinic",
	"TN": "afrinic", "GH": "afrinic", "TZ": "afrinic", "UG": "afrinic", "ET": "afrinic", "CM": "afrinic",
	"CI": "afrinic", "SN": "afrinic", "MU": "afrinic", "AO": "afrinic", "MZ": "afrinic", "ZM": "afrinic",
	"ZW": "afrinic", "BW": "afrinic", "NA": "afrinic", "RW": "afrinic", "SD": "afrinic", "LY": "afrinic",
	"SC": "afrinic", "MG": "afrinic", "ML": "afrinic", "BF": "afrinic", "NE": "afrinic", "TD": "afrinic",
	"GA": "afrinic", "CG": "afrinic", "CD": "afrinic", "BJ": "afrinic", "TG": "afrinic", "SL": "afrinic",
	"LR": "afrinic", "GM": "afrinic", "GN": "afrinic", "CV": "afrinic", "SO": "afrinic", "DJ": "afrinic",
	"ER": "afrinic", "MW": "afrinic", "LS": "afrinic", "SZ": "afrinic", "BI": "afrinic", "CF": "afrinic",
	"GQ": "afrinic", "GW": "afrinic", "KM": "afrinic", "ST": "afrinic", "SS": "afrinic", "MR": "afrinic",
	"RE": "afrinic", "YT": "afrinic",
	// RIPE NCC
	"GB": "ripencc", "DE": "ripencc", "FR": "ripencc", "NL": "ripencc", "IT": "ripencc", "ES": "ripencc",
	"PL": "ripencc", "RU": "ripencc", "UA": "ripencc", "SE": "ripencc", "NO": "ripencc", "FI": "ripencc",
	"DK": "ripencc", "CH": "ripencc", "AT": "ripencc", "BE": "ripencc", "IE": "ripencc", "PT": "ripencc",
	"CZ": "ripencc", "RO": "ripencc", "HU": "ripencc", "GR": "ripencc", "BG": "ripencc", "SK": "ripencc",
	"HR": "ripencc", "SI": "ripencc", "LT": "ripencc", "LV": "ripencc", "EE": "ripencc", "IS": "ripencc",
	"LU": "ripencc", "MT": "ripencc", "CY": "ripencc", "RS": "ripencc", "BA": "ripencc", "MK": "ripencc",
	"AL": "ripencc", "ME": "ripencc", "MD": "ripencc", "BY": "ripencc", "TR": "ripencc", "IL": "ripencc",
	"AE": "ripencc", "SA": "ripencc", "QA": "ripencc", "KW": "ripencc", "BH": "ripencc", "OM": "ripencc",
	"JO": "ripencc", "LB": "ripencc", "IQ": "ripencc", "IR": "ripencc", "SY": "ripencc", "YE": "ripencc",
	"PS": "ripencc", "GE": "ripencc", "AM": "ripencc", "AZ": "ripencc", "KZ": "ripencc", "UZ": "ripencc",
	"TM": "ripencc", "KG": "ripencc", "TJ": "ripencc", "GG": "ripencc", "JE": "ripencc", "IM": "ripencc",
	"GI": "ripencc", "AX": "ripencc", "FO": "ripencc", "GL": "ripencc", "LI": "ripencc", "MC": "ripencc",
	"SM": "ripencc", "AD": "ripencc", "VA": "ripencc", "XK": "ripencc",
}

func NormalizeOriginCountry(code, region, city string) string {
	c := strings.ToUpper(strings.TrimSpace(code))
	if _, invalid := invalidOriginCountryCodes[c]; invalid {
		return ""
	}
	if len(c) != 2 || c[0] < 'A' || c[0] > 'Z' || c[1] < 'A' || c[1] > 'Z' {
		return ""
	}
	if mapped, ok := originCountryAliases[c]; ok {
		c = mapped
	}
	if c == "CN" {
		if gc := model.DetectGreaterChinaCode(region, city); gc != "CN" {
			return gc
		}
	}
	return c
}

func originCountriesEquivalent(a, b string) bool {
	if a == "" || b == "" {
		return false
	}
	if a == b {
		return true
	}
	pa := a
	if p, ok := originDomesticParent[a]; ok {
		pa = p
	}
	pb := b
	if p, ok := originDomesticParent[b]; ok {
		pb = p
	}
	return pa == pb
}

func parseOriginASN(raw string) uint64 {
	s := strings.TrimSpace(strings.ToUpper(raw))
	s = strings.TrimPrefix(s, "AS")
	if s == "" {
		return 0
	}
	n, err := strconv.ParseUint(s, 10, 64)
	if err != nil {
		return 0
	}
	return n
}

func isAnycastNetwork(ip string, asn uint64, cloudProvider string) bool {
	if cloudProvider != "" {
		if _, ok := anycastCloudProviders[strings.ToLower(strings.TrimSpace(cloudProvider))]; ok {
			return true
		}
	}
	if asn > 0 {
		if _, ok := anycastASNs[asn]; ok {
			return true
		}
	}
	if cat := netcatalog.DefaultCatalog(); cat != nil {
		if _, ok := cat.LookupPublicDNSIP(ip); ok {
			return true
		}
	}
	return false
}

func isCloudRegionNetwork(asn uint64, cloudProvider string) bool {
	if strings.TrimSpace(cloudProvider) != "" {
		return true
	}
	if asn > 0 {
		_, ok := cloudRegionASNs[asn]
		return ok
	}
	return false
}

func isCrossRIR(rir, geoCountry string) bool {
	r := strings.ToLower(strings.TrimSpace(rir))
	if r == "" || geoCountry == "" {
		return false
	}
	expected, ok := countryPrimaryRIR[geoCountry]
	if !ok {
		return false
	}
	return expected != r
}

func resolveServingIPOrigin(rec *ServingRecord, geo *model.IPIntel) *model.IPOrigin {
	if rec == nil {
		return nil
	}
	var asnNum uint64
	asnCountry := ""
	if rec.ASN != nil {
		asnNum = uint64(rec.ASN.Number)
		asnCountry = NormalizeOriginCountry(rec.ASN.Country, "", "")
	}
	regCC := NormalizeOriginCountry(rec.RegistryCountry, "", "")
	geoCC := ""
	if geo != nil {
		geoCC = NormalizeOriginCountry(geo.Country, geo.Region, geo.City)
	}
	rir := strings.ToLower(strings.TrimSpace(rec.RIR))
	if rir == "" && rec.ASN != nil {
		rir = strings.ToLower(strings.TrimSpace(rec.ASN.RIR))
	}

	out := &model.IPOrigin{
		RIR:             rir,
		RegistryCountry: regCC,
		GeoCountry:      geoCC,
		ASNCountry:      asnCountry,
	}

	if rec.IsAnycast || rec.IsWARP || isAnycastNetwork(rec.IP, asnNum, rec.ProviderKey) {
		out.Status = model.IPOriginAnycast
		return out
	}

	// Major global cloud providers frequently announce transferred/cross-RIR pools
	// across regions; only classify them as leased when an active current RPKI
	// cross-organization sublease flag is present (not historical CAIDA-only inference).
	isCloudNet := isCloudRegionNetwork(asnNum, rec.ProviderKey)
	if rec.IsLeased && (!isCloudNet || rec.IsLeasedRPKI) {
		out.Status = model.IPOriginLeased
		if regCC != "" && geoCC != "" && !originCountriesEquivalent(regCC, geoCC) {
			out.CrossRIR = isCrossRIR(rir, geoCC)
		}
		return out
	}

	if regCC == "" || geoCC == "" {
		out.Status = model.IPOriginUnknown
		return out
	}

	if originCountriesEquivalent(regCC, geoCC) {
		out.Status = model.IPOriginNative
		return out
	}

	out.CrossRIR = isCrossRIR(rir, geoCC)
	if isCloudNet {
		out.Status = model.IPOriginCloudRegion
		return out
	}

	out.Status = model.IPOriginBroadcast
	return out
}
