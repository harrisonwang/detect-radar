# DetectRadar

**English** · [简体中文](./README_zh.md)

**Free, zero-signup IP quality, proxy leak, and browser environment diagnostics.** Inspect your live exit IP (residential ISP vs. datacenter/hosting), Cloudflare Radar 30-day ASN human share, connection characteristics (RTT delta & estimated MTU), DNS / WebRTC / dual-stack IPv6 leaks, multi-target split routing, and browser timezone/language/fingerprint consistency—graded `SS`–`D` on a 4-quadrant anomaly radar with side-by-side before/after comparison and privacy-masked sharing.

[Live Tool](https://detectradar.com/en/) · [IP Check](https://detectradar.com/en/ip/) · [DNS Leak Test](https://detectradar.com/en/dns-leak-test/) · [WebRTC Leak Test](https://detectradar.com/en/webrtc-leak-test/) · [IPv6 Leak Test](https://detectradar.com/en/ipv6-leak-test/) · [Split Routing](https://detectradar.com/en/split-routing-test/) · [Guides](https://detectradar.com/en/guides/) · [2026 Benchmark](https://detectradar.com/en/guides/exit-ip-leak-benchmark-2026/) · [IP Card & API](https://detectradar.com/en/card/) · [macOS App](https://detectradar.com/en/macos/) · [How It Works](https://detectradar.com/en/about/) · [Privacy](https://detectradar.com/en/privacy/)

![DetectRadar — Network Consistency & Leak Diagnostics](client/public/og-default-en.png)

## Key Capabilities

- **SS–D Pure-Color Radar Diagnostics (Strict & Daily Modes)**: Evaluates exit IP geolocation, ASN, operator, residential ISP vs. hosting/datacenter classification, Cloudflare Radar 30-day ASN human share, public DNSBLs, and connection characteristics (HTTP/TCP RTT delta & estimated MTU) alongside browser timezone, locale, Canvas / Audio / WebGL consistency, automation flags, and live browser-vs-terminal pairing—without active port probing.
- **Five Standalone Diagnostic & Leak Checkers**:
  - [IP Check](https://detectradar.com/en/ip/) — Inspect your live exit or any public IPv4/IPv6 address (`/en/ip/?q=<ip>`) for network class, RIR/BGP native/broadcast/leased origin, and public DNSBL reputation.
  - [DNS Leak Test](https://detectradar.com/en/dns-leak-test/) — Self-hosted authoritative DNS (`CoreDNS` + `DNSTap`) observing actual recursive resolvers without false-alarming on public Anycast DNS.
  - [WebRTC Leak Test](https://detectradar.com/en/webrtc-leak-test/) — Same-domain UDP STUN (`:3478`) inspecting public ICE candidates and reverse split-tunnel mismatches.
  - [IPv6 Leak Test](https://detectradar.com/en/ipv6-leak-test/) — Dedicated single-stack `4.` / `6.` endpoints catching dual-stack ISP bypasses behind IPv4-only tunnels.
  - [Split Routing Test](https://detectradar.com/en/split-routing-test/) — Client-side egress topology matrix across 34 common global, regional, and AI endpoints.
- **Bilingual Troubleshooting Guides & Empirical Data**: Step-by-step client fixes under [`/en/guides/`](https://detectradar.com/en/guides/) covering [DNS leaks](https://detectradar.com/en/guides/fix-dns-leak/), [IPv6 leaks](https://detectradar.com/en/guides/fix-ipv6-leak/), [WebRTC leaks](https://detectradar.com/en/guides/fix-webrtc-leak/), [AI terminal exit mismatches](https://detectradar.com/en/guides/ai-terminal-exit-mismatch/), [timezone/language alignment](https://detectradar.com/en/guides/timezone-language-mismatch/), and the [2026 Exit IP, ASN & Proxy Leak Benchmark (22,909 anonymized scans)](https://detectradar.com/en/guides/exit-ip-leak-benchmark-2026/).
- **Live Visitor SVG Card & Zero-Key Read-Only API**: [`/en/card/`](https://detectradar.com/en/card/) renders a real-time visitor exit SVG badge (`GET /api/v1/card.svg`, supporting dark/light themes, compact layout, IP masking, and Markdown / BBCode / HTML snippets) plus a free, no-key JSON API (`GET /api/v1/ip` across default, `4.`, and `6.` endpoints with `human_ratio` and estimated TCP MTU, plus `GET /api/v1/ip/lookup?ip=<ip>` for public IP lookups).
- **Terminal CLI & AI Coding Agent Self-Check**: Run `curl -s https://detectradar.com/en/` in any terminal (supports `?format=md` and `?format=bbcode`), or point Claude Code, Codex, or Antigravity to [`SKILL.md`](https://detectradar.com/en/SKILL.md) (`client/public/en/SKILL.md`) for automated zero-install terminal routing diagnostics.
- **Native macOS Menu Bar Companion & Proxy Panel Modules**: Includes **[DetectRadarBar](macos/README.md)** (pure Swift 6 + AppKit, zero third-party dependencies, displaying live exit IP, unified network type badge (Datacenter / Residential / ISP / Mobile, etc.), `TUN / PAC / System Proxy` routing state, IPv6 leak alerts, and on-demand Claude / OpenAI / Gemini reachability) plus [Surge / Stash / Loon modules](modules/README.md).

### Live Visitor Exit Card Example

[![DetectRadar Live Visitor Exit Card](https://detectradar.com/api/v1/card.svg?lang=en&mask=1)](https://detectradar.com/en/card/)

> Embed the SVG above in personal blogs, forum signatures, or documentation to render each visitor's live exit connection on the fly (when viewed inside GitHub READMEs, GitHub's Camo image proxy displays GitHub's proxy egress). Customize theme, layout, and fields at [`detectradar.com/en/card/`](https://detectradar.com/en/card/).

## Scope, Non-Goals & Privacy

- **Live connection vs. public IP lookup**: Environment, connection-trait, and leak checks inspect only the caller's live connection; arbitrary public IPv4/IPv6 network & reputation lookup is served separately on [IP Check](https://detectradar.com/en/ip/) (`GET /api/v1/ip/lookup`, rejecting private/reserved ranges).
- **No anti-ban / risk-control guarantees**: "No obvious issues" only means observed network and browser signals are internally consistent with no detected leaks during this run—never a guarantee against any third-party platform's internal fraud or account checks. DetectRadar does not sell proxies, VPNs, or fingerprint-spoofing tools.
- **Privacy by design**: Canvas rendering is reduced locally to an irreversible hash before transmission (raw pixel data is never uploaded), Audio checks only verify native interface integrity, WebGL reads only renderer strings for OS alignment, and share cards are rendered locally with IPs masked by default. Full details in [How It Works](https://detectradar.com/en/about/) and [Privacy Policy](https://detectradar.com/en/privacy/).

## Repository Structure

| Directory | Description |
| --- | --- |
| `client/` | Astro 5 + Svelte 5 + Tailwind CSS v4 static frontend (4 locales `zh` / `en` / `de` / `ja`, `SKILL.md`, `llms.txt`) |
| `server/` | Go + Fiber backend handling exit IP intelligence, consistency evaluation, authoritative DNS/STUN leak verification, and scoring |
| `crawler/` | Offline China geolocation MMDB builder (`crawler/cn-geo/`) |
| `macos/` | **DetectRadarBar** — native Swift 6 + AppKit macOS 13+ menu bar app — see [macos/README.md](macos/README.md) |
| `modules/` | Surge (`.sgmodule`), Stash (`.stoverride`), and Loon (`.plugin`) panel modules — see [modules/README.md](modules/README.md) |
| `deploy/` | Docker Compose, Nginx, and CoreDNS production deployment templates — see [deploy/README.md](deploy/README.md) |

## Quick Start

### 1. Terminal CLI & Read-Only JSON API

```bash
curl -s https://detectradar.com/en/
curl -s https://4.detectradar.com/en/
curl -s https://6.detectradar.com/en/
curl -s "https://detectradar.com/api/v1/ip?lang=en"
```

### 2. macOS Menu Bar App (`DetectRadarBar`)

Install via Homebrew Cask (or download the Universal `.dmg` from [GitHub Releases](https://github.com/harrisonwang/detect-radar/releases)):

```bash
brew install --cask harrisonwang/tap/detectradar-bar
```

Or build from source on macOS 13+ with Xcode Command Line Tools (`swift` 6.0+):

```bash
cd macos && ./scripts/build-app.sh && open dist/DetectRadarBar.app
```

### 3. Self-Hosted Docker Deployment

Prepare a public Linux host with TCP `80`, `443`, TCP/UDP `53`, and UDP `3478` open; manage DNS on Cloudflare (**with orange-cloud proxy disabled**) and create an API token (`CF_Token`) with `Zone DNS Edit` and `Zone Read` permissions:

```bash
mkdir detect-radar && cd detect-radar
curl -fsSLO https://raw.githubusercontent.com/harrisonwang/detect-radar/main/deploy/docker-compose.yml
curl -fsSL https://raw.githubusercontent.com/harrisonwang/detect-radar/main/deploy/.env.example -o .env

chmod 600 .env
vi .env    # Set DOMAIN, CF_Token, and ACME_EMAIL
docker compose up -d
```

See [deploy/README.md](deploy/README.md) for operations and troubleshooting, and [server/configs/config.yaml.example](server/configs/config.yaml.example) for optional settings.

### 4. Local Development

Prepare the offline Schema 5 intelligence database (`ip_intel_serving.sqlite`) and GeoIP databases under `server/data/` before starting the backend:

```bash
# Backend (Go)
cd server && cp configs/config.yaml.example configs/config.yaml && make run

# Frontend (separate terminal; defaults to http://127.0.0.1:8080, override with PUBLIC_API_BASE)
cd client && npm install && npm run dev
```

## License

[MIT](LICENSE)
