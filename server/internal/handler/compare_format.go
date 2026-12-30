package handler

import (
	"detect-radar/internal/scoring"
	"fmt"
	"strings"

	"detect-radar/internal/compare"
	"detect-radar/internal/i18n"
	"detect-radar/internal/model"
)

func formatCompareEndpointLine(ep *compare.CompareEndpoint, lang string) string {
	if ep == nil {
		return i18n.T(lang, "common.unavailable")
	}
	parts := []string{ep.IP}

	loc := formatCompareLocation(ep, lang)
	if loc != "" {
		parts = append(parts, loc)
	}

	op := strings.TrimSpace(ep.ISP)
	if op == "" {
		op = strings.TrimSpace(ep.Org)
	}
	if op != "" && ep.ASN != "" {
		parts = append(parts, fmt.Sprintf("%s (%s)", op, ep.ASN))
	} else if op != "" {
		parts = append(parts, op)
	} else if ep.ASN != "" {
		parts = append(parts, ep.ASN)
	}

	parts = append(parts, formatCompareTypeShort(ep, lang))

	if ep.Connection != nil && ep.Connection.EstMTU > 0 {
		parts = append(parts, fmt.Sprintf("MTU %d", ep.Connection.EstMTU))
	}

	return strings.Join(parts, " · ")
}

func formatCompareLocation(ep *compare.CompareEndpoint, lang string) string {
	if ep.UsageType == model.UsageTypePrivate || ep.Country == "LOCAL" {
		return i18n.T(lang, "common.private_network")
	}
	var parts []string
	seen := make(map[string]struct{}, 3)
	for _, raw := range []string{ep.CountryName, ep.Region, ep.City} {
		part := strings.TrimSpace(raw)
		if part == "" {
			continue
		}
		key := strings.ToLower(part)
		if _, exists := seen[key]; exists {
			continue
		}
		seen[key] = struct{}{}
		parts = append(parts, part)
	}
	loc := strings.Join(parts, " ")
	if loc == "" {
		return strings.TrimSpace(ep.Country)
	}
	if cc := strings.TrimSpace(ep.Country); cc != "" && cc != "LOCAL" && !strings.EqualFold(loc, cc) {
		return fmt.Sprintf("%s (%s)", loc, cc)
	}
	return loc
}

func formatCompareTypeShort(ep *compare.CompareEndpoint, lang string) string {
	if ep == nil {
		return scoring.FormatIPTypeLabel(model.IPUsageUnknown, lang)
	}
	synthetic := &model.IPIntel{
		Country:      ep.Country,
		UsageType:    ep.UsageType,
		UsageTypeRaw: ep.UsageTypeRaw,
		IsHosting:    ep.IsHosting,
		IsMobile:     ep.IsMobile,
	}
	return scoring.FormatIPTypeLabel(synthetic.EffectiveIPType(), lang)
}

func formatCompareVerdictAndHint(diff *compare.CompareDiff, lang string) (string, string) {
	if diff == nil {
		return i18n.T(lang, "compare.waiting"), ""
	}
	verdictKey := "compare.verdict." + string(diff.Reason)
	if !i18n.Has(lang, verdictKey) {
		verdictKey = "compare.verdict.inconclusive"
	}
	hintKey := "compare.hint." + string(diff.Reason)
	if !i18n.Has(lang, hintKey) {
		hintKey = "compare.hint.inconclusive"
	}
	return i18n.T(lang, verdictKey), i18n.T(lang, hintKey)
}

func formatAIProbeName(id model.AIProbeID) string {
	switch id {
	case model.AIProbeClaudeCode:
		return "Claude Code"
	case model.AIProbeCodex:
		return "Codex"
	case model.AIProbeAntigravity:
		return "Antigravity"
	case model.AIProbeClaudeAPI:
		return "Claude API"
	case model.AIProbeGPTAPI:
		return "GPT API"
	case model.AIProbeGeminiAPI:
		return "Gemini API"
	default:
		return string(id)
	}
}

func formatAIProbeStatus(status model.AIProbeStatus, lang string) string {
	key := "compare.ai." + string(status)
	if !i18n.Has(lang, key) {
		key = "compare.ai.unknown"
	}
	return i18n.T(lang, key)
}

func formatProxyModeText(p *compare.TerminalProxyInfo, lang string) string {
	if p == nil {
		return ""
	}
	modeKey := "compare.proxy_mode." + string(p.Mode)
	if !i18n.Has(lang, modeKey) {
		modeKey = "compare.proxy_mode.unknown"
	}
	parts := []string{i18n.T(lang, modeKey)}
	if p.SystemHost != "" {
		parts = append(parts, p.SystemHost)
	} else if p.PACHost != "" {
		parts = append(parts, p.PACHost)
	}
	if p.FakeIPDNS {
		parts = append(parts, "Fake-IP DNS")
	}
	if p.EnvProxy != "" {
		parts = append(parts, "HTTPS_PROXY="+p.EnvProxy)
	} else {
		parts = append(parts, i18n.T(lang, "compare.https_proxy_unset"))
	}
	return strings.Join(parts, " · ")
}

func formatPlatformRegionName(id model.PlatformRegionID) string {
	switch id {
	case model.PlatformRegionGoogle:
		return "Google"
	case model.PlatformRegionApple:
		return "Apple"
	case model.PlatformRegionCloudflare:
		return "Cloudflare"
	default:
		return string(id)
	}
}

func formatCompareText(sess *compare.CompareSession) string {
	lang := sess.Lang
	verdict, hint := formatCompareVerdictAndHint(sess.Comparison, lang)
	var b strings.Builder

	b.WriteString(i18n.T(lang, "compare.title") + "\n")
	b.WriteString(i18n.T(lang, "compare.line_verdict", "val", verdict) + "\n")
	b.WriteString(i18n.T(lang, "compare.line_browser", "val", formatCompareEndpointLine(sess.Browser, lang)) + "\n")
	b.WriteString(i18n.T(lang, "compare.line_terminal", "val", formatCompareEndpointLine(sess.Terminal, lang)) + "\n")
	if sess.Comparison != nil && sess.Comparison.MTUAsymmetry {
		b.WriteString(i18n.T(lang, "compare.line_mtu_diff", "browser", sess.Comparison.BrowserEstMTU, "terminal", sess.Comparison.TerminalEstMTU) + "\n")
	}
	if sess.Diagnostics != nil {
		if sess.Diagnostics.Proxy != nil {
			b.WriteString(i18n.T(lang, "compare.line_route", "val", formatProxyModeText(sess.Diagnostics.Proxy, lang)) + "\n")
		}
		if len(sess.Diagnostics.PlatformRegions) > 0 {
			b.WriteString(i18n.T(lang, "compare.section_regions") + "\n")
			googleMismatch := ""
			for _, item := range sess.Diagnostics.PlatformRegions {
				val := i18n.T(lang, "compare.region.unavailable")
				if item.Country != "" {
					switch item.Status {
					case model.PlatformStatusMismatch:
						val = fmt.Sprintf("%s  %s", item.Country, i18n.T(lang, "compare.region.mismatch"))
						if item.ID == model.PlatformRegionGoogle {
							googleMismatch = item.Country
						}
					default:
						val = fmt.Sprintf("%s  [ok]", item.Country)
					}
				}
				fmt.Fprintf(&b, "  - %-12s %s\n", formatPlatformRegionName(item.ID), val)
			}
			if googleMismatch != "" {
				b.WriteString(i18n.T(lang, "compare.region.google_hint", "cc", googleMismatch) + "\n")
			}
		}
		if len(sess.Diagnostics.AIProbes) > 0 {
			b.WriteString(i18n.T(lang, "compare.section_ai") + "\n")
			for _, item := range sess.Diagnostics.AIProbes {
				lat := ""
				if item.LatencyMS > 0 {
					lat = fmt.Sprintf(" (%dms)", item.LatencyMS)
				}
				fmt.Fprintf(&b, "  - %-12s %s%s\n", formatAIProbeName(item.ID), formatAIProbeStatus(item.Status, lang), lat)
			}
		}
	}
	if hint != "" {
		b.WriteString(i18n.T(lang, "compare.line_hint", "val", hint) + "\n")
	}
	b.WriteString(i18n.T(lang, "compare.web_sync") + "\n")
	return b.String()
}
