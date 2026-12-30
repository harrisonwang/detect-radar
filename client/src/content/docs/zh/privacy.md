---
title: "隐私政策"
h1: "隐私政策"
description: "DetectRadar 隐私政策：说明出口 IP 与浏览器环境诊断数据的处理与留存原则、Canvas 本地哈希、专项页浏览器本地历史记录、选填反馈与回复邮箱用途、本地脱敏分享图片机制，以及个人记录查询或删除的隐私联系邮箱与响应方式，绝不出售个人数据。"
canonical: "/privacy/"
locale: "zh-CN"
pageType: "static"
dateModified: "2026-12-30"
---

## 检测数据

我们收集出口 IP、浏览器环境信息和网络泄露检测结果，用于生成报告，并保存检测记录以供排查问题和改进检测。Canvas 绘图结果仅在浏览器本地计算为不可逆哈希后提交（不上传原始画面）；Audio 仅核对原生方法是否被改写，WebGL 仅提交显卡渲染器型号用于核对操作系统。

首页最近测过的出口记录以及 DNS、WebRTC、IPv6 专项检测页的最近两次成功结果，均仅保存在你当前浏览器本地（`localStorage` / `IndexedDB`），方便比较变化，可随时清空。

## IP 检测

访问独立专页 [IP 检测](/ip/) 时，页面会查询你当前出口或手动输入的公网 IPv4 / IPv6 归属、原生/广播状态、公开黑名单与所属 ASN 近 30 天真人占比。手动输入的待查目标 IP 仅用于实时返回本次结果，服务端不保存你的查询历史；页面内的最近查询记录与脱敏分享图均仅保存在当前浏览器本地（`localStorage`），可随时清空。

## 出口分流检测

访问独立专页 [出口分流检测](/split-routing-test/) 时，你的浏览器会直接向对应第三方公开回显端点（`chatgpt.com`、`claude.ai`、`grok.com`、`www.perplexity.ai`、`openrouter.ai`、`www.midjourney.com`、`x.com`、`gateway.discord.gg`、`medium.com`、`substack.com`、`wise.com`、`www.revolut.com`、`www.lemonsqueezy.com`、`polar.sh`、`linux.do`、`www.nodeseek.com`、`www.v2ex.com`、`www.producthunt.com`、`stackoverflow.com`、`registry.npmjs.org`、`checkip.amazonaws.com`、`gitlab.com`、`hub.docker.com`、`www.notion.so`、`www.cloudflare.com`、`www.okx.com`、`coinbase.com`、`www.kraken.com`、`www.bitget.com`、`polymarket.com`、`www.metaculus.com`、`ipv4.gdt.qq.com`、`perfops.byte-test.com`、`necaptcha.nosdn.127.net`）发起不携带凭据的请求，以观测各站点看到的当前出口 IP 与往返延迟（相关站点将按其各自隐私政策接收该次请求）。对于测得的去重出口 IP（单次最多 8 个），页面会调用本站纯离线归属接口（`POST /api/v1/split/exits`，仅查本地离线库，不调用第三方 API、不留存记录）补全城市、运营商与 ASN。首页及其他页面不会发起这些分流探测请求；出口分流专页的上次检测快照仅保存在当前浏览器 `localStorage`，不上传至 DetectRadar 服务器。

## 问题反馈

我们保存反馈内容并关联检测记录，用于排查问题，选填邮箱仅用于回复。

## 分享图片

分享图片在浏览器本地生成，不上传服务器，图中的 IP 会自动脱敏。

## 隐私请求

我们不出售或交易你的个人数据。

如需查询或删除相关记录，请联系 [privacy@detectradar.com](mailto:privacy@detectradar.com)。
