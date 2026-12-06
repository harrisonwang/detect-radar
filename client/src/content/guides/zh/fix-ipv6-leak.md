---
guideSlug: "fix-ipv6-leak"
title: "IPv6 泄露怎么修：Clash、Surge、Shadowrocket 双栈排查"
h1: "IPv6 泄露怎么修：代理仅接管 IPv4 导致本机运营商直连排查"
description: "解释代理仅接管 IPv4 导致的本机 IPv6 旁路泄露与不依赖 WebRTC 的判定口径，附 Clash Verge、Surge、Shadowrocket 与 v2rayN 修复方法。"
tldr: "当宽带或蜂窝网络分配了原生 IPv6、而代理节点或规则仅接管 IPv4 时，浏览器会按 Happy Eyeballs 优先直连 IPv6 造成旁路泄露。修法二选一：启用真双栈代理，或在客户端/TUN 层拦截 IPv6 旁路直连。"
summary: "为什么开了代理却在双栈网站露出本机宽带 IPv6？拆解双栈判定与 MTU 佐证，附主流代理客户端修复步骤。"
category: "leak"
categoryLabel: "泄露修复"
canonical: "/guides/fix-ipv6-leak/"
locale: "zh-CN"
order: 8
ogImage: "/og-ipv6.png"
datePublished: "2026-12-06"
dateModified: "2026-12-06"
toolHref: "/ipv6-leak-test/"
toolLabel: "打开 IPv6 泄露检测"
relatedSlugs:
  - "fix-webrtc-leak"
  - "multiple-exit-ips-split-routing"
---

## 为什么开了代理还会发生 IPv6 泄露？

目前国内家用宽带与 4G/5G 蜂窝网络大多默认下发原生公网 IPv6 地址，而现代操作系统与浏览器遵循 **Happy Eyeballs（RFC 8305）**，只要目标网站返回了 `AAAA` 记录，就会优先尝试通过 IPv6 建连。

当你的代理客户端只接管了 IPv4，或者所选节点不支持 IPv6 出站、客户端又把 IPv6 流量回落为 `DIRECT` 时，就会出现典型分叉：纯 IPv4 网站看到代理节点，而双栈网站直接连上了你的本地运营商 IPv6。

## DetectRadar 如何不依赖 WebRTC 独立测出 IPv6 泄露？

不少检测站靠 WebRTC 间接抓 IPv6 地址，一旦浏览器禁用 WebRTC 就会失效。[IPv6 泄露检测](/ipv6-leak-test/) 直接并发请求两个独立的单栈探测端点：

- **纯 IPv4 探针**：`4.detectradar.com`
- **纯 IPv6 探针**：`6.detectradar.com`

判定严格区分真实泄露与正常双栈分流：

- **泄露**：IPv6 经与 IPv4 不同地区（中国大陆与港澳台分开计）的接入网运营商直连，或 IPv4 走代理/机房而 IPv6 走不同 ASN 的本地运营商直连。
- **未泄露**：仅连通 IPv4、仅连通 IPv6、同地区直连双栈，以及机房节点/Cloudflare WARP 双栈分流（IPv6 未露出本机宽带运营商）。
- **MTU 链路佐证**：当双栈均测得未封顶估算 MTU，且一侧低于 `1492`、另一侧不低于 `1492`（差值 ≥ 20）时，页面会额外提示传输层封装特征不对称，印证 IPv4 与 IPv6 走了不同链路。

在我们的 [2.3 万次实测报告](/guides/exit-ip-leak-benchmark-2026/) 中，全盘 **4.6%** 扫描检出 IPv6 旁路泄露，部分混用节点场景下该比例超过 30%。

## 各代理客户端与系统修复方式

解决思路只有两条：**（A）节点支持双栈时让客户端同时接管 IPv4/IPv6**；**（B）节点仅支持 IPv4 时关闭或拦截 IPv6 旁路直连**。

| 客户端 / 协议 | 节点仅支持 IPv4（阻断旁路） | 节点支持真双栈 IPv6 |
| --- | --- | --- |
| **Clash Verge / Mihomo** | 配置保持 `ipv6: false`，并开启 **TUN 模式**（`auto-route: true`），避免系统把 IPv6 直接发往物理网卡 | 设置 `ipv6: true`、开启支持 IPv6 的 TUN 栈，并确认所选出站节点具备 IPv6 能力 |
| **Surge / Stash** | `[General]` 中设为 `ipv6 = false`（或关闭 IPv6 开关），同时开启增强模式（VIF） | 开启 `ipv6 = true` 与 `ipv6-vif = auto`（Surge），确保双栈命中同一策略组 |
| **Shadowrocket（iOS）** | 关闭 **设置 → IPv6**，避免蜂窝/Wi-Fi 原生 IPv6 绕开规则直连 | 仅在节点明确支持 IPv6 出站且规则覆盖双栈时开启 |
| **v2rayN（Windows）** | 开启 **Tun 模式** 并在路由规则或 TUN 设置中停用/拦截 IPv6 直连回落 | 启用 TUN IPv6 并确认出站与 `domainStrategy` 未强制本地直连 IPv6 |
| **WireGuard / OpenVPN** | 在 `AllowedIPs` 加入 `::/0` 或开启 Kill Switch，禁止隧道外 IPv6 逃逸 | 同时将 `0.0.0.0/0` 与 `::/0` 路由至双栈 VPN 服务端 |

### 终端双栈快检

浏览器和终端的 IPv6 路径常常不一致，可在终端直接核对：

```bash
curl -s https://4.detectradar.com
curl -s https://6.detectradar.com
```

若 `4.detectradar.com` 显示代理节点而 `6.detectradar.com` 返回本机宽带运营商，说明终端侧存在 IPv6 旁路（终端代理配置可参考 [Claude Code 代理与终端连通性排查](/guides/ai-terminal-exit-mismatch/)）。

## 复测验证

修改后回到 [IPv6 泄露检测](/ipv6-leak-test/) 点击重新检测，同页会自动对比上一次结果，确认结论从 **泄露** 变为 **未泄露**（仅 IPv4 或双栈归属一致）即可。
