package handler

import (
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/gofiber/fiber/v2"

	"detect-radar/internal/model"
	"detect-radar/internal/service"
	"detect-radar/internal/util"
)

type CompareHandler struct {
	compare    *service.CompareService
	ipIntel    *service.IPIntelService
	scans      *service.ScanService
	inspectTCP func(*fiber.Ctx) *service.TCPConnMeta
}

func NewCompareHandler(compare *service.CompareService, ipIntel *service.IPIntelService, scans *service.ScanService) *CompareHandler {
	return &CompareHandler{
		compare:    compare,
		ipIntel:    ipIntel,
		scans:      scans,
		inspectTCP: inspectRequestTCPConnection,
	}
}

type createCompareRequest struct {
	Lang   string `json:"lang"`
	ScanID string `json:"scan_id"`
}

type createCompareResponse struct {
	*service.CompareSession
	URL     string `json:"url"`
	Command string `json:"command"`
}

func (h *CompareHandler) resolveLocalIPIntel(c *fiber.Ctx) (*model.IPIntel, error) {
	clientIP := util.CanonicalIP(c.IP())
	if util.IsPrivateIP(clientIP) {
		return privateIPResponse(clientIP), nil
	}
	return h.ipIntel.Lookup(c.Context(), clientIP, service.LookupOptions{LocalOnly: true})
}

func (h *CompareHandler) inspectConn(c *fiber.Ctx, intel *model.IPIntel) *model.TCPConnectionInfo {
	if intel == nil || intel.UsageType == "private" {
		return nil
	}
	fn := h.inspectTCP
	if fn == nil {
		fn = inspectRequestTCPConnection
	}
	return service.BuildTCPConnectionInfo(fn(c), intel)
}

func (h *CompareHandler) fallbackConnFromScan(scanID string, clientIP string, intel *model.IPIntel) *model.TCPConnectionInfo {
	if h.scans == nil || !util.IsValidScanID(scanID) || intel == nil || intel.UsageType == "private" {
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
	meta := &service.TCPConnMeta{
		PeerMSS:    rtt.PeerMSS,
		EstMTU:     rtt.EstMTU,
		ServerMTU:  rtt.ServerMTU,
		MTUClamped: rtt.MTUClamped,
		IPVersion:  rtt.IPVersion,
	}
	return service.BuildTCPConnectionInfo(meta, intel)
}

func publicCompareOrigin(c *fiber.Ctx) string {
	host := strings.ToLower(strings.TrimSpace(c.Hostname()))
	switch {
	case host == "detectradar.com" || strings.HasSuffix(host, ".detectradar.com"):
		return "https://" + host
	case host == "localhost" || host == "127.0.0.1":
		return c.Protocol() + "://" + c.Get("Host")
	default:
		return "https://detectradar.com"
	}
}

func (h *CompareHandler) CreateSession(c *fiber.Ctx) error {
	var req createCompareRequest
	if len(c.Body()) > 0 {
		if err := c.BodyParser(&req); err != nil {
			return util.InvalidParameter(c, util.Localized(c, "请求内容无效", "Invalid request body"))
		}
	}

	lang := util.ResolveLang(c)
	if strings.EqualFold(strings.TrimSpace(req.Lang), util.LangEN) {
		lang = util.LangEN
	} else if strings.EqualFold(strings.TrimSpace(req.Lang), util.LangZH) {
		lang = util.LangZH
	}

	intel, err := h.resolveLocalIPIntel(c)
	if err != nil {
		return util.InternalError(c, err.Error())
	}

	conn := h.inspectConn(c, intel)
	if conn == nil && req.ScanID != "" {
		conn = h.fallbackConnFromScan(req.ScanID, intel.IP, intel)
	}

	sess, err := h.compare.Create(intel, conn, lang)
	if err != nil {
		return util.InternalError(c, err.Error())
	}

	origin := publicCompareOrigin(c)
	url := origin + "/c/" + sess.Code

	setNoStoreHeaders(c)
	c.Set("X-Robots-Tag", "noindex, nofollow")
	return c.Status(fiber.StatusCreated).JSON(createCompareResponse{
		CompareSession: sess,
		URL:            url,
		Command:        "curl -s " + url,
	})
}

func (h *CompareHandler) GetSession(c *fiber.Ctx) error {
	code := strings.ToLower(strings.TrimSpace(c.Params("code")))
	if !service.IsValidCompareCode(code) {
		return util.ResourceNotFound(c, util.Localized(c, "配对码无效或已过期", "Pairing code not found or expired"))
	}

	langOverride := strings.TrimSpace(c.Query("lang"))
	sess, ok := h.compare.Get(code, langOverride)
	if !ok {
		return util.ResourceNotFound(c, util.Localized(c, "配对码不存在或已过期", "Pairing code not found or expired"))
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

func (h *CompareHandler) SubmitTerminal(c *fiber.Ctx) error {
	code := strings.ToLower(strings.TrimSpace(c.Params("code")))
	langOverride := strings.TrimSpace(c.Query("lang"))
	wantJSON := wantsCompareJSON(c)

	setNoStoreHeaders(c)
	c.Set("X-Robots-Tag", "noindex, nofollow")
	c.Set("Vary", "Accept")

	if !service.IsValidCompareCode(code) {
		return sendCompareNotFound(c, langOverride, wantJSON)
	}

	intel, err := h.resolveLocalIPIntel(c)
	if err != nil {
		if wantJSON {
			return util.InternalError(c, err.Error())
		}
		c.Set("Content-Type", "text/plain; charset=utf-8")
		if strings.EqualFold(langOverride, util.LangEN) {
			return c.Status(http.StatusInternalServerError).SendString("Lookup failed. Please try again later.\n")
		}
		return c.Status(http.StatusInternalServerError).SendString("查询失败，请稍后重试\n")
	}

	conn := h.inspectConn(c, intel)
	sess, err := h.compare.RecordTerminal(code, intel, conn, langOverride)
	if err != nil {
		if errors.Is(err, service.ErrCompareNotFound) {
			return sendCompareNotFound(c, langOverride, wantJSON)
		}
		if errors.Is(err, service.ErrCompareUpdateLimit) {
			if wantJSON {
				return util.Error(c, fiber.StatusTooManyRequests, "Update limit reached", "Generate a new pairing code in your browser")
			}
			c.Set("Content-Type", "text/plain; charset=utf-8")
			if strings.EqualFold(langOverride, util.LangEN) {
				return c.Status(fiber.StatusTooManyRequests).SendString("This pairing code reached its retry limit. Generate a new code in your browser.\n")
			}
			return c.Status(fiber.StatusTooManyRequests).SendString("该配对码已达复测次数上限，请在网页端重新生成配对码。\n")
		}
		return util.InternalError(c, err.Error())
	}

	if wantJSON {
		return c.JSON(sess)
	}

	c.Set("Content-Type", "text/plain; charset=utf-8")
	return c.SendString(formatCompareText(sess))
}

func sendCompareNotFound(c *fiber.Ctx, langOverride string, wantJSON bool) error {
	if wantJSON {
		return util.ResourceNotFound(c, util.Localized(c, "配对码不存在或已过期", "Pairing code not found or expired"))
	}
	c.Set("Content-Type", "text/plain; charset=utf-8")
	if strings.EqualFold(langOverride, util.LangEN) {
		return c.Status(fiber.StatusNotFound).SendString("Pairing code not found or expired (valid for 5 minutes). Generate a new one in your browser.\n")
	}
	return c.Status(fiber.StatusNotFound).SendString("配对码不存在或已过期（有效期 5 分钟），请在网页端重新生成。\n")
}

func formatCompareEndpointLine(ep *service.CompareEndpoint, lang string) string {
	if ep == nil {
		if lang == util.LangEN {
			return "Unavailable"
		}
		return "未获取"
	}
	parts := []string{ep.IP}

	loc := formatCompareLocation(ep, lang)
	if loc != "" {
		parts = append(parts, loc)
	}

	op := strings.TrimSpace(ep.ISP)
	if op == "" {
		op = strings.TrimSpace(ep.Org)
	}
	if op != "" && ep.ASN != "" {
		parts = append(parts, fmt.Sprintf("%s (%s)", op, ep.ASN))
	} else if op != "" {
		parts = append(parts, op)
	} else if ep.ASN != "" {
		parts = append(parts, ep.ASN)
	}

	parts = append(parts, formatCompareTypeShort(ep, lang))

	if ep.Connection != nil && ep.Connection.EstMTU > 0 {
		parts = append(parts, fmt.Sprintf("MTU %d", ep.Connection.EstMTU))
	}

	return strings.Join(parts, " · ")
}

func formatCompareLocation(ep *service.CompareEndpoint, lang string) string {
	if ep.UsageType == "private" || ep.Country == "LOCAL" {
		if lang == util.LangEN {
			return "Private Network"
		}
		return "内网地址"
	}
	var parts []string
	seen := make(map[string]struct{}, 3)
	for _, raw := range []string{ep.CountryName, ep.Region, ep.City} {
		part := strings.TrimSpace(raw)
		if part == "" {
			continue
		}
		key := strings.ToLower(part)
		if _, exists := seen[key]; exists {
			continue
		}
		seen[key] = struct{}{}
		parts = append(parts, part)
	}
	loc := strings.Join(parts, " ")
	if loc == "" {
		return strings.TrimSpace(ep.Country)
	}
	if cc := strings.TrimSpace(ep.Country); cc != "" && cc != "LOCAL" && !strings.EqualFold(loc, cc) {
		return fmt.Sprintf("%s (%s)", loc, cc)
	}
	return loc
}

func formatCompareTypeShort(ep *service.CompareEndpoint, lang string) string {
	if lang == util.LangEN {
		switch ep.UsageType {
		case "private":
			return "Private"
		case "hosting":
			return "Datacenter"
		case "isp":
			if ep.IsMobile {
				return "Mobile"
			}
			return "Residential / ISP"
		default:
			return "Unclassified"
		}
	}
	switch ep.UsageType {
	case "private":
		return "内网地址"
	case "hosting":
		return "机房 IP"
	case "isp":
		if ep.IsMobile {
			return "移动网络"
		}
		return "普通宽带"
	default:
		return "类型未定"
	}
}

func formatCompareVerdictAndHint(diff *service.CompareDiff, lang string) (string, string) {
	if diff == nil {
		if lang == util.LangEN {
			return "Waiting for terminal", ""
		}
		return "等待终端连接", ""
	}
	if lang == util.LangEN {
		switch diff.Reason {
		case "exact_match":
			return "Same exit IP", "Browser and terminal share the exact same exit IP."
		case "same_ipv6_prefix":
			return "Same network (IPv6 /64)", "Browser and terminal share the same IPv6 /64 prefix."
		case "dual_stack_same_network":
			return "Same network (IPv4 / IPv6)", "One side used IPv4 and the other used IPv6 on the same network."
		case "same_asn_different_ip":
			return "Same network, different IP", "Same region and ASN, different exit IP (typical of rotating proxy pools or CGNAT)."
		case "browser_proxy_terminal_direct":
			return "Split egress (browser proxied, terminal direct)", "Your browser uses a datacenter/proxy exit while the terminal went direct. Check HTTPS_PROXY / ALL_PROXY or enable TUN mode."
		case "terminal_proxy_browser_direct":
			return "Split egress (terminal proxied, browser direct)", "Your terminal uses a datacenter/proxy exit while the browser went direct. Check terminal proxy env vars or browser proxy rules."
		case "different_region":
			return "Split egress (different regions)", "Browser and terminal exited in different regions; check proxy routing rules or per-app proxy configuration."
		case "different_network":
			return "Split egress (different networks)", "Browser and terminal exited through different ASNs/providers; check proxy routing rules or terminal env vars."
		case "private_ip":
			return "Inconclusive (private IP)", "At least one side resolved to a private/local address."
		default:
			return "Inconclusive", "Could not compare browser and terminal exits."
		}
	}

	switch diff.Reason {
	case "exact_match":
		return "双端出口一致", "浏览器与当前终端使用完全相同的出口 IP。"
	case "same_ipv6_prefix":
		return "同网段一致（IPv6 /64）", "浏览器与终端位于同一 IPv6 /64 网段。"
	case "dual_stack_same_network":
		return "同网络双栈出口（IPv4 / IPv6）", "一端走 IPv4、另一端走 IPv6，归属同一网络。"
	case "same_asn_different_ip":
		return "同网络不同地址", "双端归属同一地区和运营商/ASN，但出口 IP 不同（常见于动态代理池或共享出口）。"
	case "browser_proxy_terminal_direct":
		return "双端出口不一致（浏览器走机房/代理，终端走直连）", "常见原因：仅开启了系统代理，终端未设置 HTTPS_PROXY/ALL_PROXY，或代理未开启 TUN 模式。"
	case "terminal_proxy_browser_direct":
		return "双端出口不一致（终端走机房/代理，浏览器走直连）", "常见原因：终端配置了代理环境变量，但浏览器未走代理或站点命中了直连规则。"
	case "different_region":
		return "双端出口不一致（地区不同）", "浏览器与终端落在不同地区，请检查代理分流规则、不同节点配置或终端代理环境变量。"
	case "different_network":
		return "双端出口不一致（网络不同）", "浏览器与终端经不同运营商/ASN 出网，请检查代理分流规则或终端代理环境变量。"
	case "private_ip":
		return "无法判断（含内网地址）", "至少一端解析为内网地址，无法比对公网出口。"
	default:
		return "无法判断", "缺少足够信息比对浏览器与终端出口。"
	}
}

func formatCompareText(sess *service.CompareSession) string {
	lang := sess.Lang
	verdict, hint := formatCompareVerdictAndHint(sess.Comparison, lang)
	var b strings.Builder

	if lang == util.LangEN {
		b.WriteString("DetectRadar · Browser vs. Terminal Egress\n")
		fmt.Fprintf(&b, "Verdict:  %s\n", verdict)
		fmt.Fprintf(&b, "Browser:  %s\n", formatCompareEndpointLine(sess.Browser, lang))
		fmt.Fprintf(&b, "Terminal: %s\n", formatCompareEndpointLine(sess.Terminal, lang))
		if sess.Comparison != nil && sess.Comparison.MTUAsymmetry {
			fmt.Fprintf(&b, "MTU Diff: Browser %d vs. Terminal %d (asymmetric tunnel/link path)\n",
				sess.Comparison.BrowserEstMTU, sess.Comparison.TerminalEstMTU)
		}
		if hint != "" {
			fmt.Fprintf(&b, "Hint:     %s\n", hint)
		}
		b.WriteString("Web Sync: Result sent back to the browser tab that created this code.\n")
		return b.String()
	}

	b.WriteString("DetectRadar · 浏览器 vs 终端出口对比\n")
	fmt.Fprintf(&b, "结论:     %s\n", verdict)
	fmt.Fprintf(&b, "浏览器:   %s\n", formatCompareEndpointLine(sess.Browser, lang))
	fmt.Fprintf(&b, "终端:     %s\n", formatCompareEndpointLine(sess.Terminal, lang))
	if sess.Comparison != nil && sess.Comparison.MTUAsymmetry {
		fmt.Fprintf(&b, "MTU 差异: 浏览器 %d vs 终端 %d（双端链路封装不一致）\n",
			sess.Comparison.BrowserEstMTU, sess.Comparison.TerminalEstMTU)
	}
	if hint != "" {
		fmt.Fprintf(&b, "排查提示: %s\n", hint)
	}
	b.WriteString("网页同步: 已回传至发起对比的浏览器页面\n")
	return b.String()
}
