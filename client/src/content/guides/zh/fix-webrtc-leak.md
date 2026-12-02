---
guideSlug: "fix-webrtc-leak"
title: "WebRTC 泄露怎么关：Clash、Surge 与浏览器修复指南"
h1: "WebRTC 泄露怎么关：浏览器与代理客户端修复指南"
description: "排查并修复 WebRTC 泄露公网 IP 与反向分流：说明 STUN 原理，提供 Firefox、Brave、Chrome、Shadowrocket、Clash Verge 与 Surge 修复步骤。"
tldr: "WebRTC 泄露是浏览器通过 UDP STUN 直接探出了真实公网 IP。修法二选一：在浏览器禁用非代理 UDP，或在代理客户端开启 TUN 并启用节点 UDP 转发。"
summary: "为什么开了代理 WebRTC 还会漏出真实 IP？附主流浏览器及 Shadowrocket、Clash、Surge、v2rayN 的分端修复步骤。"
category: "leak"
categoryLabel: "泄露修复"
canonical: "/guides/fix-webrtc-leak/"
locale: "zh-CN"
order: 4
ogImage: "/og-webrtc.png"
datePublished: "2026-12-02"
dateModified: "2026-12-02"
toolHref: "/webrtc-leak-test/"
toolLabel: "打开 WebRTC 泄露检测"
relatedSlugs:
  - "multiple-exit-ips-split-routing"
  - "timezone-language-mismatch"
---

## 什么是 WebRTC 泄露与反向分流？

建立浏览器音视频连接前，WebRTC 会向 STUN 服务器发送 UDP 探测包以收集可用地址（ICE 候选）。DetectRadar 使用自建同域 UDP STUN（`stun:detectradar.com:3478`）收集候选地址并与当前网页出口 IP 比对：

- **常规泄露**：网页走了代理，但 WebRTC 的 UDP 包绕开代理走回本机宽带，暴露真实公网 IP。
- **反向分流**：网页走本地直连，但 WebRTC 反而经过代理或机房节点发出了公网候选，导致双端出口不一致。
- **未泄露**：公网候选与出口一致、仅暴露浏览器 mDNS 隐藏地址（`*.local`）或已关闭 WebRTC。注：仅出现局域网私网地址时，在 [WebRTC 专项页](/webrtc-leak-test/) 判为未泄露，首页概览会标注提示供确认。

## 浏览器端修复

### 1. Firefox

1. 地址栏输入 `about:config` 进入高级配置。
2. 不使用网页音视频通话时，将 `media.peerconnection.enabled` 设为 `false` 即可彻底关闭 WebRTC。
3. 需要保留网页会议时，保持开启并将 `media.peerconnection.ice.proxy_only_if_behind_proxy` 设为 `true`。注意该项仅在 Firefox 自身配置了浏览器代理时生效，如果依赖系统级 TUN，仍需配合下方客户端设置。

### 2. Brave、Chrome 与 Edge

- **Brave**：打开 **设置 → 隐私和安全 → WebRTC IP 处理策略**，选择 **禁用非代理 UDP**。
- **Chrome / Edge**：安装 Google 官方扩展 **WebRTC Network Limiter** 并选择 **Disable non-proxied UDP**（或在企业策略中配置 `WebRtcIPHandling` 为 `disable_non_proxied_udp`）。注意在仅支持 HTTP 代理的环境下，禁用非代理 UDP 可能导致部分网页语音/视频无法连通。
- 现代 Chrome 与 Edge 默认已用 mDNS（`*.local`）隐藏局域网地址，但如果代理未接管 UDP，公网地址仍会暴露。

### 3. Safari（macOS / iOS）

Safari 在未授权摄像头或麦克风时会大幅限制 ICE 候选。iOS 上仍检出 WebRTC 泄露时，问题通常出在代理客户端的 UDP 转发或分流规则上。

## 代理客户端修复（保留音视频通话）

只要让 UDP 流量与网页走同一条出口，无需禁用浏览器 WebRTC：

| 客户端 | 核对项 | 调整方式 |
| --- | --- | --- |
| **Shadowrocket** | 全局与节点 UDP 转发 | 打开 **设置 → UDP** 并开启当前节点的 **UDP 转发**；确认规则模式未将 UDP 3478 与网页拆到不同出口 |
| **Clash Verge / Mihomo** | TUN 与 `udp: true` | 系统 HTTP 代理不接管 UDP，需开启 **TUN 模式**并确保节点包含 `udp: true`（缺少该字段时即使开 TUN 仍可能走直连或丢包） |
| **Surge / Stash** | 增强模式与 `udp-relay` | 开启增强模式（VIF / TUN），在节点启用 `udp-relay=true`，避免 STUN 与 HTTPS 分走不同策略组 |
| **v2rayN（Windows）** | 系统代理 vs TUN | 仅开系统代理不接管浏览器 UDP，开启 **Tun 模式**并确认节点支持 UDP 转发 |

## 复测验证

改完后在 [WebRTC 泄露检测](/webrtc-leak-test/) 重新测试，同页会保留上一次结果方便直接对比。如发现公网候选中出现了额外的 IPv6 地址，可顺手前往 [IPv6 泄露检测](/ipv6-leak-test/) 独立核查。
