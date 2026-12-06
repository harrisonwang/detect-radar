---
guideSlug: "fix-dns-leak"
title: "How to Fix DNS Leaks on VPNs, Clash & Browsers"
h1: "What Is a DNS Leak and How to Fix It on Clash, Surge, v2rayN & Browsers"
description: "Why 38% of DNS tests leak local ISP resolvers, why Cloudflare/Google Anycast DNS is not a leak, and exact fixes for Clash Verge, Surge, Shadowrocket, and Chrome."
tldr: "A DNS leak occurs when your web traffic exits through a proxy while domain lookups still hit your local ISP's recursive DNS servers. Enable Fake-IP or remote proxy DNS in your client — and do not panic over public Anycast DNS like Cloudflare or Google, which DetectRadar does not mislabel as leaks."
summary: "Separate real ISP DNS leaks from public Anycast DNS false alarms, and fix recursive resolver bypass across major proxy clients and browsers."
category: "leak"
categoryLabel: "Leak Fix"
canonical: "/en/guides/fix-dns-leak/"
locale: "en"
order: 9
ogImage: "/og-dns-en.png"
datePublished: "2026-12-06"
dateModified: "2026-12-06"
toolHref: "/en/dns-leak-test/"
toolLabel: "Open DNS Leak Test"
relatedSlugs:
  - "fix-ipv6-leak"
  - "multiple-exit-ips-split-routing"
---

## Real DNS Leak vs. Public Anycast DNS False Alarms

Every time your browser opens a domain, a recursive DNS resolver translates the hostname into an IP address. The [DNS Leak Test](/en/dns-leak-test/) runs a self-hosted authoritative nameserver (`*.leak.detectradar.com`) with DNSTap logging to capture the exact recursive resolver IPs querying our domain for your session.

In our [22,909-scan 2026 benchmark](/en/guides/exit-ip-leak-benchmark-2026/), **38.0% of completed DNS runs** (`6,743 / 17,730`) exposed a real local ISP resolver — making DNS leaks the single most common network-layer leak.

Crucially, **seeing Cloudflare (`1.1.1.1`), Google (`8.8.8.8`), Quad9, NextDNS, AdGuard, AliDNS, or DNSPod in a different country is not a DNS leak**:

- **Leak detected**: Your HTTP exit is in another region or behind a datacenter/proxy, yet one or more observed resolvers belong to your **local access-network ISP** (for example, your home broadband or mobile carrier).
- **No leak**: Queries resolve through your proxy exit's remote DNS, a matching-region network, or a recognized global **public DNS** provider (Anycast resolvers frequently route to a nearby hub like Singapore, Tokyo, or the US regardless of your HTTP exit).

## Why DNS Queries Escape Your Proxy

Four setup issues cause nearly all genuine DNS leaks:

1. **System HTTP proxy without remote DNS**: Browser requests use an HTTP proxy, while local OS stub resolvers still send UDP port 53 queries directly to your router/ISP.
2. **Redir-Host / local `nameserver` fallback**: In Clash / Mihomo or v2rayN, resolving domain rules locally via ISP DNS before deciding whether to proxy the IP exposes every queried hostname to your ISP.
3. **Browser Secure DNS (DoH) pointing to a local resolver**: Chrome, Edge, or Firefox with DoH enabled can bypass system/TUN DNS interception and talk directly to a configured DoH endpoint.
4. **Windows Smart Multi-Homed Name Resolution (SMHNR)**: Windows may race DNS queries across all active network adapters simultaneously, letting your physical Wi-Fi/Ethernet ISP DNS answer before the VPN tunnel.

## Fixes by Client & Browser

| Client / Platform | Recommended Fix |
| --- | --- |
| **Clash Verge / Mihomo** | Enable **TUN mode** + **`enhanced-mode: fake-ip`** (so the browser receives a synthetic Fake-IP and real DNS resolution happens remotely on the proxy node). If using `redir-host`, set `respect-rules: true` and use `proxy-server-nameserver` + encrypted `nameserver-policy` rather than local ISP UDP DNS. |
| **Surge / Stash** | Enable **Enhanced Mode (VIF)**, keep Fake-IP active, and avoid adding your local carrier's IP to `dns-server` unless scoped explicitly to domestic domains. |
| **Shadowrocket (iOS)** | Use encrypted remote DNS (DoH/DoT) under **Settings → DNS** and confirm proxy rules do not force `leak` or overseas domains through local ISP DNS. |
| **v2rayN (Windows)** | Enable **TUN mode**, configure `fakedns` or remote DoH in Core DNS settings, and ensure domestic ISP DNS is restricted strictly to `geosite:cn` / domestic rules. |
| **Chrome / Edge / Firefox** | Open browser **Privacy & Security → Use secure DNS**: either disable browser-level DoH when your proxy client handles encrypted DNS via TUN/Fake-IP, or explicitly choose a global public DoH provider rather than "With your current service provider". |

## Verify Your Changes

Re-run the [DNS Leak Test](/en/dns-leak-test/) in the same browser. DetectRadar keeps your previous run locally and diffs which resolvers disappeared — once your local access ISP no longer appears in the resolver list, the verdict moves to **No leak**.
