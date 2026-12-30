package handler

import (
	"detect-radar/internal/i18n"
	"detect-radar/internal/ipintel"
	"detect-radar/internal/util"

	"github.com/gofiber/fiber/v2"
)

type SplitHandler struct {
	ipIntel *ipintel.IPIntelService
}

func NewSplitHandler(ipIntel *ipintel.IPIntelService) *SplitHandler {
	return &SplitHandler{ipIntel: ipIntel}
}

func (h *SplitHandler) LookupExits(c *fiber.Ctx) error {
	var req ipintel.SplitExitLookupRequest
	if err := c.BodyParser(&req); err != nil || len(req.IPs) > ipintel.MaxSplitExitLookupIPs {
		return util.InvalidParameter(c, i18n.TC(c, "err.split_invalid_ips"))
	}
	setNoStoreHeaders(c)
	return c.JSON(ipintel.LookupSplitExits(c.Context(), h.ipIntel, req.IPs, i18n.Resolve(c)))
}
