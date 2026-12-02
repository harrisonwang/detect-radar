package handler

import (
	"fmt"
	"html"
	"math"
	"strings"
	"unicode/utf8"

	"github.com/gofiber/fiber/v2"

	"detect-radar/internal/model"
	"detect-radar/internal/service"
	"detect-radar/internal/util"
)

type cardOptions struct {
	Lang      string
	Theme     string
	Style     string
	Mask      bool
	ShowRadar bool
	ShowMTU   bool
}

type cardPalette struct {
	BgStart     string
	BgEnd       string
	Border      string
	PanelBg     string
	PanelBorder string
	Title       string
	Text        string
	Muted       string
	Subtle      string
	Accent      string
	BarTrack    string
	DotGreen    string
	DotAmber    string
	DotRed      string
	DotSlate    string
}

var (
	darkCardPalette = cardPalette{
		BgStart:     "#0b1222",
		BgEnd:       "#070d1b",
		Border:      "#1e293b",
		PanelBg:     "#0f1a2e",
		PanelBorder: "#1e2f4a",
		Title:       "#f8fafc",
		Text:        "#e2e8f0",
		Muted:       "#94a3b8",
		Subtle:      "#64748b",
		Accent:      "#4ade80",
		BarTrack:    "#1e293b",
		DotGreen:    "#4ade80",
		DotAmber:    "#fbbf24",
		DotRed:      "#f87171",
		DotSlate:    "#94a3b8",
	}
	lightCardPalette = cardPalette{
		BgStart:     "#ffffff",
		BgEnd:       "#f8fafc",
		Border:      "#cbd5e1",
		PanelBg:     "#f1f5f9",
		PanelBorder: "#e2e8f0",
		Title:       "#0f172a",
		Text:        "#1e293b",
		Muted:       "#475569",
		Subtle:      "#64748b",
		Accent:      "#16a34a",
		BarTrack:    "#e2e8f0",
		DotGreen:    "#16a34a",
		DotAmber:    "#d97706",
		DotRed:      "#dc2626",
		DotSlate:    "#64748b",
	}
)

func parseCardOptions(c *fiber.Ctx) cardOptions {
	theme := strings.ToLower(strings.TrimSpace(c.Query("theme", "dark")))
	if theme != "light" {
		theme = "dark"
	}
	style := strings.ToLower(strings.TrimSpace(c.Query("style", "card")))
	if style != "compact" {
		style = "card"
	}
	return cardOptions{
		Lang:      util.ResolveLang(c),
		Theme:     theme,
		Style:     style,
		Mask:      c.QueryBool("mask", false),
		ShowRadar: c.QueryBool("radar", true),
		ShowMTU:   c.QueryBool("mtu", true),
	}
}

func (h *IPIntelHandler) resolveLocalClientIPIntel(c *fiber.Ctx, showRadar bool) (*model.IPIntel, error) {
	clientIP := util.CanonicalIP(c.IP())
	if util.IsPrivateIP(clientIP) {
		return privateIPResponse(clientIP), nil
	}
	radarMode := service.RadarCacheOnly
	if !showRadar {
		radarMode = service.RadarSkip
	}
	return h.svc.Lookup(c.Context(), clientIP, service.LookupOptions{
		DeepScan:  false,
		LocalOnly: true,
		RadarMode: radarMode,
	})
}

func (h *IPIntelHandler) GetMyIPCardSVG(c *fiber.Ctx) error {
	opts := parseCardOptions(c)
	c.Set("Content-Type", "image/svg+xml; charset=utf-8")
	c.Set("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
	c.Set("Pragma", "no-cache")
	c.Set("Expires", "0")
	c.Set("X-Robots-Tag", "noindex, nofollow")
	c.Set("Cross-Origin-Resource-Policy", "cross-origin")
	c.Set("Vary", "Accept-Language")

	intel, err := h.resolveLocalClientIPIntel(c, opts.ShowRadar)
	if err != nil {
		return c.Status(fiber.StatusOK).SendString(renderErrorCardSVG(opts))
	}

	projected := service.ProjectIPIntel(intel, opts.Lang)
	projected.Connection = h.inspectConnection(c, intel)
	return c.Status(fiber.StatusOK).SendString(renderIPCardSVG(projected, opts))
}

func cardPaletteFor(theme string) cardPalette {
	if theme == "light" {
		return lightCardPalette
	}
	return darkCardPalette
}

func cardStatusColor(intel *model.IPIntel, pal cardPalette) string {
	if intel == nil {
		return pal.DotSlate
	}
	if intel.IsVPN || intel.IsProxy || intel.IsTor || intel.IsResidentialProxy || intel.IsRelay {
		return pal.DotRed
	}
	switch intel.EffectiveIPType() {
	case "datacenter", "hosting":
		return pal.DotAmber
	case "residential", "isp", "mobile", "education", "business", "government", "satellite":
		return pal.DotGreen
	default:
		return pal.DotSlate
	}
}

func truncateDisplay(s string, maxUnits int) string {
	s = strings.TrimSpace(s)
	if maxUnits <= 0 || s == "" {
		return s
	}
	units := 0
	var b strings.Builder
	for _, r := range s {
		w := 1
		if r > 0x2E7F {
			w = 2
		}
		if units+w > maxUnits {
			return strings.TrimRight(b.String(), " ·-(") + "…"
		}
		b.WriteRune(r)
		units += w
	}
	return s
}

func xmlEsc(s string) string {
	return html.EscapeString(s)
}

func formatCardIP(intel *model.IPIntel, mask bool) string {
	if intel == nil || strings.TrimSpace(intel.IP) == "" {
		return "—"
	}
	if mask && intel.UsageType != "private" {
		return maskDisplayIP(intel.IP)
	}
	return intel.IP
}

func formatCardOperator(intel *model.IPIntel, lang string) string {
	if intel == nil {
		if lang == util.LangEN {
			return "Unknown"
		}
		return "未知"
	}
	operator := strings.TrimSpace(intel.ISP)
	if operator == "" {
		operator = strings.TrimSpace(intel.Org)
	}
	asn := normalizeASN(intel.ASN)
	if operator == "" && asn == "" {
		if lang == util.LangEN {
			return "Unknown"
		}
		return "未知"
	}
	if operator == "" {
		return asn
	}
	if asn != "" {
		return fmt.Sprintf("%s (%s)", operator, asn)
	}
	return operator
}

func renderErrorCardSVG(opts cardOptions) string {
	pal := cardPaletteFor(opts.Theme)
	msg := "出口信息暂时不可用"
	sub := "detectradar.com"
	if opts.Lang == util.LangEN {
		msg = "Exit IP temporarily unavailable"
		sub = "detectradar.com/en/"
	}
	height := 184
	if opts.Style == "compact" {
		height = 92
	}
	return fmt.Sprintf(`<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="460" height="%d" viewBox="0 0 460 %d" role="img" aria-label="%s">
  <rect x="0.5" y="0.5" width="459" height="%d" rx="14" fill="%s" stroke="%s"/>
  <text x="20" y="34" fill="%s" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif" font-size="13" font-weight="600">DetectRadar</text>
  <text x="20" y="60" fill="%s" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif" font-size="13">%s</text>
  <text x="440" y="34" text-anchor="end" fill="%s" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11">%s</text>
</svg>`, height, height, xmlEsc(msg), height-1, pal.BgStart, pal.Border, pal.Title, pal.Muted, xmlEsc(msg), pal.Subtle, xmlEsc(sub))
}

func renderIPCardSVG(intel *model.IPIntel, opts cardOptions) string {
	pal := cardPaletteFor(opts.Theme)
	dotColor := cardStatusColor(intel, pal)
	ipDisplay := formatCardIP(intel, opts.Mask)
	loc := formatIntelLocation(intel, opts.Lang)
	orgLine := formatCardOperator(intel, opts.Lang)
	typeLabel := formatIntelTypeLine(intel, opts.Lang)

	hasRadar := opts.ShowRadar && intel != nil && intel.HumanRatio != nil
	var radarPct float64
	if hasRadar {
		radarPct = math.Max(0, math.Min(100, *intel.HumanRatio))
	}
	hasMTU := opts.ShowMTU && intel != nil && intel.Connection != nil && intel.Connection.EstMTU > 0

	if opts.Style == "compact" {
		return renderCompactCardSVG(intel, opts, pal, dotColor, ipDisplay, loc, orgLine, typeLabel, hasRadar, radarPct, hasMTU)
	}
	return renderStandardCardSVG(intel, opts, pal, dotColor, ipDisplay, loc, orgLine, typeLabel, hasRadar, radarPct, hasMTU)
}

func renderCompactCardSVG(
	intel *model.IPIntel,
	opts cardOptions,
	pal cardPalette,
	dotColor, ipDisplay, loc, orgLine, typeLabel string,
	hasRadar bool,
	radarPct float64,
	hasMTU bool,
) string {
	const (
		width  = 460
		height = 92
	)
	ipSize := 15
	if utf8.RuneCountInString(ipDisplay) > 22 {
		ipSize = 12
	}
	subParts := []string{truncateDisplay(loc, 20), truncateDisplay(orgLine, 26)}
	subLine := strings.Join(subParts, " · ")

	var metaParts []string
	metaParts = append(metaParts, typeLabel)
	if hasRadar {
		if opts.Lang == util.LangEN {
			metaParts = append(metaParts, fmt.Sprintf("Human %.0f%%", radarPct))
		} else {
			metaParts = append(metaParts, fmt.Sprintf("人类 %.0f%%", radarPct))
		}
	}
	if hasMTU {
		metaParts = append(metaParts, fmt.Sprintf("MTU %d", intel.Connection.EstMTU))
	}
	metaLine := truncateDisplay(strings.Join(metaParts, " · "), 40)

	brandURL := "detectradar.com"
	aria := fmt.Sprintf("DetectRadar: %s, %s", ipDisplay, typeLabel)
	if opts.Lang == util.LangEN {
		brandURL = "detectradar.com/en/"
	}

	return fmt.Sprintf(`<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d" role="img" aria-label="%s">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%%" stop-color="%s"/>
      <stop offset="100%%" stop-color="%s"/>
    </linearGradient>
  </defs>
  <rect x="0.5" y="0.5" width="%d" height="%d" rx="12" fill="url(#bg)" stroke="%s"/>
  <circle cx="22" cy="27" r="4.5" fill="%s"/>
  <text x="34" y="32" fill="%s" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="%d" font-weight="700">%s</text>
  <text x="442" y="30" text-anchor="end" fill="%s" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="11" font-weight="600">%s</text>
  <text x="18" y="55" fill="%s" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif" font-size="12">%s</text>
  <line x1="18" y1="65" x2="442" y2="65" stroke="%s" stroke-width="1"/>
  <text x="18" y="81" fill="%s" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif" font-size="11" font-weight="500">%s</text>
  <text x="442" y="81" text-anchor="end" fill="%s" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="10.5">%s</text>
</svg>`,
		width, height, width, height, xmlEsc(aria),
		pal.BgStart, pal.BgEnd,
		width-1, height-1, pal.Border,
		dotColor,
		pal.Title, ipSize, xmlEsc(truncateDisplay(ipDisplay, 32)),
		pal.Accent, "DetectRadar",
		pal.Muted, xmlEsc(truncateDisplay(subLine, 48)),
		pal.PanelBorder,
		pal.Text, xmlEsc(metaLine),
		pal.Subtle, xmlEsc(brandURL),
	)
}

func renderStandardCardSVG(
	intel *model.IPIntel,
	opts cardOptions,
	pal cardPalette,
	dotColor, ipDisplay, loc, orgLine, typeLabel string,
	hasRadar bool,
	radarPct float64,
	hasMTU bool,
) string {
	const (
		width  = 460
		height = 184
	)

	labelLoc := "归属地"
	labelOrg := "运营商 / ASN"
	labelRadar := "ASN 人类流量 (30天)"
	labelMTU := "估算 MTU"
	footerLeft := "当前连接实时观测"
	footerRight := "detectradar.com"
	if opts.Lang == util.LangEN {
		labelLoc = "Location"
		labelOrg = "ISP / ASN"
		labelRadar = "ASN Human Traffic (30d)"
		labelMTU = "Est. MTU"
		footerLeft = "Live exit observation"
		footerRight = "detectradar.com/en/"
	}

	ipSize := 19.0
	if utf8.RuneCountInString(ipDisplay) > 18 {
		ipSize = 15.0
	}
	if utf8.RuneCountInString(ipDisplay) > 28 {
		ipSize = 12.5
	}

	badgeText := truncateDisplay(typeLabel, 24)
	badgeWidth := clampInt(displayWidth(badgeText)*7+26, 76, 176)
	badgeX := width - 20 - badgeWidth

	var metricsSVG strings.Builder
	if hasRadar || hasMTU {
		metricsSVG.WriteString(fmt.Sprintf(`  <rect x="20" y="114" width="420" height="36" rx="8" fill="%s" stroke="%s"/>`+"\n", pal.PanelBg, pal.PanelBorder))
		if hasRadar {
			barW := 96.0
			fillW := math.Max(3.0, math.Round(barW*(radarPct/100.0)*10)/10)
			barColor := pal.DotGreen
			if radarPct < 30 {
				barColor = pal.DotRed
			} else if radarPct < 60 {
				barColor = pal.DotAmber
			}
			metricsSVG.WriteString(fmt.Sprintf(`  <text x="32" y="129" fill="%s" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif" font-size="10.5">%s</text>`+"\n", pal.Muted, xmlEsc(labelRadar)))
			metricsSVG.WriteString(fmt.Sprintf(`  <rect x="32" y="136" width="%.0f" height="5" rx="2.5" fill="%s"/>`+"\n", barW, pal.BarTrack))
			metricsSVG.WriteString(fmt.Sprintf(`  <rect x="32" y="136" width="%.1f" height="5" rx="2.5" fill="%s"/>`+"\n", fillW, barColor))
			metricsSVG.WriteString(fmt.Sprintf(`  <text x="136" y="142" fill="%s" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="11.5" font-weight="600">%.1f%%</text>`+"\n", pal.Title, radarPct))
		}
		if hasMTU {
			mtuX := 428
			anchor := "end"
			if !hasRadar {
				mtuX = 32
				anchor = "start"
			}
			mtuVal := fmt.Sprintf("%d", intel.Connection.EstMTU)
			if intel.Connection.PeerMSS > 0 {
				mtuVal = fmt.Sprintf("%d (MSS %d)", intel.Connection.EstMTU, intel.Connection.PeerMSS)
			}
			metricsSVG.WriteString(fmt.Sprintf(`  <text x="%d" y="129" text-anchor="%s" fill="%s" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif" font-size="10.5">%s</text>`+"\n", mtuX, anchor, pal.Muted, xmlEsc(labelMTU)))
			metricsSVG.WriteString(fmt.Sprintf(`  <text x="%d" y="143" text-anchor="%s" fill="%s" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="11.5" font-weight="600">%s</text>`+"\n", mtuX, anchor, pal.Title, xmlEsc(mtuVal)))
		}
	}

	aria := fmt.Sprintf("DetectRadar: %s · %s · %s", ipDisplay, loc, typeLabel)
	return fmt.Sprintf(`<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d" role="img" aria-label="%s">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%%" stop-color="%s"/>
      <stop offset="100%%" stop-color="%s"/>
    </linearGradient>
  </defs>
  <rect x="0.5" y="0.5" width="%d" height="%d" rx="14" fill="url(#bg)" stroke="%s"/>
  <g transform="translate(20,16)">
    <circle cx="8" cy="8" r="6.5" fill="none" stroke="%s" stroke-width="1.4"/>
    <circle cx="8" cy="8" r="2.2" fill="%s"/>
    <line x1="8" y1="0" x2="8" y2="3" stroke="%s" stroke-width="1.3"/>
    <line x1="8" y1="13" x2="8" y2="16" stroke="%s" stroke-width="1.3"/>
    <line x1="0" y1="8" x2="3" y2="8" stroke="%s" stroke-width="1.3"/>
    <line x1="13" y1="8" x2="16" y2="8" stroke="%s" stroke-width="1.3"/>
  </g>
  <text x="44" y="29" fill="%s" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="13" font-weight="700">Detect<tspan fill="%s">Radar</tspan></text>
  <rect x="%d" y="13" width="%d" height="22" rx="11" fill="%s" stroke="%s"/>
  <circle cx="%d" cy="24" r="3.5" fill="%s"/>
  <text x="%d" y="28" fill="%s" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif" font-size="11" font-weight="600">%s</text>
  <text x="20" y="65" fill="%s" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="%.1f" font-weight="700">%s</text>
  <text x="20" y="86" fill="%s" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif" font-size="11">%s: <tspan fill="%s" font-weight="500">%s</tspan></text>
  <text x="20" y="104" fill="%s" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif" font-size="11">%s: <tspan fill="%s" font-weight="500">%s</tspan></text>
%s  <line x1="20" y1="159" x2="440" y2="159" stroke="%s" stroke-width="1"/>
  <text x="20" y="174" fill="%s" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif" font-size="10.5">%s</text>
  <text x="440" y="174" text-anchor="end" fill="%s" font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="10.5" font-weight="600">%s</text>
</svg>`,
		width, height, width, height, xmlEsc(aria),
		pal.BgStart, pal.BgEnd,
		width-1, height-1, pal.Border,
		pal.Accent, pal.Accent, pal.Accent, pal.Accent, pal.Accent, pal.Accent,
		pal.Title, pal.Accent,
		badgeX, badgeWidth, pal.PanelBg, pal.PanelBorder,
		badgeX+11, dotColor,
		badgeX+20, pal.Text, xmlEsc(badgeText),
		pal.Title, ipSize, xmlEsc(truncateDisplay(ipDisplay, 38)),
		pal.Subtle, xmlEsc(labelLoc), pal.Text, xmlEsc(truncateDisplay(loc, 38)),
		pal.Subtle, xmlEsc(labelOrg), pal.Text, xmlEsc(truncateDisplay(orgLine, 36)),
		metricsSVG.String(),
		pal.PanelBorder,
		pal.Subtle, xmlEsc(footerLeft),
		pal.Accent, xmlEsc(footerRight),
	)
}

func displayWidth(s string) int {
	w := 0
	for _, r := range s {
		if r > 0x2E7F {
			w += 2
		} else {
			w++
		}
	}
	return w
}

func clampInt(v, lo, hi int) int {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}
