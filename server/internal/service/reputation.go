package service

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"detect-radar/internal/config"
	"detect-radar/internal/model"
)

const (
	defaultReputationCacheTTL     = time.Hour
	defaultReputationMaxCacheSize = 10000
	reputationCleanupInterval     = 15 * time.Minute
	defaultReputationTorTimeout   = 15 * time.Second
	defaultReputationFetchTimeout = 3 * time.Second
)

type reputationInflight struct {
	done   chan struct{}
	mu     sync.Mutex
	res    *model.ReputationResult
	result *model.ReputationResult
}

type ReputationService struct {
	cfg       config.ReputationConfig
	torClient *http.Client

	torExits map[string]struct{}
	torMu    sync.RWMutex

	cache           sync.Map
	cacheCount      atomic.Int64
	cacheTTL        time.Duration
	maxCacheEntries int
	dnsblZones      []string
	dnsblResolver   *net.Resolver
	lookupHostFunc  func(ctx context.Context, host string) ([]string, error)
	nowFunc         func() time.Time

	inflightMu sync.Mutex
	inflight   map[string]*reputationInflight

	stop       chan struct{}
	stopCtx    context.Context
	stopCancel context.CancelFunc
	closeOnce  sync.Once
}

type cachedReputation struct {
	result    *model.ReputationResult
	createdAt time.Time
}

var dnsblZones = []string{
	"zen.spamhaus.org",
	"bl.spamcop.net",
	"b.barracudacentral.org",
	"dnsbl.dronebl.org",
}

func resolveDNSBLZones(configured []string) []string {
	if len(configured) == 0 {
		return append([]string{}, dnsblZones...)
	}
	out := make([]string, 0, len(configured))
	for _, z := range configured {
		clean := strings.TrimSuffix(strings.TrimPrefix(strings.TrimSpace(z), "."), ".")
		if clean != "" {
			out = append(out, clean)
		}
	}
	if len(out) == 0 {
		return append([]string{}, dnsblZones...)
	}
	return out
}

func newDNSBLResolver(addr string) *net.Resolver {
	target := strings.TrimSpace(addr)
	if target == "" {
		return nil
	}
	if _, _, err := net.SplitHostPort(target); err != nil {
		target = net.JoinHostPort(target, "53")
	}
	dialer := &net.Dialer{Timeout: 2 * time.Second}
	return &net.Resolver{
		PreferGo: true,
		Dial: func(ctx context.Context, network, _ string) (net.Conn, error) {
			return dialer.DialContext(ctx, network, target)
		},
	}
}

func NewReputationService(cfg config.ReputationConfig) *ReputationService {
	stopCtx, stopCancel := context.WithCancel(context.Background())
	s := &ReputationService{
		cfg:             cfg,
		torClient:       &http.Client{Timeout: defaultReputationTorTimeout},
		torExits:        map[string]struct{}{},
		cacheTTL:        defaultReputationCacheTTL,
		maxCacheEntries: defaultReputationMaxCacheSize,
		dnsblZones:      resolveDNSBLZones(cfg.DNSBLZones),
		dnsblResolver:   newDNSBLResolver(cfg.DNSBLResolver),
		inflight:        make(map[string]*reputationInflight),
		stop:            make(chan struct{}),
		stopCtx:         stopCtx,
		stopCancel:      stopCancel,
	}
	if cfg.Enabled && cfg.TorListURL != "" {
		go s.refreshTorLoop()
	}
	go s.cleanupCacheLoop()
	return s
}

func (s *ReputationService) Close() {
	s.closeOnce.Do(func() {
		if s.stopCancel != nil {
			s.stopCancel()
		}
		if s.stop != nil {
			close(s.stop)
		}
	})
}

func (s *ReputationService) now() time.Time {
	if s.nowFunc != nil {
		return s.nowFunc()
	}
	return time.Now()
}

func (s *ReputationService) effectiveCacheTTL() time.Duration {
	if s.cacheTTL > 0 {
		return s.cacheTTL
	}
	return defaultReputationCacheTTL
}

func (s *ReputationService) effectiveMaxCacheEntries() int {
	if s.maxCacheEntries > 0 {
		return s.maxCacheEntries
	}
	return defaultReputationMaxCacheSize
}

func (s *ReputationService) cleanupCacheLoop() {
	ticker := time.NewTicker(reputationCleanupInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ticker.C:
			s.pruneCache(false)
		case <-s.stop:
			return
		}
	}
}

func (s *ReputationService) pruneCache(enforceLimit bool) {
	now := s.now()
	ttl := s.effectiveCacheTTL()
	var remaining int64
	s.cache.Range(func(k, v any) bool {
		c, ok := v.(cachedReputation)
		if !ok || now.Sub(c.createdAt) >= ttl {
			s.cache.Delete(k)
			return true
		}
		remaining++
		return true
	})
	limit := int64(s.effectiveMaxCacheEntries())
	if enforceLimit && remaining >= limit {
		toDrop := remaining - limit + 1
		s.cache.Range(func(k, _ any) bool {
			if toDrop <= 0 {
				return false
			}
			s.cache.Delete(k)
			remaining--
			toDrop--
			return true
		})
	}
	s.cacheCount.Store(remaining)
}

func (s *ReputationService) storeCache(ip string, res *model.ReputationResult) {
	if s.cacheCount.Load() >= int64(s.effectiveMaxCacheEntries()) {
		s.pruneCache(true)
	}
	if _, loaded := s.cache.Swap(ip, cachedReputation{result: res, createdAt: s.now()}); !loaded {
		s.cacheCount.Add(1)
	}
}

func newEmptyReputationResult(ip string) *model.ReputationResult {
	return &model.ReputationResult{
		IP:               ip,
		Level:            "clean",
		BlacklistSources: []string{},
		CheckedSources:   []string{},
	}
}

func cloneReputation(src *model.ReputationResult) *model.ReputationResult {
	if src == nil {
		return nil
	}
	cp := *src
	cp.BlacklistSources = append([]string{}, src.BlacklistSources...)
	if cp.BlacklistSources == nil {
		cp.BlacklistSources = []string{}
	}
	cp.CheckedSources = append([]string{}, src.CheckedSources...)
	if cp.CheckedSources == nil {
		cp.CheckedSources = []string{}
	}
	return &cp
}

func hasCheckedSource(sources []string, target string) bool {
	for _, s := range sources {
		if s == target {
			return true
		}
	}
	return false
}

func finalizeReputation(res *model.ReputationResult) {
	if res.BlacklistHit || res.IsTorExit {
		res.Level = "exposed"
	} else {
		res.Level = "clean"
	}
}

func (s *ReputationService) Check(ctx context.Context, ip string) *model.ReputationResult {
	if !s.cfg.Enabled || net.ParseIP(ip) == nil {
		return newEmptyReputationResult(ip)
	}

	if v, ok := s.cache.Load(ip); ok {
		c := v.(cachedReputation)
		if s.now().Sub(c.createdAt) < s.effectiveCacheTTL() {
			return cloneReputation(c.result)
		}
		if _, deleted := s.cache.LoadAndDelete(ip); deleted {
			s.cacheCount.Add(-1)
		}
	}

	s.inflightMu.Lock()
	if s.inflight == nil {
		s.inflight = make(map[string]*reputationInflight)
	}
	call, exists := s.inflight[ip]
	if !exists {
		call = &reputationInflight{
			done: make(chan struct{}),
			res:  newEmptyReputationResult(ip),
		}
		s.inflight[ip] = call
		go s.runCheck(ip, call)
	}
	s.inflightMu.Unlock()

	select {
	case <-call.done:
		return cloneReputation(call.result)
	case <-ctx.Done():
		call.mu.Lock()
		snap := cloneReputation(call.res)
		call.mu.Unlock()
		if !hasCheckedSource(snap.CheckedSources, "tor") {
			if s.isTorExit(ip) {
				snap.IsTorExit = true
			}
			snap.CheckedSources = append(snap.CheckedSources, "tor")
		}
		finalizeReputation(snap)
		return snap
	}
}

func (s *ReputationService) runCheck(ip string, call *reputationInflight) {
	baseCtx := s.stopCtx
	if baseCtx == nil {
		baseCtx = context.Background()
	}
	bgCtx, cancel := context.WithTimeout(baseCtx, defaultReputationFetchTimeout)
	defer cancel()

	isTor := s.isTorExit(ip)
	call.mu.Lock()
	call.res.CheckedSources = append(call.res.CheckedSources, "tor")
	if isTor {
		call.res.IsTorExit = true
	}
	call.mu.Unlock()

	sources, dnsblComplete := s.checkDNSBLWithCallback(bgCtx, ip, func(partialSources []string) {
		call.mu.Lock()
		call.res.BlacklistHit = true
		call.res.BlacklistSources = partialSources
		call.mu.Unlock()
	})
	call.mu.Lock()
	if dnsblComplete {
		call.res.CheckedSources = append(call.res.CheckedSources, "dnsbl")
	}
	if len(sources) > 0 {
		call.res.BlacklistHit = true
		call.res.BlacklistSources = sources
	}
	final := cloneReputation(call.res)
	call.mu.Unlock()
	finalizeReputation(final)

	if dnsblComplete && baseCtx.Err() == nil {
		s.storeCache(ip, cloneReputation(final))
	}

	call.result = final
	close(call.done)

	s.inflightMu.Lock()
	if cur, ok := s.inflight[ip]; ok && cur == call {
		delete(s.inflight, ip)
	}
	s.inflightMu.Unlock()
}

func isDNSBLIncompleteErr(ctx context.Context, err error) bool {
	if err == nil {
		return false
	}
	if ctx.Err() != nil || errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled) {
		return true
	}
	var dnsErr *net.DNSError
	if errors.As(err, &dnsErr) {
		return !dnsErr.IsNotFound
	}
	var netErr net.Error
	if errors.As(err, &netErr) && netErr.Timeout() {
		return true
	}
	return false
}

func (s *ReputationService) checkDNSBL(ctx context.Context, ip string) []string {
	sources, _ := s.checkDNSBLWithStatus(ctx, ip)
	return sources
}

func (s *ReputationService) effectiveDNSBLZones() []string {
	if len(s.dnsblZones) > 0 {
		return s.dnsblZones
	}
	return dnsblZones
}

func (s *ReputationService) checkDNSBLWithStatus(ctx context.Context, ip string) (sources []string, complete bool) {
	return s.checkDNSBLWithCallback(ctx, ip, nil)
}

func (s *ReputationService) checkDNSBLWithCallback(
	ctx context.Context,
	ip string,
	onHit func(orderedSources []string),
) (sources []string, complete bool) {
	rev, ok := reverseIPv4(ip)
	if !ok {
		return nil, true
	}
	lookup := s.lookupHostFunc
	if lookup == nil {
		if s.dnsblResolver != nil {
			lookup = s.dnsblResolver.LookupHost
		} else {
			lookup = net.DefaultResolver.LookupHost
		}
	}
	zones := s.effectiveDNSBLZones()
	hits := make([]bool, len(zones))
	incomplete := make([]bool, len(zones))
	var hitMu sync.Mutex
	var wg sync.WaitGroup
	for i, zone := range zones {
		if ctx.Err() != nil {
			incomplete[i] = true
			continue
		}
		wg.Add(1)
		go func(idx int, z string) {
			defer wg.Done()
			addrs, err := lookup(ctx, rev+"."+z)
			if err != nil {
				if isDNSBLIncompleteErr(ctx, err) {
					incomplete[idx] = true
				}
				return
			}
			if dnsblHit(z, addrs) {
				hitMu.Lock()
				hits[idx] = true
				var current []string
				if onHit != nil {
					for j, zz := range zones {
						if hits[j] {
							current = append(current, publicDNSBLSource(zz))
						}
					}
				}
				hitMu.Unlock()
				if onHit != nil {
					onHit(current)
				}
			}
		}(i, zone)
	}
	wg.Wait()
	complete = true
	for i, zone := range zones {
		if incomplete[i] {
			complete = false
		}
		if hits[i] {
			sources = append(sources, publicDNSBLSource(zone))
		}
	}
	return sources, complete
}

func (s *ReputationService) isTorExit(ip string) bool {
	s.torMu.RLock()
	defer s.torMu.RUnlock()
	_, ok := s.torExits[ip]
	return ok
}

func (s *ReputationService) refreshTorLoop() {
	s.refreshTorList()
	ticker := time.NewTicker(6 * time.Hour)
	defer ticker.Stop()
	for {
		select {
		case <-ticker.C:
			s.refreshTorList()
		case <-s.stop:
			return
		}
	}
}

func (s *ReputationService) refreshTorList() {
	client := s.torClient
	if client == nil {
		client = &http.Client{Timeout: defaultReputationTorTimeout}
	}
	resp, err := client.Get(s.cfg.TorListURL)
	if err != nil {
		log.Printf("[Reputation] Tor list fetch failed: %v", err)
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return
	}

	buf := make([]byte, 0, 1<<20)
	tmp := make([]byte, 32*1024)
	for {
		n, err := resp.Body.Read(tmp)
		if n > 0 {
			buf = append(buf, tmp[:n]...)
		}
		if err != nil {
			break
		}
	}

	exits := map[string]struct{}{}
	for _, line := range strings.Split(string(buf), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		if net.ParseIP(line) != nil {
			exits[line] = struct{}{}
		}
	}
	if len(exits) == 0 {
		return
	}

	s.torMu.Lock()
	s.torExits = exits
	s.torMu.Unlock()
	log.Printf("[Reputation] Loaded %d Tor exit nodes", len(exits))
}

func reverseIPv4(ip string) (string, bool) {
	p := net.ParseIP(ip)
	if p == nil {
		return "", false
	}
	p4 := p.To4()
	if p4 == nil {
		return "", false
	}
	return fmt.Sprintf("%d.%d.%d.%d", p4[3], p4[2], p4[1], p4[0]), true
}

var zenPBLCodes = map[string]struct{}{
	"127.0.0.10": {},
	"127.0.0.11": {},
}

func isSpamhausZenZone(zone string) bool {
	z := strings.ToLower(strings.TrimSuffix(strings.TrimSpace(zone), "."))
	return z == "zen.spamhaus.org" || strings.HasSuffix(z, ".zen.dq.spamhaus.net")
}

func publicDNSBLSource(zone string) string {
	z := strings.ToLower(strings.TrimSuffix(strings.TrimSpace(zone), "."))
	if strings.HasSuffix(z, ".zen.dq.spamhaus.net") {
		return "zen.spamhaus.org"
	}
	return z
}

func dnsblHit(zone string, addrs []string) bool {
	for _, a := range addrs {
		if !strings.HasPrefix(a, "127.0.0.") {
			continue
		}
		if isSpamhausZenZone(zone) {
			if _, isPBL := zenPBLCodes[a]; isPBL {
				continue
			}
		}
		return true
	}
	return false
}
