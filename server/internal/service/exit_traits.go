package service

import (
	"strings"
	"sync/atomic"

	"detect-radar/internal/model"
)

const (
	ISPClassDual   = "dual_isp"
	ISPClassSingle = "single_isp"
)

// ISPClassEvaluator is an extension hook for deterministic Dual-ISP / Single-ISP classification.
// Implementations must return ISPClassDual ("dual_isp"), ISPClassSingle ("single_isp"),
// or "" when evidence is absent or uncertain (never guess).
type ISPClassEvaluator func(intel *model.IPIntel) string

type ispClassEvaluatorHolder struct {
	fn ISPClassEvaluator
}

var customISPClassEvaluator atomic.Pointer[ispClassEvaluatorHolder]

// SetISPClassEvaluator registers an optional deterministic Dual-ISP / Single-ISP evaluator.
// Pass nil to reset to the built-in deterministic ASNType + CompanyType evaluator.
func SetISPClassEvaluator(fn ISPClassEvaluator) {
	if fn == nil {
		customISPClassEvaluator.Store(nil)
		return
	}
	customISPClassEvaluator.Store(&ispClassEvaluatorHolder{fn: fn})
}

var cdnAnycastASNs = map[uint64]struct{}{
	13335:  {}, // Cloudflare
	54113:  {}, // Fastly
	20940:  {}, // Akamai
	16625:  {}, // Akamai
	32787:  {}, // Akamai Prolexic
	200325: {}, // Bunny
	15133:  {}, // Edgio / Edgecast
	19551:  {}, // Imperva / Incapsula
}

func normalizeEntityType(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "isp", "residential", "mobile":
		return "isp"
	case "hosting", "datacenter", "cdn":
		return "hosting"
	case "business", "commercial", "banking":
		return "business"
	case "education":
		return "education"
	case "government", "military":
		return "government"
	default:
		return ""
	}
}

func normalizeISPClass(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case ISPClassDual:
		return ISPClassDual
	case ISPClassSingle:
		return ISPClassSingle
	default:
		return ""
	}
}

// ClassifyISPClass performs strictly deterministic Dual-ISP / Single-ISP classification.
// It returns "" whenever deterministic evidence is missing or ambiguous.
func ClassifyISPClass(intel *model.IPIntel) string {
	if intel == nil || intel.UsageType == model.UsageTypePrivate {
		return ""
	}
	if intel.IsICloudPrivateRelay() || intel.IsWARP || intel.IsCDN {
		return ""
	}

	if h := customISPClassEvaluator.Load(); h != nil && h.fn != nil {
		if v := normalizeISPClass(h.fn(intel)); v != "" {
			return v
		}
	}

	if existing := normalizeISPClass(intel.ISPClass); existing != "" {
		return existing
	}

	asnType := normalizeEntityType(intel.ASNType)
	companyType := normalizeEntityType(intel.CompanyType)
	if asnType == "" || companyType == "" {
		return ""
	}

	if asnType == "isp" && companyType == "isp" {
		if intel.IsHosting || intel.UsageType == model.UsageTypeHosting {
			return ""
		}
		return ISPClassDual
	}
	if (asnType == "isp") != (companyType == "isp") {
		return ISPClassSingle
	}
	return ""
}

// PopulateExitTraits enforces strict priority and mutual exclusivity for exit side-tags:
// 1. iCloud Private Relay
// 2. Cloudflare WARP
// 3. CDN
// 4. Deterministic Dual-ISP / Single-ISP
func PopulateExitTraits(intel *model.IPIntel) {
	if intel == nil {
		return
	}

	intel.ASNType = normalizeEntityType(intel.ASNType)
	intel.CompanyType = normalizeEntityType(intel.CompanyType)

	if intel.IsICloudPrivateRelay() {
		intel.IsRelay = true
		intel.IsHosting = false
		intel.UsageTypeRaw = "relay"
		intel.IsWARP = false
		intel.IsCDN = false
		intel.ISPClass = ""
		return
	}

	if intel.IsWARP {
		intel.IsHosting = true
		intel.IsCDN = false
		intel.ISPClass = ""
		return
	}

	if !intel.IsCDN && intel.IsHosting {
		if asn := parseOriginASN(intel.ASN); asn > 0 {
			if _, isCDN := cdnAnycastASNs[asn]; isCDN {
				intel.IsCDN = true
			}
		}
	}

	if intel.IsCDN {
		intel.ISPClass = ""
		return
	}

	intel.ISPClass = ClassifyISPClass(intel)
}
