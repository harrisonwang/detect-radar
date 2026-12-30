package handler

import (
	"fmt"
	"math"
	"net"
	"strings"

	"detect-radar/internal/i18n"
	"detect-radar/internal/model"
	"detect-radar/internal/service"
)

func formatTCPConnectionCharacteristic(code, lang string) string {
	if code != service.ConnCharSuspectedTunneling {
		return ""
	}
	return i18n.T(lang, "conn.suspected_vpn")
}

func formatTCPConnectionSummary(conn *model.TCPConnectionInfo, lang string) string {
	if conn == nil || conn.EstMTU <= 0 {
		return ""
	}
	var notes []string
	if conn.PeerMSS > 0 {
		notes = append(notes, fmt.Sprintf("MSS %d", conn.PeerMSS))
	}
	if conn.MTUClamped {
		notes = append(notes, i18n.T(lang, "conn.server_ceiling"))
	} else if label := formatTCPConnectionCharacteristic(conn.Characteristic, lang); label != "" {
		notes = append(notes, label)
	}
	if len(notes) == 0 {
		return fmt.Sprintf("%d", conn.EstMTU)
	}
	return i18n.T(lang, "conn.mtu_with_notes", "mtu", conn.EstMTU, "notes", strings.Join(notes, " · "))
}

func maskDisplayIP(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "—"
	}
	parsed := net.ParseIP(s)
	if parsed == nil {
		return "***"
	}
	if v4 := parsed.To4(); v4 != nil {
		return fmt.Sprintf("%d.%d.*.*", v4[0], v4[1])
	}
	v6 := parsed.To16()
	if v6 == nil {
		return "***"
	}
	w0 := uint16(v6[0])<<8 | uint16(v6[1])
	w1 := uint16(v6[2])<<8 | uint16(v6[3])
	if w0 == 0 && w1 == 0 {
		return "*:*"
	}
	return fmt.Sprintf("%x:%x:*", w0, w1)
}

func formatBlocklistSummary(rep *model.ReputationResult, lang string) string {
	if rep == nil {
		return ""
	}
	sources := service.NormalizeDNSBLHits(rep.BlacklistSources)
	if len(sources) == 0 {
		return i18n.T(lang, "blocklist.clean")
	}
	key := "blocklist.hit_many"
	if len(sources) == 1 {
		key = "blocklist.hit_one"
	}
	sep := i18n.T(lang, "blocklist.sep")
	return i18n.T(lang, key, "count", len(sources), "sources", strings.Join(sources, sep))
}

func mdCell(s string) string {
	return strings.ReplaceAll(strings.TrimSpace(s), "|", "\\|")
}

func formatIPIntelText(intel *model.IPIntel, rep *model.ReputationResult, lang string) string {
	var b strings.Builder
	operator := strings.TrimSpace(intel.ISP)
	if operator == "" {
		operator = strings.TrimSpace(intel.Org)
	}
	if operator == "" {
		operator = i18n.T(lang, "common.unknown")
	}
	opVal := operator
	if asn := normalizeASN(intel.ASN); asn != "" {
		opVal = fmt.Sprintf("%s (%s)", operator, asn)
	}

	b.WriteString(i18n.T(lang, "ip_cli.title") + "\n")
	b.WriteString(i18n.T(lang, "ip_cli.ip", "ip", intel.IP) + "\n")
	b.WriteString(i18n.T(lang, "ip_cli.location", "loc", formatIntelLocation(intel, lang)) + "\n")
	b.WriteString(i18n.T(lang, "ip_cli.operator", "op", opVal) + "\n")
	b.WriteString(i18n.T(lang, "ip_cli.type", "type", formatIntelTypeLine(intel, lang)) + "\n")
	if summary := formatTCPConnectionSummary(intel.Connection, lang); summary != "" {
		b.WriteString(i18n.T(lang, "ip_cli.mtu", "mtu", summary) + "\n")
	}
	if intel.HumanRatio != nil {
		pct := fmt.Sprintf("%.1f", math.Max(0, math.Min(100, *intel.HumanRatio)))
		b.WriteString(i18n.T(lang, "ip_cli.human_ratio", "pct", pct) + "\n")
	}
	if intel.UsageType != "private" {
		if bl := formatBlocklistSummary(rep, lang); bl != "" {
			b.WriteString(i18n.T(lang, "ip_cli.blocklists", "bl", bl) + "\n")
		}
	}
	b.WriteString(i18n.T(lang, "ip_cli.full_check") + "\n")
	b.WriteString(i18n.T(lang, "ip_cli.forum_card") + "\n")
	return b.String()
}

func formatIPIntelMarkdown(intel *model.IPIntel, rep *model.ReputationResult, lang string, mask bool) string {
	var b strings.Builder
	ipDisplay := intel.IP
	if mask && intel.UsageType != "private" {
		ipDisplay = maskDisplayIP(intel.IP)
	}
	operator := strings.TrimSpace(intel.ISP)
	if operator == "" {
		operator = strings.TrimSpace(intel.Org)
	}
	if operator == "" {
		operator = i18n.T(lang, "common.unknown")
	}
	ispVal := mdCell(operator)
	if asn := normalizeASN(intel.ASN); asn != "" {
		ispVal = fmt.Sprintf("%s (`%s`)", mdCell(operator), mdCell(asn))
	}
	loc := formatIntelLocation(intel, lang)

	b.WriteString(i18n.T(lang, "ip_md.header") + "\n")
	b.WriteString(i18n.T(lang, "ip_md.row_ip", "ip", mdCell(ipDisplay), "loc", mdCell(loc)) + "\n")
	b.WriteString(i18n.T(lang, "ip_md.row_isp", "isp", ispVal) + "\n")
	b.WriteString(i18n.T(lang, "ip_md.row_type", "type", mdCell(formatIntelTypeLine(intel, lang))) + "\n")
	if intel.HumanRatio != nil {
		pct := fmt.Sprintf("%.1f", math.Max(0, math.Min(100, *intel.HumanRatio)))
		b.WriteString(i18n.T(lang, "ip_md.row_human_ratio", "pct", pct) + "\n")
	}
	if intel.UsageType != "private" {
		if bl := formatBlocklistSummary(rep, lang); bl != "" {
			b.WriteString(i18n.T(lang, "ip_md.row_blocklists", "bl", mdCell(bl)) + "\n")
		}
	}
	if summary := formatTCPConnectionSummary(intel.Connection, lang); summary != "" {
		b.WriteString(i18n.T(lang, "ip_md.row_mtu", "mtu", mdCell(summary)) + "\n")
	}
	b.WriteString("\n" + i18n.T(lang, "ip_md.footer") + "\n")
	return b.String()
}

func formatIPIntelBBCode(intel *model.IPIntel, rep *model.ReputationResult, lang string, mask bool) string {
	var b strings.Builder
	ipDisplay := intel.IP
	if mask && intel.UsageType != "private" {
		ipDisplay = maskDisplayIP(intel.IP)
	}
	operator := strings.TrimSpace(intel.ISP)
	if operator == "" {
		operator = strings.TrimSpace(intel.Org)
	}
	if operator == "" {
		operator = i18n.T(lang, "common.unknown")
	}
	ispVal := operator
	if asn := normalizeASN(intel.ASN); asn != "" {
		ispVal = fmt.Sprintf("%s (%s)", operator, asn)
	}
	loc := formatIntelLocation(intel, lang)

	b.WriteString(i18n.T(lang, "ip_bbcode.title") + "\n")
	b.WriteString(i18n.T(lang, "ip_bbcode.row_ip", "ip", ipDisplay, "loc", loc) + "\n")
	b.WriteString(i18n.T(lang, "ip_bbcode.row_isp", "isp", ispVal) + "\n")
	b.WriteString(i18n.T(lang, "ip_bbcode.row_type", "type", formatIntelTypeLine(intel, lang)) + "\n")
	if intel.HumanRatio != nil {
		pct := fmt.Sprintf("%.1f", math.Max(0, math.Min(100, *intel.HumanRatio)))
		b.WriteString(i18n.T(lang, "ip_bbcode.row_human_ratio", "pct", pct) + "\n")
	}
	if intel.UsageType != "private" {
		if bl := formatBlocklistSummary(rep, lang); bl != "" {
			b.WriteString(i18n.T(lang, "ip_bbcode.row_blocklists", "bl", bl) + "\n")
		}
	}
	if summary := formatTCPConnectionSummary(intel.Connection, lang); summary != "" {
		b.WriteString(i18n.T(lang, "ip_bbcode.row_mtu", "mtu", summary) + "\n")
	}
	b.WriteString(i18n.T(lang, "ip_bbcode.footer") + "\n")
	return b.String()
}

func formatIntelLocation(intel *model.IPIntel, lang string) string {
	if intel.UsageType == "private" || intel.Country == "LOCAL" {
		return i18n.T(lang, "common.private_network_local")
	}
	var parts []string
	seen := make(map[string]struct{}, 3)
	for _, raw := range []string{intel.CountryName, intel.Region, intel.City} {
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
	loc := strings.Join(parts, " · ")
	if loc == "" {
		if cc := strings.TrimSpace(intel.Country); cc != "" {
			return cc
		}
		return i18n.T(lang, "common.unknown")
	}
	if cc := strings.TrimSpace(intel.Country); cc != "" && cc != "LOCAL" && !strings.EqualFold(loc, cc) {
		return fmt.Sprintf("%s (%s)", loc, cc)
	}
	return loc
}

func normalizeASN(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	allDigits := true
	for i := 0; i < len(s); i++ {
		if s[i] < '0' || s[i] > '9' {
			allDigits = false
			break
		}
	}
	if allDigits {
		return "AS" + s
	}
	if len(s) > 2 && strings.EqualFold(s[:2], "as") {
		return "AS" + s[2:]
	}
	return s
}

func formatIntelTypeLine(intel *model.IPIntel, lang string) string {
	base := service.FormatIPTypeLabel(intel.EffectiveIPType(), lang)

	var tags []string
	if intel.IsVPN {
		tags = append(tags, "[VPN]")
	}
	if intel.IsResidentialProxy {
		tags = append(tags, i18n.T(lang, "ip_tag.residential_proxy"))
	} else if intel.IsProxy {
		tags = append(tags, i18n.T(lang, "ip_tag.proxy"))
	}
	if intel.IsTor {
		tags = append(tags, "[Tor]")
	}
	if intel.IsICloudPrivateRelay() {
		tags = append(tags, i18n.T(lang, "ip_tag.icloud_relay"))
	} else if intel.IsRelay {
		tags = append(tags, i18n.T(lang, "ip_tag.relay"))
	}
	if len(tags) == 0 {
		return base
	}
	return base + " " + strings.Join(tags, " ")
}
