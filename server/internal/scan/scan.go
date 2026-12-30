package scan

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"time"

	"detect-radar/internal/ipintel"
	"detect-radar/internal/journal"
	"detect-radar/internal/model"
	"detect-radar/internal/netprobe"
	"detect-radar/internal/reputation"
	"detect-radar/internal/scoring"
	"detect-radar/internal/util"

	"github.com/google/uuid"
)

var ErrAmbiguousScan = errors.New("扫描标识对应多个扫描实例")

type ScanService struct {
	ipIntel     *ipintel.IPIntelService
	consistency *ConsistencyService
	reputation  *reputation.ReputationService
	rttCoords   netprobe.ServerCoords
	rttProbes   *netprobe.RTTProbeStore
	mu          sync.RWMutex
	store       map[string]storedScan
	latest      map[string]string
	journal     *journal.Journal
	ttl         time.Duration
	stop        chan struct{}
	done        chan struct{}
	closeOnce   sync.Once
}

type storedScan struct {
	resp      *model.ScanResponse
	createdAt time.Time
}

func NewScanService(ipIntel *ipintel.IPIntelService, consistency *ConsistencyService, reputation *reputation.ReputationService, rttLat, rttLon float64, journal *journal.Journal) *ScanService {
	s := &ScanService{
		ipIntel:     ipIntel,
		consistency: consistency,
		reputation:  reputation,
		rttCoords:   netprobe.ServerCoords{Lat: rttLat, Lon: rttLon},
		ttl:         30 * time.Minute,
		journal:     journal,
		store:       make(map[string]storedScan),
		latest:      make(map[string]string),
		stop:        make(chan struct{}),
		done:        make(chan struct{}),
	}
	go s.cleanup()
	return s
}

func (s *ScanService) SetRTTProbeStore(probes *netprobe.RTTProbeStore) {
	s.rttProbes = probes
}

func (s *ScanService) Analyze(ctx context.Context, req *model.ScanRequest, clientIP, httpVersion, tcpRTT, tcpRTTVar string, connMeta *netprobe.TCPConnMeta, ua string) (*model.ScanResponse, error) {
	start := time.Now()
	clientIP = util.CanonicalIP(clientIP)

	var (
		intel *model.IPIntel
		err   error
		rep   *model.ReputationResult
	)
	if util.IsPrivateIP(clientIP) {
		intel = &model.IPIntel{
			IP:        clientIP,
			Country:   "LOCAL",
			UsageType: model.UsageTypePrivate,
			Source:    "local",
			Tier:      "L1",
		}
	} else {
		var wg sync.WaitGroup
		if s.reputation != nil {
			wg.Add(1)
			go func() {
				defer wg.Done()
				repCtx, cancel := context.WithTimeout(ctx, 1500*time.Millisecond)
				defer cancel()
				rep = s.reputation.Check(repCtx, clientIP)
			}()
		}
		intel, err = s.ipIntel.Lookup(ctx, clientIP, ipintel.LookupOptions{RadarWait: 1000 * time.Millisecond})
		wg.Wait()
		if err != nil || intel == nil {
			intel = &model.IPIntel{IP: clientIP}
		}
	}

	scenario := scoring.NormalizeScenario(req.Scenario)
	resp := &model.ScanResponse{
		ScanID:   req.ScanID,
		Status:   "success",
		Scenario: scenario,
		ServerData: model.ScanServerData{
			ClientIP:    clientIP,
			IPIntel:     intel,
			HTTPVersion: httpVersion,
		},
		Analysis: EvaluateBaseAnalysis(req, clientIP, intel, s.consistency),
	}

	if rep != nil {
		resp.Analysis.Identity.BlacklistHits = reputation.NormalizeDNSBLHits(rep.BlacklistSources)
		resp.Analysis.Identity.IsTorExit = rep.IsTorExit
	}

	webrtcPA := resp.Analysis.Privacy
	ipv6PA := resp.Analysis.Privacy
	var privacyWG sync.WaitGroup
	privacyWG.Add(2)
	go func() {
		defer privacyWG.Done()
		s.refineWebRTCPrivacy(ctx, &webrtcPA, req.Leaks.WebRTC, clientIP, intel)
	}()
	go func() {
		defer privacyWG.Done()
		s.refineIPv6Privacy(ctx, &ipv6PA, req.Leaks.IPv6, intel)
	}()
	privacyWG.Wait()
	resp.Analysis.Privacy.WebRTC = webrtcPA.WebRTC
	resp.Analysis.Privacy.IPv6 = ipv6PA.IPv6
	resp.Analysis.Privacy.OverallStatus = PrivacyOverallStatus(resp.Analysis.Privacy)

	clientRTT := clientRTTData(req)
	var serverTCPMinMS float64
	effectiveMeta := connMeta
	if s.rttProbes != nil && clientRTT != nil && clientRTT.ProbeID != "" {
		if minMS, probeMeta, ok := s.rttProbes.ConsumeSnapshot(clientRTT.ProbeID); ok {
			serverTCPMinMS = minMS
			if probeMeta != nil {
				effectiveMeta = probeMeta
			}
		}
	}
	resp.Analysis.RTT = netprobe.DeriveRTTWithMeta(clientRTT, tcpRTT, tcpRTTVar, serverTCPMinMS, effectiveMeta, intel, s.rttCoords)
	resp.Grade, resp.Diagnosis = scoring.GradeForScenario(resp.Analysis, intel, scenario)
	resp.ProcessedAt = time.Now().UTC().Format(time.RFC3339)
	resp.ProcessingTimeMs = time.Since(start).Milliseconds()

	if _, err := s.persistScan(resp, ua); err != nil {
		return nil, err
	}
	return resp, nil
}

func (s *ScanService) persistScan(resp *model.ScanResponse, ua string) (string, error) {
	instanceID := uuid.NewString()
	if err := s.journal.ScanEvent(instanceID, resp, ua); err != nil {
		return "", err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.store[instanceID] = storedScan{resp: resp, createdAt: time.Now()}
	if resp.ScanID != "" {
		s.latest[resp.ScanID] = instanceID
	}
	return instanceID, nil
}

func (s *ScanService) Get(scanID string) (*model.ScanResponse, bool) {
	return s.GetWithScenario(scanID, "")
}

func (s *ScanService) GetWithScenario(scanID, rawScenario string) (*model.ScanResponse, bool) {
	s.mu.RLock()
	stored, ok := s.store[s.latest[scanID]]
	if !ok || time.Since(stored.createdAt) >= s.ttl {
		s.mu.RUnlock()
		return nil, false
	}
	base := stored.resp
	s.mu.RUnlock()
	return scoring.RegradeForScenario(base, rawScenario), true
}

func (s *ScanService) InstanceID(scanID string) (string, error) {
	if scanID == "" {
		return "", nil
	}
	if s.journal == nil {
		return "", journal.ErrStorageUnavailable
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	id, binding, err := s.journal.ResolveInstance(ctx, scanID)
	if err != nil {
		return "", fmt.Errorf("%w：查询扫描实例失败：%v", journal.ErrStorageUnavailable, err)
	}
	if binding == "ambiguous" {
		return "", ErrAmbiguousScan
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	stored, ok := s.store[id]
	if !ok || time.Since(stored.createdAt) >= s.ttl {
		return "", nil
	}
	return id, nil
}

func (s *ScanService) ResolveExitIntel(scanID string) (string, *model.IPIntel, error) {
	instanceID, err := s.InstanceID(scanID)
	if err != nil || instanceID == "" {
		return instanceID, nil, err
	}
	s.mu.RLock()
	stored, ok := s.store[instanceID]
	var exitIntel *model.IPIntel
	if ok && stored.resp != nil {
		exitIntel = stored.resp.ServerData.IPIntel.Clone()
	}
	s.mu.RUnlock()
	return instanceID, exitIntel, nil
}

func (s *ScanService) UpdateDNSObservation(instanceID, clientID string, result *model.DNSLeakResult) (*model.ScanResponse, error) {
	return s.updateDNSObservation(instanceID, clientID, result, false)
}

func (s *ScanService) RefreshDNSObservation(instanceID, clientID string, result *model.DNSLeakResult) (*model.ScanResponse, error) {
	return s.updateDNSObservation(instanceID, clientID, result, true)
}

func (s *ScanService) updateDNSObservation(instanceID, clientID string, result *model.DNSLeakResult, isUpdate bool) (*model.ScanResponse, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	stored, ok := s.store[instanceID]
	var updated *model.ScanResponse
	if ok && time.Since(stored.createdAt) < s.ttl && result.Assessment != nil {
		status := "unknown"
		switch result.Assessment.State {
		case "suspected":
			status = "danger"
		case "clear":
			status = "safe"
		case "unobserved":
			status = "blocked"
		}
		dns := model.PrivacyDNS{Status: status, Assessment: result.Assessment}
		if len(result.Assessment.SuspectIPs) > 0 {
			targetIP := util.CanonicalIP(result.Assessment.SuspectIPs[0])
			for _, resolver := range result.DNSServers {
				if util.CanonicalIP(resolver.IP) == targetIP {
					dns.Country, dns.ISP = resolver.Country, resolver.ISP
					break
				}
			}
		}
		updated = rescoreDNSStatus(stored.resp, dns)
	}
	var err error
	if isUpdate {
		err = s.journal.DNSUpdateEvent(instanceID, clientID, result, updated)
	} else {
		err = s.journal.DNSLeakEvent(instanceID, clientID, result, updated)
	}
	if err != nil {
		return nil, err
	}
	if updated != nil {
		stored.resp = updated
		s.store[instanceID] = stored
	}
	return updated, nil
}

func rescoreDNSStatus(previous *model.ScanResponse, dns model.PrivacyDNS) *model.ScanResponse {
	resp := *previous
	resp.Scenario = scoring.NormalizeScenario(previous.Scenario)
	resp.Analysis.Privacy.DNS = dns
	resp.Analysis.Privacy.OverallStatus = PrivacyOverallStatus(resp.Analysis.Privacy)
	resp.Grade, resp.Diagnosis = scoring.GradeForScenario(resp.Analysis, resp.ServerData.IPIntel, resp.Scenario)
	return &resp
}

func PrivacyOverallStatus(pv model.PrivacyAnalysis) string {
	switch {
	case pv.WebRTC.Status == "danger" || pv.DNS.Status == "danger" || pv.IPv6.Status == "danger":
		return "danger"
	case pv.WebRTC.Status == "warning":
		return "warning"
	default:
		return "safe"
	}
}

func (s *ScanService) cleanup() {
	defer close(s.done)
	ticker := time.NewTicker(5 * time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-s.stop:
			return
		case now := <-ticker.C:
			s.mu.Lock()
			for id, scan := range s.store {
				if now.Sub(scan.createdAt) >= s.ttl {
					delete(s.store, id)
					if s.latest[scan.resp.ScanID] == id {
						delete(s.latest, scan.resp.ScanID)
					}
				}
			}
			s.mu.Unlock()
		}
	}
}

func (s *ScanService) Close() error {
	s.closeOnce.Do(func() { close(s.stop) })
	<-s.done
	return nil
}
