<script lang="ts">
  import { untrack } from 'svelte';
  import { countryName, getMessages, localePath, type Locale } from '../../i18n';
  import { trackEvent } from '../../lib/analytics';
  import { formatCompareLocation, formatCompareOperator } from '../../lib/comparePresentation';
  import { compactIPv6, displayIP, maskIP } from '../../lib/ipDisplay';
  import type { IdentityReadout, RTTReadout } from '../../lib/report';
  import type { ChannelState, CompareCmdMode, CompareEndpoint, CompareSession, CompareUIStatus, ConnectionCharacteristic } from '../../lib/types';
  import type { IconName } from '../../lib/icons';
  import ExitIPAddress from './ExitIPAddress.svelte';
  import TerminalCompareAnchor from './TerminalCompareAnchor.svelte';
  import Icon from '../Icon.svelte';

  interface Props {
    locale?: Locale;
    identity: IdentityReadout;
    rtt?: RTTReadout;
    classState?: ChannelState;
    reputationState?: ChannelState;
    isScanning?: boolean;
    idle?: boolean;
    settled?: boolean;
    revealed?: boolean;
    active?: boolean;
    onToggleReveal?: () => void;
    onCopyFeedback?: (message: string) => void;
    compareStatus?: CompareUIStatus;
    compareSession?: CompareSession | null;
    compareCommand?: string;
    compareCmdOS?: 'unix' | 'windows';
    compareCmdMode?: CompareCmdMode;
    compareScriptSourceUrl?: string;
    compareAutoCopied?: boolean;
    compareCopiedFeedback?: boolean;
    compareRemainingSec?: number;
    onStartCompare?: () => void;
    onChangeCompareOS?: (next: 'unix' | 'windows') => void;
    onChangeCompareMode?: (next: CompareCmdMode) => void;
    onCopyCompareCommand?: () => void;
    onCloseCompare?: () => void;
  }
  let {
    locale = 'zh-CN',
    identity,
    rtt,
    classState = 'unknown',
    reputationState = 'unknown',
    isScanning = false,
    idle = false,
    settled = false,
    revealed = false,
    active = false,
    onToggleReveal,
    onCopyFeedback,
    compareStatus = 'idle',
    compareSession = null,
    compareCommand = '',
    compareCmdOS = 'unix',
    compareCmdMode = 'basic',
    compareScriptSourceUrl = '',
    compareAutoCopied = false,
    compareCopiedFeedback = false,
    compareRemainingSec = 0,
    onStartCompare,
    onChangeCompareOS,
    onChangeCompareMode,
    onCopyCompareCommand,
    onCloseCompare,
  }: Props = $props();

  let m = $derived(getMessages(locale));
  let idCopy = $derived(m.home.identity);
  let chCopy = $derived(m.home.channels);
  let tcCopy = $derived(idCopy.terminalCompare);
  let showCompareTrigger = $derived(Boolean(onStartCompare && !isScanning && !idle && identity.present));

  type TipId = 'compare' | 'stack' | 'origin' | 'usage' | 'conn';

  let compareStripEl = $state<HTMLDivElement | null>(null);
  let stackBadgeEl = $state<HTMLDivElement | null>(null);
  let originBadgeEl = $state<HTMLDivElement | null>(null);
  let usageBadgeEl = $state<HTMLDivElement | null>(null);
  let connHelpEl = $state<HTMLDivElement | null>(null);
  let pinnedTip = $state<TipId | null>(null);
  let hoveredTip = $state<TipId | null>(null);
  const isTipOpen = (id: TipId) => pinnedTip === id || hoveredTip === id;
  let usageTipNote = $derived(m.common.usageTypeNote[identity.ipType] ?? '');

  let exitTagBadge = $derived.by(() => {
    const tag = identity.exitTag;
    if (!tag) return null;
    const et = idCopy.exitTag;
    const fmtEntity = (raw?: string) => {
      if (!raw) return '';
      const key = raw.toLowerCase() as keyof typeof et.entityType;
      return et.entityType[key] ?? raw;
    };
    switch (tag.kind) {
      case 'icloud_relay':
        return {
          label: et.icloudRelay,
          tone: 'hint' as const,
          tip: et.tipIcloudRelay,
          note: et.tipIcloudRelayNote,
        };
      case 'warp':
        return {
          label: et.warp,
          tone: 'hint' as const,
          tip: et.tipWarp,
          note: '',
        };
      case 'cdn':
        return {
          label: et.cdn,
          tone: 'neutral' as const,
          tip: et.tipCdn,
          note: '',
        };
      case 'dual_isp': {
        const a = fmtEntity(tag.asnType);
        const c = fmtEntity(tag.companyType);
        return {
          label: et.dualIsp,
          tone: 'neutral' as const,
          tip: a && c ? et.tipDualIsp(a, c) : et.tipDualIspDefault,
          note: '',
        };
      }
      case 'single_isp': {
        const a = fmtEntity(tag.asnType);
        const c = fmtEntity(tag.companyType);
        return {
          label: et.singleIsp,
          tone: 'hint' as const,
          tip: a && c ? et.tipSingleIsp(a, c) : et.tipSingleIspDefault,
          note: '',
        };
      }
      default:
        return null;
    }
  });

  const RIR_LABELS: Record<string, string> = {
    arin: 'ARIN',
    ripencc: 'RIPE NCC',
    apnic: 'APNIC',
    lacnic: 'LACNIC',
    afrinic: 'AFRINIC',
  };

  let originBadge = $derived.by(() => {
    const o = identity.ipOrigin;
    if (!o) return null;
    const oc = idCopy.ipOrigin;
    const regName = o.registry_country ? countryName(o.registry_country, locale) : '';
    const geoName = o.geo_country
      ? countryName(o.geo_country, locale)
      : identity.countryCode
        ? countryName(identity.countryCode, locale)
        : '';
    const asnName = o.asn_country ? countryName(o.asn_country, locale) : '';
    const rirLabel = o.rir ? (RIR_LABELS[o.rir.toLowerCase()] ?? o.rir.toUpperCase()) : '';

    switch (o.status) {
      case 'native': {
        const note =
          o.asn_country && o.geo_country && o.asn_country !== o.geo_country && asnName
            ? oc.tipNativeOverseasAsn(asnName)
            : '';
        return {
          label: oc.native,
          tone: 'neutral' as const,
          tip: oc.tipNative(geoName, rirLabel),
          note,
        };
      }
      case 'broadcast':
        return {
          label: oc.broadcast,
          tone: 'hint' as const,
          tip: oc.tipBroadcast(regName, geoName, rirLabel),
          note: oc.tipBroadcastNote,
        };
      case 'cloud_region':
        return {
          label: oc.broadcast,
          tone: 'hint' as const,
          tip: oc.tipCloudRegion(regName, geoName, rirLabel),
          note: oc.tipBroadcastNote,
        };
      case 'anycast':
        return {
          label: oc.anycast,
          tone: 'neutral' as const,
          tip: oc.tipAnycast,
          note: '',
        };
      case 'unknown':
        return {
          label: oc.unknown,
          tone: 'muted' as const,
          tip: oc.tipUnknown,
          note: '',
        };
      default:
        return null;
    }
  });

  function tipHandlers(id: TipId) {
    return {
      onpointerenter: (e: PointerEvent) => {
        if (e.pointerType !== 'touch') hoveredTip = id;
      },
      onpointerleave: (e: PointerEvent) => {
        if (e.pointerType !== 'touch' && hoveredTip === id) hoveredTip = null;
      },
      onfocus: (e: FocusEvent & { currentTarget: HTMLButtonElement }) => {
        if (e.currentTarget.matches(':focus-visible')) hoveredTip = id;
      },
      onblur: () => {
        if (hoveredTip === id) hoveredTip = null;
      },
      onclick: (e: MouseEvent) => {
        e.stopPropagation();
        pinnedTip = pinnedTip === id ? null : id;
        if (pinnedTip !== id && hoveredTip === id) hoveredTip = null;
      },
    };
  }

  async function copySecondaryIP() {
    if (!identity.secondaryIp) return;
    try {
      await navigator.clipboard.writeText(identity.secondaryIp);
      onCopyFeedback?.(m.common.ipCopied);
    } catch {
      onCopyFeedback?.(m.common.copyFailedShort);
    }
  }

  let completedDiff = $derived(
    compareStatus === 'completed' && compareSession?.terminal && compareSession.comparison
      ? compareSession.comparison
      : null,
  );
  let completedTerminal = $derived(completedDiff ? (compareSession?.terminal ?? null) : null);
  let completedDiagnostics = $derived(completedDiff ? (compareSession?.diagnostics ?? null) : null);
  let diagSummary = $derived.by(() => {
    const diag = completedDiagnostics;
    if (!diag) return null;
    const probes = diag.ai_probes ?? [];
    const okCount = probes.filter((p) => p.status === 'available').length;
    const proxyMode = diag.proxy?.mode;
    const modeTag =
      proxyMode === 'tun'
        ? diag.proxy?.fake_ip_dns
          ? tcCopy.routeTunFakeIPShort
          : tcCopy.routeTunShort
        : proxyMode === 'tun_and_proxy'
          ? tcCopy.routeTunProxyShort
          : proxyMode === 'system_proxy'
            ? tcCopy.routeSysProxyShort
            : proxyMode === 'pac'
              ? tcCopy.routePacShort
              : proxyMode === 'env_proxy'
                ? tcCopy.routeEnvShort
                : proxyMode === 'direct'
                  ? tcCopy.routeDirectShort
                  : '';
    return {
      modeTag,
      aiText: probes.length > 0 ? tcCopy.diagSummaryAI(okCount, probes.length) : '',
      hasIssue: probes.some((p) => p.status !== 'available') || Boolean(diag.proxy?.cli_mismatch),
    };
  });
  let isCompareMatched = $derived(completedDiff?.state === 'same_ip');
  let isCompareSplit = $derived(completedDiff?.state === 'different_exit');
  let comparePillLabel = $derived(
    isCompareMatched ? tcCopy.matchedBadge : isCompareSplit ? tcCopy.splitBadge : tcCopy.sameNetBadge,
  );

  let compareTipNote = $derived.by(() => {
    if (!completedDiff) return '';
    const reasonKey = completedDiff.reason as keyof typeof tcCopy.hint;
    const base = tcCopy.hint[reasonKey] ?? '';
    if (!base) return '';
    if (completedDiff.mtu_asymmetry && completedDiff.browser_est_mtu && completedDiff.terminal_est_mtu) {
      return `${base}${tcCopy.mtuDiffSuffix(completedDiff.browser_est_mtu, completedDiff.terminal_est_mtu)}`;
    }
    return base;
  });

  $effect(() => {
    void compareStatus;
    void compareSession;
    void identity;
    untrack(() => {
      if (pinnedTip && pinnedTip !== 'conn') pinnedTip = null;
      if (hoveredTip && hoveredTip !== 'conn') hoveredTip = null;
    });
  });

  function formatPlaceOp(ep: CompareEndpoint): string {
    const loc = formatCompareLocation(ep, locale);
    const op = formatCompareOperator(ep, locale);
    const asn = ep.asn ? ` ${ep.asn}` : '';
    return `${loc} · ${op}${asn}`;
  }

  const ms = (x: number) => x.toFixed(1);

  function flag(code?: string): string {
    if (!code || code.length !== 2) return '';
    const cc = code.toUpperCase();
    if (!/^[A-Z]{2}$/.test(cc)) return '';
    return String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
  }

  function typeIcon(ipType: IdentityReadout['ipType']): IconName {
    switch (ipType) {
      case 'hosting':
      case 'datacenter': return 'server';
      case 'residential': return 'house';
      case 'isp': return 'globe';
      case 'cellular':
      case 'mobile': return 'mobile-screen';
      case 'business': return 'briefcase';
      case 'education': return 'graduation-cap';
      case 'government': return 'landmark';
      case 'satellite': return 'satellite-dish';
      case 'traveler': return 'globe';
      case 'relay': return 'shield-halved';
      default: return 'circle-question';
    }
  }

  let fraudWord = $derived(
    identity.fraudScore < 25
      ? idCopy.fraudLow
      : identity.fraudScore <= 50
        ? idCopy.fraudModLow
        : identity.fraudScore < 75
          ? idCopy.fraudHigh
          : idCopy.fraudCritical,
  );
  let fraudColor = $derived(identity.fraudScore > 50 ? 'var(--warn)' : 'var(--slate-400)');

  let humanPct = $derived(
    typeof identity.humanRatio === 'number' && Number.isFinite(identity.humanRatio)
      ? Math.round(Math.max(0, Math.min(100, identity.humanRatio)) * 10) / 10
      : null,
  );
  let botPct = $derived(humanPct != null ? Math.round((100 - humanPct) * 10) / 10 : null);
  let humanBarColor = $derived(
    identity.humanTier === 'high_auto_cloud' && classState !== 'exempt'
      ? 'var(--warn)'
      : 'rgba(148, 163, 184, 0.55)',
  );
  let humanValueColor = $derived(
    identity.humanTier === 'high_auto_cloud' && classState !== 'exempt'
      ? 'var(--warn)'
      : 'var(--slate-200)',
  );
  let asnDisplay = $derived.by(() => {
    const raw = (identity.asn ?? '').trim();
    if (!raw || raw === '—') return '—';
    if (/^as\d+$/i.test(raw)) return raw.toUpperCase();
    if (/^\d+$/.test(raw)) return `AS${raw}`;
    return raw;
  });
  let usageTextColor = $derived(
    classState === 'leak'
      ? 'var(--leak)'
      : classState === 'contradiction'
        ? 'var(--warn)'
        : classState === 'unknown'
          ? 'var(--slate-400)'
          : 'var(--slate-200)',
  );
  let usageIconColor = $derived(
    classState === 'leak'
      ? 'var(--leak)'
      : classState === 'contradiction'
        ? 'var(--warn)'
        : 'var(--slate-400)',
  );
  const pct = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1));

  let rawChars = $derived(rtt?.characteristics ?? []);
  let chars = $derived.by(() => {
    const filtered = rawChars.filter((c) => c !== 'low_mtu' && c !== 'pppoe');
    if (filtered.length > 0) return filtered;
    return rawChars.length > 0 ? (['no_obvious_anomalies'] as ConnectionCharacteristic[]) : [];
  });
  let hasProxyRelay = $derived(chars.includes('suspected_proxy_relay'));
  let hasTunneling = $derived(chars.includes('suspected_tunneling'));

  let connSummary = $derived.by(() => {
    if (chars.length === 0) return null;
    if (hasProxyRelay && hasTunneling) {
      return {
        label: idCopy.connChar.suspected_both,
        note: idCopy.connCharNote.suspected_both,
        tone: 'hint' as const,
      };
    }
    if (hasProxyRelay) {
      return {
        label: idCopy.connChar.suspected_proxy_relay,
        note: idCopy.connCharNote.suspected_proxy_relay,
        tone: 'hint' as const,
      };
    }
    if (hasTunneling) {
      return {
        label: idCopy.connChar.suspected_tunneling,
        note: idCopy.connCharNote.suspected_tunneling,
        tone: 'hint' as const,
      };
    }
    if (chars.includes('no_obvious_anomalies')) {
      return {
        label: idCopy.connChar.no_obvious_anomalies,
        note:
          rtt?.mtuClamped && rtt?.serverMTU
            ? idCopy.connCharNote.no_obvious_anomalies_clamped
            : idCopy.connCharNote.no_obvious_anomalies,
        tone: 'neutral' as const,
      };
    }
    return {
      label: idCopy.connChar.inconclusive,
      note: idCopy.connCharNote.inconclusive,
      tone: 'muted' as const,
    };
  });

  $effect(() => {
    void rtt;
    untrack(() => {
      if (pinnedTip === 'conn') pinnedTip = null;
      if (hoveredTip === 'conn') hoveredTip = null;
    });
  });
  let reputationColsClass = $derived(
    identity.fraudScoreAvailable
      ? 'sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4'
      : 'sm:grid-cols-[minmax(0,0.85fr)_minmax(0,0.85fr)_minmax(0,1.3fr)]',
  );
</script>

<svelte:window
  onclick={(e) => {
    const target = e.target as Node;
    if (pinnedTip) {
      const tipContainers: Record<TipId, HTMLDivElement | null> = {
        compare: compareStripEl,
        stack: stackBadgeEl,
        origin: originBadgeEl,
        usage: usageBadgeEl,
        conn: connHelpEl,
      };
      const el = tipContainers[pinnedTip];
      if (el && !el.contains(target)) {
        pinnedTip = null;
      }
    }
  }}
  onkeydown={(e) => {
    if (e.key === 'Escape') {
      pinnedTip = null;
      hoveredTip = null;
    }
  }}
/>

<div class="glass-card rounded-xl" class:scan-focus={active}>
  <header class="relative px-4 sm:px-6 py-4 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
    <div class="flex items-center gap-2.5 min-w-0">
      <Icon name="id-card" class="text-(--slate-400)" />
      <p class="text-sm font-semibold text-white tracking-wide">{idCopy.title}</p>
    </div>

    <div class="{compareStatus === 'idle' ? 'hidden sm:flex' : 'flex'} items-center gap-2 shrink-0" data-nosnippet>
      {#if showCompareTrigger}
        <TerminalCompareAnchor
          {locale}
          status={compareStatus}
          command={compareCommand}
          autoCopied={compareAutoCopied}
          copiedFeedback={compareCopiedFeedback}
          remainingSec={compareRemainingSec}
          cmdOS={compareCmdOS}
          cmdMode={compareCmdMode}
          scriptSourceUrl={compareScriptSourceUrl}
          showIdleCopyIcon={true}
          onStart={() => onStartCompare?.()}
          onClose={() => onCloseCompare?.()}
          onCopyCommand={() => onCopyCompareCommand?.()}
          onChangeOS={(os) => onChangeCompareOS?.(os)}
          onChangeMode={onChangeCompareMode ? (mode) => onChangeCompareMode(mode) : undefined}
        />
      {/if}
    </div>
  </header>

  {#if isScanning && !settled}
    <div class="px-4 sm:px-6 py-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-x-6 gap-y-4 items-start">
      <div class="lg:col-span-4 space-y-2.5">
        <div class="h-3.5 w-14 bg-slate-800/60 rounded animate-pulse"></div>
        <div class="h-7 w-40 bg-slate-800 rounded animate-pulse"></div>
      </div>
      <div class="lg:col-span-3 space-y-2.5">
        <div class="h-3.5 w-12 bg-slate-800/60 rounded animate-pulse"></div>
        <div class="h-6 w-28 bg-slate-800/50 rounded animate-pulse"></div>
      </div>
      <div class="lg:col-span-3 space-y-2.5">
        <div class="h-3.5 w-12 bg-slate-800/60 rounded animate-pulse"></div>
        <div class="h-6 w-32 bg-slate-800/50 rounded animate-pulse"></div>
      </div>
      <div class="lg:col-span-2 space-y-2.5">
        <div class="h-3.5 w-14 bg-slate-800/60 rounded animate-pulse"></div>
        <div class="h-6 w-20 bg-slate-800/50 rounded animate-pulse"></div>
      </div>
    </div>
    <div class="border-t border-slate-800/90 grid grid-cols-1 lg:grid-cols-2">
      <div class="px-4 sm:px-6 py-4 border-b lg:border-b-0 lg:border-r border-slate-800/80 space-y-3">
        <div class="h-4 w-16 bg-slate-800/60 rounded animate-pulse"></div>
        <div class="grid grid-cols-3 gap-4">
          <div class="h-9 bg-slate-800/50 rounded animate-pulse"></div>
          <div class="h-9 bg-slate-800/50 rounded animate-pulse"></div>
          <div class="h-9 bg-slate-800/50 rounded animate-pulse"></div>
        </div>
      </div>
      <div class="px-4 sm:px-6 py-4 space-y-3">
        <div class="h-4 w-28 bg-slate-800/60 rounded animate-pulse"></div>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div class="h-9 bg-slate-800/50 rounded animate-pulse"></div>
          <div class="h-9 bg-slate-800/50 rounded animate-pulse"></div>
          <div class="h-9 bg-slate-800/50 rounded animate-pulse"></div>
          <div class="h-9 bg-slate-800/50 rounded animate-pulse"></div>
        </div>
      </div>
    </div>
  {:else if idle}
    <div class="px-4 sm:px-6 py-5 text-sm text-(--slate-400)" data-nosnippet>{m.common.idle}</div>
  {:else}
    <div class:scan-settle={settled} data-nosnippet>
      <!-- Band 1: Compact 4-Column Top-Aligned Exit IP Spec Strip (IP | Location | ISP | Exit Type) -->
      <div class="px-4 sm:px-6 py-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-x-6 gap-y-4 items-start">
        <!-- Col 1: Exit IP (+ optional stack preference in label row & secondary IPv6) -->
        <div class="sm:col-span-2 lg:col-span-4 min-w-0" class:tc-ip-matched={isCompareMatched}>
          <div class="relative flex items-center gap-1.5 text-xs text-(--slate-400) mb-1.5 min-w-0" bind:this={stackBadgeEl}>
            <span class="shrink-0">{m.common.exitIP}</span>
            {#if identity.stackPreference}
              <span class="text-(--slate-600) shrink-0" aria-hidden="true">·</span>
              <button
                type="button"
                class="id-meta-tag is-muted truncate"
                aria-expanded={isTipOpen('stack')}
                aria-describedby={isTipOpen('stack') ? 'stack-pref-tip' : undefined}
                {...tipHandlers('stack')}
              >
                <span class="truncate">{idCopy.stackPref[identity.stackPreference]}</span>
              </button>
              {#if isTipOpen('stack')}
                <div id="stack-pref-tip" role="tooltip" class="tc-result-tip is-above">
                  {identity.stackPreference === 'ipv6' ? idCopy.stackPref.tipIpv6 : idCopy.stackPref.tipIpv4}
                </div>
              {/if}
            {/if}
          </div>
          <ExitIPAddress {locale} ip={identity.ip} {revealed} leaked={identity.primaryLeaked} {onToggleReveal} {onCopyFeedback} />
          {#if identity.secondaryIp && identity.secondaryFamily}
            {@const secAddr = revealed ? compactIPv6(identity.secondaryIp) : (identity.secondaryMasked ?? maskIP(identity.secondaryIp))}
            {@const secAction = revealed ? m.common.ipMask : m.common.ipReveal}
            {@const secTitle = revealed && secAddr !== identity.secondaryIp ? `${identity.secondaryIp} · ${secAction}` : secAction}
            <div class="mt-2 flex min-w-0 items-center gap-2">
              <span class="text-[10px] font-mono px-1.5 py-0.5 rounded border border-white/10 bg-slate-900/70 text-(--slate-400) shrink-0">
                {identity.secondaryFamily}
              </span>
              <button
                type="button"
                class="min-w-0 break-all text-left font-mono text-xs font-medium hover:text-(--radar-400) transition-colors cursor-pointer"
                style="color:{identity.secondaryLeaked ? 'var(--leak)' : 'var(--slate-300)'}"
                onclick={onToggleReveal}
                title={secTitle}
                aria-label={`${identity.secondaryFamily}: ${secAddr}`}
              >{secAddr}</button>
              {#if onCopyFeedback}
                <button
                  type="button"
                  class="shrink-0 inline-flex items-center justify-center min-w-8 min-h-8 -my-1 rounded-md text-(--slate-400) hover:text-(--radar-400) hover:bg-white/5 transition-colors cursor-pointer"
                  onclick={copySecondaryIP}
                  title={m.common.copyFullIP}
                  aria-label={m.common.copyAction}
                >
                  <Icon name="copy" class="text-xs" />
                </button>
              {/if}
            </div>
          {/if}
        </div>

        <!-- Col 2: Location (+ optional IP origin in label row) -->
        <div class="lg:col-span-3 min-w-0">
          <div class="relative flex items-center gap-1.5 text-xs text-(--slate-400) mb-1.5 min-w-0" bind:this={originBadgeEl}>
            <span class="shrink-0">{idCopy.location}</span>
            {#if originBadge}
              <span class="text-(--slate-600) shrink-0" aria-hidden="true">·</span>
              <button
                type="button"
                class="id-meta-tag is-{originBadge.tone} truncate"
                aria-expanded={isTipOpen('origin')}
                aria-describedby={isTipOpen('origin') ? 'ip-origin-tip' : undefined}
                {...tipHandlers('origin')}
              >
                <span class="truncate">{originBadge.label}</span>
              </button>
              {#if isTipOpen('origin')}
                <div id="ip-origin-tip" role="tooltip" class="tc-result-tip is-above">
                  <p class="text-(--slate-200)">{originBadge.tip}</p>
                  {#if originBadge.note}
                    <p class="mt-0.5 text-[11px] text-(--slate-400)">{originBadge.note}</p>
                  {/if}
                </div>
              {/if}
            {/if}
          </div>
          <div class="min-h-[32px] flex items-center text-[15px] font-medium text-(--slate-200) min-w-0">
            <span class="truncate" title={identity.geo}>
              {#if flag(identity.countryCode)}<span class="mr-1.5 emoji">{flag(identity.countryCode)}</span>{/if}{identity.geo}
            </span>
          </div>
        </div>

        <!-- Col 3: ISP / ASN -->
        <div class="lg:col-span-3 min-w-0">
          <div class="text-xs text-(--slate-400) mb-1.5">{idCopy.operator}</div>
          <div class="min-h-[32px] flex items-center gap-2 min-w-0">
            <span class="text-[15px] font-medium text-(--slate-200) truncate" title={identity.org}>{identity.org}</span>
            {#if asnDisplay !== '—'}
              <span class="text-xs font-mono text-(--slate-400) shrink-0" title={`${idCopy.asn}: ${asnDisplay}`}>{asnDisplay}</span>
            {/if}
          </div>
        </div>

        <!-- Col 4: Exit Type -->
        <div class="sm:col-span-2 lg:col-span-2 min-w-0 relative" bind:this={usageBadgeEl}>
          <div class="flex items-center gap-1.5 text-xs text-(--slate-400) mb-1.5 min-w-0">
            <span class="shrink-0">{idCopy.exitType}</span>
            {#if exitTagBadge}
              <span class="text-(--slate-600) shrink-0" aria-hidden="true">·</span>
              <button
                type="button"
                class="id-meta-tag is-{exitTagBadge.tone} truncate"
                aria-expanded={isTipOpen('usage')}
                aria-describedby={isTipOpen('usage') ? 'usage-type-tip' : undefined}
                {...tipHandlers('usage')}
              >
                <span class="truncate">{exitTagBadge.label}</span>
              </button>
            {/if}
          </div>
          <div class="min-h-[32px] flex items-center">
            <button
              type="button"
              class="inline-flex items-center gap-1.5 text-[15px] font-medium cursor-pointer transition-opacity hover:opacity-80 min-w-0"
              style="color:{usageTextColor}"
              aria-expanded={isTipOpen('usage')}
              aria-describedby={isTipOpen('usage') && (exitTagBadge || usageTipNote) ? 'usage-type-tip' : undefined}
              {...tipHandlers('usage')}
            >
              <Icon name={typeIcon(identity.ipType)} class="text-xs shrink-0" style="color:{usageIconColor}" />
              <span class="truncate">{identity.usageLabel}</span>
            </button>
          </div>

          {#if isTipOpen('usage') && (exitTagBadge || usageTipNote)}
            <div id="usage-type-tip" role="tooltip" class="tc-result-tip is-end">
              {#if exitTagBadge}
                <p class="text-(--slate-200)">{exitTagBadge.tip}</p>
                {#if exitTagBadge.note}
                  <p class="mt-0.5 text-[11px] text-(--slate-400)">{exitTagBadge.note}</p>
                {/if}
              {:else}
                {usageTipNote}
              {/if}
            </div>
          {/if}
        </div>
      </div>

      <!-- Optional Inline Terminal Compare Result Strip (shown only after user runs compare) -->
      {#if completedDiff && completedTerminal}
        {@const verdictText = tcCopy.verdict[completedDiff.reason as keyof typeof tcCopy.verdict] ?? comparePillLabel}
        {@const stripTone = isCompareMatched ? 'var(--sig)' : isCompareSplit ? 'var(--leak)' : 'var(--slate-300)'}
        <div
          class="tc-compare-strip border-t border-slate-800/75 bg-slate-950/35 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-xs"
          bind:this={compareStripEl}
        >
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
            <span class="tc-charm-prompt shrink-0" aria-hidden="true">&gt;_</span>
            <span class="text-(--slate-400) shrink-0">{tcCopy.terminalExitLabel}</span>
            <span
              class="font-mono font-medium break-all"
              style="color:{isCompareSplit ? 'var(--leak)' : 'var(--slate-100)'}"
            >
              {#if flag(completedTerminal.country)}<span class="mr-1 emoji">{flag(completedTerminal.country)}</span>{/if}{displayIP(completedTerminal.ip, revealed)}
            </span>
            <span class="text-(--slate-600) hidden sm:inline" aria-hidden="true">·</span>
            <span class="text-(--slate-400) truncate">{formatPlaceOp(completedTerminal)}</span>
            {#if completedTerminal.connection?.est_mtu}
              <span class="text-(--slate-600) hidden md:inline" aria-hidden="true">·</span>
              <span class="font-mono text-[11px] text-(--slate-500) hidden md:inline">{tcCopy.mtuLabel(completedTerminal.connection.est_mtu)}</span>
            {/if}
            {#if diagSummary && (diagSummary.modeTag || diagSummary.aiText)}
              <span class="text-(--slate-600)" aria-hidden="true">·</span>
              <span
                class="inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 text-[11px] border {diagSummary.hasIssue
                  ? 'border-amber-400/30 bg-amber-400/10 text-amber-200'
                  : 'border-white/10 bg-slate-900/75 text-(--slate-300)'}"
              >
                {#if diagSummary.modeTag}<span>{diagSummary.modeTag}</span>{/if}
                {#if diagSummary.modeTag && diagSummary.aiText}<span class="opacity-50">·</span>{/if}
                {#if diagSummary.aiText}<span class="font-mono">{diagSummary.aiText}</span>{/if}
              </span>
              <a
                href={localePath('/split-routing-test/', locale)}
                onclick={() => trackEvent('tool-open', { from: 'home', to: 'split', source: 'terminal-diag' })}
                class="inline-flex items-center gap-0.5 text-[11px] font-medium text-(--radar-400) hover:underline underline-offset-4 whitespace-nowrap"
              >
                <span>{tcCopy.openSplitTree}</span>
                <Icon name="chevron-right" class="text-[9px]" />
              </a>
            {/if}
          </div>
          <div class="relative shrink-0">
            <button
              type="button"
              class="tc-strip-verdict"
              style="color:{stripTone}"
              aria-expanded={isTipOpen('compare')}
              aria-describedby={isTipOpen('compare') && compareTipNote ? 'tc-result-tip' : undefined}
              {...tipHandlers('compare')}
            >
              <Icon name={isCompareMatched ? 'circle-check' : isCompareSplit ? 'circle-exclamation' : 'circle-info'} class="text-[11px] shrink-0" />
              <span class="tc-strip-verdict-text">{verdictText}</span>
            </button>
            {#if isTipOpen('compare') && compareTipNote}
              <div id="tc-result-tip" role="tooltip" class="tc-result-tip is-above is-end">
                {compareTipNote}
              </div>
            {/if}
          </div>
        </div>
      {/if}

      <!-- Band 2: 50/50 Split — Left: IP Reputation | Right: Connection Characteristics (aligns with Leak | Browser gutter below) -->
      <div class="border-t border-slate-800/90 grid grid-cols-1 {rtt ? 'lg:grid-cols-2' : ''}">
        <!-- Left 50%: IP Reputation -->
        <div class="px-4 sm:px-6 py-4 min-w-0 {rtt ? 'border-b lg:border-b-0 lg:border-r border-slate-800/80' : ''}">
          <div class="flex items-center justify-between gap-2 mb-3.5 min-h-[24px]">
            <span class="text-xs font-medium text-(--slate-400) tracking-wide">{chCopy.labels.exit_reputation}</span>
          </div>

          <div class="grid grid-cols-2 {reputationColsClass} gap-x-4 gap-y-3.5 min-w-0">
            <div class="min-w-0" title={identity.blacklist.length > 0 ? identity.blacklist.join(', ') : undefined}>
              <div class="text-xs text-(--slate-400) mb-1">{idCopy.blacklist}</div>
              {#if identity.blacklist.length > 0}
                {@const blColor = reputationState === 'contradiction' ? 'var(--warn)' : 'var(--leak)'}
                <div class="text-sm font-medium whitespace-nowrap" style="color:{blColor}">
                  {idCopy.blacklistHit(identity.blacklist.length)}
                </div>
                <div class="text-[11px] text-(--slate-400) truncate mt-0.5">{identity.blacklist.join(' · ')}</div>
              {:else}
                <div class="text-sm text-(--slate-200)">{idCopy.blacklistClean}</div>
              {/if}
            </div>

            <div class="min-w-0">
              <div class="text-xs text-(--slate-400) mb-1">{chCopy.proxyTorLabel}</div>
              {#if identity.flags.length > 0}
                <div class="flex flex-wrap items-center gap-1.5">
                  {#each identity.flags as f}
                    <span class="inline-flex items-center text-xs font-medium px-2 py-0.5 rounded-md" style="color:var(--leak); background:var(--leak-soft)">{f}</span>
                  {/each}
                </div>
              {:else}
                <div class="text-sm text-(--slate-200)">{chCopy.proxyTorClean}</div>
              {/if}
            </div>

            <div
              class="min-w-0 {!identity.fraudScoreAvailable ? 'col-span-2 sm:col-span-1' : ''}"
              title={humanPct != null && botPct != null
                ? idCopy.humanTooltip(pct(humanPct), pct(botPct))
                : idCopy.humanNoDataTooltip}
            >
              <div class="text-xs text-(--slate-400) mb-1 flex items-baseline gap-1.5">
                <span class="truncate">{idCopy.humanTraffic}</span>
                <span class="text-[10px] text-(--slate-400) shrink-0">{idCopy.humanTrafficPeriod}</span>
              </div>
              {#if humanPct != null}
                <div class="text-sm tnum font-medium" style="color:{humanValueColor}">{pct(humanPct)}%</div>
                <div class="human-thin-bar">
                  <div class="human-thin-fill" style="width:{humanPct}%; background:{humanBarColor}"></div>
                </div>
              {:else}
                <div class="text-sm text-(--slate-400)">{idCopy.humanNoData}</div>
              {/if}
            </div>

            {#if identity.fraudScoreAvailable}
              <div class="min-w-0">
                <div class="text-xs text-(--slate-400) mb-1">{idCopy.fraudScore}</div>
                <div class="text-sm flex flex-wrap items-baseline gap-x-1 sm:whitespace-nowrap">
                  <span class="tnum text-(--slate-200)">{identity.fraudScore}</span>
                  <span class="text-(--slate-400)">/ 100</span>
                  <span style="color:{fraudColor}">({fraudWord})</span>
                </div>
              </div>
            {/if}
          </div>
        </div>

        <!-- Right 50%: Connection Characteristics (4 clean metrics + Band 1 inline label grammar) -->
        {#if rtt}
          <div class="px-4 sm:px-6 py-4 min-w-0">
            <div class="relative flex items-center gap-1.5 mb-3.5 min-h-[24px] min-w-0" bind:this={connHelpEl}>
              <span class="text-xs font-medium text-(--slate-400) tracking-wide shrink-0">{idCopy.rttTitle}</span>
              {#if connSummary}
                <span class="text-(--slate-600) shrink-0" aria-hidden="true">·</span>
                <button
                  type="button"
                  class="id-meta-tag is-{connSummary.tone} truncate"
                  aria-expanded={isTipOpen('conn')}
                  aria-describedby={isTipOpen('conn') && connSummary.note ? 'conn-char-tip' : undefined}
                  {...tipHandlers('conn')}
                >
                  <span class="truncate">{connSummary.label}</span>
                </button>
                {#if isTipOpen('conn') && connSummary.note}
                  <div id="conn-char-tip" role="tooltip" class="tc-result-tip is-above">
                    {connSummary.note}
                  </div>
                {/if}
              {/if}
            </div>

            <div class="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3 min-w-0">
              {#if rtt.clientMinMS != null}
                <div class="min-w-0" title={idCopy.rttClientTooltip(rtt.jitterMS != null ? ms(rtt.jitterMS) : null)}>
                  <div class="text-xs text-(--slate-400) mb-1 truncate">{idCopy.rttLatency}</div>
                  <div class="font-mono text-sm text-(--slate-200) font-medium tnum whitespace-nowrap">
                    {ms(rtt.clientMinMS)}<span class="text-[11px] font-normal text-(--slate-400) ml-0.5">ms</span>
                  </div>
                </div>
              {/if}
              {#if rtt.serverTCPMS != null}
                <div class="min-w-0" title={idCopy.rttTcpTooltip}>
                  <div class="text-xs text-(--slate-400) mb-1 truncate">{idCopy.rttTcp}</div>
                  <div class="font-mono text-sm text-(--slate-200) font-medium tnum whitespace-nowrap">
                    {ms(rtt.serverTCPMS)}<span class="text-[11px] font-normal text-(--slate-400) ml-0.5">ms</span>
                  </div>
                </div>
              {/if}
              {#if rtt.deltaMS != null}
                <div class="min-w-0" title={idCopy.rttDeltaTooltip}>
                  <div class="text-xs text-(--slate-400) mb-1 truncate">{idCopy.rttDelta}</div>
                  <div
                    class="font-mono text-sm font-medium tnum whitespace-nowrap"
                    style="color:{hasProxyRelay ? '#7dd3fc' : 'var(--slate-200)'}"
                  >
                    {hasProxyRelay && rtt.deltaMS > 0 ? `+${ms(rtt.deltaMS)}` : ms(rtt.deltaMS)}<span class="text-[11px] font-normal text-(--slate-400) ml-0.5">ms</span>
                  </div>
                </div>
              {/if}
              {#if rtt.estMTU != null}
                <div class="min-w-0" title={idCopy.rttMtuTooltip(rtt.peerMSS ?? null, rtt.ipVersion ?? null, rtt.mtuClamped, rtt.serverMTU ?? null)}>
                  <div class="text-xs text-(--slate-400) mb-1 truncate">{idCopy.rttMtu}</div>
                  <div
                    class="font-mono text-sm font-medium tnum whitespace-nowrap"
                    style="color:{hasTunneling ? '#7dd3fc' : 'var(--slate-200)'}"
                  >
                    {rtt.estMTU}
                  </div>
                </div>
              {/if}
            </div>
          </div>
        {/if}
      </div>
    </div>
  {/if}
</div>
