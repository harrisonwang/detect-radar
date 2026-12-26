---
guideSlug: "router-proxy-desktop-clean-mobile-leaks"
title: "Same Router Wi-Fi: Why Desktop Passes While Mobile Leaks DNS & WebRTC"
h1: "Same Router Wi-Fi: Why Your Desktop Shows No Leaks While Your Phone Leaks DNS & WebRTC"
description: "Tested on OpenWrt / ImmortalWrt transparent proxy routers and dual-stack phones: why desktop passes while mobile leaks DNS, cellular WebRTC, or shows transient post-restart mismatches."
tldr: "When desktop passes on the same router Wi-Fi while mobile flags leaks, three separate mechanisms usually overlap: desktop browser Secure DNS (DoH) masks router smart-DNS leaks; mobile cellular stays active under Wi-Fi and leaks via WebRTC; and browser HTTP/2 keep-alive reuses a direct socket after router restarts. Run a 1-minute Airplane Mode + Wi-Fi check first to isolate the cause."
summary: "Why desktop and mobile disagree on the same proxy router Wi-Fi: isolate cellular WebRTC leakage, ChinaDNS-NG smart-DNS fallback, and post-restart HTTP/2 keep-alive reuse in one minute."
category: "leak"
categoryLabel: "Leak Fix"
canonical: "/en/guides/router-proxy-desktop-clean-mobile-leaks/"
locale: "en"
order: 10
ogImage: "/og-dns-en.png"
datePublished: "2026-12-28"
dateModified: "2026-12-28"
toolHref: "/en/dns-leak-test/"
toolLabel: "Open DNS Leak Test"
relatedSlugs:
  - "fix-dns-leak"
  - "fix-webrtc-leak"
  - "fix-ipv6-leak"
faqs:
  - question: "If I change my router's default DNS from Smart to Remote DNS, will every lookup go through my proxy node?"
    answer: "No. Split-DNS engines such as ChinaDNS-NG match local allowlists first: common domestic domains in your local list still resolve directly over local DNS without touching the proxy node. Only unlisted domains that match neither your direct list nor your proxy list fall through to the default Remote DNS."
  - question: "If router port 53 is leaking DNS, why does my desktop browser on the same LAN pass cleanly?"
    answer: "Most desktop Chrome and Edge installations enable built-in Secure DNS (DoH) by default. Those lookups go over HTTPS port 443 straight through the proxy tunnel, bypassing router port 53 completely and hiding the router's DNS leak."
  - question: "How can I quickly tell whether a mobile WebRTC or IPv6 leak comes from my SIM card or my router?"
    answer: "Switch your phone to Airplane Mode, turn Wi-Fi back on to reconnect to the same router, and retest. If the WebRTC and IPv6 leaks vanish immediately, the router Wi-Fi is clean and your phone's cellular interface was leaking. If they persist under Airplane Mode, check router IPv6 advertisement and UDP proxying."
  - question: "Why does a WebRTC leak briefly appear right after saving router settings and disappear a minute later?"
    answer: "Transparent proxy plugins restart for 5–10 seconds when applying changes. A browser tab opened during that gap establishes a direct HTTP/2 keep-alive TCP connection; seconds later, new WebRTC UDP probes already exit via the proxy while the tab keeps reusing the old direct HTTP socket. Close and reopen the tab (or wait 65–75 seconds without refreshing) to retest cleanly."
---

## Why Desktop and Mobile Show Opposite Results on the Same Router Wi-Fi

When running an OpenWrt or ImmortalWrt router with a transparent proxy (such as PassWall) for every device at home, a confusing split shows up often:

- **Desktop browser**: DNS, WebRTC, and IPv6 all pass cleanly.
- **Phone on the exact same Wi-Fi**: reports both a **DNS leak** (mixing local ISP resolvers with remote DNS) and a **WebRTC leak** (sometimes alongside an **IPv6 leak**).
- Even stranger: right after editing router settings and refreshing repeatedly, a WebRTC leak pops up for a minute and then disappears on its own.

This is rarely a single bug. In side-by-side tests, it is usually **three separate network behaviors overlapping**.

## Step 1: Isolate the Source in 1 Minute (Airplane Mode + Wi-Fi Test)

Before changing router rules, run one clean isolation test:

1. Turn on **Airplane Mode** on your phone (fully disabling the cellular radio).
2. Re-enable **Wi-Fi only** and reconnect to the same router.
3. Re-run the [DNS Leak Test](/en/dns-leak-test/) and [WebRTC Leak Test](/en/webrtc-leak-test/).

| Result Under Airplane Mode + Wi-Fi | Root Cause | Where to Fix |
| --- | --- | --- |
| **WebRTC / IPv6 leaks disappear immediately** | Router Wi-Fi is clean; your phone's **4G/5G cellular interface** was leaking | See Cause 2 below (cellular handoff / browser WebRTC) |
| **WebRTC / IPv6 leaks still appear** | Router LAN is advertising unproxied **ISP IPv6** or not proxying UDP | Check router LAN IPv6 and UDP proxy settings |
| **DNS leak still appears** | Leak is inside **router port-53 DNS routing** (or phone Private DNS port 853) | See Cause 1 below (router default DNS mode) |

## Cause 1: Why Desktop Passes DNS While Mobile Leaks

When Airplane Mode + Wi-Fi still reveals your local ISP resolver alongside remote DNS, two things are usually happening at once:

### 1. Desktop Chrome/Edge Secure DNS (DoH) Hides Router Port-53 Leaks

Compare the resolver names shown on desktop vs. mobile in the [DNS Leak Test](/en/dns-leak-test/):

- Your router may be configured to use Google DNS (`8.8.8.8`), yet **desktop** shows pure Cloudflare with no ISP resolver.
- **Mobile** shows a mix of local ISP DNS, domestic public DNS, and Google.

Desktop Chrome and Edge commonly enable **Use secure DNS (DoH)** over HTTPS port 443, which rides through the proxy tunnel and never hits router port 53. Temporarily disabling browser DoH on desktop will typically reproduce the exact same router DNS leak immediately.

### 2. Router Smart / Dual-Query DNS Leaks Unlisted Domains

In PassWall (`ChinaDNS-NG`) and similar router split-DNS plugins, setting **Default DNS** to **Smart (concurrent direct + remote queries)** sends any domain not listed in either your direct list or proxy list to **both** local ISP DNS and remote DNS simultaneously.

Newly registered sites, niche APIs, and random leak-test probe subdomains (`*.leak.detectradar.com`) are never in static lists. Even if the router ultimately picks the remote answer, your local ISP resolver already received and recursed the query.

### 3. How to Fix Without Slowing Domestic Direct Traffic

1. Change **Default DNS** from `Smart` to **`Remote DNS`** while keeping `ChinaDNS-NG` split rules and `DNS Redirect` (port 53 interception) enabled.
2. Update your local domain list (`chnlist`) and IP route table (`chnroute`), and turn on scheduled updates.
3. On Android, check **Settings → Private DNS** so a domestic DoT provider on port 853 is not bypassing router port 53.

Common domestic domains still match the local list first and resolve directly without touching your proxy node; only unlisted domains fall back to Remote DNS.

## Cause 2: Why Mobile Leaks Cellular WebRTC / IPv6 While on Wi-Fi

Modern mobile OSes (HarmonyOS, many Android skins, and iOS Wi-Fi Assist) keep the SIM cellular interface alive under Wi-Fi when features like **WLAN+ / Smart Network Boost / Mobile data always active** are on. That cellular interface still holds a global carrier IPv6 (and IPv4) address.

Expand the details on the [WebRTC Leak Test](/en/webrtc-leak-test/) to distinguish two levels:

- **`host` candidate only, while IPv6 Leak Test passes**: Outbound packets are still going through your Wi-Fi proxy, but the browser engine enumerates local network interfaces without mDNS masking and exposes the idle cellular IPv6 directly to the page.
- **`srflx` candidate plus IPv6 Leak Test failure**: UDP STUN packets or dual-stack requests actually bypassed Wi-Fi and exited over cellular or unproxied broadband.

### Different Browsers on the Exact Same Phone Can Disagree

Even on the same phone and same Wi-Fi with cellular left on, modern **Chrome / Firefox / Safari** typically pass cleanly (hiding local interfaces via mDNS when camera/mic access is not granted), whereas some **vendor built-in browsers** still expose idle cellular IPv6 addresses as `host` candidates. If Chrome passes on the same phone, your router itself is not leaking.

**Fixes**:
1. For `host`-only exposure, switch to **Chrome, Firefox, or Safari** instead of the vendor built-in browser.
2. Disable **WLAN+ / Wi-Fi Assist / Smart Network Switch** in mobile network settings.
3. In Android Developer Options (if enabled), turn off **Mobile data always active**.
4. If broadband IPv6 still leaks under Airplane Mode, follow the [IPv6 Leak Fix Guide](/en/guides/fix-ipv6-leak/) to check router LAN IPv6 delegation and UDP forwarding.

## Cause 3: Why a WebRTC Leak Briefly Flashes Right After Restarting the Router

If you click **Save & Apply** on your router and immediately tap **Re-test** repeatedly in an already-open tab, you may see a temporary **reverse split**: your HTTP exit briefly shows your local ISP while WebRTC shows your proxy exit, and a minute later everything turns green again.

Here is why:

1. Applying router changes restarts the proxy service for **5–10 seconds**.
2. A request sent during that gap opens a **direct HTTP/2 Keep-Alive TCP socket** over your local ISP.
3. Seconds later the proxy recovers, so fresh WebRTC UDP probes route through your proxy node, while the browser **reuses the existing direct TCP socket** for HTTP API calls.
4. HTTP/2 Keep-Alive stays open for roughly **60–65 seconds**. Refreshing every 15 seconds keeps resetting the idle timer on that stale direct socket.

### How to Retest Cleanly After Switching Nodes or Restarting a Router

- **Fastest**: Wait 5–10 seconds for the router restart to finish, then **close and reopen the tab** (or open a fresh private tab) so the browser establishes a brand-new TCP connection.
- **Without closing the tab**: Stop clicking refresh and **wait 65–75 seconds** for the old Keep-Alive socket to expire before retesting.

If a leak persists across fresh tabs, continue with the [WebRTC Leak Fix Guide](/en/guides/fix-webrtc-leak/) and [DNS Leak Fix Guide](/en/guides/fix-dns-leak/).
