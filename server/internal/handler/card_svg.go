package handler

import (
	"fmt"
	"math"
	"strings"
	"unicode/utf8"

	"detect-radar/internal/i18n"
	"detect-radar/internal/model"
	"detect-radar/internal/util"
)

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
	if intel.IsVPN || intel.IsProxy || intel.IsTor || intel.IsResidentialProxy || (intel.IsRelay && !intel.IsICloudPrivateRelay()) {
		return pal.DotRed
	}
	switch intel.EffectiveIPType() {
	case model.IPUsageHosting, model.IPUsageRelay:
		return pal.DotAmber
	case model.IPUsageResidential, model.IPUsageISP, model.IPUsageCellular, model.IPUsageEducation, model.IPUsageBusiness, model.IPUsageGovernment, model.IPUsageSatellite, model.IPUsageTraveler:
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

func formatCardIP(intel *model.IPIntel, mask bool) string {
	if intel == nil || strings.TrimSpace(intel.IP) == "" {
		return "—"
	}
	if mask && intel.UsageType != model.UsageTypePrivate {
		return maskDisplayIP(intel.IP)
	}
	return intel.IP
}

func formatCardOperator(intel *model.IPIntel, lang string) string {
	if intel == nil {
		return i18n.T(lang, "common.unknown")
	}
	operator := strings.TrimSpace(intel.ISP)
	if operator == "" {
		operator = strings.TrimSpace(intel.Org)
	}
	asn := util.FormatDisplayASN(intel.ASN)
	if operator == "" && asn == "" {
		return i18n.T(lang, "common.unknown")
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
	height := 184
	if opts.Style == "compact" {
		height = 92
	}
	return executeCardTemplate("card_error.svg.tmpl", errorCardData{
		Height:     height,
		RectHeight: height - 1,
		Message:    i18n.T(opts.Lang, "card.error"),
		BrandURL:   i18n.T(opts.Lang, "common.site_display"),
		Pal:        cardPaletteFor(opts.Theme),
	})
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
	subLine := strings.Join([]string{truncateDisplay(loc, 20), truncateDisplay(orgLine, 26)}, " · ")

	metaParts := []string{typeLabel}
	if hasRadar {
		metaParts = append(metaParts, i18n.T(opts.Lang, "card.compact_human", "pct", fmt.Sprintf("%.0f", radarPct)))
	}
	if hasMTU {
		metaParts = append(metaParts, fmt.Sprintf("MTU %d", intel.Connection.EstMTU))
	}

	return executeCardTemplate("card_compact.svg.tmpl", compactCardData{
		Width:      width,
		Height:     height,
		RectWidth:  width - 1,
		RectHeight: height - 1,
		Aria:       fmt.Sprintf("DetectRadar: %s, %s", ipDisplay, typeLabel),
		DotColor:   dotColor,
		IPSize:     ipSize,
		IP:         truncateDisplay(ipDisplay, 32),
		SubLine:    truncateDisplay(subLine, 48),
		MetaLine:   truncateDisplay(strings.Join(metaParts, " · "), 40),
		BrandURL:   i18n.T(opts.Lang, "common.site_display"),
		Pal:        pal,
	})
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

	data := standardCardData{
		Width:       width,
		Height:      height,
		RectWidth:   width - 1,
		RectHeight:  height - 1,
		Aria:        fmt.Sprintf("DetectRadar: %s · %s · %s", ipDisplay, loc, typeLabel),
		DotColor:    dotColor,
		BadgeX:      badgeX,
		BadgeWidth:  badgeWidth,
		BadgeDotX:   badgeX + 11,
		BadgeTextX:  badgeX + 20,
		BadgeText:   badgeText,
		IPSize:      fmt.Sprintf("%.1f", ipSize),
		IP:          truncateDisplay(ipDisplay, 38),
		LabelLoc:    i18n.T(opts.Lang, "card.label.location"),
		Loc:         truncateDisplay(loc, 38),
		LabelOrg:    i18n.T(opts.Lang, "card.label.isp"),
		OrgLine:     truncateDisplay(orgLine, 36),
		HasRadar:    hasRadar,
		HasMTU:      hasMTU,
		FooterLeft:  i18n.T(opts.Lang, "card.footer"),
		FooterRight: i18n.T(opts.Lang, "common.site_display"),
		Pal:         pal,
	}

	if hasRadar {
		barW := 96.0
		fillW := math.Max(3.0, math.Round(barW*(radarPct/100.0)*10)/10)
		barColor := pal.DotGreen
		if radarPct < 30 {
			barColor = pal.DotRed
		} else if radarPct < 60 {
			barColor = pal.DotAmber
		}
		data.LabelRadar = i18n.T(opts.Lang, "card.label.human_ratio")
		data.RadarBarW = fmt.Sprintf("%.0f", barW)
		data.RadarFillW = fmt.Sprintf("%.1f", fillW)
		data.RadarBarColor = barColor
		data.RadarPct = fmt.Sprintf("%.1f", radarPct)
	}

	if hasMTU {
		data.MTUX = 428
		data.MTUAnchor = "end"
		if !hasRadar {
			data.MTUX = 32
			data.MTUAnchor = "start"
		}
		data.LabelMTU = i18n.T(opts.Lang, "card.label.mtu")
		data.MTUVal = fmt.Sprintf("%d", intel.Connection.EstMTU)
		if intel.Connection.PeerMSS > 0 {
			data.MTUVal = fmt.Sprintf("%d (MSS %d)", intel.Connection.EstMTU, intel.Connection.PeerMSS)
		}
	}

	return executeCardTemplate("card_standard.svg.tmpl", data)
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
