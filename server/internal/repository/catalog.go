package repository

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

type CatalogASN struct {
	ASN          uint64 `json:"asn"`
	Role         string `json:"role"`
	NetworkKind  string `json:"network_kind"`
	Country      string `json:"country"`
	NameEN       string `json:"name_en"`
	NameZH       string `json:"name_zh"`
	CarrierGroup string `json:"carrier_group"`
}

type CatalogAlias struct {
	AliasKey     string `json:"alias_key"`
	MatchMode    string `json:"match_mode"`
	Priority     int    `json:"priority"`
	ASN          uint64 `json:"asn"`
	Role         string `json:"role"`
	CanonicalKey string `json:"canonical_key"`
	NameEN       string `json:"name_en"`
	NameZH       string `json:"name_zh"`
}

type PublicDNSIP struct {
	IP           string `json:"ip"`
	CanonicalKey string `json:"canonical_key"`
	NameEN       string `json:"name_en"`
	NameZH       string `json:"name_zh"`
}

type GeoName struct {
	Kind   string `json:"kind"`
	Key    string `json:"key"`
	NameEN string `json:"name_en"`
	NameZH string `json:"name_zh"`
}

type CatalogSeed struct {
	ASNCatalog     []CatalogASN   `json:"asn_catalog"`
	NetworkAliases []CatalogAlias `json:"network_aliases"`
	PublicDNSIPs   []PublicDNSIP  `json:"public_dns_ips"`
	GeoNames       []GeoName      `json:"geo_names"`
}

type CatalogSnapshot struct {
	ASNs         map[uint64]CatalogASN
	ExactAliases map[string]CatalogAlias
	SubAliases   []CatalogAlias
	PublicDNSIPs map[string]PublicDNSIP
	ProvincesEN  map[string]string
	CitiesEN     map[string]string
}

func resolveSeedPath(configured string) string {
	candidates := []string{}
	if s := strings.TrimSpace(configured); s != "" {
		candidates = append(candidates, s)
	}
	candidates = append(candidates,
		"./data/catalog_seed.json",
		"/app/seed/catalog_seed.json",
		"../data/catalog_seed.json",
		"../../data/catalog_seed.json",
		"../../../data/catalog_seed.json",
	)
	for _, p := range candidates {
		if info, err := os.Stat(p); err == nil && !info.IsDir() {
			if abs, err := filepath.Abs(p); err == nil {
				return abs
			}
			return p
		}
	}
	return ""
}

func loadSeedFile(path string) (*CatalogSeed, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var seed CatalogSeed
	if err := json.Unmarshal(raw, &seed); err != nil {
		return nil, fmt.Errorf("parse catalog seed %s: %w", path, err)
	}
	return &seed, nil
}

func buildSnapshotFromSeed(seed *CatalogSeed) *CatalogSnapshot {
	snap := &CatalogSnapshot{
		ASNs:         make(map[uint64]CatalogASN),
		ExactAliases: make(map[string]CatalogAlias),
		SubAliases:   make([]CatalogAlias, 0),
		PublicDNSIPs: make(map[string]PublicDNSIP),
		ProvincesEN:  make(map[string]string),
		CitiesEN:     make(map[string]string),
	}
	if seed == nil {
		return snap
	}
	for _, row := range seed.ASNCatalog {
		if row.ASN == 0 {
			continue
		}
		snap.ASNs[row.ASN] = row
	}
	for _, row := range seed.NetworkAliases {
		k := strings.ToLower(strings.TrimSpace(row.AliasKey))
		if k == "" {
			continue
		}
		row.AliasKey = k
		if row.MatchMode == "" {
			row.MatchMode = "exact"
		}
		if row.Priority == 0 {
			row.Priority = 100
		}
		snap.ExactAliases[k] = row
		if row.MatchMode == "contains" {
			snap.SubAliases = append(snap.SubAliases, row)
		}
	}
	sort.Slice(snap.SubAliases, func(i, j int) bool {
		if snap.SubAliases[i].Priority != snap.SubAliases[j].Priority {
			return snap.SubAliases[i].Priority < snap.SubAliases[j].Priority
		}
		if len(snap.SubAliases[i].AliasKey) != len(snap.SubAliases[j].AliasKey) {
			return len(snap.SubAliases[i].AliasKey) > len(snap.SubAliases[j].AliasKey)
		}
		return snap.SubAliases[i].AliasKey < snap.SubAliases[j].AliasKey
	})
	for _, row := range seed.PublicDNSIPs {
		ip := strings.TrimSpace(row.IP)
		if ip == "" {
			continue
		}
		row.IP = ip
		snap.PublicDNSIPs[ip] = row
	}
	for _, row := range seed.GeoNames {
		if row.Key == "" || row.NameEN == "" {
			continue
		}
		switch row.Kind {
		case "province":
			snap.ProvincesEN[row.Key] = row.NameEN
		case "city":
			snap.CitiesEN[row.Key] = row.NameEN
		}
	}
	return snap
}

func LoadSnapshotFromSeedFile(configuredPath string) (*CatalogSnapshot, error) {
	path := resolveSeedPath(configuredPath)
	if path == "" {
		return nil, fmt.Errorf("catalog seed file not found")
	}
	seed, err := loadSeedFile(path)
	if err != nil {
		return nil, err
	}
	return buildSnapshotFromSeed(seed), nil
}
