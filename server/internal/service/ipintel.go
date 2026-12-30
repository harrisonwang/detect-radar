package service

import (
	"context"
	"errors"
	"fmt"
	"log"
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

type ipIntelCache interface {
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
	cache        ipIntelCache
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
	var intelCache ipIntelCache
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
			cp := cloneIntel(cached)
			dirty := false
			if cp.HumanRatio == nil && opts.RadarMode != RadarSkip && s.radarService != nil && s.radarService.IsEnabled() && cp.ASN != "" {
				if humanRatio := s.lookupRadar(ctx, cp.ASN, opts); humanRatio != nil {
					cp.HumanRatio = humanRatio
					dirty = true
				}
			}
			if healGreaterChinaTimezone(cp) {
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
				if cleanNetworkLabel(intel.ISP) == "" {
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

	healGreaterChinaTimezone(intel)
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
			return cloneIntel(call.intel), nil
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
	return cloneIntel(intel), nil
}

func (s *IPIntelService) lookupUncached(ctx context.Context, ip string, opts LookupOptions) (*model.IPIntel, error) {
	intel := &model.IPIntel{
		IP:        ip,
		UsageType: model.UsageTypeUnknown,
		Source:    "local",
		Tier:      "L1",
	}

	// 1. Offline geographic base (City MMDB + ip2region-cn + CN calibrator).
	// Strictly geographic display & localized CN ISP labels; never sets usage.
	if s.registry != nil && s.registry.HasLocal() {
		if geoRes, err := s.registry.Local().Lookup(ctx, ip); err == nil && geoRes != nil {
			intel = geoRes
		} else if err != nil {
			log.Printf("[IPIntel] L1 geo lookup failed for %s: %v", ip, err)
		}
	}

	l1Region := intel.Region
	if l1Region == "" && intel.GeoEN != nil {
		l1Region = intel.GeoEN.Region
	}

	cnGeoApplied := false
	if s.cnGeo != nil {
		if res, ok := s.cnGeo.Lookup(ip); ok {
			applyCNGeo(intel, res)
			cnGeoApplied = true
		}
	}
	if s.cnCal != nil {
		if cal, ok := s.cnCal.Lookup(ip); ok {
			applyCNCalibration(intel, cal, l1Region)
			cnGeoApplied = true
		}
	}
	healGreaterChinaTimezone(intel)

	// 2. Authoritative offline Schema 5 Serving DB lookup.
	var rec *ServingRecord
	if s.serving != nil {
		var err error
		rec, err = s.serving.Lookup(ip)
		if err != nil {
			if !errors.Is(err, ErrServingNonPublicIP) && !errors.Is(err, ErrServingInvalidIP) {
				log.Printf("[IPIntel] Schema 5 serving lookup failed for %s: %v", ip, err)
			}
		} else if rec != nil {
			applyServingRecord(intel, rec)
		}
	} else {
		intel.NeedsDeepScan = true
	}

	// 3. Authoritative IP Origin from Schema 5 (RIR + reg_country + leased/anycast flags) vs offline geo.
	if rec != nil {
		intel.IPOrigin = resolveServingIPOrigin(rec, intel)
	}

	// 4. Optional Remote L3 deep fallback: ONLY serves offline deep/unresolved IPs,
	// NEVER overrides an already-resolved offline Schema 5 verdict.
	allowL3 := !opts.LocalOnly && s.registry != nil && s.registry.RemoteCount() > 0
	shouldRunDeep := allowL3 && intel.NeedsDeepScan && !intel.IsICloudPrivateRelay()

	var (
		radarPrefetchASN string
		radarPrefetchCh  chan *float64
	)
	if shouldRunDeep && opts.RadarMode == RadarDefault && s.radarService != nil && s.radarService.IsEnabled() {
		if formattedASN := formatDisplayASN(intel.ASN); formattedASN != "" {
			radarPrefetchASN = formattedASN
			radarPrefetchCh = make(chan *float64, 1)
			go func(asn string) {
				radarPrefetchCh <- s.lookupRadar(ctx, asn, opts)
			}(radarPrefetchASN)
		}
	}

	l3QuotaBlocked := false
	remoteSucceeded := false
	firstRemoteSource := ""
	if shouldRunDeep {
		remoteIntel, blocked := s.lookupRemote(ctx, ip, opts.PreferSource)
		if blocked {
			l3QuotaBlocked = true
		}
		if remoteIntel != nil {
			remoteSucceeded = true
			firstRemoteSource = remoteIntel.Source
			intel = s.mergeDeepRemote(intel, remoteIntel, cnGeoApplied)
		}

		// Secondary remote confirmation if first remote still returned unknown.
		if !l3QuotaBlocked && intel.UsageType == model.UsageTypeUnknown && s.registry.RemoteCount() > 1 && firstRemoteSource != "" {
			secondIntel, blocked := s.lookupRemoteExcluding(ctx, ip, firstRemoteSource)
			if blocked {
				l3QuotaBlocked = true
			}
			if secondIntel != nil {
				remoteSucceeded = true
				intel = s.mergeDeepRemote(intel, secondIntel, cnGeoApplied)
			}
		}

		// Recompute IPOrigin if remote filled a previously missing country.
		if rec != nil && (intel.IPOrigin == nil || intel.IPOrigin.Status == model.IPOriginUnknown) {
			intel.IPOrigin = resolveServingIPOrigin(rec, intel)
		}
	}

	intel.FetchedAt = s.now()
	if intel.UsageType == "" {
		intel.UsageType = intel.InferUsageType()
	}
	intel.ASN = formatDisplayASN(intel.ASN)

	if opts.RadarMode != RadarSkip && s.radarService != nil && s.radarService.IsEnabled() && intel.ASN != "" {
		if radarPrefetchCh != nil && intel.ASN == radarPrefetchASN {
			if ratio := <-radarPrefetchCh; ratio != nil {
				intel.HumanRatio = ratio
			}
		} else if ratio := s.lookupRadar(ctx, intel.ASN, opts); ratio != nil {
			intel.HumanRatio = ratio
		}
	}

	if normalized := util.CanonicalIP(intel.IP); normalized != "" {
		intel.IP = normalized
	} else {
		intel.IP = ip
	}

	PopulateExitTraits(intel)

	if s.cache != nil {
		writeDeep := (shouldRunDeep || remoteSucceeded) && !l3QuotaBlocked && (!allowL3 || remoteSucceeded)
		s.setCache(ctx, ip, intel, writeDeep)
	}

	return intel, nil
}

func (s *IPIntelService) tryConsumeL3Quota(ctx context.Context) bool {
	s.l3QuotaMu.Lock()
	limit := s.l3DailyLimit
	s.l3QuotaMu.Unlock()
	if limit <= 0 {
		return true
	}

	day := s.now().UTC().Format("2006-01-02")

	if s.cache != nil {
		n, err := s.cache.IncrDailyCounter(ctx, "l3:daily", day, 48*time.Hour)
		if err == nil {
			if n > int64(limit) {
				s.warnL3QuotaOnce(day, int(n), limit)
				return false
			}
			return true
		}
		log.Printf("[IPIntel] L3 quota redis error, falling back to local counter: %v", err)
	}

	s.l3QuotaMu.Lock()
	defer s.l3QuotaMu.Unlock()
	if s.l3QuotaDay != day {
		s.l3QuotaDay = day
		s.l3QuotaUsed = 0
	}
	if s.l3QuotaUsed >= limit {
		if s.l3QuotaWarnDay != day {
			s.l3QuotaWarnDay = day
			log.Printf("[IPIntel] L3 daily quota reached (%d/%d) on %s, degrading to offline S5", s.l3QuotaUsed, limit, day)
		}
		return false
	}
	s.l3QuotaUsed++
	return true
}

func (s *IPIntelService) warnL3QuotaOnce(day string, current, limit int) {
	s.l3QuotaMu.Lock()
	defer s.l3QuotaMu.Unlock()
	if s.l3QuotaWarnDay != day {
		s.l3QuotaWarnDay = day
		log.Printf("[IPIntel] L3 daily quota reached (%d/%d) on %s, degrading to offline S5", current, limit, day)
	}
}

func (s *IPIntelService) effectiveRemoteTimeout() time.Duration {
	if s.remoteTimeout > 0 {
		return s.remoteTimeout
	}
	return defaultRemoteTimeout
}

func (s *IPIntelService) isRemoteCoolingDown(name string) bool {
	s.remoteHealthMu.Lock()
	defer s.remoteHealthMu.Unlock()
	st, ok := s.remoteHealth[name]
	if !ok || st.cooldownUntil.IsZero() {
		return false
	}
	return s.now().Before(st.cooldownUntil)
}

func (s *IPIntelService) recordRemoteSuccess(name string) {
	s.remoteHealthMu.Lock()
	defer s.remoteHealthMu.Unlock()
	if st, ok := s.remoteHealth[name]; ok {
		st.consecutiveFails = 0
		st.cooldownUntil = time.Time{}
	}
}

func (s *IPIntelService) recordRemoteFailure(name string, err error) {
	s.remoteHealthMu.Lock()
	defer s.remoteHealthMu.Unlock()
	if s.remoteHealth == nil {
		s.remoteHealth = make(map[string]*remoteSourceState)
	}
	st, ok := s.remoteHealth[name]
	if !ok {
		st = &remoteSourceState{}
		s.remoteHealth[name] = st
	}
	now := s.now()
	var statusErr *adapter.HTTPStatusError
	if errors.As(err, &statusErr) && (statusErr.StatusCode == 429 || statusErr.StatusCode == 403 || statusErr.StatusCode == 401 || statusErr.StatusCode == 402) {
		st.consecutiveFails = 0
		st.cooldownUntil = now.Add(remoteRateLimitCooldown)
		log.Printf("[IPIntel] %s entered %v cooldown after HTTP %d", name, remoteRateLimitCooldown, statusErr.StatusCode)
		return
	}
	st.consecutiveFails++
	if st.consecutiveFails >= remoteFailThreshold {
		st.consecutiveFails = 0
		st.cooldownUntil = now.Add(remoteFailureCooldown)
		log.Printf("[IPIntel] %s entered %v cooldown after %d consecutive failures", name, remoteFailureCooldown, remoteFailThreshold)
	}
}

func (s *IPIntelService) callRemote(ctx context.Context, r adapter.Adapter, ip string) (*model.IPIntel, error) {
	callCtx, cancel := context.WithTimeout(ctx, s.effectiveRemoteTimeout())
	defer cancel()
	intel, err := r.Lookup(callCtx, ip)
	if err == nil {
		s.recordRemoteSuccess(r.Name())
		return intel, nil
	}
	s.recordRemoteFailure(r.Name(), err)
	return nil, err
}

func (s *IPIntelService) lookupRemote(ctx context.Context, ip, preferSource string) (*model.IPIntel, bool) {
	remotes := s.registry.Remotes()

	if preferSource != "" {
		for _, r := range remotes {
			if r.Name() == preferSource {
				if s.isRemoteCoolingDown(r.Name()) {
					break
				}
				if !s.tryConsumeL3Quota(ctx) {
					return nil, true
				}
				intel, err := s.callRemote(ctx, r, ip)
				if err == nil {
					return intel, false
				}
				log.Printf("[IPIntel] Preferred source %s failed for %s: %v", preferSource, ip, err)
				break
			}
		}
	}

	for _, r := range remotes {
		if r.Name() == preferSource {
			continue
		}
		if s.isRemoteCoolingDown(r.Name()) {
			continue
		}

		if !s.tryConsumeL3Quota(ctx) {
			return nil, true
		}

		intel, err := s.callRemote(ctx, r, ip)
		if err == nil {
			return intel, false
		}
		log.Printf("[IPIntel] %s lookup failed for %s: %v", r.Name(), ip, err)
	}

	return nil, false
}

func (s *IPIntelService) lookupRemoteExcluding(ctx context.Context, ip, excludeSource string) (*model.IPIntel, bool) {
	remotes := s.registry.Remotes()

	for _, r := range remotes {
		if r.Name() == excludeSource {
			continue
		}
		if s.isRemoteCoolingDown(r.Name()) {
			continue
		}

		if !s.tryConsumeL3Quota(ctx) {
			return nil, true
		}

		intel, err := s.callRemote(ctx, r, ip)
		if err == nil {
			return intel, false
		}
		log.Printf("[IPIntel] %s lookup failed for %s: %v", r.Name(), ip, err)
	}

	return nil, false
}

func (s *IPIntelService) shouldBypassBasicCache(cached *model.IPIntel, opts LookupOptions) bool {
	if cached == nil || opts.LocalOnly || s.registry == nil || s.registry.RemoteCount() == 0 {
		return false
	}
	if cached.IsICloudPrivateRelay() {
		return false
	}
	return cached.NeedsDeepScan
}

func (s *IPIntelService) getCache(ctx context.Context, ip string, opts LookupOptions) (*model.IPIntel, bool) {
	if ctx != nil && ctx.Err() != nil {
		return nil, false
	}
	if opts.DeepScan {
		intel, err := s.cache.GetDeep(ctx, ip)
		if err != nil {
			log.Printf("[IPIntel] Cache get deep error for %s: %v", ip, err)
			return nil, false
		}
		return intel, intel != nil
	}

	if intel, err := s.cache.GetDeep(ctx, ip); err != nil {
		log.Printf("[IPIntel] Cache get deep error for %s: %v", ip, err)
	} else if intel != nil {
		return intel, true
	}

	intel, err := s.cache.GetBasic(ctx, ip)
	if err != nil {
		log.Printf("[IPIntel] Cache get basic error for %s: %v", ip, err)
		return nil, false
	}
	return intel, false
}

func (s *IPIntelService) setCache(ctx context.Context, ip string, intel *model.IPIntel, deep bool) {
	var err error

	if deep {
		err = s.cache.SetDeep(ctx, ip, intel)
	} else {
		err = s.cache.SetBasic(ctx, ip, intel)
	}

	if err != nil {
		log.Printf("[IPIntel] Cache set error for %s: %v", ip, err)
	}
}
