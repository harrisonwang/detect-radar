package service

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"log"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"detect-radar/dnsassessment"
	"detect-radar/internal/config"
	"detect-radar/internal/model"
	"detect-radar/internal/util"
)

const (
	geoCacheMax                  = 20000
	geoCacheTTL                  = 1 * time.Hour
	maxDNSWaitDur                = 4 * time.Second
	maxDNSSettleDur              = 1500 * time.Millisecond
	maxDNSSettleCap              = 1200 * time.Millisecond
	maxDNSUniqueResolversPerTest = 64
	maxDNSRawQueriesPerTest      = 256
	dnsGeoWorkerCount            = 4
	dnsGeoQueueSize              = 256
	dnsGeoPrefetchTimeout        = 2 * time.Second
	dnsGeoHydrateTimeout         = 1500 * time.Millisecond
)

var ErrDNSTestNotFound = errors.New("DNS 测试不存在或已过期")

type DNSService struct {
	dnsCfg       config.DNSConfig
	ipIntel      *IPIntelService
	catalog      *NetworkCatalog
	journal      *Journal
	scan         *ScanService
	testCache    sync.Map
	geoCache     sync.Map
	geoCount     atomic.Int64
	geoQueue     chan string
	geoPending   sync.Map
	geoWorkersWG sync.WaitGroup
	stop         chan struct{}
	done         chan struct{}
	closeOnce    sync.Once
}

type dnsTestState struct {
	mu             sync.Mutex
	test           model.DNSLeakTest
	expired        bool
	journaledCount int
	notify         chan struct{}
}

func (s *dnsTestState) wakeLocked() {
	if s.notify != nil {
		close(s.notify)
		s.notify = make(chan struct{})
	}
}

type geoInfo struct {
	Country     string
	ISP         string
	ISPEN       string
	ASN         string
	NetworkType string
	CatalogVer  string
	CachedAt    time.Time
}

func NewDNSService(dnsCfg config.DNSConfig, ipIntel *IPIntelService, journal *Journal) *DNSService {
	s := &DNSService{
		dnsCfg:   dnsCfg,
		ipIntel:  ipIntel,
		journal:  journal,
		geoQueue: make(chan string, dnsGeoQueueSize),
		stop:     make(chan struct{}),
		done:     make(chan struct{}),
	}
	go s.cleanupExpiredTests()
	for i := 0; i < dnsGeoWorkerCount; i++ {
		s.geoWorkersWG.Add(1)
		go s.runGeoWorker()
	}
	return s
}

func (s *DNSService) Close() error {
	if s == nil || s.stop == nil {
		return nil
	}
	s.closeOnce.Do(func() { close(s.stop) })
	<-s.done
	s.geoWorkersWG.Wait()
	return nil
}

func (s *DNSService) runGeoWorker() {
	defer s.geoWorkersWG.Done()
	for {
		select {
		case <-s.stop:
			return
		case ip := <-s.geoQueue:
			ctx, cancel := context.WithTimeout(context.Background(), dnsGeoPrefetchTimeout)
			_, _ = s.getGeoInfoWithContext(ctx, ip)
			cancel()
			s.geoPending.Delete(ip)
		}
	}
}

func (s *DNSService) SetScanService(scan *ScanService) {
	s.scan = scan
}

func (s *DNSService) SetCatalog(cat *NetworkCatalog) {
	s.catalog = cat
}

func (s *DNSService) Catalog() *NetworkCatalog {
	if s != nil && s.catalog != nil {
		return s.catalog
	}
	return DefaultCatalog()
}

func (s *DNSService) CreateLeakTest(ctx context.Context, scanID string) (*model.DNSLeakTestResponse, error) {
	fullID := s.generateTestID()
	shortID := fullID[:8]
	testDomain := fmt.Sprintf("%s.%s", fullID, s.dnsCfg.Domain)
	now := time.Now()
	expiresAt := now.Add(s.dnsCfg.TTL)

	instanceID := ""
	expectedCountry := ""
	var exit *dnsassessment.Exit
	if s.scan != nil && scanID != "" {
		var err error
		instanceID, err = s.scan.InstanceID(scanID)
		if err != nil {
			return nil, err
		}
		s.scan.mu.RLock()
		if stored, ok := s.scan.store[instanceID]; ok && stored.resp.ServerData.IPIntel != nil {
			expectedCountry = geoBucket(stored.resp.ServerData.IPIntel)
			if expectedCountry == "" {
				expectedCountry = stored.resp.ServerData.IPIntel.Country
			}
			exit = dnsExit(stored.resp.ServerData.IPIntel)
		}
		s.scan.mu.RUnlock()
	}
	test := model.DNSLeakTest{
		TestID:          fullID,
		TestDomain:      testDomain,
		ScanID:          scanID,
		ScanInstanceID:  instanceID,
		ExpectedCountry: expectedCountry,
		Exit:            exit,
		ExpiresAt:       expiresAt.Unix(),
		CreatedAt:       now,
		DNSQueries:      []model.DNSQuery{},
	}
	if err := s.journal.DNSLifecycle("dns_started", instanceID, scanID, fmt.Sprintf("leak_dns_%s", shortID)); err != nil {
		return nil, fmt.Errorf("保存 DNS 测试开始事件失败：%w", err)
	}
	state := &dnsTestState{test: test, notify: make(chan struct{})}

	s.testCache.Store(fullID, state)
	s.testCache.Store(shortID, state)

	return &model.DNSLeakTestResponse{
		ID:         fmt.Sprintf("leak_dns_%s", shortID),
		TestDomain: testDomain,
		CreatedAt:  now.UTC().Format(time.RFC3339),
		ExpiresAt:  expiresAt.UTC().Format(time.RFC3339),
	}, nil
}

func dnsExit(intel *model.IPIntel) *dnsassessment.Exit {
	network := intel.ISP
	if strings.TrimSpace(network) == "" || strings.EqualFold(strings.TrimSpace(network), "unknown") {
		network = intel.Org
	}
	country := geoBucket(intel)
	if country == "" {
		country = intel.Country
	}
	exit := &dnsassessment.Exit{IP: intel.IP, Country: country, Network: network, ASN: formatDisplayASN(intel.ASN)}
	switch {
	case intel.IsVPN || intel.IsProxy || intel.IsTor:
		exit.Type = "proxy"
	case intel.IsHosting || intel.InferUsageType() == "hosting":
		exit.Type = "hosting"
	case intel.IsMobile || intel.UsageTypeRaw == "mobile" || intel.UsageTypeRaw == "residential" || intel.InferUsageType() == "isp":
		exit.Type = "access"
	}
	return exit
}

func (s *DNSService) RecordDNSQuery(testID, resolverIP string) error {
	value, ok := s.testCache.Load(testID)
	if !ok {
		return ErrDNSTestNotFound
	}
	state := value.(*dnsTestState)

	geo, hit := s.lookupGeoCache(resolverIP)
	state.mu.Lock()
	test := &state.test
	if state.expired || time.Now().After(test.CreatedAt.Add(s.dnsCfg.TTL)) {
		state.mu.Unlock()
		return ErrDNSTestNotFound
	}
	if len(test.DNSQueries) >= maxDNSRawQueriesPerTest {
		state.mu.Unlock()
		return nil
	}
	seenIP := false
	for _, q := range test.DNSQueries {
		if q.IP == resolverIP {
			seenIP = true
			break
		}
	}
	if !seenIP && uniqueResolverCount(test.DNSQueries) >= maxDNSUniqueResolversPerTest {
		state.mu.Unlock()
		return nil
	}
	test.DNSQueries = append(test.DNSQueries, model.DNSQuery{
		IP:          resolverIP,
		Country:     geo.Country,
		ISP:         geo.ISP,
		ASN:         geo.ASN,
		NetworkType: geo.NetworkType,
		QueriedAt:   time.Now().UTC().Format(time.RFC3339),
	})
	state.wakeLocked()
	state.mu.Unlock()

	if !hit {
		s.enqueueGeoPrefetch(resolverIP)
	}
	return nil
}

func uniqueResolverCount(queries []model.DNSQuery) int {
	if len(queries) == 0 {
		return 0
	}
	seen := make(map[string]struct{}, len(queries))
	for _, q := range queries {
		seen[q.IP] = struct{}{}
	}
	return len(seen)
}

func waitSignalOrDeadline(ctx context.Context, ch <-chan struct{}, deadline time.Time) (woken bool, timedOut bool, ctxErr error) {
	rem := time.Until(deadline)
	if rem <= 0 {
		return false, true, nil
	}
	timer := time.NewTimer(rem)
	defer timer.Stop()
	select {
	case <-ch:
		return true, false, nil
	case <-timer.C:
		return false, true, nil
	case <-ctx.Done():
		return false, false, ctx.Err()
	}
}

func (s *DNSService) GetLeakResult(ctx context.Context, testID string) (*model.DNSLeakResult, error) {
	result, _, err := s.WaitForLeakResult(ctx, testID, 0, 0, false, "")
	return result, err
}

func (s *DNSService) WaitForLeakResult(ctx context.Context, testID string, waitDur, settleDur time.Duration, includeScan bool, scenario string) (*model.DNSLeakResult, *model.ScanResponse, error) {
	value, ok := s.testCache.Load(testID)
	if !ok {
		return nil, nil, ErrDNSTestNotFound
	}
	state := value.(*dnsTestState)

	if waitDur < 0 {
		waitDur = 0
	}
	if waitDur > maxDNSWaitDur {
		waitDur = maxDNSWaitDur
	}
	if settleDur < 0 {
		settleDur = 0
	}
	if settleDur > maxDNSSettleDur {
		settleDur = maxDNSSettleDur
	}

	if waitDur > 0 {
		overallDeadline := time.Now().Add(waitDur)
		for {
			state.mu.Lock()
			test := &state.test
			if state.expired || time.Now().After(test.CreatedAt.Add(s.dnsCfg.TTL)) {
				state.mu.Unlock()
				return nil, nil, ErrDNSTestNotFound
			}
			if len(test.DNSQueries) > 0 {
				state.mu.Unlock()
				break
			}
			if state.notify == nil {
				state.notify = make(chan struct{})
			}
			ch := state.notify
			state.mu.Unlock()

			woken, timedOut, ctxErr := waitSignalOrDeadline(ctx, ch, overallDeadline)
			if ctxErr != nil {
				return nil, nil, ctxErr
			}
			if timedOut || !woken {
				break
			}
		}

		if settleDur > 0 {
			state.mu.Lock()
			test := &state.test
			if state.expired || time.Now().After(test.CreatedAt.Add(s.dnsCfg.TTL)) {
				state.mu.Unlock()
				return nil, nil, ErrDNSTestNotFound
			}
			hasQueries := len(test.DNSQueries) > 0
			lastCount := uniqueResolverCount(test.DNSQueries)
			if state.notify == nil {
				state.notify = make(chan struct{})
			}
			ch := state.notify
			state.mu.Unlock()

			if hasQueries {
				now := time.Now()
				maxSettleDeadline := now.Add(maxDNSSettleCap)
				if overallDeadline.Before(maxSettleDeadline) {
					maxSettleDeadline = overallDeadline
				}
				settleDeadline := now.Add(settleDur)
				if maxSettleDeadline.Before(settleDeadline) {
					settleDeadline = maxSettleDeadline
				}
				for time.Now().Before(settleDeadline) {
					woken, timedOut, ctxErr := waitSignalOrDeadline(ctx, ch, settleDeadline)
					if ctxErr != nil {
						return nil, nil, ctxErr
					}
					if timedOut || !woken {
						break
					}
					state.mu.Lock()
					if state.expired || time.Now().After(test.CreatedAt.Add(s.dnsCfg.TTL)) {
						state.mu.Unlock()
						return nil, nil, ErrDNSTestNotFound
					}
					curCount := uniqueResolverCount(test.DNSQueries)
					if state.notify == nil {
						state.notify = make(chan struct{})
					}
					ch = state.notify
					state.mu.Unlock()

					if curCount > lastCount {
						lastCount = curCount
						nextDeadline := time.Now().Add(settleDur)
						if maxSettleDeadline.Before(nextDeadline) {
							settleDeadline = maxSettleDeadline
						} else {
							settleDeadline = nextDeadline
						}
					}
				}
			}
		}
	}

	s.hydrateTestGeo(ctx, state)

	state.mu.Lock()
	test := &state.test
	if state.expired || time.Now().After(test.CreatedAt.Add(s.dnsCfg.TTL)) {
		state.mu.Unlock()
		return nil, nil, ErrDNSTestNotFound
	}
	result := s.analyzeLeakage(test)
	var updatedScan *model.ScanResponse
	if len(result.DNSServers) > 0 && (!test.Journaled || len(result.DNSServers) > state.journaledCount) {
		var err error
		updatedScan, err = s.persistObservationLocked(state, result)
		if err != nil {
			state.mu.Unlock()
			return nil, nil, fmt.Errorf("保存 DNS 观测结果失败：%w", err)
		}
	}
	scanID := test.ScanID
	state.mu.Unlock()

	var scanResp *model.ScanResponse
	if includeScan && s.scan != nil && scanID != "" {
		if latest, ok := s.scan.GetWithScenario(scanID, scenario); ok {
			scanResp = latest
		} else if updatedScan != nil {
			cp := *updatedScan
			if strings.TrimSpace(scenario) != "" {
				target := NormalizeScenario(scenario)
				if NormalizeScenario(cp.Scenario) != target {
					cp.Scenario = target
					cp.Score, cp.RiskLevel, cp.Diagnosis, cp.Dimensions = scoreForScenario(cp.Analysis, cp.ServerData.IPIntel, target)
				}
			}
			scanResp = &cp
		}
	}
	return result, scanResp, nil
}

func (s *DNSService) persistObservationLocked(state *dnsTestState, result *model.DNSLeakResult) (*model.ScanResponse, error) {
	test := &state.test
	var (
		updated *model.ScanResponse
		err     error
	)
	if !test.Journaled {
		if s.scan != nil {
			updated, err = s.scan.UpdateDNSObservation(test.ScanInstanceID, test.ScanID, result)
		} else {
			err = s.journal.DNSLeakEvent(test.ScanInstanceID, test.ScanID, result, nil)
		}
		if err != nil {
			return nil, err
		}
		test.Journaled = true
		state.journaledCount = len(result.DNSServers)
		return updated, nil
	}
	if len(result.DNSServers) <= state.journaledCount {
		return nil, nil
	}
	if s.scan != nil {
		updated, err = s.scan.RefreshDNSObservation(test.ScanInstanceID, test.ScanID, result)
	} else {
		err = s.journal.DNSUpdateEvent(test.ScanInstanceID, test.ScanID, result, nil)
	}
	if err != nil {
		return nil, err
	}
	state.journaledCount = len(result.DNSServers)
	return updated, nil
}

func (s *DNSService) analyzeLeakage(test *model.DNSLeakTest) *model.DNSLeakResult {
	result := &model.DNSLeakResult{
		ID:              fmt.Sprintf("leak_dns_%s", test.TestID[:8]),
		DNSServers:      []model.DNSQuery{},
		ActualCountries: []string{},
		ExpectedCountry: normalizeDNSCountry(test.ExpectedCountry),
	}

	if len(test.DNSQueries) == 0 {
		result.Level = "unknown"
		result.Assessment = &dnsassessment.Verdict{PolicyVersion: dnsassessment.PolicyVersion, State: "unobserved", Reason: "no-samples"}
		result.Recommendation = "无 DNS 结果"
		return result
	}

	unique := make(map[string]model.DNSQuery)
	for _, q := range test.DNSQueries {
		if existing, ok := unique[q.IP]; ok {
			if q.Country != "Unknown" && q.Country != "" && (existing.Country == "Unknown" || existing.Country == "") {
				unique[q.IP] = q
			}
			continue
		}
		unique[q.IP] = q
	}

	countries := make(map[string]int)
	for _, q := range unique {
		result.DNSServers = append(result.DNSServers, q)
		if country := normalizeDNSCountry(q.Country); country != "" {
			countries[country]++
		}
	}
	sort.Slice(result.DNSServers, func(i, j int) bool {
		return result.DNSServers[i].IP < result.DNSServers[j].IP
	})
	for c := range countries {
		result.ActualCountries = append(result.ActualCountries, c)
	}
	sort.Strings(result.ActualCountries)

	resolvers := make([]dnsassessment.Resolver, 0, len(result.DNSServers))
	for _, q := range result.DNSServers {
		resolvers = append(resolvers, dnsassessment.Resolver{
			IP: q.IP, Country: q.Country, ISP: q.ISP, ASN: q.ASN, NetworkType: q.NetworkType,
		})
	}
	eval := dnsassessment.EvaluateWithCatalog(dnsassessment.Input{
		Exit: test.Exit, Resolvers: resolvers, ObservedRounds: 1, TotalRounds: 1,
	}, s.Catalog(), "en")
	if len(eval.Resolvers) > 0 {
		byIP := make(map[string]dnsassessment.Resolver, len(eval.Resolvers))
		for _, nr := range eval.Resolvers {
			byIP[nr.IP] = nr
		}
		for i := range result.DNSServers {
			canonIP := util.CanonicalIP(result.DNSServers[i].IP)
			if nr, ok := byIP[canonIP]; ok {
				if nr.Country != "" {
					result.DNSServers[i].Country = nr.Country
				}
				if nr.ISP != "" {
					result.DNSServers[i].ISP = nr.ISP
				}
				if nr.ASN != "" {
					result.DNSServers[i].ASN = nr.ASN
				}
				if nr.NetworkType != "" {
					result.DNSServers[i].NetworkType = nr.NetworkType
				}
			}
		}
	}
	assessment := eval.Verdict
	result.Assessment = &assessment
	switch assessment.State {
	case "suspected":
		result.Level = "danger"
		result.Leaked = true
		result.Recommendation = "泄露"
	case "clear":
		result.Level = "safe"
		result.Recommendation = "未泄露"
	default:
		result.Level = "unknown"
		result.Recommendation = "无法判断"
	}

	return result
}

func (s *DNSService) catalogVersion() string {
	if cat := s.Catalog(); cat != nil {
		if snap := cat.Snapshot(); snap != nil {
			return snap.Version
		}
	}
	return ""
}

func dnsEntryName(nameEN, nameZH, lang string) string {
	if lang == "zh" {
		if nameZH != "" {
			return nameZH
		}
		return nameEN
	}
	if nameEN != "" {
		return nameEN
	}
	if !containsCJK(nameZH) {
		return nameZH
	}
	return ""
}

func (s *DNSService) ProjectLeakResult(res *model.DNSLeakResult, lang string) *model.DNSLeakResult {
	if res == nil {
		return nil
	}
	if lang != "en" {
		lang = "zh"
	}
	cat := s.Catalog()
	catVer := s.catalogVersion()
	cp := *res
	if len(res.DNSServers) > 0 {
		servers := make([]model.DNSQuery, len(res.DNSServers))
		copy(servers, res.DNSServers)
		for i := range servers {
			if cat != nil {
				if pub, ok := cat.LookupPublicDNSIP(util.CanonicalIP(servers[i].IP)); ok {
					servers[i].ISP = dnsEntryName(pub.NameEN, pub.NameZH, lang)
					servers[i].NetworkType = "public"
					continue
				}
				if alias, ok := cat.MatchAliasRow(servers[i].ISP); ok && alias.Role == "public_dns" {
					servers[i].ISP = dnsEntryName(alias.NameEN, alias.NameZH, lang)
					servers[i].NetworkType = "public"
					continue
				}
				if asnRow, ok := cat.LookupASNStr(servers[i].ASN); ok && asnRow.Role == "public_dns" {
					servers[i].ISP = dnsEntryName(asnRow.NameEN, asnRow.NameZH, lang)
					servers[i].NetworkType = "public"
					continue
				}
				if localized := cat.LocalizeNetwork(servers[i].ISP, servers[i].ASN, lang); localized != "" {
					servers[i].ISP = localized
					continue
				}
			}
			if lang == "en" {
				if cached, ok := s.geoCache.Load(servers[i].IP); ok {
					gi := cached.(geoInfo)
					fresh := gi.CachedAt.IsZero() || (time.Since(gi.CachedAt) < geoCacheTTL && gi.CatalogVer == catVer)
					if fresh && gi.ISPEN != "" && !containsCJK(gi.ISPEN) {
						servers[i].ISP = gi.ISPEN
						continue
					}
				}
				if mapped := ProjectISP(servers[i].ISP, "en"); mapped != "" {
					servers[i].ISP = mapped
					continue
				}
				if containsCJK(servers[i].ISP) {
					servers[i].ISP = ""
				}
			}
		}
		cp.DNSServers = servers
	}
	if cp.Assessment != nil {
		assessmentCopy := *cp.Assessment
		if len(cp.Assessment.Networks) > 0 {
			nets := make([]string, 0, len(cp.Assessment.Networks))
			for _, name := range cp.Assessment.Networks {
				if cat != nil {
					if localized := cat.LocalizeNetwork(name, "", lang); localized != "" {
						nets = append(nets, localized)
						continue
					}
				}
				if lang == "en" {
					if mapped := ProjectISP(name, "en"); mapped != "" {
						nets = append(nets, mapped)
						continue
					}
					if containsCJK(name) {
						continue
					}
				}
				nets = append(nets, name)
			}
			assessmentCopy.Networks = nets
		}
		cp.Assessment = &assessmentCopy
		if lang == "en" {
			switch cp.Assessment.State {
			case "unobserved":
				cp.Recommendation = "No DNS result"
			case "suspected":
				cp.Recommendation = "Leak detected"
			case "clear":
				cp.Recommendation = "No leak"
			default:
				cp.Recommendation = "Inconclusive"
			}
		}
	}
	return &cp
}

func normalizeDNSCountry(country string) string {
	country = strings.ToUpper(strings.TrimSpace(country))
	if len(country) != 2 || country == "ZZ" || country == "XX" ||
		country[0] < 'A' || country[0] > 'Z' || country[1] < 'A' || country[1] > 'Z' {
		return ""
	}
	return country
}

func (s *DNSService) lookupGeoCache(ip string) (geoInfo, bool) {
	catVer := s.catalogVersion()
	if cached, ok := s.geoCache.Load(ip); ok {
		gi := cached.(geoInfo)
		if gi.CachedAt.IsZero() || (time.Since(gi.CachedAt) < geoCacheTTL && gi.CatalogVer == catVer) {
			return gi, true
		}
	}
	return geoInfo{}, false
}

func (s *DNSService) enqueueGeoPrefetch(ip string) {
	if s == nil || s.geoQueue == nil {
		return
	}
	if _, loaded := s.geoPending.LoadOrStore(ip, struct{}{}); loaded {
		return
	}
	select {
	case s.geoQueue <- ip:
	default:
		s.geoPending.Delete(ip)
	}
}

func (s *DNSService) hydrateTestGeo(ctx context.Context, state *dnsTestState) {
	if s == nil || state == nil {
		return
	}
	baseCtx := ctx
	if baseCtx == nil {
		baseCtx = context.Background()
	}
	resolveCtx, cancel := context.WithTimeout(baseCtx, dnsGeoHydrateTimeout)
	defer cancel()

	for pass := 0; pass < 2; pass++ {
		state.mu.Lock()
		if state.expired {
			state.mu.Unlock()
			return
		}
		var missing []string
		seen := make(map[string]struct{})
		for _, q := range state.test.DNSQueries {
			if q.Country == "" && q.ISP == "" {
				if _, ok := seen[q.IP]; !ok {
					seen[q.IP] = struct{}{}
					missing = append(missing, q.IP)
				}
			}
		}
		state.mu.Unlock()

		if len(missing) == 0 {
			return
		}

		resolved := make(map[string]geoInfo, len(missing))
		var resolvedMu sync.Mutex
		var wg sync.WaitGroup
		sem := make(chan struct{}, 8)
		for _, ip := range missing {
			wg.Add(1)
			go func(targetIP string) {
				defer wg.Done()
				sem <- struct{}{}
				defer func() { <-sem }()
				if gi, ok := s.getGeoInfoWithContext(resolveCtx, targetIP); ok {
					resolvedMu.Lock()
					resolved[targetIP] = gi
					resolvedMu.Unlock()
				}
			}(ip)
		}
		wg.Wait()

		if len(resolved) == 0 {
			return
		}

		state.mu.Lock()
		if state.expired {
			state.mu.Unlock()
			return
		}
		for i := range state.test.DNSQueries {
			q := &state.test.DNSQueries[i]
			if q.Country == "" && q.ISP == "" {
				if gi, ok := resolved[q.IP]; ok {
					q.Country = gi.Country
					q.ISP = gi.ISP
					q.ASN = gi.ASN
					q.NetworkType = gi.NetworkType
				}
			}
		}
		state.mu.Unlock()
	}
}

func (s *DNSService) getGeoInfo(ip string) geoInfo {
	gi, _ := s.getGeoInfoWithContext(context.Background(), ip)
	return gi
}

func (s *DNSService) getGeoInfoWithContext(ctx context.Context, ip string) (geoInfo, bool) {
	if ctx == nil {
		ctx = context.Background()
	}
	if gi, ok := s.lookupGeoCache(ip); ok {
		return gi, true
	}

	catVer := s.catalogVersion()
	geo := geoInfo{Country: "Unknown", ISP: "Unknown", CatalogVer: catVer, CachedAt: time.Now()}
	lookupOK := s.ipIntel == nil
	if s.ipIntel != nil {
		intel, err := s.ipIntel.Lookup(ctx, ip, LookupOptions{LocalOnly: true, RadarMode: RadarSkip})
		if err == nil && intel != nil {
			lookupOK = true
			if bucket := geoBucket(intel); bucket != "" {
				geo.Country = bucket
			} else if intel.Country != "" {
				geo.Country = intel.Country
			}
			if intel.ISP != "" {
				geo.ISP = intel.ISP
			} else if intel.Org != "" {
				geo.ISP = intel.Org
			}
			enProj := ProjectIPIntel(intel, "en")
			if enProj != nil && enProj.ISP != "" {
				geo.ISPEN = enProj.ISP
			} else if enProj != nil && enProj.Org != "" && !containsCJK(enProj.Org) {
				geo.ISPEN = enProj.Org
			} else if mapped := ProjectISP(geo.ISP, "en"); mapped != "" {
				geo.ISPEN = mapped
			}
			geo.ASN = formatDisplayASN(intel.ASN)
			switch {
			case intel.IsHosting || intel.InferUsageType() == "hosting":
				geo.NetworkType = "hosting"
			case intel.IsMobile || intel.UsageTypeRaw == "residential" || intel.UsageTypeRaw == "mobile" || intel.InferUsageType() == "isp":
				geo.NetworkType = "access"
			}
		}
	}
	if cat := s.Catalog(); cat != nil {
		if pub, ok := cat.LookupPublicDNSIP(util.CanonicalIP(ip)); ok {
			geo.ISP = dnsEntryName(pub.NameEN, pub.NameZH, "zh")
			geo.ISPEN = dnsEntryName(pub.NameEN, pub.NameZH, "en")
			geo.NetworkType = "public"
		} else {
			if zhName := cat.LocalizeNetwork(geo.ISP, geo.ASN, "zh"); zhName != "" {
				geo.ISP = zhName
			}
			if enName := cat.LocalizeNetwork(geo.ISPEN, geo.ASN, "en"); enName != "" {
				geo.ISPEN = enName
			} else if containsCJK(geo.ISPEN) {
				geo.ISPEN = ""
			}
		}
	}

	if !lookupOK {
		return geo, false
	}

	if s.geoCount.Add(1) > geoCacheMax {
		s.geoCache.Range(func(k, _ any) bool { s.geoCache.Delete(k); return true })
		s.geoCount.Store(0)
	}
	s.geoCache.Store(ip, geo)
	return geo, true
}

func (s *DNSService) generateTestID() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func (s *DNSService) cleanupExpiredTests() {
	defer close(s.done)
	ticker := time.NewTicker(5 * time.Minute)
	defer ticker.Stop()
	for {
		select {
		case now := <-ticker.C:
			s.expireTests(now)
		case <-s.stop:
			return
		}
	}
}

func (s *DNSService) expireTests(now time.Time) {
	s.testCache.Range(func(key, value any) bool {
		state := value.(*dnsTestState)
		state.mu.Lock()
		test := &state.test
		if key != test.TestID || state.expired || !now.After(test.CreatedAt.Add(s.dnsCfg.TTL)) {
			state.mu.Unlock()
			return true
		}
		needsHydrate := false
		if !test.Journaled && len(test.DNSQueries) > 0 {
			for _, q := range test.DNSQueries {
				if q.Country == "" && q.ISP == "" {
					needsHydrate = true
					break
				}
			}
		}
		if needsHydrate {
			state.mu.Unlock()
			s.hydrateTestGeo(context.Background(), state)
			state.mu.Lock()
			test = &state.test
			if state.expired {
				state.mu.Unlock()
				return true
			}
		}
		if !test.Journaled && len(test.DNSQueries) > 0 {
			result := s.analyzeLeakage(test)
			if len(result.DNSServers) > 0 {
				if _, err := s.persistObservationLocked(state, result); err != nil {
					state.mu.Unlock()
					log.Printf("[DNS] 保存测试 %s 的到期观测失败，将重试：%v", test.TestID[:8], err)
					return true
				}
			}
		}
		if !test.Journaled {
			if err := s.journal.DNSLifecycle("dns_expired", test.ScanInstanceID, test.ScanID, fmt.Sprintf("leak_dns_%s", test.TestID[:8])); err != nil {
				state.mu.Unlock()
				log.Printf("[DNS] 保存测试 %s 的过期事件失败，将重试：%v", test.TestID[:8], err)
				return true
			}
		}
		state.expired = true
		if state.notify != nil {
			close(state.notify)
			state.notify = nil
		}
		testID := test.TestID
		state.mu.Unlock()
		s.testCache.CompareAndDelete(testID, state)
		s.testCache.CompareAndDelete(testID[:8], state)
		return true
	})
}
