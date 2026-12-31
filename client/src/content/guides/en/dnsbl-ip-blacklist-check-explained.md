---
guideSlug: "dnsbl-ip-blacklist-check-explained"
title: "DNSBL Check & IP Blacklist: Spamhaus & Fixes"
h1: "DNSBL Check & IP Blacklist Explained: Spamhaus PBL, CGNAT & Delisting Steps"
description: "How public DNSBL checks (Spamhaus ZEN, SpamCop, Barracuda, DroneBL) work, why residential PBL and mobile CGNAT cause false alarms, and how to fix hits."
tldr: "A DNSBL (DNS-based Blocklist) lookup reverses an IPv4 address and queries public abuse lists over DNS. DetectRadar checks Spamhaus ZEN, SpamCop, Barracuda, DroneBL, and the official Tor exit list — while filtering out Spamhaus PBL residential policy codes (127.0.0.10 / 127.0.0.11) and downgrading shared mobile CGNAT hits so ordinary consumer connections are not misclassified as malicious hosts."
summary: "How public DNSBL reverse-IPv4 lookups work, why residential dynamic pools and mobile CGNAT trigger listings, how DetectRadar filters Spamhaus PBL false alarms, and exact recovery steps."
category: "ip"
categoryLabel: "IP Reputation"
canonical: "/en/guides/dnsbl-ip-blacklist-check-explained/"
locale: "en"
order: 12
ogImage: "/og-default-en.png"
datePublished: "2026-12-28"
dateModified: "2026-12-31"
toolHref: "/en/ip/"
toolLabel: "Check IP Blacklist Status"
relatedSlugs:
  - "ip-quality-score-explained"
  - "datacenter-vs-residential-ip"
  - "understanding-score-and-modes"
faqs:
  - question: "What is a DNSBL check and how does it work?"
    answer: "A DNSBL (DNS-based Blocklist) stores IPv4 addresses associated with recent spam, malware, botnets, or open abuse relays. Checkers reverse the four IPv4 octets (for example, 203.0.113.5 becomes 5.113.0.203) and query a zone such as zen.spamhaus.org; an NXDOMAIN response means not listed, while specific 127.0.0.x A records encode the listing reason."
  - question: "Why did my normal home broadband IP show up on Spamhaus PBL?"
    answer: "Spamhaus PBL (Policy Block List, return codes 127.0.0.10 and 127.0.0.11) is not a malware or spam-crime penalty — it simply marks ISP-designated consumer broadband ranges that should not send direct unauthenticated SMTP mail. DetectRadar explicitly ignores PBL-only codes so healthy home internet connections are not flagged."
  - question: "Why do mobile 4G/5G connections hit public IP blacklists even on a clean phone?"
    answer: "Mobile carriers place thousands of subscribers behind Carrier-Grade NAT (CGNAT) sharing a small pool of public IPv4 addresses. If another device on the same gateway sends spam or malicious traffic, the shared public IP can be listed. DetectRadar detects mobile exits and downgrades such hits from high-risk red to a middle-ring CGNAT advisory."
  - question: "Can I remove an IP from Spamhaus, SpamCop, or Barracuda myself?"
    answer: "Only if you control the host or network and have stopped the underlying cause. For home broadband or mobile, renewing your PPPoE/DHCP lease or toggling Airplane Mode usually assigns a fresh IP immediately. For a self-hosted VPS, verify no compromised mailer or unintended relay is running before submitting a delisting request — or request an IP reassignment from your hosting provider if the listing predates your server."
---

## Real Stuck-Retry Traces & 14-Day DNSBL Breakdown

Across **21,641** live DetectRadar scans over 14 days, **1,962** scans (`9.1%`) hit at least one public DNSBL — revealing three practical patterns that contradict common guesswork:

- **97.7% (1,917) matched only a single list** (only `2.3%` / 45 matched 2+ lists). By exit class, `58.5%` were datacenter exits, while **33.7% (662) were ordinary consumer ISP lines** (led by Taiwan HiNet `AS3462` at 299 hits), plus 27 mobile CGNAT hits automatically downgraded to advisory amber.
- **48.5% (952) also had an active local leak**: Most `D`-grade blacklist sessions (`905` scans) were not caused by a single DNSBL hit alone, but by a blocklist hit combined with an unpatched local DNS, WebRTC, or IPv6 leak.
- **Two real stuck-retry traces**:
  - **Trace 1 (Home broadband retried 11 times in 3 minutes on one IP)**: A desktop visitor on China Unicom (`AS4837`) had 0 leaks and 1 DNSBL hit, yet hit **Retest** 11 straight times getting `C` every run. Reloading cannot clear a dynamic-pool DNSBL entry — renewing the PPPoE/WAN lease assigns a clean IPv4 in under a minute.
  - **Trace 2 (Shared proxy node lifted `D → C` after leak fix, DNSBL stayed)**: A mobile visitor on a shared Taiwan hosting exit (`AS38136`) hit `D` across 5 scans, fixed the active leak on scan 6 (`D → C`), yet the shared-pool DNSBL hit remained until switching to a different exit node.

## 30-Second Triage: Renew, Switch, or Delist?

| Signals Shown on DetectRadar | What It Means | Fastest Correct Fix |
| --- | --- | --- |
| Blocklist + DNS / WebRTC / IPv6 leak (`D` grade) | Local client is leaking simultaneously | Fix the local leak first, then evaluate the exit IP |
| `Residential` / `ISP` exit with 0 leaks (`C` grade) | Dynamic broadband pool inherited a prior tenant | Reboot ONT/router or renew PPPoE lease and re-test |
| `Mobile` exit (amber CGNAT notice) | Shared carrier gateway neighbors | Toggle Airplane Mode for 20s or switch to Wi-Fi |
| Shared VPN / proxy node | Multi-tenant outbound pool listed publicly | Switch nodes, re-test, and verify cleanup via **vs. previous** |
| Dedicated self-hosted VPS | Compromised mailer/relay or recycled IPv4 | Audit `mailq` & firewall first; request IP swap if listing predates server |

## How Public DNSBL Checks Work

A **DNSBL** (DNS-based Blocklist, historically called RBL) is a real-time lookup table distributed over standard DNS. To check an IPv4 address such as `203.0.113.5`, a server reverses the four octets and performs an `A` record lookup under each blocklist zone:

```text
5.113.0.203.zen.spamhaus.org
5.113.0.203.bl.spamcop.net
5.113.0.203.b.barracudacentral.org
5.113.0.203.dnsbl.dronebl.org
```

- **`NXDOMAIN` (no record)**: The IP is not currently listed on that zone.
- **`127.0.0.x` record**: The IP is listed, and the final octet tells you *which sub-list* matched.
- **Query-error codes (such as `127.255.255.254` / `127.255.255.255`)**: Returned by some zones when queried through an unsupported public open resolver; these are **resolver errors, not real listings**, and DetectRadar discards all non-`127.0.0.*` responses.

## Which Lists DetectRadar Checks (and How False Alarms Are Filtered)

DetectRadar queries **four public DNSBL zones** alongside the **official Tor Exit List** (refreshed every 6 hours), and never performs active port probing:

| Source | What It Tracks | DetectRadar Handling |
| --- | --- | --- |
| **Spamhaus ZEN** (`zen.spamhaus.org`) | SBL, CSS, XBL & PBL combined | Counts `127.0.0.2`–`.9`; **filters PBL `.10`/`.11`** to spare home broadband |
| **SpamCop** (`bl.spamcop.net`) | Short-lived spam-trap reports | Typically auto-expires within 24–48h after abuse stops |
| **Barracuda** (`b.barracudacentral.org`) | Recent spam & abusive senders | Counted as confirmed DNSBL hit |
| **DroneBL** (`dnsbl.dronebl.org`) | Bots, malware & abused relays | Counted as confirmed DNSBL hit |
| **Tor Exit List** | Published Tor exit nodes | Surfaced separately as `Tor` flag (refreshed every 6h) |

### Built-In Nuance for Mobile CGNAT and Daily Mode
- **Mobile CGNAT pool downgrade**: When your exit belongs to a mobile carrier network (`Mobile`), a DNSBL hit reflects shared gateway neighbors rather than your personal device. DetectRadar downgrades it from an inner red error to a middle amber advisory (`IP_BLACKLIST_CGNAT`).
- **Strict vs. Daily mode**: On non-mobile exits, **Strict mode** treats even a single confirmed DNSBL hit as inner red (`C` grade or lower), while **Daily mode** relaxes a single hit to middle amber (`B`) and keeps two or more simultaneous hits as inner red. See [SS–D Grading & Modes](/en/guides/understanding-score-and-modes/).

## Why Clean Users Still Hit Public Blacklists (Empirical Patterns)

In our [50,875-scan 2026 benchmark](/en/guides/exit-ip-leak-benchmark-2026/), **10.5%** of scans (`9.5%` under Policy v3) hit at least one public DNSBL — and the breakdown across ASNs reveals three very different root causes:

1. **Dynamic residential pools inheriting prior tenants**: Taiwanese broadband ISP **HiNet (`AS3462`)** showed a **72.8%** Cloudflare Radar human traffic share, yet **35.7%** of observed scans still hit a public DNSBL because dynamically rotated consumer IPv4 pools inherit listings from earlier subscribers or infected home routers.
2. **Shared proxy & multi-tenant exit pools**: High-density shared pools (for example, FDCServers `AS30058` at **33.0%** or Cloudflare WARP / Edge `AS13335` at **19.4%** in our sample) concentrate outbound traffic from many unrelated users onto the same IPv4 addresses.
3. **Prior tenant residue on recycled VPS IPv4s**: Even on a brand-new private VPS, the IPv4 address may have been recycled from an earlier customer whose server sent spam or ran an abused service. Meanwhile, well-policed hosting ASNs in our sample stayed low (DMIT `AS906`: **0.6%**, AWS `AS16509`: **2.1%**, IT7 / BandwagonHost `AS25820`: **11.0%**).

## Step-by-Step Troubleshooting & Delisting Checklist

Check your live exit type and local leaks on [DetectRadar](/en/) first (or enter any candidate VPS or public IP directly on [IP Check](/en/ip/) to inspect its public DNSBL status without switching routes), then follow the matching checklist:

### 1. Home Broadband (`Residential` / `ISP`)
1. Confirm your router and local devices are not running unintended relays or compromised software, and ensure router remote-admin interfaces are locked down.
2. Renew your WAN lease (reboot the ONT/router or reconnect PPPoE) to obtain a fresh dynamic IPv4 address, then re-test on [DetectRadar](/en/).
3. If you have a **static** residential IP and a confirmed non-PBL listing persists, inspect the exact listing code on the respective blocklist lookup portal (`check.spamhaus.org`, `spamcop.net/bl.shtml`, `barracudacentral.org/lookups`, or `dronebl.org/lookup`) and request delisting only after verifying your local network is clean.

### 2. Mobile 4G / 5G (`Mobile` / CGNAT)
- Toggle **Airplane Mode** on for 15–30 seconds and back off to join a different carrier NAT pool, or switch to Wi-Fi when you need a dedicated non-CGNAT exit.
- Because carriers rotate CGNAT gateways across thousands of users, manual delisting requests from an end user rarely stick.

### 3. Shared VPN / Proxy Node
- Switch to another exit node or region and re-test on [DetectRadar](/en/).
- Check the inline **vs. previous** diff on the diagnosis card after switching exits, and pick a route with zero DNSBL hits and zero DNS/WebRTC/IPv6 leaks.

### 4. Self-Hosted Server / Dedicated VPS
1. **Audit the host first**: Check outbound mail queues (`mailq` / Postfix logs), running processes, and firewall rules to ensure your server is not acting as an unauthorized mail relay or abused proxy.
2. **Check listing age**: Look up your IP on the exact list reported by DetectRadar. If the listing timestamp predates your server creation, opening a ticket with your hosting provider for a clean IP swap is usually faster than appealing multiple lists individually.
3. **Request delisting after remediation**: Once the underlying issue is verified closed, submit a factual delisting request on the affected list's official portal (SpamCop auto-expires once reports stop; Spamhaus, Barracuda, and DroneBL provide self-service delisting forms).

After changing IPs or completing delisting, re-run [DetectRadar](/en/) (or `curl -sS https://detectradar.com/en/` from your server terminal) to confirm the blocklist line clears. Clean public DNSBL status confirms no active public listing was observed; it does not predict or guarantee internal scoring on third-party platforms.
