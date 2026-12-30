---
guideSlug: "ai-terminal-exit-mismatch"
title: "Fix Claude Code & Codex Proxy Routing (CLI)"
h1: "Browser Works, Terminal Fails? Fix Claude Code, Codex & Antigravity Proxy & Connectivity"
description: "Fix Claude Code, Codex & Antigravity CLI proxy timeouts, region blocks, and TLS errors: export HTTPS_PROXY or TUN, compare exits, and test +AI Connectivity."
tldr: "When sites load in your browser but CLI tools fail, your terminal is usually bypassing a system/PAC proxy, or the exit itself hits a region block, IP restriction, or TLS cert error. Click Check Terminal & AI on Split Routing Test to inspect local routing and all 6 AI endpoints together."
summary: "Diagnose why your browser reaches AI sites while Claude Code, Codex, Antigravity, or AI APIs time out, hit region/IP restrictions, or fail TLS checks."
category: "routing"
categoryLabel: "Terminal & Routing"
canonical: "/en/guides/ai-terminal-exit-mismatch/"
locale: "en"
order: 1
ogImage: "/og-split-en.png"
datePublished: "2026-12-02"
dateModified: "2026-12-29"
toolHref: "/en/split-routing-test/"
toolLabel: "Open Split Routing Test"
relatedSlugs:
  - "multiple-exit-ips-split-routing"
  - "datacenter-vs-residential-ip"
  - "ip-quality-score-explained"
faqs:
  - question: "Why does Claude Code or Codex time out in my terminal when the web app works in Chrome?"
    answer: "Desktop proxy apps usually turn on a System Proxy or PAC auto-config, which browsers inherit automatically while terminal tools (Claude Code, Codex, Antigravity CLI, curl, git, Node.js) ignore by default. Enable TUN mode in your proxy client or export HTTP_PROXY and HTTPS_PROXY pointing to your local mixed port."
  - question: "Should I set HTTP_PROXY / HTTPS_PROXY or ALL_PROXY=socks5:// for Node.js AI CLIs?"
    answer: "Set both HTTP_PROXY and HTTPS_PROXY to your proxy client's local HTTP/mixed port (for example, http://127.0.0.1:7890). Some Node.js and undici-based CLI tools handle HTTP/HTTPS proxy variables much more reliably than socks5:// ALL_PROXY values; if you also set ALL_PROXY, prefer socks5h:// so DNS resolves remotely."
  - question: "How can I check which exit IP Claude Code or my terminal is actually using?"
    answer: "Run curl -sS https://detectradar.com/en/ in the exact terminal shell to see your terminal exit IP, ASN, and blocklist status, or use Split Routing Test → Check Terminal & AI to compare browser vs. terminal exits, local proxy mode (TUN / Proxy / Direct), and reachability across Claude, OpenAI/Codex, and Gemini/Antigravity endpoints."
  - question: "What should NO_PROXY include when proxying terminal AI tools?"
    answer: "Keep localhost,127.0.0.1,::1 (plus any local LAN or private registry domains you use) in NO_PROXY so local dev servers, MCP stdio/HTTP servers, and loopback callbacks do not loop through your external proxy."
---

## Why Your Browser Works While CLI Tools or AI APIs Fail

Desktop proxy apps usually enable a system HTTP/SOCKS proxy or PAC auto-config by default. Browsers follow those settings automatically, while terminal tools (`curl`, `git`, Node.js, Python, Claude Code, Codex, and Antigravity CLI) typically ignore system proxies and PAC unless explicitly configured or captured via TUN.

Three patterns cover most failures:

| Symptom | Common Cause | Immediate Effect |
| --- | --- | --- |
| Browser uses proxy; terminal is direct | Only System Proxy or PAC is on; TUN is off and `HTTPS_PROXY` is unset | Timeouts, connection errors, or region blocks in CLI |
| Both use a proxy, but different countries | Browser follows domain rules while terminal hits fallback, or TUN + System Proxy overlap | Web app and CLI appear from different regions |
| Same exit, yet specific AI tools/APIs fail | Exit region is unsupported, IP is challenged at the edge, or proxy HTTPS decryption breaks TLS | Some AI endpoints work while others fail on the same node |

## Step 1: Check Exits, Local Routing & `+AI Connectivity` Together

### 1. Side-by-Side Comparison + AI Connectivity

1. Open the [Split Routing Test](/en/split-routing-test/) and click **Check Terminal & AI** (or click **Compare Terminal** on [DetectRadar Home](/en/) for exit IP only) to generate a 15-minute pairing code.
2. You can click **Source** to inspect the read-only script first, then run the command in the affected terminal:

```bash
# Split Routing "+AI & Region" (macOS / Linux)
curl -fsSL https://detectradar.com/c/<code-from-page>.sh | sh

# Windows (works in cmd or PowerShell)
powershell -c "irm https://detectradar.com/c/<code-from-page>.ps1|iex"

# Exit IP and estimated MTU comparison only
curl -sS https://detectradar.com/c/<code-from-page>
```

Results render directly inside the `>_ Terminal` branch of the split-routing fork diagram: exit IP, local route tags (such as `TUN · Fake-IP`, `Proxy :7890`, or `CLI direct`), and 6 native TLS probes (`AI Tools`: Claude Code, Codex, Antigravity; `AI APIs`: Claude, GPT, Gemini). The script is read-only and never transmits proxy credentials or API keys.

### 2. Read the AI Connectivity Statuses

| Status | Meaning | Next Step |
| --- | --- | --- |
| **Reachable** (with latency) | Service endpoint responded normally (network & region reachability only; web apps may still show captchas or account checks) | Network path is healthy; check API key or account status if errors persist |
| **Unsupported** | Provider rejected the current exit region | Switch to a supported region (note: Codex auth vs. OpenAI API and Antigravity vs. Gemini API are separate endpoints and can diverge) |
| **Restricted** | Exit IP triggered edge risk filtering or security challenges | Switch to a cleaner node and re-test |
| **TLS error** | TLS / certificate handshake failed | Check proxy HTTPS decryption / MITM certificate settings |
| **Timeout / Unreachable** | Could not reach the service or local proxy port | Verify your proxy is running, check port numbers, or enable TUN / export proxy env vars below |

### 3. Direct Terminal & Dual-Stack Check

```bash
# Default exit, ASN, human traffic ratio, and blocklist check
curl -sS https://detectradar.com/en/

# Separate IPv4-only and IPv6-only probes (JSON format: /en/developers/)
curl -sS "https://4.detectradar.com/?lang=en"
curl -sS "https://6.detectradar.com/?lang=en"
```

If `4.detectradar.com` shows your proxy exit while `6.detectradar.com` shows your local ISP, your terminal IPv6 is bypassing the tunnel. You can confirm on the [IPv6 Leak Test](/en/ipv6-leak-test/).

## Step 2: Fix the Mismatch

### Case 1: Claude Code / CLI Connects Direct (Bypassing System Proxy)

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

### Case 2: Different Exit Countries or Overlapping TUN + System Proxy

Run the [Split Routing Test](/en/split-routing-test/) to compare all 34 browser targets against your `>_ Terminal` exit and AI probes in one fork diagram:

- Check whether your rule set pins AI domains to a dedicated group while terminal env vars fall through to the default node.
- If both TUN and System Proxy are enabled simultaneously, browsers and terminal apps may route through different exits; disable redundant System Proxy when running TUN.
- If only PAC auto-config is enabled, most CLI tools ignore PAC files; enable TUN or export `HTTPS_PROXY` explicitly.
- Some Node.js CLIs handle `HTTP_PROXY` / `HTTPS_PROXY` more reliably than `ALL_PROXY=socks5://...`; set both HTTP/HTTPS variables to your mixed port.

### Case 3: Quick macOS Checks or AI Agent Self-Check

- **macOS menu bar quick check**: On macOS, [DetectRadar for macOS](/en/macos/) (`DetectRadarBar`) displays your live local routing mode (`TUN`, `PAC`, `System Proxy`, or `Direct`) and includes an on-demand **AI Connectivity** check for Claude, OpenAI, and Gemini (explicitly labeling partial reachability such as `API only`, `Codex only`, or `Antigravity only`; press `⌘R` to refresh exit and AI probes concurrently).
- **AI agent self-check**: Share [SKILL.md](/en/SKILL.md) with Antigravity CLI, Claude Code, or Codex to automate redacted env checks, dual-stack probes, authoritative DNS checks, and native TLS AI endpoint checks (with optional `/c/<code>` web sync); for script integrations, see the [Open Read-Only API](/en/developers/).

## Step 3: Verify

Re-run `curl -sS https://detectradar.com/en/` or Split Routing **Check Terminal & AI**. Matching exits and **Reachable** statuses confirm your local proxy routing and node-level connectivity are clear (web captchas and account-level checks remain independent on each provider's platform).
