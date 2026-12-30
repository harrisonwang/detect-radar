---
guideSlug: "fix-webrtc-leak"
title: "How to Fix WebRTC Leaks (Chrome, Firefox, VPN)"
h1: "How to Fix WebRTC Leaks on Chrome, Firefox, Brave, VPNs & Proxy Clients"
description: "16.8% of proxy scans leak real IPs via WebRTC UDP. Fix Chrome, Firefox, Brave, Edge, VPNs, and Clash/Surge while keeping voice calls working."
tldr: "WebRTC leaks happen when browsers send UDP STUN packets outside your VPN or proxy. Fix them by routing UDP through your VPN or TUN client (keeps calls working), or by disabling non-proxied UDP in the browser."
summary: "Why 16.8% of proxy tests leak WebRTC IPs, how to keep voice calls working via TUN/UDP relay, and exact browser fixes for Chrome, Firefox, Brave, Edge, and Safari."
category: "leak"
categoryLabel: "Leak Fix"
canonical: "/en/guides/fix-webrtc-leak/"
locale: "en"
order: 4
ogImage: "/og-webrtc-en.png"
datePublished: "2026-12-02"
dateModified: "2026-12-30"
toolHref: "/en/webrtc-leak-test/"
toolLabel: "Open WebRTC Leak Test"
relatedSlugs:
  - "router-proxy-desktop-clean-mobile-leaks"
  - "fix-ipv6-leak"
  - "fix-dns-leak"
faqs:
  - question: "Will fixing a WebRTC leak break Google Meet, Zoom, or Discord calls?"
    answer: "Not if you fix it at the VPN or proxy client layer by enabling TUN mode and UDP relay so STUN and media packets share your exit tunnel. Completely disabling WebRTC (such as Firefox's media.peerconnection.enabled = false) or disabling non-proxied UDP over an HTTP-only proxy without UDP relay will block browser P2P calls."
  - question: "Is a .local address in a WebRTC test an IP leak?"
    answer: "No. Modern Chrome, Edge, Firefox, and Safari replace private LAN IPv4 addresses with random mDNS hostnames ending in .local so websites cannot read your internal network address. DetectRadar treats mDNS-masked candidates as No leak."
  - question: "Why does WebRTC still expose my real IP when my browser proxy is active?"
    answer: "Standard HTTP/HTTPS browser proxies handle web requests over TCP, while WebRTC probes STUN servers over UDP. Unless the browser blocks non-proxied UDP or a system-level VPN or TUN client captures UDP traffic, those STUN packets go straight through your local ISP."
  - question: "Why does another WebRTC test show my local ISP IP under split-tunnel routing while DetectRadar reports No leak?"
    answer: "The two tests query different STUN servers. DetectRadar uses its own same-domain STUN server (stun:detectradar.com:3478) to verify whether WebRTC UDP escapes your proxy when visiting global services. Some third-party testers embed domestic/regional STUN servers alongside global ones, so split-tunnel rules that route local destinations directly will intentionally send those STUN packets over your local ISP. That does not mean your global UDP proxy is broken; if you want to prevent any webpage from probing a direct-routed regional STUN server, switch to full-tunnel routing or set your browser WebRTC policy to disable non-proxied UDP."
---

## How WebRTC UDP Leaks and Reverse Split-Tunneling Happen

Before starting browser audio or video, WebRTC sends UDP probes to a STUN server to gather reachable IP addresses (ICE candidates). Because HTTP proxies do not carry UDP, those packets often escape over your local ISP even while web traffic stays inside your proxy. You can check whether your browser currently exposes a mismatched public address on the [WebRTC Leak Test](/en/webrtc-leak-test/).

In our [22,909-scan 2026 benchmark](/en/guides/exit-ip-leak-benchmark-2026/), **16.8%** of scans (`14.8%` in Policy v3) exposed a mismatched public WebRTC IP, including **21.5%** on AWS (`AS16509`), **18.7%** on DMIT (`AS906`), and **33.5%** on Oracle Cloud (`AS31898`). These leaks are usually caused by local client UDP routing, not by the server provider.

DetectRadar runs a same-domain UDP STUN server (`stun:detectradar.com:3478`) and compares gathered public candidates against your HTTP exit IP:

- **Standard leak**: Your web page exits via a VPN or proxy, while WebRTC UDP escapes through your local ISP and reveals your real public IP.
- **Reverse split-tunnel**: Your web page connects directly via your local ISP, while WebRTC UDP exits through a proxy or datacenter node.
- **No leak**: Matching public IP, mDNS-masked hostnames (`*.local`), or disabled WebRTC. On the dedicated [WebRTC Leak Test](/en/webrtc-leak-test/) page, LAN-only private candidates also pass as **No leak** (the home overview marks them for review).

## Choose Browser Fix vs. Client Fix

| Your Setup | Best Fix | Voice & Video Calls |
| --- | --- | --- |
| **Mobile (iOS / Android Chrome / In-app WebView)** | Extensions & Chrome flags are unavailable; enable **TUN + node UDP relay** in your proxy/VPN app ([Mobile guide](#mobile-webrtc)) | Keep working normally |
| **Desktop full VPN or TUN proxy client** | Route UDP through the tunnel (TUN + UDP relay / kill-switch) | Keep working normally |
| **Desktop browser HTTP / SOCKS proxy only** | Set browser WebRTC policy to `disable_non_proxied_udp` | Works over SOCKS5 UDP/TCP relay; may fail on HTTP-only proxies |
| **No browser calls needed (Firefox)** | Set `media.peerconnection.enabled = false` in `about:config` | Disabled completely |

## VPN & Proxy Client Fixes (Keep Calls Working)

Capturing UDP on the same tunnel fixes WebRTC leaks across every browser and app without breaking calls:

| Client | What to Check | Recommended Change |
| --- | --- | --- |
| **WireGuard / OpenVPN / VPN Apps** | Split-tunneling & kill-switch | Make sure your browser is not excluded from the tunnel, route UDP through the VPN (full tunnel), and enable the kill-switch so STUN cannot fall back to Wi-Fi or cellular |
| **Clash Verge / Mihomo** | TUN & `udp: true` | System HTTP proxy does not capture UDP; enable **TUN mode** and confirm the node has `udp: true` (nodes missing it can still leak or drop UDP) |
| **Surge / Stash** | Enhanced Mode & `udp-relay` | Enable Enhanced Mode (VIF/TUN), set `udp-relay=true` on the node, and keep STUN (`UDP 3478`) and HTTPS on the same exit |
| **Shadowrocket (iOS)** | Global & node UDP | Enable **Settings → UDP** plus **UDP Forwarding** on the active node, and keep UDP 3478 aligned with web rules |
| **v2rayNG / Clash Meta / FlClash / sing-box (Android)** | VPN/TUN & per-app bypass | Confirm system VPN/TUN mode is active with node **UDP forwarding (`udp: true`)**, and check that your browser and in-app WebView host apps (such as X or Telegram) are not in per-app bypass lists |
| **v2rayN (Windows)** | System proxy vs. TUN | Enable **TUN mode** and verify the outbound supports UDP relay |

After enabling TUN mode and UDP relay, re-run the [WebRTC Leak Test](/en/webrtc-leak-test/) to compare before and after inline. If you only use an HTTP/SOCKS browser proxy without TUN, apply the browser-level settings below.

## Browser-Level Fixes

### 1. Chrome & Edge (Desktop)

Modern Chrome and Edge already mask local LAN IPs via mDNS (`*.local`), but public candidates can still leak if UDP bypasses your proxy:

- **Extension or managed policy**: Install Google's official **WebRTC Network Limiter** extension and choose **Disable non-proxied UDP**, or set the Chrome Enterprise policy `WebRtcIPHandling` to `disable_non_proxied_udp`. Over HTTP-only proxies without UDP relay, disabling non-proxied UDP can prevent browser voice and video calls from connecting.
- **Launch flag (isolated profiles or automation, no extension needed)**: Start Chrome or Edge with the built-in policy flag:

```bash
# macOS
open -na "Google Chrome" --args --force-webrtc-ip-handling-policy=disable_non_proxied_udp

# Linux / Windows (pass the same flag to chrome / msedge)
google-chrome --force-webrtc-ip-handling-policy=disable_non_proxied_udp
```

### 2. Brave

Brave has a built-in setting for this:

1. Open **Settings → Privacy and security → WebRTC IP handling policy**.
2. Select **Disable non-proxied UDP**.

### 3. Firefox

1. Open `about:config` and accept the warning.
2. **Disable WebRTC completely** (no browser calls): set `media.peerconnection.enabled` to `false`.
3. **Keep calls working behind a browser proxy**: leave `media.peerconnection.enabled` on `true` and set `media.peerconnection.ice.proxy_only_if_behind_proxy` to `true` (or `media.peerconnection.ice.proxy_only` to `true` to force proxy-only ICE unconditionally). These preferences apply only when Firefox itself is configured with a proxy. If you rely on a system-wide VPN or TUN client, apply the client settings above as well.

<span id="mobile-webrtc" class="block scroll-mt-20" aria-hidden="true"></span>

### 4. Safari (macOS / iOS) & Mobile Browsers

- **Safari (macOS / iOS)**: Restricts ICE candidates heavily until camera or microphone permission is granted. When iOS still leaks a public WebRTC IP, the cause is usually UDP routing or split-tunnel rules in the VPN or proxy app.
- **Android (Chrome / Firefox)**: Mobile Chrome has neither a native WebRTC switch nor extension support, which is why the exact same exit can pass on desktop Chrome (via an extension or launch flag) while still leaking on Android Chrome. Fix UDP at the VPN/TUN client layer above (and verify server-side UDP); to isolate whether the issue is mobile Chrome vs. server UDP, you can compare against **Android Firefox** with `media.peerconnection.enabled = false`.
- **In-app browsers / WebViews (X, WeChat, Telegram)**: In-app WebViews cannot install extensions or change browser WebRTC flags, so desktop browser fixes do not apply inside them. Open the page in system Chrome or Safari from the top-right menu to retest, or fix UDP at the VPN/TUN client layer above, then toggle Airplane Mode once or force-quit and reopen the app so stale connections clear.

<span id="reverse-split" class="block scroll-mt-20" aria-hidden="true"></span>

## How to Fix Reverse Split-Tunneling (Direct Page, Proxied WebRTC)

When DetectRadar reports that your page connected directly while WebRTC exited through a proxy or datacenter node, your web traffic (or native IPv6) matched a direct rule while your proxy client still tunneled WebRTC UDP (`UDP 3478`). Instead of repeatedly toggling forward-leak UDP settings, align both sides based on what you actually want:

- **To route everything through the proxy**: Include your browser and target domain (including dual-stack IPv6) in the same proxy rule, or switch briefly to full-tunnel/global mode and re-test.
- **To connect fully direct**: Turn off the proxy client (or set both TCP and UDP for the browser/domain to Direct), then refresh and re-test.

## Still Leaking After Changing Settings?

1. **Node missing UDP relay or VPS firewall blocking UDP**: Even with TUN enabled, if your node config lacks `udp: true` / `udp-relay` or your server firewall (for example, Oracle Cloud security lists or host `iptables`) drops inbound/outbound UDP, STUN probes can escape outside the tunnel.
2. **Browser background processes still running**: On Windows and macOS, `--force-webrtc-ip-handling-policy` only takes effect after closing every background Chrome/Edge process and relaunching cleanly.
3. **Mobile in-app WebViews or split-tunnel rules bypassing UDP 3478**: Check Shadowrocket/Stash (iOS) or v2rayNG/FlClash (Android) routing rules and per-app bypass lists so browser and host-app UDP stays inside the tunnel. If an in-app WebView still reports a leak after changing settings, open the test in system Chrome or Safari and toggle Airplane Mode once (or restart the app) to drop cached sockets.
4. **Exposed candidate is an IPv6 address**: If the leaked public candidate is your native IPv6 address, also check dual-stack routing in the [IPv6 Leak Fix Guide](/en/guides/fix-ipv6-leak/).

## Verify Your Fix

Re-run the [WebRTC Leak Test](/en/webrtc-leak-test/) in the same browser to see an inline before/after comparison. If an extra IPv6 address appears among your public candidates, check dual-stack routing on the [IPv6 Leak Test](/en/ipv6-leak-test/). You can also verify recursive resolvers on the [DNS Leak Test](/en/dns-leak-test/).
