# DetectRadarBar

**English** · [简体中文](./README_zh.md)

Native macOS 13+ menu bar companion for [DetectRadar](https://detectradar.com/en/), written in pure Swift 6 and AppKit with zero third-party dependencies.

## Features

1. **At-a-Glance Menu Bar Status**: Displays your current exit country flag and unified network type label (`🇺🇸 Datacenter` / `🇺🇸 Residential` / `🇺🇸 ISP` / `🇺🇸 Mobile` / `🇺🇸 Business` / `🇺🇸 Education` / `🇺🇸 Government` / `🇺🇸 Satellite`), adding a warning indicator in the menu bar only when an IPv6 bypass leak is detected.
2. **Compact Popover & Local Route Inspection**:
   - **Exit Summary**: Country/region, click-to-copy full IP, unified network type badge (such as `Datacenter` or `Residential`), and provider + city.
   - **Local Proxy Route State**: Automatically inspects `SystemConfiguration`, `utun*` tunnel interfaces, and Fake-IP DNS (`198.18.0.0/15`) to display `Direct`, `System Proxy`, `PAC`, `TUN`, or `TUN + Proxy`.
   - **Dual-Stack IPv6 Leak Alert**: Displays an inline alert linking to [`/en/ipv6-leak-test/`](https://detectradar.com/en/ipv6-leak-test/) when IPv6 exits directly through a cross-region ISP (treating Mainland China, Hong Kong, Macao, and Taiwan as distinct regions) or via a different-ASN local ISP behind a datacenter/proxy IPv4 exit (no false positives on non-proxy same-region dual-stack or datacenter dual-stack).
3. **On-Demand AI Connectivity Drawer**: Expandable on-demand native TLS reachability and latency probes to Anthropic (`api.anthropic.com`), OpenAI (`api.openai.com` + `auth.openai.com`), Gemini (`generativelanguage.googleapis.com`), and Antigravity (`cloudcode-pa.googleapis.com`) using your active proxy route—zero API keys required (measures network/region reachability only, never account risk scoring).
4. **Quick Actions**: `Full Web Check`, `Launch at Login` (`SMAppService` toggle), and `Quit (⌘Q)`.

## Zero-Config & Event-Driven Silent Refresh

- **Automatic Localization**: Follows `Locale.preferredLanguages` automatically (English on non-Chinese macOS, Simplified Chinese on `zh*`); override manually via `defaults write com.detectradar.bar language en` or `zh`.
- **No Background Polling**: Refreshes silently on launch, network interface switches (`NWPathMonitor`), system proxy changes, wake from sleep (3s debounce, 10s cooldown), and when opening the popover after ≥ 2s (`⌘R` forces an immediate refresh).
- **Zero Wasted IPv6 Probes**: Queries `6.detectradar.com` only when `getifaddrs` detects a global IPv6 address on the host.
- **Self-Hosted Backend Override**:

```bash
defaults write com.detectradar.bar baseDomain example.com
```

## Installation & Build

### Homebrew Cask

```bash
brew install --cask harrisonwang/tap/detectradar-bar
```

### Direct Download / Gatekeeper Note

If installing the ad-hoc signed Universal `.dmg` from [GitHub Releases](https://github.com/harrisonwang/detect-radar/releases) or `dl.detectradar.com`, clear the quarantine attribute once after dragging to `/Applications`:

```bash
xattr -cr /Applications/DetectRadarBar.app
```

### Build from Source

Requires macOS 13+ with Xcode Command Line Tools (`swift` 6.0+):

```bash
cd macos
./scripts/build-app.sh
open dist/DetectRadarBar.app
```

## Release & Immutable R2 Mirror

Pushing a `macos-v<version>` tag (e.g. `macos-v0.1.3`) triggers `.github/workflows/macos-release.yml` to run Swift tests, build the Universal `.dmg`, generate `SHA256SUMS.txt`, publish the GitHub Release, and invoke `.github/workflows/mirror-macos-to-r2.yml` to mirror immutable artifacts to Cloudflare R2 (`https://dl.detectradar.com/macos/releases/<tag>/`) with end-to-end SHA-256 verification.

## Related Links

- DetectRadar Web App: [https://detectradar.com/en/](https://detectradar.com/en/)
- IP Check (Any Public IP): [https://detectradar.com/en/ip/](https://detectradar.com/en/ip/)
- macOS Download Page: [https://detectradar.com/en/macos/](https://detectradar.com/en/macos/)
- IPv6 Leak Test: [https://detectradar.com/en/ipv6-leak-test/](https://detectradar.com/en/ipv6-leak-test/)
- Terminal / AI Agent Skill: [https://detectradar.com/en/SKILL.md](https://detectradar.com/en/SKILL.md)

## License

[MIT](../LICENSE)
