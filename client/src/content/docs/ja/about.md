---
title: "診断仕様・判定基準：DNS/WebRTC/IPv6リークとIP判定の仕組み"
h1: "DetectRadar の診断仕様と判定基準"
description: "出口 IP 判定、SS–D 6段階評価、DNS・WebRTC・IPv6 リーク検査、接続特徴、使用データソース、CLI 連携、プライバシー方針の仕様を解説します。"
canonical: "/ja/about/"
locale: "ja"
ogImage: "/og-about-en.png"
pageType: "article"
datePublished: "2026-12-14"
dateModified: "2026-12-30"
hasFaqs: true
---

DetectRadar は、ページを開くだけで現在の出口 IP（住宅固定回線 / データセンター判定）、ASN および 30 日間 ASN 人間トラフィック比率、タイムゾーンと言語の整合性、DNS / WebRTC / IPv6 リーク、接続特徴、ブラウザ指紋を一括診断します。症状別の対処手順は [排障ガイド（英語）](/en/guides/)、macOS メニューバー版は [DetectRadarBar（英語）](/en/macos/)、埋め込み用リアルタイム SVG バッジは [訪問者 IP カード（英語）](/en/card/)、読み取り専用 JSON API・CLI・AI エージェント連携は [オープン API・CLI（英語）](/en/developers/) をご覧ください。

## 診断項目と仕組み

- **出口 IP・ネイティブ/ブロードキャスト判定・回線種別**：位置情報・ISP/組織・ASN（デュアルスタック時は IPv4/IPv6 両方と優先表示）を判定し、一般向け住宅/モバイル ISP、クラウド・ホスティング帯域、および Apple 公式の **iCloud プライベートリレー**（独立した `プライバシーリレー` 種別：厳格モードでは中周の黄、日常モードでは減点なしの外周青ヒント扱いとなり、悪性プロキシ/VPN 警告や低人間比率 ASN の対象外）を区別します。さらに 5 大 RIR（ARIN・RIPE NCC・APNIC・LACNIC・AFRINIC）公式 `delegated` 登録情報と現在地を照合して **ネイティブ IP**・**ブロードキャスト IP**・**グローバルエッジ**（Anycast は対象外）・**帰属未確認** を表示します（厳格モードでブロードキャスト IP は外周の参考サインとなり上限 `S` 止め、`B`/`C`/`D` への減点なし、日常モードは対象外）。あわせて Cloudflare Radar 30 日間 ASN 人間比率（単一 IP スコアではなく ASN 全体の統計）、公開ブラックリスト、Tor 出口リストを照合します。ユーザー端末へのポートスキャンは一切行いません。
- **[IP 診断](/ja/ip/)**：現在の出口および任意の公開 IPv4 / IPv6 アドレス（`GET /api/v1/ip/lookup?ip=<ip>`、共有リンク `/ja/ip/?q=<ip>` 対応）を検査する専用ページです。オフライン集計の BGP / RPKI / 5 大 RIR ネットワーク DB とリアルタイム DNSBL・Tor 照合を組み合わせ、回線属性、登録帰属（ネイティブ / ブロードキャスト / リース帯域 / Anycast）、経路プレフィックス、位置情報、公開信誉マトリクスを表示します。
- **接続特徴**：同一ウィンドウ内の HTTP RTT とサーバー側 TCP RTT の差（遅延差）、および読み取り専用カーネルソケット照会（`NETLINK_SOCK_DIAG`）で得た対向 TCP MSS からの推定経路 MTU（IPv4 は `MSS+40`、IPv6 は `MSS+60`）を独立観測します。ラベルは相互排他ではなく（`明らかな異常なし`・`VPN 疑い`・`プロキシ疑い`・`判定不可`、両方該当時はレーダー外周に `プロキシ/VPN`）、厳格モードでは参考サインまたは未測定時に上限を `S` 止めとし（`B`/`C`/`D` への減点はなし）、正常確認時のみ `SS` となります。日常モードでは対象外です。
- **[スプリットルーティング確認](/ja/split-routing-test/)**：ブラウザから国内外 34 サイトの公開エンドポイントを並列測定し、Cloudflare `WARP` 出口の自動表示や HTTP/3（UDP）経由のプロキシ迂回検出を行い、オフライン DB のみの `POST /api/v1/split/exits`（上限 8 IP・保存なし）で各出口の地域・ISP・ASN を解決します。交差なし平面分岐図、ローカル前回比較、ターミナル比較および **`+AI・地域判定`**（AI 疎通確認と Google / Apple / Cloudflare の地域判定比較）に対応しています。
- **タイムゾーン・言語**：ブラウザのタイムゾーンと優先言語が出口 IP 地域と整合するか確認します。CPU コア数・メモリ等の端末情報は参考表示のみで減点しません。
- **ネットワークリーク**：DNS 照会、WebRTC ICE 候補、IPv6 通信が現在の出口を迂回していないか検証します。
- **ブラウザ環境**：Canvas / Audio 標準 API の改変有無、`navigator.webdriver`、WebGL GPU と宣言 OS の整合性を確認します。
- **SS–D 評価と厳格 / 日常モード**：不透明な 0–100 加重スコアは使わず、4 象限・3 層レーダーで `SS`〜`D`（情報不足時は `?`）を判定します。厳格モードのみ `SS` 対象で、日常モードはリーク・複数ブラックリスト・プロキシ/Tor・GPU/WebDriver 矛盾に集中し（データセンター出口は外周参考表示）、上限は `S` です。

<h2 id="dns">DNS リーク検査の仕組み</h2>

[DNS リークテスト](/ja/dns-leak-test/) は測定ごとにランダムなサブドメインを生成してキャッシュを回避し、自前権威ネームサーバーへ実際に到達した再帰 DNS リゾルバを観測します。

- **リークあり**：出口 IP と別地域のローカル ISP DNS、データセンター/プロキシ出口を迂回する別 ASN のローカル ISP DNS、または再帰リゾルバが EDNS0 Client Subnet（ECS・RFC 7871）でローカル ISP の公開プレフィックスを転送している場合。
- **リークなし**：同一地域の直結 ISP 通信、またはローカル ISP の ECS プレフィックスを露出していないパブリック DNS（Cloudflare・Google・Quad9・OpenDNS・NextDNS・Control D・AdGuard・Mullvad DNS 等）およびデータセンター系リゾルバのみの場合。
- **DNS 未検出 / 判定不可**：広告ブロッカーやタイムアウトで照会が到達しない場合、または出口・リゾルバ情報が不足している場合。

<h2 id="webrtc">WebRTC リーク検査の仕組み</h2>

[WebRTC リークテスト](/ja/webrtc-leak-test/) は自前同一ドメイン STUN サーバー（`stun:detectradar.com:3478`）でブラウザの ICE 候補を収集し、候補 IP を保存せず現在の出口 IP と比較します。

- **リークあり**：別地域・別 ISP の公開 ICE 候補、またはプロキシ/DC 出口を迂回する公開アドレス（直結ページで WebRTC のみプロキシ経由となる逆分流を含む）。
- **リークなし**：出口 IP と一致、同一 ISP の IPv4/IPv6 デュアルスタック、同一 `/64` IPv6 プレフィックス、同一 ISP の共有 CGNAT、LAN/mDNS（`*.local`）のみ、または WebRTC 無効時。
- **判定不可**：公開候補は得られたが比較用の出口 IP を取得できなかった場合。

<h2 id="ipv6">IPv6 リーク検査の仕組み</h2>

[IPv6 リークテスト](/ja/ipv6-leak-test/) およびトップページは、WebRTC に依存せず IPv4 専用（`4.detectradar.com`）と IPv6 専用（`6.detectradar.com`）エンドポイントを並列測定します。

- **リークあり**：IPv6 が他地域 ISP へ直結している、または IPv4 がプロキシ/DC 経由なのに IPv6 が別 ASN のローカル ISP へ直結している場合。
- **リークなし**：IPv4 専用、IPv6 専用、同一地域の直結デュアルスタック、またはデータセンター/WARP 分流。
- **判定不可**：IPv4・IPv6 ともに接続不可、または IPv6 側の回線種別が未分類の場合。

<h2 id="boundaries">診断範囲とプライバシー</h2>

- ブラウザ環境・接続特徴・リーク検査は呼び出し元の現在の接続のみを対象とし、任意の公開 IPv4 / IPv6 アドレスの回線種別・RIR 帰属・公開ブラックリスト確認には専用の [IP チェック](/ja/ip/)（`GET /api/v1/ip/lookup?ip=<ip>`、公開アドレスのみ対象）を利用できます。
- 「明らかな異常なし」は今回の計測で矛盾やリークが観測されなかったことを示すものであり、外部サイトのアカウント審査やリスク判定の通過を保証するものではありません。
- Canvas 描画結果はブラウザ内で不可逆ハッシュ化してから送信され、生ピクセルはアップロードされません。共有テキストや PNG カードもブラウザ内で生成し、IP アドレスは自動マスクされます。詳細は [プライバシーポリシー（英語）](/en/privacy/)・[利用規約（英語）](/en/terms/) を参照してください。

<h2 id="sources">データソースとオープンソース</h2>

- **地域・ASN**：オフライン集計した BGP・RPKI・5 大 RIR（ARIN・RIPE NCC・APNIC・LACNIC・AFRINIC）・PeeringDB ネットワークデータベース、IP2Location / DB-IP・ip2region 地域 DB、Apple 公式 iCloud プライベートリレーおよび Cloudflare WARP 帯域を組み合わせて判定します。
- **レピュテーション**：公開 DNSBL（Spamhaus・SpamCop・Barracuda・DroneBL）および公式 Tor 出口リスト。
- **ASN 人間比率**：Cloudflare Radar 30 日間 ASN HTTP 人間トラフィック統計（24 時間キャッシュ）。
- **オープンソース**：無料・登録不要・MIT ライセンスで <a href="https://github.com/harrisonwang/detect-radar" target="_blank" rel="noopener noreferrer">GitHub</a> に公開しています。

<h2 id="cli">CLI・ターミナル比較</h2>

```bash
curl -sSL "https://detectradar.com/?lang=ja"
curl -sSL "https://4.detectradar.com/?lang=ja"
curl -sSL "https://6.detectradar.com/?lang=ja"
# IP 自動マスク済み Markdown / BBCode カード
curl -sSL "https://detectradar.com/?lang=ja&format=md"
```

JSON が必要な場合は現在の出口を返す `/api/v1/ip?lang=ja` および任意の公開 IPv4/IPv6 を調べる `/api/v1/ip/lookup?ip=<ip>&lang=ja`（`Cache-Control: no-store`、正規化 `usage_type` は `residential` | `hosting` | `cellular` | `business` | `education` | `government` | `traveler` | `unknown` 等、`datacenter` は返却せず `access_type`・`side_tags`・`privacy`・`ip_origin` を返却）を利用できます。[トップページ](/ja/) の **ターミナル比較** または [スプリットルーティング確認](/ja/split-routing-test/) の **端末・AI 疎通確認** から 15 分間有効のワンタイムコードを発行し、`curl -sS https://detectradar.com/c/<code>`（`+AI・地域判定` は macOS/Linux で `curl -fsSL https://detectradar.com/c/<code>.sh | sh`、Windows で `powershell -c "irm https://detectradar.com/c/<code>.ps1|iex"`）を実行するとブラウザとターミナルの出口・MTU 差分や AI 疎通を同画面で確認できます。
