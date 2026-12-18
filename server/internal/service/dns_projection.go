package service

import (
	"context"
	"fmt"
	"sort"
	"strings"
	"sync"
	"time"

	"detect-radar/dnsassessment"
	"detect-radar/internal/i18n"
	"detect-radar/internal/model"
	"detect-radar/internal/util"
)

func (s *DNSService) analyzeLeakage(test *model.DNSLeakTest) *model.DNSLeakResult {
	result := &model.DNSLeakResult{
		ID:              fmt.Sprintf("leak_dns_%s", test.TestID[:8]),
		DNSServers:      []model.DNSQuery{},
		ActualCountries: []string{},
		ExpectedCountry: normalizeDNSCountry(test.ExpectedCountry),
	}

	if len(test.DNSQueries) == 0 {
		result.Level = "unknown"
		result.Assessment = &dnsassessment.Verdict{PolicyVersion: dnsassessment.PolicyVersion, State: "unobserved", Reason: "no-samples"}
		result.Recommendation = "无 DNS 结果"
		return result
	}

	unique := make(map[string]model.DNSQuery)
	for _, q := range test.DNSQueries {
		if existing, ok := unique[q.IP]; ok {
			merged := existing
			if q.Country != "Unknown" && q.Country != "" && (existing.Country == "Unknown" || existing.Country == "") {
				merged = q
			}
			if merged.ECS == nil && q.ECS != nil {
				merged.ECS = q.ECS
			} else if merged.ECS == nil && existing.ECS != nil {
				merged.ECS = existing.ECS
			}
			unique[q.IP] = merged
			continue
		}
		unique[q.IP] = q
	}

	countries := make(map[string]int)
	for _, q := range unique {
		result.DNSServers = append(result.DNSServers, q)
		if country := normalizeDNSCountry(q.Country); country != "" {
			countries[country]++
		}
	}
	sort.Slice(result.DNSServers, func(i, j int) bool {
		return result.DNSServers[i].IP < result.DNSServers[j].IP
	})
	for c := range countries {
		result.ActualCountries = append(result.ActualCountries, c)
	}
	sort.Strings(result.ActualCountries)

	resolvers := make([]dnsassessment.Resolver, 0, len(result.DNSServers))
	for _, q := range result.DNSServers {
		resolvers = append(resolvers, dnsassessment.Resolver{
			IP: q.IP, Country: q.Country, ISP: q.ISP, ASN: q.ASN, NetworkType: q.NetworkType, ECS: q.ECS,
		})
	}
	eval := dnsassessment.EvaluateWithCatalog(dnsassessment.Input{
		Exit: test.Exit, Resolvers: resolvers, ObservedRounds: 1, TotalRounds: 1,
	}, s.Catalog(), "en")
	if len(eval.Resolvers) > 0 {
		byIP := make(map[string]dnsassessment.Resolver, len(eval.Resolvers))
		for _, nr := range eval.Resolvers {
			byIP[nr.IP] = nr
		}
		for i := range result.DNSServers {
			canonIP := util.CanonicalIP(result.DNSServers[i].IP)
			if nr, ok := byIP[canonIP]; ok {
				if nr.Country != "" {
					result.DNSServers[i].Country = nr.Country
				}
				if nr.ISP != "" {
					result.DNSServers[i].ISP = nr.ISP
				}
				if nr.ASN != "" {
					result.DNSServers[i].ASN = nr.ASN
				}
				if nr.NetworkType != "" {
					result.DNSServers[i].NetworkType = nr.NetworkType
				}
				if nr.ECS != nil {
					ecsCopy := *nr.ECS
					result.DNSServers[i].ECS = &ecsCopy
				}
			}
		}
	}
	assessment := eval.Verdict
	result.Assessment = &assessment
	switch assessment.State {
	case "suspected":
		result.Level = "danger"
		result.Leaked = true
		result.Recommendation = "泄露"
	case "clear":
		result.Level = "safe"
		result.Recommendation = "未泄露"
	default:
		result.Level = "unknown"
		result.Recommendation = "无法判断"
	}

	return result
}

func (s *DNSService) catalogVersion() string {
	if cat := s.Catalog(); cat != nil {
		if snap := cat.Snapshot(); snap != nil {
			return snap.Version
		}
	}
	return ""
}

func dnsEntryName(nameEN, nameZH, lang string) string {
	if lang == "zh" {
		if nameZH != "" {
			return nameZH
		}
		return nameEN
	}
	if nameEN != "" {
		return nameEN
	}
	if !containsCJK(nameZH) {
		return nameZH
	}
	return ""
}

func (s *DNSService) localizeNetworkISP(ip, isp, asn, lang, geoLang string, isZH bool, cat *NetworkCatalog, catVer string) string {
	if cat != nil {
		if localized := cat.LocalizeNetwork(isp, asn, geoLang); localized != "" {
			return localized
		}
	}
	if !isZH {
		if ip != "" {
			if cached, ok := s.geoCache.Load(ip); ok {
				gi := cached.(geoInfo)
				fresh := gi.CachedAt.IsZero() || (time.Since(gi.CachedAt) < geoCacheTTL && gi.CatalogVer == catVer)
				if fresh && gi.ISPEN != "" && !containsCJK(gi.ISPEN) {
					return gi.ISPEN
				}
			}
		}
		if mapped := ProjectISP(isp, lang); mapped != "" {
			return mapped
		}
		if containsCJK(isp) {
			return ""
		}
	}
	return isp
}

func (s *DNSService) ProjectLeakResult(res *model.DNSLeakResult, lang string) *model.DNSLeakResult {
	if res == nil {
		return nil
	}
	lang = i18n.Match(lang)
	geoLang := geoScriptLang(lang)
	isZH := i18n.IsChinese(lang)
	cat := s.Catalog()
	catVer := s.catalogVersion()
	cp := *res
	if len(res.DNSServers) > 0 {
		servers := make([]model.DNSQuery, len(res.DNSServers))
		copy(servers, res.DNSServers)
		for i := range servers {
			if servers[i].ECS != nil {
				ecsCopy := *servers[i].ECS
				ecsCopy.ISP = s.localizeNetworkISP(ecsPrefixIP(ecsCopy.Subnet), ecsCopy.ISP, ecsCopy.ASN, lang, geoLang, isZH, cat, catVer)
				servers[i].ECS = &ecsCopy
			}
			if cat != nil {
				if pub, ok := cat.LookupPublicDNSIP(util.CanonicalIP(servers[i].IP)); ok {
					servers[i].ISP = dnsEntryName(pub.NameEN, pub.NameZH, geoLang)
					servers[i].NetworkType = "public"
					continue
				}
				if alias, ok := cat.MatchAliasRow(servers[i].ISP); ok && alias.Role == "public_dns" {
					servers[i].ISP = dnsEntryName(alias.NameEN, alias.NameZH, geoLang)
					servers[i].NetworkType = "public"
					continue
				}
				if asnRow, ok := cat.LookupASNStr(servers[i].ASN); ok && asnRow.Role == "public_dns" {
					servers[i].ISP = dnsEntryName(asnRow.NameEN, asnRow.NameZH, geoLang)
					servers[i].NetworkType = "public"
					continue
				}
			}
			servers[i].ISP = s.localizeNetworkISP(servers[i].IP, servers[i].ISP, servers[i].ASN, lang, geoLang, isZH, cat, catVer)
		}
		cp.DNSServers = servers
	}
	if cp.Assessment != nil {
		assessmentCopy := *cp.Assessment
		if len(cp.Assessment.Networks) > 0 {
			nets := make([]string, 0, len(cp.Assessment.Networks))
			for _, name := range cp.Assessment.Networks {
				if cat != nil {
					if localized := cat.LocalizeNetwork(name, "", geoLang); localized != "" {
						nets = append(nets, localized)
						continue
					}
				}
				if !isZH {
					if mapped := ProjectISP(name, lang); mapped != "" {
						nets = append(nets, mapped)
						continue
					}
					if containsCJK(name) {
						continue
					}
				}
				nets = append(nets, name)
			}
			assessmentCopy.Networks = nets
		}
		cp.Assessment = &assessmentCopy
		switch cp.Assessment.State {
		case "unobserved":
			cp.Recommendation = i18n.T(lang, "dns.rec.unobserved")
		case "suspected":
			cp.Recommendation = i18n.T(lang, "dns.rec.suspected")
		case "clear":
			cp.Recommendation = i18n.T(lang, "dns.rec.clear")
		default:
			cp.Recommendation = i18n.T(lang, "dns.rec.inconclusive")
		}
	}
	return &cp
}

func normalizeDNSCountry(country string) string {
	country = strings.ToUpper(strings.TrimSpace(country))
	if len(country) != 2 || country == "ZZ" || country == "XX" ||
		country[0] < 'A' || country[0] > 'Z' || country[1] < 'A' || country[1] > 'Z' {
		return ""
	}
	return country
}

func (s *DNSService) lookupGeoCache(ip string) (geoInfo, bool) {
	catVer := s.catalogVersion()
	if cached, ok := s.geoCache.Load(ip); ok {
		gi := cached.(geoInfo)
		if gi.CachedAt.IsZero() || (time.Since(gi.CachedAt) < geoCacheTTL && gi.CatalogVer == catVer) {
			return gi, true
		}
	}
	return geoInfo{}, false
}

func (s *DNSService) enqueueGeoPrefetch(ip string) {
	if s == nil || s.geoQueue == nil {
		return
	}
	if _, loaded := s.geoPending.LoadOrStore(ip, struct{}{}); loaded {
		return
	}
	select {
	case s.geoQueue <- ip:
	default:
		s.geoPending.Delete(ip)
	}
}

func (s *DNSService) hydrateTestGeo(ctx context.Context, state *dnsTestState) {
	if s == nil || state == nil {
		return
	}
	baseCtx := ctx
	if baseCtx == nil {
		baseCtx = context.Background()
	}
	resolveCtx, cancel := context.WithTimeout(baseCtx, dnsGeoHydrateTimeout)
	defer cancel()

	for pass := 0; pass < 2; pass++ {
		state.mu.Lock()
		if state.expired {
			state.mu.Unlock()
			return
		}
		var missing []string
		seen := make(map[string]struct{})
		for _, q := range state.test.DNSQueries {
			if q.Country == "" && q.ISP == "" {
				if _, ok := seen[q.IP]; !ok {
					seen[q.IP] = struct{}{}
					missing = append(missing, q.IP)
				}
			}
			if q.ECS != nil && q.ECS.Subnet != "" && q.ECS.Country == "" && q.ECS.ISP == "" {
				if ecsIP := ecsPrefixIP(q.ECS.Subnet); ecsIP != "" {
					if _, ok := seen[ecsIP]; !ok {
						seen[ecsIP] = struct{}{}
						missing = append(missing, ecsIP)
					}
				}
			}
		}
		state.mu.Unlock()

		if len(missing) == 0 {
			return
		}

		resolved := make(map[string]geoInfo, len(missing))
		var resolvedMu sync.Mutex
		var wg sync.WaitGroup
		sem := make(chan struct{}, 8)
		for _, ip := range missing {
			wg.Add(1)
			go func(targetIP string) {
				defer wg.Done()
				sem <- struct{}{}
				defer func() { <-sem }()
				if gi, ok := s.getGeoInfoWithContext(resolveCtx, targetIP); ok {
					resolvedMu.Lock()
					resolved[targetIP] = gi
					resolvedMu.Unlock()
				}
			}(ip)
		}
		wg.Wait()

		if len(resolved) == 0 {
			return
		}

		state.mu.Lock()
		if state.expired {
			state.mu.Unlock()
			return
		}
		for i := range state.test.DNSQueries {
			q := &state.test.DNSQueries[i]
			if q.Country == "" && q.ISP == "" {
				if gi, ok := resolved[q.IP]; ok {
					q.Country = gi.Country
					q.ISP = gi.ISP
					q.ASN = gi.ASN
					q.NetworkType = gi.NetworkType
				}
			}
			if q.ECS != nil && q.ECS.Subnet != "" && q.ECS.Country == "" && q.ECS.ISP == "" {
				if ecsIP := ecsPrefixIP(q.ECS.Subnet); ecsIP != "" {
					if gi, ok := resolved[ecsIP]; ok {
						q.ECS.Country = gi.Country
						q.ECS.ISP = gi.ISP
						q.ECS.ASN = gi.ASN
						q.ECS.NetworkType = gi.NetworkType
					}
				}
			}
		}
		state.mu.Unlock()
	}
}

func (s *DNSService) getGeoInfo(ip string) geoInfo {
	gi, _ := s.getGeoInfoWithContext(context.Background(), ip)
	return gi
}

func (s *DNSService) getGeoInfoWithContext(ctx context.Context, ip string) (geoInfo, bool) {
	if ctx == nil {
		ctx = context.Background()
	}
	if gi, ok := s.lookupGeoCache(ip); ok {
		return gi, true
	}

	catVer := s.catalogVersion()
	geo := geoInfo{Country: "Unknown", ISP: "Unknown", CatalogVer: catVer, CachedAt: time.Now()}
	lookupOK := s.ipIntel == nil
	if s.ipIntel != nil {
		intel, err := s.ipIntel.Lookup(ctx, ip, LookupOptions{LocalOnly: true, SkipNetworkDNS: true, RadarMode: RadarSkip})
		if err == nil && intel != nil {
			lookupOK = true
			if bucket := geoBucket(intel); bucket != "" {
				geo.Country = bucket
			} else if intel.Country != "" {
				geo.Country = intel.Country
			}
			if intel.ISP != "" {
				geo.ISP = intel.ISP
			} else if intel.Org != "" {
				geo.ISP = intel.Org
			}
			enProj := ProjectIPIntel(intel, "en")
			if enProj != nil && enProj.ISP != "" {
				geo.ISPEN = enProj.ISP
			} else if enProj != nil && enProj.Org != "" && !containsCJK(enProj.Org) {
				geo.ISPEN = enProj.Org
			} else if mapped := ProjectISP(geo.ISP, "en"); mapped != "" {
				geo.ISPEN = mapped
			}
			geo.ASN = formatDisplayASN(intel.ASN)
			switch {
			case intel.IsHosting || intel.InferUsageType() == "hosting":
				geo.NetworkType = "hosting"
			case intel.IsMobile || intel.UsageTypeRaw == "residential" || intel.UsageTypeRaw == "mobile" || intel.InferUsageType() == "isp":
				geo.NetworkType = "access"
			}
		}
	}
	if cat := s.Catalog(); cat != nil {
		if pub, ok := cat.LookupPublicDNSIP(util.CanonicalIP(ip)); ok {
			geo.ISP = dnsEntryName(pub.NameEN, pub.NameZH, "zh")
			geo.ISPEN = dnsEntryName(pub.NameEN, pub.NameZH, "en")
			geo.NetworkType = "public"
		} else {
			if zhName := cat.LocalizeNetwork(geo.ISP, geo.ASN, "zh"); zhName != "" {
				geo.ISP = zhName
			}
			if enName := cat.LocalizeNetwork(geo.ISPEN, geo.ASN, "en"); enName != "" {
				geo.ISPEN = enName
			} else if containsCJK(geo.ISPEN) {
				geo.ISPEN = ""
			}
		}
	}

	if !lookupOK {
		return geo, false
	}

	if s.geoCount.Add(1) > geoCacheMax {
		s.geoCache.Range(func(k, _ any) bool { s.geoCache.Delete(k); return true })
		s.geoCount.Store(0)
	}
	s.geoCache.Store(ip, geo)
	return geo, true
}
