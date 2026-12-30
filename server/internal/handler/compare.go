package handler

import (
	"detect-radar/internal/ipintel"
	"detect-radar/internal/netprobe"
	"encoding/json"
	"errors"
	"log"
	"net"
	"net/http"
	"strconv"
	"strings"

	"github.com/gofiber/fiber/v2"

	"detect-radar/internal/compare"
	"detect-radar/internal/i18n"
	"detect-radar/internal/model"
	"detect-radar/internal/scan"
	"detect-radar/internal/util"
)

const maxCompareDiagnosticsBodyBytes = 16 * 1024

type CompareHandler struct {
	compare        *compare.CompareService
	ipIntel        *ipintel.IPIntelService
	scans          *scan.ScanService
	inspectTCP     func(*fiber.Ctx) *netprobe.TCPConnMeta
	allowedOrigins map[string]struct{}
}

func NewCompareHandler(compare *compare.CompareService, ipIntel *ipintel.IPIntelService, scans *scan.ScanService) *CompareHandler {
	return &CompareHandler{
		compare:    compare,
		ipIntel:    ipIntel,
		scans:      scans,
		inspectTCP: inspectRequestTCPConnection,
	}
}

func (h *CompareHandler) SetAllowedOrigins(origins []string) {
	if len(origins) == 0 {
		h.allowedOrigins = nil
		return
	}
	set := make(map[string]struct{}, len(origins))
	for _, raw := range origins {
		trimmed := strings.TrimRight(strings.ToLower(strings.TrimSpace(raw)), "/")
		if strings.HasPrefix(trimmed, "https://") || strings.HasPrefix(trimmed, "http://") {
			set[trimmed] = struct{}{}
		}
	}
	h.allowedOrigins = set
}

type createCompareRequest struct {
	Lang   string `json:"lang"`
	ScanID string `json:"scan_id"`
}

type createCompareResponse struct {
	*compare.CompareSession
	URL     string `json:"url"`
	Command string `json:"command"`
}

func (h *CompareHandler) resolveLocalIPIntel(c *fiber.Ctx) (*model.IPIntel, error) {
	clientIP := util.CanonicalIP(c.IP())
	if util.IsPrivateIP(clientIP) {
		return privateIPResponse(clientIP), nil
	}
	return h.ipIntel.Lookup(c.Context(), clientIP, ipintel.LookupOptions{
		LocalOnly: true,
		RadarMode: ipintel.RadarSkip,
	})
}

func (h *CompareHandler) inspectConn(c *fiber.Ctx, intel *model.IPIntel) *model.TCPConnectionInfo {
	if intel == nil || intel.UsageType == model.UsageTypePrivate {
		return nil
	}
	fn := h.inspectTCP
	if fn == nil {
		fn = inspectRequestTCPConnection
	}
	return netprobe.BuildTCPConnectionInfo(fn(c), intel)
}

func (h *CompareHandler) fallbackConnFromScan(scanID string, clientIP string, intel *model.IPIntel) *model.TCPConnectionInfo {
	if h.scans == nil || !util.IsValidScanID(scanID) || intel == nil || intel.UsageType == model.UsageTypePrivate {
		return nil
	}
	scan, ok := h.scans.Get(scanID)
	if !ok || scan == nil {
		return nil
	}
	if util.CanonicalIP(scan.ServerData.ClientIP) != util.CanonicalIP(clientIP) {
		return nil
	}
	rtt := scan.Analysis.RTT
	if rtt.PeerMSS <= 0 || rtt.EstMTU <= 0 {
		return nil
	}
	meta := &netprobe.TCPConnMeta{
		PeerMSS:    rtt.PeerMSS,
		EstMTU:     rtt.EstMTU,
		ServerMTU:  rtt.ServerMTU,
		MTUClamped: rtt.MTUClamped,
		IPVersion:  rtt.IPVersion,
	}
	return netprobe.BuildTCPConnectionInfo(meta, intel)
}

func isSafeLocalHost(raw string) bool {
	if raw == "" {
		return false
	}
	host := strings.ToLower(raw)
	portStr := ""
	if strings.Contains(host, ":") {
		h, p, err := net.SplitHostPort(host)
		if err != nil {
			return false
		}
		host = h
		portStr = p
	}
	if host != "localhost" && host != "127.0.0.1" {
		return false
	}
	if portStr == "" {
		return true
	}
	n, err := strconv.Atoi(portStr)
	return err == nil && n >= 1 && n <= 65535
}

func (h *CompareHandler) publicCompareOrigin(c *fiber.Ctx) string {
	rawHost := strings.TrimSpace(c.Get("Host"))
	hostOnly := strings.ToLower(strings.TrimSpace(c.Hostname()))
	if hPart, _, err := net.SplitHostPort(hostOnly); err == nil {
		hostOnly = strings.ToLower(hPart)
	}
	if len(h.allowedOrigins) > 0 && hostOnly != "" {
		httpsOrigin := "https://" + hostOnly
		if _, ok := h.allowedOrigins[httpsOrigin]; ok {
			return httpsOrigin
		}
		if rawHost != "" {
			protoOrigin := c.Protocol() + "://" + strings.ToLower(rawHost)
			if _, ok := h.allowedOrigins[protoOrigin]; ok {
				return protoOrigin
			}
		}
	}
	switch {
	case hostOnly == "detectradar.com" || strings.HasSuffix(hostOnly, ".detectradar.com"):
		return "https://" + hostOnly
	case hostOnly == "localhost" || hostOnly == "127.0.0.1":
		if isSafeLocalHost(rawHost) {
			return c.Protocol() + "://" + strings.ToLower(rawHost)
		}
		return c.Protocol() + "://" + hostOnly
	default:
		return "https://detectradar.com"
	}
}

func (h *CompareHandler) CreateSession(c *fiber.Ctx) error {
	var req createCompareRequest
	if len(c.Body()) > 0 {
		if err := c.BodyParser(&req); err != nil {
			return util.InvalidParameter(c, i18n.TC(c, "err.invalid_body"))
		}
	}

	lang := i18n.Resolve(c)
	if reqLang := i18n.Normalize(req.Lang); reqLang != "" {
		lang = reqLang
	}

	intel, err := h.resolveLocalIPIntel(c)
	if err != nil {
		log.Printf("[Compare] lookup failed for %s: %v", c.IP(), err)
		return util.InternalError(c, i18n.T(lang, "err.lookup_failed"))
	}

	conn := h.inspectConn(c, intel)
	if conn == nil && req.ScanID != "" {
		conn = h.fallbackConnFromScan(req.ScanID, intel.IP, intel)
	}

	sess, err := h.compare.Create(intel, conn, lang)
	if err != nil {
		log.Printf("[Compare] create session failed: %v", err)
		return util.InternalError(c, i18n.T(lang, "err.compare_failed"))
	}

	origin := h.publicCompareOrigin(c)
	url := origin + "/c/" + sess.Code

	setNoStoreHeaders(c)
	c.Set("X-Robots-Tag", "noindex, nofollow")
	return c.Status(fiber.StatusCreated).JSON(createCompareResponse{
		CompareSession: sess,
		URL:            url,
		Command:        "curl -sS " + url,
	})
}

func (h *CompareHandler) GetSession(c *fiber.Ctx) error {
	code := strings.ToLower(strings.TrimSpace(c.Params("code")))
	if !compare.IsValidCompareCode(code) {
		return util.ResourceNotFound(c, i18n.TC(c, "err.compare_not_found"))
	}

	langOverride := strings.TrimSpace(c.Query("lang"))
	sess, ok := h.compare.Get(code, langOverride)
	if !ok {
		return util.ResourceNotFound(c, i18n.TC(c, "err.compare_not_found"))
	}

	setNoStoreHeaders(c)
	c.Set("X-Robots-Tag", "noindex, nofollow")
	return c.JSON(sess)
}

func wantsCompareJSON(c *fiber.Ctx) bool {
	if strings.EqualFold(strings.TrimSpace(c.Query("format")), "json") {
		return true
	}
	accept := strings.ToLower(strings.TrimSpace(c.Get("Accept")))
	return strings.Contains(accept, "application/json") && !strings.Contains(accept, "*/*") && !strings.Contains(accept, "text/plain")
}

type submitDiagnosticsEnvelope struct {
	Diagnostics     *compare.TerminalDiagnostics `json:"diagnostics"`
	Source          string                       `json:"source"`
	OS              string                       `json:"os"`
	Proxy           *compare.TerminalProxyInfo   `json:"proxy"`
	AIProbes        []compare.AIProbeItem        `json:"ai_probes"`
	PlatformRegions []compare.PlatformRegionItem `json:"platform_regions"`
}

func parseSubmitDiagnostics(c *fiber.Ctx) (*compare.TerminalDiagnostics, int, string) {
	if c.Method() != fiber.MethodPost || len(c.Body()) == 0 {
		return nil, 0, ""
	}
	body := c.Body()
	if len(body) > maxCompareDiagnosticsBodyBytes {
		return nil, fiber.StatusRequestEntityTooLarge, i18n.TC(c, "err.compare_diag_too_large")
	}
	var env submitDiagnosticsEnvelope
	if err := json.Unmarshal(body, &env); err != nil {
		return nil, fiber.StatusBadRequest, i18n.TC(c, "err.compare_diag_invalid")
	}
	if env.Diagnostics != nil {
		return env.Diagnostics, 0, ""
	}
	if env.Proxy != nil || len(env.AIProbes) > 0 || len(env.PlatformRegions) > 0 {
		return &compare.TerminalDiagnostics{
			Source:          env.Source,
			OS:              env.OS,
			Proxy:           env.Proxy,
			AIProbes:        env.AIProbes,
			PlatformRegions: env.PlatformRegions,
		}, 0, ""
	}
	return nil, 0, ""
}

func (h *CompareHandler) SubmitTerminal(c *fiber.Ctx) error {
	rawParam := strings.ToLower(strings.TrimSpace(c.Params("code")))
	if c.Method() == fiber.MethodGet {
		if strings.HasSuffix(rawParam, ".sh") {
			return h.ServeBoundProbeScript(c, strings.TrimSuffix(rawParam, ".sh"), "sh")
		}
		if strings.HasSuffix(rawParam, ".ps1") {
			return h.ServeBoundProbeScript(c, strings.TrimSuffix(rawParam, ".ps1"), "ps1")
		}
	}
	code := rawParam
	langOverride := strings.TrimSpace(c.Query("lang"))
	reqLang := i18n.Match(langOverride)
	wantJSON := wantsCompareJSON(c)

	setNoStoreHeaders(c)
	c.Set("X-Robots-Tag", "noindex, nofollow")
	c.Set("Vary", "Accept")

	if !compare.IsValidCompareCode(code) {
		return sendCompareNotFound(c, reqLang, wantJSON)
	}

	diag, parseStatus, parseMsg := parseSubmitDiagnostics(c)
	if parseStatus != 0 {
		if wantJSON {
			return util.Error(c, parseStatus, parseMsg, "")
		}
		c.Set("Content-Type", "text/plain; charset=utf-8")
		return c.Status(parseStatus).SendString(parseMsg + "\n")
	}

	intel, err := h.resolveLocalIPIntel(c)
	if err != nil {
		log.Printf("[Compare] terminal lookup failed for %s: %v", c.IP(), err)
		if wantJSON {
			return util.InternalError(c, i18n.T(reqLang, "err.lookup_failed"))
		}
		c.Set("Content-Type", "text/plain; charset=utf-8")
		return c.Status(http.StatusInternalServerError).SendString(i18n.T(reqLang, "err.lookup_failed") + "\n")
	}

	conn := h.inspectConn(c, intel)
	sess, err := h.compare.RecordTerminalWithDiagnostics(code, intel, conn, diag, langOverride)
	if err != nil {
		if errors.Is(err, compare.ErrCompareNotFound) {
			return sendCompareNotFound(c, reqLang, wantJSON)
		}
		if errors.Is(err, compare.ErrCompareUpdateLimit) {
			if wantJSON {
				return util.Error(c, fiber.StatusTooManyRequests, i18n.T(reqLang, "err.title.compare_limit"), i18n.T(reqLang, "err.compare_limit_detail"))
			}
			c.Set("Content-Type", "text/plain; charset=utf-8")
			return c.Status(fiber.StatusTooManyRequests).SendString(i18n.T(reqLang, "err.compare_limit_cli") + "\n")
		}
		log.Printf("[Compare] record terminal failed: %v", err)
		return util.InternalError(c, i18n.T(reqLang, "err.compare_failed"))
	}

	if wantJSON {
		return c.JSON(sess)
	}

	c.Set("Content-Type", "text/plain; charset=utf-8")
	return c.SendString(formatCompareText(sess))
}

func sendCompareNotFound(c *fiber.Ctx, lang string, wantJSON bool) error {
	if wantJSON {
		return util.ResourceNotFound(c, i18n.T(lang, "err.compare_not_found"))
	}
	c.Set("Content-Type", "text/plain; charset=utf-8")
	return c.Status(fiber.StatusNotFound).SendString(i18n.T(lang, "err.compare_not_found_cli") + "\n")
}
