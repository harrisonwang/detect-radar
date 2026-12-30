---
title: "Privacy Policy"
h1: "Privacy Policy"
description: "DetectRadar Privacy Policy explaining diagnostic telemetry, local Canvas hashing, IndexedDB test history, optional feedback handling, and data deletion emails."
canonical: "/en/privacy/"
locale: "en"
pageType: "static"
dateModified: "2026-12-30"
---

## Diagnostic Data

We process your exit IP, browser environment metadata, and network leak test signals to generate your report, and retain diagnostic telemetry records to debug false positives and improve accuracy. Canvas rendering output is submitted only as an irreversible local hash (raw pixels are never uploaded); Audio checks inspect only whether native methods appear overridden, and WebGL submits the GPU renderer string solely to check OS consistency.

Recent exits on the home page (`localStorage`) as well as the last two successful runs on the dedicated DNS, WebRTC, and IPv6 leak test pages (`IndexedDB`) are stored locally inside your browser only so you can compare configuration changes, and can be cleared at any time.

## IP Check

When you use the dedicated [IP Check](/en/ip/) page, it queries your current exit or a manually entered public IPv4/IPv6 address for network classification, native/broadcast status, public blocklists, and 30-day ASN human share. Manually entered lookup targets are used solely to return the live result and are not retained by our servers; recent lookup entries and masked share cards stay locally inside your browser (`localStorage`) and can be cleared at any time.

## Split-Routing Test

When you visit the dedicated [Split Routing Test](/en/split-routing-test/) page, your browser sends credential-free requests directly to the listed third-party public echo endpoints (`chatgpt.com`, `claude.ai`, `grok.com`, `www.perplexity.ai`, `openrouter.ai`, `www.midjourney.com`, `x.com`, `gateway.discord.gg`, `medium.com`, `substack.com`, `wise.com`, `www.revolut.com`, `www.lemonsqueezy.com`, `polar.sh`, `linux.do`, `www.nodeseek.com`, `www.v2ex.com`, `www.producthunt.com`, `stackoverflow.com`, `registry.npmjs.org`, `checkip.amazonaws.com`, `gitlab.com`, `hub.docker.com`, `www.notion.so`, `www.cloudflare.com`, `www.okx.com`, `coinbase.com`, `www.kraken.com`, `www.bitget.com`, `polymarket.com`, `www.metaculus.com`, `ipv4.gdt.qq.com`, `perfops.byte-test.com`, `necaptcha.nosdn.127.net`) to observe each exit IP and latency (each endpoint receives your request under its own privacy policy). For distinct observed exit IPs (capped at 8 per request), the page calls DetectRadar's offline-only geo endpoint (`POST /api/v1/split/exits`, querying local databases only with zero third-party API calls and zero retention) to resolve city, ISP, and ASN. The home page and other pages do not send these split-routing probes; last-run comparison snapshots on the split-routing page stay in your browser `localStorage` and are never uploaded to DetectRadar servers.

## Feedback

When you submit optional feedback, we store the selected category, your note, and the associated scan record for troubleshooting. An optional reply email is used solely to respond to your inquiry.

## Shareable Images & Text

Shareable PNG cards and text summaries are generated locally inside your browser without being uploaded to our servers, and full IP addresses are masked automatically.

## Privacy Requests

We do not sell or trade your personal data.

To request access to or deletion of associated records, contact [privacy@detectradar.com](mailto:privacy@detectradar.com).
