import CFNetwork
import Foundation
import SystemConfiguration

public enum SystemProxyReader {
    public static func readSystemProxy() -> ProxyEndpoint? {
        readProxyConfig().endpoint
    }

    public static func readProxyConfig() -> (endpoint: ProxyEndpoint?, pacHost: String?) {
        guard let dict = SCDynamicStoreCopyProxies(nil) as? [String: Any] else {
            return (nil, nil)
        }
        return (parseSystemProxyDict(dict), parsePACHost(dict))
    }

    public static func parsePACHost(_ dict: [String: Any]) -> String? {
        let pacEnabled = (dict[kCFNetworkProxiesProxyAutoConfigEnable as String] as? NSNumber)?.boolValue ?? false
        guard pacEnabled else { return nil }
        guard let raw = (dict[kCFNetworkProxiesProxyAutoConfigURLString as String] as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines),
            !raw.isEmpty else {
            return ""
        }
        return sanitizeURLHostPort(raw) ?? ""
    }

    public static func sanitizeURLHostPort(_ raw: String) -> String? {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        let candidate = trimmed.contains("://") ? trimmed : "http://\(trimmed)"
        guard let components = URLComponents(string: candidate),
              let host = components.host, !host.isEmpty else {
            return nil
        }
        let formattedHost = host.contains(":") && !host.hasPrefix("[") ? "[\(host)]" : host
        if let port = components.port {
            guard (1...65535).contains(port) else { return nil }
            return "\(formattedHost):\(port)"
        }
        return formattedHost
    }

    public static func parseSystemProxyDict(_ dict: [String: Any]) -> ProxyEndpoint? {
        let httpsEnabled = (dict[kCFNetworkProxiesHTTPSEnable as String] as? NSNumber)?.boolValue ?? false
        let httpsHost = (dict[kCFNetworkProxiesHTTPSProxy as String] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let httpsPort = (dict[kCFNetworkProxiesHTTPSPort as String] as? NSNumber)?.intValue ?? 0
        if httpsEnabled, !httpsHost.isEmpty, (1...65535).contains(httpsPort) {
            return ProxyEndpoint(
                scheme: .http,
                host: httpsHost,
                port: httpsPort
            )
        }

        let httpEnabled = (dict[kCFNetworkProxiesHTTPEnable as String] as? NSNumber)?.boolValue ?? false
        let httpHost = (dict[kCFNetworkProxiesHTTPProxy as String] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let httpPort = (dict[kCFNetworkProxiesHTTPPort as String] as? NSNumber)?.intValue ?? 0
        if httpEnabled, !httpHost.isEmpty, (1...65535).contains(httpPort) {
            return ProxyEndpoint(
                scheme: .http,
                host: httpHost,
                port: httpPort
            )
        }

        let socksEnabled = (dict[kCFNetworkProxiesSOCKSEnable as String] as? NSNumber)?.boolValue ?? false
        let socksHost = (dict[kCFNetworkProxiesSOCKSProxy as String] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let socksPort = (dict[kCFNetworkProxiesSOCKSPort as String] as? NSNumber)?.intValue ?? 0
        if socksEnabled, !socksHost.isEmpty, (1...65535).contains(socksPort) {
            return ProxyEndpoint(
                scheme: .socks5,
                host: socksHost,
                port: socksPort
            )
        }

        return nil
    }

    public static func connectionProxyDictionary(for endpoint: ProxyEndpoint) -> [AnyHashable: Any] {
        switch endpoint.scheme {
        case .http, .https:
            return [
                kCFNetworkProxiesHTTPEnable as String: 1,
                kCFNetworkProxiesHTTPProxy as String: endpoint.host,
                kCFNetworkProxiesHTTPPort as String: endpoint.port,
                kCFNetworkProxiesHTTPSEnable as String: 1,
                kCFNetworkProxiesHTTPSProxy as String: endpoint.host,
                kCFNetworkProxiesHTTPSPort as String: endpoint.port,
            ]
        case .socks5:
            return [
                kCFNetworkProxiesSOCKSEnable as String: 1,
                kCFNetworkProxiesSOCKSProxy as String: endpoint.host,
                kCFNetworkProxiesSOCKSPort as String: endpoint.port,
            ]
        }
    }
}
