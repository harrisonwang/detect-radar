package service

import (
	"context"
	"errors"
	"log"
	"strings"
	"sync"
	"time"

	"detect-radar/internal/adapter"
	"detect-radar/internal/cache"
	"detect-radar/internal/model"
	"detect-radar/internal/repository"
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
	registry        *adapter.Registry
	cache           ipIntelCache
	hostingDetector *HostingDetector
	radarService    *RadarService
	cnGeo           cnGeoLookup
	cnCal           cnGeoCalibrator
	rirRepo         rirLookup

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

func NewIPIntelService(registry *adapter.Registry, redisCache *cache.RedisCache, hostingDetector *HostingDetector, radarService *RadarService, cnGeo *adapter.IP2RegionCN) *IPIntelService {
	var intelCache ipIntelCache
	if redisCache != nil {
		intelCache = redisCache
	}
	var cnLookup cnGeoLookup
	if cnGeo != nil {
		cnLookup = cnGeo
	}
	return &IPIntelService{
		registry:        registry,
		cache:           intelCache,
		hostingDetector: hostingDetector,
		radarService:    radarService,
		cnGeo:           cnLookup,
		inflight:        make(map[string]*inflightLookup),
		remoteHealth:    make(map[string]*remoteSourceState),
		remoteTimeout:   defaultRemoteTimeout,
		nowFunc:         time.Now,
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

func (s *IPIntelService) SetRIRRepository(repo *repository.RIRRepository) {
	if repo == nil {
		s.rirRepo = nil
		return
	}
	s.rirRepo = repo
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
	DeepScan       bool
	LocalOnly      bool
	SkipNetworkDNS bool
	PreferSource   string
	RadarMode      RadarMode
	RadarWait      time.Duration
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
			if cp.IPOrigin == nil && s.rirRepo != nil && s.rirRepo.HasData() {
				if orig := ResolveIPOrigin(s.rirRepo, ip, cp, ipOriginMeta{
					cnGeoApplied: cp.Source == "ip2region-cn",
				}); orig != nil {
					cp.IPOrigin = orig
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
		}
	}

	intel.IP = ip
	if s.rirRepo != nil {
		intel.IPOrigin = ResolveIPOrigin(s.rirRepo, ip, intel, ipOriginMeta{
			cnGeoApplied: cnGeoApplied,
		})
	}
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
	} else if opts.LocalOnly && opts.SkipNetworkDNS {
		key = "localfast:" + mode + ":" + ip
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
	var intel *model.IPIntel
	var err error

	if s.registry.HasLocal() {
		intel, err = s.registry.Local().Lookup(ctx, ip)
		if err != nil {
			log.Printf("[IPIntel] L1 lookup failed for %s: %v", ip, err)
			intel = &model.IPIntel{IP: ip}
		}
	} else {
		intel = &model.IPIntel{IP: ip}
	}

	l1Country := NormalizeOriginCountry(intel.Country, intel.Region, intel.City)

	var asnStale bool
	var cloudProvider string
	if s.hostingDetector != nil {
		var (
			result *HostingResult
			err    error
		)
		if opts.SkipNetworkDNS {
			result, err = s.hostingDetector.DetectLocal(ip)
		} else {
			result, err = s.hostingDetector.Detect(ip)
		}
		if err == nil {
			localASN := intel.ASN
			cloudProvider = result.CloudProvider
			asnStale = applyHostingResult(intel, result)
			intel.Tier = appendTier(intel.Tier, "L2")
			if asnStale {
				log.Printf("[IPIntel] Local ASN db stale for %s: %s -> %s (BGP via Cymru)", ip, localASN, intel.ASN)
			}
		}
	}

	l1Region := intel.Region
	if l1Region == "" && intel.GeoEN != nil {
		l1Region = intel.GeoEN.Region
	}

	var cnGeo *adapter.CNGeoResult
	var cnCal *adapter.CNGeoCalibration
	cnConsumerISP := false
	if s.cnGeo != nil {
		if res, ok := s.cnGeo.Lookup(ip); ok {
			cnGeo = res
			applyCNGeo(intel, res)
			cnConsumerISP = res.IsConsumerISP() && !intel.IsHosting
		}
	}
	if s.cnCal != nil {
		if cal, ok := s.cnCal.Lookup(ip); ok {
			cnCal = cal
			applyCNCalibration(intel, cal, l1Region)
			if !intel.IsHosting && (cal.NetworkType == "mobile" || cal.NetworkType == "broadband" || cal.NetworkType == "education" || cal.NetworkType == "business") {
				cnConsumerISP = true
			}
		}
	}

	allowL3 := !opts.LocalOnly && s.registry.RemoteCount() > 0
	shouldDeepScan := opts.DeepScan

	if allowL3 && !shouldDeepScan && !cnConsumerISP && (asnStale || (intel.NeedsDeepScan && !intel.IsHosting && intel.UsageTypeRaw == "")) {
		log.Printf("[IPIntel] Auto deep scan triggered for %s (method=%s, asn_stale=%v)", ip, intel.DetectMethod, asnStale)
		shouldDeepScan = true
	}

	l3QuotaBlocked := false
	remoteSucceeded := false
	var (
		radarPrefetchASN string
		radarPrefetchCh  chan *float64
	)
	if opts.RadarMode == RadarDefault && s.radarService != nil && s.radarService.IsEnabled() {
		if formattedASN := formatDisplayASN(intel.ASN); formattedASN != "" && allowL3 && (shouldDeepScan || (intel.InferUsageType() == "unknown" && !intel.IsICloudPrivateRelay())) {
			radarPrefetchASN = formattedASN
			radarPrefetchCh = make(chan *float64, 1)
			go func(asn string) {
				radarPrefetchCh <- s.lookupRadar(ctx, asn, opts)
			}(radarPrefetchASN)
		}
	}
	var remoteGeoCountry string
	attemptedFirstL3 := allowL3 && shouldDeepScan
	firstRemoteSource := ""
	if attemptedFirstL3 {
		remoteIntel, blocked := s.lookupRemote(ctx, ip, opts.PreferSource)
		if blocked {
			l3QuotaBlocked = true
		}
		if remoteIntel != nil {
			remoteSucceeded = true
			firstRemoteSource = remoteIntel.Source
			remoteGeoCountry = NormalizeOriginCountry(remoteIntel.Country, remoteIntel.Region, remoteIntel.City)
			intel = s.merge(intel, remoteIntel)
			if cnGeo != nil {
				applyCNGeo(intel, cnGeo)
			}
			if cnCal != nil {
				applyCNCalibration(intel, cnCal, l1Region)
			}
		}
	}

	intel.FetchedAt = s.now()
	intel.UsageType = intel.InferUsageType()

	if allowL3 && !l3QuotaBlocked && intel.UsageType == "unknown" && !intel.IsICloudPrivateRelay() && s.registry.RemoteCount() > 1 && (!attemptedFirstL3 || firstRemoteSource != "") {
		secondIntel, blocked := s.lookupRemoteExcluding(ctx, ip, firstRemoteSource)
		if blocked {
			l3QuotaBlocked = true
		}
		if secondIntel != nil {
			remoteSucceeded = true
			if intel.ASN == "" && secondIntel.ASN != "" {
				intel.ASN = secondIntel.ASN
			}
			if intel.Org == "" && secondIntel.Org != "" {
				intel.Org = secondIntel.Org
			}
			if intel.ASNType == "" && secondIntel.ASNType != "" {
				intel.ASNType = secondIntel.ASNType
			}
			if intel.CompanyType == "" && secondIntel.CompanyType != "" {
				intel.CompanyType = secondIntel.CompanyType
			}
			if intel.ISPClass == "" && secondIntel.ISPClass != "" {
				intel.ISPClass = secondIntel.ISPClass
			}
			if secondIntel.IsVPN {
				intel.IsVPN = true
			}
			if secondIntel.IsProxy {
				intel.IsProxy = true
			}
			if secondIntel.IsTor {
				intel.IsTor = true
			}
			if secondIntel.IsResidentialProxy {
				intel.IsResidentialProxy = true
				intel.IsProxy = true
			}
			if intel.IsVPN || intel.IsProxy || intel.IsTor {
				intel.IsAnonymous = true
			}
			secondUsage := secondIntel.InferUsageType()
			if secondIntel.IsHosting || secondUsage == "hosting" {
				intel.IsHosting = true
				intel.UsageType = "hosting"
				intel.UsageTypeRaw = "hosting"
				intel.DetectMethod = intel.DetectMethod + "+confirmed"
				log.Printf("[IPIntel] Unknown confirmed as hosting by %s for %s", secondIntel.Source, ip)
			} else if secondUsage == "isp" {
				intel.UsageType = "isp"
				if secondIntel.UsageTypeRaw != "" {
					intel.UsageTypeRaw = secondIntel.UsageTypeRaw
				}
				if secondIntel.IsMobile {
					intel.IsMobile = true
				}
				intel.DetectMethod = intel.DetectMethod + "+confirmed"
				log.Printf("[IPIntel] Unknown confirmed as isp by %s for %s", secondIntel.Source, ip)
			}
			if intel.UsageType != "unknown" {
				intel.Confidence = 90
				if !strings.Contains(intel.Tier, "L3") {
					intel.Tier = appendTier(intel.Tier, "L3")
				}
			}
		}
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

	if s.rirRepo != nil {
		intel.IPOrigin = ResolveIPOrigin(s.rirRepo, intel.IP, intel, ipOriginMeta{
			cloudProvider:    cloudProvider,
			localGeoCountry:  l1Country,
			remoteGeoCountry: remoteGeoCountry,
			cnGeoApplied:     cnGeo != nil,
		})
	}

	PopulateExitTraits(intel)

	if s.cache != nil && !opts.SkipNetworkDNS {
		writeDeep := (shouldDeepScan || remoteSucceeded) && !l3QuotaBlocked && (!allowL3 || remoteSucceeded)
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
			log.Printf("[IPIntel] L3 daily quota reached (%d/%d) on %s, degrading to L1+L2", s.l3QuotaUsed, limit, day)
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
		log.Printf("[IPIntel] L3 daily quota reached (%d/%d) on %s, degrading to L1+L2", current, limit, day)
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
	return cached.NeedsDeepScan || cached.InferUsageType() == model.UsageTypeUnknown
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
