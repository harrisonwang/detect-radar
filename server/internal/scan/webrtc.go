package scan

import (
	"context"
	"net/netip"
	"strings"
	"sync"
	"time"

	"detect-radar/internal/i18n"
	"detect-radar/internal/ipintel"
	"detect-radar/internal/model"
	"detect-radar/internal/netcatalog"
	"detect-radar/internal/util"
)

const (
	WebRTCPolicyVersion = 2
	maxWebRTCCandidates = 6
)

type WebRTCAssessmentRequest struct {
	PublicIPs []string `json:"public_ips"`
}

type WebRTCVerdict struct {
	PolicyVersion int      `json:"policy_version"`
	State         string   `json:"state"`
	Reason        string   `json:"reason"`
	SuspectIPs    []string `json:"suspect_ips"`
}

type WebRTCNetworkInfo struct {
	IP       string `json:"ip"`
	Country  string `json:"country,omitempty"`
	Network  string `json:"network,omitempty"`
	ASN      string `json:"asn,omitempty"`
	Type     string `json:"type,omitempty"`
	Relation string `json:"relation,omitempty"`
}

type WebRTCAssessmentResult struct {
	PolicyVersion int                 `json:"policy_version"`
	Verdict       WebRTCVerdict       `json:"verdict"`
	Exit          *WebRTCNetworkInfo  `json:"exit,omitempty"`
	Candidates    []WebRTCNetworkInfo `json:"candidates"`
}

func canonicalCarrier(intel *model.IPIntel) string {
	if intel == nil {
		return ""
	}
	if cat := netcatalog.DefaultCatalog(); cat != nil {
		return cat.CarrierGroup(intel)
	}
	return ""
}

func webrtcNetworkInfo(ip string, intel *model.IPIntel, relation string, lang string) WebRTCNetworkInfo {
	info := WebRTCNetworkInfo{
		IP:       util.CanonicalIP(ip),
		Relation: relation,
	}
	if intel == nil {
		return info
	}
	projected := ipintel.ProjectIPIntel(intel, lang)
	info.Country = intel.GeoBucket()
	network := strings.TrimSpace(projected.ISP)
	if network == "" || strings.EqualFold(network, "unknown") {
		network = strings.TrimSpace(projected.Org)
	}
	isZH := i18n.IsChinese(lang)
	geoLang := i18n.ScriptLang(lang)
	if cat := netcatalog.DefaultCatalog(); cat != nil {
		if localized := cat.LocalizeNetwork(network, intel.ASN, geoLang); localized != "" {
			network = localized
		} else if !isZH && util.ContainsCJK(network) {
			network = ""
		}
	} else if !isZH && util.ContainsCJK(network) {
		network = ipintel.ProjectISP(network, lang)
	}
	info.Network = network
	info.ASN = util.FormatDisplayASN(intel.ASN)
	switch {
	case intel.HasProxy():
		info.Type = "proxy"
	case intel.IsHosting || intel.InferUsageType() == model.UsageTypeHosting:
		info.Type = "hosting"
	case intel.IsAccessUsage():
		info.Type = "access"
	}
	return info
}

func classifyWebRTCCandidate(exitAddr netip.Addr, exitIntel *model.IPIntel, candAddr netip.Addr, candIntel *model.IPIntel) string {
	exitAddr = exitAddr.Unmap()
	candAddr = candAddr.Unmap()

	if candAddr == exitAddr {
		return "matches-exit"
	}
	if util.SameIPv6Prefix64Addr(candAddr, exitAddr) {
		return "same-prefix"
	}

	oppositeFamily := candAddr.Is6() != exitAddr.Is6()
	exitGeo := exitIntel.GeoBucket()
	candGeo := candIntel.GeoBucket()
	sameGeo := exitGeo != "" && candGeo != "" && exitGeo == candGeo
	diffGeo := exitGeo != "" && candGeo != "" && exitGeo != candGeo

	var exitASN, candASN string
	if exitIntel != nil {
		exitASN = util.NormalizeASN(exitIntel.ASN)
	}
	if candIntel != nil {
		candASN = util.NormalizeASN(candIntel.ASN)
	}
	sameASN := exitASN != "" && candASN != "" && exitASN == candASN
	exitCarrier := canonicalCarrier(exitIntel)
	candCarrier := canonicalCarrier(candIntel)
	sameCarrier := exitCarrier != "" && candCarrier != "" && exitCarrier == candCarrier

	exitProxyRisk := exitIntel.IsHostingOrProxy()
	candProxyRisk := candIntel.IsHostingOrProxy()

	if diffGeo {
		return "leak"
	}

	if oppositeFamily {
		if exitProxyRisk {
			if sameGeo && sameASN {
				return "dual-stack"
			}
			return "leak"
		}
		if candProxyRisk {
			return "leak"
		}
		if sameGeo && (sameASN || sameCarrier) {
			return "dual-stack"
		}
		if sameGeo && (exitASN == "" || candASN == "") {
			return "dual-stack"
		}
		if exitGeo == "" || candGeo == "" {
			return "dual-stack"
		}
		return "leak"
	}

	if !exitProxyRisk && !candProxyRisk && sameGeo && (sameASN || sameCarrier) {
		return "same-network"
	}
	return "leak"
}

func AssessWebRTC(ctx context.Context, ipIntel *ipintel.IPIntelService, exitIP string, exitIntel *model.IPIntel, rawPublicIPs []string) *WebRTCAssessmentResult {
	return AssessWebRTCWithLang(ctx, ipIntel, exitIP, exitIntel, rawPublicIPs, "zh")
}

func dedupePublicCandidates(rawPublicIPs []string) []string {
	seen := make(map[string]struct{}, len(rawPublicIPs))
	publicIPs := make([]string, 0, len(rawPublicIPs))
	for _, raw := range rawPublicIPs {
		if !util.IsGlobalPublicIP(raw) {
			continue
		}
		canon := util.CanonicalIP(raw)
		if _, dup := seen[canon]; dup {
			continue
		}
		seen[canon] = struct{}{}
		publicIPs = append(publicIPs, canon)
		if len(publicIPs) >= maxWebRTCCandidates {
			break
		}
	}
	return publicIPs
}

func lookupWebRTCCandidates(ctx context.Context, ipIntel *ipintel.IPIntelService, canonicalExit string, exitAddr netip.Addr, exitIntel *model.IPIntel, publicIPs []string) (*model.IPIntel, []netip.Addr, []bool, []*model.IPIntel) {
	lookupCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()

	candAddrs := make([]netip.Addr, len(publicIPs))
	candParsed := make([]bool, len(publicIPs))
	candIntels := make([]*model.IPIntel, len(publicIPs))
	exitUnmapped := exitAddr.Unmap()

	var wg sync.WaitGroup
	if exitIntel == nil && ipIntel != nil {
		wg.Add(1)
		go func() {
			defer wg.Done()
			exitIntel, _ = ipIntel.Lookup(lookupCtx, canonicalExit, ipintel.LookupOptions{LocalOnly: true, RadarMode: ipintel.RadarSkip})
		}()
	}
	for i, candIP := range publicIPs {
		candAddr, err := netip.ParseAddr(candIP)
		if err != nil {
			continue
		}
		candAddr = candAddr.Unmap()
		candAddrs[i] = candAddr
		candParsed[i] = true
		if candAddr == exitUnmapped || util.SameIPv6Prefix64Addr(candAddr, exitAddr) || ipIntel == nil {
			continue
		}
		wg.Add(1)
		go func(idx int, ip string) {
			defer wg.Done()
			candIntels[idx], _ = ipIntel.Lookup(lookupCtx, ip, ipintel.LookupOptions{LocalOnly: true, RadarMode: ipintel.RadarSkip})
		}(i, candIP)
	}
	wg.Wait()
	return exitIntel, candAddrs, candParsed, candIntels
}

func AssessWebRTCWithLang(ctx context.Context, ipIntel *ipintel.IPIntelService, exitIP string, exitIntel *model.IPIntel, rawPublicIPs []string, lang string) *WebRTCAssessmentResult {
	canonicalExit := util.CanonicalIP(exitIP)
	exitAddr, exitErr := netip.ParseAddr(canonicalExit)
	publicIPs := dedupePublicCandidates(rawPublicIPs)

	res := &WebRTCAssessmentResult{
		PolicyVersion: WebRTCPolicyVersion,
		Verdict: WebRTCVerdict{
			PolicyVersion: WebRTCPolicyVersion,
			SuspectIPs:    []string{},
		},
		Candidates: make([]WebRTCNetworkInfo, 0, len(publicIPs)),
	}

	if len(publicIPs) == 0 {
		if exitErr == nil && util.IsGlobalPublicIP(canonicalExit) {
			if exitIntel == nil && ipIntel != nil {
				lookupCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
				exitIntel, _ = ipIntel.Lookup(lookupCtx, canonicalExit, ipintel.LookupOptions{LocalOnly: true, RadarMode: ipintel.RadarSkip})
				cancel()
			}
			exitInfo := webrtcNetworkInfo(canonicalExit, exitIntel, "", lang)
			res.Exit = &exitInfo
		}
		res.Verdict.State, res.Verdict.Reason = "clear", "no-public"
		return res
	}

	if exitErr != nil || !util.IsGlobalPublicIP(canonicalExit) {
		for _, ip := range publicIPs {
			res.Candidates = append(res.Candidates, WebRTCNetworkInfo{IP: ip})
		}
		res.Verdict.State, res.Verdict.Reason = "unknown", "missing-exit"
		return res
	}

	exitIntel, candAddrs, candParsed, candIntels := lookupWebRTCCandidates(ctx, ipIntel, canonicalExit, exitAddr, exitIntel, publicIPs)
	exitInfo := webrtcNetworkInfo(canonicalExit, exitIntel, "", lang)
	res.Exit = &exitInfo

	exitUnmapped := exitAddr.Unmap()
	hasSamePrefix, hasDualStack, hasSameNetwork := false, false, false
	allSuspectsProxyOrHosting := true

	for i, candIP := range publicIPs {
		if !candParsed[i] {
			continue
		}
		candAddr := candAddrs[i]
		if candAddr == exitUnmapped {
			res.Candidates = append(res.Candidates, webrtcNetworkInfo(candIP, exitIntel, "matches-exit", lang))
			continue
		}
		if util.SameIPv6Prefix64Addr(candAddr, exitAddr) {
			hasSamePrefix = true
			res.Candidates = append(res.Candidates, webrtcNetworkInfo(candIP, exitIntel, "same-prefix", lang))
			continue
		}
		candIntel := candIntels[i]
		relation := classifyWebRTCCandidate(exitAddr, exitIntel, candAddr, candIntel)
		res.Candidates = append(res.Candidates, webrtcNetworkInfo(candIP, candIntel, relation, lang))
		switch relation {
		case "leak":
			res.Verdict.SuspectIPs = append(res.Verdict.SuspectIPs, candIP)
			if !candIntel.IsHostingOrProxy() {
				allSuspectsProxyOrHosting = false
			}
		case "same-network":
			hasSameNetwork = true
		case "dual-stack":
			hasDualStack = true
		case "same-prefix":
			hasSamePrefix = true
		}
	}

	switch {
	case len(res.Verdict.SuspectIPs) > 0:
		res.Verdict.State = "leaked"
		if isAccessIntel(exitIntel) && allSuspectsProxyOrHosting {
			res.Verdict.Reason = "reverse-split"
		} else {
			res.Verdict.Reason = "public-leak"
		}
	case hasSameNetwork:
		res.Verdict.State, res.Verdict.Reason = "clear", "same-network"
	case hasDualStack:
		res.Verdict.State, res.Verdict.Reason = "clear", "dual-stack"
	case hasSamePrefix:
		res.Verdict.State, res.Verdict.Reason = "clear", "same-prefix"
	default:
		res.Verdict.State, res.Verdict.Reason = "clear", "matches-exit"
	}
	return res
}
