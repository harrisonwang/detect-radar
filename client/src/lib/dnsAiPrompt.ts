import { localePath, type Locale } from '../i18n';
import { maskIPsInPlainText, SITE_ORIGIN } from './shareSummaryFormat';
import { formatDNSShareText, type DNSShareTextInput } from './shareSummaryTools';

interface DNSAiPromptInput extends DNSShareTextInput {
  ecsLeakSubnet?: string;
  mixedPublicAndIsp?: boolean;
}

interface PromptCopy {
  intro: string;
  factsHeading: string;
  ecsLabel: string;
  mixedNote: string;
  stepsHeading: string;
  steps: (retestUrl: string) => readonly string[];
}

const PROMPT_COPY: Record<Locale, PromptCopy> = {
  'zh-CN': {
    intro: '我在 DetectRadar 测出了 DNS 泄露，请帮我排查本地网络或代理客户端的 DNS 配置。',
    factsHeading: '【实测诊断结果】',
    ecsLabel: '附带 ECS 网段',
    mixedNote: '现象补充：同时观测到公共 DNS 与本地运营商 DNS 混用',
    stepsHeading: '【请按以下方式帮我处理】',
    steps: (url) => [
      '1. 先简短问我当前使用的操作系统和代理/路由器客户端（如 Clash Verge、Mihomo、Surge、Shadowrocket、v2rayN、OpenWrt 或浏览器安全 DNS），不要一上来给泛泛的通用长文。',
      '2. 结合上述实测现象，给出针对性的最小修改步骤（例如 Fake-IP / 远程 DNS 接管、关闭泄露的本地 DoH 或直连回退规则、避免附带不匹配的 ECS 网段）。',
      `3. 改完后我会在 ${url} 复测验证。`,
    ],
  },
  en: {
    intro: 'DetectRadar detected a DNS leak on my setup. Please help me troubleshoot my local network or proxy DNS configuration.',
    factsHeading: '[Measured Diagnostics]',
    ecsLabel: 'Forwarded ECS subnet',
    mixedNote: 'Note: Both public DNS and local ISP DNS resolvers were observed simultaneously.',
    stepsHeading: '[How to help]',
    steps: (url) => [
      '1. First ask briefly which OS and proxy/router client I use (for example Clash Verge, Mihomo, Surge, Shadowrocket, v2rayN, OpenWrt, or browser Secure DNS) instead of dumping a generic checklist.',
      '2. Based on the measured result above, provide minimal targeted DNS configuration steps (such as Fake-IP / remote DNS takeover, disabling local DoH or direct fallback rules, or avoiding mismatched ECS forwarding).',
      `3. I will re-verify at ${url} after applying the changes.`,
    ],
  },
  ja: {
    intro: 'DetectRadar で DNS リークが検出されました。ローカル環境やプロキシクライアントの DNS 設定の切り分けを手伝ってください。',
    factsHeading: '【実測結果】',
    ecsLabel: '付与された ECS サブネット',
    mixedNote: '補足：パブリック DNS とローカル ISP の DNS が同時に観測されました。',
    stepsHeading: '【対応のお願い】',
    steps: (url) => [
      '1. 汎用的な長文を出す前に、使用中の OS とプロキシ／ルータークライアント（Clash Verge、Mihomo、Surge、Shadowrocket、v2rayN、OpenWrt、ブラウザのセキュア DNS など）を簡潔に確認してください。',
      '2. 上記の実測結果に合わせて最小限の設定修正手順（Fake-IP／リモート DNS への統合、ローカル DoH や直接フォールバックの無効化、不整合な ECS 転送の回避など）を示してください。',
      `3. 変更後に ${url} で再診断して確認します。`,
    ],
  },
  de: {
    intro: 'DetectRadar hat ein DNS-Leck erkannt. Bitte hilf mir, meine lokale Netzwerk- oder Proxy-DNS-Konfiguration zu korrigieren.',
    factsHeading: '[Gemessene Diagnose]',
    ecsLabel: 'Weitergeleitetes ECS-Subnetz',
    mixedNote: 'Hinweis: Öffentliches DNS und lokaler ISP-DNS wurden gleichzeitig beobachtet.',
    stepsHeading: '[Bitte wie folgt vorgehen]',
    steps: (url) => [
      '1. Frag zuerst kurz nach meinem Betriebssystem und Proxy-/Router-Client (z. B. Clash Verge, Mihomo, Surge, Shadowrocket, v2rayN, OpenWrt oder sicheres DNS im Browser), statt eine allgemeine Checkliste auszugeben.',
      '2. Gib anhand des obigen Messergebnisses minimale, gezielte DNS-Konfigurationsschritte (z. B. Fake-IP / Remote-DNS-Übernahme, Deaktivieren lokaler DoH- oder Direct-Fallback-Regeln oder Vermeiden abweichender ECS-Weiterleitung).',
      `3. Nach der Änderung teste ich unter ${url} erneut.`,
    ],
  },
};

export function formatDNSAiPrompt(data: DNSAiPromptInput, locale: Locale = 'zh-CN'): string {
  const copy = PROMPT_COPY[locale];
  const retestUrl = `${SITE_ORIGIN}${localePath('/dns-leak-test/', locale)}`;
  const shareLines = formatDNSShareText(data, locale).split('\n').slice(1);
  const factLines = shareLines
    .slice(0, shareLines.length > 0 ? shareLines.length - 1 : 0)
    .map((line) => (line.startsWith('- ') ? line : `- ${line}`));
  if (data.ecsLeakSubnet) factLines.push(`- ${copy.ecsLabel}: ${data.ecsLeakSubnet}`);
  if (data.mixedPublicAndIsp) factLines.push(`- ${copy.mixedNote}`);

  const sections = [
    copy.intro,
    '',
    copy.factsHeading,
    ...factLines,
    '',
    copy.stepsHeading,
    ...copy.steps(retestUrl),
  ];
  return maskIPsInPlainText(sections.join('\n'));
}
