package compare

import (
	"errors"
	"testing"
	"time"

	"detect-radar/internal/model"
)

func TestCompareService_LifecycleAndExpiry(t *testing.T) {
	now := time.Date(2026, 11, 27, 12, 0, 0, 0, time.UTC)
	svc := NewCompareService()
	defer svc.Close()
	svc.nowFunc = func() time.Time { return now }

	browserIntel := &model.IPIntel{
		IP:          "45.83.220.11",
		Country:     "JP",
		CountryName: "日本",
		City:        "Tokyo",
		ASN:         "AS212238",
		Org:         "Datacamp",
		IsHosting:   true,
		UsageType:   "hosting",
	}
	browserConn := &model.TCPConnectionInfo{
		PeerMSS:        1340,
		EstMTU:         1380,
		ServerMTU:      1500,
		IPVersion:      4,
		Characteristic: model.ConnCharSuspectedTunneling,
	}

	sess, err := svc.Create(browserIntel, browserConn, "zh")
	if err != nil {
		t.Fatalf("Create failed: %v", err)
	}
	if !IsValidCompareCode(sess.Code) {
		t.Fatalf("invalid code generated: %q", sess.Code)
	}
	if sess.Status != "waiting" || sess.Terminal != nil || sess.Comparison != nil {
		t.Fatalf("unexpected initial session: %+v", sess)
	}
	if sess.TTLSeconds != int(CompareSessionTTL.Seconds()) {
		t.Fatalf("TTLSeconds = %d, want %d", sess.TTLSeconds, int(CompareSessionTTL.Seconds()))
	}

	terminalIntel := &model.IPIntel{
		IP:          "113.87.12.34",
		Country:     "CN",
		CountryName: "中国",
		Region:      "广东",
		City:        "深圳",
		ISP:         "中国电信",
		ASN:         "AS4134",
		UsageType:   "isp",
	}
	terminalConn := &model.TCPConnectionInfo{
		PeerMSS:   1452,
		EstMTU:    1492,
		ServerMTU: 1500,
		IPVersion: 4,
	}

	updated, err := svc.RecordTerminal(sess.Code, terminalIntel, terminalConn, "")
	if err != nil {
		t.Fatalf("RecordTerminal failed: %v", err)
	}
	if updated.Status != "completed" || updated.Terminal == nil || updated.Comparison == nil {
		t.Fatalf("expected completed session, got: %+v", updated)
	}
	if updated.Comparison.State != "different_exit" || updated.Comparison.Reason != "browser_proxy_terminal_direct" {
		t.Fatalf("unexpected diff: %+v", updated.Comparison)
	}
	if !updated.Comparison.MTUAsymmetry || updated.Comparison.BrowserEstMTU != 1380 || updated.Comparison.TerminalEstMTU != 1492 {
		t.Fatalf("expected MTU asymmetry 1380 vs 1492, got: %+v", updated.Comparison)
	}

	fetched, ok := svc.Get(sess.Code, "en")
	if !ok || fetched.Lang != "en" || fetched.Comparison == nil {
		t.Fatalf("Get(en) failed: ok=%v sess=%+v", ok, fetched)
	}

	now = now.Add(CompareSessionTTL + time.Second)
	if _, ok := svc.Get(sess.Code, ""); ok {
		t.Fatalf("expected expired session to return not found")
	}
	if _, err := svc.RecordTerminal(sess.Code, terminalIntel, terminalConn, ""); !errors.Is(err, ErrCompareNotFound) {
		t.Fatalf("expected ErrCompareNotFound after expiry, got %v", err)
	}
}

func TestCompareService_UpdateLimitAndCapacityEviction(t *testing.T) {
	now := time.Date(2026, 11, 27, 12, 0, 0, 0, time.UTC)
	svc := NewCompareService()
	defer svc.Close()
	svc.nowFunc = func() time.Time { return now }
	svc.maxEntries = 2

	intel := &model.IPIntel{IP: "8.8.8.8", Country: "US", ASN: "AS15169", UsageType: "hosting", IsHosting: true}
	s1, err := svc.Create(intel, nil, "zh")
	if err != nil {
		t.Fatal(err)
	}
	now = now.Add(time.Second)
	s2, err := svc.Create(intel, nil, "zh")
	if err != nil {
		t.Fatal(err)
	}
	now = now.Add(time.Second)
	s3, err := svc.Create(intel, nil, "zh")
	if err != nil {
		t.Fatal(err)
	}

	if _, ok := svc.Get(s1.Code, ""); ok {
		t.Fatalf("oldest session should be evicted when maxEntries reached")
	}
	if _, ok := svc.Get(s2.Code, ""); !ok {
		t.Fatalf("s2 should remain present")
	}
	if _, ok := svc.Get(s3.Code, ""); !ok {
		t.Fatalf("s3 should remain present")
	}

	for i := 0; i < compareMaxTerminalUpdates; i++ {
		if _, err := svc.RecordTerminal(s3.Code, intel, nil, ""); err != nil {
			t.Fatalf("update %d failed unexpectedly: %v", i, err)
		}
	}
	if _, err := svc.RecordTerminal(s3.Code, intel, nil, ""); !errors.Is(err, ErrCompareUpdateLimit) {
		t.Fatalf("expected ErrCompareUpdateLimit, got %v", err)
	}
}

func TestEvaluateCompareDiff_Scenarios(t *testing.T) {
	cases := []struct {
		name         string
		browser      *model.IPIntel
		browserConn  *model.TCPConnectionInfo
		terminal     *model.IPIntel
		terminalConn *model.TCPConnectionInfo
		wantState    model.CompareState
		wantReason   model.CompareReason
		wantMTUAsym  bool
	}{
		{
			name:       "exact same IP",
			browser:    &model.IPIntel{IP: "203.0.113.10", Country: "US", ASN: "AS7922", UsageType: "isp"},
			terminal:   &model.IPIntel{IP: "203.0.113.10", Country: "US", ASN: "AS7922", UsageType: "isp"},
			wantState:  "same_ip",
			wantReason: "exact_match",
		},
		{
			name:       "same IPv6 /64 prefix",
			browser:    &model.IPIntel{IP: "2001:db8:abcd:1234::10", Country: "US", ASN: "AS7922", UsageType: "isp"},
			terminal:   &model.IPIntel{IP: "2001:db8:abcd:1234::99", Country: "US", ASN: "AS7922", UsageType: "isp"},
			wantState:  "same_network",
			wantReason: "same_ipv6_prefix",
		},
		{
			name:       "dual stack same ASN and region",
			browser:    &model.IPIntel{IP: "73.162.1.1", Country: "US", ASN: "AS7922", UsageType: "isp"},
			terminal:   &model.IPIntel{IP: "2601:647:4000::1", Country: "US", ASN: "AS7922", UsageType: "isp"},
			wantState:  "same_network",
			wantReason: "dual_stack_same_network",
		},
		{
			name:       "same region and ASN different IPv4",
			browser:    &model.IPIntel{IP: "45.83.220.11", Country: "JP", ASN: "AS212238", IsHosting: true, UsageType: "hosting"},
			terminal:   &model.IPIntel{IP: "45.83.220.22", Country: "JP", ASN: "AS212238", IsHosting: true, UsageType: "hosting"},
			wantState:  "same_network",
			wantReason: "same_asn_different_ip",
		},
		{
			name:         "browser proxy terminal direct with MTU asymmetry",
			browser:      &model.IPIntel{IP: "45.83.220.11", Country: "JP", ASN: "AS212238", IsHosting: true, UsageType: "hosting"},
			browserConn:  &model.TCPConnectionInfo{EstMTU: 1380},
			terminal:     &model.IPIntel{IP: "113.87.12.34", Country: "CN", ASN: "AS4134", UsageType: "isp"},
			terminalConn: &model.TCPConnectionInfo{EstMTU: 1500},
			wantState:    "different_exit",
			wantReason:   "browser_proxy_terminal_direct",
			wantMTUAsym:  true,
		},
		{
			name:       "terminal proxy browser direct",
			browser:    &model.IPIntel{IP: "113.87.12.34", Country: "CN", ASN: "AS4134", UsageType: "isp"},
			terminal:   &model.IPIntel{IP: "45.83.220.11", Country: "JP", ASN: "AS212238", IsHosting: true, UsageType: "hosting"},
			wantState:  "different_exit",
			wantReason: "terminal_proxy_browser_direct",
		},
		{
			name:       "both hosting different region",
			browser:    &model.IPIntel{IP: "45.83.220.11", Country: "JP", ASN: "AS212238", IsHosting: true, UsageType: "hosting"},
			terminal:   &model.IPIntel{IP: "34.92.1.1", Country: "HK", ASN: "AS396982", IsHosting: true, UsageType: "hosting"},
			wantState:  "different_exit",
			wantReason: "different_region",
		},
		{
			name:         "clamped MTU suppresses asymmetry",
			browser:      &model.IPIntel{IP: "45.83.220.11", Country: "JP", ASN: "AS212238", IsHosting: true, UsageType: "hosting"},
			browserConn:  &model.TCPConnectionInfo{EstMTU: 1460, MTUClamped: true},
			terminal:     &model.IPIntel{IP: "113.87.12.34", Country: "CN", ASN: "AS4134", UsageType: "isp"},
			terminalConn: &model.TCPConnectionInfo{EstMTU: 1500},
			wantState:    "different_exit",
			wantReason:   "browser_proxy_terminal_direct",
			wantMTUAsym:  false,
		},
		{
			name:       "private IP inconclusive",
			browser:    &model.IPIntel{IP: "192.168.1.10", Country: "LOCAL", UsageType: "private"},
			terminal:   &model.IPIntel{IP: "113.87.12.34", Country: "CN", ASN: "AS4134", UsageType: "isp"},
			wantState:  "inconclusive",
			wantReason: "private_ip",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := EvaluateCompareDiff(tc.browser, tc.browserConn, tc.terminal, tc.terminalConn)
			if got.State != tc.wantState || got.Reason != tc.wantReason || got.MTUAsymmetry != tc.wantMTUAsym {
				t.Fatalf("got %+v, want state=%q reason=%q mtuAsym=%v", got, tc.wantState, tc.wantReason, tc.wantMTUAsym)
			}
		})
	}
}

func TestSanitizeTerminalDiagnostics(t *testing.T) {
	now := time.Date(2026, 12, 3, 1, 0, 0, 0, time.UTC)
	in := &TerminalDiagnostics{
		Source: "bar",
		OS:     "macos",
		Proxy: &TerminalProxyInfo{
			Mode:        "tun_and_proxy",
			SystemHost:  "http://user:secret@127.0.0.1:7890/path?token=1",
			PACHost:     "https://alice:pw@127.0.0.1:9090/proxy.pac?k=v",
			TUNActive:   true,
			FakeIPDNS:   true,
			EnvProxy:    "socks5://user:pw@127.0.0.1:1080/foo",
			CLIMismatch: false,
		},
		AIProbes: []AIProbeItem{
			{ID: "claude_code", Group: "api", Status: "available", HTTPStatus: 401, LatencyMS: 186, Detail: "HTTP 401 <script>"},
			{ID: "claude_code", Status: "restricted"},
			{ID: "unknown_site", Status: "available"},
			{ID: "gpt_api", Status: "restricted", HTTPStatus: 403, LatencyMS: 999999},
			{ID: "gemini_api", Status: "invalid_status", HTTPStatus: -5, LatencyMS: -10},
		},
	}

	got := SanitizeTerminalDiagnostics(in, now)
	if got == nil {
		t.Fatal("expected sanitized diagnostics")
	}
	if got.Source != "bar" || got.OS != "macos" {
		t.Fatalf("unexpected source/os: %+v", got)
	}
	if got.Proxy == nil || got.Proxy.SystemHost != "127.0.0.1:7890" || got.Proxy.PACHost != "127.0.0.1:9090" {
		t.Fatalf("proxy host sanitization failed: %+v", got.Proxy)
	}
	if got.Proxy.EnvProxy != "socks5://127.0.0.1:1080" {
		t.Fatalf("env proxy sanitization failed: %q", got.Proxy.EnvProxy)
	}
	if len(got.AIProbes) != 3 {
		t.Fatalf("len(AIProbes) = %d, want 3: %+v", len(got.AIProbes), got.AIProbes)
	}
	if got.AIProbes[0].Group != "tool" || got.AIProbes[0].Detail != "HTTP 401 script" {
		t.Fatalf("first probe sanitized incorrectly: %+v", got.AIProbes[0])
	}
	if got.AIProbes[1].LatencyMS != 30000 || got.AIProbes[1].Group != "api" {
		t.Fatalf("second probe clamping failed: %+v", got.AIProbes[1])
	}
	if got.AIProbes[2].Status != "unknown" || got.AIProbes[2].HTTPStatus != 0 || got.AIProbes[2].LatencyMS != 0 {
		t.Fatalf("third probe fallback failed: %+v", got.AIProbes[2])
	}
}

func TestCompareService_BasicRescanClearsStaleDiagnostics(t *testing.T) {
	now := time.Date(2026, 12, 3, 2, 0, 0, 0, time.UTC)
	svc := NewCompareService()
	defer svc.Close()
	svc.nowFunc = func() time.Time { return now }

	intel := &model.IPIntel{IP: "8.8.8.8", Country: "US", ASN: "AS15169", UsageType: "hosting", IsHosting: true}
	sess, err := svc.Create(intel, nil, "zh")
	if err != nil {
		t.Fatal(err)
	}
	withDiag, err := svc.RecordTerminalWithDiagnostics(sess.Code, intel, nil, &TerminalDiagnostics{
		Source:   "script",
		AIProbes: []AIProbeItem{{ID: "claude_code", Status: "available", HTTPStatus: 401, LatencyMS: 120}},
	}, "")
	if err != nil {
		t.Fatal(err)
	}
	if withDiag.Diagnostics == nil {
		t.Fatalf("expected diagnostics to be recorded")
	}
	cleared, err := svc.RecordTerminal(sess.Code, intel, nil, "")
	if err != nil {
		t.Fatal(err)
	}
	if cleared.Diagnostics != nil {
		t.Fatalf("expected basic RecordTerminal to clear stale diagnostics, got %+v", cleared.Diagnostics)
	}
}
