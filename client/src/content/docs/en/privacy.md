---
title: "Privacy Policy"
h1: "Privacy Policy"
description: "DetectRadar Privacy Policy explaining diagnostic telemetry, local Canvas hashing, IndexedDB test history, optional feedback handling, and data deletion emails."
canonical: "/en/privacy/"
locale: "en"
pageType: "static"
dateModified: "2026-11-28"
---

## Diagnostic Data

We process your exit IP, browser environment metadata, and network leak test signals to generate your report, and retain diagnostic telemetry records to debug false positives and improve accuracy. Canvas rendering output is submitted only as an irreversible local hash (raw pixels are never uploaded); Audio checks inspect only whether native methods appear overridden, and WebGL submits the GPU renderer string solely to check OS consistency.

Recent exits on the home page (`localStorage`) as well as the last two successful runs on the dedicated DNS, WebRTC, and IPv6 leak test pages (`IndexedDB`) are stored locally inside your browser only so you can compare configuration changes, and can be cleared at any time.

## Split-Routing Test

When you visit the dedicated [Split Routing Test](/en/split-routing-test/) page, your browser sends credential-free requests directly to the listed third-party public echo endpoints (`perfops.byte-test.com`, `necaptcha.nosdn.127.net`, `myip.ipip.net`, `chatgpt.com`, `claude.ai`, `grok.com`, `www.perplexity.ai`, `linux.do`, `www.nodeseek.com`, `www.v2ex.com`, `www.producthunt.com`, `registry.npmjs.org`, `checkip.amazonaws.com`, `www.notion.so`, `wise.com`, `www.lemonsqueezy.com`, `x.com`, `gateway.discord.gg`, `www.okx.com`, `coinbase.com`, `polymarket.com`) to observe each exit IP and latency (each endpoint receives your request under its own privacy policy). The home page and other pages do not send these third-party split-routing probes; optional local baselines and last-run snapshots on the split-routing page stay in your browser `localStorage` and are never uploaded to DetectRadar servers.

## Feedback

When you submit optional feedback, we store the selected category, your note, and the associated scan record for troubleshooting. An optional reply email is used solely to respond to your inquiry.

## Shareable Images & Text

Shareable PNG cards and text summaries are generated locally inside your browser without being uploaded to our servers, and full IP addresses are masked automatically.

## Privacy Requests

We do not sell or trade your personal data.

To request access to or deletion of associated records, contact [privacy@detectradar.com](mailto:privacy@detectradar.com).
