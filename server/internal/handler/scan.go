package handler

import (
	"detect-radar/internal/ipintel"
	"detect-radar/internal/journal"
	"detect-radar/internal/netprobe"
	"log"
	"strings"

	"detect-radar/internal/dnsleak"
	"detect-radar/internal/i18n"
	"detect-radar/internal/model"
	"detect-radar/internal/scan"
	"detect-radar/internal/util"

	"github.com/gofiber/fiber/v2"
)

type ScanHandler struct {
	service *scan.ScanService
	journal *journal.Journal
	dns     *dnsleak.DNSService
}

func NewScanHandler(s *scan.ScanService, journal *journal.Journal) *ScanHandler {
	return &ScanHandler{service: s, journal: journal}
}

func (h *ScanHandler) SetDNSService(dns *dnsleak.DNSService) {
	h.dns = dns
}

func (h *ScanHandler) CreateScan(c *fiber.Ctx) error {
	var req model.ScanRequest
	if err := c.BodyParser(&req); err != nil {
		return util.InvalidParameter(c, i18n.TC(c, "err.invalid_body"))
	}

	if req.ScanID != "" && !util.IsValidScanID(req.ScanID) {
		return util.InvalidParameter(c, i18n.TC(c, "err.invalid_scan_id_format"))
	}

	ip := c.IP()

	var tcpRTT, tcpRTTVar string
	var connMeta *netprobe.TCPConnMeta
	if c.IsProxyTrusted() {
		tcpRTT, tcpRTTVar = c.Get("X-TCP-RTT"), c.Get("X-TCP-RTTVAR")
		clientIP := strings.TrimSpace(c.Get("X-Real-IP"))
		if clientIP == "" {
			clientIP = ip
		}
		if meta, ok := netprobe.InspectTCPConnection(clientIP, c.Get("X-Client-Port"), c.Get("X-Server-Addr"), c.Get("X-Server-Port")); ok {
			connMeta = &meta
		}
	}
	result, err := h.service.Analyze(c.Context(), &req, ip, c.Protocol(), tcpRTT, tcpRTTVar, connMeta, c.Get("User-Agent"))
	if err != nil {
		return storageUnavailable(c, err)
	}
	setNoStoreHeaders(c)
	projected := ipintel.ProjectScanResponse(result, i18n.Resolve(c))
	if req.CreateDNSTest && h.dns != nil {
		if dnsTest, dnsErr := h.dns.CreateLeakTest(c.Context(), result.ScanID); dnsErr == nil {
			projected.DNSTest = dnsTest
		}
	}
	return c.Status(fiber.StatusCreated).JSON(projected)
}

func (h *ScanHandler) GetScan(c *fiber.Ctx) error {
	id := c.Params("id")
	if id == "" {
		return util.MissingParameter(c, i18n.TC(c, "err.missing_scan_id"))
	}
	result, ok := h.service.GetWithScenario(id, c.Query("scenario"))
	if !ok {
		return util.ResourceNotFound(c, i18n.TC(c, "err.scan_not_found", "id", id))
	}
	setNoStoreHeaders(c)
	return c.JSON(ipintel.ProjectScanResponse(result, i18n.Resolve(c)))
}

func ambiguousScan(c *fiber.Ctx) error {
	return util.Error(
		c,
		fiber.StatusConflict,
		i18n.TC(c, "err.title.scan_conflict"),
		i18n.TC(c, "err.scan_conflict"),
	)
}

func (h *ScanHandler) SubmitFeedback(c *fiber.Ctx) error {
	id := c.Params("id")
	if id == "" || !util.IsValidScanID(id) {
		return util.InvalidParameter(c, i18n.TC(c, "err.invalid_scan_id"))
	}
	if len(c.Body()) > 4096 {
		return util.InvalidParameter(c, i18n.TC(c, "err.body_too_large"))
	}
	var body struct {
		Category   string `json:"category"`
		Note       string `json:"note"`
		ReplyEmail string `json:"reply_email"`
	}
	if err := c.BodyParser(&body); err != nil {
		return util.InvalidParameter(c, i18n.TC(c, "err.invalid_body"))
	}
	if !journal.ValidFeedbackCategory(body.Category) {
		return util.InvalidParameter(c, i18n.TC(c, "err.invalid_feedback_category"))
	}
	note, ok := journal.NormalizeFeedbackNote(body.Note)
	if !ok {
		return util.InvalidParameter(c, i18n.TC(c, "err.feedback_note_too_long"))
	}
	replyEmail := strings.TrimSpace(body.ReplyEmail)
	if replyEmail != "" && !util.IsValidEmailAddress(replyEmail) {
		return util.InvalidParameter(c, i18n.TC(c, "err.invalid_email"))
	}

	resp, _ := h.service.Get(id)
	if err := h.journal.FeedbackEvent(id, body.Category, note, replyEmail, resp); err != nil {
		return storageUnavailable(c, err)
	}
	return c.SendStatus(fiber.StatusNoContent)
}

func storageUnavailable(c *fiber.Ctx, err error) error {
	log.Printf("[遥测] 请求 %s 保存失败：%v", c.Path(), err)
	return util.RFC7807Error(
		c,
		util.ProblemTypeServiceUnavailable,
		i18n.TC(c, "err.title.service_unavailable"),
		fiber.StatusServiceUnavailable,
		i18n.TC(c, "err.storage_unavailable"),
	)
}
