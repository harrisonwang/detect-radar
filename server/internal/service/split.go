package service

import (
	"context"
	"strings"

	"detect-radar/internal/util"
)

const MaxSplitExitLookupIPs = 8

type SplitExitLookupRequest struct {
	IPs []string `json:"ips"`
}

type SplitExitGeo struct {
	IP          string `json:"ip"`
	Country     string `json:"country,omitempty"`
	CountryName string `json:"country_name,omitempty"`
	Region      string `json:"region,omitempty"`
	City        string `json:"city,omitempty"`
	ASN         string `json:"asn,omitempty"`
	ISP         string `json:"isp,omitempty"`
	Org         string `json:"org,omitempty"`
}

type SplitExitLookupResponse struct {
	Exits map[string]SplitExitGeo `json:"exits"`
}

func normalizeSplitASN(raw string) string {
	s := strings.ToUpper(strings.TrimSpace(raw))
	if s == "" {
		return ""
	}
	num := strings.TrimPrefix(s, "AS")
	for i := 0; i < len(num); i++ {
		if num[i] < '0' || num[i] > '9' {
			return s
		}
	}
	if num == "" {
		return ""
	}
	return "AS" + num
}

func LookupSplitExits(ctx context.Context, ipIntel *IPIntelService, rawIPs []string, lang string) *SplitExitLookupResponse {
	res := &SplitExitLookupResponse{
		Exits: make(map[string]SplitExitGeo, len(rawIPs)),
	}
	if ipIntel == nil || len(rawIPs) == 0 {
		return res
	}

	seen := make(map[string]struct{}, len(rawIPs))
	for _, raw := range rawIPs {
		if len(seen) >= MaxSplitExitLookupIPs {
			break
		}
		if !util.IsGlobalPublicIP(raw) {
			continue
		}
		ip := util.CanonicalIP(raw)
		if _, dup := seen[ip]; dup {
			continue
		}
		seen[ip] = struct{}{}

		rawIntel := ipIntel.LookupOfflineGeo(ctx, ip)
		if rawIntel == nil {
			continue
		}
		projected := ProjectIPIntel(rawIntel, lang)
		if projected == nil {
			continue
		}

		res.Exits[ip] = SplitExitGeo{
			IP:          ip,
			Country:     strings.ToUpper(strings.TrimSpace(projected.Country)),
			CountryName: strings.TrimSpace(projected.CountryName),
			Region:      strings.TrimSpace(projected.Region),
			City:        strings.TrimSpace(projected.City),
			ASN:         normalizeSplitASN(projected.ASN),
			ISP:         strings.TrimSpace(projected.ISP),
			Org:         strings.TrimSpace(projected.Org),
		}
	}

	return res
}
