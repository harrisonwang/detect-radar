package scan

import (
	"context"
	"net/netip"
	"strings"
	"time"

	"detect-radar/internal/ipintel"
	"detect-radar/internal/model"
	"detect-radar/internal/util"
)

func EvaluateBaseAnalysis(req *model.ScanRequest, exitIP string, intel *model.IPIntel, consistency *ConsistencyService) model.ScanAnalysis {
	return model.ScanAnalysis{
		Identity:    buildIdentity(intel),
		Consistency: consistency.Evaluate(browserFrom(req), intel),
		Privacy:     buildPrivacy(req, exitIP, intel),
		Fingerprint: buildFingerprint(req),
		Automation:  buildAutomation(req),
	}
}

func buildIdentity(intel *model.IPIntel) model.IdentityAnalysis {
	ia := model.IdentityAnalysis{
		IPTypeConfidence: intel.Confidence,
		FraudScore:       intel.FraudScore,
		FraudScoreKnown:  intel.FraudScoreKnown || intel.FraudScore > 0,
		IsProxy:          intel.IsProxy,
		IsVPN:            intel.IsVPN,
		IsTor:            intel.IsTor,
		IsRelay:          intel.IsRelay,
		RelayProvider:    intel.RelayProvider,
		IsHosting:        intel.IsHosting,
		HumanRatio:       intel.HumanRatio,
	}

	ipType := intel.EffectiveIPType()
	switch ipType {
	case model.IPUsageRelay:
		ia.IPType = model.IPUsageRelay
		ia.Verdict = model.VerdictRelayNotice
	case model.IPUsageHosting:
		ia.IPType = model.IPUsageHosting
		ia.Verdict = model.VerdictDatacenterFail
	case model.IPUsageResidential, model.IPUsageISP, model.IPUsageCellular, model.IPUsageBusiness, model.IPUsageEducation, model.IPUsageGovernment, model.IPUsageSatellite, model.IPUsageTraveler:
		ia.IPType = ipType
		ia.Verdict = model.VerdictResidentialPass
	default:
		ia.IPType = model.IPUsageUnknown
		ia.Verdict = model.VerdictGrayUnknown
	}
	return ia
}

func clientRTTData(req *model.ScanRequest) *model.RTTData {
	if req.Network == nil || req.Network.RTT == nil {
		return nil
	}
	return req.Network.RTT.Data
}

func browserFrom(req *model.ScanRequest) model.BrowserInfo {
	b := model.BrowserInfo{}
	if tz := req.Environment.Timezone; tz != nil && tz.Data != nil {
		b.Timezone = tz.Data.Timezone
	}
	if nav := req.Environment.Navigator; nav != nil && nav.Data != nil {
		b.Language = nav.Data.Language
		b.Languages = nav.Data.Languages
	}
	return b
}

func canonicalGlobalIPv6(raw string) string {
	addr, err := netip.ParseAddr(strings.TrimSpace(raw))
	if err != nil || !addr.Is6() || addr.Is4In6() || !addr.IsGlobalUnicast() {
		return ""
	}
	return addr.String()
}

func buildPrivacy(req *model.ScanRequest, exitIP string, intel *model.IPIntel) model.PrivacyAnalysis {
	pa := model.PrivacyAnalysis{
		WebRTC: model.PrivacyWebRTC{Status: "blocked", LeakedIPs: []string{}, MatchesExitIP: true},
		DNS:    model.PrivacyDNS{Status: "blocked", MatchesExitIP: true},
		IPv6:   model.PrivacyIPv6{Status: "disabled"},
	}
	exitHasProxyRisk := intel.IsHostingOrProxy()

	if w := req.Leaks.WebRTC; w != nil {
		if w.Status == "error" || w.Status == "timeout" {
			pa.WebRTC = model.PrivacyWebRTC{Status: "warning", LeakedIPs: []string{}, MatchesExitIP: true}
		} else if w.Data != nil {
			canonicalExit := util.CanonicalIP(exitIP)
			var extra []string
			for _, rawIP := range w.Data.PublicIPs {
				ip := util.CanonicalIP(rawIP)
				if ip == "" || util.SameIPOrV6Prefix64(ip, canonicalExit) {
					continue
				}
				extra = append(extra, ip)
			}
			switch {
			case len(extra) > 0 && exitHasProxyRisk:
				pa.WebRTC = model.PrivacyWebRTC{
					Status: "danger", LeakedIPs: extra, MatchesExitIP: false,
					LeakedTypes: extractWebRTCLeakedTypes(w, extra),
				}
			case len(extra) > 0:
				pa.WebRTC = model.PrivacyWebRTC{
					Status: "warning", LeakedIPs: extra, MatchesExitIP: true,
					LeakedTypes: extractWebRTCLeakedTypes(w, extra),
				}
			default:
				pa.WebRTC = model.PrivacyWebRTC{Status: "safe", LeakedIPs: []string{}, MatchesExitIP: true}
			}
		}
	}

	exitV6 := canonicalGlobalIPv6(exitIP)
	if v := req.Leaks.IPv6; v != nil && v.Data != nil {
		v6Addr := strings.TrimSpace(v.Data.IPv6Address)
		if v6Addr == "" {
			v6Addr = exitV6
		}
		if v.Data.Leaked && v6Addr != "" && exitHasProxyRisk {
			pa.IPv6 = model.PrivacyIPv6{Status: "danger", Address: v6Addr}
		} else if v6Addr != "" {
			pa.IPv6 = model.PrivacyIPv6{Status: "safe", Address: v6Addr}
		} else {
			pa.IPv6 = model.PrivacyIPv6{Status: "safe"}
		}
	} else if exitV6 != "" {
		pa.IPv6 = model.PrivacyIPv6{Status: "safe", Address: exitV6}
	}

	pa.OverallStatus = PrivacyOverallStatus(pa)
	return pa
}

func isMainlandCN(intel *model.IPIntel) bool {
	return intel.GeoBucket() == "CN"
}

func extractWebRTCLeakedTypes(
	wReq *model.CollectorResult[model.WebRTCLeakData],
	leakedIPs []string,
) []string {
	if wReq == nil || wReq.Data == nil || len(wReq.Data.PublicCandidates) == 0 || len(leakedIPs) == 0 {
		return nil
	}
	leakedSet := make(map[string]struct{}, len(leakedIPs))
	for _, rawIP := range leakedIPs {
		if ip := util.CanonicalIP(rawIP); ip != "" {
			leakedSet[ip] = struct{}{}
		}
	}
	if len(leakedSet) == 0 {
		return nil
	}
	seen := make(map[string]bool, 4)
	for _, cand := range wReq.Data.PublicCandidates {
		ip := util.CanonicalIP(cand.IP)
		if ip == "" {
			continue
		}
		if _, ok := leakedSet[ip]; !ok {
			continue
		}
		switch strings.ToLower(strings.TrimSpace(cand.Type)) {
		case "host", "srflx", "relay", "prflx":
			seen[strings.ToLower(strings.TrimSpace(cand.Type))] = true
		}
	}
	if len(seen) == 0 {
		return nil
	}
	out := make([]string, 0, len(seen))
	for _, typ := range []string{"host", "srflx", "relay", "prflx"} {
		if seen[typ] {
			out = append(out, typ)
		}
	}
	return out
}

func (s *ScanService) refineWebRTCPrivacy(
	ctx context.Context,
	pa *model.PrivacyAnalysis,
	wReq *model.CollectorResult[model.WebRTCLeakData],
	exitIP string,
	exitIntel *model.IPIntel,
) {
	if s == nil || s.ipIntel == nil || wReq == nil || wReq.Data == nil || len(wReq.Data.PublicIPs) == 0 {
		return
	}
	res := AssessWebRTC(ctx, s.ipIntel, exitIP, exitIntel, wReq.Data.PublicIPs)
	switch res.Verdict.State {
	case "clear":
		pa.WebRTC = model.PrivacyWebRTC{Status: "safe", LeakedIPs: []string{}, MatchesExitIP: true, Reason: res.Verdict.Reason}
	case "leaked":
		pa.WebRTC = model.PrivacyWebRTC{
			Status:        "danger",
			LeakedIPs:     res.Verdict.SuspectIPs,
			MatchesExitIP: false,
			Reason:        res.Verdict.Reason,
			LeakedTypes:   extractWebRTCLeakedTypes(wReq, res.Verdict.SuspectIPs),
		}
	default:
		return
	}
	pa.OverallStatus = PrivacyOverallStatus(*pa)
}

func isAccessIntel(intel *model.IPIntel) bool {
	return intel != nil && !intel.IsHostingOrProxy() && intel.IsAccessUsage()
}

func (s *ScanService) refineIPv6Privacy(
	ctx context.Context,
	pa *model.PrivacyAnalysis,
	v6Req *model.CollectorResult[model.IPv6LeakData],
	exitIntel *model.IPIntel,
) {
	if s == nil || s.ipIntel == nil {
		return
	}
	var addrStr string
	if v6Req != nil && v6Req.Data != nil {
		addrStr = strings.TrimSpace(v6Req.Data.IPv6Address)
	}
	exitV6 := ""
	if exitIntel != nil {
		exitV6 = canonicalGlobalIPv6(exitIntel.IP)
	}
	if addrStr == "" {
		addrStr = exitV6
	}
	addr, err := netip.ParseAddr(addrStr)
	if err != nil || !addr.Is6() || addr.Is4In6() || !addr.IsGlobalUnicast() {
		return
	}

	lookupCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	var v6Intel *model.IPIntel
	if exitV6 != "" && exitV6 == addr.String() && exitIntel != nil && exitIntel.Country != "" && exitIntel.Country != "LOCAL" {
		v6Intel = exitIntel
	} else {
		var lErr error
		v6Intel, lErr = s.ipIntel.Lookup(lookupCtx, addr.String(), ipintel.LookupOptions{LocalOnly: true, RadarMode: ipintel.RadarSkip})
		if lErr != nil || v6Intel == nil || v6Intel.Country == "" || v6Intel.Country == "LOCAL" {
			return
		}
	}

	compareIntel := exitIntel
	var v4Str string
	if v6Req != nil && v6Req.Data != nil {
		v4Str = strings.TrimSpace(v6Req.Data.IPv4Address)
	}
	if v4Str != "" && (compareIntel == nil || exitV6 != "") {
		if v4Addr, v4Err := netip.ParseAddr(v4Str); v4Err == nil && v4Addr.Is4() && v4Addr.IsGlobalUnicast() {
			if v4Intel, lErr := s.ipIntel.Lookup(lookupCtx, v4Addr.String(), ipintel.LookupOptions{LocalOnly: true, RadarMode: ipintel.RadarSkip}); lErr == nil && v4Intel != nil && v4Intel.Country != "" && v4Intel.Country != "LOCAL" {
				compareIntel = v4Intel
			}
		}
	}

	exitGeo := compareIntel.GeoBucket()
	v6Geo := v6Intel.GeoBucket()
	var exitASN string
	if compareIntel != nil {
		exitASN = util.NormalizeASN(compareIntel.ASN)
	}
	sameASN := exitASN != "" && exitASN == util.NormalizeASN(v6Intel.ASN)
	v6Access := isAccessIntel(v6Intel)
	v6ProxyOrHosting := v6Intel.IsHostingOrProxy()
	exitProxyOrHosting := compareIntel.IsHostingOrProxy()

	if exitGeo == "" || v6Geo == "" {
		if exitProxyOrHosting && v6Access && !sameASN {
			pa.IPv6 = model.PrivacyIPv6{Status: "danger", Address: addr.String()}
			pa.OverallStatus = PrivacyOverallStatus(*pa)
		}
		return
	}

	crossRegion := exitGeo != v6Geo
	sameRegionProxyBypass := !crossRegion && exitProxyOrHosting && !sameASN
	switch {
	case v6Access && (crossRegion || sameRegionProxyBypass):
		pa.IPv6 = model.PrivacyIPv6{Status: "danger", Address: addr.String()}
	case !v6Access && !v6ProxyOrHosting && (crossRegion || sameRegionProxyBypass):
		pa.IPv6 = model.PrivacyIPv6{Status: "unknown", Address: addr.String()}
	default:
		pa.IPv6 = model.PrivacyIPv6{Status: "safe", Address: addr.String()}
	}
	pa.OverallStatus = PrivacyOverallStatus(*pa)
}

func buildFingerprint(req *model.ScanRequest) model.FingerprintAnalysis {
	fa := model.FingerprintAnalysis{
		Canvas: model.FPCanvasAnalysis{Status: "unknown"},
		Audio:  model.FPAudioAnalysis{Status: "unknown"},
		WebGL:  model.FPWebGLAnalysis{Status: "unknown", VendorMatchsUA: true},
	}

	if c := req.Fingerprint.Canvas; c != nil && c.Data != nil {
		stable := c.Data.HashSampleA == c.Data.HashSampleB
		hooked := !isNativeCode(c.Data.NativeCode)
		fa.Canvas.IsStable = stable
		fa.Canvas.IsHooked = hooked
		switch {
		case hooked:
			fa.Canvas.Status = "blocked"
		case !stable:
			fa.Canvas.Status = "noise"
		default:
			fa.Canvas.Status = "native"
		}
	}

	if a := req.Fingerprint.Audio; a != nil && a.Data != nil {
		hooked := !isNativeCode(a.Data.NativeCode)
		fa.Audio.IsHooked = hooked
		if hooked {
			fa.Audio.Status = "blocked"
		} else {
			fa.Audio.Status = "native"
		}
	}

	platform := ""
	if nav := req.Environment.Navigator; nav != nil && nav.Data != nil {
		platform = nav.Data.Platform
	}
	if g := req.Fingerprint.WebGL; g != nil && g.Data != nil {
		match, code, reason := webglMatchesPlatform(g.Data.UnmaskedRenderer, platform)
		fa.WebGL.VendorMatchsUA = match
		if match {
			fa.WebGL.Status = "match"
		} else {
			fa.WebGL.Status = "mismatch"
			fa.WebGL.MismatchCode = code
			fa.WebGL.MismatchReason = reason
		}
	}

	switch {
	case fa.WebGL.Status == "mismatch":
		fa.OverallStatus = "conflict"
	case fa.Canvas.IsHooked || fa.Audio.IsHooked || fa.Canvas.Status == "noise":
		fa.OverallStatus = "protected"
	case fa.Canvas.Status == "native":
		fa.OverallStatus = "native"
	default:
		fa.OverallStatus = "unknown"
	}
	return fa
}

func buildAutomation(req *model.ScanRequest) model.AutomationAnalysis {
	aa := model.AutomationAnalysis{AutomationTraces: []string{}, OverallStatus: "safe"}

	nav := req.Environment.Navigator
	if nav == nil || nav.Data == nil {
		return aa
	}

	if nav.Data.Webdriver != nil && *nav.Data.Webdriver {
		aa.WebdriverDetected = true
		aa.AutomationTraces = append(aa.AutomationTraces, "navigator.webdriver=true")
	}

	if req.FPJSAudit != nil && req.FPJSAudit.Hook.Status == "DANGER" {
		aa.HookedMethods = append([]string(nil), req.FPJSAudit.Hook.Methods...)
		aa.AutomationTraces = append(aa.AutomationTraces, "检测到原生方法被 Hook: "+strings.Join(req.FPJSAudit.Hook.Methods, ","))
	}

	switch {
	case aa.WebdriverDetected:
		aa.OverallStatus = "detected"
	case len(aa.AutomationTraces) > 0:
		aa.OverallStatus = "suspicious"
	}
	return aa
}

func isNativeCode(code string) bool {
	return strings.Contains(code, "[native code]")
}

func webglMatchesPlatform(renderer, platform string) (bool, string, string) {
	r := strings.ToLower(renderer)
	p := strings.ToLower(platform)
	if r == "" || p == "" {
		return true, "", ""
	}
	isMac := strings.Contains(p, "mac")
	isIOS := strings.Contains(p, "iphone") || strings.Contains(p, "ipad")
	if isMac || isIOS {
		if strings.Contains(r, "direct3d") || strings.Contains(r, "d3d") || strings.Contains(r, "nvidia") {
			return false, "apple_d3d_nvidia", "识别为苹果设备，但上报了 Windows 常见显卡信息"
		}
	}
	if isIOS && strings.Contains(r, "angle") {
		return false, "ios_angle", "识别为 iOS 设备，但上报了桌面浏览器显卡特征"
	}
	return true, "", ""
}
