package handler

import (
	_ "embed"
	"strings"

	"github.com/gofiber/fiber/v2"
)

const probeScriptOriginPlaceholder = "__DETECTRADAR_ORIGIN__"

//go:embed scripts/probe.sh
var probeScriptSHTemplate string

//go:embed scripts/probe.ps1
var probeScriptPS1Template string

func (h *CompareHandler) ServeProbeScriptSH(c *fiber.Ctx) error {
	origin := h.publicCompareOrigin(c)
	body := strings.ReplaceAll(probeScriptSHTemplate, probeScriptOriginPlaceholder, origin)
	c.Set("Content-Type", "text/plain; charset=utf-8")
	c.Set("Cache-Control", "public, max-age=300")
	c.Set("X-Robots-Tag", "noindex, nofollow")
	return c.SendString(body)
}

func (h *CompareHandler) ServeProbeScriptPS1(c *fiber.Ctx) error {
	origin := h.publicCompareOrigin(c)
	body := strings.ReplaceAll(probeScriptPS1Template, probeScriptOriginPlaceholder, origin)
	c.Set("Content-Type", "text/plain; charset=utf-8")
	c.Set("Cache-Control", "public, max-age=300")
	c.Set("X-Robots-Tag", "noindex, nofollow")
	return c.SendString(body)
}
