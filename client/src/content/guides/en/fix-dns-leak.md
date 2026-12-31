---
guideSlug: "fix-dns-leak"
title: "How to Fix DNS Leaks on VPNs, Clash & Browsers"
h1: "What Is a DNS Leak and How to Fix It on Clash, Surge, v2rayN & Browsers"
description: "Why 34.6% of DNS tests leak local ISP resolvers, why Cloudflare/Google Anycast DNS is not a leak, and exact fixes for Clash Verge, Surge, Shadowrocket, and Chrome."
tldr: "A DNS leak occurs when your web traffic exits through a proxy while domain lookups still hit your local ISP's recursive DNS servers. Enable Fake-IP or remote proxy DNS in your client. Public Anycast resolvers like Cloudflare or Google are not treated as leaks on DetectRadar."
summary: "Separate real ISP DNS leaks from public Anycast DNS false alarms, and fix recursive resolver bypass across major proxy clients and browsers."
category: "leak"
categoryLabel: "Leak Fix"
canonical: "/en/guides/fix-dns-leak/"
locale: "en"
order: 9
ogImage: "/og-dns-en.png"
datePublished: "2026-12-06"
dateModified: "2026-12-31"
toolHref: "/en/dns-leak-test/"
toolLabel: "Open DNS Leak Test"
relatedSlugs:
  - "router-proxy-desktop-clean-mobile-leaks"
  - "fix-ipv6-leak"
  - "multiple-exit-ips-split-routing"
faqs:
  - question: "Is seeing Cloudflare (1.1.1.1) or Google (8.8.8.8) in a different country a DNS leak?"
    answer: "No. Global Anycast public DNS providers route to nearby hubs regardless of your HTTP exit country. DetectRadar only flags a leak when a local access ISP resolver handles the query or when a public resolver forwards an EDNS Client Subnet (ECS) prefix belonging to your local ISP."
  - question: "Why does switching Clash or Mihomo to Fake-IP stop most DNS leaks immediately?"
    answer: "Fake-IP hands the browser a synthetic address in 198.18.0.0/15 locally instead of resolving the real domain over your ISP's DNS. The proxy core then sends the original hostname through the tunnel so the remote node resolves it."
  - question: "Why do retests alternate between No leak and Leak detected after I change settings?"
    answer: "Intermittent flapping usually happens when Windows SMHNR races DNS queries over a physical adapter, a local ISP resolver remains in your fallback DNS list, or router smart-DNS rules send unlisted random probe subdomains to your local carrier. Use Fake-IP or route unmatched domains through remote DNS."
  - question: "Why does the DNS leak warning persist inside X or WeChat in-app browsers on mobile?"
    answer: "In-app WebViews often reuse cached sockets and OS DNS entries after you update proxy rules, and host apps can be excluded in per-app bypass lists. Open the test in system Chrome or Safari, confirm the app is not bypassed, and toggle Airplane Mode once or restart the app before retesting."
---

## Real DNS Leak vs. Public Anycast DNS False Alarms

Every time your browser opens a domain, a recursive DNS resolver translates the hostname into an IP address. The [DNS Leak Test](/en/dns-leak-test/) runs a self-hosted authoritative nameserver (`*.leak.detectradar.com`) with DNSTap logging to capture the exact recursive resolver IPs querying our domain for your session.

In our [50,875-scan 2026 benchmark](/en/guides/exit-ip-leak-benchmark-2026/), **34.6% of completed DNS runs** (`15,133 / 43,755`) exposed a real local ISP resolver, making DNS the most common network-layer leak.

One common false alarm: **seeing Cloudflare (`1.1.1.1`), Google (`8.8.8.8`), Quad9, NextDNS, AdGuard, AliDNS, or DNSPod in a different country is not a DNS leak**:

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
| **Shadowrocket (iOS)** | Confirm unmatched traffic routes via proxy (not Direct) when Global Routing is set to Config; under **Settings → DNS** (or your profile), use encrypted remote DoH/DoT or Fake-IP and keep local ISP / `system` DNS out of the default resolver group; reconnect or toggle Airplane Mode once after editing. |
| **v2rayNG / Clash Meta / FlClash / sing-box (Android)** | In **v2rayNG**, enable **FakeDNS** in settings and route remote DNS through the proxy so unlisted domains do not exit via your local carrier under bypass-LAN/CN rules; in **Clash Meta / FlClash / sing-box**, enable VPN/TUN + **Fake-IP**, keep local ISP DNS out of default groups, verify browsers/host apps are not bypassed, and check **Android Settings → Private DNS** for conflicts. |
| **v2rayN (Windows)** | Enable **TUN mode**, configure `fakedns` or remote DoH in Core DNS settings, and ensure domestic ISP DNS is restricted strictly to `geosite:cn` / domestic rules. |
| **Chrome / Edge / Firefox** | Open browser **Privacy & Security → Use secure DNS**: either disable browser-level DoH when your proxy client handles encrypted DNS via TUN/Fake-IP, or explicitly choose a global public DoH provider rather than "With your current service provider". |

<span id="mixed-dns" class="block scroll-mt-20" aria-hidden="true"></span>

## Why Are Both Public DNS (Google / Cloudflare) and My Local ISP Showing Up?

If your test list shows **Google** or **Cloudflare** alongside your **local ISP** (such as China Mobile or China Telecom), it is not a false alarm. Whenever a client queries multiple DNS servers in parallel or sends unlisted probe domains to your local carrier, our authoritative nameserver observes both resolvers and flags the local ISP lookup as a leak.

Close that gap in 3 quick checks:

1. **Remove local ISP / `system` DNS from default groups**: Keep your carrier DNS scoped strictly to explicit domestic direct rules, never in the default or secondary resolver pool.
2. **Route unmatched domains through your proxy**: Under split-routing rules, verify the catch-all rule (`FINAL` / `MATCH`) routes via your proxy instead of Direct, or switch on **Fake-IP** so remote resolution happens on the exit node.
3. **Reset cached connections**: Reconnect your tunnel after saving changes; on mobile, toggle Airplane Mode once or restart the browser before re-testing.

## What About ECS (EDNS Client Subnet) Leaks?

Some public recursive resolvers that support RFC 7871 (such as Google, AliDNS, or DNSPod) attach a truncated client subnet (`ECS`) when querying authoritative nameservers. Even when the resolver IP itself belongs to a public DNS provider, if the attached **ECS subnet belongs to your local access ISP** while your HTTP exit is abroad, DetectRadar flags it as a suspected DNS leak because the query originated from your local network before reaching the tunnel.

The fix is the same: route non-domestic DNS lookups through your proxy tunnel (via TUN + Fake-IP or proxy-routed remote DNS) instead of querying public DNS directly over your local connection.

## Still Seeing a Leak After Changing Settings?

1. **Browser Secure DNS bypassing TUN**: On Windows, Chrome or Edge can still hit a local ISP DoH endpoint even with TUN enabled unless browser Secure DNS is disabled or routed through the tunnel.
2. **Intermittent flapping from rule fallback, smart DNS, or Windows SMHNR**: If retests alternate between *No leak* and *Suspected leak*, check whether router smart-DNS / proxy split rules are sending unlisted random probe subdomains to your local ISP resolver, whether a local ISP server remains in `nameserver` / `fallback`, or whether Windows SMHNR is racing queries over your physical adapter. Prefer Fake-IP or route unmatched domains through remote proxy DNS.
3. **Mobile in-app browsers (WebView) & Private DNS**: In-app WebViews (such as X, WeChat, or Telegram) follow the OS VPN stack and often keep stale connections or DNS cache after you change settings. Open the test in system Chrome or Safari via the top-right menu to re-verify, confirm the host app is not excluded in per-app bypass lists, and check that Android Private DNS is not overriding your tunnel DNS.
4. **Stale DNS cache & connections**: After editing rules, reconnect the proxy tunnel. On desktop, flush the OS DNS cache (`ipconfig /flushdns` on Windows) and test in a fresh tab; on mobile, toggle Airplane Mode once or force-quit and reopen the app before retesting.

## Verify Your Changes

Re-run the [DNS Leak Test](/en/dns-leak-test/) in the same browser. DetectRadar keeps your previous run locally and diffs which resolvers disappeared. Once your local access ISP is gone from the list, the verdict moves to **No leak**.
