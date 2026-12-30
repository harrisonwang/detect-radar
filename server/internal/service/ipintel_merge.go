package service

import (
	"fmt"
	"strings"

	"detect-radar/internal/model"
	"detect-radar/internal/util"
)

func cloneIntel(src *model.IPIntel) *model.IPIntel {
	if src == nil {
		return nil
	}
	cp := *src
	if src.HumanRatio != nil {
		v := *src.HumanRatio
		cp.HumanRatio = &v
	}
	if src.GeoZH != nil {
		g := *src.GeoZH
		cp.GeoZH = &g
	}
	if src.GeoEN != nil {
		g := *src.GeoEN
		cp.GeoEN = &g
	}
	if src.Connection != nil {
		conn := *src.Connection
		cp.Connection = &conn
	}
	if src.IPOrigin != nil {
		orig := *src.IPOrigin
		cp.IPOrigin = &orig
	}
	if len(src.SideTags) > 0 {
		cp.SideTags = append([]string(nil), src.SideTags...)
	}
	if src.Privacy != nil {
		cp.Privacy = src.Privacy.Clone()
	}
	return &cp
}

func applyServingRecord(intel *model.IPIntel, rec *ServingRecord) {
	if intel == nil || rec == nil {
		return
	}

	intel.IP = rec.IP
	intel.Source = "serving-s5"
	intel.Tier = "S5"
	intel.AccessType = rec.AccessType
	if len(rec.SideTags) > 0 {
		intel.SideTags = append([]string(nil), rec.SideTags...)
	}
	intel.Confidence = int(rec.Confidence)
	intel.NeedsDeepScan = rec.NeedsDeepScan()

	if rec.ASN != nil && rec.ASN.Number > 0 {
		intel.ASN = fmt.Sprintf("AS%d", rec.ASN.Number)
		org := strings.TrimSpace(rec.ASN.OrgName)
		if org == "" {
			org = strings.TrimSpace(rec.ASN.ASName)
		}
		if org != "" {
			intel.Org = org
			if cleanNetworkLabel(intel.ISP) == "" {
				intel.ISP = org
			}
		}
		intel.ASNType = normalizeEntityType(rec.ASN.Type)
		intel.ASNRole = strings.ToLower(strings.TrimSpace(rec.ASN.Role))
	}

	// Preserve strict independent-registrant semantics: only set CompanyType
	// when a verified range registrant record or BothRegistryISP flag exists.
	if rec.Registrant != nil && !rec.Registrant.SameAsASN && rec.Registrant.Type != "" {
		intel.CompanyType = normalizeEntityType(rec.Registrant.Type)
	} else if rec.BothRegistryISP {
		intel.CompanyType = "isp"
	}

	if hasString(rec.SideTags, ISPClassDual) {
		intel.ISPClass = ISPClassDual
	} else if hasString(rec.SideTags, ISPClassSingle) {
		intel.ISPClass = ISPClassSingle
	}

	priv := rec.Privacy.Clone()
	intel.Privacy = priv
	if priv.IsVPN != nil && *priv.IsVPN {
		intel.IsVPN = true
	}
	if priv.IsProxy != nil && *priv.IsProxy {
		intel.IsProxy = true
	}
	if priv.IsResidentialProxy != nil && *priv.IsResidentialProxy {
		intel.IsResidentialProxy = true
		intel.IsProxy = true
	}
	if (priv.IsTor != nil && *priv.IsTor) || (priv.IsTorExit != nil && *priv.IsTorExit) {
		intel.IsTor = true
	}
	if priv.IsRelay != nil && *priv.IsRelay {
		intel.IsRelay = true
	}
	if priv.Service != nil && strings.TrimSpace(*priv.Service) != "" {
		intel.RelayProvider = strings.TrimSpace(*priv.Service)
	}

	intel.IsWARP = rec.IsWARP || hasString(rec.SideTags, "warp") || strings.EqualFold(intel.RelayProvider, "cloudflare_warp")
	intel.IsCDN = rec.IsCDN || hasString(rec.SideTags, "cdn")
	if intel.IsVPN || intel.IsProxy || intel.IsTor {
		intel.IsAnonymous = true
	}

	if intel.IsICloudPrivateRelay() || hasString(rec.SideTags, "icloud_private_relay") {
		intel.IsRelay = true
		intel.RelayProvider = "icloud_private_relay"
		intel.IsHosting = false
		intel.UsageType = model.UsageTypeUnknown
		intel.UsageTypeRaw = "relay"
		intel.DetectMethod = "serving_s5_relay"
		intel.NeedsDeepScan = false
		if intel.Confidence == 0 {
			intel.Confidence = 100
		}
		return
	}

	usage := model.UsageType(rec.UsageType)
	if !usage.IsValidPublic() {
		usage = model.UsageTypeUnknown
	}
	intel.UsageType = usage
	intel.IsHosting = usage == model.UsageTypeHosting || intel.IsWARP
	intel.IsMobile = usage == model.UsageTypeCellular || rec.AccessType == "mobile"

	switch {
	case intel.IsHosting:
		intel.UsageType = model.UsageTypeHosting
		intel.UsageTypeRaw = "hosting"
	case rec.AccessType == "satellite":
		intel.UsageTypeRaw = "satellite"
	case usage != model.UsageTypeUnknown:
		intel.UsageTypeRaw = string(usage)
	}

	if intel.NeedsDeepScan {
		intel.DetectMethod = "serving_s5_fallback"
	} else {
		intel.DetectMethod = "serving_s5"
	}
}

// mergeDeepRemote enriches an offline-fallback IPIntel with remote L3 findings.
// It ONLY fills unresolved usage/ASN/org/privacy/fraud fields and NEVER
// overrides authoritative offline-resolved verdicts or CN geolocation.
func (s *IPIntelService) mergeDeepRemote(base, remote *model.IPIntel, preserveCNGeo bool) *model.IPIntel {
	if base == nil {
		return remote
	}
	if remote == nil {
		return base
	}

	out := cloneIntel(base)
	if normalized := util.CanonicalIP(out.IP); normalized == "" {
		out.IP = util.CanonicalIP(remote.IP)
	}

	if !preserveCNGeo {
		if out.Country == "" && remote.Country != "" {
			out.Country = remote.Country
		}
		sameCountry := strings.EqualFold(strings.TrimSpace(out.Country), strings.TrimSpace(remote.Country))
		if sameCountry {
			if out.CountryName == "" {
				out.CountryName = remote.CountryName
			}
			if out.Region == "" {
				out.Region = remote.Region
			}
			if out.City == "" {
				out.City = remote.City
			}
			if out.Timezone == "" {
				out.Timezone = remote.Timezone
			}
			if out.Latitude == 0 && remote.Latitude != 0 {
				out.Latitude = remote.Latitude
				out.Longitude = remote.Longitude
			}
		}
	}

	if out.ASN == "" && remote.ASN != "" {
		out.ASN = remote.ASN
	}
	if cleanNetworkLabel(out.Org) == "" && remote.Org != "" {
		out.Org = remote.Org
	}
	if cleanNetworkLabel(out.ISP) == "" && remote.ISP != "" {
		out.ISP = remote.ISP
	}
	if out.ASNType == "" && remote.ASNType != "" {
		out.ASNType = normalizeEntityType(remote.ASNType)
	}
	if out.CompanyType == "" && remote.CompanyType != "" {
		out.CompanyType = normalizeEntityType(remote.CompanyType)
	}
	if out.ISPClass == "" && remote.ISPClass != "" {
		out.ISPClass = normalizeISPClass(remote.ISPClass)
	}

	if out.Privacy == nil {
		out.Privacy = &model.IPPrivacy{}
	}
	setTrue := func(dst **bool) {
		v := true
		*dst = &v
	}
	if remote.IsVPN {
		out.IsVPN = true
		setTrue(&out.Privacy.IsVPN)
	}
	if remote.IsProxy {
		out.IsProxy = true
		setTrue(&out.Privacy.IsProxy)
	}
	if remote.IsResidentialProxy {
		out.IsResidentialProxy = true
		out.IsProxy = true
		setTrue(&out.Privacy.IsResidentialProxy)
		setTrue(&out.Privacy.IsProxy)
	}
	if remote.IsTor {
		out.IsTor = true
		setTrue(&out.Privacy.IsTor)
	}
	if remote.IsRelay && !out.IsRelay {
		out.IsRelay = true
		setTrue(&out.Privacy.IsRelay)
		if out.RelayProvider == "" && remote.RelayProvider != "" {
			out.RelayProvider = remote.RelayProvider
			svc := remote.RelayProvider
			out.Privacy.Service = &svc
		}
	}
	if out.IsVPN || out.IsProxy || out.IsTor {
		out.IsAnonymous = true
	}
	if remote.FraudScoreKnown || remote.FraudScore > out.FraudScore {
		out.FraudScore = remote.FraudScore
		out.FraudScoreKnown = out.FraudScoreKnown || remote.FraudScoreKnown || remote.FraudScore > 0
	}

	// Only adopt remote usage classification when offline Schema 5 left usage unresolved
	// or explicitly requested deep fallback (NeedsDeepScan).
	if (out.UsageType == "" || out.UsageType == model.UsageTypeUnknown || out.NeedsDeepScan) && !out.IsICloudPrivateRelay() {
		remoteUsage := remote.InferUsageType()
		if remoteUsage != model.UsageTypeUnknown {
			out.UsageType = remoteUsage
			out.IsHosting = remote.IsHosting || remoteUsage == model.UsageTypeHosting
			out.IsMobile = remote.IsMobile || remoteUsage == model.UsageTypeCellular
			if out.IsHosting {
				out.UsageTypeRaw = "hosting"
			} else if remote.UsageTypeRaw != "" && !strings.EqualFold(remote.UsageTypeRaw, "datacenter") {
				out.UsageTypeRaw = remote.UsageTypeRaw
			} else {
				out.UsageTypeRaw = string(remoteUsage)
			}
			out.NeedsDeepScan = false
			if out.Confidence < 85 {
				out.Confidence = 85
			}
			out.DetectMethod = appendTier(out.DetectMethod, "l3_"+remote.Source)
		}
	}

	out.Tier = appendTier(out.Tier, "L3")
	return out
}

func appendTier(existing, layer string) string {
	if existing == "" {
		return layer
	}
	if strings.Contains(existing, layer) {
		return existing
	}
	return existing + "+" + layer
}
