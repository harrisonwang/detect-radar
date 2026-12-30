package scoring

import (
	"fmt"
	"math"
	"strings"

	"detect-radar/dnsassessment"
	"detect-radar/internal/i18n"
	"detect-radar/internal/model"
)

const (
	ScenarioStrict = "strict"
	ScenarioDaily  = "daily"

	GradeSS      = "SS"
	GradeS       = "S"
	GradeA       = "A"
	GradeB       = "B"
	GradeC       = "C"
	GradeD       = "D"
	GradeLimited = "?"
)

func NormalizeScenario(raw string) string {
	if strings.EqualFold(strings.TrimSpace(raw), ScenarioDaily) {
		return ScenarioDaily
	}
	return ScenarioStrict
}

func RegradeForScenario(resp *model.ScanResponse, rawScenario string) *model.ScanResponse {
	if resp == nil {
		return nil
	}
	cp := *resp
	if strings.TrimSpace(rawScenario) == "" {
		return &cp
	}
	target := NormalizeScenario(rawScenario)
	if cp.Scenario == target {
		return &cp
	}
	cp.Scenario = target
	cp.Grade, cp.Diagnosis = GradeForScenario(cp.Analysis, cp.ServerData.IPIntel, target)
	return &cp
}

type diagnosisRule struct {
	Code   string
	Status string
	eval   func(a model.ScanAnalysis, intel *model.IPIntel) string
}

var diagnosisRules = []diagnosisRule{
	{"IP_DATACENTER", "warning", func(a model.ScanAnalysis, _ *model.IPIntel) string {
		if a.Identity.Verdict == "datacenter_fail" {
			return "出口 IP 判定为数据中心/托管 IP"
		}
		return ""
	}},
	{"IP_ICLOUD_RELAY", "warning", func(a model.ScanAnalysis, intel *model.IPIntel) string {
		if isICloudPrivateRelay(a, intel) {
			return "当前浏览器经 Apple iCloud 专用代理中转，其他浏览器与终端出口可能不同"
		}
		return ""
	}},
	{"IP_GRAY", "warning", func(a model.ScanAnalysis, _ *model.IPIntel) string {
		if a.Identity.Verdict == "gray_unknown" {
			return "出口 IP 类型未知，无法高置信归类"
		}
		return ""
	}},
	{"IP_PROXY", "error", func(a model.ScanAnalysis, intel *model.IPIntel) string {
		if hasProxyIntel(a, intel) {
			return "IP 信息标记为代理/VPN/Tor"
		}
		return ""
	}},
	{"IP_FRAUD", "warning", func(a model.ScanAnalysis, intel *model.IPIntel) string {
		if fs := effectiveFraudScore(a, intel); fs > 50 {
			return fmt.Sprintf("IP 欺诈评分较高 (%d/100)", fs)
		}
		return ""
	}},
	{"IP_LOW_HUMAN_ASN", "warning", func(a model.ScanAnalysis, intel *model.IPIntel) string {
		if isHighAutoCloud(a, intel) {
			hr := effectiveHumanRatio(a, intel)
			return fmt.Sprintf("所属数据中心网段真人占比偏低 (%.0f%%)", *hr)
		}
		return ""
	}},
	{"IP_BLACKLIST", "error", func(a model.ScanAnalysis, intel *model.IPIntel) string {
		if len(a.Identity.BlacklistHits) > 0 && !isMobileExit(a, intel) {
			return "出口 IP 命中公开黑名单: " + strings.Join(a.Identity.BlacklistHits, ",")
		}
		return ""
	}},
	{"IP_BLACKLIST_CGNAT", "warning", func(a model.ScanAnalysis, intel *model.IPIntel) string {
		if len(a.Identity.BlacklistHits) > 0 && isMobileExit(a, intel) {
			return "移动/CGNAT 出口命中公开黑名单（多为共享池邻居行为）: " + strings.Join(a.Identity.BlacklistHits, ",")
		}
		return ""
	}},
	{"IP_TOR_EXIT", "error", func(a model.ScanAnalysis, _ *model.IPIntel) string {
		if a.Identity.IsTorExit {
			return "出口 IP 是 Tor 出口节点"
		}
		return ""
	}},
	{"WEBRTC_LEAK", "error", func(a model.ScanAnalysis, _ *model.IPIntel) string {
		if a.Privacy.WebRTC.Status == "danger" {
			if a.Privacy.WebRTC.Reason == "reverse-split" {
				return "WebRTC 暴露了不同于直连出口的代理/机房公网 IP（反向分流）"
			}
			return "WebRTC 泄露真实公网 IP，与出口 IP 不一致"
		}
		return ""
	}},
	{"DNS_LEAK", "error", func(a model.ScanAnalysis, _ *model.IPIntel) string {
		if dnsIsSuspected(a.Privacy.DNS) {
			return "检测到 DNS 泄露"
		}
		return ""
	}},
	{"IPV6_LEAK", "error", func(a model.ScanAnalysis, _ *model.IPIntel) string {
		if a.Privacy.IPv6.Status == "danger" {
			return "检测到真实 IPv6 地址泄露"
		}
		return ""
	}},
	{"TZ_MISMATCH", "warning", func(a model.ScanAnalysis, _ *model.IPIntel) string {
		if !tzUnknown(a.Consistency.Timezone.Expected) && !a.Consistency.Timezone.Passed {
			return fmt.Sprintf("时区不一致: 浏览器 %s / IP %s", a.Consistency.Timezone.Browser, a.Consistency.Timezone.Expected)
		}
		return ""
	}},
	{"LANG_MISMATCH", "warning", func(a model.ScanAnalysis, _ *model.IPIntel) string {
		if !langUnknown(a.Consistency.Language.IPCountry) && !a.Consistency.Language.Passed {
			return fmt.Sprintf("语言不一致: 浏览器 %s / IP 国家 %s", a.Consistency.Language.Browser, a.Consistency.Language.IPCountry)
		}
		return ""
	}},
	{"WEBGL_MISMATCH", "error", func(a model.ScanAnalysis, _ *model.IPIntel) string {
		if a.Fingerprint.WebGL.Status == "mismatch" {
			return "WebGL 渲染器与声称的系统不符: " + a.Fingerprint.WebGL.MismatchReason
		}
		return ""
	}},
	{"FP_HOOKED", "warning", func(a model.ScanAnalysis, _ *model.IPIntel) string {
		if a.Fingerprint.Canvas.IsHooked || a.Fingerprint.Audio.IsHooked || len(a.Automation.HookedMethods) > 0 {
			return "检测到指纹 API 被改写"
		}
		return ""
	}},
	{"AUTOMATION_DETECTED", "error", func(a model.ScanAnalysis, _ *model.IPIntel) string {
		if a.Automation.WebdriverDetected {
			return "检测到自动化浏览器标记 (webdriver)"
		}
		return ""
	}},
}

func FiredRules(diag []model.DiagnosisItem) []map[string]any {
	rules := make([]map[string]any, 0, len(diag))
	for _, d := range diag {
		if d.Code == "" {
			continue
		}
		rules = append(rules, map[string]any{
			"code":   d.Code,
			"status": d.Status,
		})
	}
	return rules
}

func Grade(a model.ScanAnalysis, intel *model.IPIntel) (string, []model.DiagnosisItem) {
	return GradeForScenario(a, intel, ScenarioStrict)
}

func GradeForScenario(a model.ScanAnalysis, intel *model.IPIntel, rawScenario string) (string, []model.DiagnosisItem) {
	scenario := NormalizeScenario(rawScenario)
	isDaily := scenario == ScenarioDaily

	diag := buildDiagnosisList(a, intel, isDaily)
	coreExitFailed := (intel != nil && strings.EqualFold(strings.TrimSpace(intel.Country), "LOCAL")) ||
		(a.Identity.Verdict == "" && (intel == nil || strings.TrimSpace(intel.IP) == "")) ||
		(a.Identity.Verdict == "gray_unknown" && (intel == nil || (strings.TrimSpace(intel.Country) == "" && strings.TrimSpace(intel.ASN) == "" && strings.TrimSpace(intel.Org) == "")))

	connClean, hasConnHint := evaluateConnTraits(a.RTT)
	innerRed, middleYellow, outerHint, outerUnknown := countSignalRings(a, intel, isDaily, coreExitFailed, hasConnHint)

	switch {
	case coreExitFailed || outerUnknown >= 3:
		return GradeLimited, diag
	case innerRed >= 2:
		return GradeD, diag
	case innerRed == 1:
		return GradeC, diag
	case middleYellow >= 1:
		return GradeB, diag
	case outerUnknown >= 1:
		return GradeA, diag
	case isDaily || outerHint >= 1 || !connClean:
		return GradeS, diag
	default:
		return GradeSS, diag
	}
}

func buildDiagnosisList(a model.ScanAnalysis, intel *model.IPIntel, isDaily bool) []model.DiagnosisItem {
	diag := make([]model.DiagnosisItem, 0, len(diagnosisRules)+1)
	if a.Identity.Verdict == "residential_pass" {
		diag = append(diag, model.DiagnosisItem{
			Status: "success",
			Text:   fmt.Sprintf("出口 IP 判定为 %s (置信度 %d)", FormatIPTypeLabel(a.Identity.IPType, i18n.DefaultLang), a.Identity.IPTypeConfidence),
			Code:   "RESIDENTIAL_PASS",
		})
	}
	for _, r := range diagnosisRules {
		if isDaily && isRelaxedInDaily(r.Code) {
			continue
		}
		if text := r.eval(a, intel); text != "" {
			status := r.Status
			if isDaily && r.Code == "IP_BLACKLIST" && len(a.Identity.BlacklistHits) == 1 {
				status = "warning"
			}
			diag = append(diag, model.DiagnosisItem{Status: status, Text: text, Code: r.Code})
		}
	}
	return diag
}

func countSignalRings(a model.ScanAnalysis, intel *model.IPIntel, isDaily, coreExitFailed, hasConnHint bool) (innerRed, middleYellow, outerHint, outerUnknown int) {
	if !coreExitFailed {
		if isICloudPrivateRelay(a, intel) || a.Identity.Verdict == "datacenter_fail" {
			if isDaily {
				outerHint++
			} else {
				middleYellow++
			}
		} else if a.Identity.Verdict == "gray_unknown" && !isDaily {
			outerUnknown++
		}
	}
	if hasConnHint && !isDaily {
		outerHint++
	}
	if !coreExitFailed {
		isMobile := isMobileExit(a, intel)
		blCount := len(a.Identity.BlacklistHits)
		blIsRed := blCount > 0 && !isMobile && (blCount >= 2 || !isDaily)
		if blIsRed {
			innerRed++
		} else if blCount > 0 {
			middleYellow++
		}
		if hasProxyIntel(a, intel) || a.Identity.IsTorExit {
			innerRed++
		}
		if effectiveFraudScore(a, intel) > 50 {
			middleYellow++
		}
		if isHighAutoCloud(a, intel) && !isDaily {
			middleYellow++
		}
	}
	switch a.Privacy.WebRTC.Status {
	case "danger":
		innerRed++
	case "warning":
		outerUnknown++
	}
	if dnsIsSuspected(a.Privacy.DNS) {
		innerRed++
	} else if dnsIsUncertain(a.Privacy.DNS) {
		outerUnknown++
	}
	switch a.Privacy.IPv6.Status {
	case "danger":
		innerRed++
	case "unknown":
		outerUnknown++
	}
	tzUnk := tzUnknown(a.Consistency.Timezone.Expected)
	tzFail := !tzUnk && !a.Consistency.Timezone.Passed
	langFail := !langUnknown(a.Consistency.Language.IPCountry) && !a.Consistency.Language.Passed
	if !isDaily {
		if tzFail || langFail {
			middleYellow++
		} else if tzUnk && !coreExitFailed {
			outerUnknown++
		}
	}
	if a.Fingerprint.WebGL.Status == "mismatch" {
		innerRed++
	}
	if (a.Fingerprint.Canvas.IsHooked || a.Fingerprint.Audio.IsHooked) && !isDaily {
		middleYellow++
	}
	if a.Automation.WebdriverDetected {
		innerRed++
	} else if a.Automation.OverallStatus == "suspicious" && !isDaily {
		middleYellow++
	}
	return innerRed, middleYellow, outerHint, outerUnknown
}

func isRelaxedInDaily(code string) bool {
	switch code {
	case "TZ_MISMATCH", "LANG_MISMATCH", "IP_DATACENTER", "IP_ICLOUD_RELAY", "IP_GRAY", "IP_LOW_HUMAN_ASN", "FP_HOOKED":
		return true
	default:
		return false
	}
}

func isICloudPrivateRelay(a model.ScanAnalysis, intel *model.IPIntel) bool {
	if strings.EqualFold(strings.TrimSpace(a.Identity.RelayProvider), "icloud_private_relay") {
		return true
	}
	return intel != nil && intel.IsICloudPrivateRelay()
}

func hasProxyIntel(a model.ScanAnalysis, intel *model.IPIntel) bool {
	if a.Identity.IsProxy || a.Identity.IsVPN || a.Identity.IsTor {
		return true
	}
	return intel != nil && intel.HasProxy()
}

func isMobileExit(a model.ScanAnalysis, intel *model.IPIntel) bool {
	return (intel != nil && (intel.IsMobile || intel.UsageType == model.UsageTypeCellular)) ||
		a.Identity.IPType == "mobile" || a.Identity.IPType == "cellular"
}

func effectiveFraudScore(a model.ScanAnalysis, intel *model.IPIntel) int {
	fs := a.Identity.FraudScore
	if intel != nil && intel.FraudScore > fs {
		fs = intel.FraudScore
	}
	return fs
}

func effectiveHumanRatio(a model.ScanAnalysis, intel *model.IPIntel) *float64 {
	if a.Identity.HumanRatio != nil && !math.IsNaN(*a.Identity.HumanRatio) && !math.IsInf(*a.Identity.HumanRatio, 0) {
		return a.Identity.HumanRatio
	}
	if intel != nil && intel.HumanRatio != nil && !math.IsNaN(*intel.HumanRatio) && !math.IsInf(*intel.HumanRatio, 0) {
		return intel.HumanRatio
	}
	return nil
}

func isHighAutoCloud(a model.ScanAnalysis, intel *model.IPIntel) bool {
	if a.Identity.IPType != "hosting" && a.Identity.IPType != "datacenter" {
		return false
	}
	hr := effectiveHumanRatio(a, intel)
	return hr != nil && *hr < 10
}

func dnsIsSuspected(dns model.PrivacyDNS) bool {
	if dns.Assessment != nil && dns.Assessment.PolicyVersion == dnsassessment.PolicyVersion {
		return dns.Assessment.State == "suspected"
	}
	return dns.Status == "danger"
}

func dnsIsUncertain(dns model.PrivacyDNS) bool {
	if dns.Assessment != nil && dns.Assessment.PolicyVersion == dnsassessment.PolicyVersion {
		return dns.Assessment.State == "unknown" || dns.Assessment.State == "unobserved"
	}
	return dns.Status == "blocked" || dns.Status == "unknown"
}

func evaluateConnTraits(rtt model.RTTAnalysis) (connClean bool, hasHint bool) {
	if rtt.Status == "" || rtt.Status == "unavailable" || len(rtt.Characteristics) == 0 {
		return false, false
	}
	filtered := make([]string, 0, len(rtt.Characteristics))
	for _, c := range rtt.Characteristics {
		if c == "low_mtu" || c == "pppoe" {
			continue
		}
		filtered = append(filtered, c)
	}
	if len(filtered) == 0 {
		filtered = []string{model.ConnCharNoObviousAnomalies}
	}
	hasNoAnomaly := false
	for _, c := range filtered {
		switch c {
		case model.ConnCharSuspectedTunneling, model.ConnCharSuspectedProxyRelay:
			hasHint = true
		case model.ConnCharNoObviousAnomalies:
			hasNoAnomaly = true
		}
	}
	connClean = !hasHint && hasNoAnomaly
	return connClean, hasHint
}

func tzUnknown(expected string) bool {
	return expected == "" || expected == "unknown" || expected == "-"
}

func langUnknown(ipCountry string) bool {
	return ipCountry == "" || ipCountry == "unknown" || ipCountry == "-" || ipCountry == "LOCAL"
}

func FormatIPTypeLabel(ipType, lang string) string {
	switch ipType {
	case "private":
		return i18n.T(lang, "ip_type.private")
	case "datacenter", "hosting":
		return i18n.T(lang, "ip_type.datacenter")
	case "residential":
		return i18n.T(lang, "ip_type.residential")
	case "isp":
		return i18n.T(lang, "ip_type.isp")
	case "mobile", "cellular":
		return i18n.T(lang, "ip_type.mobile")
	case "business":
		return i18n.T(lang, "ip_type.business")
	case "education":
		return i18n.T(lang, "ip_type.education")
	case "government":
		return i18n.T(lang, "ip_type.government")
	case "satellite":
		return i18n.T(lang, "ip_type.satellite")
	case "traveler":
		return i18n.T(lang, "ip_type.traveler")
	case "relay":
		return i18n.T(lang, "ip_type.relay")
	default:
		return i18n.T(lang, "ip_type.unknown")
	}
}
