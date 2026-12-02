package handler

import (
	"context"
	"fmt"
	"math"
	"net"
	"strings"
	"sync"
	"time"

	"github.com/gofiber/fiber/v2"

	"detect-radar/internal/model"
	"detect-radar/internal/service"
	"detect-radar/internal/util"
)

const cliReputationTimeout = 1500 * time.Millisecond

type IPIntelHandler struct {
	svc             *service.IPIntelService
	inspectTCP      func(*fiber.Ctx) *service.TCPConnMeta
	reputationCheck func(context.Context, string) *model.ReputationResult
}

func NewIPIntelHandler(svc *service.IPIntelService) *IPIntelHandler {
	return &IPIntelHandler{
		svc:        svc,
		inspectTCP: inspectRequestTCPConnection,
	}
}

func (h *IPIntelHandler) SetReputationService(rep *service.ReputationService) {
	if rep == nil {
		h.reputationCheck = nil
		return
	}
	h.reputationCheck = rep.Check
}

func inspectRequestTCPConnection(c *fiber.Ctx) *service.TCPConnMeta {
	if !c.IsProxyTrusted() {
		return nil
	}
	clientIP := strings.TrimSpace(c.Get("X-Real-IP"))
	if clientIP == "" {
		clientIP = c.IP()
	}
	if meta, ok := service.InspectTCPConnection(clientIP, c.Get("X-Client-Port"), c.Get("X-Server-Addr"), c.Get("X-Server-Port")); ok {
		return &meta
	}
	return nil
}

func (h *IPIntelHandler) inspectConnection(c *fiber.Ctx, intel *model.IPIntel) *model.TCPConnectionInfo {
	if intel == nil || intel.UsageType == "private" {
		return nil
	}
	fn := h.inspectTCP
	if fn == nil {
		fn = inspectRequestTCPConnection
	}
	return service.BuildTCPConnectionInfo(fn(c), intel)
}

func privateIPResponse(ip string) *model.IPIntel {
	return &model.IPIntel{
		IP:           ip,
		Country:      "LOCAL",
		CountryName:  "Private Network",
		City:         "Local",
		GeoZH:        &model.LocalizedGeo{CountryName: "内网地址", City: "本地"},
		GeoEN:        &model.LocalizedGeo{CountryName: "Private Network", City: "Local"},
		UsageType:    "private",
		UsageTypeRaw: "private",
		Source:       "local",
		Tier:         "L0",
		Confidence:   100,
		DetectMethod: "rfc1918",
		FetchedAt:    time.Now(),
	}
}

func setNoStoreHeaders(c *fiber.Ctx) {
	c.Set("Cache-Control", "no-store, no-cache, must-revalidate")
	c.Set("Pragma", "no-cache")
	c.Set("Expires", "0")
}

func (h *IPIntelHandler) resolveClientIPIntel(c *fiber.Ctx, radarWait time.Duration) (*model.IPIntel, error) {
	clientIP := util.CanonicalIP(c.IP())

	if util.IsPrivateIP(clientIP) {
		return privateIPResponse(clientIP), nil
	}

	deepScan := c.QueryBool("deep", false)
	opts := service.LookupOptions{
		DeepScan:  deepScan,
		LocalOnly: !deepScan,
	}
	if !c.QueryBool("radar", true) {
		opts.RadarMode = service.RadarSkip
	} else {
		opts.RadarMode = service.RadarDefault
		opts.RadarWait = radarWait
	}
	if deepScan {
		opts.PreferSource = c.Query("source", "")
	}

	return h.svc.Lookup(c.Context(), clientIP, opts)
}

func (h *IPIntelHandler) GetMyIPIntel(c *fiber.Ctx) error {
	intel, err := h.resolveClientIPIntel(c, 800*time.Millisecond)
	if err != nil {
		return util.InternalError(c, err.Error())
	}

	setNoStoreHeaders(c)

	projected := service.ProjectIPIntel(intel, util.ResolveLang(c))
	projected.Connection = h.inspectConnection(c, intel)
	return c.JSON(projected)
}

func parseCLIFormat(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "md", "markdown":
		return "md"
	case "bbcode", "bbc":
		return "bbcode"
	default:
		return "text"
	}
}

func (h *IPIntelHandler) GetMyIPText(c *fiber.Ctx) error {
	lang := util.ResolveLang(c)
	format := parseCLIFormat(c.Query("format", ""))
	if format == "md" {
		c.Set("Content-Type", "text/markdown; charset=utf-8")
	} else {
		c.Set("Content-Type", "text/plain; charset=utf-8")
	}
	setNoStoreHeaders(c)
	c.Set("X-Robots-Tag", "noindex, nofollow")
	c.Set("Vary", "User-Agent, Accept")

	clientIP := util.CanonicalIP(c.IP())
	var (
		intel *model.IPIntel
		err   error
		rep   *model.ReputationResult
		wg    sync.WaitGroup
	)
	if h.reputationCheck != nil && clientIP != "" && !util.IsPrivateIP(clientIP) {
		wg.Add(1)
		go func(ip string) {
			defer wg.Done()
			repCtx, cancel := context.WithTimeout(c.Context(), cliReputationTimeout)
			defer cancel()
			rep = h.reputationCheck(repCtx, ip)
		}(clientIP)
	}
	intel, err = h.resolveClientIPIntel(c, 1200*time.Millisecond)
	wg.Wait()
	if err != nil {
		if lang == util.LangEN {
			return c.Status(fiber.StatusInternalServerError).SendString("Lookup failed. Please try again later.\n")
		}
		return c.Status(fiber.StatusInternalServerError).SendString("查询失败，请稍后重试\n")
	}

	projected := service.ProjectIPIntel(intel, lang)
	projected.Connection = h.inspectConnection(c, intel)
	if rep != nil && rep.IsTorExit {
		projected.IsTor = true
	}

	switch format {
	case "md":
		mask := c.QueryBool("mask", true)
		return c.SendString(formatIPIntelMarkdown(projected, rep, lang, mask))
	case "bbcode":
		mask := c.QueryBool("mask", true)
		return c.SendString(formatIPIntelBBCode(projected, rep, lang, mask))
	default:
		return c.SendString(formatIPIntelText(projected, rep, lang))
	}
}

func formatTCPConnectionCharacteristic(code, lang string) string {
	if code != service.ConnCharSuspectedTunneling {
		return ""
	}
	if lang == util.LangEN {
		return "Suspected VPN"
	}
	return "疑似 VPN"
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
		if lang == util.LangEN {
			notes = append(notes, "server link ceiling")
		} else {
			notes = append(notes, "探测节点封顶")
		}
	} else if label := formatTCPConnectionCharacteristic(conn.Characteristic, lang); label != "" {
		notes = append(notes, label)
	}
	if len(notes) == 0 {
		return fmt.Sprintf("%d", conn.EstMTU)
	}
	if lang == util.LangEN {
		return fmt.Sprintf("%d (%s)", conn.EstMTU, strings.Join(notes, " · "))
	}
	return fmt.Sprintf("%d（%s）", conn.EstMTU, strings.Join(notes, " · "))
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
	if len(rep.BlacklistSources) == 0 {
		if lang == util.LangEN {
			return "Clean"
		}
		return "未命中"
	}
	if lang == util.LangEN {
		unit := "hits"
		if len(rep.BlacklistSources) == 1 {
			unit = "hit"
		}
		return fmt.Sprintf("%d %s (%s)", len(rep.BlacklistSources), unit, strings.Join(rep.BlacklistSources, ", "))
	}
	return fmt.Sprintf("命中 %d（%s）", len(rep.BlacklistSources), strings.Join(rep.BlacklistSources, " · "))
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

	if lang == util.LangEN {
		b.WriteString("DetectRadar · Terminal Egress\n")
		fmt.Fprintf(&b, "IP:            %s\n", intel.IP)
		fmt.Fprintf(&b, "Location:      %s\n", formatIntelLocation(intel, lang))
		if operator == "" {
			operator = "Unknown"
		}
		if asn := normalizeASN(intel.ASN); asn != "" {
			fmt.Fprintf(&b, "ISP / Org:     %s (%s)\n", operator, asn)
		} else {
			fmt.Fprintf(&b, "ISP / Org:     %s\n", operator)
		}
		fmt.Fprintf(&b, "Type:          %s\n", formatIntelTypeLine(intel, lang))
		if summary := formatTCPConnectionSummary(intel.Connection, lang); summary != "" {
			fmt.Fprintf(&b, "Est. MTU:      %s\n", summary)
		}
		if intel.HumanRatio != nil {
			pct := math.Max(0, math.Min(100, *intel.HumanRatio))
			fmt.Fprintf(&b, "Human Traffic: %.1f%% (Cloudflare Radar 30d ASN)\n", pct)
		}
		if intel.UsageType != "private" {
			if bl := formatBlocklistSummary(rep, lang); bl != "" {
				fmt.Fprintf(&b, "Blocklists:    %s\n", bl)
			}
		}
		b.WriteString("Full Check:    https://detectradar.com/en/\n")
		b.WriteString("Forum Card:    curl -sL \"https://detectradar.com/en/?format=md\" (or bbcode)\n")
		return b.String()
	}

	b.WriteString("DetectRadar · 终端出口信息\n")
	fmt.Fprintf(&b, "IP:       %s\n", intel.IP)
	fmt.Fprintf(&b, "地区:     %s\n", formatIntelLocation(intel, lang))
	if operator == "" {
		operator = "未知"
	}
	if asn := normalizeASN(intel.ASN); asn != "" {
		fmt.Fprintf(&b, "运营商:   %s (%s)\n", operator, asn)
	} else {
		fmt.Fprintf(&b, "运营商:   %s\n", operator)
	}

	fmt.Fprintf(&b, "类型:     %s\n", formatIntelTypeLine(intel, lang))
	if summary := formatTCPConnectionSummary(intel.Connection, lang); summary != "" {
		fmt.Fprintf(&b, "估算 MTU: %s\n", summary)
	}

	if intel.HumanRatio != nil {
		pct := math.Max(0, math.Min(100, *intel.HumanRatio))
		fmt.Fprintf(&b, "人类流量: %.1f%%（Cloudflare Radar 近 30 天 ASN 统计）\n", pct)
	}
	if intel.UsageType != "private" {
		if bl := formatBlocklistSummary(rep, lang); bl != "" {
			fmt.Fprintf(&b, "黑名单:   %s\n", bl)
		}
	}

	b.WriteString("更多检测: https://detectradar.com/\n")
	b.WriteString("论坛卡片: curl -sL \"https://detectradar.com/?format=md\"（或 bbcode）\n")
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
	asn := normalizeASN(intel.ASN)
	loc := formatIntelLocation(intel, lang)

	if lang == util.LangEN {
		if operator == "" {
			operator = "Unknown"
		}
		ispVal := mdCell(operator)
		if asn != "" {
			ispVal = fmt.Sprintf("%s (`%s`)", mdCell(operator), mdCell(asn))
		}
		b.WriteString("| Field | Result |\n| --- | --- |\n")
		fmt.Fprintf(&b, "| Exit IP | `%s` (%s) |\n", mdCell(ipDisplay), mdCell(loc))
		fmt.Fprintf(&b, "| ISP / ASN | %s |\n", ispVal)
		fmt.Fprintf(&b, "| Exit Type | %s |\n", mdCell(formatIntelTypeLine(intel, lang)))
		if intel.HumanRatio != nil {
			pct := math.Max(0, math.Min(100, *intel.HumanRatio))
			fmt.Fprintf(&b, "| Human Traffic (30d) | %.1f%% (Cloudflare Radar) |\n", pct)
		}
		if intel.UsageType != "private" {
			if bl := formatBlocklistSummary(rep, lang); bl != "" {
				fmt.Fprintf(&b, "| Blocklists | %s |\n", mdCell(bl))
			}
		}
		if summary := formatTCPConnectionSummary(intel.Connection, lang); summary != "" {
			fmt.Fprintf(&b, "| Est. MTU | %s |\n", mdCell(summary))
		}
		b.WriteString("\n> Checked via [DetectRadar](https://detectradar.com/en/) · CLI: `curl -sL detectradar.com/en/`\n")
		return b.String()
	}

	if operator == "" {
		operator = "未知"
	}
	ispVal := mdCell(operator)
	if asn != "" {
		ispVal = fmt.Sprintf("%s (`%s`)", mdCell(operator), mdCell(asn))
	}
	b.WriteString("| 项目 | 结果 |\n| --- | --- |\n")
	fmt.Fprintf(&b, "| 出口 IP | `%s`（%s） |\n", mdCell(ipDisplay), mdCell(loc))
	fmt.Fprintf(&b, "| 运营商 / ASN | %s |\n", ispVal)
	fmt.Fprintf(&b, "| 出口类型 | %s |\n", mdCell(formatIntelTypeLine(intel, lang)))
	if intel.HumanRatio != nil {
		pct := math.Max(0, math.Min(100, *intel.HumanRatio))
		fmt.Fprintf(&b, "| 人类流量 (30天) | %.1f%%（Cloudflare Radar） |\n", pct)
	}
	if intel.UsageType != "private" {
		if bl := formatBlocklistSummary(rep, lang); bl != "" {
			fmt.Fprintf(&b, "| 黑名单 | %s |\n", mdCell(bl))
		}
	}
	if summary := formatTCPConnectionSummary(intel.Connection, lang); summary != "" {
		fmt.Fprintf(&b, "| 估算 MTU | %s |\n", mdCell(summary))
	}
	b.WriteString("\n> 检测来源：[DetectRadar](https://detectradar.com/) · 终端复测：`curl -sL detectradar.com`\n")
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
	asn := normalizeASN(intel.ASN)
	loc := formatIntelLocation(intel, lang)

	if lang == util.LangEN {
		if operator == "" {
			operator = "Unknown"
		}
		b.WriteString("[b]DetectRadar · Exit Check[/b]\n")
		fmt.Fprintf(&b, "Exit IP: %s (%s)\n", ipDisplay, loc)
		if asn != "" {
			fmt.Fprintf(&b, "ISP / ASN: %s (%s)\n", operator, asn)
		} else {
			fmt.Fprintf(&b, "ISP / ASN: %s\n", operator)
		}
		fmt.Fprintf(&b, "Exit Type: %s\n", formatIntelTypeLine(intel, lang))
		if intel.HumanRatio != nil {
			pct := math.Max(0, math.Min(100, *intel.HumanRatio))
			fmt.Fprintf(&b, "Human Traffic (30d): %.1f%% (Cloudflare Radar)\n", pct)
		}
		if intel.UsageType != "private" {
			if bl := formatBlocklistSummary(rep, lang); bl != "" {
				fmt.Fprintf(&b, "Blocklists: %s\n", bl)
			}
		}
		if summary := formatTCPConnectionSummary(intel.Connection, lang); summary != "" {
			fmt.Fprintf(&b, "Est. MTU: %s\n", summary)
		}
		b.WriteString("Checked via [url=https://detectradar.com/en/]DetectRadar[/url] (CLI: curl -sL detectradar.com/en/)\n")
		return b.String()
	}

	if operator == "" {
		operator = "未知"
	}
	b.WriteString("[b]DetectRadar · 节点出口检测[/b]\n")
	fmt.Fprintf(&b, "出口 IP：%s（%s）\n", ipDisplay, loc)
	if asn != "" {
		fmt.Fprintf(&b, "运营商 / ASN：%s (%s)\n", operator, asn)
	} else {
		fmt.Fprintf(&b, "运营商 / ASN：%s\n", operator)
	}
	fmt.Fprintf(&b, "出口类型：%s\n", formatIntelTypeLine(intel, lang))
	if intel.HumanRatio != nil {
		pct := math.Max(0, math.Min(100, *intel.HumanRatio))
		fmt.Fprintf(&b, "人类流量 (30天)：%.1f%%（Cloudflare Radar）\n", pct)
	}
	if intel.UsageType != "private" {
		if bl := formatBlocklistSummary(rep, lang); bl != "" {
			fmt.Fprintf(&b, "黑名单：%s\n", bl)
		}
	}
	if summary := formatTCPConnectionSummary(intel.Connection, lang); summary != "" {
		fmt.Fprintf(&b, "估算 MTU：%s\n", summary)
	}
	b.WriteString("检测来源：[url=https://detectradar.com/]DetectRadar[/url]（终端：curl -sL detectradar.com）\n")
	return b.String()
}

func formatIntelLocation(intel *model.IPIntel, lang string) string {
	if intel.UsageType == "private" || intel.Country == "LOCAL" {
		if lang == util.LangEN {
			return "Private Network (LOCAL)"
		}
		return "内网地址 (LOCAL)"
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
		if lang == util.LangEN {
			return "Unknown"
		}
		return "未知"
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
		if lang == util.LangEN {
			tags = append(tags, "[Residential Proxy]")
		} else {
			tags = append(tags, "[住宅代理]")
		}
	} else if intel.IsProxy {
		if lang == util.LangEN {
			tags = append(tags, "[Proxy]")
		} else {
			tags = append(tags, "[代理]")
		}
	}
	if intel.IsTor {
		tags = append(tags, "[Tor]")
	}
	if intel.IsRelay {
		if lang == util.LangEN {
			tags = append(tags, "[Relay]")
		} else {
			tags = append(tags, "[中继]")
		}
	}
	if len(tags) == 0 {
		return base
	}
	return base + " " + strings.Join(tags, " ")
}
