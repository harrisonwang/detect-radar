---
guideSlug: "residential-ip-latency-rtt"
title: "Does Low Latency Prove a Residential IP? 3,682-Connection Study"
h1: "Why Low Latency Does Not Prove You Bought a Residential IP"
description: "Empirical study of 3,932 real connections (3,682 clean samples): what TCP vs. HTTP/2 RTT deltas (165.7 ms median) and MTU 1492/1420 actually show, and why low latency cannot prove a residential IP."
tldr: "A fast, low-latency 'residential IP' does not prove genuine home broadband, and high latency does not prove a proxy. Across 3,932 real connections over seven days (3,682 retransmission-free samples), the median TCP-to-HTTP/2 RTT delta was 165.7 ms (2.703× ratio) with 98.49% repeat stability. RTT deltas are a repeatable transport-structure clue, yet latency, RTT deltas, MTU 1492, and micro-jitter cannot independently prove residential or datacenter status."
summary: "What 3,682 real connections reveal about TCP vs. HTTP/2 RTT deltas, MTU 1492/1420, and micro-jitter: why low latency cannot prove a residential IP and why repeatability is not detection accuracy."
category: "ip"
categoryLabel: "Connection Study"
canonical: "/en/guides/residential-ip-latency-rtt/"
locale: "en"
order: 14
ogImage: "/og-default-en.png"
datePublished: "2026-12-31"
dateModified: "2026-12-31"
toolHref: "/en/"
toolLabel: "Inspect Your Live RTT Delta & MTU"
relatedSlugs:
  - "datacenter-vs-residential-ip"
  - "ip-quality-score-explained"
  - "exit-ip-leak-benchmark-2026"
faqs:
  - question: "Does very low latency (e.g., 20 ms) prove an IP is genuinely residential?"
    answer: "No. Latency mainly reflects physical route distance, access medium, and live congestion. A nearby datacenter can respond in single-digit milliseconds, while international home broadband can exceed 200 ms. A browser running directly on a VPS with a residential-range IP can also show almost zero inter-layer RTT delta. Range registration, BGP routing, and reverse DNS evidence are still required."
  - question: "Does a large TCP-to-HTTP/2 RTT delta prove a proxy?"
    answer: "Not on its own. A persistent gap suggests separate TCP and HTTP/2 endpoints along an extra relay hop, but weak links, device power saving, or OS scheduling can also raise deltas. Stable, retransmission-free repeated runs provide strong corroboration, not standalone proof."
  - question: "Does MTU 1492 prove a direct residential broadband connection?"
    answer: "No. MTU 1492 is typical of PPPoE home broadband, yet a proxy exit can itself sit behind a PPPoE router. Among 92 valid MTU 1492 samples in this study, 59 (64.1%) still showed high inter-layer deltas while only 31 showed a direct-shape profile — encapsulation and relaying must be evaluated separately."
  - question: "Is 98.49% the proxy detection accuracy?"
    answer: "No. It means 586 of 595 IP-and-UA groups with multiple valid runs stayed in the same observational bucket, measuring signal repeatability. Because anonymous traffic carries no ground-truth proxy or residential labels, this dataset cannot compute accuracy, false-positive, or false-negative rates."
---

## The Short Answer: Low Latency and Residential Ownership Are Separate Facts

Buyers testing a paid "native residential IP" often run a quick ping or speed test, see a crisp 20–30 ms response, and assume the line must be real home broadband — or assume a slow 200 ms connection must be heavily relayed.

In reality, auditing an exit requires separating **two independent questions**:

1. **Who owns this IP range?** Answered by specific RIR registration records, BGP routing, ASN class, and reverse DNS (rDNS).
2. **What path did this connection actually take?** Observed through coordinated TCP, HTTP/2, and application-layer round-trip timings on the same connection.

**Low latency and low jitter only speak to the second question; they never prove the first.** For instance, if you remote into a VPS carrying a residential-attributed IP and run a browser locally on that VPS, the server terminates both TCP and HTTP/2. The inter-layer RTT delta drops near zero, yet the infrastructure is still a hosted VPS rather than home broadband.

## How TCP RTT and HTTP/2 RTT Can Diverge by 165 ms on One Connection

On an isolated probe node, DetectRadar recorded three timing layers on the **exact same HTTPS connection**:

- **TCP RTT**: minimum round-trip time from Linux `TCP_INFO`, measuring only the hop between the probe server and the TCP peer.
- **HTTP/2 RTT**: minimum of five HTTP/2 `PING` frames over that established TLS connection, measuring the full round-trip to the HTTP/2 responder (the browser).
- **Browser Worker RTT**: a lightweight Worker request used to verify whether browser application-layer latency sits in the same ballpark.

In plain terms: with common SOCKS5 or HTTP CONNECT split forwarding, **the proxy exit completes TCP communication with the probe server quickly (say 20 ms)**, while encrypted TLS and HTTP/2 frames still travel all the way back to your browser and return (**say 185 ms total**). That extra **165 ms** gap reflects the real leg between your local machine and the proxy exit.

Conversely, if an intermediary terminates both TLS and HTTP/2 (an L7 reverse proxy), or the browser already runs on the exit VPS, TCP and HTTP/2 share the same endpoint and the delta collapses near zero. **Small deltas therefore have clear blind spots and never prove direct residential broadband.**

## 3,682 Real Connections: RTT Delta Distribution & 98.49% Repeatability

This anonymous aggregate covers **December 24–31, 2026 (UTC, ~7.06 days)**. Excluding automated probes and requests without scan identifiers left **3,932 real connections** across **2,461 distinct exit IPs**, of which **3,682 passed quality filtering (93.64%)**.

*Filtering rules & privacy*: valid samples required negotiated HTTP/2, at least three acknowledged PINGs (all five replied in 99.06% of runs), complete kernel `TCP_INFO` matched to the same connection (100% socket join rate), normal congestion state before and after sampling, and zero new retransmissions during the window. Only anonymous aggregates are published — no visitor IPs, full UAs, scan IDs, or per-connection logs. December 31 is a partial UTC day and is marked accordingly in daily summaries.

### 1. Distribution: 102.5 ms TCP Median vs. 289.4 ms HTTP/2 Median

Across all 3,682 clean samples, the gap between transport and application layers is stark:

- **TCP min RTT median**: **102.5 ms** (P95: 228.9 ms)
- **HTTP/2 min RTT median**: **289.4 ms** (browser Worker median: **284.5 ms**, closely aligned)
- **HTTP/2 − TCP delta median**: **165.7 ms** (P95: **395.7 ms**, P99: **794.2 ms**)
- **HTTP/2 / TCP ratio median**: **2.703×**

| HTTP/2 − TCP Delta Bucket | Valid Samples | Share |
| --- | ---: | ---: |
| ≤ 10 ms | 221 | 6.00% |
| 10–30 ms | 83 | 2.25% |
| 30–50 ms | 109 | 2.96% |
| 50–100 ms | 673 | 18.28% |
| 100–200 ms | 1,295 | 35.17% |
| 200–400 ms | 1,121 | 30.45% |
| > 400 ms | 180 | 4.89% |

In this study, **high-delta shape** refers to `delta > 30 ms` and `ratio > 1.35` (**3,361 samples, 91.28%**), **direct shape** refers to `delta ≤ 10 ms` (**221 samples, 6.00%**), and **intermediate** covers the band in between (**100 samples, 2.72%**).

> **Do not misread 91.28%**: DetectRadar visitors self-select heavily toward auditing VPNs, proxies, and VPS exits, and anonymous traffic has no ground-truth transport labels. That percentage describes the observed signal distribution here — **not "91.28% of internet users are on proxies."**

### 2. Why 98.49% Repeatability Is Still Not Detection Accuracy

Among 595 IP-and-UA groups with multiple valid runs, **586 stayed in the same observational bucket (98.49% stability)**. Daily median deltas across the seven complete UTC days stayed tight between **143.3 ms and 172.1 ms**.

That stability rules out random jitter as the sole explanation, confirming the physical signal is repeatable. It still does not reveal each connection's ground-truth transport, so it cannot be quoted as proxy detection accuracy.

Browser Worker cross-checks reinforce this boundary:

| Observational Bucket | Samples With Worker Data | Within 20 ms of H2 Min RTT | Agreement Rate |
| --- | ---: | ---: | ---: |
| High delta | 3,231 | 2,368 | **73.29%** |
| Direct shape | 215 | 156 | **72.56%** |
| Intermediate | 100 | 76 | **76.00%** |

Worker agreement is virtually identical across high-delta (73.29%) and direct-shape (72.56%) buckets. Worker timing helps catch broken measurements, but adds zero extra proof that a proxy is present.

## MTU 1492, MTU 1420 & Micro-Jitter: Helpful Clues, Never Standalone Proof

Many guides treat `MTU 1492` as proof of direct PPPoE home broadband or `MTU 1420` as automatic proof of WireGuard. Breaking the 3,682 valid samples down by estimated peer MTU shows why single-metric shortcuts fail:

| Estimated MTU | Typical Access / Tunnel Context | Valid Samples | High Delta | Direct Shape | Median Delta |
| --- | --- | ---: | ---: | ---: | ---: |
| **1500** | Standard Ethernet / cloud egress | 2,798 | 2,693 (96.2%) | 60 (2.1%) | 170.1 ms |
| **1492** | Common PPPoE home broadband | 92 | **59 (64.1%)** | 31 (33.7%) | 76.4 ms |
| **1420** | Typical WireGuard tunnel default | 190 | 178 (93.7%) | 6 (3.2%) | 215.5 ms |
| **1400 / 1440 / 1452** | Common VPN / stacked encapsulation | 191 | 139 (72.8%) | 37 (19.4%) | 79.5–189.3 ms |
| **1340 / 1450** | Conservative low-MTU tunnel paths | 108 | 108 (100%) | 0 (0%) | 168.4–268.9 ms |

Two practical boundaries stand out:

- **MTU 1492 ≠ end-to-end direct broadband**: even on classic PPPoE `1492` links, **64.1% (59 of 92)** still exhibited high inter-layer deltas — a proxy exit can easily sit behind a PPPoE residential router, so link encapsulation and relaying must be evaluated independently.
- **Micro-jitter tracks path quality, not IP identity**: across all 3,682 samples, the median standard deviation of five PINGs was **10.43 ms** and the median range was **28.51 ms**. Backbone congestion, Wi-Fi interference, cellular handoffs, and OS scheduling all move jitter; fixed jitter thresholds cannot separate residential from datacenter IPs.

## Reading 5 Common Real-World Scenarios (and Their Blind Spots)

| Real-World Scenario | Typical Signal Shape | Sound Interpretation |
| --- | --- | --- |
| **Direct international home broadband** | High absolute RTT, small inter-layer delta | Distance causes high RTT — **slow does not mean proxied** |
| **Browser running locally on a VPS** | Small inter-layer delta | Resembles direct traffic — **does not prove residential broadband** |
| **SOCKS5 / HTTP CONNECT split relay** | Large inter-layer delta | Suggests separated TCP & HTTP/2 endpoints; corroborate with IP data |
| **L7 reverse proxy terminating TLS + H2** | Small inter-layer delta | Downstream client leg is invisible to the probe |
| **Weak link, power saving, or CPU load** | Temporary spike in delta & jitter | Exclude retransmissions and repeat 2–3 times |

RTT deltas and estimated MTU work best as **supporting clues about connection structure**, never as standalone residential, datacenter, or proxy labels.

## A Practical 3-Step Verification Workflow

1. **Audit the IP range first.** Open [IP Check](/en/ip/) to inspect the exit's ASN, operator, network class (residential, datacenter, cellular, etc.), native vs. broadcast/leased RIR origin, and public blocklists — this answers what kind of network owns the IP.
2. **Inspect the live connection.** Check latency, TCP RTT, RTT delta, and estimated MTU under Connection Characteristics on the [DetectRadar home page](/en/). Persistent high deltas justify checking for a relay leg; small deltas still leave room for VPS-local browsers and L7 reverse proxies.
3. **Verify repeatability.** Re-test a few seconds later on the same network to confirm the pattern holds rather than reacting to a single transient congestion spike.

To see why static range labels often contradict each other across different IP lookup sites, read [Datacenter vs. ISP vs. Residential IP](/en/guides/datacenter-vs-residential-ip/).

## Scope & Next Validation Steps

These 3,682 clean connections over seven days establish two grounded points: retransmission-filtered TCP-to-HTTP/2 RTT deltas are highly repeatable on live traffic (**98.49%**), and popular shortcuts (low latency = residential, MTU 1492 = direct home broadband, fixed jitter thresholds, or Worker agreement as proxy proof) do not hold up empirically.

Measuring true false-positive and false-negative rates requires labeled control groups across direct home broadband, VPS-local browsers, SOCKS5, WireGuard, L7 reverse proxies, and cellular networks. Every bucket reported here is an objective observational profile, not a proxy-accuracy claim or a platform risk-control guarantee.
