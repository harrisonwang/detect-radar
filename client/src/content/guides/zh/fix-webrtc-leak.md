---
guideSlug: "fix-webrtc-leak"
title: "WebRTC 泄露怎么关：Clash、Surge 与浏览器修复指南"
h1: "WebRTC 泄露怎么关：浏览器、VPN 与代理客户端修复指南"
description: "实测 16.6% 的代理扫描存在 WebRTC 泄露。整理 Chrome、Firefox、Brave、Clash Verge、Surge、Shadowrocket 与 v2rayN 修复步骤，并说明如何保留语音通话。"
tldr: "WebRTC 泄露是浏览器通过 UDP STUN 直接探出了真实公网 IP。修法二选一：在 VPN 或代理客户端开启 TUN 并启用节点 UDP 转发（保留通话），或在浏览器禁用非代理 UDP。"
summary: "为什么 16.6% 的代理实测会漏出真实 IP？附主流浏览器及 Clash Verge、Surge、Shadowrocket、v2rayN、VPN 的分端修复与保留通话方案。"
category: "leak"
categoryLabel: "泄露修复"
canonical: "/guides/fix-webrtc-leak/"
locale: "zh-CN"
order: 4
ogImage: "/og-webrtc.png"
datePublished: "2026-12-02"
dateModified: "2026-12-31"
toolHref: "/webrtc-leak-test/"
toolLabel: "打开 WebRTC 泄露检测"
relatedSlugs:
  - "router-proxy-desktop-clean-mobile-leaks"
  - "fix-ipv6-leak"
  - "fix-dns-leak"
faqs:
  - question: "修复 WebRTC 泄露后，Google Meet、Zoom 或 Discord 网页通话还能用吗？"
    answer: "如果是在 VPN 或代理客户端开启 TUN 模式与节点 UDP 转发，音视频通话可继续正常使用。若在 Firefox 将 media.peerconnection.enabled 设为 false，或在不支持 UDP 的纯 HTTP 代理下禁用非代理 UDP，网页 P2P 通话会无法建立。"
  - question: "检测结果里出现 .local 地址算不算 WebRTC 泄露？"
    answer: "不算。现代 Chrome、Edge、Firefox 与 Safari 会用随机的 mDNS 名称（*.local）替代真实局域网内网 IP，网站无法据此读出本机内网地址，DetectRadar 会将其判为未泄露。"
  - question: "已经开了浏览器代理，为什么 WebRTC 还是会暴露真实公网 IP？"
    answer: "普通 HTTP/HTTPS 系统代理只接管 TCP 网页流量，而 WebRTC 默认走 UDP 向 STUN 服务器探测地址。只要浏览器未禁止非代理 UDP，且没有系统级 VPN 或 TUN 接管 UDP，探测包就会直接走本地宽带出去。"
  - question: "为什么规则分流下，其他 WebRTC 检测站测出了我的本地宽带 IP，DetectRadar 却显示未泄露？"
    answer: "两边使用的 STUN 服务器不同。DetectRadar 只连接自建同域海外 STUN（stun:detectradar.com:3478），测的是访问常规海外服务时代理本身有没有漏放 WebRTC UDP；部分其他检测站会在页面里同时塞入国内公共 STUN，在「国内直连 + 海外代理」分流模式下，客户端或软路由会按规则放行国内 STUN 直连从而返回宽带 IP。这属于规则分流正常行为，不代表海外 UDP 代理故障；若需防范网页主动借道国内 STUN 探出直连 IP，请改用全局代理或在浏览器侧禁用非代理 UDP。"
---

## 什么是 WebRTC UDP 泄露？

建立浏览器音视频连接前，WebRTC 会向 STUN 服务器发送 UDP 探测包以收集可用地址（ICE 候选）。由于普通 HTTP 代理不接管 UDP，这些探测包很容易绕开代理直接走回本地宽带；你可以先用 [WebRTC 泄露检测](/webrtc-leak-test/) 实测当前浏览器是否已暴露真实公网地址。

在 [50,875 次实测报告](/guides/exit-ip-leak-benchmark-2026/) 中，**16.6%** 的扫描检出 WebRTC 公网地址泄露（Policy v3 窗口 16.0%），其中 AWS（`AS16509`）占 **15.9%**、DMIT（`AS906`）占 **17.2%**、Oracle Cloud（`AS31898`）占 **29.3%**。这类泄露大多源于本地客户端未接管 UDP，而不是节点或数据中心本身的问题。

DetectRadar 使用自建同域 UDP STUN（`stun:detectradar.com:3478`）收集候选地址并与当前网页出口 IP 比对：

- **常规泄露**：网页走了代理或 VPN，但 WebRTC 的 UDP 包绕开隧道走回本机宽带，暴露真实公网 IP。
- **网页直连但 WebRTC 走代理**：网页走本地直连，但 WebRTC 反而经过代理或数据中心节点发出了公网地址，导致两边出口不一致。
- **未泄露**：公网地址与出口一致、仅暴露浏览器 mDNS 隐藏地址（`*.local`）或已关闭 WebRTC。注：仅出现局域网私网地址时，在 [WebRTC 专项页](/webrtc-leak-test/) 判为未泄露，首页概览会标注提示供确认。

## 选浏览器端还是客户端修复？

| 当前使用方式 | 推荐修法 | 网页语音/视频通话 |
| --- | --- | --- |
| **手机端（iOS / Android Chrome / X·微信内置浏览器）** | 无法装扩展或改策略；必须在客户端开启 **TUN + 节点 UDP 转发**（[详见移动端排查](#mobile-webrtc)） | 正常保留 |
| **桌面端 TUN 代理或全局 VPN** | 开启 TUN + 节点 UDP 转发 / Kill-Switch | 正常保留 |
| **仅开桌面浏览器 HTTP / SOCKS 代理** | 浏览器策略设为 `disable_non_proxied_udp` | SOCKS5 UDP/TCP 可用；纯 HTTP 代理下可能受限 |
| **不需要任何网页音视频（Firefox）** | `about:config` 将 `media.peerconnection.enabled` 设为 `false` | 彻底关闭 |

## VPN 与代理客户端修复（保留音视频通话）

只要让 UDP 流量与网页走同一条出口，无需禁用浏览器 WebRTC，也不影响桌面端或手机端语音与视频通话：

| 客户端 | 核对项 | 调整方式 |
| --- | --- | --- |
| **WireGuard / OpenVPN / VPN 客户端** | 分流排除与断网保护 | 确认浏览器未被加入直连白名单，开启全局 UDP 转发与 Kill-Switch，避免 STUN 探测绕开隧道改走本机 Wi-Fi 或蜂窝网 |
| **Shadowrocket（iOS）** | 全局与节点 UDP 转发 | 打开 **设置 → UDP** 并开启当前节点的 **UDP 转发**；确认规则模式未将 UDP 3478 与网页拆到不同出口 |
| **v2rayNG / Clash Meta / FlClash / sing-box（Android）** | VPN/TUN 与分应用绕过 | 确认系统 VPN/TUN 已开启且节点启用 **UDP 转发（`udp: true`）**；检查浏览器以及 X、Telegram 等内置 WebView 宿主应用未被加入“绕过代理/直连”名单 |
| **Clash Verge / Mihomo** | TUN 与 `udp: true` | 系统 HTTP 代理不接管 UDP，需开启 **TUN 模式**并确保节点包含 `udp: true`（缺少该字段时即使开 TUN 仍可能走直连或丢包） |
| **Surge / Stash** | 增强模式与 `udp-relay` | 开启增强模式（VIF / TUN），在节点启用 `udp-relay=true`，避免 STUN 与 HTTPS 分走不同策略组 |
| **v2rayN（Windows）** | 系统代理 vs TUN | 仅开系统代理不接管浏览器 UDP，开启 **Tun 模式**并确认节点支持 UDP 转发 |

开启 TUN 与节点 UDP 转发后，直接回到 [WebRTC 泄露检测](/webrtc-leak-test/) 点击重新检测即可对照前后变化。若你的环境只能用纯 HTTP/SOCKS 浏览器代理（无法开启 TUN），再按下方浏览器端设置处理。

## 浏览器端修复

### 1. Chrome 与 Edge（桌面端）

现代 Chrome 与 Edge 默认已用 mDNS（`*.local`）隐藏局域网地址，但如果代理未接管 UDP，公网地址仍会暴露：

- **扩展或企业策略**：安装 Google 官方扩展 **WebRTC Network Limiter** 并选择 **Disable non-proxied UDP**，或在企业策略中配置 `WebRtcIPHandling` 为 `disable_non_proxied_udp`。注意在仅支持 HTTP 代理的环境下，禁用非代理 UDP 可能导致部分网页语音/视频无法连通。
- **启动参数（免装扩展，适合独立配置或自动化）**：直接通过 Chromium 内置参数禁用非代理 UDP：

```bash
# macOS
open -na "Google Chrome" --args --force-webrtc-ip-handling-policy=disable_non_proxied_udp

# Linux / Windows（给 chrome 或 msedge 传入相同参数）
google-chrome --force-webrtc-ip-handling-policy=disable_non_proxied_udp
```

### 2. Brave

Brave 自带这个选项，不需要装扩展：

1. 打开 **设置 → 隐私和安全 → WebRTC IP 处理策略**。
2. 选择 **禁用非代理 UDP**（`Disable non-proxied UDP`）。

### 3. Firefox

1. 地址栏输入 `about:config` 进入高级配置。
2. **彻底关闭 WebRTC**（不用网页通话）：将 `media.peerconnection.enabled` 设为 `false`。
3. **保留网页会议**：保持开启并将 `media.peerconnection.ice.proxy_only_if_behind_proxy` 设为 `true`（如需无条件仅走代理，可设 `media.peerconnection.ice.proxy_only` 为 `true`）。该项仅在 Firefox 自身配置了浏览器代理时生效，如果依赖系统级 TUN 或 VPN，仍需配合上方客户端设置。

<span id="mobile-webrtc" class="block scroll-mt-20" aria-hidden="true"></span>

### 4. Safari（macOS / iOS）与移动端浏览器

- **Safari（macOS / iOS）**：在未授权摄像头或麦克风时会大幅限制 ICE 候选。iOS 上仍检出 WebRTC 泄露时，问题通常出在 VPN 或代理客户端的 UDP 转发与分流规则上。
- **Android（Chrome / Firefox）**：移动端 Chrome 既没有原生 WebRTC 开关也无法装扩展，所以同一代理出口下常出现“桌面 Chrome 已靠扩展/参数堵住、但手机 Chrome 依然泄露”。请优先在上方客户端开启 TUN 与 UDP 转发（并确认服务端放行 UDP）；如果想快速区分是手机浏览器问题还是代理节点不支持 UDP，可临时用 **Android Firefox**（`about:config` 将 `media.peerconnection.enabled` 设为 `false`）对照复测。
- **X / 微信 / Telegram 等 App 内置浏览器（WebView）**：内置 WebView 无法安装扩展，也不能修改浏览器 WebRTC 启动参数，仅靠浏览器端教程无法生效。建议点右上角用系统 Chrome / Safari 打开复测，或在上方代理客户端开启 TUN 与节点 UDP 转发，修改后开关一次飞行模式或彻底重启 App 再测。

<span id="reverse-split" class="block scroll-mt-20" aria-hidden="true"></span>

## 网页直连、WebRTC 却走代理怎么修？

如果检测提示「当前网页走直连，但 WebRTC 走了代理/数据中心节点」，说明网页访问（或本机 IPv6）命中了直连规则，而代理软件的 TUN / UDP 转发仍在把 WebRTC 探测发往代理节点，导致两边出口对不上。这种情况**不要再按常规泄露去反复开关 UDP 转发**，按你的实际需求二选一调整即可：

- **想统一走代理**：把浏览器以及当前访问域名（包括双栈 IPv6）都放进同一代理规则，或临时切到全局模式复测确认出口一致。
- **想彻底走本地直连**：关闭代理客户端（或把浏览器与目标站点的 TCP 与 UDP 流量一并设为直连），刷新页面复测即可恢复正常。

## 改完复测仍泄露？重点排查这 4 处

1. **节点未开启 UDP 转发，或自建 VPS 服务端拦截了 UDP**：即使客户端开了 TUN，只要节点配置缺少 `udp: true` / `udp-relay`，或者云主机（如 Oracle Cloud 安全列表 / `iptables` 防火墙）默认拦截入站或出站 UDP，STUN 探测仍可能绕开代理改走本机网络。
2. **浏览器未彻底重启所有后台进程**：在 Windows / macOS 给 Chrome 或 Edge 添加 `--force-webrtc-ip-handling-policy` 启动参数后，必须彻底退出托盘与后台进程再重新打开，否则沿用旧进程不会生效。
3. **移动端内置 WebView、分应用代理或规则把 UDP 3478 放进直连**：检查 Shadowrocket / Stash（iOS）或 v2rayNG / FlClash（Android）的分流规则与绕过应用列表，避免浏览器或 X 等宿主应用的 UDP 走直连；若在 App 内置 WebView 中反复复测仍漏，建议切到系统 Chrome / Safari 打开，并在改完配置后开关一次飞行模式或重启 App 清掉旧连接。
4. **公网地址中露出的是本机 IPv6 地址**：若 WebRTC 暴露的额外公网地址为 IPv6，请同时按 [IPv6 泄露修复指南](/guides/fix-ipv6-leak/) 排查 IPv6 线路。

## 复测验证

改完后在 [WebRTC 泄露检测](/webrtc-leak-test/) 重新测试，同页会保留上一次结果方便直接对比。如公网地址中出现额外的 IPv6 地址，请前往 [IPv6 泄露检测](/ipv6-leak-test/) 核查 IPv6 本地直连泄露；需要时也可以去 [DNS 泄露检测](/dns-leak-test/) 核对 DNS 解析器。
