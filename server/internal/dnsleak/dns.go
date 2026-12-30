package dnsleak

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
	"detect-radar/internal/ipintel"
	"detect-radar/internal/journal"
	"detect-radar/internal/model"
	"detect-radar/internal/netcatalog"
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

type ScanBridge interface {
	ResolveExitIntel(scanID string) (instanceID string, exitIntel *model.IPIntel, err error)
	GetWithScenario(scanID, rawScenario string) (*model.ScanResponse, bool)
	UpdateDNSObservation(instanceID, clientID string, result *model.DNSLeakResult) (*model.ScanResponse, error)
	RefreshDNSObservation(instanceID, clientID string, result *model.DNSLeakResult) (*model.ScanResponse, error)
}

type DNSService struct {
	dnsCfg       config.DNSConfig
	ipIntel      *ipintel.IPIntelService
	catalog      *netcatalog.NetworkCatalog
	journal      *journal.Journal
	scan         ScanBridge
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
	CachedAt    time.Time
}

func NewDNSService(dnsCfg config.DNSConfig, ipIntel *ipintel.IPIntelService, journal *journal.Journal) *DNSService {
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

func (s *DNSService) SetScanService(scan ScanBridge) {
	s.scan = scan
}

func (s *DNSService) SetCatalog(cat *netcatalog.NetworkCatalog) {
	s.catalog = cat
}

func (s *DNSService) Catalog() *netcatalog.NetworkCatalog {
	if s != nil && s.catalog != nil {
		return s.catalog
	}
	return netcatalog.DefaultCatalog()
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
	if scanID != "" && s.scan != nil {
		var (
			exitIntel *model.IPIntel
			err       error
		)
		instanceID, exitIntel, err = s.scan.ResolveExitIntel(scanID)
		if err != nil {
			return nil, err
		}
		if exitIntel != nil {
			expectedCountry = exitIntel.GeoBucket()
			if expectedCountry == "" {
				expectedCountry = exitIntel.Country
			}
			exit = DNSExit(exitIntel)
		}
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

func DNSExit(intel *model.IPIntel) *dnsassessment.Exit {
	network := intel.ISP
	if strings.TrimSpace(network) == "" || strings.EqualFold(strings.TrimSpace(network), "unknown") {
		network = intel.Org
	}
	country := intel.GeoBucket()
	if country == "" {
		country = intel.Country
	}
	exit := &dnsassessment.Exit{IP: intel.IP, Country: country, Network: network, ASN: util.FormatDisplayASN(intel.ASN)}
	switch {
	case intel.HasProxy() || intel.IsRelay:
		exit.Type = "proxy"
	case intel.IsHosting || intel.InferUsageType() == model.UsageTypeHosting:
		exit.Type = "hosting"
	case intel.IsAccessUsage():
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
