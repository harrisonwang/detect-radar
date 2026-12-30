package ipintel

import (
	"context"
	"detect-radar/internal/reputation"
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

type cachedRDNS struct {
	host      string
	expiresAt time.Time
}

type IPLookupService struct {
	serving    *ServingReader
	intel      *IPIntelService
	reputation *reputation.ReputationService
	lookupAddr func(ctx context.Context, ip string) ([]string, error)
	rdnsMu     sync.RWMutex
	rdnsCache  map[string]cachedRDNS
	nowFunc    func() time.Time
}

func NewIPLookupService(serving *ServingReader, intel *IPIntelService, rep *reputation.ReputationService) *IPLookupService {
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

func (s *IPLookupService) now() time.Time {
	if s != nil && s.nowFunc != nil {
		return s.nowFunc()
	}
	return time.Now()
}

func (s *IPLookupService) Lookup(ctx context.Context, rawIP, lang string, isSelf bool) (*model.IPLookupResult, error) {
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
			HealGreaterChinaTimezone(rawGeo)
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
		rep   *model.ReputationResult
		ratio *float64
		rdns  string
		wg    sync.WaitGroup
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

	out := &model.IPLookupResult{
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

	mergeLookupGeoAndOperator(out, rec, geo, lang)

	// Compute authoritative IP origin combining Schema 5 flags + RIR reg_country vs geo country
	out.IPOrigin = resolveServingIPOrigin(rec, geo)

	// Merge live public reputation (DNSBL + Tor exit list) with offline L2 overlay
	if rep == nil {
		out.ReputationUnavailable = s.reputation == nil
	} else {
		if len(rep.BlacklistSources) > 0 {
			out.BlacklistHits = reputation.NormalizeDNSBLHits(rep.BlacklistSources)
		}
		if rep.IsTorExit {
			t := true
			out.Privacy.IsTor = &t
			out.Privacy.IsTorExit = &t
		}
	}

	return out, nil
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

func mergeLookupGeoAndOperator(out *model.IPLookupResult, rec *ServingRecord, geo *model.IPIntel, lang string) {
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
	if geo != nil && strings.TrimSpace(geo.ISP) != "" && i18n.IsChinese(lang) && util.ContainsCJK(geo.ISP) {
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

}
