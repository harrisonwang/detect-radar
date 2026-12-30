---
title: "Methodology: IP, DNS, WebRTC & IPv6 Leak Checks"
h1: "How DetectRadar Works"
description: "Exact detection criteria for DetectRadar: exit IP & RIR origin, DNS/WebRTC/IPv6 leak rules, SS–D grading, public data sources, CLI curl/dig, and privacy."
canonical: "/en/about/"
locale: "en"
ogImage: "/og-about-en.png"
pageType: "article"
datePublished: "2026-10-23"
dateModified: "2026-12-30"
hasFaqs: true
---

Open DetectRadar to inspect your current exit IP (residential ISP vs. datacenter), ASN and 30-day ASN human share, timezone and language consistency, DNS / WebRTC / IPv6 leaks, and browser fingerprint integrity. Below is the exact methodology behind each check; for step-by-step fixes by symptom, visit [Troubleshooting Guides](/en/guides/), for a macOS menu bar client see [DetectRadarBar](/en/macos/), for embeddable live visitor SVG badges see [Visitor IP Card](/en/card/), and for the read-only JSON API, CLI commands, and AI agent integration see [Open API & CLI](/en/developers/).

## What Is Checked

- **Exit IP, Native / Broadcast / Leased Origin & Network Type**:
  - Identifies geolocation, ISP/organization, and ASN (listing both IPv4 and IPv6 exits with an inline `IPv4 preferred` / `IPv6 preferred` label when dual-stack connectivity is active), distinguishing consumer residential/cellular/business/education networks, cloud/datacenter hosting (`hosting`), and Apple's official **iCloud Private Relay** egress ranges (classified independently as `Privacy Relay`: middle-ring amber in Strict mode, non-penalizing outer blue hint in Daily mode, exempt from malicious proxy/VPN red flags and Low-Human ASN penalties).
  - Compares IP block registration records from the five official Regional Internet Registries (ARIN, RIPE NCC, APNIC, LACNIC, AFRINIC), BGP/RPKI routing ownership, and observed geolocation to classify **Native IP**, **Broadcast IP** (including cross-region cloud deployments), **Leased Block** (active cross-organization lease indicators), **Global Edge** (Anycast CDN/DNS networks exempt from broadcast), or **Origin Unverified** (using normalized country buckets that keep Mainland China, Hong Kong, Macao, and Taiwan distinct).
  - Shows Cloudflare Radar 30-day ASN human share (ASN-level HTTP human traffic context, not an individual IP score), public blocklists, and Tor exit lists (DetectRadar never probes or grades open proxy ports).
- **[IP Check](/en/ip/)**:
  - Dedicated lookup page for both your live exit and any public IPv4/IPv6 address (`GET /api/v1/ip/lookup?ip=<ip>`, shareable via `/en/ip/?q=<ip>`): combines DetectRadar's compiled offline BGP/RIR/ASN intelligence database with live public DNSBL and Tor exit checks to show network classification, RIR origin (`native` / `broadcast` / `leased` / `anycast`), routed CIDR & BGP footprint, geolocation, and a 6-source public reputation matrix, plus session-local multi-IP comparison.
- **Connection Characteristics**: Compares same-window HTTP RTT against server-side TCP RTT (RTT delta) and inspects peer TCP MSS via read-only server kernel socket queries to estimate path MTU (`MSS+40` for IPv4, `MSS+60` for IPv6). Outputs non-mutually-exclusive labels (`No Obvious Anomalies`, `Suspected VPN`, `Suspected Proxy`, `Inconclusive`; merged as `Suspected Proxy / VPN` when both positive traits match). In Strict mode, both connection hints and cross-region broadcast IPs appear on the outer hint ring and cap the grade at `S` (never downgrading to `B`/`C`/`D`), reserving `SS` for runs with verified clean link traits and non-broadcast origin; exempt in Daily mode.
- **[Split Routing Test](/en/split-routing-test/)**:
  - Dedicated specialist page where your browser concurrently queries 34 public echo endpoints across AI, social, payment, community, developer, crypto, prediction, and domestic services (`ChatGPT`, `Claude`, `Grok`, `Perplexity`, `OpenRouter`, `Midjourney`, `X`, `Discord`, `Medium`, `Substack`, `Wise`, `Revolut`, `Lemon Squeezy`, `Polar`, `LINUX DO`, `NodeSeek`, `V2EX`, `Product Hunt`, `Stack Overflow`, `npm`, `AWS`, `GitLab`, `Docker Hub`, `Notion`, `Cloudflare`, `OKX`, `Coinbase`, `Kraken`, `Bitget`, `Polymarket`, `Metaculus`, `Tencent`, `ByteDance`, `NetEase`), highlights Cloudflare `WARP` exits automatically, and renders a planar exit fork diagram organized by exit IP and category rows with measured latency.
  - Runs a short Pass-2 re-check on HTTP/3-capable endpoints to catch sites that **bypass your proxy over HTTP/3 (UDP)** (shown in a dedicated `Bypassed` row labeled `HTTP/3` under the exposed exit without causing local last-run diffs to flicker).
  - Resolves each distinct exit's city, ISP, and ASN via DetectRadar's rate-limited offline-only endpoint (`POST /api/v1/split/exits`, capped at 8 IPs, local `ip2region` + `IP2Location MMDB` only with zero external API calls and zero retention), supports local before/after last-run diffs (`localStorage`), and integrates optional terminal egress + **`+AI & Region`** checks (read-only `/c/<code>.sh` / `/c/<code>.ps1` inspecting local TUN / Fake-IP / System Proxy / PAC / `HTTPS_PROXY` routing, native TLS reachability for Claude Code, Codex, Antigravity, and Claude / GPT / Gemini APIs, plus Google, Apple, and Cloudflare region mapping; reflects network and region facts only, excluding streaming unlock checks, web captchas, and account risk checks).
- **Timezone & Language**: Checks whether your browser timezone and preferred language align with the exit IP region. Hardware specs (CPU cores, RAM, touch points) are shown for context only and are never penalized.
- **Network Leaks**: Tests whether DNS lookups, WebRTC ICE candidates, or IPv6 traffic bypass your current exit.
- **Browser Fingerprint**: Checks whether native Canvas or Audio APIs appear overridden (hooked), checks `navigator.webdriver`, and verifies that the WebGL GPU renderer matches your declared OS (checked against OS only, never exit country).
- **SS–D Pure-Color Grading, Strict vs. Daily Mode & Local Before/After Diff**:
  - The home page grades environments from `SS` to `D` (or `?` when limited) using a 4-quadrant, 3-ring anomaly scanner with zero opaque 0–100 weights. Strict mode audits exit type, low-human ASN (datacenter `< 10%`), timezone, language, fingerprint hooks, and connection traits, and is the only mode eligible for `SS`. Daily mode focuses on active leaks, multiple blocklists, proxy/Tor flags, and WebGL/`webdriver` contradictions while exempting timezone, language, hooks, low-human ASN, and connection hints (keeping datacenter exits as a non-penalizing outer hint) and capping at `S` (see [SS–D Grading & Strict vs. Daily Mode](/en/guides/understanding-score-and-modes/)).
  - Recent check snapshots stay strictly inside your browser (`localStorage`), automatically showing an inline before/after diff (`vs. previous`) and faint prior-run radar markers whenever you switch nodes or change settings — and flagging persistent leaks that survive an exit change as likely local client issues.

<h2 id="dns">How DNS Leak Detection Works</h2>

The [DNS Leak Test](/en/dns-leak-test/) generates fresh random subdomains on every run to bypass local DNS caches and capture the actual recursive resolvers reaching our authoritative nameserver.

- **Leak detected**: Observed local ISP DNS resolvers in a different region than your exit IP (treating Mainland China, Hong Kong, Macao, and Taiwan distinctly), local ISP resolvers on a different ASN bypassing a datacenter/proxy exit, or a recursive resolver forwarding a public RFC 7871 EDNS0 Client Subnet (ECS) prefix belonging to a cross-region or proxy-bypass local ISP (e.g., Google Public DNS forwarding your local broadband subnet).
- **No leak**: Same-region direct ISP traffic, or public DNS resolvers (Cloudflare, Google, Quad9, OpenDNS, NextDNS, Control D, AdGuard, Mullvad DNS, AliDNS, DNSPod, etc.) and datacenter resolvers that do not expose a mismatching local ISP ECS prefix (note that public resolvers only send ECS when forwarding unmasked client subnets).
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

<h2 id="connection">How Connection Characteristics Work</h2>

The home Network Identity card observes two independent transport signals on your live connection: same-window **RTT Delta** (HTTP RTT minus server-side TCP RTT) and **Estimated MTU** derived from peer TCP MSS (`MSS+40` for IPv4, `MSS+60` for IPv6) via read-only server kernel queries (`NETLINK_SOCK_DIAG`). Because both signals are orthogonal, output tags are **non-mutually-exclusive** (for example, a proxy node using a WireGuard exit can match both tags simultaneously and appears as `Proxy / VPN` on the radar outer hint ring):

- **No Obvious Anomalies**: Both RTT delta and estimated MTU were observed without triggering VPN or proxy relay signals (connections classified as mobile cellular or clamped at the probe server's own link MTU ceiling do not trigger false alerts).
- **Suspected VPN**: Hosting exit with estimated MTU below `1492`, or low MTU combined with proxy RTT delta (e.g. VPNs, WireGuard, WARP, IPsec, or OpenVPN).
- **Suspected Proxy**: Same-window RTT delta reaches `max(30 ms, server TCP RTT × 20%)`, suggesting web traffic is terminated and relayed through a proxy server.
- **Inconclusive**: Shown when either RTT delta or estimated MTU could not be observed and no positive characteristic matched, separating incomplete sampling from a clean result.

Caveats & grading boundary: when a probe server's own interface MTU is below `1500` (e.g. `1460` on some cloud VPCs), readings hitting that ceiling are marked clamped (`mtu_clamped`); the current implementation inspects RTT delta and MSS/MTU only and does not claim OS TCP fingerprinting; and "No Obvious Anomalies" does not prove a direct connection or absence of a proxy. In home-page grading, connection traits only distinguish `S` from `SS` in Strict mode (positive hints or unmeasured RTT cap the grade at `S` without ever downgrading to `B`/`C`/`D`) and are exempt in Daily mode.

<h2 id="boundaries">Scope & Privacy</h2>

- Browser environment, connection-trait, and DNS / WebRTC / IPv6 leak checks apply strictly to your current live connection; to inspect any public IPv4 or IPv6 address's network type, routing origin, and public reputation, use the dedicated [IP Check](/en/ip/) page (public global IPs only; private/reserved ranges are rejected).
- "No obvious issues" means no contradictions or leaks were observed during this run; it is not a guarantee against third-party anti-bot or risk systems. DetectRadar is a diagnostic tool only and does not provide proxy or fingerprint spoofing features.
- Canvas rendering output is hashed locally in your browser into an irreversible hash before submission (raw pixels are never uploaded); Audio checks inspect only whether native methods are overridden, and WebGL submits only the GPU renderer string to verify consistency with your declared OS. Shareable text summaries and PNG cards are generated locally with full IP addresses masked automatically. See our [Privacy Policy](/en/privacy/) and [Terms of Service](/en/terms/).

<h2 id="sources">Data Sources & Open Source</h2>

- **Geolocation & ASN**: Combines DetectRadar's compiled offline BGP / RPKI / 5-RIR (ARIN, RIPE NCC, APNIC, LACNIC, AFRINIC) & PeeringDB network intelligence database, offline IP2Location / DB-IP geolocation databases, ip2region (Mainland China), Apple's official iCloud Private Relay egress ranges, and Cloudflare's official WARP egress ranges; unresolved offline fallback ranges may optionally use quota-protected remote enrichment without ever overwriting offline-resolved verdicts.
- **Public Reputation**: Checks Spamhaus, SpamCop, Barracuda, and DroneBL public DNSBLs and the official Tor exit list (DetectRadar never actively scans user ports).
- **ASN Human Share**: Powered by Cloudflare Radar 30-day ASN HTTP human traffic statistics (cached for 24 hours in Redis), reflecting overall ASN composition rather than an individual IP; datacenter ASNs below `10%` trigger a middle-ring amber item (`Low-Human ASN`) in Strict mode.
- **Live DNS, STUN & Dual-Stack Probes**: Operated on self-hosted CoreDNS + DNSTap authoritative nameservers, a same-domain RFC 5389 UDP STUN server (`3478/udp`), and dedicated single-stack endpoints (`4.detectradar.com` / `6.detectradar.com`).
- **Open Source**: DetectRadar is an independent, free, zero-signup project published under the MIT license on <a href="https://github.com/harrisonwang/detect-radar" target="_blank" rel="noopener noreferrer">GitHub</a>.

<h2 id="cli">CLI & AI Agent Integration</h2>

When debugging proxy routing in a terminal, Git, or an AI coding assistant, query DetectRadar directly with `curl` and `dig`:

### 1. Check Terminal Exit IP (IPv4 / IPv6)

```bash
curl -sS https://detectradar.com/en/
curl -sS "https://4.detectradar.com/?lang=en"
curl -sS "https://6.detectradar.com/?lang=en"
# Masked forum card (Markdown or BBCode)
curl -sL "https://detectradar.com/en/?format=md"
```

CLI requests return a short plain-text summary including public blocklist status and server-observed TCP estimated MTU when available (without HTTP RTT delta). To paste into forums or notes, add `?format=md` or `?format=bbcode` for a Markdown table or BBCode card (full IPs are masked by default; add `&mask=0` to include the full IP). For structured JSON, request `/api/v1/ip?lang=en` for your current connection (also available on `4.detectradar.com` and `6.detectradar.com`, with optional `connection` metadata for `peer_mss`, `est_mtu`, and link characteristic) or `/api/v1/ip/lookup?ip=<public-ip>&lang=en` for any public IPv4/IPv6 address (rate-limited at 40 req/min per IP). Both endpoints use canonical `usage_type` (`residential`, `hosting`, `cellular`, `business`, `education`, `government`, `traveler`, `isp`, or `unknown` — always `hosting`, never `datacenter`), `access_type` (`fixed`, `mobile`, `satellite`, `dialup`, `unknown`), `side_tags` (`dual_isp`, `single_isp`, `warp`, `icloud_private_relay`, `cdn`), tri-state `privacy` flags (`true` / `false` / `null`), and `ip_origin` (`native`, `broadcast`, `cloud_region`, `leased`, `anycast`, `unknown`), served with `Cache-Control: no-store`.

### 2. Compare Browser vs. Terminal Egress (with Split Page `+AI & Region`)

When troubleshooting why your browser and terminal route through different exits, click **Compare Terminal** in the Network Identity card on the [home page](/en/) or **Check Terminal & AI** on [Split Routing Test](/en/split-routing-test/) to generate a 15-minute one-time pairing code and run:

```bash
# Exit IP and estimated MTU comparison only
curl -sS https://detectradar.com/c/<code>

# "+AI & Region" mode: inspect local proxy route, AI reachability & platform regions (macOS / Linux)
curl -fsSL https://detectradar.com/c/<code>.sh | sh

# Windows (works in cmd or PowerShell)
powershell -c "irm https://detectradar.com/c/<code>.ps1|iex"
```

The basic command returns an immediate plain-text comparison of both IPs, regions, ASNs, network types, MTU differences, and common split-tunnel causes while displaying an inline terminal comparison strip inside the home Network Identity card with the terminal exit and match/split verdict. In **`+AI & Region`** mode, the inspectable read-only script (`/c/<code>.sh` for macOS/Linux, `/c/<code>.ps1` for Windows; `/c/probe.sh` and `/c/probe.ps1` remain compatible) additionally checks local proxy routing (sanitized; never transmits credentials or API keys), probes native TLS auth-layer reachability for Claude Code, Codex, Antigravity, and Claude / GPT / Gemini APIs, and reads how Google (via YouTube page context — region only, never streaming unlock), Apple, and Cloudflare classify your terminal exit's region (`platform_regions`), syncing via `POST /c/<code>` (16KB body cap, strict sanitization) straight into the terminal fork branch (`Reachable`, `Unsupported`, `Restricted`, `TLS error`, `Timeout`, `Unreachable`, plus platform region match/mismatch; reflects network & region facts only, excluding web captchas and account risk checks).

### 3. Test Terminal DNS Resolvers

```bash
# 1. Create a one-time probe subdomain
curl -sS -X POST https://detectradar.com/api/v1/leaks/dns \
  -H "Content-Type: application/json" -d '{}'

# 2. Trigger a live lookup against test_domain
dig +short "r1.<test_domain>"

# 3. Wait 1–2s and fetch observed recursive resolvers
curl -sS "https://detectradar.com/api/v1/leaks/dns/<id>?lang=en"
```

Standalone probes (not bound to a `scan_id`) return `assessment.state: "unobserved"` when no queries arrive, or `"unknown"` when resolvers are observed without a bound exit; when a resolver attaches a public EDNS0 Client Subnet (ECS), the matching `dns_servers` entry also includes an optional `ecs` object (`subnet`, `country`, `isp`, `asn`, `network_type`, `suspect`). Compare `dns_servers` against your exit IP or submit `{ exit: { ip, country, network, asn, type }, resolvers, observed_rounds: 1, total_rounds: 1 }` to `POST /api/v1/leaks/dns/assessment` (`exit.network` from `/api/v1/ip` `isp`/`org`, `exit.type`: `"access"` | `"hosting"` | `"proxy"`, `resolvers` from `dns_servers`).

### 4. Let an AI Agent Run the Check

Share <span class="break-all">[https://detectradar.com/en/SKILL.md](/en/SKILL.md)</span> with Antigravity, Claude Code, or Codex to automate terminal egress, IPv6, DNS, and native TLS AI reachability checks (including optional `/c/<code>` sync). CLI endpoints are unauthenticated and rate-limited per IP (avoid polling). They cannot observe browser-side HTTP RTT delta, WebRTC, timezone/language, or fingerprints — use the web app for browser checks.
