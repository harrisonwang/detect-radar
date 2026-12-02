---
guideSlug: "ai-terminal-exit-mismatch"
title: "浏览器能用终端不通？AI 终端代理出口不一致排查"
h1: "浏览器能用但终端不通？Claude Code / Codex / Antigravity CLI 出口排查"
description: "排查浏览器访问正常但 Claude Code、Codex、Antigravity CLI 或 Git 超时与地区受限：核对双端出口 IP、Shell 代理变量与 TUN 路由。"
tldr: "浏览器正常但终端超时或报地区受限，通常是系统代理未接管终端进程，或两者走到了不同节点。用首页的“对比终端 IP”核对双端出口即可快速定位。"
summary: "排查浏览器能开网页、终端里的 Claude Code / Codex / Antigravity CLI 却超时或报地区受限的常见成因与修法。"
category: "routing"
categoryLabel: "终端与分流"
canonical: "/guides/ai-terminal-exit-mismatch/"
locale: "zh-CN"
order: 1
ogImage: "/og-split.png"
datePublished: "2026-12-02"
dateModified: "2026-12-02"
toolHref: "/split-routing-test/"
toolLabel: "打开出口分流检测"
relatedSlugs:
  - "multiple-exit-ips-split-routing"
  - "datacenter-vs-residential-ip"
---

## 为什么浏览器正常，终端却超时或报地区受限？

桌面代理客户端默认只配置系统 HTTP/SOCKS 代理。Chrome、Safari、Edge 会自动读取这项设置，但终端里的 `curl`、`git`、Node.js、Python 以及 Claude Code、Codex、Antigravity CLI 通常不会自动继承系统代理，常见会出现两种割裂：

| 现象 | 常见原因 | 直接表现 |
| --- | --- | --- |
| 浏览器在海外，终端仍在本地直连 | 未开 TUN，且终端未设置 `HTTP_PROXY` / `HTTPS_PROXY` | 终端连接超时、TLS 重置，或命中目标服务地区限制 |
| 双端都走了代理，但国家不同 | 浏览器按分流规则选了指定节点，终端走了默认出口 | 网页端与 CLI 端出现不同地区出口 |

## 第一步：确认浏览器与终端是不是同一个出口

### 1. 同屏对比双端出口

1. 打开 [DetectRadar 首页](/) 或 [出口分流检测](/split-routing-test/)，在出口卡片点击 **对比终端 IP**，生成 5 分钟有效的一次性命令。
2. 复制到报错的终端窗口执行：

```bash
curl -s https://detectradar.com/c/<配对码>
```

终端会直接打印浏览器与终端各自的 IP、地区、运营商/ASN 与估算 MTU，网页上也会同步更新为 **终端一致**、**终端分流** 或 **终端同网段**。

### 2. 直接查看终端默认与双栈出口

```bash
# 查看终端默认出口、ASN 与黑名单状态
curl -s https://detectradar.com

# 分别核对纯 IPv4 与纯 IPv6 出口（若需要 JSON 字段，可查 /card/#api）
curl -s https://4.detectradar.com
curl -s https://6.detectradar.com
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

### 场景 B：终端与浏览器走到了不同国家

打开 [出口分流检测](/split-routing-test/)，对照查看 Claude、ChatGPT、OpenRouter、GitLab、npm 等站点实际命中的出口：

- 核对代理规则是否为 AI 域名指定了独立策略组，而终端环境变量落到了默认组。
- 部分基于 Node.js 的 CLI 对 `ALL_PROXY=socks5://...` 兼容性有限，建议同时配置指向混合端口的 `HTTP_PROXY` 与 `HTTPS_PROXY`。

### 场景 C：让 AI 助手自行排查

将 [SKILL.md](/SKILL.md) 发给 Antigravity CLI、Claude Code 或 Codex，它会自动完成终端环境变量脱敏检查、双栈出口与权威 DNS 探测；需要脚本集成时也可直接查看 [开放只读 API](/card/#api)。

## 第三步：复测确认

改完配置后，在同一终端重新执行 `curl -s https://detectradar.com` 或重新走一次 **对比终端 IP**。当双端出口一致时，即可排除本地终端分叉问题。
