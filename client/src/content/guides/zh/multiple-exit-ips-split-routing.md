---
guideSlug: "multiple-exit-ips-split-routing"
title: "同一代理为何测出多国出口 IP？分流与双栈排查"
h1: "为什么同一个代理测出多个国家的出口 IP？"
description: "解释挂单节点却同时测出多国或国内 IP 的四种原因：规则分流、服务端二次落地、公共 DNS 就近解析与 IPv6 双栈旁路，附核查步骤。"
tldr: "选了单个节点却测出多个国家或国内 IP，通常是规则分流（国内直连加按服务分流）、服务端二次落地、公共 DNS 异地解析，或 IPv4 与 IPv6 走了不同链路所致。"
summary: "为什么选了日本节点，却同时测出新加坡、美国和日本，甚至查出国内 IP？逐一拆解成因并给出核查步骤。"
category: "routing"
categoryLabel: "分流与双栈"
canonical: "/guides/multiple-exit-ips-split-routing/"
locale: "zh-CN"
order: 5
ogImage: "/og-split.png"
datePublished: "2026-12-02"
dateModified: "2026-12-03"
toolHref: "/split-routing-test/"
toolLabel: "查看 35 站分流拓扑图"
relatedSlugs:
  - "ai-terminal-exit-mismatch"
  - "fix-webrtc-leak"
---

## 为什么会同时测出两三个国家，甚至国内 IP？

选了日本节点，却在不同网站测出新加坡、美国、日本甚至国内宽带 IP，通常由以下四个机制引起：

### 1. 客户端处于规则模式（Rule）

这是最常见、也多半符合预期的行为。规则模式下，客户端按域名将请求分配到不同出口：

- 国内代表站点（腾讯、字节、网易等）→ 走 `DIRECT`（本地宽带直连）；
- 专项策略组（如 Claude、ChatGPT、Wise）→ 命中规则里预设的美国或新加坡组；
- 其余域名（`MATCH` / `FINAL`）→ 才走当前手动选中的日本节点。

当某个检测站刚好命中 `DIRECT` 规则时，就会出现“开了代理但查出国内 IP”。

### 2. 服务端二次分流或流媒体解锁落地

部分代理服务会在服务端对特定目标域名做二次转发：访问普通网页直接从日本节点出网，访问 AI 服务、流媒体或 X 时被服务端悄悄转给另一台美国或新加坡落地机。

**快速验证方法**：临时将客户端切到 **全局模式（Global）** 后重新检测。如果在全局模式下不同站点依然显示不同国家出口，就说明是服务端做了二次落地，而不是本地规则问题。

### 3. 把 DNS 服务器地区当成了出口 IP

有时多出来的国家其实是 DNS 解析器所在地，而非 HTTP 出口。例如出口在日本，但远端使用 Cloudflare（Anycast 就近路由至新加坡）或 Google DNS（部分库标注为美国）。

Cloudflare、Google、Quad9、阿里、DNSPod 等公共 DNS 跨地区解析属于正常现象，**不算 DNS 泄露**；只有海外出口同时测出本地接入网运营商 DNS 才算泄露，可前往 [DNS 泄露检测](/dns-leak-test/) 核对。

### 4. IPv4 走代理，IPv6 走本地直连（双栈旁路）

当本地宽带或移动网络分配了原生 IPv6，而代理客户端只接管 IPv4 时：

- 仅支持 IPv4 的站点看到你的代理 IP；
- 同时支持 IPv6 的站点优先通过原生 IPv6 直连，看到的是本地运营商 IPv6 地址。

用 [IPv6 泄露检测](/ipv6-leak-test/) 的独立纯 IPv4 / 纯 IPv6 探针即可直接测出双栈是否分叉。

## 排查步骤

1. 打开 [出口分流检测](/split-routing-test/)，并发实测 35 个涵盖 AI、社媒、跨境支付、技术社区、开发工具、加密、预测市场与国内的代表站点，在平面分叉图里直接核对每个分类实际命中的出口。
2. 若同时在终端使用 Claude Code、Codex 或 Antigravity，可点击右上角 **对比终端 IP → `+AI 连通性`**，将终端出口、本机代理状态（如 `TUN · Fake-IP`、`未走系统代理`）与 AI 工具/API 连通状态直接汇入同一张拓扑图，快速识别浏览器与终端分叉。
3. 确认当前分流符合预期后，点击 **设为基线** 保存本地快照，后续更新订阅或改规则时就能一眼看出哪些站点发生了漂移。
4. 若发现本应走代理的站点露出了本地出口，再分别用 [DNS 泄露检测](/dns-leak-test/) 与 [IPv6 泄露检测](/ipv6-leak-test/) 排查；若仅命令行工具异常，参考 [AI 终端代理与连通性排查](/guides/ai-terminal-exit-mismatch/)。
