package handler

import (
	"detect-radar/internal/i18n"
	"detect-radar/internal/service"
	"detect-radar/internal/util"

	"github.com/gofiber/fiber/v2"
)

type SplitHandler struct {
	ipIntel *service.IPIntelService
}

func NewSplitHandler(ipIntel *service.IPIntelService) *SplitHandler {
	return &SplitHandler{ipIntel: ipIntel}
}

func (h *SplitHandler) LookupExits(c *fiber.Ctx) error {
	var req service.SplitExitLookupRequest
	if err := c.BodyParser(&req); err != nil || len(req.IPs) > service.MaxSplitExitLookupIPs {
		return util.InvalidParameter(c, i18n.TC(c, "err.split_invalid_ips"))
	}
	setNoStoreHeaders(c)
	return c.JSON(service.LookupSplitExits(c.Context(), h.ipIntel, req.IPs, i18n.Resolve(c)))
}
