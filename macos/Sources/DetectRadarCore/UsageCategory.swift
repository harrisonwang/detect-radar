import Foundation

public enum UsageCategory: String, CaseIterable, Sendable {
    case `private` = "private"
    case hosting
    case residential
    case satellite
    case cellular
    case isp
    case transit
    case business
    case education
    case government
    case traveler
    case unknown

    public static func parseCanonicalToken(_ token: String) -> UsageCategory? {
        switch token {
        case "hosting", "datacenter": return .hosting
        case "residential": return .residential
        case "cellular", "mobile": return .cellular
        case "business", "commercial": return .business
        case "education": return .education
        case "government": return .government
        case "traveler": return .traveler
        case "satellite": return .satellite
        default: return nil
        }
    }

    public var isAccessNetwork: Bool {
        switch self {
        case .residential, .cellular, .business, .education, .government, .traveler, .satellite, .isp:
            return true
        case .private, .hosting, .transit, .unknown:
            return false
        }
    }

    public func label(language: AppLanguage) -> String {
        if language == .en {
            switch self {
            case .private: return "Private"
            case .hosting: return "Datacenter"
            case .residential: return "Residential"
            case .satellite: return "Satellite"
            case .cellular: return "Mobile"
            case .isp: return "ISP"
            case .transit: return "Transit"
            case .business: return "Business"
            case .education: return "Education"
            case .government: return "Government"
            case .traveler: return "Public Access"
            case .unknown: return "Unknown"
            }
        }
        switch self {
        case .private: return "内网"
        case .hosting: return "数据中心"
        case .residential: return "住宅固网"
        case .satellite: return "住宅卫星"
        case .cellular: return "移动蜂窝"
        case .isp: return "综合运营商"
        case .transit: return "骨干网"
        case .business: return "企业网络"
        case .education: return "教育网"
        case .government: return "政府机构"
        case .traveler: return "公共热点"
        case .unknown: return "未知"
        }
    }
}
