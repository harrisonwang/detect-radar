---
guideSlug: "ai-terminal-exit-mismatch"
title: "Claude Code 代理与终端连通性排查（Codex / CLI）"
h1: "浏览器能用但终端不通？Claude Code / Codex / Antigravity 代理与连通性排查"
description: "排查浏览器正常但 Claude Code、Codex、Antigravity CLI 或 API 超时、地区不支持、访问受限与证书异常：核对双端出口、TUN/PAC/系统代理链路与 +AI 连通性。"
tldr: "浏览器正常但终端 CLI 报错，常见是仅开系统代理/PAC 未接管终端，或出口本身触发地区不支持、访问受限与证书异常。在出口分流检测页点击「测终端与 AI 连通」即可一次看清本机链路与各服务状态。"
summary: "排查浏览器能开网页、终端里的 Claude Code / Codex / Antigravity 或 AI API 却超时、地区不支持、访问受限或证书异常的成因与修法。"
category: "routing"
categoryLabel: "终端与分流"
canonical: "/guides/ai-terminal-exit-mismatch/"
locale: "zh-CN"
order: 1
ogImage: "/og-split.png"
datePublished: "2026-12-02"
dateModified: "2026-12-29"
toolHref: "/split-routing-test/"
toolLabel: "打开出口分流检测"
relatedSlugs:
  - "multiple-exit-ips-split-routing"
  - "datacenter-vs-residential-ip"
  - "ip-quality-score-explained"
faqs:
  - question: "为什么浏览器能正常打开网页，但终端里的 Claude Code 或 Codex 一直超时？"
    answer: "桌面代理软件默认常只开启系统代理或 PAC 自动配置，浏览器会自动跟随，而终端里的 Claude Code、Codex、Antigravity CLI、curl 和 Node.js 默认不会读取。在代理客户端开启 TUN 模式，或在终端显式设置指向本地混合端口的 HTTP_PROXY 与 HTTPS_PROXY 即可。"
  - question: "Node.js 写的 AI CLI 该设 HTTP_PROXY / HTTPS_PROXY 还是 ALL_PROXY=socks5://？"
    answer: "优先同时设置指向客户端混合端口的 HTTP_PROXY 和 HTTPS_PROXY（例如 http://127.0.0.1:7890）。部分基于 Node.js / undici 的 CLI 对 socks5:// 形式的 ALL_PROXY 兼容性较弱；如果同时配置 ALL_PROXY，建议用 socks5h:// 让域名解析也走远端。"
  - question: "怎么快速确认当前终端或 Claude Code 实际走的是哪个出口 IP？"
    answer: "直接在报错的同一终端运行 curl -sS https://detectradar.com 查看当前终端出口 IP、ASN 与黑名单状态；或在出口分流检测页点击「测终端与 AI 连通」，同屏对照浏览器与终端出口、本机代理模式（TUN / 系统代理 / 直连）以及 Claude / Codex / Antigravity 六项原生 TLS 连通状态。"
  - question: "给终端配代理变量时，NO_PROXY 建议保留哪些地址？"
    answer: "建议保留 localhost,127.0.0.1,::1（以及局域网内网段或私有仓库域名），避免本地开发服务、本地 MCP 服务或回环回调请求被误送进外部代理。"
---

## 为什么浏览器正常，终端或 AI 工具却报错？

桌面代理客户端默认只配置系统 HTTP/SOCKS 代理或 PAC 自动配置。Chrome、Safari、Edge 会自动读取这些设置，但终端里的 `curl`、`git`、Node.js、Python 以及 Claude Code、Codex、Antigravity CLI 通常不会自动继承系统代理或 PAC，常见会出现三类问题：

| 现象 | 常见原因 | 直接表现 |
| --- | --- | --- |
| 浏览器在海外，终端仍在本地直连 | 仅开系统代理或 PAC，未开 TUN 且未设 `HTTP_PROXY` / `HTTPS_PROXY` | 终端连接超时、无法连接，或命中服务地区限制 |
| 双端都走了代理，但国家不同 | 浏览器按分流规则选了指定节点，终端走了默认组，或 TUN 与系统代理并存 | 网页端与 CLI 端出口地区不一致 |
| 出口一致，但特定 AI 工具/API 仍失败 | 当前出口地区不支持、IP 触发边缘访问受限，或代理抓包引起 TLS 证书异常 | 同一节点下部分服务可连，个别服务报地区不支持或验证拦截 |

## 第一步：一次查清双端出口、本机链路与 AI 连通性

### 1. 同屏对比双端出口与 `+AI 连通性`

1. 打开 [出口分流检测](/split-routing-test/) 点击 **测终端与 AI 连通**（仅核对出口也可在 [DetectRadar 首页](/) 点击 **对比终端 IP**），生成 15 分钟有效的一次性命令。
2. 可先点开「源码」查看只读脚本内容，再复制到报错的终端执行：

```bash
# 分流页「测终端与 AI 连通」（macOS / Linux）
curl -fsSL https://detectradar.com/c/<配对码>.sh | sh

# Windows（cmd 或 PowerShell 通用）
powershell -c "irm https://detectradar.com/c/<配对码>.ps1|iex"

# 仅对比浏览器与终端出口 IP、估算 MTU
curl -sS https://detectradar.com/c/<配对码>
```

执行后，分流页的 `>_ 终端` 分支会直接显示终端出口 IP、本机代理链路标签（如 `TUN · Fake-IP`、`系统代理 :7890`、`未走系统代理`）以及 6 项原生 TLS 探测结果（`AI 工具`：Claude Code / Codex / Antigravity；`AI API`：Claude / GPT / Gemini）。脚本只读不上传代理账密或 API Key。

### 2. 看懂 AI 连通性状态与对应排查方向

| 探测状态 | 含义 | 下一步动作 |
| --- | --- | --- |
| **可用**（附时延） | 当前出口可直达该服务接口层（仅测网络与地区放行，网页版仍可能出现人机验证或账号风控） | 网络链路正常；若仍报错请查账号权限或 API Key |
| **地区不支持** | 服务商拒绝了当前出口所在国家/地区的访问 | 切换至支持地区节点（注意 Codex 与 OpenAI API、Antigravity 与 Gemini API 端点独立，可能一通一不通） |
| **访问受限** | 出口 IP 在边缘侧触发了风控或安全验证 | 更换更干净的节点后重测 |
| **证书异常** | TLS / 证书握手校验失败 | 检查代理客户端的 HTTPS 解密 / MITM 抓包证书或系统代理配置 |
| **超时 / 无法连接** | 链路未通或本地代理端口未监听 | 检查代理是否运行、端口是否正确，或按下方步骤开启 TUN / 配置代理变量 |

### 3. 直接查看终端默认与双栈出口

```bash
# 查看终端默认出口、ASN 与黑名单状态
curl -sS https://detectradar.com

# 分别核对纯 IPv4 与纯 IPv6 出口（若需要 JSON 字段，可查 /developers/）
curl -sS https://4.detectradar.com
curl -sS https://6.detectradar.com
```

如果 `4.detectradar.com` 显示代理节点，而 `6.detectradar.com` 显示本地运营商地址，说明终端 IPv6 未经过代理，可结合 [IPv6 泄露检测](/ipv6-leak-test/) 进一步确认。

## 第二步：按场景修复

### 场景 A：终端仍在本地直连

先查看当前 Shell 是否配置了代理环境变量：

```bash
# macOS / Linux
env | grep -iE '^(http|https|all|no)_proxy='

# Windows PowerShell（测试时请用 curl.exe 而非 curl 别名）
Get-ChildItem Env: | Where-Object Name -match 'proxy'
```

如果没有输出，二选一即可：

1. **开启代理客户端的 TUN / 增强模式**：在 Clash Verge / Mihomo、Surge、Stash 或 v2rayN 中开启 TUN，让操作系统层面的进程流量统一进入代理，不必为每个 CLI 单独配置环境变量。
2. **在当前终端写入环境变量**（端口号改为代理客户端实际监听的混合端口，如 `7890`、`7897` 或 `6152`）：

```bash
# macOS / Linux
export HTTP_PROXY="http://127.0.0.1:7890"
export HTTPS_PROXY="http://127.0.0.1:7890"
export ALL_PROXY="socks5h://127.0.0.1:7890"

# Windows PowerShell
$env:HTTP_PROXY="http://127.0.0.1:7890"
$env:HTTPS_PROXY="http://127.0.0.1:7890"
```

使用 `socks5h://` 而非 `socks5://` 可让域名解析也在代理端完成；若自定义 `NO_PROXY`，记得保留 `localhost,127.0.0.1`，避免本地调试服务被误代理。

### 场景 B：终端与浏览器走到了不同国家，或 TUN 与系统代理并存

打开 [出口分流检测](/split-routing-test/)，在同一张拓扑图里对照浏览器 34 站与 `>_ 终端` 的出口和 AI 连通性：

- 核对代理规则是否为 AI 域名指定了独立策略组，而终端环境变量落到了默认组。
- 如果本机同时开启了 TUN 和系统代理，浏览器和终端可能落到不同端口或策略组，建议开启 TUN 后关闭重复的系统代理。
- 若之前只开启了 PAC 自动配置，绝大多数终端 CLI 不会读取 PAC 规则，建议改开 TUN 或显式设置 `HTTPS_PROXY`。
- 部分基于 Node.js 的 CLI 对 `ALL_PROXY=socks5://...` 兼容性有限，建议同时配置指向混合端口的 `HTTP_PROXY` 与 `HTTPS_PROXY`。

### 场景 C：macOS 日常快检或让 AI 助手自行排查

- **macOS 菜单栏快检**：使用 Mac 时可通过 [DetectRadar for macOS](/macos/)（`DetectRadarBar`）在菜单栏直接确认当前是 `TUN`、`PAC`、`系统代理` 还是 `直连`，展开「AI 连通性」即可按需快检 Claude / OpenAI / Gemini 连通状态（单端连通时会直接标明「仅 API 可用」「仅 Codex 可用」或「仅 Antigravity 可用」，按 `⌘R` 可并发刷新）。
- **AI 助手自检**：将 [SKILL.md](/SKILL.md) 发给 Antigravity CLI、Claude Code 或 Codex，它会自动完成终端环境变量脱敏检查、双栈出口、权威 DNS 及原生 TLS AI 连通性探测，并可配合 `/c/<配对码>` 回传网页；需要脚本集成时也可直接查看 [开放只读 API](/developers/)。

## 第三步：复测确认

改完配置后，在同一终端重新执行 `curl -sS https://detectradar.com` 或重新点一次分流页 **测终端与 AI 连通**。当双端出口对齐且目标服务状态转为 **可用** 时，即可排除本地代理与节点网络层问题（注意：账号风控与网页人机验证仍由目标平台独立决定）。
