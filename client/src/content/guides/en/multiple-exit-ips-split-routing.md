---
guideSlug: "multiple-exit-ips-split-routing"
title: "Why Proxies Show Multiple Country Exit IPs"
h1: "Why Proxy Tests Show Multiple Country Exit IPs"
description: "Why one proxy node shows multiple countries or your home ISP IP: rule-based split routing, server-side unlock relays, Anycast DNS, and IPv6 bypass."
tldr: "Seeing several countries or your home ISP on one proxy usually comes from rule-based split routing, server-side unlock relays, Anycast DNS locations, or an IPv6 dual-stack bypass."
summary: "Understand why selecting one proxy node can produce two or three countries (or your local ISP IP) across different websites."
category: "routing"
categoryLabel: "Split Routing"
canonical: "/en/guides/multiple-exit-ips-split-routing/"
locale: "en"
order: 5
ogImage: "/og-split-en.png"
datePublished: "2026-12-02"
dateModified: "2026-12-29"
toolHref: "/en/split-routing-test/"
toolLabel: "Open Split Routing Test"
relatedSlugs:
  - "ai-terminal-exit-mismatch"
  - "fix-webrtc-leak"
---

## Four Reasons One Proxy Shows Multiple Countries

Selecting a Japan node yet seeing Singapore, US, Japan, or even your home ISP across different websites almost always comes down to four mechanisms:

### 1. Rule-Based Split Routing (Rule Mode)

This is the most common, and usually intentional, setup. Your client routes each domain by rule:

- Domestic/local services → `DIRECT` via your local ISP;
- Dedicated policy groups (Claude, ChatGPT, Wise, etc.) → pinned to a US or Singapore node;
- Fallback traffic (`MATCH` / `FINAL`) → routed through your manually selected Japan node.

When a checker domain matches a `DIRECT` rule, you see your local ISP IP even while the proxy is active.

### 2. Server-Side Unlock Relays or Load Balancing

Some proxy providers transparently forward specific domains (AI APIs, streaming platforms, or X) from your entry server to a second exit server in another country.

**Quick test**: Temporarily switch your client to **Global mode** and re-test. If different sites still show different countries under Global mode, the split is happening server-side rather than in your local rules.

### 3. Confusing Anycast DNS Location With Exit IP

Sometimes the extra country is your DNS resolver rather than your HTTP exit. For example, you might exit in Japan while resolving via Cloudflare (Anycast routed to Singapore) or Google Public DNS (often geolocated to the US).

Cross-region public DNS resolvers (Cloudflare, Google, Quad9, NextDNS, AdGuard, etc.) are **not a DNS leak**. Only queries hitting your local access-network ISP resolver count as a leak; verify on the [DNS Leak Test](/en/dns-leak-test/).

### 4. IPv4 Proxied While IPv6 Bypasses Direct

When your ISP or carrier assigns native IPv6 while your proxy tunnels IPv4 only:

- IPv4-only sites see your proxy IP;
- Dual-stack sites prefer IPv6 and see your local ISP's native IPv6 address.

Check both stacks concurrently on the [IPv6 Leak Test](/en/ipv6-leak-test/).

## How to Verify Your Routing

1. Run the [Split Routing Test](/en/split-routing-test/) to probe 34 endpoints across AI, social, payment, dev, crypto, prediction, community, and domestic categories in a single fork diagram.
2. If you also run Claude Code, Codex, or Antigravity in the terminal, click **Check Terminal & AI** to attach your terminal exit, local proxy mode (`TUN · Fake-IP`, `CLI direct`, etc.), and AI tool/API reachability directly onto the same diagram.
3. After updating subscriptions or editing routing rules, re-run the test — the page automatically compares against your previous local snapshot in the browser to highlight any exit changes.
4. If a proxied site falls back to your local IP, follow up with the [DNS Leak Test](/en/dns-leak-test/) and [IPv6 Leak Test](/en/ipv6-leak-test/), or check the [Claude Code & AI CLI proxy guide](/en/guides/ai-terminal-exit-mismatch/) when only terminal tools diverge.
