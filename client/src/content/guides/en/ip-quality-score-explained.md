---
guideSlug: "ip-quality-score-explained"
title: "IP Quality Score Explained: 4 Verifiable Signals"
h1: "What Is an IP Quality Score? Why Fraud Scores Disagree & What to Check Instead"
description: "Why two IP quality score or fraud score tools disagree on the same IP, backed by 50,875 scans, and 4 verifiable network signals to audit instead."
tldr: "An IP quality score or IP fraud score is not a universal internet standard — it is a vendor-specific heuristic that blends range ownership, public blocklists, and private telemetry with hidden weights. In DetectRadar's 50,875-scan dataset, clean DNSBL status and high human traffic frequently diverge across the same ASN, and client-side DNS (34.6%) or WebRTC (16.6%) leaks occur far more often than blocklist hits (10.5%). Auditing four objective signals directly gives far clearer diagnostics than chasing a single 0–100 score."
summary: "Why IP quality score and fraud score checkers contradict each other on the exact same address, backed by 50,875 scans, plus the four verifiable signals that matter most."
category: "ip"
categoryLabel: "Exit IP & ASN"
canonical: "/en/guides/ip-quality-score-explained/"
locale: "en"
order: 11
ogImage: "/og-default-en.png"
datePublished: "2026-12-28"
dateModified: "2026-12-31"
toolHref: "/en/ip/"
toolLabel: "Open IP Check & Lookup"
relatedSlugs:
  - "dnsbl-ip-blacklist-check-explained"
  - "datacenter-vs-residential-ip"
  - "exit-ip-leak-benchmark-2026"
faqs:
  - question: "What is considered a good IP quality score or fraud score?"
    answer: "There is no universal threshold across vendors because each database uses its own scale, weights, and refresh cadence. Instead of targeting an arbitrary 0–100 number, verify four measurable facts: your exit class and ASN (ISP/residential vs. hosting), zero active abuse listings on public DNSBLs, 30-day ASN human traffic share, and zero DNS, WebRTC, or IPv6 leaks."
  - question: "Why does one IP quality checker show 0% risk while another flags the exact same IP?"
    answer: "Checkers pull from different data layers. One tool may only check public DNSBLs (where hyperscale clouds like AWS or Oracle often look clean), while another penalizes hosting ASNs, leased IPv4 ranges, or low ASN-wide human traffic. Stale GeoIP feeds also lag behind recent IPv4 transfers and RIR reassignments."
  - question: "Does a clean residential IP with a low fraud score guarantee websites will not challenge me?"
    answer: "No. Clean observable telemetry only confirms that your exit metadata, public blocklists, and local network/browser consistency show no obvious anomalies. Every website runs its own private scoring, rate limits, and account-level checks that external diagnostic tools cannot inspect or guarantee."
  - question: "Why does DetectRadar use SS–D pure-color grading instead of a single 0–100 IP quality score?"
    answer: "A single weighted percentage hides which layer actually failed — blending routine VPS datacenter hints with active DNS or WebRTC leaks. DetectRadar separates measurable signals into four quadrants (Leaks, IP Reputation, Exit & Link, Browser) and grades SS through D strictly by the most severe ring triggered, with Strict and Daily modes."
---

## Real User Traces (Why Chasing One Score Sends You in Circles)

Across **21,641** anonymized DetectRadar scans over a 14-day window, visitors getting stuck trying to optimize an "IP quality score" or "fraud score" almost always fall into three concrete real-world patterns:

- **Trace 1 (22 scans across 7 nodes in 26 minutes — stuck on a local DNS leak)**: A mobile visitor started on Taiwan AWS (`AS16509`) hitting `Datacenter`, `Low-Human ASN` (`5.5%`), and an active **DNS leak** (`C` grade). Cycling through nodes did not help until the DNS leak cleared on `AS62610`, immediately lifting the grade from `C → B` in Strict mode (and `S` in Daily mode) even on a hosting exit.
- **Trace 2 (Nearly half of "low-grade" VPS scans are actually local client leaks)**: In the 14-day dataset:
  - Among **11,742** datacenter scans, **91.2% had zero public DNSBL hits**, yet **47.0% (5,520)** had an active DNS, WebRTC, or IPv6 leak.
  - Among **3,443** `Low-Human ASN` (`< 10%`) scans, **97.5% were DNSBL-clean**, yet **45.0% (1,551)** had an active local leak.
- **Trace 3 (High-human broadband ISPs still inherit dynamic-pool listings)**: Dynamic consumer broadband such as Taiwan HiNet (`AS3462`, `73.8%` human traffic) still topped our 14-day DNSBL hit table (`299` hits) due to prior-tenant IPv4 rotation — renewing the PPPoE/WAN lease clears it without changing providers.

## 30-Second Triage: Which Layer Actually Failed?

Before paying for another node or comparing four conflicting score websites, isolate the layer in three quick checks:

| Observed Pattern | Actual Root Cause | First Action |
| --- | --- | --- |
| `C` or `D` grade with any leak flagged | Local proxy is missing DNS, UDP, or IPv6 routing (~47% of VPS issues) | Fix [DNS](/en/guides/fix-dns-leak/), [WebRTC](/en/guides/fix-webrtc-leak/), or [IPv6](/en/guides/fix-ipv6-leak/) leaks before judging the IP |
| 0 leaks, 0 blocklists, `B` only from datacenter / timezone | Expected Strict-mode advisory on a clean VPS | Switch to **Daily mode** on the home page (lifts to `S`) |
| 0 leaks, consumer ISP / mobile hits a single blocklist | Dynamic residential pool residue or shared mobile CGNAT | Renew PPPoE/WAN lease or toggle Airplane Mode; see [DNSBL Guide](/en/guides/dnsbl-ip-blacklist-check-explained/) |

## What an "IP Quality Score" Actually Measures

When people search for an **IP quality score**, **IP fraud score**, or **IP purity check**, they usually want one answer: *does my current exit IP look clean and consistent?*

The catch is that **no central authority assigns IP quality scores**. Every commercial scoring site compiles its own private formula out of five layers: ASN/CIDR ownership, public DNSBLs, network-wide bot traffic share, RIR registration vs. broadcast history, and proprietary customer logs that cannot be independently verified. Because every vendor uses hidden weights and different refresh schedules, the exact same IP routinely scores `0 / 100` on one site and `75 / 100` on another.

## 50,875 Real Scans: Blocklists and Human Share Frequently Diverge

In our [2026 Exit IP & Leak Benchmark (50,875 anonymized scans)](/en/guides/exit-ip-leak-benchmark-2026/), seven representative high-volume ASNs illustrate why a single number obscures what is actually happening:

| ASN | Class | Scans | DNSBL % | 28d Human % | Key Takeaway |
| --- | --- | ---: | ---: | ---: | --- |
| AWS (`AS16509`) | Cloud | 4,189 | 2.1% | 5.7% | Clean blocklists, heavily automated ASN |
| Oracle (`AS31898`) | Cloud | 639 | 0.6% | 3.4% | Near-zero DNSBL, very low human share |
| DMIT (`AS906`) | VPS | 1,304 | 0.6% | 30.8% | Well-policed hosting range |
| BandwagonHost (`AS25820`) | VPS | 955 | 11.0% | 32.3% | Standard proxy VPS, clean in Daily mode |
| FDCServers (`AS30058`) | VPS | 1,282 | 33.0% | 34.6% | Same class, 55× higher DNSBL rate |
| HiNet (`AS3462`) | Broadband | 1,673 | 35.7% | 72.8% | High human share, dynamic pool residue |
| AT&T (`AS7018`) | Broadband | 835 | 3.1% | 84.4% | High human share, low DNSBL exposure |

Even more striking: across all completed scans (`n=49,991`), **client-side leaks dwarfed IP reputation issues**:

- **DNS leaks**: **34.6%** of completed DNS observations (`30.3%` of all scans)
- **WebRTC public IP leaks**: **16.6%**
- **IPv6 bypass leaks**: **3.9%**
- **Public DNSBL hits**: **10.5%** (`9.5%` under Policy v3)

Focusing exclusively on an opaque IP fraud percentage while ignoring a local DNS or WebRTC leak fixes the wrong layer.

## The 4 Verifiable Signals to Audit Instead

On [DetectRadar](/en/), every exit audit breaks your connection into four inspectable facts rather than one black-box percentage:

### 1. Exit Classification, ASN & RIR Origin
Inspect the raw ASN, operator name, standardized exit type (`Residential`, `ISP`, `Mobile`, `Datacenter`, `Business`, `Education`, `Government`, `Privacy Relay`), deterministic side-tags (`iCloud Private Relay`, `WARP`, `CDN`, `Dual-ISP` / `Single-ISP`), and whether the IP block's RIR registration country matches its current announced geolocation (`Native` vs. `Broadcast` / `Cloud Region`). If you want to audit any candidate or VPS public IPv4/IPv6 before switching routes, use [IP Check](/en/ip/); see [Datacenter vs. Residential IP](/en/guides/datacenter-vs-residential-ip/) for why dedicated VPS exits still classify as hosting.

### 2. Public Blocklists (With PBL & CGNAT Context)
Check real-time reversed-IPv4 lookups against public DNSBLs (`zen.spamhaus.org`, `bl.spamcop.net`, `b.barracudacentral.org`, `dnsbl.dronebl.org`) and the official Tor exit list. Good diagnostics filter out Spamhaus Policy Block List residential codes (`127.0.0.10` / `127.0.0.11`) and distinguish shared mobile CGNAT hits from dedicated server abuse — details covered in our [DNSBL & IP Blacklist Guide](/en/guides/dnsbl-ip-blacklist-check-explained/).

### 3. 30-Day ASN Human Traffic Share (Cloudflare Radar)
Rather than guessing how many people share an IP (which no external website can actually observe), Cloudflare Radar's 30-day `BOT_CLASS` ratio measures the ASN-wide share of human vs. automated HTTP requests. Note that this is **ASN-level context**, not a per-IP rating; in DetectRadar's **Strict mode**, datacenter ASNs below `10%` human traffic surface as an amber `Low-Human ASN` warning, whereas **Daily mode** exempts it for routine VPS use.

### 4. End-to-End Consistency (Leaks, Link Traits & Browser Locale)
An exit IP never travels alone. Cross-check:
- **Network leaks**: [DNS Leak Test](/en/dns-leak-test/), [WebRTC Leak Test](/en/webrtc-leak-test/), and [IPv6 Leak Test](/en/ipv6-leak-test/).
- **Link characteristics**: HTTP vs. TCP RTT delta and estimated path MTU (advisory outer hints in Strict mode, exempt in Daily mode).
- **Browser environment**: [Timezone & language alignment](/en/guides/timezone-language-mismatch/), WebGL renderer vs. OS consistency, and automation flags.

## Choosing the Right Standard: Strict vs. Daily Mode

Not every workflow needs the same sensitivity:

- **Routine browsing or dev work on a clean VPS**: Switch to **Daily mode** on [DetectRadar](/en/). Standard datacenter exits, broadcast hints, and timezone/language differences step down to non-penalizing notes so real leaks and multi-list blocklist hits stand out immediately.
- **Auditing strict region & environment consistency**: Stay in **Strict mode** (default) to surface hosting exits, low-human ASNs, timezone/language mismatches, and link traits side by side. See [How SS–D Radar Grading Works](/en/guides/understanding-score-and-modes/) for the complete 4-quadrant trigger table.

## Compare Changes Directly with “vs. previous”

Instead of guessing from memory, switch to a candidate exit and click **Re-run test** on [DetectRadar](/en/). The diagnosis card automatically shows an inline **vs. previous** diff (alongside faint previous-run radar markers) so you can see immediately whether your SS–D grade, blocklist hits, or active leaks actually cleared — stored locally in your browser with zero signup and zero server-side history tracking.
