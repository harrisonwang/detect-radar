import Darwin
import Foundation
import SystemConfiguration

public enum TunnelStateDetector {
    public static func readLocalRouteState() -> LocalRouteState {
        let proxyConfig = SystemProxyReader.readProxyConfig()
        let dynamic = readDynamicStoreState()
        let routeIf = resolveIPv4RouteInterface(destination: "1.1.1.1")
        return evaluate(
            systemProxy: proxyConfig.endpoint,
            pacHost: proxyConfig.pacHost,
            primaryInterface: dynamic.primaryInterface,
            dnsServers: dynamic.dnsServers,
            routeInterface: routeIf
        )
    }

    public static func evaluate(
        systemProxy: ProxyEndpoint?,
        pacHost: String?,
        primaryInterface: String?,
        dnsServers: [String],
        routeInterface: String? = nil
    ) -> LocalRouteState {
        let fakeIPDNS = dnsServers.contains { isFakeIPAddress($0) }
        let primaryIsUTun = isTunnelInterface(primaryInterface)
        let routeIsUTun = isTunnelInterface(routeInterface)
        let tunActive = primaryIsUTun || routeIsUTun || fakeIPDNS
        let hasPAC = pacHost != nil
        let cleanPAC = pacHost?.isEmpty == true ? nil : pacHost

        let mode: ProxyRouteMode
        if tunActive && (systemProxy != nil || hasPAC) {
            mode = .tunAndProxy
        } else if tunActive {
            mode = .tun
        } else if systemProxy != nil {
            mode = .systemProxy
        } else if hasPAC {
            mode = .pac
        } else {
            mode = .direct
        }

        return LocalRouteState(
            mode: mode,
            systemProxy: systemProxy,
            pacHost: cleanPAC,
            tunActive: tunActive,
            fakeIPDNS: fakeIPDNS
        )
    }

    public static func isFakeIPAddress(_ ip: String) -> Bool {
        let trimmed = ip.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.hasPrefix("198.18.") || trimmed.hasPrefix("198.19.")
    }

    public static func isTunnelInterface(_ name: String?) -> Bool {
        guard let name else { return false }
        let lower = name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return lower.hasPrefix("utun")
    }

    private static func readDynamicStoreState() -> (primaryInterface: String?, dnsServers: [String]) {
        guard let store = SCDynamicStoreCreate(nil, "DetectRadarBar.Route" as CFString, nil, nil) else {
            return (nil, [])
        }
        let v4Primary = (SCDynamicStoreCopyValue(store, "State:/Network/Global/IPv4" as CFString) as? [String: Any])?["PrimaryInterface"] as? String
        let v6Primary = (SCDynamicStoreCopyValue(store, "State:/Network/Global/IPv6" as CFString) as? [String: Any])?["PrimaryInterface"] as? String
        let primary = v4Primary ?? v6Primary
        let dns = (SCDynamicStoreCopyValue(store, "State:/Network/Global/DNS" as CFString) as? [String: Any])?["ServerAddresses"] as? [String] ?? []
        return (primary, dns)
    }

    private static func resolveIPv4RouteInterface(destination: String) -> String? {
        let fd = socket(AF_INET, SOCK_DGRAM, 0)
        guard fd >= 0 else { return nil }
        defer { close(fd) }

        var remote = sockaddr_in()
        remote.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        remote.sin_family = sa_family_t(AF_INET)
        remote.sin_port = UInt16(53).bigEndian
        guard inet_pton(AF_INET, destination, &remote.sin_addr) == 1 else {
            return nil
        }

        let connectOK = withUnsafePointer(to: &remote) { ptr in
            ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sa in
                connect(fd, sa, socklen_t(MemoryLayout<sockaddr_in>.size)) == 0
            }
        }
        guard connectOK else { return nil }

        var local = sockaddr_in()
        var localLen = socklen_t(MemoryLayout<sockaddr_in>.size)
        let nameOK = withUnsafeMutablePointer(to: &local) { ptr in
            ptr.withMemoryRebound(to: sockaddr.self, capacity: 1) { sa in
                getsockname(fd, sa, &localLen) == 0
            }
        }
        guard nameOK, local.sin_addr.s_addr != 0 else { return nil }
        let localAddr = local.sin_addr.s_addr

        var ifaddrPtr: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&ifaddrPtr) == 0, let first = ifaddrPtr else {
            return nil
        }
        defer { freeifaddrs(first) }

        var cursor: UnsafeMutablePointer<ifaddrs>? = first
        while let current = cursor {
            defer { cursor = current.pointee.ifa_next }
            let flags = Int32(current.pointee.ifa_flags)
            guard (flags & IFF_UP) != 0,
                  (flags & IFF_RUNNING) != 0,
                  let addr = current.pointee.ifa_addr,
                  addr.pointee.sa_family == sa_family_t(AF_INET) else {
                continue
            }
            let sin = addr.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { $0.pointee }
            if sin.sin_addr.s_addr == localAddr {
                return String(cString: current.pointee.ifa_name)
            }
        }
        return nil
    }
}
