package model

import (
	"strings"
	"time"
)

type UsageType string

const (
	UsageTypeResidential UsageType = "residential"
	UsageTypeHosting     UsageType = "hosting"
	UsageTypeCellular    UsageType = "cellular"
	UsageTypeBusiness    UsageType = "business"
	UsageTypeEducation   UsageType = "education"
	UsageTypeGovernment  UsageType = "government"
	UsageTypeTraveler    UsageType = "traveler"
	UsageTypeISP         UsageType = "isp"
	UsageTypeUnknown     UsageType = "unknown"
	UsageTypePrivate     UsageType = "private"
)

type IPUsageKind string

const (
	IPUsageResidential IPUsageKind = "residential"
	IPUsageISP         IPUsageKind = "isp"
	IPUsageCellular    IPUsageKind = "cellular"
	IPUsageHosting     IPUsageKind = "hosting"
	IPUsageBusiness    IPUsageKind = "business"
	IPUsageEducation   IPUsageKind = "education"
	IPUsageGovernment  IPUsageKind = "government"
	IPUsageSatellite   IPUsageKind = "satellite"
	IPUsageTraveler    IPUsageKind = "traveler"
	IPUsageRelay       IPUsageKind = "relay"
	IPUsageUnknown     IPUsageKind = "unknown"
	IPUsagePrivate     IPUsageKind = "private"
)

func (u UsageType) IsValidPublic() bool {
	switch u {
	case UsageTypeResidential,
		UsageTypeHosting,
		UsageTypeCellular,
		UsageTypeBusiness,
		UsageTypeEducation,
		UsageTypeGovernment,
		UsageTypeTraveler,
		UsageTypeISP,
		UsageTypeUnknown:
		return true
	default:
		return false
	}
}

type IPPrivacy struct {
	IsVPN              *bool   `json:"is_vpn"`
	IsProxy            *bool   `json:"is_proxy"`
	IsResidentialProxy *bool   `json:"is_residential_proxy"`
	IsTor              *bool   `json:"is_tor"`
	IsTorExit          *bool   `json:"is_tor_exit"`
	IsRelay            *bool   `json:"is_relay"`
	Service            *string `json:"service"`
}

func (p *IPPrivacy) Clone() *IPPrivacy {
	if p == nil {
		return nil
	}
	cp := &IPPrivacy{}
	if p.IsVPN != nil {
		v := *p.IsVPN
		cp.IsVPN = &v
	}
	if p.IsProxy != nil {
		v := *p.IsProxy
		cp.IsProxy = &v
	}
	if p.IsResidentialProxy != nil {
		v := *p.IsResidentialProxy
		cp.IsResidentialProxy = &v
	}
	if p.IsTor != nil {
		v := *p.IsTor
		cp.IsTor = &v
	}
	if p.IsTorExit != nil {
		v := *p.IsTorExit
		cp.IsTorExit = &v
	}
	if p.IsRelay != nil {
		v := *p.IsRelay
		cp.IsRelay = &v
	}
	if p.Service != nil {
		s := *p.Service
		cp.Service = &s
	}
	return cp
}

type LocalizedGeo struct {
	CountryName string `json:"country_name,omitempty"`
	Region      string `json:"region,omitempty"`
	City        string `json:"city,omitempty"`
	ISP         string `json:"isp,omitempty"`
}

type IPOriginStatus string

const (
	IPOriginNative      IPOriginStatus = "native"
	IPOriginBroadcast   IPOriginStatus = "broadcast"
	IPOriginCloudRegion IPOriginStatus = "cloud_region"
	IPOriginLeased      IPOriginStatus = "leased"
	IPOriginAnycast     IPOriginStatus = "anycast"
	IPOriginUnknown     IPOriginStatus = "unknown"
)

type IPOrigin struct {
	Status          IPOriginStatus `json:"status"`
	RIR             string         `json:"rir,omitempty"`
	RegistryCountry string         `json:"registry_country,omitempty"`
	GeoCountry      string         `json:"geo_country,omitempty"`
	ASNCountry      string         `json:"asn_country,omitempty"`
	CrossRIR        bool           `json:"cross_rir,omitempty"`
}

type TCPConnectionInfo struct {
	PeerMSS        int                      `json:"peer_mss,omitempty"`
	EstMTU         int                      `json:"est_mtu,omitempty"`
	ServerMTU      int                      `json:"server_mtu,omitempty"`
	MTUClamped     bool                     `json:"mtu_clamped,omitempty"`
	IPVersion      int                      `json:"ip_version,omitempty"`
	Characteristic ConnectionCharacteristic `json:"characteristic,omitempty"`
}

type IPIntel struct {
	IP          string        `json:"ip"`
	Hostname    string        `json:"hostname,omitempty"`
	Country     string        `json:"country"`
	CountryName string        `json:"country_name,omitempty"`
	City        string        `json:"city"`
	Region      string        `json:"region,omitempty"`
	Postal      string        `json:"postal,omitempty"`
	Timezone    string        `json:"timezone"`
	Latitude    float64       `json:"latitude,omitempty"`
	Longitude   float64       `json:"longitude,omitempty"`
	GeoZH       *LocalizedGeo `json:"geo_zh,omitempty"`
	GeoEN       *LocalizedGeo `json:"geo_en,omitempty"`

	ASN string `json:"asn"`
	Org string `json:"org"`
	ISP string `json:"isp,omitempty"`

	IsVPN              bool   `json:"is_vpn"`
	IsProxy            bool   `json:"is_proxy"`
	IsResidentialProxy bool   `json:"is_residential_proxy,omitempty"`
	IsTor              bool   `json:"is_tor"`
	IsRelay            bool   `json:"is_relay"`
	RelayProvider      string `json:"relay_provider,omitempty"`
	IsWARP             bool   `json:"is_warp,omitempty"`
	IsCDN              bool   `json:"is_cdn,omitempty"`
	IsHosting          bool   `json:"is_hosting"`
	IsMobile           bool   `json:"is_mobile"`
	IsAnonymous        bool   `json:"is_anonymous"`

	UsageType       UsageType          `json:"usage_type"`
	AccessType      AccessType         `json:"access_type,omitempty"`
	SideTags        []ExitSideTag      `json:"side_tags,omitempty"`
	UsageTypeRaw    string             `json:"usage_type_raw,omitempty"`
	ASNType         string             `json:"asn_type,omitempty"`
	ASNRole         string             `json:"asn_role,omitempty"`
	CompanyType     string             `json:"company_type,omitempty"`
	ISPClass        string             `json:"isp_class,omitempty"`
	Privacy         *IPPrivacy         `json:"privacy,omitempty"`
	Confidence      int                `json:"confidence,omitempty"`
	DetectMethod    string             `json:"detect_method,omitempty"`
	NeedsDeepScan   bool               `json:"needs_deep_scan,omitempty"`
	RDNS            string             `json:"rdns,omitempty"`
	FraudScore      int                `json:"fraud_score"`
	FraudScoreKnown bool               `json:"fraud_score_known,omitempty"`
	HumanRatio      *float64           `json:"human_ratio,omitempty"`
	Connection      *TCPConnectionInfo `json:"connection,omitempty"`
	IPOrigin        *IPOrigin          `json:"ip_origin,omitempty"`

	Source    string    `json:"source"`
	Tier      string    `json:"tier"`
	FetchedAt time.Time `json:"fetched_at"`
}

func (i *IPIntel) IsICloudPrivateRelay() bool {
	if i == nil {
		return false
	}
	return strings.EqualFold(strings.TrimSpace(i.RelayProvider), "icloud_private_relay")
}

func (i *IPIntel) HasProxy() bool {
	if i.IsVPN || i.IsProxy || i.IsResidentialProxy || i.IsTor {
		return true
	}
	if i.IsICloudPrivateRelay() {
		return false
	}
	return i.IsRelay || i.IsAnonymous
}

func normalizeCanonicalUsageToken(raw string) UsageType {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "hosting", "datacenter":
		return UsageTypeHosting
	case "residential", "satellite":
		return UsageTypeResidential
	case "cellular", "mobile":
		return UsageTypeCellular
	case "business", "commercial":
		return UsageTypeBusiness
	case "education":
		return UsageTypeEducation
	case "government":
		return UsageTypeGovernment
	case "traveler":
		return UsageTypeTraveler
	case "isp":
		return UsageTypeISP
	default:
		return UsageTypeUnknown
	}
}

func (i *IPIntel) InferUsageType() UsageType {
	if i == nil {
		return UsageTypeUnknown
	}
	if i.IsHosting {
		return UsageTypeHosting
	}
	if u := normalizeCanonicalUsageToken(i.UsageTypeRaw); u != UsageTypeUnknown {
		return u
	}
	if u := normalizeCanonicalUsageToken(string(i.UsageType)); u != UsageTypeUnknown {
		return u
	}
	if i.IsMobile {
		return UsageTypeCellular
	}
	return UsageTypeUnknown
}

func (i *IPIntel) IsAccessUsage() bool {
	if i == nil || i.HasProxy() || i.IsHosting || i.IsICloudPrivateRelay() {
		return false
	}
	if i.IsMobile {
		return true
	}
	switch i.InferUsageType() {
	case UsageTypeResidential,
		UsageTypeCellular,
		UsageTypeISP,
		UsageTypeBusiness,
		UsageTypeEducation,
		UsageTypeGovernment,
		UsageTypeTraveler:
		return true
	default:
		return false
	}
}

func (i *IPIntel) EffectiveIPType() IPUsageKind {
	if i == nil {
		return IPUsageUnknown
	}
	if i.UsageType == UsageTypePrivate || i.UsageTypeRaw == "private" || i.Country == "LOCAL" {
		return IPUsagePrivate
	}
	if i.IsICloudPrivateRelay() || strings.EqualFold(strings.TrimSpace(i.UsageTypeRaw), "relay") {
		return IPUsageRelay
	}
	if i.IsHosting ||
		i.UsageType == UsageTypeHosting ||
		i.UsageType == "datacenter" ||
		i.UsageTypeRaw == "hosting" ||
		i.UsageTypeRaw == "datacenter" {
		return IPUsageHosting
	}
	if strings.EqualFold(strings.TrimSpace(string(i.AccessType)), string(AccessSatellite)) || strings.EqualFold(strings.TrimSpace(i.UsageTypeRaw), "satellite") {
		return IPUsageSatellite
	}
	switch i.InferUsageType() {
	case UsageTypeResidential:
		return IPUsageResidential
	case UsageTypeCellular:
		return IPUsageCellular
	case UsageTypeBusiness:
		return IPUsageBusiness
	case UsageTypeEducation:
		return IPUsageEducation
	case UsageTypeGovernment:
		return IPUsageGovernment
	case UsageTypeTraveler:
		return IPUsageTraveler
	case UsageTypeISP:
		if i.IsMobile {
			return IPUsageCellular
		}
		return IPUsageISP
	default:
		if i.IsMobile {
			return IPUsageCellular
		}
		return IPUsageUnknown
	}
}
