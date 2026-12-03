import Foundation

private final class NoRedirectDelegate: NSObject, URLSessionTaskDelegate, Sendable {
    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping (URLRequest?) -> Void
    ) {
        completionHandler(nil)
    }
}

public final class AIAvailabilityClient: Sendable {
    public enum EndpointKind: Sendable {
        case anthropic
        case openai
        case openaiAuth
        case gemini
        case cloudcode
    }

    private struct RawProbeOutcome: Sendable {
        let status: AIProbeStatus
        let httpStatus: Int
        let latencyMS: Int
        let detail: String
    }

    private let userAgent = "DetectRadarBar/0.1"

    public init() {}

    public func runCheck(route: LocalRouteState? = nil) async -> AIAvailabilityReport {
        let activeRoute = route ?? TunnelStateDetector.readLocalRouteState()
        let session = makeSession(route: activeRoute)
        defer { session.finishTasksAndInvalidate() }

        async let antTask = probe(
            session: session,
            kind: .anthropic,
            method: "GET",
            url: URL(string: "https://api.anthropic.com/v1/models")!
        )
        async let oaiTask = probe(
            session: session,
            kind: .openai,
            method: "GET",
            url: URL(string: "https://api.openai.com/v1/models")!
        )
        async let autTask = probe(
            session: session,
            kind: .openaiAuth,
            method: "GET",
            url: URL(string: "https://auth.openai.com/.well-known/openid-configuration")!
        )
        async let gemTask = probe(
            session: session,
            kind: .gemini,
            method: "GET",
            url: URL(string: "https://generativelanguage.googleapis.com/v1beta/models?key=invalid")!
        )
        async let agyTask = probe(
            session: session,
            kind: .cloudcode,
            method: "POST",
            url: URL(string: "https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist")!
        )

        let ant = await antTask
        let oai = await oaiTask
        let aut = await autTask
        let gem = await gemTask
        let agy = await agyTask

        let codexOutcome = combineCodex(openai: oai, auth: aut)

        let results: [AIProbeResult] = [
            AIProbeResult(id: .claudeCode, status: ant.status, httpStatus: ant.httpStatus, latencyMS: ant.latencyMS, detail: ant.detail),
            AIProbeResult(id: .codex, status: codexOutcome.status, httpStatus: codexOutcome.httpStatus, latencyMS: codexOutcome.latencyMS, detail: codexOutcome.detail),
            AIProbeResult(id: .antigravity, status: agy.status, httpStatus: agy.httpStatus, latencyMS: agy.latencyMS, detail: agy.detail),
            AIProbeResult(id: .claudeAPI, status: ant.status, httpStatus: ant.httpStatus, latencyMS: ant.latencyMS, detail: ant.detail),
            AIProbeResult(id: .gptAPI, status: oai.status, httpStatus: oai.httpStatus, latencyMS: oai.latencyMS, detail: oai.detail),
            AIProbeResult(id: .geminiAPI, status: gem.status, httpStatus: gem.httpStatus, latencyMS: gem.latencyMS, detail: gem.detail),
        ]

        return AIAvailabilityReport(
            timestamp: Date(),
            route: activeRoute,
            probes: results
        )
    }

    public static func formatLatency(_ ms: Int) -> String {
        guard ms > 0 else { return "" }
        if ms >= 1000 {
            return String(format: "%.1fs", Double(ms) / 1000.0)
        }
        return "\(ms)ms"
    }

    public static func classifyHTTP(
        kind: EndpointKind,
        statusCode: Int,
        contentType: String,
        location: String,
        cfMitigated: String,
        bodySnippet: String
    ) -> (status: AIProbeStatus, detail: String) {
        let ctLow = contentType.lowercased()
        let isJSON = ctLow.contains("application/json")
        let locLow = location.lowercased()
        let bodyLow = bodySnippet.lowercased()

        var result: (AIProbeStatus, String) = (.unknown, "HTTP \(statusCode)")

        switch kind {
        case .anthropic:
            if statusCode == 401 && isJSON {
                result = (.available, "HTTP 401 auth layer")
            } else if statusCode == 301 || statusCode == 302 {
                if locLow.contains("unavailable") || locLow.contains("region") || locLow.contains("country") {
                    result = (.geoBlocked, "HTTP \(statusCode) region redirect")
                } else {
                    result = (.restricted, "HTTP \(statusCode) redirect")
                }
            } else if statusCode == 403 {
                if (bodyLow.contains("unsupported") && (bodyLow.contains("region") || bodyLow.contains("country")))
                    || bodyLow.contains("not available in your") {
                    result = (.geoBlocked, "HTTP 403 geo")
                } else {
                    result = (.restricted, "HTTP 403")
                }
            } else if statusCode == 429 {
                result = (.restricted, "HTTP 429")
            }

        case .openai:
            if statusCode == 401 && isJSON {
                result = (.available, "HTTP 401 auth layer")
            } else if statusCode == 403 {
                if bodyLow.contains("unsupported_country_region_territory")
                    || (bodyLow.contains("unsupported") && (bodyLow.contains("country") || bodyLow.contains("region"))) {
                    result = (.geoBlocked, "HTTP 403 geo")
                } else {
                    result = (.restricted, "HTTP 403")
                }
            } else if statusCode == 429 {
                result = (.restricted, "HTTP 429")
            }

        case .openaiAuth:
            if statusCode == 200 && isJSON {
                result = (.available, "HTTP 200 OIDC")
            } else if statusCode == 403 {
                if bodyLow.contains("unsupported_country")
                    || (bodyLow.contains("unsupported") && (bodyLow.contains("region") || bodyLow.contains("country")))
                    || bodyLow.contains("not available in your") {
                    result = (.geoBlocked, "HTTP 403 geo")
                } else {
                    result = (.restricted, "HTTP 403")
                }
            } else if statusCode == 429 {
                result = (.restricted, "HTTP 429")
            }

        case .gemini:
            if statusCode == 400 && isJSON {
                if bodyLow.contains("user location is not supported") || bodyLow.contains("failed_precondition") {
                    result = (.geoBlocked, "HTTP 400 geo")
                } else if bodyLow.contains("api_key_invalid") || bodyLow.contains("api key not valid") {
                    result = (.available, "HTTP 400 auth layer")
                }
            } else if statusCode == 403 && isJSON {
                if bodyLow.contains("location is not supported")
                    || (bodyLow.contains("unsupported") && (bodyLow.contains("region") || bodyLow.contains("country"))) {
                    result = (.geoBlocked, "HTTP 403 geo")
                } else if bodyLow.contains("api_key") || bodyLow.contains("unregistered") || bodyLow.contains("permission_denied") {
                    result = (.available, "HTTP 403 auth layer")
                } else {
                    result = (.restricted, "HTTP 403")
                }
            } else if statusCode == 403 || statusCode == 429 {
                result = (.restricted, "HTTP \(statusCode)")
            }

        case .cloudcode:
            if statusCode == 401 && isJSON {
                result = (.available, "HTTP 401 auth layer")
            } else if statusCode == 400 || statusCode == 403 {
                if bodyLow.contains("location is not supported")
                    || (bodyLow.contains("unsupported") && bodyLow.contains("region"))
                    || bodyLow.contains("not available in your country") {
                    result = (.geoBlocked, "HTTP \(statusCode) geo")
                } else {
                    result = (.restricted, "HTTP \(statusCode)")
                }
            } else if statusCode == 429 {
                result = (.restricted, "HTTP 429")
            }
        }

        if !cfMitigated.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && result.0 != .available {
            return (.restricted, "HTTP \(statusCode) challenge")
        }
        return result
    }

    public static func classifyURLError(_ code: URLError.Code) -> (status: AIProbeStatus, detail: String) {
        switch code {
        case .secureConnectionFailed,
             .serverCertificateHasBadDate,
             .serverCertificateUntrusted,
             .serverCertificateHasUnknownRoot,
             .serverCertificateNotYetValid,
             .clientCertificateRejected,
             .clientCertificateRequired:
            return (.tlsError, "TLS \(code.rawValue)")
        case .timedOut:
            return (.timeout, "timeout")
        case .cancelled:
            return (.unknown, "cancelled")
        default:
            return (.unreachable, "err \(code.rawValue)")
        }
    }

    private func makeSession(route: LocalRouteState, timeout: TimeInterval = 5.0) -> URLSession {
        let config = URLSessionConfiguration.ephemeral
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.timeoutIntervalForRequest = timeout
        config.timeoutIntervalForResource = timeout + 1.0
        if let proxy = route.systemProxy {
            config.connectionProxyDictionary = SystemProxyReader.connectionProxyDictionary(for: proxy)
        }
        return URLSession(configuration: config, delegate: NoRedirectDelegate(), delegateQueue: nil)
    }

    private func probe(
        session: URLSession,
        kind: EndpointKind,
        method: String,
        url: URL
    ) async -> RawProbeOutcome {
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 5.0)
        req.httpMethod = method
        req.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        if method == "POST" {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.httpBody = Data("{}".utf8)
        }

        let start = Date()
        do {
            let (data, response) = try await session.data(for: req)
            let latencyMS = max(1, Int(Date().timeIntervalSince(start) * 1000.0))
            guard let http = response as? HTTPURLResponse else {
                return RawProbeOutcome(status: .unknown, httpStatus: 0, latencyMS: latencyMS, detail: "non-HTTP")
            }
            let ct = http.value(forHTTPHeaderField: "Content-Type") ?? ""
            let loc = http.value(forHTTPHeaderField: "Location") ?? ""
            let cfMit = http.value(forHTTPHeaderField: "cf-mitigated") ?? ""
            let snippet = String(decoding: data.prefix(1024), as: UTF8.self)
            let classified = Self.classifyHTTP(
                kind: kind,
                statusCode: http.statusCode,
                contentType: ct,
                location: loc,
                cfMitigated: cfMit,
                bodySnippet: snippet
            )
            return RawProbeOutcome(
                status: classified.status,
                httpStatus: http.statusCode,
                latencyMS: latencyMS,
                detail: classified.detail
            )
        } catch let urlErr as URLError {
            let latencyMS = max(1, Int(Date().timeIntervalSince(start) * 1000.0))
            let mapped = Self.classifyURLError(urlErr.code)
            return RawProbeOutcome(status: mapped.status, httpStatus: 0, latencyMS: latencyMS, detail: mapped.detail)
        } catch is CancellationError {
            let latencyMS = max(1, Int(Date().timeIntervalSince(start) * 1000.0))
            return RawProbeOutcome(status: .unknown, httpStatus: 0, latencyMS: latencyMS, detail: "cancelled")
        } catch {
            let latencyMS = max(1, Int(Date().timeIntervalSince(start) * 1000.0))
            return RawProbeOutcome(status: .unreachable, httpStatus: 0, latencyMS: latencyMS, detail: "connect error")
        }
    }

    private func combineCodex(openai: RawProbeOutcome, auth: RawProbeOutcome) -> RawProbeOutcome {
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
        let latency = max(openai.latencyMS, auth.latencyMS)
        if rank(auth.status) > rank(openai.status) {
            return RawProbeOutcome(status: auth.status, httpStatus: auth.httpStatus, latencyMS: latency, detail: auth.detail)
        }
        return RawProbeOutcome(status: openai.status, httpStatus: openai.httpStatus, latencyMS: latency, detail: openai.detail)
    }
}
