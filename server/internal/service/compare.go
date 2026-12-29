package service

import (
	"crypto/rand"
	"errors"
	"math/big"
	"net/netip"
	"net/url"
	"strings"
	"sync"
	"time"
	"unicode"

	"detect-radar/internal/i18n"
	"detect-radar/internal/model"
	"detect-radar/internal/util"
)

const (
	CompareSessionTTL         = 15 * time.Minute
	compareMaxEntries         = 4096
	compareCleanupInterval    = time.Minute
	compareCodeLength         = 8
	compareMaxTerminalUpdates = 8
	compareCodeAlphabet       = "abcdefghjkmnpqrstuvwxyz23456789"
	compareMTUAsymmetryMinGap = 20
)

var (
	ErrCompareNotFound    = errors.New("compare session not found or expired")
	ErrCompareUpdateLimit = errors.New("compare session update limit reached")
)

type CompareEndpoint struct {
	IP           string                   `json:"ip"`
	Country      string                   `json:"country,omitempty"`
	CountryName  string                   `json:"country_name,omitempty"`
	Region       string                   `json:"region,omitempty"`
	City         string                   `json:"city,omitempty"`
	ISP          string                   `json:"isp,omitempty"`
	Org          string                   `json:"org,omitempty"`
	ASN          string                   `json:"asn,omitempty"`
	UsageType    model.UsageType          `json:"usage_type"`
	UsageTypeRaw string                   `json:"usage_type_raw,omitempty"`
	IsHosting    bool                     `json:"is_hosting,omitempty"`
	IsMobile     bool                     `json:"is_mobile,omitempty"`
	HasProxy     bool                     `json:"has_proxy,omitempty"`
	Connection   *model.TCPConnectionInfo `json:"connection,omitempty"`
	ObservedAt   time.Time                `json:"observed_at"`
}

type CompareDiff struct {
	State          string `json:"state"`
	Reason         string `json:"reason"`
	SameIP         bool   `json:"same_ip"`
	SameRegion     bool   `json:"same_region"`
	SameASN        bool   `json:"same_asn"`
	MTUAsymmetry   bool   `json:"mtu_asymmetry,omitempty"`
	BrowserEstMTU  int    `json:"browser_est_mtu,omitempty"`
	TerminalEstMTU int    `json:"terminal_est_mtu,omitempty"`
}

type TerminalProxyInfo struct {
	Mode        string `json:"mode"`
	SystemHost  string `json:"system_host,omitempty"`
	PACHost     string `json:"pac_host,omitempty"`
	TUNActive   bool   `json:"tun_active,omitempty"`
	FakeIPDNS   bool   `json:"fake_ip_dns,omitempty"`
	EnvProxy    string `json:"env_proxy,omitempty"`
	NoProxySet  bool   `json:"no_proxy_set,omitempty"`
	CLIMismatch bool   `json:"cli_mismatch,omitempty"`
}

type AIProbeItem struct {
	ID         string `json:"id"`
	Group      string `json:"group"`
	Status     string `json:"status"`
	HTTPStatus int    `json:"http_status,omitempty"`
	LatencyMS  int    `json:"latency_ms,omitempty"`
	Detail     string `json:"detail,omitempty"`
}

type PlatformRegionItem struct {
	ID      string `json:"id"`
	Country string `json:"country,omitempty"`
	Status  string `json:"status"`
}

type TerminalDiagnostics struct {
	Source          string               `json:"source"`
	OS              string               `json:"os,omitempty"`
	Proxy           *TerminalProxyInfo   `json:"proxy,omitempty"`
	AIProbes        []AIProbeItem        `json:"ai_probes,omitempty"`
	PlatformRegions []PlatformRegionItem `json:"platform_regions,omitempty"`
	ObservedAt      time.Time            `json:"observed_at"`
}

type CompareSession struct {
	Code        string               `json:"code"`
	Lang        string               `json:"lang"`
	Status      string               `json:"status"`
	CreatedAt   time.Time            `json:"created_at"`
	ExpiresAt   time.Time            `json:"expires_at"`
	TTLSeconds  int                  `json:"ttl_seconds"`
	Browser     *CompareEndpoint     `json:"browser"`
	Terminal    *CompareEndpoint     `json:"terminal,omitempty"`
	Comparison  *CompareDiff         `json:"comparison,omitempty"`
	Diagnostics *TerminalDiagnostics `json:"diagnostics,omitempty"`
}

type compareSample struct {
	intel      *model.IPIntel
	conn       *model.TCPConnectionInfo
	observedAt time.Time
}

type compareRecord struct {
	code            string
	lang            string
	createdAt       time.Time
	expiresAt       time.Time
	browser         compareSample
	terminal        *compareSample
	diagnostics     *TerminalDiagnostics
	terminalUpdates int
}

type CompareService struct {
	mu         sync.RWMutex
	entries    map[string]*compareRecord
	ttl        time.Duration
	maxEntries int
	nowFunc    func() time.Time
	stopCh     chan struct{}
	closeOnce  sync.Once
}

func NewCompareService() *CompareService {
	s := &CompareService{
		entries:    make(map[string]*compareRecord),
		ttl:        CompareSessionTTL,
		maxEntries: compareMaxEntries,
		nowFunc:    time.Now,
		stopCh:     make(chan struct{}),
	}
	go s.cleanupLoop()
	return s
}

func (s *CompareService) Close() {
	s.closeOnce.Do(func() {
		close(s.stopCh)
	})
}

func (s *CompareService) now() time.Time {
	if s.nowFunc != nil {
		return s.nowFunc()
	}
	return time.Now()
}

func (s *CompareService) cleanupLoop() {
	ticker := time.NewTicker(compareCleanupInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ticker.C:
			s.evictExpired()
		case <-s.stopCh:
			return
		}
	}
}

func (s *CompareService) evictExpired() {
	now := s.now()
	s.mu.Lock()
	for k, rec := range s.entries {
		if !now.Before(rec.expiresAt) {
			delete(s.entries, k)
		}
	}
	s.mu.Unlock()
}

func IsValidCompareCode(code string) bool {
	if len(code) < 6 || len(code) > 16 {
		return false
	}
	for i := 0; i < len(code); i++ {
		c := code[i]
		isLower := c >= 'a' && c <= 'z'
		isDigit := c >= '0' && c <= '9'
		if !isLower && !isDigit {
			return false
		}
	}
	return true
}

func generateCompareCode() (string, error) {
	max := big.NewInt(int64(len(compareCodeAlphabet)))
	buf := make([]byte, compareCodeLength)
	for i := range buf {
		n, err := rand.Int(rand.Reader, max)
		if err != nil {
			return "", err
		}
		buf[i] = compareCodeAlphabet[n.Int64()]
	}
	return string(buf), nil
}

func normalizeCompareLang(lang string) string {
	return i18n.Match(lang)
}

func (s *CompareService) Create(browserIntel *model.IPIntel, browserConn *model.TCPConnectionInfo, lang string) (*CompareSession, error) {
	now := s.now()
	normLang := normalizeCompareLang(lang)

	s.mu.Lock()
	defer s.mu.Unlock()

	for k, rec := range s.entries {
		if !now.Before(rec.expiresAt) {
			delete(s.entries, k)
		}
	}
	for len(s.entries) >= s.maxEntries {
		var oldestKey string
		var oldestTime time.Time
		for k, rec := range s.entries {
			if oldestKey == "" || rec.createdAt.Before(oldestTime) {
				oldestKey = k
				oldestTime = rec.createdAt
			}
		}
		if oldestKey == "" {
			break
		}
		delete(s.entries, oldestKey)
	}

	var code string
	for attempt := 0; attempt < 8; attempt++ {
		candidate, err := generateCompareCode()
		if err != nil {
			return nil, err
		}
		if _, exists := s.entries[candidate]; !exists {
			code = candidate
			break
		}
	}
	if code == "" {
		return nil, errors.New("failed to allocate compare code")
	}

	var connCopy *model.TCPConnectionInfo
	if browserConn != nil {
		cp := *browserConn
		connCopy = &cp
	}

	rec := &compareRecord{
		code:      code,
		lang:      normLang,
		createdAt: now,
		expiresAt: now.Add(s.ttl),
		browser: compareSample{
			intel:      cloneIntel(browserIntel),
			conn:       connCopy,
			observedAt: now,
		},
	}
	s.entries[code] = rec
	return projectCompareSession(rec, normLang, now), nil
}

func (s *CompareService) Get(code, langOverride string) (*CompareSession, bool) {
	code = strings.ToLower(strings.TrimSpace(code))
	if !IsValidCompareCode(code) {
		return nil, false
	}
	now := s.now()

	s.mu.RLock()
	rec, ok := s.entries[code]
	if !ok || !now.Before(rec.expiresAt) {
		s.mu.RUnlock()
		return nil, false
	}
	lang := rec.lang
	if strings.TrimSpace(langOverride) != "" {
		lang = normalizeCompareLang(langOverride)
	}
	out := projectCompareSession(rec, lang, now)
	s.mu.RUnlock()
	return out, true
}

func (s *CompareService) RecordTerminal(code string, terminalIntel *model.IPIntel, terminalConn *model.TCPConnectionInfo, langOverride string) (*CompareSession, error) {
	return s.RecordTerminalWithDiagnostics(code, terminalIntel, terminalConn, nil, langOverride)
}

func (s *CompareService) RecordTerminalWithDiagnostics(code string, terminalIntel *model.IPIntel, terminalConn *model.TCPConnectionInfo, diag *TerminalDiagnostics, langOverride string) (*CompareSession, error) {
	code = strings.ToLower(strings.TrimSpace(code))
	if !IsValidCompareCode(code) {
		return nil, ErrCompareNotFound
	}
	now := s.now()
	cleanDiag := SanitizeTerminalDiagnostics(diag, now)

	s.mu.Lock()
	defer s.mu.Unlock()

	rec, ok := s.entries[code]
	if !ok || !now.Before(rec.expiresAt) {
		delete(s.entries, code)
		return nil, ErrCompareNotFound
	}
	if rec.terminalUpdates >= compareMaxTerminalUpdates {
		return nil, ErrCompareUpdateLimit
	}

	var connCopy *model.TCPConnectionInfo
	if terminalConn != nil {
		cp := *terminalConn
		connCopy = &cp
	}

	rec.terminal = &compareSample{
		intel:      cloneIntel(terminalIntel),
		conn:       connCopy,
		observedAt: now,
	}
	if cleanDiag != nil && len(cleanDiag.PlatformRegions) > 0 {
		exitCC := ""
		if terminalIntel != nil {
			exitCC = geoBucket(terminalIntel)
			if exitCC == "" {
				exitCC = strings.ToUpper(strings.TrimSpace(terminalIntel.Country))
			}
		}
		evaluatePlatformRegionStatuses(cleanDiag.PlatformRegions, exitCC)
	}
	rec.diagnostics = cleanDiag
	rec.terminalUpdates++

	lang := rec.lang
	if strings.TrimSpace(langOverride) != "" {
		lang = normalizeCompareLang(langOverride)
	}
	return projectCompareSession(rec, lang, now), nil
}

var allowedAIProbeGroup = map[string]string{
	"claude_code": "tool",
	"codex":       "tool",
	"antigravity": "tool",
	"claude_api":  "api",
	"gpt_api":     "api",
	"gemini_api":  "api",
}

var allowedPlatformRegionOrder = []string{"google", "apple", "cloudflare"}

func normalizeISO2(raw string) string {
	cc := strings.ToUpper(strings.TrimSpace(raw))
	if len(cc) != 2 || cc == "XX" || cc == "ZZ" || cc[0] < 'A' || cc[0] > 'Z' || cc[1] < 'A' || cc[1] > 'Z' {
		return ""
	}
	return cc
}

func evaluatePlatformRegionStatuses(items []PlatformRegionItem, exitCountry string) {
	exitCC := normalizeISO2(exitCountry)
	for i := range items {
		cc := normalizeISO2(items[i].Country)
		if cc == "" {
			items[i].Country = ""
			items[i].Status = "unavailable"
			continue
		}
		items[i].Country = cc
		if exitCC != "" && cc != exitCC {
			items[i].Status = "mismatch"
		} else {
			items[i].Status = "ok"
		}
	}
}

func SanitizeTerminalDiagnostics(in *TerminalDiagnostics, now time.Time) *TerminalDiagnostics {
	if in == nil {
		return nil
	}
	source := strings.ToLower(strings.TrimSpace(in.Source))
	switch source {
	case "script", "agent", "bar", "cli":
	default:
		source = "cli"
	}

	osName := strings.ToLower(strings.TrimSpace(in.OS))
	switch osName {
	case "macos", "linux", "windows":
	default:
		osName = ""
	}

	var proxy *TerminalProxyInfo
	if in.Proxy != nil {
		mode := strings.ToLower(strings.TrimSpace(in.Proxy.Mode))
		switch mode {
		case "direct", "system_proxy", "pac", "tun", "tun_and_proxy", "env_proxy", "unknown":
		default:
			mode = "unknown"
		}
		proxy = &TerminalProxyInfo{
			Mode:        mode,
			SystemHost:  sanitizeEndpointHost(in.Proxy.SystemHost, false),
			PACHost:     sanitizeEndpointHost(in.Proxy.PACHost, false),
			TUNActive:   in.Proxy.TUNActive,
			FakeIPDNS:   in.Proxy.FakeIPDNS,
			EnvProxy:    sanitizeEnvProxyValue(in.Proxy.EnvProxy),
			NoProxySet:  in.Proxy.NoProxySet,
			CLIMismatch: in.Proxy.CLIMismatch,
		}
	}

	var probes []AIProbeItem
	if len(in.AIProbes) > 0 {
		seen := make(map[string]struct{}, len(in.AIProbes))
		for _, item := range in.AIProbes {
			id := strings.ToLower(strings.TrimSpace(item.ID))
			group, ok := allowedAIProbeGroup[id]
			if !ok {
				continue
			}
			if _, dup := seen[id]; dup {
				continue
			}
			seen[id] = struct{}{}

			status := strings.ToLower(strings.TrimSpace(item.Status))
			switch status {
			case "available", "geo_blocked", "restricted", "tls_error", "timeout", "unreachable", "unknown":
			default:
				status = "unknown"
			}

			httpStatus := item.HTTPStatus
			if httpStatus < 0 || httpStatus > 599 {
				httpStatus = 0
			}
			latency := item.LatencyMS
			if latency < 0 {
				latency = 0
			}
			if latency > 30000 {
				latency = 30000
			}

			probes = append(probes, AIProbeItem{
				ID:         id,
				Group:      group,
				Status:     status,
				HTTPStatus: httpStatus,
				LatencyMS:  latency,
				Detail:     sanitizeShortText(item.Detail, 80),
			})
			if len(probes) >= len(allowedAIProbeGroup) {
				break
			}
		}
	}

	var regions []PlatformRegionItem
	if len(in.PlatformRegions) > 0 {
		byID := make(map[string]PlatformRegionItem, len(allowedPlatformRegionOrder))
		for _, item := range in.PlatformRegions {
			id := strings.ToLower(strings.TrimSpace(item.ID))
			switch id {
			case "google", "apple", "cloudflare":
			default:
				continue
			}
			if _, dup := byID[id]; dup {
				continue
			}
			cc := normalizeISO2(item.Country)
			status := "ok"
			if cc == "" {
				status = "unavailable"
			}
			byID[id] = PlatformRegionItem{
				ID:      id,
				Country: cc,
				Status:  status,
			}
		}
		for _, id := range allowedPlatformRegionOrder {
			if item, ok := byID[id]; ok {
				regions = append(regions, item)
			}
		}
	}

	if proxy == nil && len(probes) == 0 && len(regions) == 0 {
		return nil
	}

	return &TerminalDiagnostics{
		Source:          source,
		OS:              osName,
		Proxy:           proxy,
		AIProbes:        probes,
		PlatformRegions: regions,
		ObservedAt:      now,
	}
}

func cloneDiagnostics(in *TerminalDiagnostics) *TerminalDiagnostics {
	if in == nil {
		return nil
	}
	cp := *in
	if in.Proxy != nil {
		p := *in.Proxy
		cp.Proxy = &p
	}
	if len(in.AIProbes) > 0 {
		cp.AIProbes = make([]AIProbeItem, len(in.AIProbes))
		copy(cp.AIProbes, in.AIProbes)
	}
	if len(in.PlatformRegions) > 0 {
		cp.PlatformRegions = make([]PlatformRegionItem, len(in.PlatformRegions))
		copy(cp.PlatformRegions, in.PlatformRegions)
	}
	return &cp
}

func sanitizeEnvProxyValue(raw string) string {
	v := strings.TrimSpace(raw)
	if v == "" || strings.EqualFold(v, "unset") || strings.EqualFold(v, "none") {
		return ""
	}
	if strings.EqualFold(v, "set") {
		return "set"
	}
	return sanitizeEndpointHost(v, true)
}

func sanitizeEndpointHost(raw string, keepScheme bool) string {
	v := strings.TrimSpace(raw)
	if v == "" {
		return ""
	}
	candidate := v
	if !strings.Contains(candidate, "://") {
		candidate = "http://" + candidate
	}
	u, err := url.Parse(candidate)
	if err != nil || u.Host == "" {
		return ""
	}
	host := sanitizeShortText(u.Host, 64)
	if host == "" {
		return ""
	}
	if keepScheme {
		scheme := strings.ToLower(u.Scheme)
		switch scheme {
		case "http", "https", "socks5", "socks5h", "socks4":
			if strings.Contains(v, "://") {
				return scheme + "://" + host
			}
		}
	}
	return host
}

func sanitizeShortText(raw string, maxRunes int) string {
	var b strings.Builder
	count := 0
	for _, r := range strings.TrimSpace(raw) {
		if unicode.IsControl(r) || r == '<' || r == '>' {
			continue
		}
		b.WriteRune(r)
		count++
		if count >= maxRunes {
			break
		}
	}
	return strings.TrimSpace(b.String())
}

func projectCompareEndpoint(sample compareSample, lang string) *CompareEndpoint {
	if sample.intel == nil {
		return nil
	}
	projected := ProjectIPIntel(sample.intel, lang)
	ep := &CompareEndpoint{
		IP:           util.CanonicalIP(projected.IP),
		Country:      projected.Country,
		CountryName:  projected.CountryName,
		Region:       projected.Region,
		City:         projected.City,
		ISP:          projected.ISP,
		Org:          projected.Org,
		ASN:          formatDisplayASN(projected.ASN),
		UsageType:    projected.UsageType,
		UsageTypeRaw: projected.UsageTypeRaw,
		IsHosting:    projected.IsHosting,
		IsMobile:     projected.IsMobile,
		HasProxy:     projected.HasProxy(),
		ObservedAt:   sample.observedAt,
	}
	if sample.conn != nil {
		cp := *sample.conn
		ep.Connection = &cp
	}
	return ep
}

func projectCompareSession(rec *compareRecord, lang string, now time.Time) *CompareSession {
	ttl := int(rec.expiresAt.Sub(now).Seconds())
	if ttl < 0 {
		ttl = 0
	}
	sess := &CompareSession{
		Code:       rec.code,
		Lang:       lang,
		Status:     "waiting",
		CreatedAt:  rec.createdAt,
		ExpiresAt:  rec.expiresAt,
		TTLSeconds: ttl,
		Browser:    projectCompareEndpoint(rec.browser, lang),
	}
	if rec.terminal != nil {
		sess.Status = "completed"
		sess.Terminal = projectCompareEndpoint(*rec.terminal, lang)
		diff := EvaluateCompareDiff(rec.browser.intel, rec.browser.conn, rec.terminal.intel, rec.terminal.conn)
		sess.Comparison = &diff
	}
	if rec.diagnostics != nil {
		sess.Diagnostics = cloneDiagnostics(rec.diagnostics)
	}
	return sess
}

func EvaluateCompareDiff(browserIntel *model.IPIntel, browserConn *model.TCPConnectionInfo, terminalIntel *model.IPIntel, terminalConn *model.TCPConnectionInfo) CompareDiff {
	diff := CompareDiff{}
	if browserConn != nil && browserConn.EstMTU > 0 {
		diff.BrowserEstMTU = browserConn.EstMTU
	}
	if terminalConn != nil && terminalConn.EstMTU > 0 {
		diff.TerminalEstMTU = terminalConn.EstMTU
	}
	if browserConn != nil && terminalConn != nil &&
		browserConn.EstMTU > 0 && terminalConn.EstMTU > 0 &&
		!browserConn.MTUClamped && !terminalConn.MTUClamped {
		bLow := browserConn.EstMTU < pppoeEstMTU
		tLow := terminalConn.EstMTU < pppoeEstMTU
		gap := browserConn.EstMTU - terminalConn.EstMTU
		if gap < 0 {
			gap = -gap
		}
		if bLow != tLow && gap >= compareMTUAsymmetryMinGap {
			diff.MTUAsymmetry = true
		}
	}

	if browserIntel == nil || terminalIntel == nil {
		diff.State = "inconclusive"
		diff.Reason = "missing_endpoint"
		return diff
	}

	bIP := util.CanonicalIP(browserIntel.IP)
	tIP := util.CanonicalIP(terminalIntel.IP)
	bAddr, bErr := netip.ParseAddr(bIP)
	tAddr, tErr := netip.ParseAddr(tIP)

	if bErr == nil && tErr == nil {
		bAddr, tAddr = bAddr.Unmap(), tAddr.Unmap()
		if bAddr == tAddr {
			diff.State = "same_ip"
			diff.Reason = "exact_match"
			diff.SameIP = true
			diff.SameRegion = true
			diff.SameASN = true
			return diff
		}
	} else if bIP != "" && strings.EqualFold(bIP, tIP) {
		diff.State = "same_ip"
		diff.Reason = "exact_match"
		diff.SameIP = true
		diff.SameRegion = true
		diff.SameASN = true
		return diff
	}

	if browserIntel.UsageType == "private" || terminalIntel.UsageType == "private" || bErr != nil || tErr != nil {
		diff.State = "inconclusive"
		diff.Reason = "private_ip"
		return diff
	}

	bGeo := geoBucket(browserIntel)
	tGeo := geoBucket(terminalIntel)
	sameRegion := bGeo != "" && tGeo != "" && bGeo == tGeo
	diffRegion := bGeo != "" && tGeo != "" && bGeo != tGeo
	diff.SameRegion = sameRegion

	bASN := normalizeASN(browserIntel.ASN)
	tASN := normalizeASN(terminalIntel.ASN)
	sameASN := bASN != "" && tASN != "" && bASN == tASN
	diff.SameASN = sameASN

	bCarrier := canonicalCarrier(browserIntel)
	tCarrier := canonicalCarrier(terminalIntel)
	sameCarrier := bCarrier != "" && tCarrier != "" && bCarrier == tCarrier

	bProxy := isHostingOrProxyIntel(browserIntel)
	tProxy := isHostingOrProxyIntel(terminalIntel)

	if sameIPv6Prefix64Addr(bAddr, tAddr) {
		diff.State = "same_network"
		diff.Reason = "same_ipv6_prefix"
		diff.SameRegion = true
		diff.SameASN = true
		return diff
	}

	oppositeFamily := bAddr.Is6() != tAddr.Is6()
	if oppositeFamily && !diffRegion && (sameASN || (!bProxy && !tProxy && sameCarrier)) {
		diff.State = "same_network"
		diff.Reason = "dual_stack_same_network"
		return diff
	}

	if !oppositeFamily && sameRegion && sameASN {
		diff.State = "same_network"
		diff.Reason = "same_asn_different_ip"
		return diff
	}

	diff.State = "different_exit"
	switch {
	case bProxy && !tProxy:
		diff.Reason = "browser_proxy_terminal_direct"
	case !bProxy && tProxy:
		diff.Reason = "terminal_proxy_browser_direct"
	case diffRegion:
		diff.Reason = "different_region"
	default:
		diff.Reason = "different_network"
	}
	return diff
}
