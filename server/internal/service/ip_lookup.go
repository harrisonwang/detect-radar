package service

import (
	"context"
	"fmt"
	"net"
	"strings"
	"sync"
	"time"

	"detect-radar/internal/i18n"
	"detect-radar/internal/model"
	"detect-radar/internal/util"
)

const (
	ipLookupReputationTimeout = 1800 * time.Millisecond
	ipLookupRadarTimeout      = 800 * time.Millisecond
	ipLookupRDNSTimeout       = 450 * time.Millisecond
	ipLookupRDNSCacheTTL      = 15 * time.Minute
	ipLookupRDNSMaxEntries    = 2048
)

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
	IPOrigin              *model.IPOrigin    `json:"ip_origin,omitempty"`
	Privacy               ServingPrivacy     `json:"privacy"`
	BlacklistHits         []string           `json:"blacklist_hits"`
	ReputationUnavailable bool               `json:"reputation_unavailable,omitempty"`
	HumanRatio            *float64           `json:"human_ratio,omitempty"`
	CheckedAt             int64              `json:"checked_at"`
}

type cachedRDNS struct {
	host      string
	expiresAt time.Time
}

type IPLookupService struct {
	serving     *ServingReader
	intel       *IPIntelService
	reputation  *ReputationService
	lookupAddr  func(ctx context.Context, ip string) ([]string, error)
	rdnsMu      sync.RWMutex
	rdnsCache   map[string]cachedRDNS
	nowFunc     func() time.Time
}

func NewIPLookupService(serving *ServingReader, intel *IPIntelService, rep *ReputationService) *IPLookupService {
	return &IPLookupService{
		serving:    serving,
		intel:      intel,
		reputation: rep,
		lookupAddr: net.DefaultResolver.LookupAddr,
		rdnsCache:  make(map[string]cachedRDNS),
		nowFunc:    time.Now,
	}
}

func (s *IPLookupService) HasServing() bool {
	return s != nil && s.serving != nil
}

func (s *IPLookupService) ServingMeta() *ServingMeta {
	if s == nil || s.serving == nil {
		return nil
	}
	m := s.serving.Meta()
	return &m
}

func (s *IPLookupService) ServingVersionKey() string {
	if s == nil || s.serving == nil {
		return ""
	}
	return s.serving.VersionKey()
}

func (s *IPLookupService) now() time.Time {
	if s != nil && s.nowFunc != nil {
		return s.nowFunc()
	}
	return time.Now()
}

func (s *IPLookupService) Lookup(ctx context.Context, rawIP, lang string, isSelf bool) (*IPLookupResult, error) {
	if s == nil || s.serving == nil {
		return nil, fmt.Errorf("offline serving database unavailable")
	}

	canonical := util.CanonicalIP(rawIP)
	if canonical == "" {
		return nil, ErrServingInvalidIP
	}

	rec, err := s.serving.Lookup(canonical)
	if err != nil {
		return nil, err
	}

	// Offline geo enrichment (MMDB + ip2region CN + CN calibrator + locale projection)
	var geo *model.IPIntel
	if s.intel != nil {
		if rawGeo := s.intel.LookupOfflineGeo(ctx, rec.IP); rawGeo != nil {
			healGreaterChinaTimezone(rawGeo)
			geo = ProjectIPIntel(rawGeo, lang)
		}
	}

	asnStr := ""
	if rec.ASN != nil && rec.ASN.Number > 0 {
		asnStr = fmt.Sprintf("AS%d", rec.ASN.Number)
	} else if geo != nil && geo.ASN != "" {
		asnStr = geo.ASN
	}

	var (
		rep     *model.ReputationResult
		ratio   *float64
		rdns    string
		wg      sync.WaitGroup
	)

	if s.reputation != nil {
		wg.Add(1)
		go func(ip string) {
			defer wg.Done()
			repCtx, cancel := context.WithTimeout(ctx, ipLookupReputationTimeout)
			defer cancel()
			rep = s.reputation.Check(repCtx, ip)
		}(rec.IP)
	}

	if s.intel != nil && asnStr != "" {
		wg.Add(1)
		go func(asn string) {
			defer wg.Done()
			ratio = s.intel.LookupRadar(ctx, asn, ipLookupRadarTimeout)
		}(asnStr)
	}

	if s.lookupAddr != nil {
		wg.Add(1)
		go func(ip string) {
			defer wg.Done()
			rdns = s.lookupRDNSCached(ctx, ip)
		}(rec.IP)
	}

	wg.Wait()

	out := &IPLookupResult{
		IP:            rec.IP,
		IPVersion:     rec.IPVersion,
		IsSelf:        isSelf,
		Routed:        rec.Routed,
		CIDR:          rec.CIDR,
		RDNS:          rdns,
		UsageType:     rec.UsageType,
		AccessType:    rec.AccessType,
		SideTags:      rec.SideTags,
		ASN:           rec.ASN,
		Registrant:    rec.Registrant,
		Privacy:       rec.Privacy,
		BlacklistHits: []string{},
		HumanRatio:    ratio,
		CheckedAt:     s.now().UnixMilli(),
	}

	// Merge geo display fields (never overriding authoritative offline usage_type)
	if geo != nil {
		out.Country = strings.ToUpper(strings.TrimSpace(geo.Country))
		out.CountryName = strings.TrimSpace(geo.CountryName)
		out.Region = strings.TrimSpace(geo.Region)
		out.City = strings.TrimSpace(geo.City)
		out.Postal = strings.TrimSpace(geo.Postal)
		out.Timezone = strings.TrimSpace(geo.Timezone)
		out.Latitude = geo.Latitude
		out.Longitude = geo.Longitude
	}

	// Resolve clean human-friendly operator/org strings
	orgName := ""
	if rec.ASN != nil {
		orgName = strings.TrimSpace(rec.ASN.OrgName)
		if orgName == "" {
			orgName = strings.TrimSpace(rec.ASN.ASName)
		}
	}
	if orgName == "" && geo != nil {
		orgName = strings.TrimSpace(geo.Org)
	}
	ispName := ""
	if geo != nil && strings.TrimSpace(geo.ISP) != "" && i18n.IsChinese(lang) && containsCJK(geo.ISP) {
		ispName = strings.TrimSpace(geo.ISP)
	}
	if ispName == "" {
		ispName = orgName
	}
	if ispName == "" && geo != nil {
		ispName = strings.TrimSpace(geo.ISP)
	}
	out.Org = orgName
	out.ISP = ispName

	// Compute authoritative IP origin combining Schema 5 flags + RIR reg_country vs geo country
	out.IPOrigin = resolveServingIPOrigin(rec, geo)

	// Merge live public reputation (DNSBL + Tor exit list) with offline L2 overlay
	if rep == nil {
		out.ReputationUnavailable = s.reputation == nil
	} else {
		if len(rep.BlacklistSources) > 0 {
			out.BlacklistHits = normalizeDNSBLHits(rep.BlacklistSources)
		}
		if rep.IsTorExit {
			t := true
			out.Privacy.IsTor = &t
			out.Privacy.IsTorExit = &t
		}
	}

	return out, nil
}

func normalizeDNSBLName(zone string) string {
	clean := strings.TrimSpace(zone)
	if clean == "" {
		return ""
	}
	lower := strings.ToLower(clean)
	switch {
	case strings.Contains(lower, "spamhaus"):
		return "Spamhaus"
	case strings.Contains(lower, "spamcop"):
		return "SpamCop"
	case strings.Contains(lower, "barracuda"):
		return "Barracuda"
	case strings.Contains(lower, "dronebl"):
		return "DroneBL"
	default:
		return clean
	}
}

func normalizeDNSBLHits(sources []string) []string {
	if len(sources) == 0 {
		return []string{}
	}
	seen := make(map[string]struct{}, len(sources))
	out := make([]string, 0, len(sources))
	for _, src := range sources {
		label := normalizeDNSBLName(src)
		if label == "" {
			continue
		}
		key := strings.ToLower(label)
		if _, dup := seen[key]; dup {
			continue
		}
		seen[key] = struct{}{}
		out = append(out, label)
	}
	return out
}

func resolveServingIPOrigin(rec *ServingRecord, geo *model.IPIntel) *model.IPOrigin {
	if rec == nil {
		return nil
	}
	var asnNum uint64
	asnCountry := ""
	if rec.ASN != nil {
		asnNum = uint64(rec.ASN.Number)
		asnCountry = NormalizeOriginCountry(rec.ASN.Country, "", "")
	}
	regCC := NormalizeOriginCountry(rec.RegistryCountry, "", "")
	geoCC := ""
	if geo != nil {
		geoCC = NormalizeOriginCountry(geo.Country, geo.Region, geo.City)
	}
	rir := strings.ToLower(strings.TrimSpace(rec.RIR))
	if rir == "" && rec.ASN != nil {
		rir = strings.ToLower(strings.TrimSpace(rec.ASN.RIR))
	}

	out := &model.IPOrigin{
		RIR:             rir,
		RegistryCountry: regCC,
		GeoCountry:      geoCC,
		ASNCountry:      asnCountry,
	}

	if rec.IsAnycast || rec.IsWARP || isAnycastNetwork(rec.IP, asnNum, rec.ProviderKey) {
		out.Status = model.IPOriginAnycast
		return out
	}

	// Major global cloud providers frequently announce transferred/cross-RIR pools
	// across regions; only classify them as leased when an active current RPKI
	// cross-organization sublease flag is present (not historical CAIDA-only inference).
	isCloudNet := isCloudRegionNetwork(asnNum, rec.ProviderKey)
	if rec.IsLeased && (!isCloudNet || rec.IsLeasedRPKI) {
		out.Status = model.IPOriginLeased
		if regCC != "" && geoCC != "" && !originCountriesEquivalent(regCC, geoCC) {
			out.CrossRIR = isCrossRIR(rir, geoCC)
		}
		return out
	}

	if regCC == "" || geoCC == "" {
		out.Status = model.IPOriginUnknown
		return out
	}

	if originCountriesEquivalent(regCC, geoCC) {
		out.Status = model.IPOriginNative
		return out
	}

	out.CrossRIR = isCrossRIR(rir, geoCC)
	if isCloudNet {
		out.Status = model.IPOriginCloudRegion
		return out
	}

	out.Status = model.IPOriginBroadcast
	return out
}

func (s *IPLookupService) lookupRDNSCached(ctx context.Context, ip string) string {
	now := s.now()
	s.rdnsMu.RLock()
	if entry, ok := s.rdnsCache[ip]; ok && now.Before(entry.expiresAt) {
		s.rdnsMu.RUnlock()
		return entry.host
	}
	s.rdnsMu.RUnlock()

	rCtx, cancel := context.WithTimeout(ctx, ipLookupRDNSTimeout)
	defer cancel()

	host := ""
	if names, err := s.lookupAddr(rCtx, ip); err == nil && len(names) > 0 {
		host = strings.TrimSuffix(strings.TrimSpace(names[0]), ".")
	}

	s.rdnsMu.Lock()
	if len(s.rdnsCache) >= ipLookupRDNSMaxEntries {
		for k, v := range s.rdnsCache {
			if now.After(v.expiresAt) || len(s.rdnsCache) >= ipLookupRDNSMaxEntries {
				delete(s.rdnsCache, k)
			}
			if len(s.rdnsCache) < ipLookupRDNSMaxEntries/2 {
				break
			}
		}
	}
	s.rdnsCache[ip] = cachedRDNS{
		host:      host,
		expiresAt: now.Add(ipLookupRDNSCacheTTL),
	}
	s.rdnsMu.Unlock()

	return host
}
