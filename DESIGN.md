---
name: "DetectRadar Design System"
description: "Dark-first dual-theme (dark default + light mode) radar instrument UI for network environment consistency and leak diagnostics."
colors:
  canvas: "#09090b"
  surface-glass: "#111113"
  border-subtle: "#232328"
  accent-radar: "#fafafa"
  accent-radar-strong: "#f4f4f5"
  signal-ok: "#46b87f"
  signal-ok-soft: "rgba(70, 184, 127, 0.12)"
  signal-warn: "#d99b38"
  signal-warn-soft: "rgba(217, 155, 56, 0.12)"
  signal-leak: "#e25c5c"
  signal-leak-soft: "rgba(226, 92, 92, 0.12)"
  signal-unknown: "#8e8e98"
  signal-unknown-soft: "#1c1c20"
  signal-info: "#6d98c4"
  text-primary: "#fafafa"
  text-body: "#e4e4e7"
  text-secondary: "#b4b4bc"
  text-muted: "#8e8e98"
  text-dim: "#84848f"
  divider: "#232328"
typography:
  sans:
    fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  mono:
    fontFamily: "'JetBrains Mono', ui-monospace, monospace"
    fontSize: "0.8125rem"
    fontWeight: 500
    lineHeight: 1.4
  page-title:
    fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: "2.25rem"
    fontWeight: 700
    lineHeight: 1.2
  card-heading:
    fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.4
rounded:
  badge: "0.375rem"
  button: "0.5rem"
  card: "0.75rem"
  pill: "9999px"
spacing:
  grid-cell: "40px"
  card-px: "24px"
  card-py: "16px"
  card-gap-mobile: "12px"
  card-gap-tablet: "16px"
  card-gap-desktop: "20px"
components:
  glass-card:
    backgroundColor: "{colors.surface-glass}"
    rounded: "{rounded.card}"
    padding: "16px 24px"
  severity-badge:
    rounded: "{rounded.badge}"
    padding: "4px 6px"
---

# Design System Guidelines

## Overview

DetectRadar is an **Operate-mode** technical instrument with unified dual-theme precision aesthetics (`#09090b` charcoal-neutral dark default + `#f7f7f8` editorial stone-neutral light theme via `html[data-theme="light"]`, crisp `1px` card borders, and uncluttered surfaces). Both themes share the exact same **"colored dot, neutral ink"** hierarchy: monochrome UI chrome, neutral card surfaces/pills/labels, zero backdrop fog/grid, and desaturated printing-ink signals reserved strictly for status dots, icons, and lead status tokens. Restraint and scannability outrank decoration: every color, icon, and indicator must carry a single unambiguous meaning so visitors can diagnose network anomalies in under 5 seconds on both desktop (1280px+) and mobile (375–390px).

Normative CSS custom properties live in [client/src/styles/theme.css](client/src/styles/theme.css) (imported before [client/src/styles/base.css](client/src/styles/base.css) by `global.css`). `theme.css` is the **sole stylesheet** allowed to declare raw palette hex/rgba literals (enforced by `scripts/code-guard/rules/no-hardcoded-theme-color.mjs`).

## Colors, Dual Theme & Semantic Tokens

- **Dual Theme Runtime**:
  - **Default (Dark)**: Activated via `:root` / `html[data-theme="dark"]` (`color-scheme: dark`), using a pure charcoal-neutral palette (`#09090b` canvas, solid `#111113` cards, `#232328` hairline borders, `#fafafa` monochrome CTA/active accent, desaturated dark printing-ink signals, neutral charcoal radar pills, zero backdrop fog/grid).
  - **Light Theme**: Activated via `html[data-theme="light"]` (`color-scheme: light`), mirroring Dark Mode with an editorial stone-neutral palette (`#f7f7f8` gallery canvas, pure `#ffffff` solid cards, `#e6e6e9` hairline borders, `#111113` ink/CTA accent, desaturated light printing-ink signals, neutral white radar pills, zero backdrop fog/grid). Toggled by the header sun/moon button (`HeaderActions.svelte` on interactive pages; inline static script in [client/src/layouts/Layout.astro](client/src/layouts/Layout.astro) on static Astro pages) and persisted in `localStorage['detectradar:theme']`.
  - **Anti-FOUC**: [client/src/layouts/Layout.astro](client/src/layouts/Layout.astro) runs a synchronous `<script is:inline>` in `<head>` immediately after `<meta name="theme-color">` to apply `data-theme` and update `theme-color` (`#09090b` dark / `#f7f7f8` light) before first paint.
  - **Share PNGs, Embed Cards & Web UI**: All live web UI, Markdown `.guide-prose` articles (including dual-theme Shiki code blocks), web SVG instruments (Home Radar, DNS/WebRTC/IPv6 isometric flow stages, IP Geo Mini-Map, Split Routing graph), exported Canvas 2D share cards (`client/src/lib/shareCards/*.ts`, following `themeStore.mode`), and `/api/v1/card.svg` (`theme=dark|light`) share the unified charcoal-dark / editorial-stone-light palette. Static OG previews (`client/public/og-*.png`) render in the signature charcoal-dark theme.
- **Semantic Token Layer (Required for all UI & stylesheets)**: Defined in [client/src/styles/theme.css](client/src/styles/theme.css) for both `:root` (dark) and `:root[data-theme="light"]`:
  - **Surfaces**: `--bg-canvas` (page backdrop), `--bg-header`, `--bg-stage`, `--bg-surface` (primary `.glass-card`), `--bg-surface-tinted`, `--bg-surface-muted`, `--bg-surface-strong`, `--bg-elevated` (modals & dialogs), `--bg-popover`, `--bg-subtle` (ghost buttons & input wells), `--bg-inset` (segmented control tracks & code wells), `--bg-hover`, `--bg-scrim` (modal backdrop), `--bg-table-head`, `--bg-table-cell`.
  - **Ink**: `--text-strong` (headings & hero numbers), `--text-primary` (body & primary values), `--text-secondary` (button labels & secondary text), `--text-muted` (field labels & hints), `--text-dim` (eyebrows & chevrons), `--text-faint`, `--text-on-accent` (text on solid accent buttons).
  - **Borders & Elevation**: `--border-subtle` (card hairline & dividers), `--border-muted`, `--border-default` (buttons & inputs), `--border-strong` (hovered controls), `--border-focus`, `--shadow-card`, `--shadow-popover`, `--shadow-elevated`.
  - **Accent & Links**: `--accent`, `--accent-strong`, `--accent-hover`, `--accent-solid-hover`, `--accent-soft`, `--accent-border`, `--link`, `--link-hover`, `--link-underline`.
  - **SVG & Backdrop Instruments**: `--grid-line`, `--backdrop-glow-a/b`, `--radar-*`, `--map-*`, `--stage-*`.
- **Semantic Signal Palette (strictly stateful, never decorative)**:
  - `--sig`: healthy / pass state (`#46b87f` dark / `#1f7a4c` light).
  - `--warn` / `--warn-text`: contradiction, advisory caution, hosting in strict mode, timezone/language mismatch (`#d99b38` dark / `#9a6016` light).
  - `--leak` / `--leak-text`: confirmed network leak (WebRTC / DNS / IPv6), blocklist hit, hard spoof, proxy/Tor flag (`#e25c5c` dark / `#c43434` light).
  - `--info` / `--info-text`: informational connection traits (`疑似代理` / `疑似 VPN`) — steel-blue (`#6d98c4` dark / `#4b6b8a` light) for radar dots/icons while text stays neutral ink (`--info-text`).
  - `--unknown`: unmeasured, unavailable, or muted secondary metadata (`#8e8e98` dark / `#71717a` light).
- **Text Hierarchy**: `--text-strong` for hero numbers & card titles → `--text-primary` for normal values → `--text-muted` for row labels and fact descriptions → `--text-dim` for field eyebrows and chevrons.

## Typography

- **Primary UI**: `Inter` (`font-sans`), antialiased. Page H1 uses `.report-title` (`text-2xl sm:text-3xl md:text-4xl font-bold text-(--text-strong)`).
- **IPs, ASNs, Metrics, Codes**: `JetBrains Mono` (`.font-mono`) paired with `.tnum` (`font-variant-numeric: tabular-nums`) so numbers never jitter between scans.
- **IP Address Formatting (Normative)**:
  - Always format displayed IPs via `displayIP(ip, revealed)` / `displayIPsInText(text, revealed)` in [client/src/lib/ipDisplay.ts](client/src/lib/ipDisplay.ts).
  - **Masked mode** (`revealed === false`): IPv4 → `69.63.···.···`; IPv6 → `240e:469:···`.
  - **Revealed mode** (`revealed === true`): IPv4, mDNS (`*.local`), and short IPv6 (`<= 24` chars) render verbatim; long IPv6 (`> 24` chars) middle-compacts to `first3:…:last1` (e.g. `240e:469:ea51:…:8e6a`). Hover `title` and clipboard copy buttons must always preserve the full uncompacted IP.

## Layout

- **Main containers & headings**:
  - `.report-main` (`max-w-7xl`, responsive `px-4 pt-4 pb-8 sm:px-6 sm:pt-8 lg:px-8`) and `.report-title` (`24 / 30 / 36px`) for tool pages.
  - `.content-main` (`max-w-5xl`, `px-4 sm:px-6 lg:px-8 pt-8 sm:pt-10 pb-16`) and `.page-title` (`24 / 30px`) for ecosystem, guide, and static content pages.
  - Zero horizontal overflow at both `375px` and `1440px` (enforced by `scripts/check-overflow.mjs`).
- **Card Spacing, Radius & Shared Actions**:
  - All tool-page card stacks and grids share `--card-gap` (`12px` `<640px` / `16px` `640px–1023px` / `20px` `>=1024px`, via `.card-stack`, `.card-grid`, or `var(--card-gap)`) and `--card-radius` (`12px` / `0.75rem`) defined in [client/src/styles/theme.css](client/src/styles/theme.css). Never hardcode divergent card gaps (`gap-6`, `mt-7`, etc.) across sibling tool pages.
  - **Share Bar (`.result-share-section` + `ResultShareBar`)**: Always rendered as a standalone centered action section outside the result card (never embedded in a dark card footer strip), spaced with `--card-gap`.
  - **Shared Buttons**: Use `.btn-ghost` (e.g. `重新检测`), `.btn-accent-soft` (e.g. `开始检测` / retry), and `.btn-accent-solid` (primary form submit) instead of per-page utility duplication.
- **Home Report Band Rhythm**:
  1. **Hero Grid**: Left radar quadrant canvas (`RadarCard`) + Right overall verdict & findings (`DiagnosisCard`).
  2. **Identity Band** (`IdentityCard`): Top 4-column Exit IP spec strip (IP | Location | Operator | Exit Type) + Bottom 50/50 split (`IP 信誉` | `连接特征`), aligning cleanly with the 2-column gutter below.
     - Left `IP 信誉`: 3 single-row columns (`0.85fr / 0.85fr / 1.3fr`) by default; switches to `sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4` only when `fraud_score_known === true`.
     - Right `连接特征`: `grid-cols-2 sm:grid-cols-4` for the 4 numeric telemetry values (Latency / TCP RTT / Delta / Est. MTU).
  3. **Detail Grid**: 2-column equal-height `ReadoutCard` pair (`泄露检测` | `浏览器环境`).

## Elevation & Depth

- Flat glass layering over dark space: `.glass-card` uses a single `1px solid var(--line)` stroke and soft dark elevation (`0 8px 32px rgba(0, 0, 0, 0.3)`).
- Active scanning stage highlight uses `.scan-focus` (subtle emerald ring glow); avoid arbitrary shadows or stacked neon glows on static cards.

## Shapes

- Cards: `rounded-xl` (`0.75rem`).
- Buttons & popovers: `rounded-lg` (`0.5rem`).
- Severity / status pills and inline tags: `rounded` / `rounded-md` (`0.25rem–0.375rem`), compact `text-[10px]`–`text-xs`.

## Components

### Symbol & Link Affordance Grammar (Strict 1-to-1 Mapping)

| Visual Pattern | Sole Meaning | Allowed Locations |
|---|---|---|
| **`>` (`chevron-right`, no underline)** | Drill down to an in-site specialist test page (`/webrtc-leak-test/`, `/dns-leak-test/`, `/ipv6-leak-test/`) | All rows in `泄露检测` `ReadoutCard` (red leak and normal rows alike); `专项复测 >` action in `DiagnosisCard` |
| **Plain emerald text link (no arrow, hover underline)** | Read an in-site troubleshooting guide or explanation (`/guides/...`) | Bottom action row of `DiagnosisCard` findings (`修复指南` / `查看说明`) |
| **`↗`** | External / new-tab link (`target="_blank"`) | Partner / external links only — never use for in-site guides |
| **`→` (`arrow-right`)** | State transition (`previous → current`, e.g. `C → A`) | History diff bar (`history-diff-bar`) and comparison flows only — never use as a navigation link icon |

### Status Indicator Restraint (Traffic-Light Ban)
- **One global status dot only** on the Home page: next to the top headline in `DiagnosisCard` (`● 检测到网络泄露`).
- **Zero `.dot` traffic lights in lower detail cards**: `IdentityCard` (header and reputation cells) and `ReadoutCard` (`泄露检测` / `浏览器环境` headers and rows) must communicate status strictly through text color and clear wording.

### DiagnosisCard Findings Rhythm
- Finding titles are **pure text** (`<span>`, never a blind link, no underline, no arrow).
- Every finding uses the same 3-layer stack:
  1. **Title** (`text-sm text-(--slate-200)`)
  2. **Fact** (`text-xs text-(--slate-400)`, IPs formatted via `displayIPsInText`)
  3. **Bottom action row** (`text-xs`): `专项复测 > · 修复指南` for leak findings; `修复指南` or `查看说明` on its own clean bottom line for non-leak findings (never inline with a leading `·` that can orphan on mobile wrap).

### ReadoutCard Row Format
- Format: left muted label (`WebRTC`, `DNS`, `IPv6`, `时区与语言`, etc.) + right-aligned concise value (`未泄露 · 公共或同区 DNS >`, `泄露 · 浏览器读出本机 IP >`, `正常 · 10 核 16GB`).
- Specialist-linked rows keep consistent `>` affordance regardless of status color; non-linked rows render plain text with zero trailing icon.

## Do's and Don'ts

- **Do** run `./scripts/verify.sh` (includes `check-contracts.mjs` and 375px + 1440px zero-overflow checks) after every UI or copy change.
- **Do** inspect real mobile (`390px`) and desktop (`1280px`) rendered screenshots when modifying cards, typography, or copy density.
- **Don't** add `.dot` traffic lights to `ReadoutCard` or `IdentityCard` headers/rows.
- **Don't** use `arrow-right` (`→`) on clickable navigation links or switch `>` to `→` on leak states.
- **Don't** render raw uncompacted IPv6 strings bypassing `displayIP` / `displayIPsInText`.
- **Don't** add empty placeholder columns (such as `欺诈评分: 暂无数据`) merely to match column counts across sibling cards.
