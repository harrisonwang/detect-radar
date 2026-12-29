---
guideSlug: "fix-ipv6-leak"
title: "How to Fix IPv6 Leaks on VPNs & Proxy Clients"
h1: "How to Fix IPv6 Leaks on VPNs, Clash, Surge & Browsers"
description: "Why IPv6 bypasses IPv4-only VPNs and proxies, how dual-stack probing works without WebRTC, and exact fixes for Clash Verge, Surge, Shadowrocket, and v2rayN."
tldr: "IPv6 leaks happen when your ISP provides native IPv6 while your VPN or proxy only tunnels IPv4, since modern browsers prefer IPv6 by default (Happy Eyeballs). Fix them by enabling full dual-stack proxying or disabling IPv6 bypass in your client."
summary: "Why dual-stack sites expose your real ISP IPv6 behind an IPv4 proxy, how to interpret WARP/split verdicts, and exact fixes by client."
category: "leak"
categoryLabel: "Leak Fix"
canonical: "/en/guides/fix-ipv6-leak/"
locale: "en"
order: 8
ogImage: "/og-ipv6-en.png"
datePublished: "2026-12-06"
dateModified: "2026-12-29"
toolHref: "/en/ipv6-leak-test/"
toolLabel: "Open IPv6 Leak Test"
relatedSlugs:
  - "router-proxy-desktop-clean-mobile-leaks"
  - "fix-webrtc-leak"
  - "multiple-exit-ips-split-routing"
faqs:
  - question: "Can an IPv6 leak still happen if WebRTC is completely disabled in my browser?"
    answer: "Yes. DetectRadar does not rely on WebRTC for IPv6 leak detection; it probes dedicated IPv4-only (4.detectradar.com) and IPv6-only (6.detectradar.com) endpoints in parallel. If your OS routes IPv6 directly over your ISP outside your VPN or proxy, the bypass is caught even with WebRTC disabled."
  - question: "Does having different IPv4 and IPv6 addresses always mean an IPv6 leak?"
    answer: "No. Same-region direct dual-stack connections and datacenter or Cloudflare WARP split routing do not expose your local ISP and are marked No leak. DetectRadar flags a leak only when IPv6 bypasses your proxy via a cross-region or mismatched local access ISP."
  - question: "If my proxy node only supports IPv4, should I disable IPv6 system-wide or block IPv6 bypass in the client?"
    answer: "Prefer blocking IPv6 bypass inside your VPN or proxy client (such as Clash TUN with ipv6: false or disabling IPv6 routing in Shadowrocket). That stops apps from leaking over ISP IPv6 without breaking normal local dual-stack networking when the proxy is off."
  - question: "What does the asymmetric MTU notice between IPv4 and IPv6 mean?"
    answer: "VPN and proxy tunnels add encapsulation overhead that typically lowers estimated MTU below 1492, while direct ISP links usually stay at 1492 or 1500. A large gap between IPv4 and IPv6 MTU corroborates that the two stacks are taking different network paths."
---

## Why IPv6 Leaks Happen Behind a Working Proxy

Most home broadband and mobile carriers now assign native global IPv6 alongside IPv4. Modern operating systems and browsers implement **Happy Eyeballs (RFC 8305)**, which prefers IPv6 whenever a website publishes an `AAAA` record.

If your VPN or proxy client only captures IPv4 (or your remote server lacks IPv6 outbound connectivity and your client falls back to `DIRECT`), IPv4-only sites see your proxy exit while dual-stack sites connect straight through your local ISP's IPv6 address.

## How DetectRadar Tests IPv6 (Without WebRTC)

Many online tools rely on browser WebRTC ICE candidates to guess IPv6 exposure, which breaks whenever WebRTC is disabled. The [IPv6 Leak Test](/en/ipv6-leak-test/) instead probes two dedicated single-stack endpoints in parallel:

- **IPv4-only probe**: `4.detectradar.com`
- **IPv6-only probe**: `6.detectradar.com`

Verdicts distinguish genuine ISP bypass from harmless setups:

- **Leak detected**: IPv6 routes directly via a cross-region access ISP, or IPv4 exits through a datacenter/proxy while IPv6 bypasses through your local ISP on a different ASN.
- **No leak**: IPv4-only connectivity, IPv6-only connectivity, same-region direct dual-stack, or datacenter/Cloudflare WARP split routing where IPv6 does not expose your local access ISP.
- **MTU corroboration**: When both stacks report uncapped TCP MSS estimates and one side drops below `1492` while the other stays at or above `1492` (difference ≥ 20 bytes), DetectRadar highlights the asymmetric tunnel encapsulation as extra proof that IPv4 and IPv6 took different paths.

Across our [22,909-scan 2026 benchmark](/en/guides/exit-ip-leak-benchmark-2026/), **4.6%** of all scans triggered an active IPv6 bypass leak, and on some mixed proxy setups the rate exceeded 30%.

## Fixes by Proxy Client & Operating System

You have two reliable strategies: **(A) tunnel both IPv4 and IPv6 through a dual-stack node**, or **(B) block/disable IPv6 bypass** when your proxy node only supports IPv4.

| Client / Platform | If Your Node Is IPv4-Only (Stop Bypass) | If Your Node Supports Dual-Stack IPv6 |
| --- | --- | --- |
| **Clash Verge / Mihomo** | Set `ipv6: false` in core config and enable **TUN mode** (`auto-route: true`) so local IPv6 cannot escape outside the tunnel | Set `ipv6: true`, enable TUN with IPv6 stack support, and verify the active node carries IPv6 outbound |
| **Surge / Stash** | Set `ipv6 = false` under `[General]` (Surge) or disable IPv6 in settings, and enable Enhanced Mode / VIF | Enable `ipv6 = true` and `ipv6-vif = auto` (Surge) so VIF captures both stacks on the same policy group |
| **Shadowrocket (iOS)** | Disable **Settings → IPv6**, then toggle Airplane Mode or reconnect Wi-Fi to drop stale carrier IPv6 connections | Enable IPv6 only when your selected node and rules explicitly proxy IPv6 |
| **v2rayN (Windows)** | Enable **TUN mode** and leave IPv6 routing disabled / block outbound IPv6 in routing rules when using IPv4-only nodes | Enable IPv6 in TUN settings and confirm `domainStrategy` does not force direct IPv6 |
| **WireGuard / OpenVPN** | Add `::/0` to `AllowedIPs` (WireGuard) or block outside-tunnel IPv6 via kill-switch so OS IPv6 cannot bypass | Route both `0.0.0.0/0` and `::/0` through a dual-stack VPN endpoint |

### Quick Terminal Verification

Desktop browsers and terminal CLIs can behave differently on IPv6. Verify your shell directly:

```bash
curl -s "https://4.detectradar.com/?lang=en"
curl -s "https://6.detectradar.com/?lang=en"
```

If `4.detectradar.com` shows your proxy exit while `6.detectradar.com` prints your local carrier, your terminal is leaking IPv6 (see [Fix Claude Code & Codex Proxy Routing](/en/guides/ai-terminal-exit-mismatch/) for shell and TUN settings).

## Verify Your Fix

Return to the [IPv6 Leak Test](/en/ipv6-leak-test/) and re-run. The page stores your previous run locally so you can verify that the verdict flips from **Leak detected** to **No leak** (either IPv4-only or aligned dual-stack).

If a re-test on mobile (especially iPhone cellular) or macOS still reports a leak right after turning IPv6 off, an existing native IPv6 socket or cached browser connection is usually still open: **toggle your proxy off and on again, toggle Airplane Mode (or reconnect Wi-Fi) on mobile, and fully restart the browser** before re-testing.
