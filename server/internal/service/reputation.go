package service

import (
	"context"
	"encoding/json"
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
	defaultReputationHTTPTimeout  = 3 * time.Second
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
	client    *http.Client
	torClient *http.Client

	torExits map[string]struct{}
	torMu    sync.RWMutex

	cache           sync.Map
	cacheCount      atomic.Int64
	cacheTTL        time.Duration
	maxCacheEntries int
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

var strongProxyPorts = map[int]string{
	1080:  "socks",
	4145:  "socks",
	9050:  "tor",
	9051:  "tor",
	1194:  "openvpn",
	51820: "wireguard",
}

var weakProxyPorts = map[int]string{
	3128: "http-proxy",
	8080: "http-proxy",
	8888: "http-proxy",
}

func NewReputationService(cfg config.ReputationConfig) *ReputationService {
	stopCtx, stopCancel := context.WithCancel(context.Background())
	s := &ReputationService{
		cfg:             cfg,
		client:          &http.Client{Timeout: defaultReputationHTTPTimeout},
		torClient:       &http.Client{Timeout: defaultReputationTorTimeout},
		torExits:        map[string]struct{}{},
		cacheTTL:        defaultReputationCacheTTL,
		maxCacheEntries: defaultReputationMaxCacheSize,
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
		OpenPorts:        []int{},
		ExposureTags:     []string{},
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
	cp.OpenPorts = append([]int{}, src.OpenPorts...)
	if cp.OpenPorts == nil {
		cp.OpenPorts = []int{}
	}
	cp.ExposureTags = append([]string{}, src.ExposureTags...)
	if cp.ExposureTags == nil {
		cp.ExposureTags = []string{}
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
	switch {
	case res.BlacklistHit || res.IsTorExit || res.OpenProxyPort:
		res.Level = "exposed"
	case len(res.OpenPorts) > 0 || len(res.ExposureTags) > 0:
		res.Level = "suspicious"
	default:
		res.Level = "clean"
	}
	res.Recommendation = reputationRecommendation(res)
}

func (s *ReputationService) Check(ctx context.Context, ip string) *model.ReputationResult {
	if !s.cfg.Enabled || net.ParseIP(ip) == nil {
		res := newEmptyReputationResult(ip)
		res.Recommendation = "信誉检测未启用或 IP 无效"
		return res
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
				snap.ExposureTags = append(snap.ExposureTags, "tor_exit")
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
		call.res.ExposureTags = append(call.res.ExposureTags, "tor_exit")
	}
	call.mu.Unlock()

	var (
		wg            sync.WaitGroup
		shodanOK      bool
		dnsblComplete bool
	)

	wg.Add(1)
	go func() {
		defer wg.Done()
		ports, tags, ok := s.checkShodan(bgCtx, ip)
		if !ok {
			return
		}
		shodanOK = true
		call.mu.Lock()
		defer call.mu.Unlock()
		call.res.CheckedSources = append(call.res.CheckedSources, "shodan")
		if ports != nil {
			call.res.OpenPorts = ports
		}
		for _, p := range ports {
			if label, isStrong := strongProxyPorts[p]; isStrong {
				call.res.OpenProxyPort = true
				call.res.ExposureTags = append(call.res.ExposureTags, fmt.Sprintf("open_proxy_port:%d(%s)", p, label))
				continue
			}
			if _, isWeak := weakProxyPorts[p]; isWeak {
				call.res.WeakProxyPort = true
			}
		}
		for _, t := range tags {
			lt := strings.ToLower(t)
			if lt == "vpn" || lt == "proxy" || lt == "tor" {
				call.res.ExposureTags = append(call.res.ExposureTags, "shodan_tag:"+lt)
			}
		}
	}()

	wg.Add(1)
	go func() {
		defer wg.Done()
		sources, pbl, complete := s.checkDNSBLWithStatus(bgCtx, ip)
		dnsblComplete = complete
		call.mu.Lock()
		defer call.mu.Unlock()
		if complete {
			call.res.CheckedSources = append(call.res.CheckedSources, "dnsbl")
		}
		if pbl {
			call.res.PBLListed = true
		}
		if len(sources) > 0 {
			call.res.BlacklistHit = true
			call.res.BlacklistSources = sources
			for _, z := range sources {
				call.res.ExposureTags = append(call.res.ExposureTags, "blacklist:"+z)
			}
		}
	}()

	wg.Wait()

	call.mu.Lock()
	final := cloneReputation(call.res)
	call.mu.Unlock()
	finalizeReputation(final)

	if shodanOK && dnsblComplete && baseCtx.Err() == nil {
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

func (s *ReputationService) checkShodan(ctx context.Context, ip string) (ports []int, tags []string, ok bool) {
	url := fmt.Sprintf("%s/%s", strings.TrimRight(s.cfg.ShodanBaseURL, "/"), ip)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, nil, false
	}
	resp, err := s.client.Do(req)
	if err != nil {
		return nil, nil, false
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusNotFound {
		return []int{}, nil, true
	}
	if resp.StatusCode != http.StatusOK {
		return nil, nil, false
	}

	var body struct {
		Ports []int    `json:"ports"`
		Tags  []string `json:"tags"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
		return nil, nil, false
	}
	return body.Ports, body.Tags, true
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

func (s *ReputationService) checkDNSBL(ctx context.Context, ip string) (sources []string, pbl bool) {
	sources, pbl, _ = s.checkDNSBLWithStatus(ctx, ip)
	return sources, pbl
}

func (s *ReputationService) checkDNSBLWithStatus(ctx context.Context, ip string) (sources []string, pbl bool, complete bool) {
	rev, ok := reverseIPv4(ip)
	if !ok {
		return nil, false, true
	}
	lookup := s.lookupHostFunc
	if lookup == nil {
		lookup = net.DefaultResolver.LookupHost
	}
	hits := make([]bool, len(dnsblZones))
	pblHits := make([]bool, len(dnsblZones))
	incomplete := make([]bool, len(dnsblZones))
	var wg sync.WaitGroup
	for i, zone := range dnsblZones {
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
				hits[idx] = true
			}
			if dnsblPBL(z, addrs) {
				pblHits[idx] = true
			}
		}(i, zone)
	}
	wg.Wait()
	complete = true
	for i, zone := range dnsblZones {
		if incomplete[i] {
			complete = false
		}
		if hits[i] {
			sources = append(sources, zone)
		}
		if pblHits[i] {
			pbl = true
		}
	}
	return sources, pbl, complete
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
		client = s.client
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

func dnsblHit(zone string, addrs []string) bool {
	for _, a := range addrs {
		if !strings.HasPrefix(a, "127.0.0.") {
			continue
		}
		if zone == "zen.spamhaus.org" {
			if _, isPBL := zenPBLCodes[a]; isPBL {
				continue
			}
		}
		return true
	}
	return false
}

func dnsblPBL(zone string, addrs []string) bool {
	if zone != "zen.spamhaus.org" {
		return false
	}
	for _, a := range addrs {
		if _, isPBL := zenPBLCodes[a]; isPBL {
			return true
		}
	}
	return false
}

func reputationRecommendation(r *model.ReputationResult) string {
	return ReputationRecommendation(r, "zh")
}

func ReputationRecommendation(r *model.ReputationResult, lang string) string {
	if r == nil {
		return ""
	}
	if len(r.CheckedSources) == 0 && r.Level == "clean" {
		if lang == "en" {
			return "Reputation check disabled or invalid IP"
		}
		return "信誉检测未启用或 IP 无效"
	}
	var parts []string
	if lang == "en" {
		if r.OpenProxyPort {
			parts = append(parts, "Open proxy port detected on this exit IP; close the port or switch exit IPs")
		}
		if r.BlacklistHit {
			noun := "blocklist"
			if len(r.BlacklistSources) > 1 {
				noun = "blocklists"
			}
			parts = append(parts, fmt.Sprintf("Exit IP listed on public %s (%s); consider switching exit IPs", noun, strings.Join(r.BlacklistSources, ", ")))
		}
		if r.IsTorExit {
			parts = append(parts, "Exit IP is a known Tor exit node")
		}
		if len(parts) == 0 {
			if len(r.OpenPorts) > 0 {
				return "Open service ports detected (server-like profile); residential IPs rarely expose public ports"
			}
			if len(r.ExposureTags) > 0 {
				return fmt.Sprintf("Public scan metadata flags this exit IP (%s)", strings.Join(r.ExposureTags, ", "))
			}
			return "No blocklist, open proxy port, or Tor exit exposure detected"
		}
		return strings.Join(parts, "; ")
	}
	if r.OpenProxyPort {
		parts = append(parts, "出口 IP 开放了代理端口，极易被识别为代理，建议更换出口或关闭端口")
	}
	if r.BlacklistHit {
		parts = append(parts, fmt.Sprintf("出口 IP 命中黑名单(%s)，建议更换 IP", strings.Join(r.BlacklistSources, ",")))
	}
	if r.IsTorExit {
		parts = append(parts, "出口 IP 是 Tor 出口节点，几乎必被风控拦截")
	}
	if len(parts) == 0 {
		if len(r.OpenPorts) > 0 {
			return "出口 IP 有开放服务端口（更像服务器），住宅 IP 通常无开放端口，注意此差异"
		}
		if len(r.ExposureTags) > 0 {
			return fmt.Sprintf("公开扫描库标记了该出口 IP 的暴露标签（%s）", strings.Join(r.ExposureTags, "、"))
		}
		return "出口 IP 信誉良好，未发现黑名单/代理端口/Tor 暴露"
	}
	return strings.Join(parts, "；")
}
