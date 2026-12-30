package netcatalog

import (
	"detect-radar/internal/i18n"
	"detect-radar/internal/util"
	"strconv"
	"strings"
	"sync/atomic"

	"detect-radar/dnsassessment"
	"detect-radar/internal/model"
	"detect-radar/internal/repository"
)

var (
	defaultCatalog   atomic.Pointer[NetworkCatalog]
	aliasPunctuation = strings.NewReplacer(",", "", ".", "")
)

func SetDefaultCatalog(cat *NetworkCatalog) {
	defaultCatalog.Store(cat)
	if cat != nil {
		dnsassessment.SetDefaultCatalog(cat)
	} else {
		dnsassessment.SetDefaultCatalog(nil)
	}
}

func DefaultCatalog() *NetworkCatalog {
	return defaultCatalog.Load()
}

type NetworkCatalog struct {
	snap *repository.CatalogSnapshot
}

func NewNetworkCatalogFromSeedFile(seedPath string) (*NetworkCatalog, error) {
	snap, err := repository.LoadSnapshotFromSeedFile(seedPath)
	if err != nil {
		return nil, err
	}
	return &NetworkCatalog{snap: snap}, nil
}

func (c *NetworkCatalog) Stats() map[string]int {
	if c == nil || c.snap == nil {
		return map[string]int{}
	}
	snap := c.snap
	accessCount := 0
	for _, a := range snap.ASNs {
		if a.Role == "access" {
			accessCount++
		}
	}
	return map[string]int{
		"asn_count":        len(snap.ASNs),
		"access_asn_count": accessCount,
		"alias_count":      len(snap.ExactAliases),
		"public_dns_count": len(snap.PublicDNSIPs),
		"geo_name_count":   len(snap.ProvincesEN) + len(snap.CitiesEN),
	}
}

func (c *NetworkCatalog) LookupASNRow(asn uint64) (repository.CatalogASN, bool) {
	if c == nil || c.snap == nil || asn == 0 {
		return repository.CatalogASN{}, false
	}
	row, ok := c.snap.ASNs[asn]
	return row, ok
}

func (c *NetworkCatalog) LookupASNStr(raw string) (repository.CatalogASN, bool) {
	num := parseCatalogASN(raw)
	if num == 0 {
		return repository.CatalogASN{}, false
	}
	return c.LookupASNRow(num)
}

func parseCatalogASN(raw string) uint64 {
	s := strings.ToUpper(strings.TrimSpace(raw))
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

func aliasNormalizeKey(raw string) string {
	s := strings.ToLower(aliasPunctuation.Replace(raw))
	return strings.Join(strings.Fields(s), " ")
}

func (c *NetworkCatalog) MatchAliasRow(raw string) (repository.CatalogAlias, bool) {
	if c == nil || c.snap == nil {
		return repository.CatalogAlias{}, false
	}
	snap := c.snap
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return repository.CatalogAlias{}, false
	}
	lower := strings.ToLower(trimmed)
	norm := aliasNormalizeKey(trimmed)

	if row, ok := snap.ExactAliases[norm]; ok {
		return row, true
	}
	if lower != norm {
		if row, ok := snap.ExactAliases[lower]; ok {
			return row, true
		}
	}

	for _, sub := range snap.SubAliases {
		if sub.AliasKey != "" && (strings.Contains(lower, sub.AliasKey) || strings.Contains(norm, sub.AliasKey)) {
			return sub, true
		}
	}
	return repository.CatalogAlias{}, false
}

func (c *NetworkCatalog) LookupPublicDNSIP(ip string) (dnsassessment.CatalogEntry, bool) {
	if c == nil || c.snap == nil || ip == "" {
		return dnsassessment.CatalogEntry{}, false
	}
	row, ok := c.snap.PublicDNSIPs[strings.TrimSpace(ip)]
	if !ok {
		return dnsassessment.CatalogEntry{}, false
	}
	return dnsassessment.CatalogEntry{
		Role:   "public_dns",
		NameEN: row.NameEN,
		NameZH: row.NameZH,
	}, true
}

func (c *NetworkCatalog) LookupASN(asn uint64) (dnsassessment.CatalogEntry, bool) {
	row, ok := c.LookupASNRow(asn)
	if !ok {
		return dnsassessment.CatalogEntry{}, false
	}
	return dnsassessment.CatalogEntry{
		Role:   row.Role,
		NameEN: row.NameEN,
		NameZH: row.NameZH,
	}, true
}

func (c *NetworkCatalog) MatchNetworkAlias(raw string) (dnsassessment.CatalogEntry, bool) {
	row, ok := c.MatchAliasRow(raw)
	if !ok {
		return dnsassessment.CatalogEntry{}, false
	}
	return dnsassessment.CatalogEntry{
		Role:   row.Role,
		NameEN: row.NameEN,
		NameZH: row.NameZH,
	}, true
}

func (c *NetworkCatalog) TranslateProvinceEN(province string) string {
	key := util.TrimCNAdminSuffix(province)
	if c != nil && c.snap != nil {
		if en, ok := c.snap.ProvincesEN[key]; ok {
			return en
		}
	}
	if !util.ContainsCJK(province) {
		return strings.TrimSpace(province)
	}
	return ""
}

func (c *NetworkCatalog) TranslateCityEN(city string) string {
	key := util.TrimCNAdminSuffix(city)
	if c != nil && c.snap != nil {
		if en, ok := c.snap.CitiesEN[key]; ok {
			return en
		}
	}
	if !util.ContainsCJK(city) {
		return strings.TrimSpace(city)
	}
	return ""
}

func (c *NetworkCatalog) TranslateISPEN(isp string) string {
	trimmed := strings.TrimSpace(isp)
	if trimmed == "" {
		return ""
	}
	if row, ok := c.MatchAliasRow(trimmed); ok && row.NameEN != "" {
		return row.NameEN
	}
	if !util.ContainsCJK(trimmed) {
		return trimmed
	}
	return ""
}

func CleanNetworkLabel(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || strings.EqualFold(trimmed, "unknown") || trimmed == "-" || strings.EqualFold(trimmed, "n/a") {
		return ""
	}
	return trimmed
}

func (c *NetworkCatalog) LocalizeNetwork(raw, asn, lang string) string {
	lang = i18n.ScriptLang(lang)
	trimmed := CleanNetworkLabel(raw)
	if trimmed != "" {
		if row, ok := c.MatchAliasRow(trimmed); ok {
			if lang == "zh" && row.NameZH != "" {
				return row.NameZH
			}
			if row.NameEN != "" {
				return row.NameEN
			}
			if lang == "en" && util.ContainsCJK(trimmed) {
				return ""
			}
			return trimmed
		}
	}
	if asnRow, ok := c.LookupASNStr(asn); ok {
		if trimmed == "" {
			if lang == "zh" && asnRow.NameZH != "" {
				return asnRow.NameZH
			}
			if asnRow.NameEN != "" {
				return asnRow.NameEN
			}
		}
		if lang == "zh" && asnRow.Role != "public_dns" && asnRow.NameZH != "" && util.ContainsCJK(asnRow.NameZH) {
			return asnRow.NameZH
		}
		if lang == "en" && util.ContainsCJK(trimmed) && asnRow.NameEN != "" {
			return asnRow.NameEN
		}
	}
	if lang == "en" && util.ContainsCJK(trimmed) {
		return ""
	}
	return trimmed
}

func (c *NetworkCatalog) NormalizeIntelISP(isp, org, asn, lang string) string {
	lang = i18n.ScriptLang(lang)
	cleaned := CleanNetworkLabel(isp)
	if cleaned != "" {
		if row, ok := c.MatchAliasRow(cleaned); ok && (row.Role != "public_dns" || util.ContainsCJK(cleaned)) {
			if lang == "zh" && row.NameZH != "" {
				return row.NameZH
			}
			if row.NameEN != "" {
				return row.NameEN
			}
			if lang == "en" && util.ContainsCJK(cleaned) {
				return ""
			}
			return cleaned
		}
		if asnRow, ok := c.LookupASNStr(asn); ok && asnRow.Role != "public_dns" {
			if lang == "zh" && asnRow.NameZH != "" && (util.ContainsCJK(asnRow.NameZH) || util.ContainsCJK(cleaned)) {
				return asnRow.NameZH
			}
			if lang == "en" && util.ContainsCJK(cleaned) && asnRow.NameEN != "" {
				return asnRow.NameEN
			}
		}
		if lang == "en" && util.ContainsCJK(cleaned) {
			if cleanedOrg := CleanNetworkLabel(org); cleanedOrg != "" && !util.ContainsCJK(cleanedOrg) {
				return cleanedOrg
			}
			return ""
		}
		return cleaned
	}

	cleanedOrg := CleanNetworkLabel(org)
	if cleanedOrg != "" {
		if row, ok := c.MatchAliasRow(cleanedOrg); ok && (row.Role != "public_dns" || util.ContainsCJK(cleanedOrg)) {
			if lang == "zh" && row.NameZH != "" {
				return row.NameZH
			}
			if row.NameEN != "" {
				return row.NameEN
			}
			if lang == "en" && util.ContainsCJK(cleanedOrg) {
				return ""
			}
			return cleanedOrg
		}
	}
	if asnRow, ok := c.LookupASNStr(asn); ok && asnRow.Role != "public_dns" {
		if lang == "zh" && asnRow.NameZH != "" {
			return asnRow.NameZH
		}
		if asnRow.NameEN != "" {
			return asnRow.NameEN
		}
	}
	return ""
}

func isCloudOrIDCName(raw string) bool {
	s := strings.ToLower(strings.TrimSpace(raw))
	if s == "" {
		return false
	}
	return strings.Contains(s, "云") ||
		strings.Contains(s, "cloud") ||
		strings.Contains(s, "idc") ||
		strings.Contains(s, "datacenter") ||
		strings.Contains(s, "data center")
}

func inferCNCarrierGroup(intel *model.IPIntel, extraNames ...string) string {
	if intel == nil || !strings.EqualFold(strings.TrimSpace(intel.Country), "CN") || intel.IsHostingOrProxy() {
		return ""
	}
	candidates := make([]string, 0, 2+len(extraNames))
	candidates = append(candidates, intel.ISP, intel.Org)
	candidates = append(candidates, extraNames...)
	for _, raw := range candidates {
		s := strings.ToLower(strings.TrimSpace(raw))
		if s == "" {
			continue
		}
		if isCloudOrIDCName(s) {
			return ""
		}
		switch {
		case strings.Contains(s, "cernet") || strings.Contains(s, "china education and research") || strings.Contains(s, "教育网"):
			return "cernet"
		case strings.Contains(s, "broadnet") || strings.Contains(s, "广电") || strings.Contains(s, "广播电视"):
			return "china-broadnet"
		case strings.Contains(s, "unicom") || strings.Contains(s, "cncgroup") || strings.Contains(s, "联通"):
			return "china-unicom"
		case strings.Contains(s, "chinanet") || strings.Contains(s, "chinatelecom") || strings.Contains(s, "china telecom") || strings.Contains(s, "电信"):
			return "china-telecom"
		case strings.Contains(s, "cmnet") || strings.Contains(s, "china mobile") || strings.Contains(s, "mobile communications") || strings.Contains(s, "移动"):
			return "china-mobile"
		}
	}
	return ""
}

func (c *NetworkCatalog) CarrierGroup(intel *model.IPIntel) string {
	if intel == nil {
		return ""
	}
	asnRow, hasASN := c.LookupASNStr(intel.ASN)
	if hasASN && (asnRow.Role == "hosting" || asnRow.Role == "public_dns") {
		return ""
	}
	if hasASN && asnRow.Role == "access" && asnRow.CarrierGroup != "" {
		return asnRow.CarrierGroup
	}
	candidates := []string{intel.ISP, intel.Org}
	if hasASN && asnRow.Role == "access" {
		candidates = append(candidates, asnRow.NameEN, asnRow.NameZH)
	}
	for _, raw := range candidates {
		if isCloudOrIDCName(raw) {
			return ""
		}
		if row, ok := c.MatchAliasRow(raw); ok {
			if row.Role == "hosting" || row.Role == "public_dns" {
				return ""
			}
			if row.Role == "access" && row.CanonicalKey != "" {
				return row.CanonicalKey
			}
		}
	}
	if !hasASN || asnRow.Role == "" || asnRow.Role == "access" {
		if hasASN && asnRow.Role == "access" {
			return inferCNCarrierGroup(intel, asnRow.NameEN, asnRow.NameZH)
		}
		return inferCNCarrierGroup(intel)
	}
	return ""
}
