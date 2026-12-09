---
guideSlug: "understanding-score-and-modes"
title: "IP Quality Score Explained: Strict vs. Daily"
h1: "How Our IP Quality & Consistency Score Works: Strict vs. Daily Mode"
description: "Transparent 0–100 IP quality and leak scoring rules: DNSBL blocklists, datacenter/proxy flags, fraud score caps, and the 5 checks relaxed in Daily mode."
tldr: "Scoring starts at 100 with capped deductions across four dimensions, mapped to five risk levels on the home page. A 70-point run can mean harmless locale mismatches or an active leak, so always read the specific findings."
summary: "Full transparent deduction table (0–100), four dimension caps, five risk levels, and the exact 5 checks relaxed in Daily mode."
category: "scoring"
categoryLabel: "Scoring & Modes"
canonical: "/en/guides/understanding-score-and-modes/"
locale: "en"
order: 6
ogImage: "/og-default-en.png"
datePublished: "2026-12-02"
dateModified: "2026-12-06"
toolHref: "/en/"
toolLabel: "Inspect Your Score Breakdown"
relatedSlugs:
  - "datacenter-vs-residential-ip"
  - "timezone-language-mismatch"
---

## Why a Single Number Is Never Enough

Two runs with similar totals can represent very different situations:

- **Example A (65 or 75 / 100)**: Zero leaks and zero blocklist hits. Deductions come only from keeping your OS timezone (`-15`) and language (`-10`) unchanged (75/100), or a clean datacenter IP (`-20`) plus timezone mismatch (`-15`) (65/100). Switching to **Daily mode** brings both back to 100.
- **Example B (70 / 100)**: Timezone and language pass, yet your exit IP hits a public blocklist (`-30`), or WebRTC (`-20`) and DNS (`-10`) are actively leaking. Those issues need fixing first.

The home page displays **four dimension scores** on the radar chart alongside an overall **risk level** derived from the 0–100 composite score (the composite score also appears in exported reports). It reflects observable technical consistency only and never guarantees third-party platform outcomes.

## Transparent Deduction Table (Starts at 100)

Deductions accumulate within four dimensions, each capped so one area cannot hide issues in the others:

| Dimension (Cap) | Finding | Deduction | Daily Mode |
| --- | --- | ---: | --- |
| **Network Identity** (max -35) | Public DNSBL blocklist hit (non-mobile) | -30 | Deducted |
| | Exit classified as Datacenter / Hosting | -20 | **Relaxed (info only)** |
| | Flagged as known Proxy or VPN | -20 | Deducted |
| | Listed on official Tor exit list | -20 | Deducted |
| | Third-party fraud score above 50 (scaled) | -10 to -20 | Deducted |
| | Passive public intelligence flags open proxy port (weak -8; never actively scanned) | -15 | Deducted |
| | Mobile / CGNAT pool blocklist hit | -10 | Deducted |
| | Unclassified / gray IP type | -5 | **Relaxed (info only)** |
| **DNS / IP Leaks** (max -35) | WebRTC public IP leak (incl. reverse split-tunnel) | -20 | Deducted |
| | DNS leak (local access ISP resolver observed) | -10 | Deducted |
| | IPv6 bypass leak | -10 | Deducted |
| **Consistency** (max -30) | Browser timezone disagrees with exit IP | -15 | **Relaxed (info only)** |
| | Browser language disagrees with exit country | -10 | **Relaxed (info only)** |
| **Fingerprint** (max -30) | Automation flag (`navigator.webdriver=true`) | -25 | Deducted |
| | WebGL renderer contradicts OS platform | -15 | Deducted |
| | Canvas / Audio native API hooked | -10 | **Relaxed (info only)** |

Cloudflare Radar's 30-day ASN human traffic ratio and connection characteristics (RTT delta and estimated MTU) are informational context only and do not deduct points.

## Five Risk Levels

- **Very low (90–100)**: No hard errors and strong alignment (capped to **Low** whenever any hard error fires)
- **Low (70–89)**: Typically unchanged timezone/language or a clean datacenter exit
- **Medium (50–69)**: Commonly datacenter plus consistency mismatches, or a single active leak
- **High (30–49)**: Multiple dimensions failing simultaneously
- **Critical (0–29)**: Severe combined leaks, blocklist hits, or automation signals

## Choosing Between Strict and Daily Mode

Switching modes at the top of [DetectRadar](/en/) re-scores your existing scan immediately without re-running network probes:

- **Daily Mode**: Built for everyday VPN, VPS, and privacy-extension use. Relaxes five checks (datacenter IP, unclassified IP type, timezone, language, and Canvas/Audio hooks) so only active leaks, blocklists, proxy/Tor flags, and WebGL or automation issues deduct points.
- **Strict Mode (default)**: Keeps all five checks active so you can audit full exit-to-browser alignment and verify fixes with the inline diff.
