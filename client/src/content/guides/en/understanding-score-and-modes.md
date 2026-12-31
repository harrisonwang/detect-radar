---
guideSlug: "understanding-score-and-modes"
title: "SS–D Grading Explained: Strict vs. Daily Mode"
h1: "How SS–D Radar Grading Works: Strict vs. Daily Mode"
description: "Transparent SS–D pure-color radar grading rules: 4-quadrant 3-ring anomaly table, why Strict caps at SS while Daily caps at S, and exact mode differences."
tldr: "DetectRadar replaces opaque 0–100 weighted scores with a 4-quadrant, 3-ring anomaly scanner graded SS through D (or ? when limited). Your grade is set strictly by the innermost ring triggered: inner red yields C/D, middle amber yields B, outer unknown yields A, outer blue hints and Daily mode cap at S, and only a clean Strict run with clean link traits earns SS."
summary: "Complete 4-quadrant trigger table (inner red, middle amber, outer blue hint, outer unknown), exact SS–D grade tiers, and Strict vs. Daily mode rules."
category: "scoring"
categoryLabel: "Grading & Modes"
canonical: "/en/guides/understanding-score-and-modes/"
locale: "en"
order: 6
ogImage: "/og-default-en.png"
datePublished: "2026-12-02"
dateModified: "2026-12-31"
toolHref: "/en/"
toolLabel: "Inspect Your Radar Grade"
relatedSlugs:
  - "datacenter-vs-residential-ip"
  - "timezone-language-mismatch"
---

## Why Pure-Color 3-Ring Grading Instead of an Opaque 0–100 Score?

A single composite percentage easily conflates unrelated problems:

- **Scenario A**: Zero leaks and zero blocklists, yet your OS timezone and browser language stay unchanged alongside a clean VPS exit. For everyday browsing, switching to **Daily mode** clears those routine items immediately.
- **Scenario B**: Timezone and language match perfectly, yet your exit IP hits public blocklists or actively leaks via WebRTC and DNS. Those high-risk leaks need attention first.

DetectRadar therefore uses a **4-quadrant, 3-ring anomaly scanner** paired with **SS–D grading**. Every observed finding maps onto a clear ring — inner red dot, middle amber dot, outer blue hint dot, or outer gray unknown ring — with colored dots and grade typography signaling severity while pill labels stay neutral and scannable. Your overall grade is determined strictly by the most severe ring triggered, with zero black-box weights. Grades reflect observable network and browser consistency only and never guarantee third-party platform outcomes.

*Note: The backend `POST /api/v1/scans` API, home radar, diagnosis card, inline `vs. previous` diff, share posters, and copied summaries all return and follow the exact SS–D rules below — legacy 0–100 deductions and port probing have been retired.*

## 4-Quadrant Trigger Table (Strict vs. Daily Mode)

Findings are organized into four radar quadrants, with exact ring placement in **Strict mode (default)** and **Daily mode**:

| Quadrant | Trigger | Strict Mode Ring | Daily Mode Ring |
| --- | --- | --- | --- |
| **Leaks** (Top-Left) | WebRTC public IP leak (incl. page direct while WebRTC is proxied) | Inner red (high risk) | Inner red (high risk) |
| | DNS leak (cross-region/bypass access-ISP resolver, or ECS exposing local ISP subnet) | Inner red (high risk) | Inner red (high risk) |
| | IPv6 bypass leak | Inner red (high risk) | Inner red (high risk) |
| | WebRTC / DNS / IPv6 inconclusive or unobserved | Outer gray (unknown) | Outer gray (unknown) |
| **IP Reputation** (Top-Right) | Public DNSBL blocklist hits ≥ 2 (non-mobile) | Inner red (high risk) | Inner red (high risk) |
| | Single public DNSBL hit (non-mobile) | Inner red (high risk) | **Relaxed to middle amber** |
| | Mobile / CGNAT pool blocklist hit | Middle amber (minor) | Middle amber (minor) |
| | Known Proxy / VPN flag or official Tor exit node | Inner red (high risk) | Inner red (high risk) |
| | Third-party fraud score above 50 (when available) | Middle amber (minor) | Middle amber (minor) |
| | Low-Human ASN (datacenter IP with 30-day ASN human share `< 10%`) | Middle amber (minor) | **Exempt (not plotted)** |
| **Exit & Link** (Bottom-Left) | Datacenter / Hosting exit | Middle amber (minor) | **Outer blue hint (no downgrade)** |
| | Apple iCloud Private Relay (`Privacy Relay`; exempt from Proxy/VPN red flag & Low-Human ASN) | Middle amber (minor) | **Outer blue hint (no downgrade)** |
| | Unclassified / gray exit type | Outer gray (unknown) | **Exempt (not plotted)** |
| | Connection traits: `Suspected Proxy` / `Suspected VPN` (merged as `Proxy / VPN` when both match) | Outer blue hint (caps at S) | **Exempt (not plotted)** |
| **Browser** (Bottom-Right) | Automation flag (`navigator.webdriver=true`) | Inner red (high risk) | Inner red (high risk) |
| | WebGL GPU renderer contradicts declared OS | Inner red (high risk) | Inner red (high risk) |
| | Browser timezone or language disagrees with exit (merged as `TZ / Lang` if both mismatch) | Middle amber (minor) | **Exempt (not plotted)** |
| | Exit IP timezone unknown | Outer gray (unknown) | **Exempt (not plotted)** |
| | Canvas / Audio native API hooked, or suspicious automation traits | Middle amber (minor) | **Exempt (not plotted)** |

- **No port probing**: DetectRadar never actively probes user ports and does not plot or grade open proxy ports.
- **Hardware specs stay informational**: CPU cores, device RAM, and touch points are displayed for context only and never affect grading.

## Exact SS–D Grade Tiers

Grades are evaluated from highest severity to cleanest state:

| Grade | Label | Exact Condition |
| --- | --- | --- |
| **`?`** | **Limited** | Core exit IP lookup failed, or **3 or more** outer gray (unmeasured) items prevented reliable grading |
| **`D`** | **Critical** | **2 or more** inner red (high-risk) items |
| **`C`** | **High Risk** | **1** inner red (high-risk) item |
| **`B`** | **Minor Issues** | 0 inner red items, and **1 or more** middle amber items |
| **`A`** | **Mostly Clean** | 0 inner red, 0 middle amber, and **1–2** outer gray (unmeasured) items |
| **`S`** | **Clean** | 0 red, 0 amber, 0 gray, AND either **Daily mode** (Daily caps at `S`), OR at least one Strict-mode outer blue hint (`Suspected Proxy` / `Suspected VPN`), OR connection traits were unmeasured / inconclusive in Strict mode |
| **`SS`** | **Pristine** | **Strict mode only**: 0 red, 0 amber, 0 gray, 0 outer blue hints, AND connection traits measured clean (`No Obvious Anomalies`, no proxy / VPN link traits) |

*Why do connection hints cap at `S` rather than dropping to `B`?* HTTP/TCP RTT delta and estimated MTU are advisory transport observations sensitive to transient network jitter and link-MTU clamping. Using them only to distinguish `S` (clean) from `SS` (clean including verified link traits) prevents false downgrades when RTT cannot be measured or normal tunneling is in use.

## Choosing Between Strict and Daily Mode

Switching modes at the top of [DetectRadar](/en/) recalculates the radar and grade immediately from the current scan without re-running network probes:

- **Strict Mode (default)**: Audits exit classification, 30-day ASN human share, timezone/language alignment, native fingerprint hooks, and connection traits — and is the only mode eligible for **`SS`**.
- **Daily Mode**: Built for everyday VPN, clean VPS, and privacy-extension use. It exempts timezone, language, fingerprint hooks, low-human ASN, gray exit classification, and connection hints, treats datacenter exits as a non-penalizing outer blue hint, and relaxes a single non-mobile DNSBL hit to amber so active leaks, multiple blocklists, proxy/Tor flags, and WebGL/`webdriver` contradictions stay front and center. Because strict checks are relaxed, Daily mode caps at **`S`**.
