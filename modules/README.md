# DetectRadar Proxy Client Modules (Surge / Stash / Loon)

**English** · [简体中文](./README_zh.md)

Inspect your active proxy node's live exit IP directly inside Surge, Stash, or Loon without opening a browser.

---

## Displayed Signals & Scope Boundaries

- **Exit & Network Type**: IPv4 / IPv6 exit addresses, geolocation, operator & ASN, standard network type classification (`Datacenter (DCH)` / `Residential (RES)` / `ISP` / `Mobile (MOB)` / `Commercial (COM)` / `Education (EDU)` / `Government (GOV)` / `Satellite (SAT)`), plus local VPN / residential-proxy / proxy / Tor risk flags.
- **ASN Context**: Cloudflare Radar 30-day HTTP human traffic percentage for the exit ASN (ASN-wide context, not an individual IP score).
- **Dual-Stack IPv6 Leak Check**: Queries dedicated IPv4-only (`4.detectradar.com`) and IPv6-only (`6.detectradar.com`) endpoints simultaneously, flagging leaks when IPv6 connects directly through an ISP in a different region than IPv4 (treating Mainland China, Hong Kong, Macao, and Taiwan as distinct regions) or via a different-ASN local ISP behind a datacenter/proxy IPv4 exit.
- **Client Behavior**:
  - **Surge**: Home info panel with manual refresh by default (`update-interval=-1`) to avoid background polling.
  - **Stash**: Home Tile widget; tapping opens [detectradar.com/en/](https://detectradar.com/en/) (or `/` in Chinese).
  - **Loon**: Long-press any node in the node list to run the plugin exclusively through that selected node.
- **Scope Boundary**: Requests use DetectRadar's fast local `L1+L2` database (`LocalOnly`, without consuming external deep-scan quotas). **Client panels cannot inspect browser DNS leaks, WebRTC, timezone/language alignment, or browser fingerprints**—use [https://detectradar.com/en/](https://detectradar.com/en/) for full browser diagnostics.

---

## Install URLs & Parameters

### 1. One-Click Module URLs

| Client | English Config | 中文配置文件 |
| --- | --- | --- |
| **Surge** (`.sgmodule`) | `https://detectradar.com/modules/surge/detectradar-en.sgmodule` | `https://detectradar.com/modules/surge/detectradar.sgmodule` |
| **Stash** (`.stoverride`) | `https://detectradar.com/modules/stash/detectradar-en.stoverride` | `https://detectradar.com/modules/stash/detectradar.stoverride` |
| **Loon** (`.plugin`) | `https://detectradar.com/modules/loon/detectradar-en.plugin` | `https://detectradar.com/modules/loon/detectradar.plugin` |

### 2. Optional Arguments (`$argument`)

Pass `key=value&...` in Surge, Stash, or Loon module arguments to customize behavior:

| Parameter | Default | Description |
| --- | --- | --- |
| `lang` | `en` (`-en` files) / `zh` | Set `en` or `zh` to switch panel labels, `?lang=` API output, and tap target URL |
| `title` | `DetectRadar Exit` / `DetectRadar 出口` | Custom panel title (Loon defaults to the tested node's name when omitted) |
| `ipv6` | `true` | Set `false` to skip probing `6.detectradar.com` |
| `hide_ip` | `false` | Set `true` to mask IPs (`203.0.*.*` / `2001:db8:*`) for safe screenshots |

For periodic refresh in Surge, change `update-interval=-1` under `[Panel]` to an interval in seconds (e.g. `3600`).

## License

[MIT](../LICENSE)
