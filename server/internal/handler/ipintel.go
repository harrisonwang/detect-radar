package handler

import (
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"

	"detect-radar/internal/model"
	"detect-radar/internal/service"
	"detect-radar/internal/util"
)

type IPIntelHandler struct {
	svc        *service.IPIntelService
	inspectTCP func(*fiber.Ctx) *service.TCPConnMeta
}

func NewIPIntelHandler(svc *service.IPIntelService) *IPIntelHandler {
	return &IPIntelHandler{
		svc:        svc,
		inspectTCP: inspectRequestTCPConnection,
	}
}

func inspectRequestTCPConnection(c *fiber.Ctx) *service.TCPConnMeta {
	if !c.IsProxyTrusted() {
		return nil
	}
	clientIP := strings.TrimSpace(c.Get("X-Real-IP"))
	if clientIP == "" {
		clientIP = c.IP()
	}
	if meta, ok := service.InspectTCPConnection(clientIP, c.Get("X-Client-Port"), c.Get("X-Server-Addr"), c.Get("X-Server-Port")); ok {
		return &meta
	}
	return nil
}

func (h *IPIntelHandler) inspectConnection(c *fiber.Ctx, intel *model.IPIntel) *model.TCPConnectionInfo {
	if intel == nil || intel.UsageType == "private" {
		return nil
	}
	fn := h.inspectTCP
	if fn == nil {
		fn = inspectRequestTCPConnection
	}
	return service.BuildTCPConnectionInfo(fn(c), intel)
}

func privateIPResponse(ip string) *model.IPIntel {
	return &model.IPIntel{
		IP:           ip,
		Country:      "LOCAL",
		CountryName:  "Private Network",
		City:         "Local",
		GeoZH:        &model.LocalizedGeo{CountryName: "内网地址", City: "本地"},
		GeoEN:        &model.LocalizedGeo{CountryName: "Private Network", City: "Local"},
		UsageType:    "private",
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

func (h *IPIntelHandler) resolveClientIPIntel(c *fiber.Ctx) (*model.IPIntel, error) {
	clientIP := util.CanonicalIP(c.IP())

	if util.IsPrivateIP(clientIP) {
		return privateIPResponse(clientIP), nil
	}

	deepScan := c.QueryBool("deep", false)
	opts := service.LookupOptions{
		DeepScan:  deepScan,
		LocalOnly: !deepScan,
	}
	if deepScan {
		opts.PreferSource = c.Query("source", "")
	}

	return h.svc.Lookup(c.Context(), clientIP, opts)
}

func (h *IPIntelHandler) GetMyIPIntel(c *fiber.Ctx) error {
	intel, err := h.resolveClientIPIntel(c)
	if err != nil {
		return util.InternalError(c, err.Error())
	}

	setNoStoreHeaders(c)

	projected := service.ProjectIPIntel(intel, util.ResolveLang(c))
	projected.Connection = h.inspectConnection(c, intel)
	return c.JSON(projected)
}

func (h *IPIntelHandler) GetMyIPText(c *fiber.Ctx) error {
	lang := util.ResolveLang(c)
	c.Set("Content-Type", "text/plain; charset=utf-8")
	setNoStoreHeaders(c)
	c.Set("X-Robots-Tag", "noindex, nofollow")
	c.Set("Vary", "User-Agent, Accept")

	intel, err := h.resolveClientIPIntel(c)
	if err != nil {
		if lang == util.LangEN {
			return c.Status(fiber.StatusInternalServerError).SendString("Lookup failed. Please try again later.\n")
		}
		return c.Status(fiber.StatusInternalServerError).SendString("查询失败，请稍后重试\n")
	}

	projected := service.ProjectIPIntel(intel, lang)
	projected.Connection = h.inspectConnection(c, intel)
	return c.SendString(formatIPIntelText(projected, lang))
}

func formatTCPConnectionCharacteristic(code, lang string) string {
	if lang == util.LangEN {
		switch code {
		case service.ConnCharPPPoE:
			return "PPPoE"
		case service.ConnCharLowMTU:
			return "Low MTU link"
		case service.ConnCharSuspectedTunneling:
			return "Suspected tunneling"
		default:
			return ""
		}
	}
	switch code {
	case service.ConnCharPPPoE:
		return "PPPoE 特征"
	case service.ConnCharLowMTU:
		return "低 MTU 链路"
	case service.ConnCharSuspectedTunneling:
		return "疑似隧道封装"
	default:
		return ""
	}
}

func formatTCPConnectionSummary(conn *model.TCPConnectionInfo, lang string) string {
	if conn == nil || conn.EstMTU <= 0 {
		return ""
	}
	var notes []string
	if conn.PeerMSS > 0 {
		notes = append(notes, fmt.Sprintf("MSS %d", conn.PeerMSS))
	}
	if conn.MTUClamped {
		if lang == util.LangEN {
			notes = append(notes, "server link ceiling")
		} else {
			notes = append(notes, "探测节点封顶")
		}
	} else if label := formatTCPConnectionCharacteristic(conn.Characteristic, lang); label != "" {
		notes = append(notes, label)
	}
	if len(notes) == 0 {
		return fmt.Sprintf("%d", conn.EstMTU)
	}
	if lang == util.LangEN {
		return fmt.Sprintf("%d (%s)", conn.EstMTU, strings.Join(notes, " · "))
	}
	return fmt.Sprintf("%d（%s）", conn.EstMTU, strings.Join(notes, " · "))
}

func formatIPIntelText(intel *model.IPIntel, lang string) string {
	var b strings.Builder
	operator := strings.TrimSpace(intel.ISP)
	if operator == "" {
		operator = strings.TrimSpace(intel.Org)
	}

	if lang == util.LangEN {
		b.WriteString("DetectRadar · Terminal Egress\n")
		fmt.Fprintf(&b, "IP:            %s\n", intel.IP)
		fmt.Fprintf(&b, "Location:      %s\n", formatIntelLocation(intel, lang))
		if operator == "" {
			operator = "Unknown"
		}
		if asn := normalizeASN(intel.ASN); asn != "" {
			fmt.Fprintf(&b, "ISP / Org:     %s (%s)\n", operator, asn)
		} else {
			fmt.Fprintf(&b, "ISP / Org:     %s\n", operator)
		}
		fmt.Fprintf(&b, "Type:          %s\n", formatIntelTypeLine(intel, lang))
		if summary := formatTCPConnectionSummary(intel.Connection, lang); summary != "" {
			fmt.Fprintf(&b, "Est. MTU:      %s\n", summary)
		}
		if intel.HumanRatio != nil {
			pct := math.Max(0, math.Min(100, *intel.HumanRatio))
			fmt.Fprintf(&b, "Human Traffic: %.1f%% (Cloudflare Radar 30d ASN)\n", pct)
		}
		b.WriteString("Full Check:    https://detectradar.com/en/\n")
		return b.String()
	}

	b.WriteString("DetectRadar · 终端出口信息\n")
	fmt.Fprintf(&b, "IP:       %s\n", intel.IP)
	fmt.Fprintf(&b, "地区:     %s\n", formatIntelLocation(intel, lang))
	if operator == "" {
		operator = "未知"
	}
	if asn := normalizeASN(intel.ASN); asn != "" {
		fmt.Fprintf(&b, "运营商:   %s (%s)\n", operator, asn)
	} else {
		fmt.Fprintf(&b, "运营商:   %s\n", operator)
	}

	fmt.Fprintf(&b, "类型:     %s\n", formatIntelTypeLine(intel, lang))
	if summary := formatTCPConnectionSummary(intel.Connection, lang); summary != "" {
		fmt.Fprintf(&b, "估算 MTU: %s\n", summary)
	}

	if intel.HumanRatio != nil {
		pct := math.Max(0, math.Min(100, *intel.HumanRatio))
		fmt.Fprintf(&b, "人类流量: %.1f%%（Cloudflare Radar 近 30 天 ASN 统计）\n", pct)
	}

	b.WriteString("更多检测: https://detectradar.com/\n")
	return b.String()
}

func formatIntelLocation(intel *model.IPIntel, lang string) string {
	if intel.UsageType == "private" || intel.Country == "LOCAL" {
		if lang == util.LangEN {
			return "Private Network (LOCAL)"
		}
		return "内网地址 (LOCAL)"
	}
	var parts []string
	seen := make(map[string]struct{}, 3)
	for _, raw := range []string{intel.CountryName, intel.Region, intel.City} {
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
	loc := strings.Join(parts, " · ")
	if loc == "" {
		if cc := strings.TrimSpace(intel.Country); cc != "" {
			return cc
		}
		if lang == util.LangEN {
			return "Unknown"
		}
		return "未知"
	}
	if cc := strings.TrimSpace(intel.Country); cc != "" && cc != "LOCAL" && !strings.EqualFold(loc, cc) {
		return fmt.Sprintf("%s (%s)", loc, cc)
	}
	return loc
}

func normalizeASN(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" {
		return ""
	}
	allDigits := true
	for i := 0; i < len(s); i++ {
		if s[i] < '0' || s[i] > '9' {
			allDigits = false
			break
		}
	}
	if allDigits {
		return "AS" + s
	}
	if len(s) > 2 && strings.EqualFold(s[:2], "as") {
		return "AS" + s[2:]
	}
	return s
}

func formatIntelTypeLine(intel *model.IPIntel, lang string) string {
	var base string
	if lang == util.LangEN {
		switch intel.UsageType {
		case "private":
			base = "Private Network (private)"
		case "hosting":
			base = "Datacenter IP (hosting)"
		case "isp":
			if intel.IsMobile {
				base = "Mobile network (isp)"
			} else {
				base = "Residential / ISP (isp)"
			}
		default:
			base = "Unclassified (unknown)"
		}
	} else {
		switch intel.UsageType {
		case "private":
			base = "内网地址 (private)"
		case "hosting":
			base = "机房 IP (hosting)"
		case "isp":
			if intel.IsMobile {
				base = "移动网络 (isp)"
			} else {
				base = "普通宽带 (isp)"
			}
		default:
			base = "类型未定 (unknown)"
		}
	}

	var tags []string
	if intel.IsVPN {
		tags = append(tags, "[VPN]")
	}
	if intel.IsProxy {
		if lang == util.LangEN {
			tags = append(tags, "[Proxy]")
		} else {
			tags = append(tags, "[代理]")
		}
	}
	if intel.IsTor {
		tags = append(tags, "[Tor]")
	}
	if intel.IsRelay {
		tags = append(tags, "[Relay]")
	}
	if len(tags) == 0 {
		return base
	}
	return base + " " + strings.Join(tags, " ")
}
