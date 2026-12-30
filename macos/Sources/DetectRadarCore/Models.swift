import Foundation

public struct PrivacyInfo: Codable, Equatable, Sendable {
    public let isVPN: Bool?
    public let isProxy: Bool?
    public let isResidentialProxy: Bool?
    public let isTor: Bool?
    public let isTorExit: Bool?
    public let isRelay: Bool?
    public let service: String?

    enum CodingKeys: String, CodingKey {
        case isVPN = "is_vpn"
        case isProxy = "is_proxy"
        case isResidentialProxy = "is_residential_proxy"
        case isTor = "is_tor"
        case isTorExit = "is_tor_exit"
        case isRelay = "is_relay"
        case service
    }

    public init(
        isVPN: Bool? = nil,
        isProxy: Bool? = nil,
        isResidentialProxy: Bool? = nil,
        isTor: Bool? = nil,
        isTorExit: Bool? = nil,
        isRelay: Bool? = nil,
        service: String? = nil
    ) {
        self.isVPN = isVPN
        self.isProxy = isProxy
        self.isResidentialProxy = isResidentialProxy
        self.isTor = isTor
        self.isTorExit = isTorExit
        self.isRelay = isRelay
        self.service = service
    }
}

public struct ASNDetail: Codable, Equatable, Sendable {
    public let number: Int?
    public let type: String?
    public let role: String?

    public init(number: Int? = nil, type: String? = nil, role: String? = nil) {
        self.number = number
        self.type = type
        self.role = role
    }
}

public struct IPIntel: Codable, Equatable, Sendable {
    public let ip: String
    public let country: String?
    public let countryName: String?
    public let region: String?
    public let city: String?
    public let asn: String?
    public let asnType: String?
    public let asnRole: String?
    public let org: String?
    public let isp: String?
    public let usageType: String?
    public let usageTypeRaw: String?
    public let accessType: String?
    public let isHosting: Bool?
    public let isMobile: Bool?
    public let isVPN: Bool?
    public let isProxy: Bool?
    public let isResidentialProxy: Bool?
    public let isTor: Bool?
    public let isTorExit: Bool?
    public let isRelay: Bool?
    public let relayProvider: String?
    public let isWARP: Bool?
    public let isCDN: Bool?
    public let isAnonymous: Bool?
    public let privacy: PrivacyInfo?
    public let sideTags: [String]?

    enum CodingKeys: String, CodingKey {
        case ip
        case country
        case countryName = "country_name"
        case region
        case city
        case asn
        case asnType = "asn_type"
        case asnRole = "asn_role"
        case org
        case isp
        case usageType = "usage_type"
        case usageTypeRaw = "usage_type_raw"
        case accessType = "access_type"
        case isHosting = "is_hosting"
        case isMobile = "is_mobile"
        case isVPN = "is_vpn"
        case isProxy = "is_proxy"
        case isResidentialProxy = "is_residential_proxy"
        case isTor = "is_tor"
        case isTorExit = "is_tor_exit"
        case isRelay = "is_relay"
        case relayProvider = "relay_provider"
        case isWARP = "is_warp"
        case isCDN = "is_cdn"
        case isAnonymous = "is_anonymous"
        case privacy
        case sideTags = "side_tags"
    }

    public init(
        ip: String,
        country: String? = nil,
        countryName: String? = nil,
        region: String? = nil,
        city: String? = nil,
        asn: String? = nil,
        asnType: String? = nil,
        asnRole: String? = nil,
        org: String? = nil,
        isp: String? = nil,
        usageType: String? = nil,
        usageTypeRaw: String? = nil,
        accessType: String? = nil,
        isHosting: Bool? = nil,
        isMobile: Bool? = nil,
        isVPN: Bool? = nil,
        isProxy: Bool? = nil,
        isResidentialProxy: Bool? = nil,
        isTor: Bool? = nil,
        isTorExit: Bool? = nil,
        isRelay: Bool? = nil,
        relayProvider: String? = nil,
        isWARP: Bool? = nil,
        isCDN: Bool? = nil,
        isAnonymous: Bool? = nil,
        privacy: PrivacyInfo? = nil,
        sideTags: [String]? = nil
    ) {
        self.ip = ip
        self.country = country
        self.countryName = countryName
        self.region = region
        self.city = city
        self.asn = asn
        self.asnType = asnType
        self.asnRole = asnRole
        self.org = org
        self.isp = isp
        self.usageType = usageType
        self.usageTypeRaw = usageTypeRaw
        self.accessType = accessType
        self.isHosting = isHosting
        self.isMobile = isMobile
        self.isVPN = isVPN
        self.isProxy = isProxy
        self.isResidentialProxy = isResidentialProxy
        self.isTor = isTor
        self.isTorExit = isTorExit
        self.isRelay = isRelay
        self.relayProvider = relayProvider
        self.isWARP = isWARP
        self.isCDN = isCDN
        self.isAnonymous = isAnonymous
        self.privacy = privacy
        self.sideTags = sideTags
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.ip = try c.decode(String.self, forKey: .ip)
        self.country = try c.decodeIfPresent(String.self, forKey: .country)
        self.countryName = try c.decodeIfPresent(String.self, forKey: .countryName)
        self.region = try c.decodeIfPresent(String.self, forKey: .region)
        self.city = try c.decodeIfPresent(String.self, forKey: .city)

        var decodedASN: String?
        var nestedASNType: String?
        var nestedASNRole: String?
        if let asnStr = try? c.decodeIfPresent(String.self, forKey: .asn) {
            decodedASN = asnStr
        } else if let asnNum = try? c.decodeIfPresent(Int.self, forKey: .asn), asnNum > 0 {
            decodedASN = "AS\(asnNum)"
        } else if let asnObj = try? c.decodeIfPresent(ASNDetail.self, forKey: .asn) {
            if let num = asnObj.number, num > 0 {
                decodedASN = "AS\(num)"
            }
            nestedASNType = asnObj.type
            nestedASNRole = asnObj.role
        }
        self.asn = decodedASN
        self.asnType = try c.decodeIfPresent(String.self, forKey: .asnType) ?? nestedASNType
        self.asnRole = try c.decodeIfPresent(String.self, forKey: .asnRole) ?? nestedASNRole

        self.org = try c.decodeIfPresent(String.self, forKey: .org)
        self.isp = try c.decodeIfPresent(String.self, forKey: .isp)
        self.usageType = try c.decodeIfPresent(String.self, forKey: .usageType)
        self.usageTypeRaw = try c.decodeIfPresent(String.self, forKey: .usageTypeRaw)
        self.accessType = try c.decodeIfPresent(String.self, forKey: .accessType)
        self.isHosting = try c.decodeIfPresent(Bool.self, forKey: .isHosting)
        self.isMobile = try c.decodeIfPresent(Bool.self, forKey: .isMobile)
        self.isVPN = try c.decodeIfPresent(Bool.self, forKey: .isVPN)
        self.isProxy = try c.decodeIfPresent(Bool.self, forKey: .isProxy)
        self.isResidentialProxy = try c.decodeIfPresent(Bool.self, forKey: .isResidentialProxy)
        self.isTor = try c.decodeIfPresent(Bool.self, forKey: .isTor)
        self.isTorExit = try c.decodeIfPresent(Bool.self, forKey: .isTorExit)
        self.isRelay = try c.decodeIfPresent(Bool.self, forKey: .isRelay)
        self.relayProvider = try c.decodeIfPresent(String.self, forKey: .relayProvider)
        self.isWARP = try c.decodeIfPresent(Bool.self, forKey: .isWARP)
        self.isCDN = try c.decodeIfPresent(Bool.self, forKey: .isCDN)
        self.isAnonymous = try c.decodeIfPresent(Bool.self, forKey: .isAnonymous)
        self.privacy = try c.decodeIfPresent(PrivacyInfo.self, forKey: .privacy)
        self.sideTags = try c.decodeIfPresent([String].self, forKey: .sideTags)
    }
}

public enum ProxyScheme: String, Codable, Equatable, Sendable {
    case http
    case https
    case socks5
}

public struct ProxyEndpoint: Equatable, Sendable {
    public let scheme: ProxyScheme
    public let host: String
    public let port: Int

    public init(
        scheme: ProxyScheme,
        host: String,
        port: Int
    ) {
        self.scheme = scheme
        self.host = host
        self.port = port
    }
}

public enum ProxyRouteMode: String, Codable, Equatable, Sendable {
    case direct
    case systemProxy = "system_proxy"
    case pac
    case tun
    case tunAndProxy = "tun_and_proxy"
}

public struct LocalRouteState: Equatable, Sendable {
    public let mode: ProxyRouteMode
    public let systemProxy: ProxyEndpoint?
    public let pacHost: String?
    public let tunActive: Bool
    public let fakeIPDNS: Bool

    public static let direct = LocalRouteState(
        mode: .direct,
        systemProxy: nil,
        pacHost: nil,
        tunActive: false,
        fakeIPDNS: false
    )

    public init(
        mode: ProxyRouteMode,
        systemProxy: ProxyEndpoint? = nil,
        pacHost: String? = nil,
        tunActive: Bool = false,
        fakeIPDNS: Bool = false
    ) {
        self.mode = mode
        self.systemProxy = systemProxy
        self.pacHost = pacHost
        self.tunActive = tunActive
        self.fakeIPDNS = fakeIPDNS
    }

    public var cliMismatch: Bool {
        !tunActive && (mode == .systemProxy || mode == .pac || systemProxy != nil || pacHost != nil)
    }

    public var systemHostText: String? {
        guard let p = systemProxy else { return nil }
        return "\(p.host):\(p.port)"
    }

    public func displayLine(language: AppLanguage) -> String {
        let prefix = language == .en ? "Route  " : "代理  "
        switch mode {
        case .tun:
            if fakeIPDNS {
                return prefix + "TUN · Fake-IP"
            }
            return prefix + "TUN"
        case .tunAndProxy:
            let portSuffix = systemProxy.map { " (:\($0.port))" } ?? (pacHost.map { " (\($0))" } ?? "")
            return prefix + (language == .en ? "TUN + Proxy\(portSuffix)" : "TUN + 系统代理\(portSuffix)")
        case .systemProxy:
            let host = systemHostText ?? ""
            return prefix + (language == .en ? "System Proxy · \(host)" : "系统代理 · \(host)")
        case .pac:
            if let pacHost, !pacHost.isEmpty {
                return prefix + "PAC · \(pacHost)"
            }
            return prefix + "PAC"
        case .direct:
            return prefix + (language == .en ? "Direct" : "直连")
        }
    }

    public func tooltip(language: AppLanguage) -> String? {
        switch mode {
        case .tun:
            if fakeIPDNS {
                return language == .en
                    ? "TUN mode is active (with Fake-IP). Browser and terminal tools typically share the same exit."
                    : "已由 TUN 接管全局流量（启用 Fake-IP），浏览器与终端通常走同一出口"
            }
            return language == .en
                ? "TUN mode is active. Browser and terminal tools typically share the same exit."
                : "已由 TUN 接管全局流量，浏览器与终端通常走同一出口"
        case .tunAndProxy:
            return language == .en
                ? "Both TUN and System Proxy are enabled; browser and terminal tools may use different exit IPs."
                : "同时开启了 TUN 和系统代理，浏览器与终端工具可能会走到不同的出口 IP"
        case .systemProxy:
            return language == .en
                ? "Only System Proxy is enabled. Browsers follow it, but terminal tools (Claude Code, Codex) usually need TUN mode or proxy env vars."
                : "当前仅开启了系统代理。浏览器和桌面软件会走代理，但终端工具（如 Claude Code、Codex）通常需要开启 TUN 或配置终端代理"
        case .pac:
            return language == .en
                ? "Only PAC auto-proxy is enabled. Browsers follow PAC rules, but most terminal tools ignore PAC and need TUN mode or proxy env vars."
                : "当前仅开启了 PAC 自动代理。浏览器会按规则分流，但多数终端工具不会读取 PAC，通常需要开启 TUN 或配置终端代理"
        case .direct:
            return language == .en
                ? "No System Proxy or TUN detected; traffic is going directly through your local network."
                : "未检测到系统代理或 TUN，当前直接经本地网络出网"
        }
    }
}

public enum AIProbeID: String, CaseIterable, Codable, Equatable, Sendable {
    case claudeCode = "claude_code"
    case codex = "codex"
    case antigravity = "antigravity"
    case claudeAPI = "claude_api"
    case gptAPI = "gpt_api"
    case geminiAPI = "gemini_api"

    public var isTool: Bool {
        switch self {
        case .claudeCode, .codex, .antigravity: return true
        case .claudeAPI, .gptAPI, .geminiAPI: return false
        }
    }

    public var displayName: String {
        switch self {
        case .claudeCode: return "Claude Code"
        case .codex: return "Codex"
        case .antigravity: return "Antigravity"
        case .claudeAPI: return "Claude"
        case .gptAPI: return "GPT"
        case .geminiAPI: return "Gemini"
        }
    }
}

public enum AIProbeStatus: String, Codable, Equatable, Sendable {
    case available
    case geoBlocked = "geo_blocked"
    case restricted
    case tlsError = "tls_error"
    case timeout
    case unreachable
    case unknown

    public func label(language: AppLanguage) -> String {
        if language == .en {
            switch self {
            case .available: return "Available"
            case .geoBlocked: return "Region Unsupported"
            case .restricted: return "Restricted"
            case .tlsError: return "TLS Error"
            case .timeout: return "Timeout"
            case .unreachable: return "Unreachable"
            case .unknown: return "Inconclusive"
            }
        }
        switch self {
        case .available: return "可用"
        case .geoBlocked: return "地区不支持"
        case .restricted: return "访问受限"
        case .tlsError: return "证书/TLS 异常"
        case .timeout: return "连接超时"
        case .unreachable: return "无法连接"
        case .unknown: return "无法判断"
        }
    }
}

public struct AIProbeResult: Equatable, Sendable {
    public let id: AIProbeID
    public let status: AIProbeStatus
    public let httpStatus: Int
    public let latencyMS: Int
    public let detail: String

    public init(
        id: AIProbeID,
        status: AIProbeStatus,
        httpStatus: Int = 0,
        latencyMS: Int = 0,
        detail: String = ""
    ) {
        self.id = id
        self.status = status
        self.httpStatus = httpStatus
        self.latencyMS = latencyMS
        self.detail = detail
    }
}

public struct AIServiceSummary: Equatable, Sendable {
    public let name: String
    public let status: AIProbeStatus
    public let availableOnlyID: AIProbeID?
    public let latencyMS: Int
    public let tooltip: String

    public init(
        name: String,
        status: AIProbeStatus,
        availableOnlyID: AIProbeID? = nil,
        latencyMS: Int,
        tooltip: String
    ) {
        self.name = name
        self.status = status
        self.availableOnlyID = availableOnlyID
        self.latencyMS = latencyMS
        self.tooltip = tooltip
    }

    public var isPartialAvailable: Bool {
        availableOnlyID != nil
    }

    public func statusText(language: AppLanguage) -> String {
        if let only = availableOnlyID {
            if language == .en {
                switch only {
                case .claudeAPI, .gptAPI, .geminiAPI: return "API only"
                case .claudeCode: return "Claude Code only"
                case .codex: return "Codex only"
                case .antigravity: return "Antigravity only"
                }
            }
            switch only {
            case .claudeAPI, .gptAPI, .geminiAPI: return "仅 API 可用"
            case .claudeCode: return "仅 Claude Code 可用"
            case .codex: return "仅 Codex 可用"
            case .antigravity: return "仅 Antigravity 可用"
            }
        }
        if language == .en {
            switch status {
            case .available: return "Available"
            case .geoBlocked: return "Unavailable · Region"
            case .restricted: return "Unavailable · Restricted"
            case .tlsError: return "Unavailable · TLS"
            case .timeout: return "Unavailable · Timeout"
            case .unreachable, .unknown: return "Unavailable"
            }
        }
        switch status {
        case .available: return "可用"
        case .geoBlocked: return "不可用 · 地区不支持"
        case .restricted: return "不可用 · 访问受限"
        case .tlsError: return "不可用 · 证书异常"
        case .timeout: return "不可用 · 超时"
        case .unreachable, .unknown: return "不可用"
        }
    }
}

public struct AIAvailabilityReport: Equatable, Sendable {
    public let timestamp: Date
    public let route: LocalRouteState
    public let probes: [AIProbeResult]

    public init(timestamp: Date, route: LocalRouteState, probes: [AIProbeResult]) {
        self.timestamp = timestamp
        self.route = route
        self.probes = probes
    }

    public func serviceSummaries(language: AppLanguage) -> [AIServiceSummary] {
        func rank(_ s: AIProbeStatus) -> Int {
            switch s {
            case .available: return 0
            case .unknown: return 1
            case .restricted: return 2
            case .geoBlocked: return 3
            case .tlsError: return 4
            case .timeout: return 5
            case .unreachable: return 6
            }
        }

        let byID = Dictionary(probes.map { ($0.id, $0) }, uniquingKeysWith: { _, latest in latest })

        func friendlyItemName(_ id: AIProbeID) -> String {
            switch id {
            case .claudeCode: return "Claude Code"
            case .claudeAPI: return "Claude API"
            case .codex: return language == .en ? "Codex (Sign-in & API)" : "Codex（登录与接口）"
            case .gptAPI: return "OpenAI API"
            case .antigravity: return "Antigravity"
            case .geminiAPI: return "Gemini API"
            }
        }

        func friendlyStatus(_ item: AIProbeResult) -> String {
            let lat = item.latencyMS > 0 ? " (\(AIAvailabilityClient.formatLatency(item.latencyMS)))" : ""
            if language == .en {
                switch item.status {
                case .available: return "Reachable\(lat)"
                case .geoBlocked: return "Not supported in this node's region"
                case .restricted: return "Access restricted (IP may be flagged or challenged)"
                case .tlsError: return "Secure connection failed (certificate error)"
                case .timeout: return "Timed out before reaching the service"
                case .unreachable: return "Could not connect to the service"
                case .unknown: return "Unexpected response; unable to confirm"
                }
            }
            switch item.status {
            case .available: return "可连接\(lat)"
            case .geoBlocked: return "当前节点地区不支持"
            case .restricted: return "访问受限，可能触发了 IP 风控或安全验证"
            case .tlsError: return "安全连接异常（证书校验失败）"
            case .timeout: return "连接超时，未能连上服务"
            case .unreachable: return "无法建立连接"
            case .unknown: return "返回了未预期响应，无法确认"
            }
        }

        func footerHint(for status: AIProbeStatus) -> String {
            if language == .en {
                switch status {
                case .available: return "Tests service reachability only; web apps may still show captchas or account checks."
                case .geoBlocked: return "Try switching to a supported region and press ⌘R to re-check."
                case .restricted: return "Try switching to a cleaner node and press ⌘R to re-check."
                case .tlsError: return "Check your proxy's HTTPS decryption or certificate settings."
                case .timeout, .unreachable: return "Check your proxy node or routing rules and press ⌘R to re-check."
                case .unknown: return "Press ⌘R to try again."
                }
            }
            switch status {
            case .available: return "仅测接口连通性，网页版仍可能受人机验证或账号风控影响"
            case .geoBlocked: return "建议切换到支持的国家或地区节点后按 ⌘R 重测"
            case .restricted: return "建议切换更干净的节点后按 ⌘R 重测"
            case .tlsError: return "请检查代理工具的抓包或解密证书设置"
            case .timeout, .unreachable: return "请检查代理节点状态或分流规则后按 ⌘R 重测"
            case .unknown: return "可按 ⌘R 稍后重测"
            }
        }

        func aggregate(name: String, ids: [AIProbeID]) -> AIServiceSummary? {
            let matched = ids.compactMap { byID[$0] }
            guard let first = matched.first else { return nil }
            var worst = first
            var maxLatency = first.latencyMS
            for item in matched.dropFirst() {
                if rank(item.status) > rank(worst.status) {
                    worst = item
                }
                if item.latencyMS > maxLatency {
                    maxLatency = item.latencyMS
                }
            }
            let availableItems = matched.filter { $0.status == .available }
            let failedItems = matched.filter { $0.status != .available }
            let availableOnly = (availableItems.count == 1 && !failedItems.isEmpty) ? availableItems[0] : nil
            let displayLatency = availableOnly?.latencyMS ?? maxLatency

            let sep = language == .en ? ": " : "："
            var tipLines = matched.map { item in
                "\(friendlyItemName(item.id))\(sep)\(friendlyStatus(item))"
            }
            tipLines.append(footerHint(for: worst.status))
            return AIServiceSummary(
                name: name,
                status: worst.status,
                availableOnlyID: availableOnly?.id,
                latencyMS: displayLatency,
                tooltip: tipLines.joined(separator: "\n")
            )
        }

        return [
            aggregate(name: "Claude", ids: [.claudeCode, .claudeAPI]),
            aggregate(name: "OpenAI", ids: [.codex, .gptAPI]),
            aggregate(name: "Gemini", ids: [.antigravity, .geminiAPI]),
        ].compactMap { $0 }
    }
}

public enum IPv6LeakStatus: Equatable, Sendable {
    case none
    case leaked(carrier: String, ip: String)

    public var isLeaked: Bool {
        if case .leaked = self { return true }
        return false
    }
}

public struct EgressSnapshot: Equatable, Sendable {
    public let timestamp: Date
    public let activeV4: IPIntel?
    public let directV6: IPIntel?
    public let systemProxy: ProxyEndpoint?
    public let localRoute: LocalRouteState
    public let ipv6Leak: IPv6LeakStatus
    public let errorMessage: String?

    public init(
        timestamp: Date,
        activeV4: IPIntel?,
        directV6: IPIntel?,
        systemProxy: ProxyEndpoint?,
        ipv6Leak: IPv6LeakStatus,
        errorMessage: String? = nil,
        localRoute: LocalRouteState? = nil
    ) {
        self.timestamp = timestamp
        self.activeV4 = activeV4
        self.directV6 = directV6
        self.systemProxy = systemProxy
        if let localRoute {
            self.localRoute = localRoute
        } else if let systemProxy {
            self.localRoute = LocalRouteState(mode: .systemProxy, systemProxy: systemProxy)
        } else {
            self.localRoute = .direct
        }
        self.ipv6Leak = ipv6Leak
        self.errorMessage = errorMessage
    }
}

public enum AppConfig {
    public static var baseDomain: String {
        let raw = UserDefaults.standard.string(forKey: "baseDomain")?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return raw.isEmpty ? "detectradar.com" : raw
    }

    public static var languageOverride: String? {
        let raw = UserDefaults.standard.string(forKey: "language")?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return raw.isEmpty ? nil : raw
    }
}
