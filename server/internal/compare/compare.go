package compare

import (
	"crypto/rand"
	"errors"
	"math/big"
	"strings"
	"sync"
	"time"

	"detect-radar/internal/i18n"
	"detect-radar/internal/model"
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
	State          model.CompareState  `json:"state"`
	Reason         model.CompareReason `json:"reason"`
	SameIP         bool                `json:"same_ip"`
	SameRegion     bool                `json:"same_region"`
	SameASN        bool                `json:"same_asn"`
	MTUAsymmetry   bool                `json:"mtu_asymmetry,omitempty"`
	BrowserEstMTU  int                 `json:"browser_est_mtu,omitempty"`
	TerminalEstMTU int                 `json:"terminal_est_mtu,omitempty"`
}

type TerminalProxyInfo struct {
	Mode        model.ProxyMode `json:"mode"`
	SystemHost  string          `json:"system_host,omitempty"`
	PACHost     string          `json:"pac_host,omitempty"`
	TUNActive   bool            `json:"tun_active,omitempty"`
	FakeIPDNS   bool            `json:"fake_ip_dns,omitempty"`
	EnvProxy    string          `json:"env_proxy,omitempty"`
	NoProxySet  bool            `json:"no_proxy_set,omitempty"`
	CLIMismatch bool            `json:"cli_mismatch,omitempty"`
}

type AIProbeItem struct {
	ID         model.AIProbeID     `json:"id"`
	Group      string              `json:"group"`
	Status     model.AIProbeStatus `json:"status"`
	HTTPStatus int                 `json:"http_status,omitempty"`
	LatencyMS  int                 `json:"latency_ms,omitempty"`
	Detail     string              `json:"detail,omitempty"`
}

type PlatformRegionItem struct {
	ID      model.PlatformRegionID     `json:"id"`
	Country string                     `json:"country,omitempty"`
	Status  model.PlatformRegionStatus `json:"status"`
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
			intel:      browserIntel.Clone(),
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
		intel:      terminalIntel.Clone(),
		conn:       connCopy,
		observedAt: now,
	}
	if cleanDiag != nil && len(cleanDiag.PlatformRegions) > 0 {
		exitCC := ""
		if terminalIntel != nil {
			exitCC = terminalIntel.GeoBucket()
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
