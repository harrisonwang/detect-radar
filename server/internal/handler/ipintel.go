package handler

import (
	"context"
	"detect-radar/internal/ipintel"
	"detect-radar/internal/netprobe"
	"detect-radar/internal/reputation"
	"errors"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/gofiber/fiber/v2"

	"detect-radar/internal/i18n"
	"detect-radar/internal/model"
	"detect-radar/internal/util"
)

const cliReputationTimeout = 1500 * time.Millisecond

type IPIntelHandler struct {
	svc             *ipintel.IPIntelService
	lookupSvc       *ipintel.IPLookupService
	inspectTCP      func(*fiber.Ctx) *netprobe.TCPConnMeta
	reputationCheck func(context.Context, string) *model.ReputationResult
}

func NewIPIntelHandler(svc *ipintel.IPIntelService) *IPIntelHandler {
	return &IPIntelHandler{
		svc:        svc,
		inspectTCP: inspectRequestTCPConnection,
	}
}

func (h *IPIntelHandler) SetLookupService(lookup *ipintel.IPLookupService) {
	h.lookupSvc = lookup
}

func (h *IPIntelHandler) SetReputationService(rep *reputation.ReputationService) {
	if rep == nil {
		h.reputationCheck = nil
		return
	}
	h.reputationCheck = rep.Check
}

func inspectRequestTCPConnection(c *fiber.Ctx) *netprobe.TCPConnMeta {
	if !c.IsProxyTrusted() {
		return nil
	}
	clientIP := strings.TrimSpace(c.Get("X-Real-IP"))
	if clientIP == "" {
		clientIP = c.IP()
	}
	if meta, ok := netprobe.InspectTCPConnection(clientIP, c.Get("X-Client-Port"), c.Get("X-Server-Addr"), c.Get("X-Server-Port")); ok {
		return &meta
	}
	return nil
}

func (h *IPIntelHandler) inspectConnection(c *fiber.Ctx, intel *model.IPIntel) *model.TCPConnectionInfo {
	if intel == nil || intel.UsageType == model.UsageTypePrivate {
		return nil
	}
	fn := h.inspectTCP
	if fn == nil {
		fn = inspectRequestTCPConnection
	}
	return netprobe.BuildTCPConnectionInfo(fn(c), intel)
}

func privateIPResponse(ip string) *model.IPIntel {
	return &model.IPIntel{
		IP:           ip,
		Country:      "LOCAL",
		CountryName:  "Private Network",
		City:         "Local",
		GeoZH:        &model.LocalizedGeo{CountryName: "内网地址", City: "本地"},
		GeoEN:        &model.LocalizedGeo{CountryName: "Private Network", City: "Local"},
		UsageType:    model.UsageTypePrivate,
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
	opts := ipintel.LookupOptions{
		DeepScan:  deepScan,
		LocalOnly: !deepScan,
	}
	if !c.QueryBool("radar", true) {
		opts.RadarMode = ipintel.RadarSkip
	} else {
		opts.RadarMode = ipintel.RadarDefault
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
		log.Printf("[IPIntel] lookup failed for %s: %v", c.IP(), err)
		return util.InternalError(c, i18n.TC(c, "err.lookup_failed"))
	}

	setNoStoreHeaders(c)

	projected := ipintel.ProjectIPIntel(intel, i18n.Resolve(c))
	projected.Connection = h.inspectConnection(c, intel)
	return c.JSON(projected)
}

func (h *IPIntelHandler) LookupIP(c *fiber.Ctx) error {
	if h.lookupSvc == nil || !h.lookupSvc.HasServing() {
		return util.RFC7807Error(
			c,
			util.ProblemTypeServiceUnavailable,
			i18n.TC(c, "err.title.internal"),
			fiber.StatusServiceUnavailable,
			"offline IP serving database is not configured",
		)
	}

	rawTarget := strings.TrimSpace(c.Query("ip", ""))
	if rawTarget == "" {
		rawTarget = strings.TrimSpace(c.Query("q", ""))
	}

	clientIP := util.CanonicalIP(c.IP())
	isSelf := false
	targetIP := rawTarget
	if targetIP == "" {
		targetIP = clientIP
		isSelf = true
	} else if clientIP != "" && util.CanonicalIP(targetIP) == clientIP {
		isSelf = true
	}

	res, err := h.lookupSvc.Lookup(c.Context(), targetIP, i18n.Resolve(c), isSelf)
	if err != nil {
		if errors.Is(err, ipintel.ErrServingInvalidIP) || errors.Is(err, ipintel.ErrServingNonPublicIP) {
			return util.InvalidParameter(c, err.Error())
		}
		log.Printf("[IPLookup] lookup failed for %q: %v", targetIP, err)
		return util.InternalError(c, i18n.TC(c, "err.lookup_failed"))
	}

	setNoStoreHeaders(c)
	return c.JSON(res)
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
	lang := i18n.Resolve(c)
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
		log.Printf("[IPIntel] text lookup failed for %s: %v", c.IP(), err)
		return c.Status(fiber.StatusInternalServerError).SendString(i18n.T(lang, "err.lookup_failed") + "\n")
	}

	projected := ipintel.ProjectIPIntel(intel, lang)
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
