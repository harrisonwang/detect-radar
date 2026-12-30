# Product

<!-- impeccable:product-schema 1 -->

## Platform

web (+ companion macOS menu bar app in `macos/`)

## Users

1. **Proxy / VPN evaluators & daily users**: verifying whether a newly enabled or switched node actually hides their real ISP/region without DNS, WebRTC, or IPv6 leaks.
2. **AI & developer tool users (Claude Code / Codex / Gemini CLI)**: diagnosing browser-vs-terminal exit split (`对比终端 IP`), proxy mode mismatches (`TUN` / system proxy / env vars), and Google/Apple/Cloudflare platform region recognition.
3. **Cross-border operations & privacy-sensitive workflows**: auditing exit IP classification (residential / ISP / mobile vs datacenter), public blocklists, 30-day ASN human share, timezone/language alignment, and browser environment consistency under strict mode.
4. **Network consistency & IP evaluators**: inspecting per-site exit drift across Chinese, global, AI, and CDN probes on `/split-routing-test/`, auditing arbitrary public IPv4/IPv6 addresses (VPS, residential proxies, or disputed ranges) on `/ip/`, and running specialist leak tools (`/dns-leak-test/`, `/webrtc-leak-test/`, `/ipv6-leak-test/`).

## Product Purpose

DetectRadar (**检测雷达**, `detectradar.com`) is a **network environment consistency & leak diagnostics** tool. Success means a visitor can run one scan (or a targeted specialist test), immediately understand *what actually happened* and *what to check next*, verify fixes side-by-side against their previous scan, and trust that every verdict is backed by live measured evidence.

## Positioning

- **Consistency over black-box scores**: instead of opaque "anonymity percentages" or unverified fraud numbers, DetectRadar cross-checks measurable signals across four quadrants — Leaks (WebRTC / DNS / IPv6), IP Reputation (blocklists / proxy flags / 30d Cloudflare Radar ASN human share), Exit & Connection (exit classification / native vs broadcast origin / TCP RTT & MTU), and Browser Environment (timezone & language / GPU & fingerprint / automation) — plus a dedicated web-only `/ip/` inspector for arbitrary public IPv4/IPv6 addresses (internal backend lookup is not exposed as a public API).
- **Two calibrated operating modes**: **Strict mode** (flags datacenter exits, timezone/language mismatches, and subtle inconsistencies) and **Daily mode** (focuses on real leaks and severe reputation hits, downgrading datacenter/region hints to advisory).
- **Privacy-first by default**: specialist WebRTC candidate details stay in the browser; share cards and default readouts support one-click IP masking; scan history stays in browser storage.

## Operating Context

- Core interactive app ships in **4 locales**: `zh-CN` (default), `en`, `ja`, `de`.
- Troubleshooting guides (`/guides/`) and public methodology / agent docs (`/about/`, `llms.txt`, `llms-full.txt`, `SKILL.md`) ship in `zh-CN` and `en`.
- Users frequently test right after toggling or switching a proxy node on mobile 5G/Wi-Fi or desktop; first-scan transient network transitions (especially dual-stack mobile IPv6) are a real recurring workflow.

## Capabilities and Constraints

### Exit Type Taxonomy (Primary Value vs Side-Tags)
- **Primary exit type** aligns with standard single-value IP intelligence categories (`residential`, `isp`, `cellular`, `hosting`, `business`, `education`, `government`, `satellite`, `traveler`, `relay`, `unknown`).
- **Side-tags** are reserved strictly for **deterministic** secondary identities: `iCloud 专用代理`, `WARP`, `CDN`, and `双 ISP` / `单 ISP`. Never display a side-tag on guesswork; omit it when uncertain.
- **No empty placeholder columns**: hide optional metrics when no real backing data exists (e.g., `fraud_score` renders only when `fraud_score_known === true`).

### Hard Factual & Compliance Boundary (Objective Diagnostics Only)
- DetectRadar is an **objective network diagnostic instrument** (like `dnsleaktest.com`, `browserleaks.com`, or SSL Labs).
- **What we do**:
  1. Present measurable network & browser consistency facts (what leaked, which public list matched, which local signals disagree).
  2. Provide legitimate local configuration fixes (proxy client TUN/UDP/IPv6 settings, system timezone/language alignment, disabling conflicting extensions).
  3. Explain well-known factual background where helpful (e.g., datacenter ranges carry automated/shared traffic and differ in network classification from consumer ISP access networks).
- **What we strictly forbid**:
  1. **Never promise or imply** anti-ban, guaranteed risk-control pass, higher registration pass rates, or 100% anonymity.
  2. **Never teach evasion**: do not instruct users how to bypass, defeat, or game third-party risk-control, anti-fraud, CAPTCHA, or account review systems, and never recommend fingerprint-spoofing tools.
  3. **Never fear-monger with speculative risk-control outcomes**: homepage diagnostic findings state observed signal facts only — do not invent warnings like "you will be banned / flagged as a bot / hit CAPTCHAs".
- Never claim active port scanning or fabricated scoring weights.

## Brand Commitments & Copy Guidelines

### Voice & Audience Split
- **Calm, factual, diagnostic**: speak like a seasoned network engineer explaining results to a non-specialist friend — clear, direct, zero fear-mongering, zero marketing fluff.
- **Homepage = end-user plain language**:
  - **Ban raw protocol / kernel internals on the Home page**: never surface `host`, `srflx`, `prflx`, `relay`, `rmnet`, `VpnService`, `AAAA`, or `RFC` numbers in homepage UI copy (`client/src/i18n/messages/*/home.ts`).
  - Technical protocol tags (`UDP`, `host`, `srflx`, resolver IPs, ECS CIDRs) belong strictly inside **collapsible specialist page details** (`/webrtc-leak-test/`, `/dns-leak-test/`) and backend `scans.db` telemetry.
- **Exact facts over vague "A or B"**: whenever the code already knows the exact triggered signal(s) or exit type, substitute the measured item(s) directly into headlines, subtitles, and findings — never pad sentences with unhit possibilities (e.g. write `存在 DNS 泄露`, not `存在 DNS、WebRTC 或 IPv6 泄露`; write `当前使用机房出口` vs `当前使用代理出口`, not `机房或代理出口`).
- **Actionable findings formula**: every homepage finding should answer two questions in 1–2 concise lines — *(1) what was observed* and *(2) what to check next* (explicitly distinguishing likely switch-window transients from persistent proxy/config leaks).
- **Status vocabulary consistency**:
  - Leak verdicts across zh-CN use exact terms: `泄露` / `未泄露` / `无法判断` / `无 DNS 结果`; clean overall verdict uses `未见明显异常`.
  - Sync all 4 locales (`zh`, `en`, `ja`, `de`) whenever adding or revising homepage UI keys; mark English-only guide links with `（英語）` / `(EN)` in `ja` and `de`.
