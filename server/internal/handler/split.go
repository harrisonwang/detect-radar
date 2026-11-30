package handler

import (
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
		return util.InvalidParameter(c, util.Localized(c, "出口地址列表无效或超出数量限制", "Invalid exit IP list or too many IPs"))
	}
	setNoStoreHeaders(c)
	return c.JSON(service.LookupSplitExits(c.Context(), h.ipIntel, req.IPs, util.ResolveLang(c)))
}
