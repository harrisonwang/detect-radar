---
name: detectradar
description: Run zero-signup terminal exit IP (IPv4/IPv6), residential vs. datacenter, 30-day ASN human share, and DNS leak diagnostics via DetectRadar's free API, then summarize concisely in English.
---

# DetectRadar Terminal Self-Check Skill (`SKILL.md`)

Designed for AI coding agents with terminal access (Antigravity, Claude Code, Codex, OpenClaw, etc.). Zero installation, zero API keys required.
Chinese version: https://detectradar.com/SKILL.md

- **What this checks**: Current terminal exit IP (IPv4 / IPv6), arbitrary public IPv4/IPv6 network & reputation lookup (`/api/v1/ip/lookup?ip=<ip>`), region / ISP / ASN, RIR/RPKI-based native / broadcast / leased IP origin, canonical network type (`residential`, `hosting`, `cellular`, etc.), Cloudflare Radar 30-day ASN human share, server-observed TCP estimated MTU characteristics, real recursive DNS resolvers, and browser-vs-terminal pairing (`/c/<code>`) when a user provides a pairing code.
- **What this cannot check**: Private/reserved IPs, or browser-side per-site split routing, HTTP RTT delta, WebRTC, timezone/language consistency, and browser fingerprints.

---

## Run Only What Is Needed

### 1. Inspect Proxy Environment Variables (Redact Credentials)

Check whether proxy variables are configured; always mask any `user:pass@` before printing:

```bash
env | grep -iE '^(http|https|all|no)_proxy=' | sed -E 's#://[^/@]+@#://***@#g' || echo "(no proxy env vars)"
```

### 2. Check Terminal Exit IP (Default + IPv4 / IPv6)

```bash
# Default terminal exit (honors proxy env vars; supports lang=zh|en|de|ja)
curl -sS -m 5 "https://detectradar.com/api/v1/ip?lang=en"

# Dedicated IPv4-only and IPv6-only endpoints (detects IPv6 proxy bypass)
curl -sS -m 5 "https://4.detectradar.com/api/v1/ip?lang=en"
curl -sS -m 4 "https://6.detectradar.com/api/v1/ip?lang=en" || echo "(no IPv6 connectivity)"

# Look up any public IPv4 or IPv6 address (40 req/min per IP; shareable page: https://detectradar.com/en/ip/?q=<ip>)
curl -sS -m 5 "https://detectradar.com/api/v1/ip/lookup?ip=1.1.1.1&lang=en"

# Ready-to-paste masked forum card in Markdown or BBCode (add &mask=0 for full IP)
curl -sS -m 5 "https://detectradar.com/en/?format=md"

# Optional: compare against direct connection bypassing proxy env vars
curl --noproxy '*' -sS -m 5 "https://detectradar.com/api/v1/ip?lang=en"
```

**Translate common curl errors into plain English:**
- `curl: (7) Failed to connect to 127.0.0.1...` → Proxy env var points to a local port that is closed or changed.
- `curl: (28) Operation timed out` → Connection timed out (blocked direct path or unreachable proxy node).
- `curl: (6) Could not resolve host` → Terminal DNS resolution failed.

### 3. Check Terminal DNS Leaks (Run Only When Diagnosing DNS)

Generates a fresh random subdomain every run to bypass local DNS caches:

```bash
resp=$(curl -sS -m 5 -X POST https://detectradar.com/api/v1/leaks/dns -H "Content-Type: application/json" -d '{}')
id=$(printf '%s' "$resp" | sed -n 's/.*"id":"\([^"]*\)".*/\1/p')
domain=$(printf '%s' "$resp" | sed -n 's/.*"test_domain":"\([^"]*\)".*/\1/p')

dig +short "r1.${domain}" >/dev/null && sleep 2
curl -sS -m 5 "https://detectradar.com/api/v1/leaks/dns/${id}?lang=en"
```

Note: Standalone probes return `assessment.state: "unobserved"` if no queries arrive, or `"unknown"` when resolvers arrive without a bound exit; if a resolver forwards a public EDNS0 Client Subnet (ECS), the matching `dns_servers` item includes an optional `ecs` object (`subnet`, `country`, `isp`, `asn`, `network_type`, `suspect`). Compare `dns_servers` against your exit IP from Step 2, or POST `{ exit: { ip, country, network, asn, type }, resolvers, observed_rounds: 1, total_rounds: 1 }` to `https://detectradar.com/api/v1/leaks/dns/assessment` for the canonical verdict (`exit.network` from `isp`/`org`, `exit.type`: `"access"` | `"hosting"` | `"proxy"`, `resolvers` from `dns_servers`).

### 4. AI Availability Check & Web Sync (When Diagnosing Claude Code / Codex / Antigravity or Given `/c/<code>`)

Use native TLS against API/auth endpoints only (measures network and region reachability, never account risk scoring):

```bash
curl -sS -m 5 -o /dev/null -w "anthropic=%{http_code} %{time_starttransfer}s\n" "https://api.anthropic.com/v1/models"
curl -sS -m 5 -o /dev/null -w "openai=%{http_code} %{time_starttransfer}s\n" "https://api.openai.com/v1/models"
curl -sS -m 5 -o /dev/null -w "openai_auth=%{http_code} %{time_starttransfer}s\n" "https://auth.openai.com/.well-known/openid-configuration"
curl -sS -m 5 -o /dev/null -w "gemini=%{http_code} %{time_starttransfer}s\n" "https://generativelanguage.googleapis.com/v1beta/models?key=invalid"
curl -sS -m 5 -X POST -H "Content-Type: application/json" -d '{}' -o /dev/null -w "antigravity=%{http_code} %{time_starttransfer}s\n" "https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist"
```

- Reachable baseline: JSON `401` on Anthropic / OpenAI / CloudCode, JSON `200` on `auth.openai.com`, and JSON `400` (`API_KEY_INVALID`) on Gemini `?key=invalid` indicate **Available**; unsupported-region messages indicate **Region Unsupported**; non-JSON `403` / WAF challenges indicate **Restricted**.
- When the user provides a web pairing code `<code>`:
  - Basic exit match: `curl -sS https://detectradar.com/c/<code>`
  - Sync local route, AI availability, and platform regions to the browser tab: `POST https://detectradar.com/c/<code>` with sanitized JSON (`{ "source": "agent", "os": "macos|linux|windows", "proxy": { "mode": "direct|system_proxy|pac|tun|tun_and_proxy|env_proxy|unknown", "system_host": "...", "tun_active": false, "fake_ip_dns": false, "env_proxy": "...", "cli_mismatch": false }, "ai_probes": [ { "id": "claude_code|codex|antigravity|claude_api|gpt_api|gemini_api", "status": "available|geo_blocked|restricted|tls_error|timeout|unreachable|unknown", "http_status": 401, "latency_ms": 180 } ], "platform_regions": [ { "id": "google|apple|cloudflare", "country": "US" } ] }`). `platform_regions` is optional (region mapping only, never streaming unlock; server evaluates `status`: `ok|mismatch|unavailable` against the terminal exit country). Never transmit proxy credentials or API keys.

---

## Field Contracts & Leak Rules (Strict Facts Only)

| Field / Check | Canonical Definition |
| --- | --- |
| `usage_type` | Canonical Schema 5 enum: `residential`, `hosting` (datacenter/cloud/VPS), `cellular`, `business`, `education`, `government`, `traveler`, `isp`, or `unknown` — always `hosting`, **never** `datacenter`; paired with `access_type` (`fixed`/`mobile`/`satellite`/`dialup`/`unknown`), `side_tags` (`dual_isp`/`single_isp`/`warp`/`icloud_private_relay`/`cdn`), and tri-state `privacy` flags (`true`/`false`/`null`) |
| `ip_origin` | Optional RIR/RPKI-based origin object comparing registration and routing ownership against observed geolocation: `status` is `native`, `broadcast`, `cloud_region`, `leased`, `anycast`, or `unknown`, with `rir`, `registry_country`, `geo_country`, `asn_country`, and `cross_rir`; never guarantees streaming unlock or passing risk checks |
| `human_ratio` | Cloudflare Radar 30-day **ASN-level** human share (HTTP human traffic percentage, `0–100`); network background context only, **not** an individual IP score; omitted when unavailable |
| `connection` | Optional per-TCP-connection observation (`peer_mss`, `est_mtu` via `MSS+40`/`MSS+60`, `mtu_clamped`, and single-link `characteristic`: `suspected_tunneling` suspected VPN); no HTTP RTT delta is measured here, and an empty characteristic does not prove a direct path |
| `is_vpn` / `is_proxy` / `privacy` | Backed directly by the offline Schema 5 serving database; tri-state `privacy.*` `null` means not flagged (never claim "guaranteed not a proxy"). Only unresolved offline fallback ranges invoke quota-protected remote enrichment |
| **DNS Leak** | **Policy v3**: Flagged as a leak when a local ISP resolver (`network_type == "access"`) is observed in a different region than the exit IP (Mainland China, HK, MO, TW treated as distinct regions), **or** when a datacenter/proxy exit leaks to a local ISP resolver on a different ASN, **or** when a resolver forwards a public EDNS0 Client Subnet (`ecs`) exposing a cross-region or proxy-bypass local ISP (`ecs-cross-region-isp` / `ecs-proxy-isp-bypass`). Same-region direct ISP traffic, public DNS (Cloudflare, Google, Quad9, OpenDNS, NextDNS, Control D, AdGuard, Mullvad DNS, AliDNS, DNSPod, etc.) without a mismatching local ISP ECS prefix, and datacenter resolvers are **not** leaks |
| **IPv6 Leak** | Flagged as a leak when IPv6 connects directly through an ISP in a different region than IPv4 (Mainland China, HK, MO, TW treated as distinct regions), **or** when IPv4 exits via a datacenter/proxy while IPv6 connects directly via a local ISP on a different ASN. IPv4-only, IPv6-only, same-region direct dual-stack, and datacenter/WARP split routing are **not** leaks |

---

## Reporting Rules

1. **State the observed path first**: Clarify whether the terminal used `HTTPS_PROXY` or connected directly, and never confuse terminal routing with browser routing.
2. **Mask full IPs by default**: Write `203.0.*.*` or `2001:db8:*` unless the user explicitly asks for the full address.
3. **Respect rate limits**: Never poll in a loop; prefer fast default endpoints unless `?deep=true` is needed.
4. **Point browser issues to the web app**: Never claim "No obvious issues" guarantees passing third-party fraud checks. For connection characteristics (RTT delta & estimated MTU), WebRTC, browser timezone/language, or fingerprints, link directly:
   - Full Environment Check: https://detectradar.com/en/
   - IP Check (any public IP): https://detectradar.com/en/ip/
   - Split Routing Test: https://detectradar.com/en/split-routing-test/
   - DNS Leak Test: https://detectradar.com/en/dns-leak-test/
   - WebRTC Leak Test: https://detectradar.com/en/webrtc-leak-test/
   - IPv6 Leak Test: https://detectradar.com/en/ipv6-leak-test/
   - Troubleshooting Guides: https://detectradar.com/en/guides/
   - DetectRadarBar (macOS): https://detectradar.com/en/macos/
   - Proxy Panels: https://detectradar.com/en/panels/
   - Visitor IP Card: https://detectradar.com/en/card/
   - Open API & CLI: https://detectradar.com/en/developers/

---

## Recommended Summary Format

```text
Terminal egress check (via HTTPS_PROXY; browser signals not tested):
- IPv4 exit: 203.0.*.* (Los Angeles, United States · Comcast · AS7922 · ISP)
- ASN human share: 81.5% (Cloudflare Radar 30-day ASN ratio)
- IPv6 exit: Unreachable (no IPv6 leak)
- DNS check: No leak (Cloudflare Public DNS observed)
To verify browser timezone, language, WebRTC, or fingerprint consistency, open https://detectradar.com/en/.
```
