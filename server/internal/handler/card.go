package handler

import (
	"bytes"
	"detect-radar/internal/ipintel"
	"embed"
	"html/template"
	"strings"

	"github.com/gofiber/fiber/v2"

	"detect-radar/internal/i18n"
	"detect-radar/internal/model"
	"detect-radar/internal/util"
)

const svgXMLHeader = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"

//go:embed templates/*.svg.tmpl
var cardTemplatesFS embed.FS

var cardTemplates = template.Must(template.ParseFS(cardTemplatesFS, "templates/*.svg.tmpl"))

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

type errorCardData struct {
	Height     int
	RectHeight int
	Message    string
	BrandURL   string
	Pal        cardPalette
}

type compactCardData struct {
	Width      int
	Height     int
	RectWidth  int
	RectHeight int
	Aria       string
	DotColor   string
	IPSize     int
	IP         string
	SubLine    string
	MetaLine   string
	BrandURL   string
	Pal        cardPalette
}

type standardCardData struct {
	Width         int
	Height        int
	RectWidth     int
	RectHeight    int
	Aria          string
	DotColor      string
	BadgeX        int
	BadgeWidth    int
	BadgeDotX     int
	BadgeTextX    int
	BadgeText     string
	IPSize        string
	IP            string
	LabelLoc      string
	Loc           string
	LabelOrg      string
	OrgLine       string
	HasRadar      bool
	LabelRadar    string
	RadarBarW     string
	RadarFillW    string
	RadarBarColor string
	RadarPct      string
	HasMTU        bool
	MTUX          int
	MTUAnchor     string
	LabelMTU      string
	MTUVal        string
	FooterLeft    string
	FooterRight   string
	Pal           cardPalette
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

func executeCardTemplate(name string, data any) string {
	var buf bytes.Buffer
	buf.WriteString(svgXMLHeader)
	_ = cardTemplates.ExecuteTemplate(&buf, name, data)
	return buf.String()
}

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
		Lang:      i18n.Resolve(c),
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
	radarMode := ipintel.RadarCacheOnly
	if !showRadar {
		radarMode = ipintel.RadarSkip
	}
	return h.svc.Lookup(c.Context(), clientIP, ipintel.LookupOptions{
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

	intel, err := h.resolveLocalClientIPIntel(c, opts.ShowRadar)
	if err != nil {
		return c.Status(fiber.StatusOK).SendString(renderErrorCardSVG(opts))
	}

	projected := ipintel.ProjectIPIntel(intel, opts.Lang)
	projected.Connection = h.inspectConnection(c, intel)
	return c.Status(fiber.StatusOK).SendString(renderIPCardSVG(projected, opts))
}
