---
title: "检测说明：DNS、WebRTC 与 IPv6 泄露判断及隐私说明"
h1: "检测说明"
description: "全面说明 DetectRadar（检测雷达）的检测范围与判断口径：涵盖出口 IP 住宅与机房识别、DNS/WebRTC/IPv6 泄露判据、公开黑名单与 Cloudflare Radar 数据来源、终端 curl/dig 与 AI 助手自检用法、隐私边界及常见问题解答，免费免注册。"
canonical: "/about/"
locale: "zh-CN"
ogImage: "/og-about.png"
pageType: "article"
datePublished: "2026-10-23"
dateModified: "2026-12-30"
hasFaqs: true
---

DetectRadar（中文名：检测雷达）是一款免费、免注册的开源 IP 纯净度与网络环境检测工具。打开网页就能查看你当前的出口 IP 类型（如数据中心、住宅固网、综合运营商、移动蜂窝等）、ASN 与近 30 天网段真人占比、时区和语言对不对得上、有没有 DNS / WebRTC / IPv6 泄露，以及浏览器指纹是否正常。下面说明各项结果是怎么判断的；如需按具体异常查看分客户端修复步骤，可前往[排障指南](/guides/)；Mac 菜单栏日常查看出口与泄露可使用 [DetectRadarBar](/macos/)；如需嵌入博客或论坛签名档的实时访客图片，可前往[动态访客卡片](/card/)；如需 JSON 接口、终端命令行或 AI 编程助手接入，请看[开放 API 与终端工具](/developers/)。

## 检测哪些内容

- **出口 IP、原生 / 广播 / 租借归属与线路类型**：
  - 查看出口地区、运营商与 ASN（双栈连通时同时列出 IPv4 与 IPv6 出口并在标题行标注 `IPv4 优先` / `IPv6 优先`），区分普通家庭或办公宽带（住宅固网 / 住宅卫星 / 综合运营商 / 移动蜂窝 / 企业网络 / 教育网等）、云服务器/数据中心（`hosting`）与 Apple 官方发布的 `iCloud 专用代理`（归为独立的 `隐私中继` 类型：严格模式下仅落中圈黄、日常模式转为外圈蓝提示，不按恶意代理/VPN 判红，也不触发低真人网段扣档）。
  - 对照五大区域互联网注册管理机构（ARIN / RIPE NCC / APNIC / LACNIC / AFRINIC）官方注册表、BGP/RPKI 路由归属与当前地理定位判断 `原生 IP`、`广播 IP`（含云厂商跨区部署）、`租借段`（检出跨组织租借特征）、`全球节点`（Anycast 共享边缘网络豁免）或 `归属待确认`（国家/地区经统一归一化，中国大陆与港澳台严格独立）。
  - 展示 Cloudflare Radar 近 30 天所属 ASN 的网段真人占比（HTTP 人类流量占比，仅作网段背景参考，非单 IP 评分），并核对公开黑名单与 Tor 出口节点（绝不主动扫描或评估用户开放端口）。
- **[IP 检测](/ip/)**：
  - 支持核验本机当前出口及任意公网 IPv4 / IPv6 地址（`GET /api/v1/ip/lookup?ip=<ip>`，亦支持 `/ip/?q=<ip>` 直链分享）：基于离线编译的 BGP/RIR/ASN 情报库与实时公开黑名单 / Tor 列表，展示网络属性、注册归属（原生 / 广播 / 租借 / 全球节点）、所在网段与 BGP 规模、地理定位与 6 项公开信誉核验矩阵，并可在当前浏览器会话内对比多个已查 IP。
- **连接特征**：在同一探测窗口对比浏览器应用延迟与服务端 TCP 延迟（延迟差），并通过服务端只读内核查询对端 TCP MSS 换算估算 MTU（IPv4 按 MSS+40、IPv6 按 MSS+60）。输出非互斥标签（`未见明显异常`、`疑似 VPN`、`疑似代理`、`无法判断`；两项正向特征同时命中时合并标为 `疑似代理 / VPN`）。在严格模式下，连接特征提示与跨区广播 IP 均作为外圈蓝提示，封顶 `S` 级（不降级至 `B/C/D`），只有均无提示且连接特征正常时才会评为 `SS`；日常模式下免评。
- **[出口分流检测](/split-routing-test/)**：
  - 独立专项工具页，由浏览器并发请求 AI、社交媒体、跨境支付、技术社区、开发工具、加密货币、预测市场与国内代表站点（共 34 站：`ChatGPT`、`Claude`、`Grok`、`Perplexity`、`OpenRouter`、`Midjourney`、`X`、`Discord`、`Medium`、`Substack`、`Wise`、`Revolut`、`Lemon Squeezy`、`Polar`、`LINUX DO`、`NodeSeek`、`V2EX`、`Product Hunt`、`Stack Overflow`、`npm`、`AWS`、`GitLab`、`Docker Hub`、`Notion`、`Cloudflare`、`OKX`、`Coinbase`、`Kraken`、`Bitget`、`Polymarket`、`Metaculus`、`腾讯`、`字节跳动`、`网易`）的公开回显接口，以按出口聚合、组内按分类排齐的平面分叉图展示实际出口 IP 与往返延迟，并在 Cloudflare 节点出口自动标注 `WARP` 标签。
  - 对支持 HTTP/3 的站点自动发起同站二次复测，检出「经 HTTP/3（UDP）绕过代理」的站点（在对应泄露出口下方单列 `绕过代理` 行并标注 `HTTP/3`，不影响本地上次对比）。
  - 通过本站严格限流的纯离线归属接口（`POST /api/v1/split/exits`，单次限 8 个 IP，仅读本地 `ip2region` 与 `IP2Location MMDB`，不触碰外部 API 且不留存）补全各出口的城市、运营商与 ASN，支持在本地自动保留上次快照比对出口变化（`localStorage`），并可同屏接入终端出口与 **`+AI 与平台地区`**（读取本机 `TUN / Fake-IP / 系统代理 / PAC / HTTPS_PROXY` 状态，原生 TLS 探测 Claude Code / Codex / Antigravity 及 Claude / GPT / Gemini API，并核对 Google / Apple / Cloudflare 地区认定；仅反映网络与地区层事实，不含流媒体解锁、网页人机验证与账号风控）。
- **时区与语言**：核对浏览器时区、常用语言是否与出口地区一致。页面显示的 CPU、内存等设备参数仅作参考，不计入异常。
- **网络泄露**：检查 DNS、WebRTC 和 IPv6 有没有绕开当前出口，走回本地宽带或其他线路。
- **浏览器指纹**：检查网页绘图与音频接口（Canvas / Audio）有没有被插件改写、是否存在自动化脚本标记，以及 WebGL 显卡型号与操作系统是否相符（只核对系统，不对照出口地区）。
- **SS–D 纯色分级、严格 / 日常模式与本地「和上次比」**：
  - 首页以四象限三环异常扫描直接定级（`SS` / `S` / `A` / `B` / `C` / `D`，信息不足为 `?`），无黑盒 0–100 权重。默认「严格模式」全面校验出口类型、低真人网段（机房 `<10%`）、时区、语言、指纹 Hook 与连接特征，最高可评 `SS`；「日常模式」聚焦泄露、多重黑名单、代理/Tor 标记与 WebGL/`webdriver` 异常，免评时区、语言、指纹 Hook、低真人网段与连接特征并将机房出口转为外圈提示，最高封顶 `S`（完整触发对照表见 [SS–D 评级与模式说明](/guides/understanding-score-and-modes/)）。
  - 近期检测快照仅保存在当前浏览器本地（不上传服务器），切换节点或调整配置重测时自动展示「和上次比」变化并在雷达上标出上一次落点虚影；若连续两次命中同类泄露，还会提示优先检查本地代理或浏览器设置。

<h2 id="dns">DNS 泄露怎么判断</h2>

[DNS 泄露检测](/dns-leak-test/)每次都会使用全新随机域名，避开浏览器和系统缓存，直接看是哪台 DNS 服务器在替你解析。

- **泄露**：测到了跨地区（中国大陆与港澳台分开算）接入网运营商的本地 DNS；或当前为机房/代理出口，却测到了不同 ASN 的同地区接入网运营商 DNS；或递归 DNS 在向权威服务器查询时附带了 RFC 7871 EDNS Client Subnet（ECS）公网网段且该网段归属跨地区或绕过代理的本地接入网运营商（例如公共 DNS 转发了本地宽带网段）。
- **未泄露**：同地区直连接入网；或测到 Cloudflare、Google、Quad9、OpenDNS、NextDNS、Control D、AdGuard、Mullvad DNS、阿里 DNS、腾讯 DNSPod 等公共 DNS 与常规机房 DNS 且未附带暴露本地接入网的 ECS 网段（注意：Google Public DNS 等公共 DNS 仅在开启 ECS 转发且未匿名化客户端子网时才会携带 ECS）。
- **无 DNS 结果 / 无法判断**：请求被插件或网络拦截导致没有记录时显示「无 DNS 结果」；缺少归属信息或采样不完整时显示「无法判断」。

<h2 id="webrtc">WebRTC 泄露怎么判断</h2>

WebRTC 是浏览器自带的音视频直连功能，有时会绕开代理透出本机 IP。[WebRTC 泄露检测](/webrtc-leak-test/)通过自建同域 RFC 5389 UDP STUN 服务（`stun:detectradar.com:3478`）在浏览器本地收集 ICE 候选（不依赖第三方 Google STUN，避免大陆直连被阻断或分流路径不一致），核对暴露出的公网地址是否与当前出口同地区、同运营商，并展示局域网内网与 mDNS 状态（不留存记录）。

- **泄露**：暴露出跨地区（中国大陆与港澳台分开算）或跨运营商的公网 IP，或绕过代理漏出本机地址（包括代理只管了 IPv4 却漏出原生 IPv6）；若当前页面走直连宽带/移动出口，而 WebRTC 反而经代理或机房节点暴露了公网 IP，也会判为「泄露」并单独标注为**反向分流**，提示核对代理分流规则或限制浏览器 WebRTC 公网候选。
- **未泄露**：公网 IP 与出口一致；同运营商直连下的 IPv4/IPv6、共享出口或同网段临时 IPv6；仅看到局域网内网地址或浏览器隐藏真实 IP 后生成的 `*.local` 地址；或已关闭 WebRTC。
- **无法判断**：测到了公网 IP，但未能获取当前出口或归属信息进行比对。

<h2 id="ipv6">IPv6 泄露怎么判断</h2>

[IPv6 泄露检测](/ipv6-leak-test/)与首页综合检测都会同时测试纯 IPv4 与纯 IPv6 两条线路，分别查看实际出口。

- **泄露**：IPv6 经跨地区接入网运营商直连；或 IPv4 为机房/代理出口，而 IPv6 经不同 ASN 的本机接入网运营商直连。
- **未泄露**：只通 IPv4 或只通 IPv6；同地区直连双栈；或 IPv6 走机房/分流节点（如 WARP）。
- **无法判断**：IPv4 与 IPv6 两条线路均未连通，或跨地区/代理出口下 IPv6 归属类型未分类。
- **链路 MTU 佐证**：当 IPv4 与 IPv6 探测节点均观测到未封顶的估算 MTU 且一侧低于 `1492`、另一侧不低于 `1492`（差值 ≥ 20）时，页面会额外给出双栈封装不一致的传输层佐证，但不改变上述泄露判定口径。

<h2 id="connection">连接特征怎么判断</h2>

首页「网络身份」卡片会在当前连接上观察两个相互独立的传输层维度——同窗口**延迟差**（应用延迟与服务端 TCP 延迟之差）与由对端 TCP MSS 换算的**估算 MTU**（IPv4 按 `MSS+40`、IPv6 按 `MSS+60`）。因为两个维度彼此正交，所以输出采用**非互斥多标签**（例如套了 WireGuard 出口的代理节点可同时命中两项，在雷达外圈合并标为 `疑似代理/VPN`）：

- **未见明显异常**：延迟差与估算 MTU 均已采齐，且未触发明显 VPN 或代理中转特征（若已被识别为移动蜂窝网络或命中探测节点网卡 MTU 上限封顶，低 MTU 或封顶读数不会误报异常）。
- **疑似 VPN**：机房/托管出口估算 MTU 低于 `1492`，或低 MTU 与代理延迟差同时命中，常见于开启了 VPN、WireGuard、WARP、IPsec、OpenVPN 等加密隧道工具。
- **疑似代理**：同窗口内延迟差达到 `max(30 ms, 服务端 TCP 延迟 × 20%)`，说明网页响应比直连慢了一截，TCP 连接疑似在代理节点拆断重连。
- **无法判断**：延迟差或估算 MTU 缺失且未触发其他正向特征时显示，避免将采样不完整当作无异常。

局限性说明与评级边界：当探测服务器所在云网络自身网卡 MTU 低于 `1500`（如部分云机房 `1460`）时，读数触顶会被标记为节点封顶截断；当前实现仅观察延迟差与 MSS/MTU，不做操作系统 TCP 指纹判定；「未见明显异常」也不等于一定是直连或未使用代理。在首页评级中，连接特征仅用于严格模式下区分 `S` 与 `SS`（命中 `疑似代理` / `疑似 VPN` 或未采齐时最高评为 `S`，绝不因此降级到 `B/C/D`），在日常模式下免评。

<h2 id="boundaries">局限性与隐私保护</h2>

- 首页综合环境、连接特征与 DNS / WebRTC / IPv6 泄露检测仅针对你当前这一条网络连线；如需核查任意公网 IPv4 / IPv6 的网络属性、注册归属与公开黑名单，请使用独立的[IP 检测](/ip/)页面（仅接受全球公网地址，拒绝内网与保留网段）。
- 结果写着「未见明显异常」，只代表这次各项信息彼此对得上、没发现泄露，不保证目标网站不会风控；DetectRadar 只做检测，不提供代理或改指纹功能。
- Canvas 绘图结果在浏览器本地算成不可逆哈希后再提交（不上传原始画面），Audio 仅核对原生接口是否被改写，WebGL 仅提交显卡渲染器型号用于核对操作系统；分享文字与截图也在本地生成并自动隐藏完整 IP。详情见[隐私政策](/privacy/)和[服务条款](/terms/)。

<h2 id="sources">数据来源与项目背景</h2>

- **地理与 ASN 归属**：综合离线编译的 BGP / RPKI / RIR（ARIN / RIPE NCC / APNIC / LACNIC / AFRINIC）与 PeeringDB 网络情报库、IP2Location / DB-IP 离线地理库、ip2region（中国大陆省市与运营商）、Apple 官方 `iCloud Private Relay` 出口段列表与 Cloudflare 官方 `WARP` 出口段列表；离线未高置信覆盖的少数网段按需触发受每日配额保护的远程补全，且绝不覆盖已确定的离线结论。
- **公开信誉**：核对 Spamhaus、SpamCop、Barracuda、DroneBL 公开黑名单与 Tor 官方出口列表（绝不主动扫描或探测用户端口）。
- **网段真人占比**：来自 Cloudflare Radar 近 30 天 ASN 维度 HTTP 人类流量统计（经服务端 Redis 缓存 24 小时），仅反映所属网段整体构成；严格模式下机房出口且占比 `< 10%` 会触发中圈提示（低真人网段）。
- **DNS、STUN 与双栈实测**：基于自建权威 DNS（CoreDNS + DNSTap）、同域 RFC 5389 UDP STUN 服务（`3478/udp`）与独立纯 IPv4 / 纯 IPv6 接入点（`4.detectradar.com` / `6.detectradar.com`）直接观测。
- **关于本站**：DetectRadar（检测雷达）是由独立开发者维护的开源网络诊断工具，全部源码以 MIT 协议公开在 <a href="https://github.com/harrisonwang/detect-radar" target="_blank" rel="noopener noreferrer">GitHub</a>。全站免费、免注册，不销售代理服务，也无弹窗广告。

<h2 id="cli">终端查询与 AI 助手</h2>

排查终端、Git 或 AI 编程工具走错代理时，可以直接用系统自带的 `curl` 和 `dig` 查看当前终端的出口 IP 与 DNS：

### 1. 查看终端出口（IPv4 / IPv6）

```bash
curl -sS https://detectradar.com
curl -sS https://4.detectradar.com
curl -sS https://6.detectradar.com
# 输出已隐藏完整 IP 的论坛表格（Markdown / BBCode）
curl -sL "https://detectradar.com/?format=md"
```

命令行直接请求根路径会返回纯文本出口摘要（英文输出可访问 `https://detectradar.com/en/` 或加 `?lang=en`），包含黑名单状态与服务端观测到的 TCP 估算 MTU（无应用层延迟差）；需要发到论坛或贴进笔记时，加 `?format=md` 或 `?format=bbcode` 可直接输出 Markdown 表格或 BBCode（默认自动隐藏完整 IP，需要显示完整地址可再加 `&mask=0`）。需要 JSON 结构化字段时可请求 `/api/v1/ip`（查当前连接，同样支持 `4.detectradar.com` 与 `6.detectradar.com`，可选 `connection` 字段返回 `peer_mss`、`est_mtu` 与单链路特征）或 `/api/v1/ip/lookup?ip=<公网IP>`（查任意公网 IPv4 / IPv6，按 IP 限流 40 次/分钟）。返回内容包含地区、运营商、ASN、路由归属 `ip_origin`（`native` / `broadcast` / `cloud_region` / `leased` / `anycast` / `unknown`）、标准网络用途 `usage_type`（`residential` / `hosting` / `cellular` / `business` / `education` / `government` / `traveler` / `isp` / `unknown`，统一使用 `hosting` 而不再返回 `datacenter`）、接入形态 `access_type`（`fixed` / `mobile` / `satellite` / `dialup` / `unknown`）、辅助标签 `side_tags`（如 `dual_isp` / `single_isp` / `warp` / `icloud_private_relay` / `cdn`）与三态匿名标记 `privacy`（`true` / `false` / `null`）。响应固定不走客户端缓存，切换代理后再查会立刻看到新出口。

### 2. 浏览器与终端双端出口对比（含分流页 `+AI 与平台地区`）

怀疑浏览器走了代理但终端仍在直连（或反之）时，可在[首页](/)「网络身份」卡片点「对比终端 IP」或在[出口分流检测](/split-routing-test/)点「测终端与 AI 连通」，生成一个 15 分钟有效的一次性短码并在终端执行：

```bash
# 仅对比双端出口 IP 与估算 MTU
curl -sS https://detectradar.com/c/<配对码>

# 「+AI 与平台地区」：顺带核查本机代理链路、AI 连通性与平台地区认定（macOS / Linux）
curl -fsSL https://detectradar.com/c/<配对码>.sh | sh

# Windows（cmd 或 PowerShell 通用）
powershell -c "irm https://detectradar.com/c/<配对码>.ps1|iex"
```

基础命令会直接在终端输出双端 IP、归属地、ASN、类型、估算 MTU 差异与常见分流排查提示，并在首页「网络身份」卡片内展开单行终端对比结果条展示终端出口与一致性结论；在「`+AI 与平台地区`」模式下，绑定短码的只读脚本（macOS/Linux `/c/<配对码>.sh`、Windows `/c/<配对码>.ps1`，亦兼容 `/c/probe.sh` 与 `/c/probe.ps1`，均支持点开先审源码）还会读取本机代理状态（脱敏，绝不上传代理账密或 API Key）、原生 TLS 探测 Claude Code / Codex / Antigravity 与 Claude / GPT / Gemini API 鉴权层响应，并检测 Google（通过 YouTube 页面上下文，仅读地区不测解锁）、Apple 与 Cloudflare 三个平台对终端出口的地区认定（`platform_regions`），经 `POST /c/<配对码>`（16KB 体积上限与严格字段清洗）将结果直接汇入分流页终端分支，可分清「可用」「地区不支持」「访问受限」「证书异常」「超时 / 无法连接」及平台地区是否与出口地区一致（仅反映网络与地区层事实，不含网页人机验证与账号风控）。

### 3. 终端检测 DNS 出口

```bash
# 1. 创建一次性探测域名
curl -sS -X POST https://detectradar.com/api/v1/leaks/dns \
  -H "Content-Type: application/json" -d '{}'

# 2. 用返回的 test_domain 触发一次真实解析
dig +short "r1.<test_domain>"

# 3. 等待 1–2 秒后，用返回的 id 取回实际捕获到的 DNS 服务器列表
curl -sS "https://detectradar.com/api/v1/leaks/dns/<id>"
```

单测未绑定 `scan_id` 时，若未捕获到解析记录 `assessment.state` 为 `unobserved`，捕获到记录但未绑定出口时为 `unknown`；若解析器查询附带了公网 EDNS Client Subnet（ECS），对应 `dns_servers` 条目还会返回可选 `ecs` 对象（含 `subnet`、`country`、`isp`、`asn`、`network_type`、`suspect`）。可把 `dns_servers` 和当前出口对照，或提交 `{ exit: { ip, country, network, asn, type }, resolvers, observed_rounds: 1, total_rounds: 1 }` 给 `POST /api/v1/leaks/dns/assessment` 拿标准结论（`exit.network` 取 `/api/v1/ip` 的 `isp`/`org`，`exit.type` 填 `access` / `hosting` / `proxy`，`resolvers` 填 `dns_servers`）。

### 4. 让 AI 助手自动排查

把 <span class="break-all">[https://detectradar.com/SKILL.md](/SKILL.md)</span> 发给 Antigravity、Claude Code 或 Codex，就能自动跑完终端出口、双栈 IPv6、DNS 泄露及原生 TLS AI 连通性检查，并可配合 `/c/<配对码>` 将脱敏结果同步到网页。终端接口免鉴权并按 IP 限流（请勿高频轮询），且测不到网页端应用延迟差、浏览器 WebRTC、时区语言与指纹，排查网页环境请直接打开首页检测。
