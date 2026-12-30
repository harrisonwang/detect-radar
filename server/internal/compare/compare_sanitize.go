package compare

import (
	"net/url"
	"strings"
	"time"
	"unicode"
)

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
	proxy := sanitizeProxyInfo(in.Proxy)
	probes := sanitizeAIProbes(in.AIProbes)
	regions := sanitizePlatformRegions(in.PlatformRegions)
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

func sanitizeProxyInfo(in *TerminalProxyInfo) *TerminalProxyInfo {
	if in == nil {
		return nil
	}
	mode := strings.ToLower(strings.TrimSpace(in.Mode))
	switch mode {
	case "direct", "system_proxy", "pac", "tun", "tun_and_proxy", "env_proxy", "unknown":
	default:
		mode = "unknown"
	}
	return &TerminalProxyInfo{
		Mode:        mode,
		SystemHost:  sanitizeEndpointHost(in.SystemHost, false),
		PACHost:     sanitizeEndpointHost(in.PACHost, false),
		TUNActive:   in.TUNActive,
		FakeIPDNS:   in.FakeIPDNS,
		EnvProxy:    sanitizeEnvProxyValue(in.EnvProxy),
		NoProxySet:  in.NoProxySet,
		CLIMismatch: in.CLIMismatch,
	}
}

func sanitizeAIProbes(items []AIProbeItem) []AIProbeItem {
	if len(items) == 0 {
		return nil
	}
	var probes []AIProbeItem
	seen := make(map[string]struct{}, len(items))
	for _, item := range items {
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
		} else if latency > 30000 {
			latency = 30000
		}
		probes = append(probes, AIProbeItem{
			ID: id, Group: group, Status: status,
			HTTPStatus: httpStatus, LatencyMS: latency, Detail: sanitizeShortText(item.Detail, 80),
		})
		if len(probes) >= len(allowedAIProbeGroup) {
			break
		}
	}
	return probes
}

func sanitizePlatformRegions(items []PlatformRegionItem) []PlatformRegionItem {
	if len(items) == 0 {
		return nil
	}
	byID := make(map[string]PlatformRegionItem, len(allowedPlatformRegionOrder))
	for _, item := range items {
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
		byID[id] = PlatformRegionItem{ID: id, Country: cc, Status: status}
	}
	var regions []PlatformRegionItem
	for _, id := range allowedPlatformRegionOrder {
		if item, ok := byID[id]; ok {
			regions = append(regions, item)
		}
	}
	return regions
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
