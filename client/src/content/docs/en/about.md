---
title: "How It Works: DNS, WebRTC & IPv6 Leak Methodology"
h1: "How DetectRadar Works"
description: "Learn how DetectRadar checks exit IP reputation, timezone and language consistency, DNS/WebRTC/IPv6 leaks, public data sources, CLI usage, and privacy limits."
canonical: "/en/about/"
locale: "en"
ogImage: "/og-about-en.png"
pageType: "article"
datePublished: "2026-10-23"
dateModified: "2026-12-02"
hasFaqs: true
---

Open DetectRadar to inspect your current exit IP (residential ISP vs. datacenter), ASN and 30-day ASN human traffic ratio, timezone and language consistency, DNS / WebRTC / IPv6 leaks, and browser fingerprint integrity. Below is the exact methodology behind each check; for step-by-step fixes by symptom, visit [Troubleshooting Guides](/en/guides/), and for embeddable live visitor SVG cards and open read-only API docs, see [Visitor IP Card & API](/en/card/).

## What Is Checked

- **Exit IP & Network Type**: Identifies geolocation, ISP/organization, and ASN (listing both IPv4 and IPv6 exits alongside an `IPv4 preferred` / `IPv6 preferred` badge when dual-stack connectivity is active), distinguishing consumer residential/mobile ISPs from cloud and hosting providers. Also shows Cloudflare Radar 30-day ASN-level human traffic ratio (network background context, not an individual IP score), public blocklists, and Tor exit lists.
- **Connection Characteristics (Beta)**: Compares same-window HTTP RTT against server-side TCP RTT (RTT delta) and inspects peer TCP MSS via read-only server kernel socket queries to estimate path MTU (`MSS+40` for IPv4, `MSS+60` for IPv6). Outputs non-mutually-exclusive labels (`No Obvious Anomalies`, `PPPoE`, `Suspected VPN`, `Suspected Proxy`, `Inconclusive`) for informational reference only; excluded from scoring.
- **[Split Routing Test](/en/split-routing-test/)**: Dedicated specialist page where your browser concurrently queries 35 public echo endpoints across AI, social, payment, community, developer, crypto, prediction, and domestic services (`ChatGPT`, `Claude`, `Grok`, `Perplexity`, `OpenRouter`, `Midjourney`, `X`, `Discord`, `Medium`, `Substack`, `Wise`, `Revolut`, `Lemon Squeezy`, `Polar`, `LINUX DO`, `NodeSeek`, `V2EX`, `Product Hunt`, `Stack Overflow`, `npm`, `AWS`, `GitLab`, `Docker Hub`, `Notion`, `Cloudflare`, `OKX`, `Coinbase`, `Kraken`, `Bitget`, `Polymarket`, `Metaculus`, `Tencent`, `ByteDance`, `NetEase`, `ipip.net`), resolves each distinct exit's city, ISP, and ASN via DetectRadar's rate-limited offline-only endpoint (`POST /api/v1/split/exits`, capped at 8 IPs, local `ip2region` + `IP2Location MMDB` only with zero external API calls and zero retention), and renders a planar exit fork diagram organized by exit IP and category rows with measured latency, local baseline/last-run diff (`localStorage`), and optional terminal egress comparison—reporting objective observations only.
- **Timezone & Language**: Checks whether your browser timezone and preferred language align with the exit IP region. Hardware specs (CPU cores, RAM, touch points) are shown for context only and are never penalized.
- **Network Leaks**: Tests whether DNS lookups, WebRTC ICE candidates, or IPv6 traffic bypass your current exit.
- **Browser Fingerprint**: Checks whether native Canvas or Audio APIs appear overridden (hooked), checks `navigator.webdriver`, and verifies that the WebGL GPU renderer matches your declared OS (checked against OS only, never exit country).
- **Strict vs. Daily Mode & Local History**: Strict mode evaluates all signals including timezone, language, datacenter IPs, and fingerprint hooks. Daily mode focuses on leaks and high-risk IP flags (blocklists, known proxies, high fraud score, WebGL OS mismatch, automation), showing timezone, language, clean datacenter IPs, and hooks as informational only. Recent checks are stored locally in your browser only, showing an inline before/after diff (`vs. previous`) and a local recent exits list after switching nodes.

<h2 id="dns">How DNS Leak Detection Works</h2>

The [DNS Leak Test](/en/dns-leak-test/) generates fresh random subdomains on every run to bypass local DNS caches and capture the actual recursive resolvers reaching our authoritative nameserver.

- **Leak detected**: Observed local ISP DNS resolvers in a different region than your exit IP (treating Mainland China, Hong Kong, Macao, and Taiwan distinctly), or local ISP resolvers on a different ASN bypassing a datacenter/proxy exit.
- **No leak**: Same-region direct ISP traffic, or public DNS resolvers (Cloudflare, Google, Quad9, OpenDNS, NextDNS, Control D, AdGuard, Mullvad DNS, AliDNS, DNSPod, etc.) and datacenter resolvers.
- **No DNS result / Inconclusive**: Shown as "No DNS result" if blockers or timeouts prevent queries from arriving, or "Inconclusive" when exit or resolver network data is incomplete.

<h2 id="webrtc">How WebRTC Leak Detection Works</h2>

WebRTC peer-to-peer connectivity can bypass browser proxies and expose real public or LAN IP addresses. The [WebRTC Leak Test](/en/webrtc-leak-test/) gathers browser ICE candidates via our self-hosted same-domain RFC 5389 UDP STUN server (`stun:detectradar.com:3478`) — avoiding third-party Google STUN dependencies, regional blockage, and split-tunnel routing mismatches — and compares exposed public IPs against your current exit IP without retaining candidate IPs.

- **Leak detected**: Public ICE candidates belonging to another region or another ISP/network, or bypassing a proxy/datacenter exit (including native IPv6 leaking around an IPv4-only tunnel). When the page uses a direct residential/mobile ISP exit while WebRTC routes through a proxy or datacenter node, it is also flagged as **Leak detected** with a dedicated **reverse split-tunnel** explanation (distinguished from classic `public-leak`).
- **No leak**: Public IP matching your exit, same-ISP dual-stack IPv4/IPv6, same `/64` IPv6 privacy prefix, shared CGNAT exits on the same ISP, LAN-only or mDNS (`*.local`) masked addresses, or WebRTC disabled.
- **Inconclusive**: Public candidates were observed, but your exit IP could not be retrieved for comparison.

<h2 id="ipv6">How IPv6 Leak Detection Works</h2>

Both the [IPv6 Leak Test](/en/ipv6-leak-test/) and the home diagnostic probe dedicated IPv4-only (`4.detectradar.com`) and IPv6-only (`6.detectradar.com`) endpoints concurrently, without depending on WebRTC.

- **Leak detected**: IPv6 connects directly via a cross-region ISP, or IPv4 uses a datacenter/proxy exit while IPv6 bypasses it via a local ISP on a different ASN.
- **No leak**: IPv4-only or IPv6-only connectivity, same-region direct dual-stack, or datacenter/WARP split routing.
- **Inconclusive**: Neither IPv4 nor IPv6 probe endpoints were reachable, or IPv6 exited in another region/alongside a proxy with an unclassified network type.
- **Transport MTU corroboration**: When both IPv4 and IPv6 probes observe unclamped estimated MTUs where one stack is below `1492` and the other is `1492` or above (gap ≥ 20), an additional transport-layer note is shown as corroborating evidence without changing the leak rules above.

<h2 id="connection">How Connection Characteristics Work (Beta)</h2>

The bottom strip of the home Network Identity card observes two independent transport signals on your live connection: same-window **RTT Delta** (HTTP RTT minus server-side TCP RTT) and **Estimated MTU** derived from peer TCP MSS (`MSS+40` for IPv4, `MSS+60` for IPv6) via read-only server kernel queries (`NETLINK_SOCK_DIAG`). Because both signals are orthogonal, output tags are **non-mutually-exclusive** (for example, a residential PPPoE proxy or a proxy node using a WireGuard exit can match two tags simultaneously):

- **No Obvious Anomalies**: Both RTT delta and estimated MTU were observed without triggering VPN or proxy relay signals (connections classified as mobile cellular or clamped at the probe server's own link MTU ceiling do not trigger false alerts).
- **PPPoE**: Non-hosting exit with unclamped estimated MTU equal to `1492` (IPv4 MSS `1452` / IPv6 MSS `1432`), matching typical PPPoE dial-up overhead (common on home broadband and some office lines).
- **Suspected VPN**: Hosting exit with estimated MTU below `1492`, or low MTU combined with proxy RTT delta (e.g. VPNs, WireGuard, WARP, IPsec, or OpenVPN).
- **Suspected Proxy**: Same-window RTT delta reaches `max(30 ms, server TCP RTT × 20%)`, suggesting web traffic is terminated and relayed through a proxy server.
- **Inconclusive**: Shown when either RTT delta or estimated MTU could not be observed and no positive characteristic matched, separating incomplete sampling from a clean result.

Caveats: MTU `1492` is not exclusive to home broadband, and residential PPPoE links can also use `1500` MTU; when a probe server's own interface MTU is below `1500` (e.g. `1460` on some cloud VPCs), readings hitting that ceiling are marked clamped (`mtu_clamped`) and `1492` vs. `1500` cannot be distinguished; the current implementation inspects RTT delta and MSS/MTU only and does not claim OS TCP fingerprinting; and "No Obvious Anomalies" does not prove a direct connection or absence of a proxy. All Connection Characteristics readings and tags are Beta informational signals only and are excluded from risk scoring.

<h2 id="boundaries">Scope & Privacy</h2>

- DetectRadar only inspects your current connection and does not provide arbitrary third-party IP lookup.
- "No obvious issues" means no contradictions or leaks were observed during this run; it is not a guarantee against third-party anti-bot or risk systems. DetectRadar is a diagnostic tool only and does not provide proxy or fingerprint spoofing features.
- Canvas rendering output is hashed locally in your browser into an irreversible hash before submission (raw pixels are never uploaded); Audio checks inspect only whether native methods are overridden, and WebGL submits only the GPU renderer string to verify consistency with your declared OS. Shareable text summaries and PNG cards are generated locally with full IP addresses masked automatically. See our [Privacy Policy](/en/privacy/) and [Terms of Service](/en/terms/).

<h2 id="sources">Data Sources & Open Source</h2>

- **Geolocation & ASN**: Combines offline IP2Location / DB-IP databases, ip2region (Mainland China), PeeringDB global ISP ASNs, Team Cymru live BGP lookups, and rDNS heuristics.
- **Public Reputation**: Checks Spamhaus, SpamCop, Barracuda, and DroneBL public DNSBLs and the official Tor exit list (DetectRadar never actively scans user ports).
- **Human Traffic Ratio**: Powered by Cloudflare Radar 30-day ASN HTTP traffic statistics (cached for 24 hours in Redis), reflecting overall ASN composition rather than an individual IP.
- **Live DNS, STUN & Dual-Stack Probes**: Operated on self-hosted CoreDNS + DNSTap authoritative nameservers, a same-domain RFC 5389 UDP STUN server (`3478/udp`), and dedicated single-stack endpoints (`4.detectradar.com` / `6.detectradar.com`).
- **Open Source**: DetectRadar is an independent, free, zero-signup project published under the MIT license on <a href="https://github.com/harrisonwang/detect-radar" target="_blank" rel="noopener noreferrer">GitHub</a>.

<h2 id="cli">CLI & AI Agent Integration</h2>

When debugging proxy routing in a terminal, Git, or an AI coding assistant, query DetectRadar directly with `curl` and `dig`:

### 1. Check Terminal Exit IP (IPv4 / IPv6)

```bash
curl -s https://detectradar.com/en/
curl -s "https://4.detectradar.com/?lang=en"
curl -s "https://6.detectradar.com/?lang=en"
# Masked forum card (Markdown or BBCode)
curl -sL "https://detectradar.com/en/?format=md"
```

CLI requests return a short plain-text summary including public blocklist status and server-observed TCP estimated MTU when available (without HTTP RTT delta). To paste into forums or notes, add `?format=md` or `?format=bbcode` for a Markdown table or BBCode card (full IPs are masked by default; add `&mask=0` to include the full IP). For structured JSON, request `/api/v1/ip?lang=en` (also available on `4.detectradar.com` and `6.detectradar.com`, with optional `connection` metadata for `peer_mss`, `est_mtu`, and link characteristic). `usage_type` is strictly `isp`, `hosting`, or `unknown` (with granular international classification in optional `usage_type_raw` such as `residential`, `mobile`, `business`, `education`, or `datacenter`, and optional `is_residential_proxy` when flagged), served with `Cache-Control: no-store`. Default requests use fast local databases; append `&deep=true` for deep proxy checks (subject to a global daily quota with automatic local fallback).

### 2. Compare Browser vs. Terminal Egress

When troubleshooting why your browser and terminal route through different exits, click **Compare Terminal** in the Network Identity card on the [home page](/en/) to generate a 5-minute one-time pairing code and run:

```bash
curl -s https://detectradar.com/c/<code>
```

Your terminal receives an immediate plain-text comparison of both IPs, regions, ASNs, network types, MTU differences, and common split-tunnel causes, while the browser page displays a compact status pill (`Terminal matches` / `Terminal split` / `Same network`, hover or click for full terminal exit details) and includes the comparison in exported share summaries and cards (with IPs masked).

### 3. Test Terminal DNS Resolvers

```bash
# 1. Create a one-time probe subdomain
curl -s -X POST https://detectradar.com/api/v1/leaks/dns \
  -H "Content-Type: application/json" -d '{}'

# 2. Trigger a live lookup against test_domain
dig +short "r1.<test_domain>"

# 3. Wait 1–2s and fetch observed recursive resolvers
curl -s "https://detectradar.com/api/v1/leaks/dns/<id>?lang=en"
```

Standalone probes (not bound to a `scan_id`) return `assessment.state: "unobserved"` when no queries arrive, or `"unknown"` when resolvers are observed without a bound exit; compare `dns_servers` against your exit IP or submit `{ exit: { ip, country, network, asn, type }, resolvers, observed_rounds: 1, total_rounds: 1 }` to `POST /api/v1/leaks/dns/assessment` (`exit.network` from `/api/v1/ip` `isp`/`org`, `exit.type`: `"access"` | `"hosting"` | `"proxy"`, `resolvers` from `dns_servers`).

### 4. Let an AI Agent Run the Check

Share <span class="break-all">[https://detectradar.com/en/SKILL.md](/en/SKILL.md)</span> with Antigravity, Claude Code, or Codex to automate terminal egress, IPv6, and DNS checks. CLI endpoints are unauthenticated and rate-limited per IP (avoid polling). They cannot observe browser-side HTTP RTT delta, WebRTC, timezone/language, or fingerprints — use the web app for browser checks.
