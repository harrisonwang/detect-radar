package service

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"log"
	"net/netip"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"detect-radar/dnsassessment"
	"detect-radar/internal/config"
	"detect-radar/internal/model"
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
	case intel.HasProxy() || intel.IsRelay:
		exit.Type = "proxy"
	case intel.IsHosting || intel.InferUsageType() == "hosting":
		exit.Type = "hosting"
	case intel.IsMobile || intel.UsageTypeRaw == "mobile" || intel.UsageTypeRaw == "residential" || intel.InferUsageType() == "isp":
		exit.Type = "access"
	}
	return exit
}

func ecsPrefixIP(subnet string) string {
	p, err := netip.ParsePrefix(strings.TrimSpace(subnet))
	if err != nil {
		return ""
	}
	return p.Masked().Addr().String()
}

func (s *DNSService) RecordDNSQuery(testID, resolverIP string) error {
	return s.RecordDNSQueryWithECS(testID, resolverIP, "")
}

func (s *DNSService) RecordDNSQueryWithECS(testID, resolverIP, ecsSubnet string) error {
	value, ok := s.testCache.Load(testID)
	if !ok {
		return ErrDNSTestNotFound
	}
	state := value.(*dnsTestState)

	geo, hit := s.lookupGeoCache(resolverIP)
	var ecs *dnsassessment.ECSSubnet
	ecsIP := ""
	ecsHit := true
	if ecsSubnet != "" {
		ecsIP = ecsPrefixIP(ecsSubnet)
		ecs = &dnsassessment.ECSSubnet{Subnet: ecsSubnet}
		if ecsIP != "" {
			var ecsGeo geoInfo
			ecsGeo, ecsHit = s.lookupGeoCache(ecsIP)
			if ecsHit {
				ecs.Country = ecsGeo.Country
				ecs.ISP = ecsGeo.ISP
				ecs.ASN = ecsGeo.ASN
				ecs.NetworkType = ecsGeo.NetworkType
			}
		}
	}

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
		ECS:         ecs,
		QueriedAt:   time.Now().UTC().Format(time.RFC3339),
	})
	state.wakeLocked()
	state.mu.Unlock()

	if !hit {
		s.enqueueGeoPrefetch(resolverIP)
	}
	if ecsIP != "" && !ecsHit {
		s.enqueueGeoPrefetch(ecsIP)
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
					cp.Grade, cp.Diagnosis = gradeForScenario(cp.Analysis, cp.ServerData.IPIntel, target)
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
