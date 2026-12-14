---
guideSlug: "exit-ip-leak-benchmark-2026"
title: "2026 Exit IP & Leak Study: 22,909 Real Scans"
h1: "2026 Exit IP, ASN & Proxy Leak Benchmark: Findings From 22,909 Real Scans"
description: "Benchmark of 22,909 anonymized DetectRadar scans (Jul–Dec 2026): datacenter share, DNS/WebRTC/IPv6 leak rates, Top 20 ASNs, and Cloudflare Radar human ratio."
tldr: "Across 22,909 anonymized scans (22,025 with full diagnostics), 71.7% triggered at least one hard error and 83.3% triggered a warning or error. DNS leaks hit 38.0% of completed DNS runs, WebRTC leaks hit 16.8%, IPv6 leaks hit 4.6%, and major cloud ASNs (AWS, Google, Oracle) showed 94.5%–98.6% automated HTTP traffic on Cloudflare Radar despite near-zero DNSBL hits."
summary: "Empirical data from 22,909 DetectRadar scans: real finding prevalence, Top 20 observed ASNs, and why DNSBL hits and Cloudflare Radar human traffic tell opposite stories."
category: "ip"
categoryLabel: "Empirical Report"
canonical: "/en/guides/exit-ip-leak-benchmark-2026/"
locale: "en"
order: 7
ogImage: "/og-default-en.png"
datePublished: "2026-12-06"
dateModified: "2026-12-06"
toolHref: "/en/"
toolLabel: "Compare Your Exit Against This Baseline"
relatedSlugs:
  - "datacenter-vs-residential-ip"
  - "understanding-score-and-modes"
---

## Dataset Scope & Methodology

Between **July 6, 2026 and December 6, 2026**, DetectRadar recorded **22,909 anonymized browser diagnostic scans** across **873 distinct ASNs** (22,025 scans with structured diagnostic findings; 17,730 with completed authoritative DNS observation; 9,290 within the latest Policy v3 window starting November 20, 2026).

All figures below are **aggregated at the category or ASN level**; individual visitor IPs are never published. Cloudflare Radar 28-day HTTP human-vs-bot ratios were sampled on **December 6, 2026** via Cloudflare Radar's `BOT_CLASS` endpoint.

**Sampling disclaimer**: DetectRadar visitors are self-selected users auditing VPNs, proxies, VPS exits, and dual-stack routing, not a random sample of global consumer traffic. These rates describe real-world proxy and self-hosted setups rather than general broadband populations.

## 1. Headline Numbers (22,909 Scans)

- **Legacy v1 composite score (recorded during the Jul–Dec 2026 window)**: mean **68.5 / 100**, median **70 / 100** (legacy risk tiers: `safe` 20.7%, `low` 30.8%, `medium` 29.2%, `high` 14.9%, `critical` 4.3%; now superseded live by [SS–D 4-quadrant pure-color grading](/en/guides/understanding-score-and-modes/)).
- **Error prevalence**: **71.7%** (15,800 / 22,025) triggered at least one hard error; **83.3%** (18,349 / 22,025) triggered at least one warning or error.
- **Exit network split**: **51.6%** Hosting / Datacenter (11,812), **34.2%** ISP / Access network (7,833), and **14.2%** Unclassified / Gray (3,264).
- **Top observed exit countries**: US (36.8%), CN (20.1%), JP (14.5%), SG (10.5%), HK (7.2%), TW (3.5%), KR (1.7%), DE (0.9%), GB (0.7%).

## 2. Most Frequent Diagnostic Findings

Both the full 5-month dataset (`n = 22,025`) and the latest Policy v3 window (`n = 9,290`, since Nov 20, 2026) show remarkably stable failure patterns:

| Finding Code | All-Time Rate (`n=22,025`) | Policy v3 Rate (`n=9,290`) | Primary Fix Path |
| --- | ---: | ---: | --- |
| `IP_DATACENTER` (Hosting exit) | 54.3% | 49.3% | Expected on cloud/VPS; switch to [Daily mode](/en/guides/understanding-score-and-modes/) for routine use |
| `TZ_MISMATCH` (Timezone mismatch) | 46.1% | 51.5% | [Fix timezone & language](/en/guides/timezone-language-mismatch/) or use Daily mode |
| `DNS_LEAK` (ISP resolver bypass) | 30.6% *(38.0% of DNS-observed)* | 31.1% *(37.2% of DNS-observed)* | [Fix DNS leaks](/en/guides/fix-dns-leak/) & re-test on [DNS Leak Test](/en/dns-leak-test/) |
| `LANG_MISMATCH` (Browser locale) | 30.0% | 36.7% | [Align browser language](/en/guides/timezone-language-mismatch/) |
| `WEBRTC_LEAK` (Public ICE mismatch) | 16.8% | 14.8% | [Fix WebRTC leaks](/en/guides/fix-webrtc-leak/) & verify on [WebRTC Leak Test](/en/webrtc-leak-test/) |
| `IP_BLACKLIST` (Public DNSBL hit) | 12.1% | 10.2% | [Troubleshoot blocklist hits](/en/guides/datacenter-vs-residential-ip/#blacklist) |
| `IP_GRAY` (Unclassified range) | 10.0% | 10.3% | Exempt in Daily mode |
| `IPV6_LEAK` (Dual-stack ISP bypass) | 4.6% | 4.3% | [Fix IPv6 leaks](/en/guides/fix-ipv6-leak/) & verify on [IPv6 Leak Test](/en/ipv6-leak-test/) |
| `IP_PROXY` / `AUTOMATION_DETECTED` | 3.2% / 0.8% | 2.2% / 0.3% | Audit proxy flags or remove automation drivers |

**Key takeaway**: Over **one in three** completed DNS runs (`38.0%`) and **one in six** scans (`16.8%`) leaked through either recursive DNS or WebRTC UDP, even after DetectRadar stopped flagging public Anycast DNS resolvers (Cloudflare, Google, Quad9, AliDNS, DNSPod).

## 3. Top 20 Most-Observed ASNs (Real Scan Breakdown)

The table below lists the **exact top 20 ASNs by observed scan count** (no cherry-picking), pairing DetectRadar's observed error rates with Cloudflare Radar's 28-day ASN-level human traffic ratio:

| ASN | Operator / Common Name | Class | Scans | DNSBL % | WebRTC % | DNS Leak % | Radar Human % |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| **AS16509** | Amazon Web Services (AWS) | Hosting | 1,646 | 2.6% | 21.5% | 35.5% | 5.5% |
| **AS4134** | China Telecom | ISP | 1,006 | 9.6% | 1.3% | 3.1% | 39.4% |
| **AS38136** | Akari Networks | Hosting | 792 | 14.8% | 19.8% | 45.7% | 51.3% |
| **AS906** | DMIT Cloud Services | Hosting | 705 | 0.6% | 18.7% | 22.3% | 29.1% |
| **AS3462** | HiNet (Chunghwa Telecom) | ISP | 677 | 32.8% | 5.0% | 31.3% | 73.8% |
| **AS2914** | NTT Communications | ISP | 665 | 0.5% | 10.2% | 31.3% | 40.1% |
| **AS25820** | IT7 Networks (BandwagonHost) | Hosting | 638 | 5.0% | 17.2% | 35.4% | 25.5% |
| **AS30058** | FDCServers | Hosting | 612 | 36.9% | 31.4% | 37.9% | 29.2% |
| **AS134972** | iKuuu Network | Gray | 609 | 60.6% | 16.3% | 60.1% | 55.2% |
| **AS4837** | China Unicom (169 Backbone) | ISP | 467 | 8.6% | 1.5% | 0.9% | 22.9% |
| **AS7018** | AT&T Enterprises | ISP | 432 | 3.7% | 2.3% | 14.4% | 83.2% |
| **AS13335** | Cloudflare (WARP / Edge) | Hosting | 380 | 44.5% | 28.2% | 27.6% | N/A |
| **AS15169** | Google LLC | Hosting | 375 | 0.0% | 0.3% | 2.4% | 1.4% |
| **AS31898** | Oracle Cloud | Hosting | 352 | 0.3% | 33.5% | 33.0% | 3.3% |
| **AS55201** | SkyQuantum | Hosting | 331 | 0.0% | 8.5% | 39.0% | 47.5% |
| **AS36352** | HostPapa / ColoCrossing | Hosting | 308 | 3.6% | 14.3% | 30.5% | 10.7% |
| **AS9808** | China Mobile | ISP | 277 | 0.0% | 1.1% | 5.4% | 49.9% |
| **AS63949** | Akamai Connected Cloud (Linode) | Hosting | 276 | 6.9% | 21.4% | 24.3% | 9.7% |
| **AS174** | Cogent Communications | ISP | 262 | 4.6% | 13.0% | 33.6% | 42.8% |
| **AS153371** | Back Waves | Hosting | 241 | 3.3% | 41.1% | 63.5% | 63.0% |

*Note: `DNS Leak %` in this table uses total ASN scans as denominator (including scans where DNS observation expired before completion); `Radar Human %` reflects Cloudflare Radar's 28-day global ASN-wide HTTP traffic split (`AS13335` does not publish a self-referential Radar human split).*

## 4. Why "Clean DNSBL" and "High Human Traffic" Often Diverge

Comparing major consumer ISPs against major cloud and VPS ASNs (including high-interest infrastructure ASNs outside the top 20) exposes why a single opaque "IP purity score" is misleading:

| Group | Example ASNs | Cloudflare Radar 28d Human % | What It Actually Means |
| --- | --- | ---: | --- |
| **Consumer Broadband ISPs** | SoftBank (`AS17676`) **94.5%** · AT&T (`AS7018`) **83.2%** · Comcast (`AS7922`) **82.3%** · HiNet (`AS3462`) **73.8%** · HKT (`AS4760`) **67.7%** | **67% – 95%** | Dominated by human browsers; yet dynamic/shared residential pools can still hit public DNSBLs (e.g., HiNet 32.8% in our sample). |
| **Proxy-Popular VPS ASNs** | DMIT (`AS906`) **29.1%** · IT7/BandwagonHost (`AS25820`) **25.5%** · Vultr (`AS20473`) **15.2%** · OVH (`AS16276`) **13.9%** · DigitalOcean (`AS14061`) **9.7%** · Linode (`AS63949`) **9.7%** | **9% – 29%** | Classified as `Hosting` even on a private single-user VPS; DNSBL rates vary widely (0.6% on DMIT vs. 36.9% on FDCServers). |
| **Hyperscale Clouds** | Tencent (`AS132203`) **8.3%** · Hetzner (`AS24940`) **5.5%** · AWS (`AS16509`) **5.5%** · Oracle (`AS31898`) **3.3%** · Google (`AS15169`) **1.4%** | **1% – 8%** | Almost zero DNSBL listings (0.0%–2.6%), yet 92%–99% of ASN-wide HTTP traffic is automated workloads and crawlers. |

Three practical conclusions follow directly from the data:

1. **Blocklists and ASN automation measure different risks**: An AWS (`AS16509`) or Oracle (`AS31898`) exit can be 99%+ clean on public DNSBLs while sitting inside an ASN that is 95%+ automated HTTP traffic. Conversely, a residential ISP like HiNet (`AS3462`) has 73.8% human traffic yet frequently inherits prior-tenant DNSBL entries on dynamic pools.
2. **Client-side leaks dwarf IP reputation errors**: Across hosting exits like AWS, DMIT, BandwagonHost, and Oracle, **17%–34% leaked WebRTC** and **22%–36% leaked DNS**. Both stem from local client settings (missing TUN, UDP relay, or remote DNS) rather than the VPS provider.
3. **Always separate network facts from platform claims**: Even a residential ISP with zero leaks and zero blocklists only shows clean observable telemetry. It is not a guarantee against any third-party platform's internal risk scoring.

## How to Benchmark Your Own Exit

Run [DetectRadar](/en/) in your browser (or `curl -sL https://detectradar.com/en/` from your terminal) to inspect your live exit IP, ASN classification, 30-day Cloudflare Radar human traffic ratio, DNSBL status, and DNS/WebRTC/IPv6 leaks side by side, with no signup required.
