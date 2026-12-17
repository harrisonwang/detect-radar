package service

import (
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
	return &cp
}

func applyHostingResult(intel *model.IPIntel, result *HostingResult) bool {
	intel.Confidence = result.Confidence
	intel.DetectMethod = result.Method
	intel.RDNS = result.RDNS
	intel.NeedsDeepScan = result.NeedsDeepScan

	if strings.EqualFold(strings.TrimSpace(intel.ASN), "AS0") {
		intel.ASN = ""
	}

	if result.ASNStale {
		if result.ASNStr != "" && result.ASNStr != "AS0" {
			intel.ASN = result.ASNStr
			intel.Org = result.Org
		}
		intel.NeedsDeepScan = true
	} else {
		if intel.ASN == "" && result.ASNStr != "" && result.ASNStr != "AS0" {
			intel.ASN = result.ASNStr
		}
		if cleanNetworkLabel(intel.Org) == "" && result.Org != "" {
			intel.Org = result.Org
		}
		if result.Method == "cloud_ip_range" && cleanNetworkLabel(intel.ISP) == "" && result.Org != "" {
			intel.ISP = result.Org
		}
	}

	if result.IsRelay {
		intel.IsRelay = true
		if result.RelayProvider != "" {
			intel.RelayProvider = result.RelayProvider
		}
		if intel.IsICloudPrivateRelay() {
			intel.IsHosting = false
			intel.UsageTypeRaw = "relay"
		}
	} else if result.IsHosting {
		intel.IsHosting = true
		if result.IsWARP {
			intel.IsWARP = true
		}
		if result.IsCDN {
			intel.IsCDN = true
		}
	} else if result.IsResidential {
		if result.IsMobile {
			intel.UsageTypeRaw = "mobile"
			intel.IsMobile = true
		} else if result.Method == "rdns_residential" {
			intel.UsageTypeRaw = "residential"
		} else {
			intel.UsageTypeRaw = "isp"
		}
		intel.IsHosting = false
	}

	return result.ASNStale
}

func (s *IPIntelService) merge(local, remote *model.IPIntel) *model.IPIntel {
	if normalized := util.CanonicalIP(remote.IP); normalized != "" {
		remote.IP = normalized
	} else if normalized := util.CanonicalIP(local.IP); normalized != "" {
		remote.IP = normalized
	}

	if remote.Country == "" && local.Country != "" {
		remote.Country = local.Country
	}
	sameCountry := strings.EqualFold(strings.TrimSpace(remote.Country), strings.TrimSpace(local.Country))

	enGeo := &model.LocalizedGeo{
		CountryName: remote.CountryName,
		Region:      remote.Region,
		City:        remote.City,
		ISP:         remote.ISP,
	}
	if sameCountry && local.GeoEN != nil {
		if enGeo.CountryName == "" {
			enGeo.CountryName = local.GeoEN.CountryName
		}
		if enGeo.Region == "" {
			enGeo.Region = local.GeoEN.Region
		}
		if enGeo.City == "" {
			enGeo.City = local.GeoEN.City
		}
		if enGeo.ISP == "" {
			enGeo.ISP = local.GeoEN.ISP
		}
	}
	if enGeo.CountryName != "" || enGeo.Region != "" || enGeo.City != "" || enGeo.ISP != "" {
		remote.GeoEN = enGeo
	}
	if sameCountry && local.GeoZH != nil {
		g := model.LocalizedGeo{
			CountryName: local.GeoZH.CountryName,
			ISP:         local.GeoZH.ISP,
		}
		if remote.Region == "" || (local.GeoEN != nil && strings.EqualFold(strings.TrimSpace(remote.Region), strings.TrimSpace(local.GeoEN.Region))) {
			g.Region = local.GeoZH.Region
		} else {
			g.Region = remote.Region
		}
		if remote.City == "" || (local.GeoEN != nil && strings.EqualFold(strings.TrimSpace(remote.City), strings.TrimSpace(local.GeoEN.City))) {
			g.City = local.GeoZH.City
		} else {
			g.City = remote.City
		}
		remote.GeoZH = &g
	}

	if sameCountry {
		if remote.City == "" && local.City != "" {
			remote.City = local.City
		}
		if remote.Region == "" && local.Region != "" {
			remote.Region = local.Region
		}
		if remote.Timezone == "" && local.Timezone != "" {
			remote.Timezone = local.Timezone
		}
		if remote.Latitude == 0 && local.Latitude != 0 {
			remote.Latitude = local.Latitude
			remote.Longitude = local.Longitude
		}
	}
	if remote.ASN == "" && local.ASN != "" {
		remote.ASN = local.ASN
	}
	if remote.Org == "" && local.Org != "" {
		remote.Org = local.Org
	}

	if local.IsRelay && !remote.IsRelay {
		remote.IsRelay = true
	}
	if local.RelayProvider != "" && remote.RelayProvider == "" {
		remote.RelayProvider = local.RelayProvider
	}
	if remote.IsICloudPrivateRelay() {
		remote.IsHosting = false
		remote.UsageTypeRaw = "relay"
		if !remote.IsVPN && !remote.IsProxy && !remote.IsTor && !remote.IsResidentialProxy {
			remote.IsAnonymous = false
		}
	} else if local.IsHosting && !remote.IsHosting {
		remote.IsHosting = true
	}
	if local.IsWARP && !remote.IsWARP {
		remote.IsWARP = true
	}
	if local.IsCDN && !remote.IsCDN {
		remote.IsCDN = true
	}
	if remote.ASNType == "" && local.ASNType != "" {
		remote.ASNType = local.ASNType
	}
	if remote.CompanyType == "" && local.CompanyType != "" {
		remote.CompanyType = local.CompanyType
	}
	if remote.ISPClass == "" && local.ISPClass != "" {
		remote.ISPClass = local.ISPClass
	}
	if local.IsResidentialProxy && !remote.IsResidentialProxy {
		remote.IsResidentialProxy = true
		remote.IsProxy = true
	}
	if remote.UsageTypeRaw == "" && local.UsageTypeRaw != "" {
		remote.UsageTypeRaw = local.UsageTypeRaw
	}
	if local.Confidence > remote.Confidence {
		remote.Confidence = local.Confidence
		remote.DetectMethod = local.DetectMethod + "+api"
	}

	remote.Tier = appendTier(local.Tier, "L3")

	return remote
}

func appendTier(existing, layer string) string {
	if existing == "" {
		return layer
	}
	return existing + "+" + layer
}
