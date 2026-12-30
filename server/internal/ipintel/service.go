package ipintel

import (
	"context"
	"detect-radar/internal/netcatalog"
	"fmt"
	"strings"
	"sync"
	"time"

	"detect-radar/internal/adapter"
	"detect-radar/internal/cache"
	"detect-radar/internal/model"
	"detect-radar/internal/util"
)

const (
	defaultRemoteTimeout    = 3 * time.Second
	remoteRateLimitCooldown = 10 * time.Minute
	remoteFailureCooldown   = 5 * time.Minute
	remoteFailThreshold     = 3
)

type remoteSourceState struct {
	consecutiveFails int
	cooldownUntil    time.Time
}

type IntelCache interface {
	GetBasic(ctx context.Context, ip string) (*model.IPIntel, error)
	GetDeep(ctx context.Context, ip string) (*model.IPIntel, error)
	SetBasic(ctx context.Context, ip string, intel *model.IPIntel) error
	SetDeep(ctx context.Context, ip string, intel *model.IPIntel) error
	IncrDailyCounter(ctx context.Context, name, day string, ttl time.Duration) (int64, error)
}

type inflightLookup struct {
	done  chan struct{}
	intel *model.IPIntel
	err   error
}

type cnGeoCalibrator interface {
	Lookup(ip string) (*adapter.CNGeoCalibration, bool)
}

type cnGeoLookup interface {
	Lookup(ip string) (*adapter.CNGeoResult, bool)
}

type IPIntelService struct {
	registry     *adapter.Registry
	cache        IntelCache
	serving      *ServingReader
	radarService *RadarService
	cnGeo        cnGeoLookup
	cnCal        cnGeoCalibrator

	l3DailyLimit   int
	l3QuotaMu      sync.Mutex
	l3QuotaDay     string
	l3QuotaUsed    int
	l3QuotaWarnDay string

	inflightMu sync.Mutex
	inflight   map[string]*inflightLookup

	remoteHealthMu sync.Mutex
	remoteHealth   map[string]*remoteSourceState
	remoteTimeout  time.Duration

	nowFunc func() time.Time
}

func NewIPIntelService(registry *adapter.Registry, redisCache *cache.RedisCache, serving *ServingReader, radarService *RadarService, cnGeo *adapter.IP2RegionCN) *IPIntelService {
	var intelCache IntelCache
	if redisCache != nil {
		intelCache = redisCache
	}
	var cnLookup cnGeoLookup
	if cnGeo != nil {
		cnLookup = cnGeo
	}
	return &IPIntelService{
		registry:      registry,
		cache:         intelCache,
		serving:       serving,
		radarService:  radarService,
		cnGeo:         cnLookup,
		inflight:      make(map[string]*inflightLookup),
		remoteHealth:  make(map[string]*remoteSourceState),
		remoteTimeout: defaultRemoteTimeout,
		nowFunc:       time.Now,
	}
}

func (s *IPIntelService) SetCache(c IntelCache) {
	s.cache = c
}

func (s *IPIntelService) SetL3DailyLimit(limit int) {
	s.l3QuotaMu.Lock()
	s.l3DailyLimit = limit
	s.l3QuotaMu.Unlock()
}

func (s *IPIntelService) SetCNGeoCalibrator(cal *adapter.CNGeoCalibrator) {
	if cal == nil {
		s.cnCal = nil
		return
	}
	s.cnCal = cal
}

func (s *IPIntelService) now() time.Time {
	if s.nowFunc != nil {
		return s.nowFunc()
	}
	return time.Now()
}

type RadarMode int

const (
	RadarDefault RadarMode = iota
	RadarSkip
	RadarCacheOnly
)

type LookupOptions struct {
	DeepScan     bool
	LocalOnly    bool
	PreferSource string
	RadarMode    RadarMode
	RadarWait    time.Duration
}

func (s *IPIntelService) lookupRadar(ctx context.Context, asn string, opts LookupOptions) *float64 {
	if opts.RadarMode == RadarSkip || s.radarService == nil || !s.radarService.IsEnabled() || asn == "" {
		return nil
	}
	ratio, err := s.radarService.GetHumanRatioWithOptions(ctx, asn, RadarFetchOptions{
		CacheOnly:   opts.RadarMode == RadarCacheOnly,
		WaitTimeout: opts.RadarWait,
	})
	if err != nil {
		return nil
	}
	return ratio
}

func (s *IPIntelService) LookupRadar(ctx context.Context, asn string, wait time.Duration) *float64 {
	if s == nil {
		return nil
	}
	return s.lookupRadar(ctx, asn, LookupOptions{
		RadarMode: RadarDefault,
		RadarWait: wait,
	})
}

func (s *IPIntelService) Lookup(ctx context.Context, ip string, opts LookupOptions) (*model.IPIntel, error) {
	ip = util.CanonicalIP(ip)

	if s.cache != nil {
		if cached, fromDeep := s.getCache(ctx, ip, opts); cached != nil && (fromDeep || !s.shouldBypassBasicCache(cached, opts)) {
			cp := cached.Clone()
			dirty := false
			if cp.HumanRatio == nil && opts.RadarMode != RadarSkip && s.radarService != nil && s.radarService.IsEnabled() && cp.ASN != "" {
				if humanRatio := s.lookupRadar(ctx, cp.ASN, opts); humanRatio != nil {
					cp.HumanRatio = humanRatio
					dirty = true
				}
			}
			if HealGreaterChinaTimezone(cp) {
				dirty = true
			}
			prevRelay, prevHosting, prevRaw := cp.IsRelay, cp.IsHosting, cp.UsageTypeRaw
			prevWARP, prevCDN, prevISPClass := cp.IsWARP, cp.IsCDN, cp.ISPClass
			prevASNType, prevCompanyType := cp.ASNType, cp.CompanyType
			PopulateExitTraits(cp)
			if cp.IsRelay != prevRelay || cp.IsHosting != prevHosting || cp.UsageTypeRaw != prevRaw ||
				cp.IsWARP != prevWARP || cp.IsCDN != prevCDN || cp.ISPClass != prevISPClass ||
				cp.ASNType != prevASNType || cp.CompanyType != prevCompanyType {
				dirty = true
			}
			if dirty {
				s.setCache(ctx, ip, cp, fromDeep)
			}
			return cp, nil
		}
	}

	if opts.PreferSource == "" {
		return s.lookupCoalesced(ctx, ip, opts)
	}

	return s.lookupUncached(ctx, ip, opts)
}

// LookupOfflineGeo resolves strictly offline geographic display fields (City MMDB
// + ip2region-cn + CNGeoCalibrator) and enriches ASN/Org from Schema 5 serving
// when available. Never makes network calls or overwrites offline usage verdicts.
func (s *IPIntelService) LookupOfflineGeo(ctx context.Context, rawIP string) *model.IPIntel {
	ip := util.CanonicalIP(rawIP)
	if !util.IsGlobalPublicIP(ip) {
		return nil
	}

	var intel *model.IPIntel
	if s.registry != nil && s.registry.HasLocal() {
		if res, err := s.registry.Local().Lookup(ctx, ip); err == nil && res != nil {
			intel = res
		}
	}
	if intel == nil {
		intel = &model.IPIntel{IP: ip}
	}

	if s.serving != nil {
		if rec, err := s.serving.Lookup(ip); err == nil && rec != nil && rec.ASN != nil && rec.ASN.Number > 0 {
			intel.ASN = fmt.Sprintf("AS%d", rec.ASN.Number)
			org := strings.TrimSpace(rec.ASN.OrgName)
			if org == "" {
				org = strings.TrimSpace(rec.ASN.ASName)
			}
			if org != "" {
				intel.Org = org
				if netcatalog.CleanNetworkLabel(intel.ISP) == "" {
					intel.ISP = org
				}
			}
		}
	}

	l1Region := intel.Region
	if l1Region == "" && intel.GeoEN != nil {
		l1Region = intel.GeoEN.Region
	}

	if s.cnGeo != nil {
		if res, ok := s.cnGeo.Lookup(ip); ok {
			applyCNGeo(intel, res)
		}
	}
	if s.cnCal != nil {
		if cal, ok := s.cnCal.Lookup(ip); ok {
			applyCNCalibration(intel, cal, l1Region)
		}
	}

	HealGreaterChinaTimezone(intel)
	intel.IP = ip
	return intel
}

func (s *IPIntelService) lookupCoalesced(ctx context.Context, ip string, opts LookupOptions) (*model.IPIntel, error) {
	mode := "default"
	switch opts.RadarMode {
	case RadarSkip:
		mode = "skip"
	case RadarCacheOnly:
		mode = "cache"
	}
	key := "basic:" + mode + ":" + ip
	if opts.DeepScan {
		key = "deep:" + mode + ":" + ip
	} else if opts.LocalOnly {
		key = "local:" + mode + ":" + ip
	}

	s.inflightMu.Lock()
	if s.inflight == nil {
		s.inflight = make(map[string]*inflightLookup)
	}
	if call, ok := s.inflight[key]; ok {
		s.inflightMu.Unlock()
		select {
		case <-call.done:
			if call.err != nil {
				return nil, call.err
			}
			return call.intel.Clone(), nil
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}

	call := &inflightLookup{done: make(chan struct{})}
	s.inflight[key] = call
	s.inflightMu.Unlock()

	leaderCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 15*time.Second)
	defer cancel()

	intel, err := s.lookupUncached(leaderCtx, ip, opts)
	call.intel = intel
	call.err = err
	close(call.done)

	s.inflightMu.Lock()
	delete(s.inflight, key)
	s.inflightMu.Unlock()

	if err != nil {
		return nil, err
	}
	return intel.Clone(), nil
}
