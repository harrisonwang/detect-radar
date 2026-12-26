---
guideSlug: "fix-dns-leak"
title: "DNS 泄露怎么修：Clash Fake-IP、Surge 与浏览器排查"
h1: "什么是 DNS 泄露？怎么在 Clash、Surge、v2rayN 与浏览器中彻底修复"
description: "拆解为何 38% 完成观测的扫描检出本地运营商 DNS 泄露，区分公共 Anycast DNS 误报，附 Clash Fake-IP、Surge、Shadowrocket 与浏览器修法。"
tldr: "DNS 泄露指网页流量走了代理，但域名解析仍发给了本地宽带运营商 DNS。优先在客户端启用 TUN + Fake-IP 或远程加密 DNS；同时无需对 Cloudflare、Google、阿里、DNSPod 等公共 DNS 的跨区解析过度焦虑，DetectRadar 不会将公共 DNS 误报为泄露。"
summary: "分清真实本地运营商 DNS 泄露与公共 Anycast DNS 误报，附主流代理客户端与浏览器的分步修法。"
category: "leak"
categoryLabel: "泄露修复"
canonical: "/guides/fix-dns-leak/"
locale: "zh-CN"
order: 9
ogImage: "/og-dns.png"
datePublished: "2026-12-06"
dateModified: "2026-12-28"
toolHref: "/dns-leak-test/"
toolLabel: "打开 DNS 泄露检测"
relatedSlugs:
  - "router-proxy-desktop-clean-mobile-leaks"
  - "fix-ipv6-leak"
  - "multiple-exit-ips-split-routing"
faqs:
  - question: "看到 Cloudflare（1.1.1.1）或 Google（8.8.8.8）和出口国家不一致，算 DNS 泄露吗？"
    answer: "不算。Anycast 公共 DNS 会按就近原则路由到新加坡、日本或美国等节点，与 HTTP 出口地区不同属于正常现象。DetectRadar 仅在检测到绕过出口的跨区/本地宽带运营商 DNS，或公共 DNS 附带了暴露本地接入网的 ECS 子网时才判为泄露。"
  - question: "为什么把 Clash 或 Mihomo 切到 Fake-IP 后，DNS 泄露通常会立刻消失？"
    answer: "Fake-IP 会在本机直接给浏览器返回一个 198.18.0.0/15 虚拟地址，浏览器不需要先向本地宽带运营商查询真实 IP，代理核心随后把真实域名直接送给远端节点解析，从而彻底切断本机 UDP 53 泄露。"
  - question: "改完 DNS 配置后，为什么多次复测结果在未泄露与泄露之间反复跳动？"
    answer: "常见原因是 Windows 多宿主并发解析（SMHNR）向物理网卡抢答、客户端 fallback 组里仍混着本地运营商 DNS，或软路由智能 DNS 将未收录的随机检测子域并发发给了本地运营商。改用 Fake-IP 或将默认 DNS 切到远程 DNS 后重启连接即可稳定。"
  - question: "手机在 X 或微信内置浏览器测出 DNS 泄露，改完代理为什么还是红的？"
    answer: "内置 WebView 容易复用旧连接与系统 DNS 缓存，也容易被手机代理的分应用规则放进直连绕过。建议点右上角改用系统 Chrome 或 Safari 复测，确认宿主 App 未被分应用绕过，改完配置后开关一次飞行模式或重启 App 再测。"
---

## 真 DNS 泄露 vs 公共 Anycast DNS 误报

访问任意网站前，系统都会先向递归 DNS 服务器查询域名对应的 IP。[DNS 泄露检测](/dns-leak-test/) 通过自建权威域名服务器（`*.leak.detectradar.com`）配合 DNSTap 日志，直接捕获本次检测中真正向本站发来解析请求的递归 DNS 出口 IP。

在我们的 [2.3 万次实测报告](/guides/exit-ip-leak-benchmark-2026/) 中，完成权威 DNS 观测的 **17,730 次扫描里仍有 38.0%（6,743 次）检出本地运营商 DNS 泄露**，是网络层占比最高的泄露项。

需要先分清一个常见误区：**看到 Cloudflare（`1.1.1.1`）、Google（`8.8.8.8`）、Quad9、NextDNS、阿里 DNS 或 DNSPod 落在不同国家，并不是 DNS 泄露**：

- **泄露**：网页出口在海外或经机房/代理访问，但观测到的递归 DNS 解析器中出现了**本地接入网运营商**（如本机宽带电信/联通/移动或海外本地家宽运营商）。
- **未泄露**：仅经代理远端 DNS、同地区网络或已识别的**公共 DNS**（Anycast 公共解析天然会就近调度到新加坡、日本或美国节点，与 HTTP 出口国家不同属正常现象）。

## 为什么 DNS 查询会绕开代理？

绝大多数真实 DNS 泄露都来自以下 4 种配置：

1. **仅开系统 HTTP 代理，未接管 UDP 53**：浏览器把 HTTP 请求送给代理端口，但操作系统或部分应用仍通过本地路由器直连运营商 DNS。
2. **Redir-Host 模式本地先解析**：部分客户端在匹配 IP 规则（如 `GEOIP`）前，先用本地运营商 DNS 解析海外域名，导致域名查询直接暴露给本地宽带。
3. **浏览器开启“使用当前服务商的安全 DNS（DoH）”**：Chrome、Edge 或 Firefox 启用内置 DoH 后，可能绕过系统代理直接走运营商 DoH。
4. **Windows 多宿主并发解析（SMHNR）**：Windows 会同时向物理网卡与虚拟网卡并发发送 DNS 请求，物理网卡上的运营商 DNS 抢先响应即造成泄露。

## 主流客户端与浏览器修复方法

| 客户端 / 浏览器 | 推荐调整方式 |
| --- | --- |
| **Clash Verge / Mihomo** | 开启 **TUN 模式** + **`enhanced-mode: fake-ip`**（本机直接返回虚拟 IP，真实域名交由远端节点解析）。若坚持用 `redir-host`，请开启 `respect-rules: true` 并配置加密 `nameserver-policy`，避免把本地运营商 UDP DNS 放进默认组。 |
| **Surge / Stash** | 开启 **增强模式（VIF）** 并保持 Fake-IP 开启；不要把本地运营商 DNS 写进全局 `dns-server`，仅限国内域名分流使用。 |
| **Shadowrocket（iOS）** | 在 **设置 → DNS** 使用加密远程 DNS（DoH/DoT），确认海外与检测域名未命中直连本地 DNS 规则。 |
| **v2rayNG / Clash Meta / FlClash / sing-box（Android）** | 确认已开启系统 VPN/TUN 接管而非分应用绕过；在客户端内启用 **Fake-IP** 或远程加密 DNS（DoH），仅对国内直连规则保留国内 DNS，并检查 **Android 设置 → 网络 → 私人 DNS** 未固定指向本地运营商 DoT 或与 Fake-IP 冲突。 |
| **v2rayN（Windows）** | 开启 **Tun 模式**，在核心 DNS 设置启用 `fakedns` 或远程 DoH，仅对国内直连域名（`geosite:cn`）使用国内 DNS。 |
| **Chrome / Edge / Firefox** | 打开浏览器 **隐私和安全 → 使用安全 DNS**：若已由代理客户端 TUN/Fake-IP 统一接管 DNS，建议关闭浏览器自带 DoH，或显式改为全球公共 DoH，不要选择“使用您当前的服务提供商”。 |

## ECS（EDNS Client Subnet）子网泄露怎么看？

部分支持 RFC 7871 的公共递归 DNS（如 Google、阿里 DNS、DNSPod 等）在向上游权威服务器查询时，会附带客户端所在网段（ECS 子网）用于就近调度。如果解析器本身是公共 DNS，但其附带的 **ECS 子网归属你的本地宽带/运营商**、而你的网页出口在海外，DetectRadar 仍会将其标为疑似 DNS 泄露——这说明 DNS 查询是在本地发往公共 DNS 后才带出的本地网段。

修法与普通 DNS 泄露一致：让海外域名的解析通过代理隧道由远端节点发出（启用 TUN + Fake-IP 或走代理的远程 DNS），避免由本机直连公共 DNS。

## 改完配置后复测仍泄露？重点排查这 4 处

1. **浏览器内置安全 DNS 仍在绕路**：Windows 上 Chrome / Edge 即使客户端已开 TUN，如果浏览器启用了自带安全 DNS 且指向本地运营商，依然会直接漏出本地解析器。
2. **规则分流回落、智能 DNS 或多宿主并发抢答（复测反复震荡）**：如果多次复测时结果在“未泄露”与“疑似泄露”之间来回跳动，常见原因有三类：软路由（如 PassWall 等）智能 DNS 或代理分流规则把未收录的随机检测子域回落给了本地运营商 DNS；配置里的 `fallback` / 默认 `nameserver` 混入了本地运营商 DNS；或 Windows SMHNR 同时向物理网卡发包。优先改用 Fake-IP，或将未命中规则的域名统一交由远端代理 DNS 解析。
3. **手机端 App 内置浏览器（WebView）与私人 DNS**：在 X、微信、Telegram 等 App 内置 WebView 里测试时，既受分应用绕过影响，又容易残留旧连接与 DNS 缓存。建议点右上角改用系统 Chrome / Safari 打开复测；确认代理 App 未把浏览器或宿主应用放进“绕过代理”名单，Android 端同时检查是否开启了冲突的运营商私人 DNS。
4. **旧缓存与旧连接未刷新**：修改 DNS 或分流配置后，桌面端建议重启代理连接并清理系统 DNS 缓存（Windows 可执行 `ipconfig /flushdns`）后新开标签页复测；手机端建议开关一次飞行模式或彻底退出重开 App 再测。

## 同页复测确认

改完配置后回到 [DNS 泄露检测](/dns-leak-test/) 重新检测。页面会自动对比上一次记录并标出已消失的解析器。当列表中不再出现本地宽带运营商、结论转为 **未泄露** 时，说明 DNS 链路已经收口。
