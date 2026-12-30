---
name: detectradar
description: 用 DetectRadar（检测雷达）免费接口排查终端出口 IP（IPv4/IPv6）、住宅/机房属性、网段真人占比与 DNS 泄露，用简洁中文向用户汇报并按需引导网页复测。
---

# DetectRadar（检测雷达）终端自检指南（SKILL.md）

给具备终端执行能力的 AI 助手（Antigravity、Claude Code、Codex、OpenClaw 等）直接照着跑，不用装任何客户端，全接口免鉴权。
English version: https://detectradar.com/en/SKILL.md

- **能测什么**：当前终端的出口 IP（IPv4 / IPv6）、任意指定公网 IPv4 / IPv6 的网络属性与公开信誉（`/api/v1/ip/lookup?ip=<ip>`）、地区/运营商/ASN、基于五大 RIR 与 BGP/RPKI 的原生/广播/租借 IP 归属、住宅/数据中心/移动蜂窝等网络属性、所属 ASN 近 30 天网段真人占比、TCP 估算 MTU 链路特征、实际使用的 DNS 服务器，以及配合网页端一次性短码（`/c/<code>`）对比浏览器与终端出口差异。
- **测不到什么**：拒绝私网/保留地址；也测不到网页端多站点出口分流视图、应用层延迟差、浏览器 WebRTC、时区/语言一致性和指纹。

---

## 按需执行（别多跑）

### 1. 看代理环境变量（严禁打印账号密码）

只确认有没有设代理和协议/端口，如果值里带 `user:pass@` 必须先脱敏再给用户看：

```bash
env | grep -iE '^(http|https|all|no)_proxy=' | sed -E 's#://[^/@]+@#://***@#g' || echo "(未设置代理变量)"
```

### 2. 查终端出口（默认 + IPv4 / IPv6）

```bash
# 当前终端默认出口（走代理变量；多语言可选 ?lang=zh|en|de|ja）
curl -sS -m 5 https://detectradar.com/api/v1/ip

# 分别测纯 IPv4 / 纯 IPv6（排查 IPv6 绕过代理直连）
curl -sS -m 5 https://4.detectradar.com/api/v1/ip
curl -sS -m 4 https://6.detectradar.com/api/v1/ip || echo "(无 IPv6 连通)"

# 查任意指定公网 IPv4 / IPv6（限流 40 次/分钟；网页直链：https://detectradar.com/ip/?q=<ip>）
curl -sS -m 5 "https://detectradar.com/api/v1/ip/lookup?ip=1.1.1.1"

# 需要直接输出发帖用的脱敏表格时，可拉取 Markdown 或 BBCode（加 &mask=0 显示完整 IP）
curl -sS -m 5 "https://detectradar.com/?format=md"

# 需要对照「绕过环境变量直连」时再跑这一条
curl --noproxy '*' -sS -m 5 https://detectradar.com/api/v1/ip
```

**常见报错直接翻成大白话：**
- `curl: (7) Failed to connect to 127.0.0.1...` → 环境变量指到了没开启的本地代理端口（代理关了或端口变了）。
- `curl: (28) Operation timed out` → 终端连接超时（未走代理被阻断，或节点不通）。
- `curl: (6) Could not resolve host` → 终端 DNS 解析失败。

### 3. 查终端 DNS 泄露（仅怀疑 DNS 绕过代理时才跑）

每次生成一次性随机子域，不受旧缓存影响：

```bash
resp=$(curl -sS -m 5 -X POST https://detectradar.com/api/v1/leaks/dns -H "Content-Type: application/json" -d '{}')
id=$(printf '%s' "$resp" | sed -n 's/.*"id":"\([^"]*\)".*/\1/p')
domain=$(printf '%s' "$resp" | sed -n 's/.*"test_domain":"\([^"]*\)".*/\1/p')

dig +short "r1.${domain}" >/dev/null && sleep 2
curl -sS -m 5 "https://detectradar.com/api/v1/leaks/dns/${id}"
```

说明：单跑这 3 步时，若无解析记录到达 `assessment.state` 为 `unobserved`，捕获到记录但未绑定出口时为 `unknown`；若解析器附带了公网 EDNS Client Subnet（ECS），`dns_servers` 内会多出可选 `ecs` 对象（`subnet`/`country`/`isp`/`asn`/`network_type`/`suspect`）。拿 `dns_servers` 对照第 2 步的出口归属判断，或把 `{ exit: { ip, country, network, asn, type }, resolvers, observed_rounds: 1, total_rounds: 1 }` 发给 `POST https://detectradar.com/api/v1/leaks/dns/assessment` 拿标准结论（`exit.network` 取 `isp`/`org`，`exit.type` 可填 `access` / `hosting` / `proxy`，`resolvers` 填 `dns_servers`）。

### 4. AI 可用性检测与回传网页（当用户排查 Claude Code / Codex / Antigravity 或提供 `/c/<code>` 口令时）

只测原生 TLS 到接口层的网络与地区放行（不含账号风控，绝不伪造浏览器指纹或访问登录页）：

```bash
# 按需探测（无 Key 仅看鉴权层响应与耗时）
curl -sS -m 5 -o /dev/null -w "anthropic=%{http_code} %{time_starttransfer}s\n" "https://api.anthropic.com/v1/models"
curl -sS -m 5 -o /dev/null -w "openai=%{http_code} %{time_starttransfer}s\n" "https://api.openai.com/v1/models"
curl -sS -m 5 -o /dev/null -w "openai_auth=%{http_code} %{time_starttransfer}s\n" "https://auth.openai.com/.well-known/openid-configuration"
curl -sS -m 5 -o /dev/null -w "gemini=%{http_code} %{time_starttransfer}s\n" "https://generativelanguage.googleapis.com/v1beta/models?key=invalid"
curl -sS -m 5 -X POST -H "Content-Type: application/json" -d '{}' -o /dev/null -w "antigravity=%{http_code} %{time_starttransfer}s\n" "https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist"
```

- 正常放行参考：Anthropic / OpenAI / CloudCode 返回 JSON `401`、`auth.openai.com` 返回 JSON `200`、Gemini `?key=invalid` 返回 JSON `400`（`API_KEY_INVALID`）均代表**可用**；返回地区不支持文案为**地区不支持**；非业务 JSON `403`/WAF 验证为**访问受限**。
- 如果用户提供了网页端配对短码 `<code>`：
  - 仅对比出口：`curl -sS https://detectradar.com/c/<code>`
  - 附带本机链路、AI 可用性与平台地区回传网页：用 `POST https://detectradar.com/c/<code>` 提交脱敏 JSON（`{ "source": "agent", "os": "macos|linux|windows", "proxy": { "mode": "direct|system_proxy|pac|tun|tun_and_proxy|env_proxy|unknown", "system_host": "...", "tun_active": false, "fake_ip_dns": false, "env_proxy": "...", "cli_mismatch": false }, "ai_probes": [ { "id": "claude_code|codex|antigravity|claude_api|gpt_api|gemini_api", "status": "available|geo_blocked|restricted|tls_error|timeout|unreachable|unknown", "http_status": 401, "latency_ms": 180 } ], "platform_regions": [ { "id": "google|apple|cloudflare", "country": "US" } ] }`），其中 `platform_regions` 为可选（仅查平台地区认定、不测流媒体解锁；服务端会自动与终端出口地区比对填出 `status`: `ok|mismatch|unavailable`），绝不上传代理账密或 API Key。

---

## 字段口径与判断标准（照这条读，别自己编）

| 项目 | 准确含义 / 判定口径 |
| --- | --- |
| `usage_type` | 标准 Schema 5 枚举：`residential`（住宅固网；配合 `access_type=satellite` 为住宅卫星）、`hosting`（数据中心）、`cellular`（移动蜂窝）、`business`（企业网络）、`education`（教育网）、`government`（政府机构）、`traveler`（公共热点）、`isp`（综合运营商）、`unknown`（未知）；统一使用 `hosting` 而**没有** `datacenter`；搭配 `access_type`（`fixed`/`mobile`/`satellite`/`dialup`/`unknown`）、`side_tags`（`dual_isp`/`single_isp`/`warp`/`icloud_private_relay`/`cdn`）与三态 `privacy` 对象（`true`/`false`/`null`） |
| `ip_origin` | 可选，基于五大 RIR 与 BGP/RPKI 注册归属及离线定位比对得出的归属对象：`status` 为 `native`（原生 IP）、`broadcast`（跨区广播）、`cloud_region`（云跨区部署）、`leased`（租借段）、`anycast`（全球节点）或 `unknown`（归属待确认），附 `rir`、`registry_country`、`geo_country`、`asn_country` 与 `cross_rir`；不保证流媒体解锁或绕过风控 |
| `human_ratio` | Cloudflare Radar 近 30 天**所属 ASN 网段**的网段真人占比（HTTP 人类流量百分比，`0–100`）；只作网段参考，**不是单个 IP 的评分**；没返回说明该网段暂无数据 |
| `connection` | 可选，当前单次 TCP 连接观测到的 `peer_mss`、`est_mtu`（IPv4 按 `MSS+40`、IPv6 按 `MSS+60`）、`mtu_clamped` 与链路特征（`suspected_tunneling` 疑似 VPN）；无应用层延迟差，未触发异常不证明未走代理 |
| `is_vpn` / `is_proxy` / `privacy` | 默认由离线 Schema 5 情报库直接判定；三态字段 `privacy.*` 为 `null` 表示未标记，别说成“绝对不是代理”。仅离线未覆盖的少数回退网段才在 `?deep=true` / 首页扫描时触发受每日配额保护的远程补全 |
| **DNS 泄露** | **判泄露条件（Policy v3）**：抓到与出口不同地区（大陆与港澳台分开算）的接入网运营商 DNS（`network_type == "access"`），**或**当前为机房/代理出口却抓到不同 ASN 的同地区接入网运营商 DNS，**或**递归 DNS 附带的公网 EDNS Client Subnet（`ecs`）暴露了跨区/旁路本地接入网（`ecs-cross-region-isp` / `ecs-proxy-isp-bypass`）。同地区直连，以及未暴露本地接入网 ECS 的 Cloudflare/Google/Quad9/OpenDNS/NextDNS/Control D/AdGuard/Mullvad/阿里/DNSPod 等公共 DNS 和常规机房 DNS，**均不算泄露** |
| **IPv6 泄露** | **判泄露条件**：IPv6 经跨地区（大陆与港澳台分开算）接入网运营商直连，**或** IPv4 为机房/代理出口而 IPv6 经不同 ASN 的同地区接入网运营商直连。仅 IPv4、仅 IPv6、同地区直连双栈以及机房/WARP 双栈分流**均不算泄露** |

---

## 给用户汇报的 4 条规矩

1. **先说清测的是哪条路**：比如「当前终端走了 `HTTPS_PROXY`」或「终端未设代理直连」，别把终端结果当成浏览器结果。
2. **默认隐藏完整 IP**：对外或工单摘要里写成 `203.0.*.*` / `2001:db8:*`，除非用户明确要看完整地址。
3. **别刷接口**：禁止循环或后台轮询；默认优先使用不消耗深扫配额的接口。
4. **浏览器问题引导去网页复测**：别把“未见明显异常”说成“保证不被风控”；涉及连接特征（延迟差与估算 MTU）、网页风控、WebRTC、时区/语言或指纹时，在结尾给对应直达链接：
   - 综合检测：https://detectradar.com/
   - IP 检测（查任意公网 IP）：https://detectradar.com/ip/
   - 出口分流检测：https://detectradar.com/split-routing-test/
   - DNS 泄露：https://detectradar.com/dns-leak-test/
   - WebRTC 泄露：https://detectradar.com/webrtc-leak-test/
   - IPv6 泄露：https://detectradar.com/ipv6-leak-test/
   - 排障指南：https://detectradar.com/guides/
   - DetectRadarBar（macOS 菜单栏）：https://detectradar.com/macos/
   - 代理面板模块：https://detectradar.com/panels/
   - 动态访客卡片：https://detectradar.com/card/
   - 开放 API 与终端工具：https://detectradar.com/developers/

---

## 推荐回复格式（说人话，别直接丢原始 JSON）

```text
终端出口检测结果（已命中 HTTPS_PROXY，未测浏览器环境）：
- IPv4 出口：203.0.*.*（美国洛杉矶 · Comcast · AS7922 · 综合运营商）
- 网段真人占比：81.5%（Cloudflare Radar 近 30 天 ASN 统计）
- IPv6 出口：未连通（无 IPv6 泄露）
- DNS 检查：未泄露（抓到 Cloudflare 公共 DNS）
如需核对浏览器时区、语言、WebRTC 或指纹，请打开 https://detectradar.com/ 复测。
```
