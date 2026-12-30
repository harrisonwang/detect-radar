# DetectRadarBar

[English](./README.md) · **简体中文**

[DetectRadar](https://detectradar.com/) 的原生 macOS 13+ 顶部状态栏伴侣（纯 Swift 6 + AppKit 编写，零第三方依赖，安装即用）。

## 核心功能

1. **状态栏常驻看出口**：顶部状态栏实时展示当前出口国旗与统一网络类型名称（`🇺🇸 数据中心` / `🇺🇸 住宅固网` / `🇺🇸 综合运营商` / `🇺🇸 移动蜂窝` / `🇺🇸 企业网络` / `🇺🇸 教育网` / `🇺🇸 政府机构` / `🇺🇸 住宅卫星`），仅在检出双栈 IPv6 旁路泄露时在状态栏显示告警标识。
2. **极简弹窗与本机路由识别**：
   - **出口概览**：第 1 行呈现 `国家/地区` + `完整 IP（点击即复制）` + 统一网络类型标签（如 `数据中心` / `住宅固网`），第 2 行呈现 `主机商/运营商 · 城市`。
   - **本机代理路由状态**：自动读取 `SystemConfiguration`、`utun*` 虚拟网卡与 Fake-IP DNS（`198.18.0.0/15`），识别并展示 `直连`、`系统代理`、`PAC`、`TUN` 或 `TUN + 系统代理`。
   - **双栈 IPv6 泄露内联提醒**：当 IPv6 经跨地区接入网运营商直连（中国大陆与港澳台分开计算），或 IPv4 走机房/代理而 IPv6 走不同 ASN 的同地区接入网运营商直连时，内联显示提示行并可一键打开 [`/ipv6-leak-test/`](https://detectradar.com/ipv6-leak-test/) 排查（非代理同地区双栈与机房双栈不误报）。
3. **按需展开 AI 接口连通性探测**：点击展开时按当前本机代理路由并发探测 Anthropic（`api.anthropic.com`）、OpenAI（`api.openai.com` + `auth.openai.com`）、Gemini（`generativelanguage.googleapis.com`）与 Antigravity（`cloudcode-pa.googleapis.com`）的原生 TLS 连通性与首包延迟——无需填写任何 API Key（仅反映网络与地区可达性，不代表账号风控评分）。
4. **快捷操作行**：「网页完整检测」「开机自启（原生 `SMAppService` 开关）」「退出（`⌘Q`）」。

## 零配置 & 事件驱动静默刷新

- **自动语言适配**：默认随系统语言自动切换中英文（也可通过 `defaults write com.detectradar.bar language en` 或 `zh` 手动指定）。
- **无后台定时轮询**：仅在应用启动、网卡切换（`NWPathMonitor`）、系统代理变动、休眠唤醒（3 秒防抖、10 秒冷却）以及点开弹窗（距上次检测 ≥ 2 秒或处于异常态时）自动静默更新；支持快捷键 `⌘R` 立即重测。
- **纯 IPv4 零多余请求**：本地 `getifaddrs` 预检存在全局 IPv6 地址时才探测 `6.detectradar.com`。
- **自定义自托管后端域名**：

```bash
defaults write com.detectradar.bar baseDomain example.com
```

## 安装与本地构建

### Homebrew Cask 一键安装

```bash
brew install --cask harrisonwang/tap/detectradar-bar
```

### 安装包下载与 Gatekeeper 提示

从 [GitHub Releases](https://github.com/harrisonwang/detect-radar/releases) 或 `dl.detectradar.com` 下载未公证 Universal `.dmg` 拖入 `/Applications` 后，如首次打开被 Gatekeeper 拦截，在终端执行一次：

```bash
xattr -cr /Applications/DetectRadarBar.app
```

### 从源码构建

需要 macOS 13+ 与 Xcode Command Line Tools（`swift` 6.0+）：

```bash
cd macos
./scripts/build-app.sh
open dist/DetectRadarBar.app
```

## 发布与 Cloudflare R2 镜像

推送 `macos-v<版本号>` 标签（如 `macos-v0.1.3`）时，`.github/workflows/macos-release.yml` 会自动执行测试、构建 Universal 安装包、生成 `SHA256SUMS.txt` 并发布 GitHub Release，随后调用 `.github/workflows/mirror-macos-to-r2.yml` 将产物不可变镜像至 Cloudflare R2（`https://dl.detectradar.com/macos/releases/<tag>/`）并全量回读核验 SHA-256。

## 相关链接

- DetectRadar 网页端：[https://detectradar.com/](https://detectradar.com/)
- IP 检测（查任意公网 IP）：[https://detectradar.com/ip/](https://detectradar.com/ip/)
- macOS 下载专页：[https://detectradar.com/macos/](https://detectradar.com/macos/)
- IPv6 泄露专项检测：[https://detectradar.com/ipv6-leak-test/](https://detectradar.com/ipv6-leak-test/)
- 终端 / AI Agent 自检技能文件：[https://detectradar.com/SKILL.md](https://detectradar.com/SKILL.md)

## License

[MIT](../LICENSE)
