---
guideSlug: "ai-terminal-exit-mismatch"
title: "Fix AI Terminal Proxy Exit Mismatch (CLI)"
h1: "Browser Works, Terminal Fails? Fix Claude Code, Codex & Antigravity CLI Exit Mismatch"
description: "Fix timeouts and region errors in Claude Code, Codex, Antigravity CLI, or Git when your browser works: compare exits, check proxy vars, and align TUN routing."
tldr: "When sites load in your browser but CLI tools time out or hit region blocks, the terminal is usually bypassing your system proxy or exiting in another country. Use Compare Terminal on DetectRadar to verify both exits side by side."
summary: "Diagnose why your browser reaches AI services while terminal CLIs (Claude Code, Codex, Antigravity CLI, Git) fail or route elsewhere."
category: "routing"
categoryLabel: "Terminal & Routing"
canonical: "/en/guides/ai-terminal-exit-mismatch/"
locale: "en"
order: 1
ogImage: "/og-split-en.png"
datePublished: "2026-12-02"
dateModified: "2026-12-02"
toolHref: "/en/split-routing-test/"
toolLabel: "Open Split Routing Test"
relatedSlugs:
  - "multiple-exit-ips-split-routing"
  - "datacenter-vs-residential-ip"
---

## Why Your Browser Works While CLI Tools Fail

Desktop proxy apps usually enable a system HTTP/SOCKS proxy by default. Browsers follow that setting automatically, while terminal processes — `curl`, `git`, Node.js, Python, Claude Code, Codex, and Antigravity CLI — typically ignore system proxy settings unless explicitly configured or captured at the network interface layer.

Two mismatches cover most failures:

| Symptom | Common Cause | Immediate Effect |
| --- | --- | --- |
| Browser uses proxy; terminal is direct | TUN mode is off and shell lacks `HTTP_PROXY` / `HTTPS_PROXY` | Timeouts, TLS resets, or region access errors |
| Both use a proxy, but different countries | Browser follows domain rules; terminal hits the fallback node | Web app and CLI appear from different countries |

## Step 1: Compare Browser and Terminal Exits

### 1. Side-by-Side Comparison

1. Open [DetectRadar](/en/) or the [Split Routing Test](/en/split-routing-test/) and click **Compare Terminal** in the exit card to generate a 5-minute pairing code.
2. Run the command in the exact shell where your CLI runs:

```bash
curl -s https://detectradar.com/c/<code-from-page>
```

Your terminal prints both exits' IP, region, ASN/org, and estimated MTU, while the browser badge updates inline to **Terminal matches**, **Terminal split**, or **Same network**.

### 2. Direct Terminal & Dual-Stack Check

```bash
# Default exit, ASN, human traffic ratio, and blocklist check
curl -s https://detectradar.com/en/

# Separate IPv4-only and IPv6-only probes (JSON format: /en/card/#api)
curl -s "https://4.detectradar.com/?lang=en"
curl -s "https://6.detectradar.com/?lang=en"
```

If `4.detectradar.com` shows your proxy exit while `6.detectradar.com` shows your local ISP, your terminal IPv6 is bypassing the tunnel — confirm on the [IPv6 Leak Test](/en/ipv6-leak-test/).

## Step 2: Fix the Mismatch

### Case 1: Terminal Connects Direct

Check whether your current shell exports proxy variables:

```bash
# macOS / Linux
env | grep -iE '^(http|https|all|no)_proxy='

# Windows PowerShell (use curl.exe instead of the curl alias)
Get-ChildItem Env: | Where-Object Name -match 'proxy'
```

If empty, apply either option:

1. **Enable TUN / Enhanced Mode in your proxy client**: Turning on TUN in Clash Verge / Mihomo, Surge, Stash, or v2rayN captures OS-level process traffic without per-CLI env vars.
2. **Export proxy variables in your shell** (adjust the port to your client's mixed port, e.g. `7890`, `7897`, or `6152`):

```bash
# macOS / Linux
export HTTP_PROXY="http://127.0.0.1:7890"
export HTTPS_PROXY="http://127.0.0.1:7890"
export ALL_PROXY="socks5h://127.0.0.1:7890"

# Windows PowerShell
$env:HTTP_PROXY="http://127.0.0.1:7890"
$env:HTTPS_PROXY="http://127.0.0.1:7890"
```

Prefer `socks5h://` over `socks5://` so DNS lookups also run through the proxy. If you customize `NO_PROXY`, keep `localhost,127.0.0.1` so local dev servers are not proxied.

### Case 2: Browser and Terminal Exit in Different Countries

Run the [Split Routing Test](/en/split-routing-test/) to check which exit Claude, ChatGPT, OpenRouter, GitLab, and npm actually see:

- Check whether your rule set pins AI domains to a dedicated group while terminal env vars fall through to the default node.
- Some Node.js CLIs handle `HTTP_PROXY` / `HTTPS_PROXY` more reliably than `ALL_PROXY=socks5://...`; set both HTTP/HTTPS variables to your mixed port.

### Case 3: Let Your AI Agent Run the Check

Share [SKILL.md](/en/SKILL.md) with Antigravity CLI, Claude Code, or Codex to automate redacted env checks, dual-stack probes, and authoritative DNS checks; for script integrations, see the [Open Read-Only API](/en/card/#api).

## Step 3: Verify

Re-run `curl -s https://detectradar.com/en/` or **Compare Terminal**. Matching exits confirm your local browser and terminal paths are aligned.
