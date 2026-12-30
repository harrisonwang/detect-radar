package model

type ServingMeta struct {
	SchemaVersion  int    `json:"schema_version"`
	BuiltAt        int64  `json:"built_at"`
	L1RangeCount   int64  `json:"l1_range_count"`
	L2OverlayCount int64  `json:"l2_overlay_count"`
	ASNDictCount   int64  `json:"asn_dict_count"`
	OrgDictCount   int64  `json:"org_dict_count"`
	SHA256         string `json:"sha256"`
}

type ServingASN struct {
	Number         uint32 `json:"number"`
	ASName         string `json:"as_name,omitempty"`
	OrgName        string `json:"org_name,omitempty"`
	Domain         string `json:"domain,omitempty"`
	Country        string `json:"country,omitempty"`
	RIR            string `json:"rir,omitempty"`
	Type           string `json:"type,omitempty"`
	Role           string `json:"role,omitempty"`
	IsMixed        bool   `json:"is_mixed,omitempty"`
	CanonicalBrand string `json:"canonical_brand,omitempty"`
	CustomerCount  int    `json:"customers,omitempty"`
	V4PrefixCount  int    `json:"v4_prefixes,omitempty"`
	V6PrefixCount  int    `json:"v6_prefixes,omitempty"`
}

type ServingRegistrant struct {
	Name      string `json:"name"`
	Domain    string `json:"domain,omitempty"`
	Country   string `json:"country,omitempty"`
	Type      string `json:"type,omitempty"`
	SameAsASN bool   `json:"same_as_asn"`
}

type ServingPrivacy = IPPrivacy

type IPLookupResult struct {
	IP                    string             `json:"ip"`
	IPVersion             uint8              `json:"ip_version"`
	IsSelf                bool               `json:"is_self"`
	Routed                bool               `json:"routed"`
	CIDR                  string             `json:"cidr,omitempty"`
	Country               string             `json:"country,omitempty"`
	CountryName           string             `json:"country_name,omitempty"`
	Region                string             `json:"region,omitempty"`
	City                  string             `json:"city,omitempty"`
	Postal                string             `json:"postal,omitempty"`
	Timezone              string             `json:"timezone,omitempty"`
	Latitude              float64            `json:"latitude,omitempty"`
	Longitude             float64            `json:"longitude,omitempty"`
	ISP                   string             `json:"isp,omitempty"`
	Org                   string             `json:"org,omitempty"`
	RDNS                  string             `json:"rdns,omitempty"`
	UsageType             string             `json:"usage_type"`
	AccessType            string             `json:"access_type"`
	SideTags              []string           `json:"side_tags,omitempty"`
	ASN                   *ServingASN        `json:"asn,omitempty"`
	Registrant            *ServingRegistrant `json:"registrant,omitempty"`
	IPOrigin              *IPOrigin          `json:"ip_origin,omitempty"`
	Privacy               ServingPrivacy     `json:"privacy"`
	BlacklistHits         []string           `json:"blacklist_hits"`
	ReputationUnavailable bool               `json:"reputation_unavailable,omitempty"`
	HumanRatio            *float64           `json:"human_ratio,omitempty"`
	CheckedAt             int64              `json:"checked_at"`
}
