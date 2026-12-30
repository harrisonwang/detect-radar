package compare

import (
	"net/netip"
	"strings"
	"time"

	"detect-radar/internal/ipintel"
	"detect-radar/internal/model"
	"detect-radar/internal/netcatalog"
	"detect-radar/internal/netprobe"
	"detect-radar/internal/util"
)

func projectCompareEndpoint(sample compareSample, lang string) *CompareEndpoint {
	if sample.intel == nil {
		return nil
	}
	projected := ipintel.ProjectIPIntel(sample.intel, lang)
	ep := &CompareEndpoint{
		IP:           util.CanonicalIP(projected.IP),
		Country:      projected.Country,
		CountryName:  projected.CountryName,
		Region:       projected.Region,
		City:         projected.City,
		ISP:          projected.ISP,
		Org:          projected.Org,
		ASN:          util.FormatDisplayASN(projected.ASN),
		UsageType:    projected.UsageType,
		UsageTypeRaw: projected.UsageTypeRaw,
		IsHosting:    projected.IsHosting,
		IsMobile:     projected.IsMobile,
		HasProxy:     projected.HasProxy(),
		ObservedAt:   sample.observedAt,
	}
	if sample.conn != nil {
		cp := *sample.conn
		ep.Connection = &cp
	}
	return ep
}

func projectCompareSession(rec *compareRecord, lang string, now time.Time) *CompareSession {
	ttl := int(rec.expiresAt.Sub(now).Seconds())
	if ttl < 0 {
		ttl = 0
	}
	sess := &CompareSession{
		Code:       rec.code,
		Lang:       lang,
		Status:     "waiting",
		CreatedAt:  rec.createdAt,
		ExpiresAt:  rec.expiresAt,
		TTLSeconds: ttl,
		Browser:    projectCompareEndpoint(rec.browser, lang),
	}
	if rec.terminal != nil {
		sess.Status = "completed"
		sess.Terminal = projectCompareEndpoint(*rec.terminal, lang)
		diff := EvaluateCompareDiff(rec.browser.intel, rec.browser.conn, rec.terminal.intel, rec.terminal.conn)
		sess.Comparison = &diff
	}
	if rec.diagnostics != nil {
		sess.Diagnostics = cloneDiagnostics(rec.diagnostics)
	}
	return sess
}

func EvaluateCompareDiff(browserIntel *model.IPIntel, browserConn *model.TCPConnectionInfo, terminalIntel *model.IPIntel, terminalConn *model.TCPConnectionInfo) CompareDiff {
	diff := CompareDiff{}
	if browserConn != nil && browserConn.EstMTU > 0 {
		diff.BrowserEstMTU = browserConn.EstMTU
	}
	if terminalConn != nil && terminalConn.EstMTU > 0 {
		diff.TerminalEstMTU = terminalConn.EstMTU
	}
	if browserConn != nil && terminalConn != nil &&
		browserConn.EstMTU > 0 && terminalConn.EstMTU > 0 &&
		!browserConn.MTUClamped && !terminalConn.MTUClamped {
		bLow := browserConn.EstMTU < netprobe.PPPoEEstMTU
		tLow := terminalConn.EstMTU < netprobe.PPPoEEstMTU
		gap := browserConn.EstMTU - terminalConn.EstMTU
		if gap < 0 {
			gap = -gap
		}
		if bLow != tLow && gap >= compareMTUAsymmetryMinGap {
			diff.MTUAsymmetry = true
		}
	}

	if browserIntel == nil || terminalIntel == nil {
		diff.State = model.CompareStateInconclusive
		diff.Reason = model.CompareReasonMissingEndpoint
		return diff
	}

	bIP := util.CanonicalIP(browserIntel.IP)
	tIP := util.CanonicalIP(terminalIntel.IP)
	bAddr, bErr := netip.ParseAddr(bIP)
	tAddr, tErr := netip.ParseAddr(tIP)

	if bErr == nil && tErr == nil {
		bAddr, tAddr = bAddr.Unmap(), tAddr.Unmap()
		if bAddr == tAddr {
			diff.State = model.CompareStateSameIP
			diff.Reason = model.CompareReasonExactMatch
			diff.SameIP = true
			diff.SameRegion = true
			diff.SameASN = true
			return diff
		}
	} else if bIP != "" && strings.EqualFold(bIP, tIP) {
		diff.State = model.CompareStateSameIP
		diff.Reason = model.CompareReasonExactMatch
		diff.SameIP = true
		diff.SameRegion = true
		diff.SameASN = true
		return diff
	}

	if browserIntel.UsageType == model.UsageTypePrivate || terminalIntel.UsageType == model.UsageTypePrivate || bErr != nil || tErr != nil {
		diff.State = model.CompareStateInconclusive
		diff.Reason = model.CompareReasonPrivateIP
		return diff
	}

	bGeo := browserIntel.GeoBucket()
	tGeo := terminalIntel.GeoBucket()
	sameRegion := bGeo != "" && tGeo != "" && bGeo == tGeo
	diffRegion := bGeo != "" && tGeo != "" && bGeo != tGeo
	diff.SameRegion = sameRegion

	bASN := util.NormalizeASN(browserIntel.ASN)
	tASN := util.NormalizeASN(terminalIntel.ASN)
	sameASN := bASN != "" && tASN != "" && bASN == tASN
	diff.SameASN = sameASN

	bCarrier := netcatalog.DefaultCatalog().CarrierGroup(browserIntel)
	tCarrier := netcatalog.DefaultCatalog().CarrierGroup(terminalIntel)
	sameCarrier := bCarrier != "" && tCarrier != "" && bCarrier == tCarrier

	bProxy := browserIntel.IsHostingOrProxy()
	tProxy := terminalIntel.IsHostingOrProxy()

	if util.SameIPv6Prefix64Addr(bAddr, tAddr) {
		diff.State = model.CompareStateSameNetwork
		diff.Reason = model.CompareReasonSameIPv6Prefix
		diff.SameRegion = true
		diff.SameASN = true
		return diff
	}

	oppositeFamily := bAddr.Is6() != tAddr.Is6()
	if oppositeFamily && !diffRegion && (sameASN || (!bProxy && !tProxy && sameCarrier)) {
		diff.State = model.CompareStateSameNetwork
		diff.Reason = model.CompareReasonDualStackSameNetwork
		return diff
	}

	if !oppositeFamily && sameRegion && sameASN {
		diff.State = model.CompareStateSameNetwork
		diff.Reason = model.CompareReasonSameASNDifferentIP
		return diff
	}

	diff.State = model.CompareStateDifferentExit
	switch {
	case bProxy && !tProxy:
		diff.Reason = model.CompareReasonBrowserProxyTerminalDirect
	case !bProxy && tProxy:
		diff.Reason = model.CompareReasonTerminalProxyBrowserDirect
	case diffRegion:
		diff.Reason = model.CompareReasonDifferentRegion
	default:
		diff.Reason = model.CompareReasonDifferentNetwork
	}
	return diff
}
