---
guideSlug: "exit-ip-leak-benchmark-2026"
title: "2026 Exit IP & Leak Study: 50,875 Real Scans"
h1: "2026 Exit IP, ASN & Proxy Leak Benchmark: Findings From 50,875 Real Scans"
description: "Benchmark of 50,875 anonymized DetectRadar scans (Jul–Dec 2026): SS–D grade split, hosting share, DNS/WebRTC/IPv6 leak rates, Top 20 ASNs, and Cloudflare Radar human share."
tldr: "Across 50,875 anonymized scans (49,991 with full diagnostics), 47.7% of SS–D graded runs landed in C or D (active leak or blocklist) while only 14.3% reached S or SS. DNS leaks hit 34.6% of completed DNS runs, WebRTC leaks hit 16.6%, IPv6 leaks hit 3.9%, and hyperscale cloud ASNs (AWS, Google, Oracle) showed 94.3%–98.7% automated HTTP traffic on Cloudflare Radar despite 0%–2.1% DNSBL hits."
summary: "H2 2026 empirical data from 50,875 DetectRadar scans: SS–D grade split, finding prevalence, Top 20 observed ASNs, and why DNSBL hits diverge from ASN human share."
category: "ip"
categoryLabel: "Empirical Report"
canonical: "/en/guides/exit-ip-leak-benchmark-2026/"
locale: "en"
order: 7
ogImage: "/og-default-en.png"
datePublished: "2026-12-06"
dateModified: "2026-12-31"
toolHref: "/en/"
toolLabel: "Compare Your Exit Against This Baseline"
relatedSlugs:
  - "datacenter-vs-residential-ip"
  - "understanding-score-and-modes"
  - "residential-ip-latency-rtt"
---

## Dataset Scope & Methodology

Between **July 6, 2026 and December 31, 2026**, DetectRadar recorded **50,875 anonymized browser diagnostic scans** across **1,180 distinct ASNs** (49,991 scans with structured diagnostic findings; 43,755 with both completed authoritative DNS observation and full diagnostics; 37,256 within the Policy v3 window starting November 20, 2026; and 24,811 graded under the SS–D model since December 14, 2026).

All figures below are **aggregated at the category or ASN level**; individual visitor IPs are never published. Cloudflare Radar 28-day HTTP human-vs-bot ratios reflect the latest late-December 2026 readings from Cloudflare Radar's `BOT_CLASS` endpoint.

**Sampling disclaimer**: DetectRadar visitors are self-selected users auditing VPNs, proxies, VPS exits, and dual-stack routing, not a random sample of global consumer traffic. These rates describe real-world proxy and self-hosted setups rather than general broadband populations.

## 1. Headline Numbers (50,875 Scans)

- **SS–D pure-color grade split** (since Dec 14, 2026, `n = 24,811`, [grading rules](/en/guides/understanding-score-and-modes/)): **`SS` 4.6%** (1,150) · **`S` 9.7%** (2,415) · **`A` 2.0%** (489) · **`B` 35.9%** (8,906) · **`C` 36.4%** (9,042) · **`D` 11.3%** (2,800) · `?` 0.04% (9). Nearly half (**47.7%**, `C` + `D`) had an active leak or public blocklist hit, **35.9% (`B`)** were leak-free with hosting or timezone advisories, and only **14.3% (`S` + `SS`)** passed cleanly end-to-end.
- **Error prevalence**: **59.4%** (29,692 / 49,991; **55.3%** under Policy v3) triggered at least one hard error; **83.5%** (41,733 / 49,991; **84.0%** under Policy v3) triggered at least one warning or error.
- **Exit network split** (`n = 50,875`): **55.5%** Hosting / Datacenter (28,253), **36.9%** ISP & access networks (18,776 — including ISP 23.1%, Residential 10.0%, Mobile 3.3%, Business/Edu 0.6%), **7.6%** Unclassified / Gray (3,844), and 2 Privacy Relay runs.
- **Top observed exit countries**: US (37.0%), JP (17.3%), CN (13.2%), HK (10.2%), SG (9.3%), TW (4.7%), KR (1.7%), DE (1.2%), GB (0.9%).

## 2. Most Frequent Diagnostic Findings

Comparing the full H2 2026 dataset (`n = 49,991`) against the Policy v3 window (`n = 37,256`, since Nov 20, 2026) shows remarkably stable failure patterns:

| Finding | All-Time | Policy v3 | Primary Fix Path |
| --- | ---: | ---: | --- |
| `IP_DATACENTER` Hosting exit | 53.5% | 52.0% | Expected on VPS; use [Daily mode](/en/guides/understanding-score-and-modes/) for routine browsing |
| `TZ_MISMATCH` Timezone mismatch | 49.3% | 51.7% | [Fix timezone & language](/en/guides/timezone-language-mismatch/) or use Daily mode |
| `DNS_LEAK` ISP resolver bypass * | 34.6% | 32.8% | [Fix DNS leaks](/en/guides/fix-dns-leak/) & re-test on [DNS Test](/en/dns-leak-test/) |
| `LANG_MISMATCH` Browser locale | 33.1% | 35.8% | [Align browser language](/en/guides/timezone-language-mismatch/) |
| `WEBRTC_LEAK` Public ICE mismatch | 16.6% | 16.0% | [Fix WebRTC leaks](/en/guides/fix-webrtc-leak/) & verify on [WebRTC Test](/en/webrtc-leak-test/) |
| `IP_BLACKLIST` Public DNSBL hit | 10.5% | 9.5% | [DNSBL troubleshooting guide](/en/guides/dnsbl-ip-blacklist-check-explained/) |
| `IP_LOW_HUMAN_ASN` Low-human ASN | 7.8% | 10.4% | Active since Nov 20 (`<10%` hosting ASN); exempt in Daily mode |
| `IP_GRAY` Unclassified range | 5.7% | 4.3% | Exempt in Daily mode |
| `IPV6_LEAK` IPv6 local bypass | 3.9% | 3.6% | [Fix IPv6 leaks](/en/guides/fix-ipv6-leak/) & verify on [IPv6 Test](/en/ipv6-leak-test/) |
| `IP_PROXY` / `AUTOMATION` | 2.5% / 0.4% | 2.0% / 0.2% | Audit proxy flags or remove automation drivers |

*\* `DNS_LEAK` is reported over scans with completed authoritative DNS observation (`15,133 / 43,755 = 34.6%` all-time; `11,275 / 34,402 = 32.8%` in Policy v3); as a share of all diagnostic scans, both windows stand at `30.3%`.*

**Key takeaway**: Even after filtering out public Anycast DNS resolvers (Cloudflare, Google, Quad9, AliDNS, DNSPod), **over one in three** completed DNS runs (`34.6%`) exposed a real local ISP resolver, and roughly **one in six** scans (`16.6%`) leaked a mismatched public WebRTC IP.

## 3. Top 20 Most-Observed ASNs (Real Scan Breakdown)

The table below lists the **exact top 20 ASNs by observed scan count** (no cherry-picking), pairing DetectRadar's observed error rates with Cloudflare Radar's 28-day ASN-level human traffic ratio:

| ASN | Operator | Class | Scans | DNSBL | WebRTC | DNS Leak | Radar Human |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| **AS16509** | Amazon AWS | Hosting | 4,189 | 2.1% | 15.9% | 40.7% | 5.7% |
| **AS3462** | HiNet (Chunghwa) | ISP | 1,673 | 35.7% | 8.6% | 31.7% | 72.8% |
| **AS38136** | Akari Networks | ISP | 1,645 | 13.5% | 17.0% | 43.9% | 50.1% |
| **AS4134** | China Telecom | ISP | 1,593 | 7.7% | 4.5% | 2.1% | 37.5% |
| **AS2914** | NTT Communications | ISP | 1,564 | 0.3% | 7.6% | 26.3% | 32.9% |
| **AS13335** | Cloudflare (WARP) | Hosting | 1,395 | 19.4% | 25.3% | 24.9% | N/A |
| **AS134972** | iKuuu Network | Hosting | 1,365 | 57.0% | 17.9% | 58.4% | 55.0% |
| **AS906** | DMIT Cloud | Hosting | 1,304 | 0.6% | 17.2% | 27.1% | 30.8% |
| **AS30058** | FDCServers | Hosting | 1,282 | 33.0% | 22.4% | 41.6% | 34.6% |
| **AS25820** | IT7 (BandwagonHost) | Hosting | 955 | 11.0% | 16.6% | 31.3% | 32.3% |
| **AS63949** | Akamai / Linode | Hosting | 843 | 3.1% | 21.1% | 23.8% | 10.3% |
| **AS7018** | AT&T | ISP | 835 | 3.1% | 4.4% | 11.6% | 84.4% |
| **AS4837** | China Unicom 169 | ISP | 773 | 8.8% | 3.1% | 0.5% | 23.4% |
| **AS199524** | Gcore | Hosting | 721 | 18.3% | 27.7% | 36.3% | 29.5% |
| **AS36352** | HostPapa / ColoCrossing | Hosting | 647 | 6.5% | 15.9% | 29.4% | 9.6% |
| **AS4760** | HKT (PCCW) | ISP | 643 | 3.6% | 13.2% | 47.6% | 66.2% |
| **AS31898** | Oracle Cloud | Hosting | 639 | 0.6% | 29.3% | 32.4% | 3.4% |
| **AS153371** | Back Waves | Hosting | 569 | 2.8% | 51.1% | 58.5% | 56.5% |
| **AS16276** | OVHcloud | Hosting | 559 | 3.8% | 24.3% | 11.8% | 14.5% |
| **AS138997** | Eons Data | ISP | 544 | 3.3% | 21.1% | 42.5% | 49.2% |

*Note: Per-ASN `DNSBL`, `WebRTC`, and `DNS Leak` percentages use total scans for that ASN as denominator (including scans where DNS observation expired before completion); `Class` reflects the dominant observed classification for each ASN; `Radar Human` reflects Cloudflare Radar's 28-day global ASN-wide HTTP traffic split (`AS13335` does not publish a self-referential human split).*

## 4. Why "Clean DNSBL" and "High Human Traffic" Often Diverge

Comparing major consumer ISPs against major cloud and VPS ASNs (including widely used infrastructure ASNs outside the top 20) exposes why a single opaque "IP purity score" is misleading:

| Group | Example ASNs (Cloudflare Radar 28d Human %) | What It Actually Means |
| --- | --- | --- |
| **Consumer Broadband ISPs** | SoftBank (`AS17676`) **94.0%** · AT&T (`AS7018`) **84.4%** · Comcast (`AS7922`) **82.2%** · HiNet (`AS3462`) **72.8%** · HKT (`AS4760`) **66.2%** | Dominated by human browsers; yet dynamic/shared residential pools can still hit public DNSBLs (e.g., HiNet 35.7% in our sample). |
| **Proxy-Popular VPS ASNs** | IT7/BandwagonHost (`AS25820`) **32.3%** · DMIT (`AS906`) **30.8%** · OVHcloud (`AS16276`) **14.5%** · Vultr (`AS20473`) **14.4%** · DigitalOcean (`AS14061`) **11.5%** · Linode (`AS63949`) **10.3%** | Classified as `Hosting` even on a private single-user VPS; DNSBL rates vary widely (0.6% on DMIT vs. 33.0% on FDCServers). |
| **Hyperscale Clouds** | Tencent (`AS132203`) **8.8%** · AWS (`AS16509`) **5.7%** · Hetzner (`AS24940`) **5.7%** · Oracle (`AS31898`) **3.4%** · Google (`AS15169`) **1.3%** | AWS, Oracle, and Google show near-zero DNSBL hits (0.0%–2.1%), yet 94%–99% of ASN-wide HTTP traffic is automated workloads and crawlers. |

Three practical conclusions follow directly from the data:

1. **Blocklists and ASN automation measure different risks**: An AWS (`AS16509`) or Oracle (`AS31898`) exit can be 98%+ clean on public DNSBLs while sitting inside an ASN that is 94%+ automated HTTP traffic. Conversely, a consumer ISP like HiNet (`AS3462`) has 72.8% human traffic yet frequently inherits prior-tenant DNSBL entries on dynamic pools. For transport-layer relay behavior (TCP vs. HTTP/2 RTT delta and path MTU), see our companion study on [3,682 real connections](/en/guides/residential-ip-latency-rtt/).
2. **Client-side leaks dwarf IP reputation errors**: Across clean hosting exits like AWS, DMIT, BandwagonHost, and Oracle, **16%–29% leaked WebRTC** and **27%–41% leaked DNS**. Both stem from local client settings (missing TUN, UDP relay, or remote DNS) rather than the VPS provider.
3. **Always separate network facts from platform claims**: Even a residential ISP with zero leaks and zero blocklists only shows clean observable telemetry. It is not a guarantee against any third-party platform's internal risk scoring.

## How to Benchmark Your Own Exit

Run [DetectRadar](/en/) in your browser (or `curl -sL https://detectradar.com/en/` from your terminal) to inspect your live SS–D grade, exit IP, ASN classification, 30-day Cloudflare Radar human traffic ratio, DNSBL status, and DNS/WebRTC/IPv6 leaks side by side, with no signup required.
