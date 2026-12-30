import Foundation

public enum IPMasker {
    private static let hkMoTwTokens = [
        "香港", "澳门", "澳門", "台湾", "臺灣",
        "hong kong", "macau", "macao", "taiwan",
    ]

    private static let verboseSuffixes = [
        "Communications Group Co., Ltd.",
        "Communications Co., Ltd.",
        "Cloud Services",
        "Internet Services",
        "Web Services",
        "Corporation",
        "Company",
        "Limited",
        "Co., Ltd.",
        "Co.,Ltd.",
        "Co. Ltd.",
        "Inc.",
        "Inc",
        "LLC",
        "Ltd.",
        "Ltd",
        "Corp.",
        "Corp",
        "GmbH",
        "Pte.",
        "Pte",
        "S.A.",
        "B.V.",
    ]

    public static func maskIP(_ ip: String) -> String {
        let trimmed = ip.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return "—" }

        let v4Parts = trimmed.split(separator: ".", omittingEmptySubsequences: false)
        if v4Parts.count == 4, v4Parts.allSatisfy({ Int($0) != nil }) {
            return "\(v4Parts[0]).\(v4Parts[1]).*.*"
        }

        if trimmed.contains(":") {
            let v6Parts = trimmed.split(separator: ":", omittingEmptySubsequences: true)
            if v6Parts.count >= 2 {
                return "\(v6Parts[0]):\(v6Parts[1]):*"
            }
            if let first = v6Parts.first {
                return "\(first):*"
            }
            return "*:*"
        }

        return "***"
    }

    public static func isMainlandChina(_ intel: IPIntel?) -> Bool {
        guard let intel else { return false }
        let code = (intel.country ?? "").trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        guard code == "CN" else { return false }
        let haystack = [intel.region, intel.countryName, intel.city]
            .compactMap { $0 }
            .joined(separator: " ")
            .lowercased()
        for token in hkMoTwTokens where haystack.contains(token) {
            return false
        }
        return true
    }

    public static func effectiveCountryCode(_ intel: IPIntel?) -> String {
        guard let intel else { return "" }
        let code = (intel.country ?? "").trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        guard code.count == 2, code != "XX", code != "ZZ" else { return "" }

        if code == "CN" {
            let haystack = [intel.region, intel.countryName, intel.city]
                .compactMap { $0 }
                .joined(separator: " ")
                .lowercased()
            if haystack.contains("香港") || haystack.contains("hong kong") { return "HK" }
            if haystack.contains("澳门") || haystack.contains("澳門") || haystack.contains("macau") || haystack.contains("macao") { return "MO" }
            if haystack.contains("台湾") || haystack.contains("臺灣") || haystack.contains("taiwan") { return "TW" }
        }
        return code
    }

    public static func flagEmoji(for countryCode: String) -> String {
        let upper = countryCode.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        guard upper.count == 2 else { return "🌐" }
        var scalars = String.UnicodeScalarView()
        for scalar in upper.unicodeScalars {
            guard scalar.value >= 65 && scalar.value <= 90,
                  let indicator = UnicodeScalar(127397 + scalar.value) else {
                return "🌐"
            }
            scalars.append(indicator)
        }
        return String(scalars)
    }

    public static func regionDisplayName(for intel: IPIntel?, language: AppLanguage = .zh) -> String {
        let code = effectiveCountryCode(intel)
        if language == .en {
            switch code {
            case "HK": return "Hong Kong"
            case "MO": return "Macao"
            case "TW": return "Taiwan"
            case "CN": return "Mainland China"
            case "": return "Unknown"
            default:
                return Locale(identifier: "en_US").localizedString(forRegionCode: code) ?? code
            }
        }
        switch code {
        case "HK": return "中国香港"
        case "MO": return "中国澳门"
        case "TW": return "中国台湾"
        case "CN": return "中国大陆"
        case "": return "地区未知"
        default:
            return Locale(identifier: "zh_CN").localizedString(forRegionCode: code) ?? code
        }
    }

    public static func shortProviderName(for intel: IPIntel?, language: AppLanguage = .zh) -> String {
        guard let intel else { return language == .en ? "Unknown" : "未知" }
        var raw = ""
        for candidate in [intel.isp, intel.org] {
            let trimmed = (candidate ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty, trimmed != "-", trimmed.lowercased() != "unknown" {
                raw = trimmed
                break
            }
        }
        if raw.isEmpty {
            return formatASN(intel.asn) ?? (language == .en ? "Unknown network" : "未知网络")
        }

        var current = raw
        var changed = true
        while changed {
            changed = false
            current = current.trimmingCharacters(in: CharacterSet.whitespacesAndNewlines.union(CharacterSet(charactersIn: ",.")))
            for suffix in verboseSuffixes {
                if current.count > suffix.count,
                   current.lowercased().hasSuffix(suffix.lowercased()) {
                    let prefixEnd = current.index(current.endIndex, offsetBy: -suffix.count)
                    let before = current[current.startIndex..<prefixEnd]
                    if before.last?.isWhitespace == true || before.last == "," {
                        current = String(before)
                        changed = true
                        break
                    }
                }
            }
        }
        current = current.trimmingCharacters(in: CharacterSet.whitespacesAndNewlines.union(CharacterSet(charactersIn: ",.")))
        return current.isEmpty ? raw : current
    }

    public static func formatASN(_ raw: String?) -> String? {
        guard let trimmed = raw?.trimmingCharacters(in: .whitespacesAndNewlines), !trimmed.isEmpty else {
            return nil
        }
        let upper = trimmed.uppercased()
        if upper == "-" || upper == "UNKNOWN" { return nil }
        return upper.hasPrefix("AS") ? upper : "AS\(trimmed)"
    }

    private static func normalizedToken(_ raw: String?) -> String {
        (raw ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    private static func canonicalUsageToken(_ token: String) -> String? {
        switch token {
        case "hosting", "datacenter": return "hosting"
        case "residential": return "residential"
        case "cellular", "mobile": return "cellular"
        case "business": return "business"
        case "education": return "education"
        case "government": return "government"
        case "traveler": return "traveler"
        case "satellite": return "satellite"
        default: return nil
        }
    }

    private static func privacyService(_ intel: IPIntel) -> String {
        let nested = normalizedToken(intel.privacy?.service)
        if !nested.isEmpty { return nested }
        return normalizedToken(intel.relayProvider)
    }

    public static func isHosting(_ intel: IPIntel) -> Bool {
        if intel.isHosting == true { return true }
        let usage = normalizedToken(intel.usageType)
        let raw = normalizedToken(intel.usageTypeRaw)
        return usage == "hosting" || raw == "hosting" || raw == "datacenter"
    }

    public struct PrivacyNote: Equatable, Sendable {
        public let prefix: String
        public let value: String
        public let isFlagged: Bool

        public init(prefix: String, value: String, isFlagged: Bool) {
            self.prefix = prefix
            self.value = value
            self.isFlagged = isFlagged
        }

        public var displayLine: String {
            "\(prefix)  \(value)"
        }
    }

    public static func privacyNote(for intel: IPIntel, language: AppLanguage = .zh) -> PrivacyNote? {
        let p = intel.privacy
        let hasVPN = p?.isVPN == true || intel.isVPN == true
        let hasProxy = p?.isProxy == true || intel.isProxy == true
        let hasResProxy = p?.isResidentialProxy == true || intel.isResidentialProxy == true
        let hasTor = p?.isTor == true || p?.isTorExit == true || intel.isTor == true || intel.isTorExit == true
        let service = privacyService(intel)
        let isWARP = service == "cloudflare_warp" || intel.isWARP == true
        let isICloud = service == "icloud_private_relay"
        let hasRelay = p?.isRelay == true || intel.isRelay == true || isWARP || isICloud || !service.isEmpty

        var flags: [String] = []
        if hasVPN { flags.append("VPN") }
        if hasResProxy {
            flags.append(language == .en ? "Residential Proxy" : "住宅代理")
        } else if hasProxy {
            flags.append(language == .en ? "Proxy" : "代理")
        }
        if hasTor {
            flags.append(language == .en ? "Tor Exit" : "Tor 出口")
        }
        if !flags.isEmpty {
            return PrivacyNote(
                prefix: language == .en ? "Flag" : "标记",
                value: flags.joined(separator: " / "),
                isFlagged: true
            )
        }
        if isWARP {
            return PrivacyNote(
                prefix: language == .en ? "Relay" : "中继",
                value: "Cloudflare WARP",
                isFlagged: false
            )
        }
        if isICloud {
            return PrivacyNote(
                prefix: language == .en ? "Relay" : "中继",
                value: language == .en ? "iCloud Private Relay" : "iCloud 专用代理",
                isFlagged: false
            )
        }
        if hasRelay {
            return PrivacyNote(
                prefix: language == .en ? "Relay" : "中继",
                value: language == .en ? "Privacy Relay" : "隐私中继",
                isFlagged: false
            )
        }
        return nil
    }

    public static func isProxyOrHosting(_ intel: IPIntel) -> Bool {
        let p = intel.privacy
        let hasVPN = p?.isVPN == true || intel.isVPN == true
        let hasProxy = p?.isProxy == true || intel.isProxy == true
        let hasResProxy = p?.isResidentialProxy == true || intel.isResidentialProxy == true
        let hasTor = p?.isTor == true || p?.isTorExit == true || intel.isTor == true || intel.isTorExit == true
        let hasRelay = p?.isRelay == true || intel.isRelay == true || intel.isWARP == true || !privacyService(intel).isEmpty
        return isHosting(intel)
            || hasVPN
            || hasProxy
            || hasResProxy
            || hasTor
            || hasRelay
            || intel.isAnonymous == true
    }

    private static let accessResolvedTypes: Set<String> = [
        "residential", "cellular", "business", "education", "government", "traveler", "satellite", "isp",
    ]

    public static func isAccessNetwork(_ intel: IPIntel) -> Bool {
        if isProxyOrHosting(intel) { return false }
        let resolved = resolvedUsageType(for: intel)
        if accessResolvedTypes.contains(resolved) { return true }
        if resolved == "private" || resolved == "transit" { return false }
        let access = normalizedToken(intel.accessType)
        return ["fixed", "mobile", "satellite", "dialup"].contains(access)
    }

    public static func usageKind(for intel: IPIntel) -> UsageKind {
        if privacyNote(for: intel)?.isFlagged == true {
            return .caution
        }
        if isHosting(intel) { return .hosting }
        if accessResolvedTypes.contains(resolvedUsageType(for: intel)) {
            return .isp
        }
        return .unknown
    }

    private static func resolvedUsageType(for intel: IPIntel) -> String {
        let usage = normalizedToken(intel.usageType)
        let raw = normalizedToken(intel.usageTypeRaw)
        let access = normalizedToken(intel.accessType)
        let asnType = normalizedToken(intel.asnType)
        let asnRole = normalizedToken(intel.asnRole)

        if usage == "private" || raw == "private" || (intel.country ?? "").uppercased() == "LOCAL" {
            return "private"
        }
        if isHosting(intel) { return "hosting" }
        if let canonical = canonicalUsageToken(usage) {
            return canonical
        }
        if let canonical = canonicalUsageToken(raw) {
            return canonical
        }
        if access == "mobile" || intel.isMobile == true {
            return "cellular"
        }
        if access == "satellite" {
            return "satellite"
        }
        if asnRole == "transit" {
            return "transit"
        }
        if asnType == "isp" || usage == "isp" || raw == "isp" {
            return "isp"
        }
        return "unknown"
    }

    public static func usageShortLabel(for intel: IPIntel, language: AppLanguage = .zh) -> String {
        usageBadgeLabel(for: intel, language: language)
    }

    public static func usageBadgeLabel(for intel: IPIntel, language: AppLanguage = .zh) -> String {
        let resolved = resolvedUsageType(for: intel)
        let isSatelliteAccess = normalizedToken(intel.accessType) == "satellite"
        if language == .en {
            switch resolved {
            case "private": return "Private"
            case "hosting": return "Datacenter"
            case "residential": return isSatelliteAccess ? "Satellite" : "Residential"
            case "isp": return "ISP"
            case "cellular": return "Mobile"
            case "business": return "Business"
            case "education": return "Education"
            case "government": return "Government"
            case "traveler": return "Public Access"
            case "satellite": return "Satellite"
            case "transit": return "Transit"
            default: return "Unknown"
            }
        }
        switch resolved {
        case "private": return "内网"
        case "hosting": return "数据中心"
        case "residential": return isSatelliteAccess ? "住宅卫星" : "住宅固网"
        case "isp": return "综合运营商"
        case "cellular": return "移动蜂窝"
        case "business": return "企业网络"
        case "education": return "教育网"
        case "government": return "政府机构"
        case "traveler": return "公共热点"
        case "satellite": return "住宅卫星"
        case "transit": return "骨干网"
        default: return "未知"
        }
    }

    private static func nonRedundantCity(for intel: IPIntel?, language: AppLanguage = .zh) -> String? {
        let code = effectiveCountryCode(intel)
        let region = regionDisplayName(for: intel, language: language)
        let city = (intel?.city ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if city.isEmpty {
            return nil
        }
        let lowerCity = city.lowercased()
        let redundantCityStates: Set<String> = ["singapore", "新加坡", "hong kong", "香港", "macau", "macao", "澳门", "澳門"]
        if lowerCity == region.lowercased() || (["SG", "HK", "MO"].contains(code) && redundantCityStates.contains(lowerCity)) {
            return nil
        }
        return city
    }

    public static func countryBadgeLine(for intel: IPIntel?, language: AppLanguage = .zh) -> String {
        let code = effectiveCountryCode(intel)
        if language == .en {
            return code.isEmpty ? "🌐 Unknown" : "\(flagEmoji(for: code)) \(code)"
        }
        return "\(flagEmoji(for: code)) \(regionDisplayName(for: intel, language: .zh))"
    }

    public static func providerDetailLine(for intel: IPIntel?, language: AppLanguage = .zh) -> String {
        let provider = shortProviderName(for: intel, language: language)
        if let city = nonRedundantCity(for: intel, language: language) {
            return "\(provider) · \(city)"
        }
        return provider
    }

    public static func menuBarTitle(snapshot: EgressSnapshot?, isLoading: Bool, language: AppLanguage = .zh) -> String {
        guard let snapshot else {
            return isLoading ? (language == .en ? "◎ Checking" : "◎ 检测中") : "DetectRadar"
        }
        guard let primary = snapshot.activeV4 ?? snapshot.directV6 else {
            return isLoading ? (language == .en ? "◎ Checking" : "◎ 检测中") : (language == .en ? "⚠️ Offline" : "⚠️ 离线")
        }
        let flag = flagEmoji(for: effectiveCountryCode(primary))
        let kind = usageShortLabel(for: primary, language: language)
        let base = "\(flag) \(kind)"
        return snapshot.ipv6Leak.isLeaked ? "\(base) ⚠️" : base
    }
}
