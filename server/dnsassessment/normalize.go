package dnsassessment

import (
	"net/netip"
	"sort"
	"strconv"
	"strings"
	"unicode"
)

var labelPunctuation = strings.NewReplacer(",", "", ".", "")

func key(name string) string {
	name = strings.ToLower(labelPunctuation.Replace(name))
	return strings.Join(strings.Fields(name), " ")
}

func country(code string) string {
	code = strings.ToUpper(strings.TrimSpace(code))
	if len(code) != 2 || code == "XX" || code == "ZZ" ||
		code[0] < 'A' || code[0] > 'Z' || code[1] < 'A' || code[1] > 'Z' {
		return ""
	}
	return code
}

func address(ip string) string {
	if parsed, err := netip.ParseAddr(ip); err == nil {
		return parsed.Unmap().String()
	}
	return ""
}

func normalizeASN(asn string) string {
	s := strings.ToUpper(strings.TrimSpace(asn))
	if s == "" {
		return ""
	}
	if strings.HasPrefix(s, "AS") {
		return s
	}
	for i := 0; i < len(s); i++ {
		if s[i] < '0' || s[i] > '9' {
			return s
		}
	}
	return "AS" + s
}

func parseASNNumber(asn string) uint64 {
	s := strings.ToUpper(strings.TrimSpace(asn))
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

func cleanNetwork(name string) string {
	normalized := key(name)
	if normalized == "" || normalized == "unknown" || normalized == "n/a" || normalized == "-" {
		return ""
	}
	return strings.TrimSpace(name)
}

func containsHan(s string) bool {
	for _, r := range s {
		if unicode.In(r, unicode.Han) {
			return true
		}
	}
	return false
}

func entryDisplayName(e CatalogEntry, lang string) string {
	if lang == "zh" {
		if e.NameZH != "" {
			return e.NameZH
		}
		return e.NameEN
	}
	if e.NameEN != "" {
		return e.NameEN
	}
	if !containsHan(e.NameZH) {
		return e.NameZH
	}
	return ""
}

func normalizeNetworkMeta(isp, asn, netType string, cat Catalog, lang string) (string, string) {
	if cat != nil {
		alias, hasAlias := cat.MatchNetworkAlias(isp)
		asnNum := parseASNNumber(asn)
		asnEntry, hasASN := CatalogEntry{}, false
		if asnNum > 0 {
			asnEntry, hasASN = cat.LookupASN(asnNum)
		}
		switch {
		case hasAlias && alias.Role == "hosting":
			return entryDisplayName(alias, lang), "hosting"
		case hasASN && asnEntry.Role == "hosting":
			cleaned := cleanNetwork(isp)
			if cleaned != "" && !(lang == "en" && containsHan(cleaned)) {
				return cleaned, "hosting"
			}
			return entryDisplayName(asnEntry, lang), "hosting"
		case hasAlias && alias.Role == "access":
			return entryDisplayName(alias, lang), "access"
		case netType == "hosting":
			cleaned := cleanNetwork(isp)
			if cleaned == "" && hasASN && asnEntry.Role == "access" {
				return entryDisplayName(asnEntry, lang), "access"
			}
			if hasAlias {
				return entryDisplayName(alias, lang), netType
			}
			if lang == "en" && containsHan(cleaned) {
				if hasASN {
					return entryDisplayName(asnEntry, lang), netType
				}
				return "", netType
			}
			return cleaned, netType
		case (netType == "" || netType == "access") && hasASN && asnEntry.Role == "access":
			cleaned := cleanNetwork(isp)
			if cleaned == "" {
				return entryDisplayName(asnEntry, lang), "access"
			}
			if hasAlias {
				return entryDisplayName(alias, lang), "access"
			}
			if lang == "en" && containsHan(cleaned) {
				return entryDisplayName(asnEntry, lang), "access"
			}
			if lang == "zh" && asnEntry.NameZH != "" && containsHan(asnEntry.NameZH) {
				return asnEntry.NameZH, "access"
			}
			return cleaned, "access"
		case hasAlias:
			return entryDisplayName(alias, lang), netType
		default:
			cleaned := cleanNetwork(isp)
			if lang == "en" && containsHan(cleaned) {
				if hasASN {
					return entryDisplayName(asnEntry, lang), netType
				}
				return "", netType
			}
			return cleaned, netType
		}
	}

	cleaned := cleanNetwork(isp)
	if lang == "en" && containsHan(cleaned) {
		return "", netType
	}
	return cleaned, netType
}

func normalizeECS(ecs *ECSSubnet, cat Catalog, lang string) *ECSSubnet {
	if ecs == nil {
		return nil
	}
	sub := strings.TrimSpace(ecs.Subnet)
	if sub == "" {
		return nil
	}
	p, err := netip.ParsePrefix(sub)
	if err != nil {
		return nil
	}
	asn := normalizeASN(ecs.ASN)
	isp, netType := normalizeNetworkMeta(ecs.ISP, asn, ecs.NetworkType, cat, lang)
	return &ECSSubnet{
		Subnet:      p.Masked().String(),
		Country:     country(ecs.Country),
		ISP:         isp,
		ASN:         asn,
		NetworkType: netType,
	}
}

func normalizeResolver(r Resolver, cat Catalog, lang string) Resolver {
	r.IP = address(r.IP)
	r.Country = country(r.Country)
	r.ASN = normalizeASN(r.ASN)
	r.ECS = normalizeECS(r.ECS, cat, lang)

	if cat != nil {
		if entry, ok := cat.LookupPublicDNSIP(r.IP); ok {
			r.ISP = entryDisplayName(entry, lang)
			r.NetworkType = "public"
			return r
		}

		alias, hasAlias := cat.MatchNetworkAlias(r.ISP)
		if hasAlias && alias.Role == "public_dns" {
			r.ISP = entryDisplayName(alias, lang)
			r.NetworkType = "public"
			return r
		}

		asnNum := parseASNNumber(r.ASN)
		if asnNum > 0 {
			if asnEntry, hasASN := cat.LookupASN(asnNum); hasASN && asnEntry.Role == "public_dns" {
				r.ISP = entryDisplayName(asnEntry, lang)
				r.NetworkType = "public"
				return r
			}
		}
	}

	r.ISP, r.NetworkType = normalizeNetworkMeta(r.ISP, r.ASN, r.NetworkType, cat, lang)
	return r
}

func uniqueNames(names []string) []string {
	unique := make(map[string]bool)
	var result []string
	for _, name := range names {
		if name != "" && !unique[name] {
			unique[name] = true
			result = append(result, name)
		}
	}
	sort.Strings(result)
	return result
}
