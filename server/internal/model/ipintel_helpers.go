package model

import "strings"

const (
	ConnCharNoObviousAnomalies  = "no_obvious_anomalies"
	ConnCharSuspectedTunneling  = "suspected_tunneling"
	ConnCharSuspectedProxyRelay = "suspected_proxy_relay"
	ConnCharInconclusive        = "inconclusive"
)

func DetectGreaterChinaCode(fields ...string) string {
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

func (i *IPIntel) Clone() *IPIntel {
	if i == nil {
		return nil
	}
	cp := *i
	if i.HumanRatio != nil {
		v := *i.HumanRatio
		cp.HumanRatio = &v
	}
	if i.GeoZH != nil {
		g := *i.GeoZH
		cp.GeoZH = &g
	}
	if i.GeoEN != nil {
		g := *i.GeoEN
		cp.GeoEN = &g
	}
	if i.Connection != nil {
		conn := *i.Connection
		cp.Connection = &conn
	}
	if i.IPOrigin != nil {
		orig := *i.IPOrigin
		cp.IPOrigin = &orig
	}
	if len(i.SideTags) > 0 {
		cp.SideTags = append([]string(nil), i.SideTags...)
	}
	if i.Privacy != nil {
		cp.Privacy = i.Privacy.Clone()
	}
	return &cp
}

func (i *IPIntel) IsHostingOrProxy() bool {
	return i != nil && (i.HasProxy() || i.IsHosting || i.InferUsageType() == UsageTypeHosting)
}

func (i *IPIntel) GeoBucket() string {
	if i == nil {
		return ""
	}
	cc := strings.ToUpper(strings.TrimSpace(i.Country))
	if cc == "" || cc == "LOCAL" || cc == "XX" || cc == "ZZ" {
		return ""
	}
	if cc == "CN" {
		return DetectGreaterChinaCode(i.Region, i.CountryName, i.City)
	}
	return cc
}
