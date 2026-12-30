package ipintel

import (
	"context"
	"errors"
	"log"
	"time"

	"detect-radar/internal/adapter"
	"detect-radar/internal/model"
	"detect-radar/internal/util"
)

func (s *IPIntelService) enrichLocalAndCNGeo(ctx context.Context, ip string, intel *model.IPIntel) (*model.IPIntel, bool) {
	// Offline geographic stack: City MMDB -> CN authority (ip2region + cn-geo)
	// -> Overseas calibration (global-geo Geofeed + IPinfo Lite country arbitration).
	// Strictly geographic display & localized CN ISP labels; never sets usage.
	if s.registry != nil && s.registry.HasLocal() {
		if geoRes, err := s.registry.Local().Lookup(ctx, ip); err == nil && geoRes != nil {
			intel = geoRes
		} else if err != nil {
			log.Printf("[IPIntel] 本地地理库查询失败 IP=%s: %v", ip, err)
		}
	}

	baseRegion := intel.Region
	if baseRegion == "" && intel.GeoEN != nil {
		baseRegion = intel.GeoEN.Region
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
			applyCNCalibration(intel, cal, baseRegion)
			cnGeoApplied = true
		}
	}

	s.applyOverseasGeo(intel, ip)
	HealGreaterChinaTimezone(intel)
	return intel, cnGeoApplied
}

func (s *IPIntelService) lookupUncached(ctx context.Context, ip string, opts LookupOptions) (*model.IPIntel, error) {
	intel := &model.IPIntel{
		IP:        ip,
		UsageType: model.UsageTypeUnknown,
		Source:    "local",
		Tier:      "L1",
	}

	intel, cnGeoApplied := s.enrichLocalAndCNGeo(ctx, ip, intel)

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
		if formattedASN := util.FormatDisplayASN(intel.ASN); formattedASN != "" {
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
	intel.ASN = util.FormatDisplayASN(intel.ASN)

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
