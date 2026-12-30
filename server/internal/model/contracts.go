package model

type ConnectionCharacteristic string

const (
	ConnCharNoObviousAnomalies  ConnectionCharacteristic = "no_obvious_anomalies"
	ConnCharSuspectedTunneling  ConnectionCharacteristic = "suspected_tunneling"
	ConnCharSuspectedProxyRelay ConnectionCharacteristic = "suspected_proxy_relay"
	ConnCharInconclusive        ConnectionCharacteristic = "inconclusive"
)

type AccessType string

const (
	AccessFixed     AccessType = "fixed"
	AccessMobile    AccessType = "mobile"
	AccessSatellite AccessType = "satellite"
	AccessDialup    AccessType = "dialup"
	AccessUnknown   AccessType = "unknown"
)

type ExitSideTag string

const (
	SideTagDualISP            ExitSideTag = "dual_isp"
	SideTagSingleISP          ExitSideTag = "single_isp"
	SideTagWARP               ExitSideTag = "warp"
	SideTagICloudPrivateRelay ExitSideTag = "icloud_private_relay"
	SideTagCDN                ExitSideTag = "cdn"
)

type IdentityVerdict string

const (
	VerdictResidentialPass IdentityVerdict = "residential_pass"
	VerdictDatacenterFail  IdentityVerdict = "datacenter_fail"
	VerdictRelayNotice     IdentityVerdict = "relay_notice"
	VerdictGrayUnknown     IdentityVerdict = "gray_unknown"
)

type ProxyMode string

const (
	ProxyModeDirect      ProxyMode = "direct"
	ProxyModeSystemProxy ProxyMode = "system_proxy"
	ProxyModePAC         ProxyMode = "pac"
	ProxyModeTUN         ProxyMode = "tun"
	ProxyModeTUNAndProxy ProxyMode = "tun_and_proxy"
	ProxyModeEnvProxy    ProxyMode = "env_proxy"
	ProxyModeUnknown     ProxyMode = "unknown"
)

type AIProbeID string

const (
	AIProbeClaudeCode  AIProbeID = "claude_code"
	AIProbeCodex       AIProbeID = "codex"
	AIProbeAntigravity AIProbeID = "antigravity"
	AIProbeClaudeAPI   AIProbeID = "claude_api"
	AIProbeGPTAPI      AIProbeID = "gpt_api"
	AIProbeGeminiAPI   AIProbeID = "gemini_api"
)

type AIProbeStatus string

const (
	AIStatusAvailable   AIProbeStatus = "available"
	AIStatusGeoBlocked  AIProbeStatus = "geo_blocked"
	AIStatusRestricted  AIProbeStatus = "restricted"
	AIStatusTLSError    AIProbeStatus = "tls_error"
	AIStatusTimeout     AIProbeStatus = "timeout"
	AIStatusUnreachable AIProbeStatus = "unreachable"
	AIStatusUnknown     AIProbeStatus = "unknown"
)

type PlatformRegionID string

const (
	PlatformRegionGoogle     PlatformRegionID = "google"
	PlatformRegionApple      PlatformRegionID = "apple"
	PlatformRegionCloudflare PlatformRegionID = "cloudflare"
)

type PlatformRegionStatus string

const (
	PlatformStatusOK          PlatformRegionStatus = "ok"
	PlatformStatusMismatch    PlatformRegionStatus = "mismatch"
	PlatformStatusUnavailable PlatformRegionStatus = "unavailable"
)

type CompareState string

const (
	CompareStateSameIP        CompareState = "same_ip"
	CompareStateSameNetwork   CompareState = "same_network"
	CompareStateDifferentExit CompareState = "different_exit"
	CompareStateInconclusive  CompareState = "inconclusive"
)

type CompareReason string

const (
	CompareReasonExactMatch                 CompareReason = "exact_match"
	CompareReasonSameIPv6Prefix             CompareReason = "same_ipv6_prefix"
	CompareReasonDualStackSameNetwork       CompareReason = "dual_stack_same_network"
	CompareReasonSameASNDifferentIP         CompareReason = "same_asn_different_ip"
	CompareReasonBrowserProxyTerminalDirect CompareReason = "browser_proxy_terminal_direct"
	CompareReasonTerminalProxyBrowserDirect CompareReason = "terminal_proxy_browser_direct"
	CompareReasonDifferentRegion            CompareReason = "different_region"
	CompareReasonDifferentNetwork           CompareReason = "different_network"
	CompareReasonPrivateIP                  CompareReason = "private_ip"
	CompareReasonMissingEndpoint            CompareReason = "missing_endpoint"
)
