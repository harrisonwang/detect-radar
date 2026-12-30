# DetectRadar

[English](./README.md) · **简体中文**

**免费、免注册的 IP 纯净度、代理泄露与浏览器环境检测工具。** 核对当前出口 IP（普通宽带 / 机房）、Cloudflare Radar 近 30 天网段真人占比、连接特征（延迟差与估算 MTU）、浏览器时区与语言一致性，检查 DNS、WebRTC 与双栈 IPv6 泄露、多站出口分流及浏览器指纹，以 SS–D 纯色分级与四象限异常雷达呈现诊断报告，支持前后对比与默认脱敏分享。

[在线体验](https://detectradar.com/) · [IP 检测](https://detectradar.com/ip/) · [DNS 泄露](https://detectradar.com/dns-leak-test/) · [WebRTC 泄露](https://detectradar.com/webrtc-leak-test/) · [IPv6 泄露](https://detectradar.com/ipv6-leak-test/) · [出口分流](https://detectradar.com/split-routing-test/) · [排障指南](https://detectradar.com/guides/) · [2026 实测基准](https://detectradar.com/guides/exit-ip-leak-benchmark-2026/) · [访客卡片 / API](https://detectradar.com/card/) · [macOS 版](https://detectradar.com/macos/) · [检测说明](https://detectradar.com/about/) · [隐私政策](https://detectradar.com/privacy/)

![DetectRadar：网络环境一致性检测](client/public/og-default.png)

## 核心功能

- **SS–D 纯色分级雷达检测（严格模式 / 日常模式）**：核对出口 IP 归属地、ASN、运营商、住宅/数据中心属性、Cloudflare Radar 近 30 天网段真人占比、公开黑名单与连接特征（HTTP/TCP 延迟差与估算 MTU），并比对浏览器时区、语言及 Canvas / Audio / WebGL 指纹与自动化标记，支持浏览器与终端出口实时配对对照（绝不主动探测用户端口）。
- **五大独立专项页**：
  - [IP 检测](https://detectradar.com/ip/) — 支持本机出口与任意公网 IPv4 / IPv6 查询（`/ip/?q=<ip>`），核验网络属性、RIR/BGP 原生/广播/租借归属与公开黑名单信誉矩阵。
  - [DNS 泄露检测](https://detectradar.com/dns-leak-test/) — 自建权威 DNS（`CoreDNS` + `DNSTap`）实测真实递归解析出口，不对公共 Anycast DNS 误报。
  - [WebRTC 泄露检测](https://detectradar.com/webrtc-leak-test/) — 同域自建 UDP STUN（`:3478`）核验公网 ICE 候选与反向分流偏差。
  - [IPv6 泄露检测](https://detectradar.com/ipv6-leak-test/) — 独立纯 IPv4 / IPv6（`4.` / `6.`）单栈端点识别双栈直连旁路。
  - [多站出口分流检测](https://detectradar.com/split-routing-test/) — 覆盖 34 个常用国内外站点与 AI 服务的浏览器侧出口分流拓扑探测。
- **双语排障指南与实测基准报告**：独立的 [`/guides/`](https://detectradar.com/guides/) 排障目录，提供 [DNS 泄露修复](https://detectradar.com/guides/fix-dns-leak/)、[IPv6 泄露修复](https://detectradar.com/guides/fix-ipv6-leak/)、[WebRTC 泄露修复](https://detectradar.com/guides/fix-webrtc-leak/)、[AI 终端与浏览器出口不一致](https://detectradar.com/guides/ai-terminal-exit-mismatch/)、[时区与语言偏差](https://detectradar.com/guides/timezone-language-mismatch/) 按客户端拆解的排查步骤，以及基于真实匿名样本的 [2026 出口 IP、ASN 与代理泄露实测基准报告（22,909 次扫描）](https://detectradar.com/guides/exit-ip-leak-benchmark-2026/)。
- **动态访客 SVG 卡片 & 免 Key 开放 API**：[`/card/`](https://detectradar.com/card/) 提供实时渲染访客当前出口的 SVG 卡片（`GET /api/v1/card.svg`，支持深浅主题、紧凑模式、IP 打码与 Markdown / BBCode / HTML 一键复制），并开放免 Key 只读 JSON 接口 `GET /api/v1/ip` 与公网 IP 查询接口 `GET /api/v1/ip/lookup?ip=<ip>`（含 `4.` / `6.` 双栈、`human_ratio` 与估算 TCP MTU）。
- **终端与 AI 编程助手自检**：终端直接运行 `curl -s https://detectradar.com` 查看出口卡片（支持 `?format=md` / `?format=bbcode`），或将 [`SKILL.md`](https://detectradar.com/SKILL.md)（`client/public/SKILL.md`）提供给 Claude Code / Codex / Antigravity 自动排查终端代理路由。
- **原生 macOS 状态栏应用与代理面板模块**：提供原生 macOS 13+ 状态栏伴侣 **[DetectRadarBar](macos/README_zh.md)**（纯 Swift 6 + AppKit、零第三方依赖，常驻显示出口 IP 与统一网络类型标签（数据中心 / 住宅固网 / 综合运营商 / 移动蜂窝等）、`TUN / PAC / 系统代理` 路由状态、IPv6 泄露提醒及按需 Claude / OpenAI / Gemini 接口连通性检测），以及 [Surge / Stash / Loon 面板模块](modules/README_zh.md)。

### 动态访客出口卡片示例

[![DetectRadar 动态访客出口卡片](https://detectradar.com/api/v1/card.svg?lang=zh&mask=1)](https://detectradar.com/card/)

> 在个人博客、论坛签名档或文档中直接嵌入上方 SVG 即可按访客当前出口实时渲染（GitHub README 经 Camo 代理中转时会显示 GitHub 代理节点出口）。自定义深浅色、紧凑版式与展示字段见 [`detectradar.com/card/`](https://detectradar.com/card/)。

## 能力边界与隐私

- **当前连接与公网查询边界**：综合环境、连接特征与三项泄露检测仅观测发起请求的当前连接；独立的 [IP 检测](https://detectradar.com/ip/)（`GET /api/v1/ip/lookup`）仅接受全球公网地址（拒绝内网与保留网段），不根据单个 IP 猜测连接用途。
- **不承诺防风控 / 防封号**：“未见明显异常”仅表示本次观测到的网络与浏览器信号自洽且未发现泄露，不保证目标网站不会触发内部风控；本站不销售代理服务，也不提供改指纹工具。
- **最小化采集与本地脱敏**：Canvas 绘图结果在浏览器本地计算为不可逆哈希后提交（不上传原始画面），Audio 仅核对原生接口是否被改写，WebGL 仅读取渲染器型号用于核对操作系统，分享图在本地生成且默认对完整 IP 打码；详见[检测说明](https://detectradar.com/about/)与[隐私政策](https://detectradar.com/privacy/)。

## 项目结构

| 目录 | 说明 |
| --- | --- |
| `client/` | Astro 5 + Svelte 5 + Tailwind CSS v4 静态前端（中 / 英 / 德 / 日四语、`SKILL.md`、`llms.txt`） |
| `server/` | Go + Fiber 后端，负责出口 IP 识别、一致性评估、权威 DNS / STUN 泄露复核与评分 |
| `crawler/` | 离线中国地理库构建工具（`crawler/cn-geo/`） |
| `macos/` | **DetectRadarBar** — 原生 Swift 6 + AppKit macOS 13+ 顶部状态栏伴侣，见 [macos/README_zh.md](macos/README_zh.md) |
| `modules/` | Surge（`.sgmodule`）、Stash（`.stoverride`）与 Loon（`.plugin`）代理面板模块，见 [modules/README_zh.md](modules/README_zh.md) |
| `deploy/` | Docker Compose、Nginx 与 CoreDNS 生产部署模板，见 [deploy/README_zh.md](deploy/README_zh.md) |

## 快速开始

### 1. 终端与开放 API 快速查看当前出口

```bash
curl -s https://detectradar.com
curl -s https://4.detectradar.com
curl -s https://6.detectradar.com
curl -s https://detectradar.com/api/v1/ip
```

### 2. 安装 macOS 状态栏应用（`DetectRadarBar`）

可通过 Homebrew Cask 一键安装（或在 [GitHub Releases](https://github.com/harrisonwang/detect-radar/releases) 下载 Universal `.dmg`）：

```bash
brew install --cask harrisonwang/tap/detectradar-bar
```

也可在 macOS 13+（需 Xcode Command Line Tools，`swift` 6.0+）下从源码构建：

```bash
cd macos && ./scripts/build-app.sh && open dist/DetectRadarBar.app
```

### 3. Docker 自托管部署

准备一台公网 Linux 服务器，放行 TCP `80`、`443`、TCP/UDP `53` 与 UDP `3478` 端口；域名托管在 Cloudflare（**关闭橙云 Proxy**），准备具备 `Zone DNS Edit` 和 `Zone Read` 权限的 API 令牌（`CF_Token`）：

```bash
mkdir detect-radar && cd detect-radar
curl -fsSLO https://raw.githubusercontent.com/harrisonwang/detect-radar/main/deploy/docker-compose.yml
curl -fsSL https://raw.githubusercontent.com/harrisonwang/detect-radar/main/deploy/.env.example -o .env

chmod 600 .env
vi .env    # 填写 DOMAIN、CF_Token 和 ACME_EMAIL
docker compose up -d
```

详细维护与排查见 [deploy/README_zh.md](deploy/README_zh.md)；反馈邮件通知等可选配置见 [server/configs/config.yaml.example](server/configs/config.yaml.example)。

### 4. 本地开发

后端运行前需在 `server/data/` 准备离线 Schema 5 情报库（`ip_intel_serving.sqlite`）与地理库：

```bash
# 后端
cd server && cp configs/config.yaml.example configs/config.yaml && make run

# 前端（另开终端，默认调用 http://127.0.0.1:8080，可用 PUBLIC_API_BASE 覆盖）
cd client && npm install && npm run dev
```

## License

[MIT](LICENSE)
