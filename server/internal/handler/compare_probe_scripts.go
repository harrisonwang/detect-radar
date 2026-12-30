package handler

import (
	_ "embed"
	"strings"

	"github.com/gofiber/fiber/v2"

	"detect-radar/internal/compare"
	"detect-radar/internal/i18n"
)

const (
	probeScriptOriginPlaceholder = "__DETECTRADAR_ORIGIN__"
	probeScriptCodePlaceholder   = "__DETECTRADAR_CODE__"
)

//go:embed scripts/probe.sh
var probeScriptSHTemplate string

//go:embed scripts/probe.ps1
var probeScriptPS1Template string

func renderProbeScript(tmpl, origin, code string) string {
	s := strings.ReplaceAll(tmpl, probeScriptOriginPlaceholder, origin)
	return strings.ReplaceAll(s, probeScriptCodePlaceholder, code)
}

func (h *CompareHandler) ServeProbeScriptSH(c *fiber.Ctx) error {
	origin := h.publicCompareOrigin(c)
	body := renderProbeScript(probeScriptSHTemplate, origin, "")
	c.Set("Content-Type", "text/plain; charset=utf-8")
	c.Set("Cache-Control", "public, max-age=300")
	c.Set("X-Robots-Tag", "noindex, nofollow")
	return c.SendString(body)
}

func (h *CompareHandler) ServeProbeScriptPS1(c *fiber.Ctx) error {
	origin := h.publicCompareOrigin(c)
	body := renderProbeScript(probeScriptPS1Template, origin, "")
	c.Set("Content-Type", "text/plain; charset=utf-8")
	c.Set("Cache-Control", "public, max-age=300")
	c.Set("X-Robots-Tag", "noindex, nofollow")
	return c.SendString(body)
}

func (h *CompareHandler) ServeBoundProbeScript(c *fiber.Ctx, rawCode string, ext string) error {
	code := strings.ToLower(strings.TrimSpace(rawCode))
	if !compare.IsValidCompareCode(code) {
		return sendCompareNotFound(c, i18n.Match(strings.TrimSpace(c.Query("lang"))), false)
	}
	tmpl := probeScriptSHTemplate
	if ext == "ps1" {
		tmpl = probeScriptPS1Template
	}
	setNoStoreHeaders(c)
	c.Set("Content-Type", "text/plain; charset=utf-8")
	c.Set("X-Robots-Tag", "noindex, nofollow")
	return c.SendString(renderProbeScript(tmpl, h.publicCompareOrigin(c), code))
}
