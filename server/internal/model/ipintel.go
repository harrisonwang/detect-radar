package model

import (
	"strings"
	"time"
)

type UsageType string

const (
	UsageTypeISP     UsageType = "isp"
	UsageTypeHosting UsageType = "hosting"
	UsageTypeUnknown UsageType = "unknown"
	UsageTypePrivate UsageType = "private"
)

func (u UsageType) IsValidPublic() bool {
	switch u {
	case UsageTypeISP, UsageTypeHosting, UsageTypeUnknown:
		return true
	default:
		return false
	}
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
	PeerMSS        int    `json:"peer_mss,omitempty"`
	EstMTU         int    `json:"est_mtu,omitempty"`
	ServerMTU      int    `json:"server_mtu,omitempty"`
	MTUClamped     bool   `json:"mtu_clamped,omitempty"`
	IPVersion      int    `json:"ip_version,omitempty"`
	Characteristic string `json:"characteristic,omitempty"`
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
	UsageTypeRaw    string             `json:"usage_type_raw,omitempty"`
	ASNType         string             `json:"asn_type,omitempty"`
	CompanyType     string             `json:"company_type,omitempty"`
	ISPClass        string             `json:"isp_class,omitempty"`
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

func (i *IPIntel) InferUsageType() UsageType {
	if i.IsHosting {
		return UsageTypeHosting
	}
	if i.IsMobile {
		return UsageTypeISP
	}

	if i.UsageTypeRaw != "" {
		switch i.UsageTypeRaw {
		case "isp", "mobile", "residential", "satellite", "business", "education", "government":
			return UsageTypeISP
		case "hosting", "datacenter":
			return UsageTypeHosting
		}
	}

	if i.UsageType != "" {
		switch i.UsageType {
		case UsageTypeISP, "mobile", "residential", "satellite", "business", "education", "government":
			return UsageTypeISP
		case UsageTypeHosting, "datacenter":
			return UsageTypeHosting
		}
	}

	return UsageTypeUnknown
}

func (i *IPIntel) EffectiveIPType() string {
	if i == nil {
		return "unknown"
	}
	if i.UsageType == "private" || i.UsageTypeRaw == "private" || i.Country == "LOCAL" {
		return "private"
	}
	if i.IsICloudPrivateRelay() {
		return "relay"
	}
	if i.IsHosting || i.UsageType == "hosting" || i.UsageTypeRaw == "hosting" || i.UsageTypeRaw == "datacenter" {
		return "datacenter"
	}
	switch i.UsageTypeRaw {
	case "relay":
		return "relay"
	case "residential":
		return "residential"
	case "mobile":
		return "mobile"
	case "business":
		return "business"
	case "education":
		return "education"
	case "government":
		return "government"
	case "satellite":
		return "satellite"
	case "isp":
		if i.IsMobile {
			return "mobile"
		}
		return "isp"
	}
	if i.IsMobile {
		return "mobile"
	}
	if i.InferUsageType() == "isp" {
		return "isp"
	}
	return "unknown"
}
