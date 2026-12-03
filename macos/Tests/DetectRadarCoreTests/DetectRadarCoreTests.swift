import Foundation
import Testing
@testable import DetectRadarCore

@Test
func shortProviderAndDisplayFormatting() {
    let provider = IPIntel(
        ip: "203.0.113.42", country: "US", city: "Los Angeles",
        org: "Example Cloud Services", isp: "Example Cloud Services",
        usageType: "hosting", isHosting: true
    )
    #expect(IPMasker.shortProviderName(for: provider) == "Example")
    #expect(IPMasker.countryBadgeLine(for: provider) == "🇺🇸 美国")
    #expect(IPMasker.providerDetailLine(for: provider) == "Example · Los Angeles")
    #expect(IPMasker.usageShortLabel(for: provider) == "DCH")

    let cf = IPIntel(ip: "1.1.1.1", country: "US", isp: "Cloudflare, Inc.", usageType: "hosting", isHosting: true)
    #expect(IPMasker.shortProviderName(for: cf) == "Cloudflare")
    #expect(IPMasker.providerDetailLine(for: cf) == "Cloudflare")

    let telecom = IPIntel(ip: "2001:db8:390::1", country: "CN", region: "上海市", city: "上海", isp: "中国电信", usageType: "isp")
    #expect(IPMasker.shortProviderName(for: telecom) == "中国电信")
    #expect(IPMasker.countryBadgeLine(for: telecom) == "🇨🇳 中国大陆")
    #expect(IPMasker.providerDetailLine(for: telecom) == "中国电信 · 上海")
    #expect(IPMasker.usageShortLabel(for: telecom) == "ISP")

    let sg = IPIntel(ip: "198.51.100.42", country: "SG", city: "Singapore", isp: "Vultr Holdings LLC", usageType: "hosting", isHosting: true)
    #expect(IPMasker.shortProviderName(for: sg) == "Vultr Holdings")
    #expect(IPMasker.countryBadgeLine(for: sg) == "🇸🇬 新加坡")
    #expect(IPMasker.providerDetailLine(for: sg) == "Vultr Holdings")
}

@Test
func hkMoTwExcludedFromMainlandCNAndIPv6LeakRules() {
    let usHosting = IPIntel(ip: "203.0.113.42", country: "US", usageType: "hosting", isHosting: true)
    let cnBroadbandV6 = IPIntel(ip: "2001:db8:390::1", country: "CN", region: "上海市", isp: "中国电信", usageType: "isp", isHosting: false)
    let hkHostingV6 = IPIntel(ip: "2001:db8:852::1", country: "CN", countryName: "香港", region: "香港特别行政区", city: "香港", usageType: "hosting", isHosting: true)
    let cnBroadbandV4 = IPIntel(ip: "192.0.2.10", country: "CN", region: "北京市", isp: "中国移动", usageType: "isp", isHosting: false)

    #expect(IPMasker.isMainlandChina(cnBroadbandV4) == true)
    #expect(IPMasker.isMainlandChina(hkHostingV6) == false)
    #expect(IPMasker.effectiveCountryCode(hkHostingV6) == "HK")
    #expect(IPMasker.countryBadgeLine(for: hkHostingV6) == "🇭🇰 中国香港")
    #expect(IPMasker.providerDetailLine(for: hkHostingV6) == "未知网络")

    let leaked = DualStackEvaluator.evaluateIPv6Leak(activeV4: usHosting, directV6: cnBroadbandV6)
    #expect(leaked == .leaked(carrier: "中国电信", ip: "2001:db8:390::1"))

    #expect(DualStackEvaluator.evaluateIPv6Leak(activeV4: usHosting, directV6: hkHostingV6) == .none)

    #expect(DualStackEvaluator.evaluateIPv6Leak(activeV4: cnBroadbandV4, directV6: cnBroadbandV6) == .none)

    #expect(DualStackEvaluator.evaluateIPv6Leak(activeV4: nil, directV6: cnBroadbandV6) == .none)
}

@Test
func menuBarTitleOnlyWarnsOnIPv6Leak() {
    let usHosting = IPIntel(ip: "203.0.113.42", country: "US", usageType: "hosting", isHosting: true)
    let cnV6 = IPIntel(ip: "2001:db8:390::1", country: "CN", region: "上海市", isp: "中国电信", usageType: "isp")

    let cleanSnap = EgressSnapshot(
        timestamp: Date(),
        activeV4: usHosting,
        directV6: nil,
        systemProxy: ProxyEndpoint(scheme: .http, host: "127.0.0.1", port: 7890),
        ipv6Leak: .none
    )
    #expect(IPMasker.menuBarTitle(snapshot: cleanSnap, isLoading: false) == "🇺🇸 DCH")

    let leakSnap = EgressSnapshot(
        timestamp: Date(),
        activeV4: usHosting,
        directV6: cnV6,
        systemProxy: nil,
        ipv6Leak: .leaked(carrier: "中国电信", ip: "2001:db8:390::1")
    )
    #expect(IPMasker.menuBarTitle(snapshot: leakSnap, isLoading: false) == "🇺🇸 DCH ⚠️")
}

@Test
func systemProxyParsingAndLocalIPv6() {
    let sysDict: [String: Any] = [
        "HTTPEnable": 1,
        "HTTPProxy": "127.0.0.1",
        "HTTPPort": 7890,
        "HTTPSEnable": 1,
        "HTTPSProxy": "127.0.0.1",
        "HTTPSPort": 7890,
        "SOCKSEnable": 1,
        "SOCKSProxy": "127.0.0.1",
        "SOCKSPort": 7891,
    ]
    let ep = SystemProxyReader.parseSystemProxyDict(sysDict)
    #expect(ep?.port == 7890)
    #expect(ep?.scheme == .http)

    #expect(LocalIPv6Detector.isGlobalUnicastIPv6([0x24, 0x0e, 0x03, 0x90, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]) == true)
    #expect(LocalIPv6Detector.isGlobalUnicastIPv6([0xfe, 0x80, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]) == false)
    #expect(LocalIPv6Detector.isGlobalUnicastIPv6([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]) == false)
}

@Test
func appLanguageResolutionAndEnglishFormatting() {
    #expect(AppLanguage.resolve(override: "en", preferredLanguages: ["zh-Hans-CN"]) == .en)
    #expect(AppLanguage.resolve(override: "zh-CN", preferredLanguages: ["en-US"]) == .zh)
    #expect(AppLanguage.resolve(override: nil, preferredLanguages: ["en-US"]) == .en)
    #expect(AppLanguage.resolve(override: nil, preferredLanguages: ["ja-JP"]) == .en)
    #expect(AppLanguage.resolve(override: nil, preferredLanguages: ["zh-Hans-CN"]) == .zh)
    #expect(AppLanguage.resolve(override: nil, preferredLanguages: ["zh-Hant-TW"]) == .zh)
    #expect(AppLanguage.resolve(override: nil, preferredLanguages: []) == .zh)

    let hosting = IPIntel(
        ip: "203.0.113.42", country: "US", countryName: "United States",
        city: "Los Angeles", asn: "AS14061", isp: "DigitalOcean",
        usageType: "hosting", isHosting: true
    )
    let isp = IPIntel(
        ip: "198.51.100.10", country: "US", countryName: "United States",
        asn: "AS7922", isp: "Comcast", usageType: "isp"
    )
    let mobile = IPIntel(
        ip: "198.51.100.20", country: "JP", countryName: "Japan",
        asn: "AS2516", isp: "KDDI", usageType: "isp", isMobile: true
    )
    let hk = IPIntel(
        ip: "2001:db8:852::1", country: "CN", countryName: "香港",
        region: "香港特别行政区", city: "香港", usageType: "isp"
    )
    let cn = IPIntel(
        ip: "192.0.2.10", country: "CN", region: "北京市",
        isp: "China Mobile", usageType: "isp"
    )
    let unknown = IPIntel(ip: "192.0.2.99")

    #expect(IPMasker.countryBadgeLine(for: hosting, language: .en) == "🇺🇸 US")
    #expect(IPMasker.regionDisplayName(for: hosting, language: .en) == "United States")
    #expect(IPMasker.regionDisplayName(for: hk, language: .en) == "Hong Kong")
    #expect(IPMasker.regionDisplayName(for: cn, language: .en) == "Mainland China")
    #expect(IPMasker.usageShortLabel(for: hosting, language: .en) == "DCH")
    #expect(IPMasker.usageShortLabel(for: isp, language: .en) == "ISP")
    #expect(IPMasker.usageShortLabel(for: mobile, language: .en) == "MOB")
    #expect(IPMasker.usageShortLabel(for: mobile, language: .zh) == "MOB")
    #expect(IPMasker.usageShortLabel(for: unknown, language: .en) == "—")
    #expect(IPMasker.usageBadgeLabel(for: hosting, language: .en) == "Datacenter (DCH)")
    #expect(IPMasker.usageBadgeLabel(for: hosting, language: .zh) == "数据中心 (DCH)")
    #expect(IPMasker.usageBadgeLabel(for: isp, language: .en) == "ISP")
    #expect(IPMasker.usageBadgeLabel(for: mobile, language: .en) == "Mobile (MOB)")
    #expect(IPMasker.usageBadgeLabel(for: mobile, language: .zh) == "移动 (MOB)")
    #expect(IPMasker.usageBadgeLabel(for: unknown, language: .en) == "Unknown")
    #expect(IPMasker.usageBadgeLabel(for: unknown, language: .zh) == "未知")

    let residential = IPIntel(
        ip: "240e:3b0::1", country: "CN", region: "上海市",
        isp: "中国电信", usageType: "isp", usageTypeRaw: "residential"
    )
    #expect(IPMasker.usageShortLabel(for: residential, language: .zh) == "RES")
    #expect(IPMasker.usageBadgeLabel(for: residential, language: .zh) == "住宅 (RES)")
    #expect(IPMasker.usageBadgeLabel(for: residential, language: .en) == "Residential (RES)")

    let cleanSnap = EgressSnapshot(
        timestamp: Date(), activeV4: hosting, directV6: nil, systemProxy: nil, ipv6Leak: .none
    )
    let leakSnap = EgressSnapshot(
        timestamp: Date(), activeV4: hosting, directV6: isp, systemProxy: nil,
        ipv6Leak: .leaked(carrier: "Comcast", ip: isp.ip)
    )
    let ispSnap = EgressSnapshot(
        timestamp: Date(), activeV4: isp, directV6: nil, systemProxy: nil, ipv6Leak: .none
    )
    let offlineSnap = EgressSnapshot(
        timestamp: Date(), activeV4: nil, directV6: nil, systemProxy: nil, ipv6Leak: .none
    )
    #expect(IPMasker.menuBarTitle(snapshot: cleanSnap, isLoading: false, language: .en) == "🇺🇸 DCH")
    #expect(IPMasker.menuBarTitle(snapshot: leakSnap, isLoading: false, language: .en) == "🇺🇸 DCH ⚠️")
    #expect(IPMasker.menuBarTitle(snapshot: ispSnap, isLoading: false, language: .en) == "🇺🇸 ISP")
    #expect(IPMasker.menuBarTitle(snapshot: nil, isLoading: true, language: .en) == "◎ Checking")
    #expect(IPMasker.menuBarTitle(snapshot: offlineSnap, isLoading: false, language: .en) == "⚠️ Offline")
}

@Test
func globalIPv6LeakRulesAndEndpoints() {
    let usHosting = IPIntel(
        ip: "203.0.113.42", country: "US", asn: "AS14061",
        isp: "DigitalOcean", usageType: "hosting", isHosting: true
    )
    let deISP = IPIntel(
        ip: "2001:db8:49::1", country: "DE", asn: "AS3320",
        isp: "Deutsche Telekom AG", usageType: "isp", isHosting: false
    )
    let usISP = IPIntel(
        ip: "2001:db8:7922::1", country: "US", asn: "AS7922",
        isp: "Comcast", usageType: "isp", isHosting: false
    )
    let usISP2 = IPIntel(
        ip: "198.51.100.10", country: "US", asn: "AS7922",
        isp: "Comcast", usageType: "isp", isHosting: false
    )
    let deHosting = IPIntel(
        ip: "2001:db8:49::2", country: "DE", asn: "AS24940",
        isp: "Hetzner", usageType: "hosting", isHosting: true
    )
    let unknownGeoISP = IPIntel(
        ip: "2001:db8:99::1", country: "", asn: "AS7922",
        isp: "Comcast", usageType: "isp", isHosting: false
    )

    #expect(
        DualStackEvaluator.evaluateIPv6Leak(activeV4: usHosting, directV6: deISP, language: .en)
            == .leaked(carrier: "Deutsche Telekom AG", ip: "2001:db8:49::1")
    )
    #expect(
        DualStackEvaluator.evaluateIPv6Leak(activeV4: usHosting, directV6: usISP, language: .en)
            == .leaked(carrier: "Comcast", ip: "2001:db8:7922::1")
    )
    #expect(DualStackEvaluator.evaluateIPv6Leak(activeV4: usISP2, directV6: usISP, language: .en) == .none)
    #expect(DualStackEvaluator.evaluateIPv6Leak(activeV4: usHosting, directV6: deHosting, language: .en) == .none)
    #expect(
        DualStackEvaluator.evaluateIPv6Leak(activeV4: usHosting, directV6: unknownGeoISP, language: .en)
            == .leaked(carrier: "Comcast", ip: "2001:db8:99::1")
    )

    let zhEp = ProbeEndpoints(baseDomain: "detectradar.com", language: .zh)
    #expect(zhEp.v4IPURL.absoluteString == "https://4.detectradar.com/api/v1/ip?lang=zh")
    #expect(zhEp.v6IPURL.absoluteString == "https://6.detectradar.com/api/v1/ip?lang=zh")
    #expect(zhEp.webHomeURL.absoluteString == "https://detectradar.com/")
    #expect(zhEp.ipv6CheckURL.absoluteString == "https://detectradar.com/ipv6-leak-test/")

    let enEp = ProbeEndpoints(baseDomain: "detectradar.com", language: .en)
    #expect(enEp.v4IPURL.absoluteString == "https://4.detectradar.com/api/v1/ip?lang=en")
    #expect(enEp.v6IPURL.absoluteString == "https://6.detectradar.com/api/v1/ip?lang=en")
    #expect(enEp.webHomeURL.absoluteString == "https://detectradar.com/en/")
    #expect(enEp.ipv6CheckURL.absoluteString == "https://detectradar.com/en/ipv6-leak-test/")
}

@Test
func pacSanitizationAndLocalRouteStates() {
    let pacDict: [String: Any] = [
        "ProxyAutoConfigEnable": 1,
        "ProxyAutoConfigURLString": "http://user:secret@127.0.0.1:9090/proxy.pac?token=abc",
    ]
    #expect(SystemProxyReader.parsePACHost(pacDict) == "127.0.0.1:9090")
    #expect(SystemProxyReader.sanitizeURLHostPort("http://[::1]:7890/pac") == "[::1]:7890")
    #expect(SystemProxyReader.sanitizeURLHostPort("http://127.0.0.1:99999/pac") == nil)

    let proxy = ProxyEndpoint(scheme: .http, host: "127.0.0.1", port: 7890)

    let tunFakeIP = TunnelStateDetector.evaluate(
        systemProxy: nil,
        pacHost: nil,
        primaryInterface: "utun4",
        dnsServers: ["198.18.0.2"]
    )
    #expect(tunFakeIP.mode == .tun)
    #expect(tunFakeIP.tunActive == true)
    #expect(tunFakeIP.fakeIPDNS == true)
    #expect(tunFakeIP.cliMismatch == false)
    #expect(tunFakeIP.displayLine(language: .zh) == "代理  TUN 接管 · Fake-IP")

    let splitRouteTUN = TunnelStateDetector.evaluate(
        systemProxy: nil,
        pacHost: nil,
        primaryInterface: "en0",
        dnsServers: ["1.1.1.1"],
        routeInterface: "utun5"
    )
    #expect(splitRouteTUN.mode == .tun)
    #expect(splitRouteTUN.tunActive == true)
    #expect(splitRouteTUN.fakeIPDNS == false)
    #expect(splitRouteTUN.cliMismatch == false)

    let both = TunnelStateDetector.evaluate(
        systemProxy: proxy,
        pacHost: nil,
        primaryInterface: "utun4",
        dnsServers: ["198.18.0.2"]
    )
    #expect(both.mode == .tunAndProxy)
    #expect(both.displayLine(language: .zh).contains("并存"))

    let sysOnly = TunnelStateDetector.evaluate(
        systemProxy: proxy,
        pacHost: nil,
        primaryInterface: "en0",
        dnsServers: ["1.1.1.1"]
    )
    #expect(sysOnly.mode == .systemProxy)
    #expect(sysOnly.cliMismatch == true)
    #expect(sysOnly.displayLine(language: .zh) == "代理  系统代理 · 127.0.0.1:7890")

    let pacOnly = TunnelStateDetector.evaluate(
        systemProxy: nil,
        pacHost: "127.0.0.1:9090",
        primaryInterface: "en0",
        dnsServers: ["1.1.1.1"]
    )
    #expect(pacOnly.mode == .pac)
    #expect(pacOnly.cliMismatch == true)
    #expect(pacOnly.tooltip(language: .zh)?.contains("PAC") == true)

    let pacEmptyURL = TunnelStateDetector.evaluate(
        systemProxy: nil,
        pacHost: "",
        primaryInterface: "en0",
        dnsServers: ["1.1.1.1"]
    )
    #expect(pacEmptyURL.mode == .pac)
    #expect(pacEmptyURL.pacHost == nil)
    #expect(pacEmptyURL.cliMismatch == true)

    let direct = TunnelStateDetector.evaluate(
        systemProxy: nil,
        pacHost: nil,
        primaryInterface: "en0",
        dnsServers: ["223.5.5.5"]
    )
    #expect(direct.mode == .direct)
    #expect(direct.cliMismatch == false)
}

@Test
func aiAvailabilityClassifierAndServiceSummaries() {
    let antOK = AIAvailabilityClient.classifyHTTP(
        kind: .anthropic,
        statusCode: 401,
        contentType: "application/json",
        location: "",
        cfMitigated: "",
        bodySnippet: #"{"type":"error","error":{"type":"authentication_error"}}"#
    )
    #expect(antOK.status == .available)

    let antWAF = AIAvailabilityClient.classifyHTTP(
        kind: .anthropic,
        statusCode: 403,
        contentType: "text/html",
        location: "",
        cfMitigated: "challenge",
        bodySnippet: "<html>Attention Required</html>"
    )
    #expect(antWAF.status == .restricted)
    #expect(antWAF.status.label(language: .zh) == "访问受限")

    let oaiGeo = AIAvailabilityClient.classifyHTTP(
        kind: .openai,
        statusCode: 403,
        contentType: "application/json",
        location: "",
        cfMitigated: "",
        bodySnippet: #"{"error":{"code":"unsupported_country_region_territory"}}"#
    )
    #expect(oaiGeo.status == .geoBlocked)

    let oaiAuthWAF = AIAvailabilityClient.classifyHTTP(
        kind: .openaiAuth,
        statusCode: 403,
        contentType: "text/html",
        location: "",
        cfMitigated: "",
        bodySnippet: "<html>Cloudflare region edge block</html>"
    )
    #expect(oaiAuthWAF.status == .restricted)

    let gemOK = AIAvailabilityClient.classifyHTTP(
        kind: .gemini,
        statusCode: 400,
        contentType: "application/json; charset=UTF-8",
        location: "",
        cfMitigated: "",
        bodySnippet: #"{"error":{"code":400,"message":"API key not valid.","details":[{"reason":"API_KEY_INVALID"}]}}"#
    )
    #expect(gemOK.status == .available)

    let gemGeo = AIAvailabilityClient.classifyHTTP(
        kind: .gemini,
        statusCode: 400,
        contentType: "application/json; charset=UTF-8",
        location: "",
        cfMitigated: "",
        bodySnippet: #"{"error":{"code":400,"message":"User location is not supported for the API use.","status":"FAILED_PRECONDITION"}}"#
    )
    #expect(gemGeo.status == .geoBlocked)

    let agyOK = AIAvailabilityClient.classifyHTTP(
        kind: .cloudcode,
        statusCode: 401,
        contentType: "application/json; charset=UTF-8",
        location: "",
        cfMitigated: "",
        bodySnippet: #"{"error":{"code":401,"message":"Request is missing required authentication credential."}}"#
    )
    #expect(agyOK.status == .available)

    #expect(AIAvailabilityClient.classifyURLError(.serverCertificateUntrusted).status == .tlsError)
    #expect(AIAvailabilityClient.classifyURLError(.timedOut).status == .timeout)
    #expect(AIAvailabilityClient.classifyURLError(.cancelled).status == .unknown)
    #expect(AIAvailabilityClient.classifyURLError(.cannotConnectToHost).status == .unreachable)

    let report = AIAvailabilityReport(
        timestamp: Date(),
        route: .direct,
        probes: [
            AIProbeResult(id: .claudeCode, status: .available, httpStatus: 401, latencyMS: 186),
            AIProbeResult(id: .claudeCode, status: .available, httpStatus: 401, latencyMS: 186),
            AIProbeResult(id: .claudeAPI, status: .available, httpStatus: 401, latencyMS: 186),
            AIProbeResult(id: .codex, status: .restricted, httpStatus: 403, latencyMS: 150),
            AIProbeResult(id: .gptAPI, status: .available, httpStatus: 401, latencyMS: 140),
            AIProbeResult(id: .antigravity, status: .available, httpStatus: 401, latencyMS: 210),
            AIProbeResult(id: .geminiAPI, status: .geoBlocked, httpStatus: 400, latencyMS: 165),
        ]
    )
    let summaries = report.serviceSummaries(language: .zh)
    #expect(summaries.count == 3)
    #expect(summaries[0].name == "Claude" && summaries[0].statusText(language: .zh) == "可用" && !summaries[0].isPartialAvailable)
    #expect(summaries[0].tooltip.contains("可连接"))
    #expect(summaries[0].tooltip.contains("网页版"))
    #expect(!summaries[0].tooltip.contains("HTTP 401"))
    #expect(summaries[1].name == "OpenAI" && summaries[1].statusText(language: .zh) == "仅 API 可用" && summaries[1].isPartialAvailable)
    #expect(summaries[1].latencyMS == 140)
    #expect(summaries[1].tooltip.contains("建议切换更干净的节点"))
    #expect(!summaries[1].tooltip.contains("HTTP 403"))
    #expect(summaries[2].name == "Gemini" && summaries[2].statusText(language: .zh) == "仅 Antigravity 可用" && summaries[2].isPartialAvailable)
    #expect(summaries[2].latencyMS == 210)
    #expect(!summaries[2].tooltip.contains("HTTP 400"))

    let enSummaries = report.serviceSummaries(language: .en)
    #expect(enSummaries[0].tooltip.contains("Reachable"))
    #expect(enSummaries[0].tooltip.contains("web apps"))
    #expect(!enSummaries[0].tooltip.contains("HTTP 401"))
    #expect(enSummaries[1].statusText(language: .en) == "API only")
    #expect(enSummaries[2].statusText(language: .en) == "Antigravity only")

    let allBlocked = AIAvailabilityReport(
        timestamp: Date(),
        route: .direct,
        probes: [
            AIProbeResult(id: .codex, status: .restricted, httpStatus: 403, latencyMS: 150),
            AIProbeResult(id: .gptAPI, status: .restricted, httpStatus: 403, latencyMS: 140),
        ]
    )
    let blockedSummaries = allBlocked.serviceSummaries(language: .zh)
    #expect(blockedSummaries.count == 1)
    #expect(blockedSummaries[0].statusText(language: .zh) == "不可用 · 访问受限")
    #expect(!blockedSummaries[0].isPartialAvailable)
}
