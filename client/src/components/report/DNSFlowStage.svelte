<script lang="ts">
  import { onDestroy } from 'svelte';
  import { getMessages, joinList, type Locale } from '../../i18n';
  import type { DNSProgress } from '../../lib/dnsCheck';
  import { dnsProvider, dnsRegion, isLiveResolverSuspect } from '../../lib/dnsPresentation';
  import {
    easeInOut,
    easeOut,
    handleSvgNodeKey,
    prefersReducedMotion,
    truncateSvgText,
    type Pt,
  } from '../../lib/flowStage';
  import { displayIP, displayIPsInText } from '../../lib/ipDisplay';
  import type { DNSExit } from '../../lib/types';
  import FlowStageShell from './FlowStageShell.svelte';

  export interface DNSFlowProviderSummary {
    name: string;
    country: string;
    type?: 'public' | 'access' | 'hosting';
    suspect: boolean;
    count: number;
  }

  type VerdictState = 'suspected' | 'clear' | 'unknown' | 'unobserved';
  type NodeId = 'browser' | 'resolver' | 'exit' | 'authority';

  interface Props {
    locale?: Locale;
    exit: DNSExit | null;
    verdictState: VerdictState;
    providers: DNSFlowProviderSummary[];
    resolverCount: number;
    revealExit: boolean;
    busy?: boolean;
    liveProgress?: DNSProgress | null;
    hasResult?: boolean;
    ecsLeakSubnet?: string;
  }

  let {
    locale = 'zh-CN',
    exit,
    verdictState,
    providers,
    resolverCount,
    revealExit,
    busy = false,
    liveProgress = null,
    hasResult = false,
    ecsLeakSubnet = '',
  }: Props = $props();

  let m = $derived(getMessages(locale));
  let fl = $derived(m.dns.flow);

  let httpsT = $state(1);
  let httpsActive = $state(false);
  let dnsT = $state(1);
  let dnsActive = $state(false);
  let verdictPulseT = $state(1);
  let verdictPulsing = $state(false);
  let selectedNode = $state<NodeId | null>(null);

  let rafId = 0;
  let hadLiveScan = false;
  let lastBusy = false;
  let scanStartAt = 0;

  let httpsPhase: 'idle' | 'probing' | 'arriving' | 'finishing' | 'docked' = 'idle';
  let httpsArrivedAt = 0;
  let httpsFromT = 0;

  let dnsPhase: 'idle' | 'probing' | 'collecting' | 'assessing' | 'finishing' | 'docked' = 'idle';
  let dnsPhaseStartAt = 0;
  let dnsFromT = 0;

  let pendingVerdictRipple = false;
  let verdictRippleStartAt = 0;

  function stopAnim() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function stepAnimation(now: number) {
    let keepGoing = false;

    if (httpsPhase === 'probing') {
      const u = Math.min(1, (now - scanStartAt) / 850);
      httpsT = easeOut(u) * 0.42;
      httpsActive = true;
      keepGoing = true;
    } else if (httpsPhase === 'arriving') {
      const u = Math.min(1, (now - httpsArrivedAt) / 1400);
      const mid = Math.max(httpsFromT, 0.5);
      if (u < 0.42) {
        httpsT = httpsFromT + easeInOut(u / 0.42) * (mid - httpsFromT);
      } else if (u < 0.58) {
        httpsT = mid;
      } else {
        httpsT = mid + easeInOut((u - 0.58) / 0.42) * (1 - mid);
      }
      if (u >= 1) {
        httpsT = 1;
        httpsActive = false;
        httpsPhase = 'docked';
      } else {
        httpsActive = true;
        keepGoing = true;
      }
    } else if (httpsPhase === 'finishing') {
      const u = Math.min(1, (now - httpsArrivedAt) / 700);
      httpsT = httpsFromT + easeInOut(u) * (1 - httpsFromT);
      if (u >= 1) {
        httpsT = 1;
        httpsActive = false;
        httpsPhase = 'docked';
      } else {
        httpsActive = true;
        keepGoing = true;
      }
    }

    if (dnsPhase === 'probing') {
      dnsActive = true;
      const dur = 2400;
      const cycle = ((now - scanStartAt) % dur) / dur;
      if (cycle < 0.72) {
        dnsT = easeInOut(cycle / 0.72) * 0.51;
      } else {
        dnsT = 0.51 - Math.sin(((cycle - 0.72) / 0.28) * Math.PI) * 0.025;
      }
      keepGoing = true;
    } else if (dnsPhase === 'collecting') {
      const u = Math.min(1, (now - dnsPhaseStartAt) / 1400);
      dnsT = dnsFromT + easeInOut(u) * (1 - dnsFromT);
      if (u >= 1) {
        dnsT = 1;
        dnsActive = false;
        dnsPhase = 'docked';
      } else {
        dnsActive = true;
        keepGoing = true;
      }
    } else if (dnsPhase === 'finishing') {
      const u = Math.min(1, (now - dnsPhaseStartAt) / 750);
      dnsT = dnsFromT + easeInOut(u) * (1 - dnsFromT);
      if (u >= 1) {
        dnsT = 1;
        dnsActive = false;
        dnsPhase = 'docked';
      } else {
        dnsActive = true;
        keepGoing = true;
      }
    }

    if (pendingVerdictRipple && httpsPhase === 'docked' && dnsPhase === 'docked') {
      pendingVerdictRipple = false;
      verdictPulsing = true;
      verdictRippleStartAt = now;
      verdictPulseT = 0;
      keepGoing = true;
    }

    if (verdictPulsing) {
      const u = Math.min(1, (now - verdictRippleStartAt) / 1000);
      verdictPulseT = easeOut(u);
      if (u >= 1) {
        verdictPulsing = false;
        verdictPulseT = 1;
      } else {
        keepGoing = true;
      }
    }

    if (keepGoing) {
      rafId = requestAnimationFrame(stepAnimation);
    } else {
      rafId = 0;
    }
  }

  function ensureRaf() {
    if (!rafId) {
      rafId = requestAnimationFrame(stepAnimation);
    }
  }

  onDestroy(stopAnim);

  let activeExit = $derived(busy && liveProgress ? liveProgress.exit : exit);

  let activeProviders = $derived.by<DNSFlowProviderSummary[]>(() => {
    if (busy && liveProgress) {
      return liveProgress.resolvers.map((r) => ({
        name: dnsProvider(r.isp) || r.isp || fl.resolverDefault,
        country: r.country,
        type: r.network_type,
        suspect: isLiveResolverSuspect(activeExit, r),
        count: 1,
      }));
    }
    return providers;
  });

  let activeResolverCount = $derived(
    busy && liveProgress ? liveProgress.resolvers.length : resolverCount,
  );

  let effectiveVerdict = $derived<VerdictState>(busy ? 'unknown' : verdictState);
  let isUnobservedBranch = $derived(!busy && effectiveVerdict === 'unobserved');

  $effect(() => {
    const reduced = prefersReducedMotion();
    const hasLiveExit = Boolean(activeExit?.ip);
    const livePhase = liveProgress?.phase ?? 'probing';

    if (busy) {
      if (!lastBusy) {
        lastBusy = true;
        hadLiveScan = true;
        scanStartAt = performance.now();
        pendingVerdictRipple = false;
        verdictPulsing = false;
        verdictPulseT = 1;

        if (reduced) {
          httpsPhase = hasLiveExit ? 'docked' : 'probing';
          httpsT = hasLiveExit ? 1 : 0.42;
          httpsActive = false;
          dnsPhase = livePhase;
          dnsT = livePhase === 'probing' ? 0.5 : 1;
          dnsActive = false;
          stopAnim();
          return;
        }

        httpsPhase = hasLiveExit ? 'arriving' : 'probing';
        httpsArrivedAt = scanStartAt;
        httpsFromT = 0;
        httpsT = 0;
        httpsActive = true;

        dnsPhase = livePhase === 'assessing' ? 'docked' : livePhase;
        dnsPhaseStartAt = scanStartAt;
        dnsFromT = 0;
        dnsT = 0;
        dnsActive = dnsPhase !== 'docked';
        ensureRaf();
      } else if (reduced) {
        if (hasLiveExit) {
          httpsPhase = 'docked';
          httpsT = 1;
        }
        dnsT = livePhase === 'probing' ? 0.5 : 1;
      } else {
        if (hasLiveExit && httpsPhase === 'probing') {
          httpsPhase = 'arriving';
          httpsArrivedAt = performance.now();
          httpsFromT = httpsT;
          ensureRaf();
        }
        if (livePhase === 'collecting' && dnsPhase === 'probing') {
          dnsPhase = 'collecting';
          dnsPhaseStartAt = performance.now();
          dnsFromT = Math.max(dnsT, 0.48);
          dnsActive = true;
          ensureRaf();
        } else if (livePhase === 'assessing') {
          if (dnsPhase === 'probing') {
            dnsPhase = 'collecting';
            dnsPhaseStartAt = performance.now();
            dnsFromT = Math.max(dnsT, 0.48);
            dnsActive = true;
          }
          if (httpsPhase === 'probing') {
            httpsPhase = 'arriving';
            httpsArrivedAt = performance.now();
            httpsFromT = httpsT;
          }
          ensureRaf();
        }
      }
      return;
    }

    lastBusy = false;

    if (hasResult && hadLiveScan) {
      hadLiveScan = false;
      pendingVerdictRipple = false;
      if (reduced) {
        httpsPhase = 'docked';
        httpsT = 1;
        httpsActive = false;
        dnsPhase = 'docked';
        dnsT = 1;
        dnsActive = false;
        verdictPulsing = false;
        verdictPulseT = 1;
        stopAnim();
      } else {
        const now = performance.now();
        if (httpsActive && httpsT < 0.98) {
          httpsPhase = 'finishing';
          httpsArrivedAt = now;
          httpsFromT = httpsT;
        } else {
          httpsPhase = 'docked';
          httpsT = 1;
          httpsActive = false;
        }
        if (dnsActive && !isUnobservedBranch && dnsT < 0.98) {
          dnsPhase = 'finishing';
          dnsPhaseStartAt = now;
          dnsFromT = dnsT;
        } else {
          dnsPhase = 'docked';
          dnsT = 1;
          dnsActive = false;
        }
        pendingVerdictRipple = true;
        ensureRaf();
      }
    } else if (!hasResult || (!pendingVerdictRipple && !verdictPulsing && httpsPhase !== 'finishing' && dnsPhase !== 'finishing')) {
      hadLiveScan = false;
      pendingVerdictRipple = false;
      httpsPhase = 'docked';
      httpsT = 1;
      httpsActive = false;
      dnsPhase = 'docked';
      dnsT = 1;
      dnsActive = false;
      verdictPulsing = false;
      verdictPulseT = 1;
      stopAnim();
    }
  });

  function toggleNode(id: NodeId) {
    selectedNode = selectedNode === id ? null : id;
  }

  let isIdle = $derived(!busy && !hasResult);
  let exitUnavailable = $derived(!busy && hasResult && !activeExit?.ip);
  let exitAccent = $derived(exitUnavailable ? 'var(--unknown)' : 'var(--sig)');

  let exitName = $derived(
    activeExit?.ip
      ? `${dnsProvider(activeExit.network) || fl.exitDefault} · ${dnsRegion(activeExit.country, locale)}`
      : isIdle
        ? fl.exitIdle
        : exitUnavailable
          ? m.webrtc.flow.subMissingExit
          : fl.exitFetching,
  );
  let exitDisplayIP = $derived(
    activeExit?.ip
      ? displayIP(activeExit.ip, revealExit)
      : isIdle
        ? m.common.idle
        : exitUnavailable
          ? m.ipv6.page.unreachableShort
          : '…',
  );

  let providerSummaryText = $derived.by(() => {
    const list =
      effectiveVerdict === 'suspected'
        ? activeProviders.filter((p) => p.suspect)
        : activeProviders;
    const picked = (list.length ? list : activeProviders)
      .map((p) => p.name)
      .filter(Boolean);
    const unique = [...new Set(picked)];
    if (!unique.length) return fl.resolverDefault;
    const joined = joinList(unique.slice(0, 2), locale);
    return unique.length > 2 ? fl.moreProviders(joined) : joined;
  });

  let resolverTitle = $derived.by(() => {
    if (isIdle) return fl.resolverIdle;
    if (busy && activeResolverCount === 0) return fl.resolverWaiting;
    if (!busy && effectiveVerdict === 'unobserved') return fl.resolverUnobserved;
    if (!busy && effectiveVerdict === 'unknown') {
      return activeProviders.length ? providerSummaryText : fl.resolverUnknown;
    }
    const regionCode =
      effectiveVerdict === 'suspected'
        ? activeProviders.find((p) => p.suspect)?.country ?? activeProviders[0]?.country
        : activeProviders.length === 1 || busy
          ? activeProviders[0]?.country
          : '';
    return regionCode ? `${providerSummaryText} · ${dnsRegion(regionCode, locale)}` : providerSummaryText;
  });

  let resolverSub = $derived.by(() => {
    if (isIdle) return m.common.idle;
    if (busy) {
      if (liveProgress?.phase === 'collecting') {
        return fl.subCollecting(liveProgress.completedRounds, liveProgress.totalRounds, activeResolverCount);
      }
      if (liveProgress?.phase === 'assessing') {
        return fl.subAssessing(activeResolverCount);
      }
      const started = Math.max(1, liveProgress?.startedRounds ?? 1);
      const total = liveProgress?.totalRounds ?? 3;
      return fl.subProbing(started, total);
    }
    if (effectiveVerdict === 'suspected') return ecsLeakSubnet ? fl.subSuspectedEcs : fl.subSuspected;
    if (effectiveVerdict === 'clear') {
      if (activeProviders.length > 0 && activeProviders.every((p) => p.type === 'public')) {
        return fl.subClearPublic(activeResolverCount);
      }
      return fl.subClearCount(activeResolverCount);
    }
    if (effectiveVerdict === 'unobserved') return fl.subUnobserved;
    return fl.subUnknownCount(activeResolverCount);
  });

  let dnsAccent = $derived(
    busy
      ? liveProgress?.phase === 'collecting' || liveProgress?.phase === 'assessing'
        ? '#38bdf8'
        : 'var(--warn)'
      : effectiveVerdict === 'suspected'
        ? 'var(--leak)'
        : effectiveVerdict === 'clear'
          ? 'var(--sig)'
          : 'var(--unknown)',
  );

  let showResolverRipple = $derived(
    busy && (liveProgress?.phase === 'collecting' || (!isUnobservedBranch && dnsT >= 0.44)),
  );
  let showExitRipple = $derived(
    busy && Boolean(activeExit?.ip) && httpsT >= 0.44,
  );
  let showAuthorityRipple = $derived(
    (!busy && hasResult && !pendingVerdictRipple) ||
    (busy && (liveProgress?.phase === 'assessing' || (liveProgress?.phase === 'collecting' && dnsT > 0.94))),
  );

  let verdictTitleText = $derived(
    isIdle
      ? m.common.idle
      : busy
        ? liveProgress?.phase === 'assessing'
          ? fl.verdictAssessing
          : fl.verdictSampling
        : m.dns.status[effectiveVerdict],
  );

  let inspectorInfo = $derived.by(() => {
    if (!selectedNode) return null;
    switch (selectedNode) {
      case 'browser':
        return fl.inspectorBrowser;
      case 'resolver':
        return fl.inspectorResolver(resolverTitle, resolverSub);
      case 'exit':
        return fl.inspectorExit(exitName, exitDisplayIP, activeExit?.asn);
      case 'authority':
        return fl.inspectorAuthority;
    }
  });

  let statusText = $derived.by(() => {
    if (!busy) return '';
    if (!liveProgress || liveProgress.phase === 'probing') {
      const started = Math.max(1, liveProgress?.startedRounds ?? 1);
      const total = liveProgress?.totalRounds ?? 3;
      return fl.statusProbing(started, total);
    }
    if (liveProgress.phase === 'collecting') {
      return fl.statusCollecting(liveProgress.completedRounds, liveProgress.totalRounds, liveProgress.resolvers.length);
    }
    return fl.statusAssessing;
  });

  let ariaSummary = $derived(
    isIdle
      ? fl.ariaIdle
      : busy && !hasResult
        ? fl.ariaBusy
        : fl.ariaResult(resolverTitle, resolverSub, exitName, exitDisplayIP, verdictTitleText),
  );
</script>

{#snippet resolverNode(prefix: string, res: Pt, compact: boolean)}
  <g
    class="dfs-node-hit"
    role="button"
    tabindex="0"
    aria-label={fl.resolverAria}
    onclick={() => toggleNode('resolver')}
    onkeydown={(e) => handleSvgNodeKey(e, () => toggleNode('resolver'))}
    transform={`translate(${res[0]}, ${res[1]})`}
  >
    <ellipse
      cx="0"
      cy="20"
      rx="30"
      ry="11"
      fill={!busy && effectiveVerdict === 'suspected'
        ? 'rgba(248, 113, 113, 0.18)'
        : !busy && effectiveVerdict === 'clear'
          ? 'rgba(74, 222, 128, 0.14)'
          : busy && activeResolverCount > 0
            ? 'rgba(56, 189, 248, 0.16)'
            : 'rgba(0,0,0,0.45)'}
    />
    {#if showResolverRipple}
      <ellipse cx="0" cy="18" rx="35" ry="13" fill="none" stroke={dnsAccent} stroke-width="1.6" opacity="0.72" />
    {/if}
    {#if selectedNode === 'resolver'}
      <ellipse cx="0" cy="16" rx="36" ry="15" fill="none" stroke="var(--radar-400)" stroke-width="1.4" stroke-dasharray="4 3" />
    {/if}
    <polygon
      points="0,-24 22,-13 0,-2 -22,-13"
      fill={!busy && effectiveVerdict === 'suspected'
        ? `url(#${prefix}-top-leak)`
        : !busy && effectiveVerdict === 'clear'
          ? `url(#${prefix}-top-sig)`
          : `url(#${prefix}-top)`}
      stroke={dnsAccent}
      stroke-width="0.95"
      stroke-dasharray={isUnobservedBranch ? '3 2' : undefined}
      stroke-opacity="0.82"
    />
    <polygon
      points="-22,-13 0,-2 0,18 -22,7"
      fill={`url(#${prefix}-left)`}
      stroke={!busy && effectiveVerdict === 'suspected' ? 'rgba(248,113,113,0.4)' : '#334155'}
      stroke-width="0.85"
    />
    <polygon
      points="0,-2 22,-13 22,7 0,18"
      fill={`url(#${prefix}-right)`}
      stroke={!busy && effectiveVerdict === 'suspected' ? 'rgba(248,113,113,0.28)' : '#1e293b'}
      stroke-width="0.85"
    />
    <line x1="0" y1="-13" x2="0" y2="-28" stroke={dnsAccent} stroke-width="1.6" stroke-linecap="round" />
    <circle cx="0" cy="-29" r="2.8" fill={dnsAccent} />
    <path d="M -9 -24 A 11 5 0 0 1 9 -24" fill="none" stroke={dnsAccent} stroke-width="1.1" opacity="0.65" />
    <circle cx="-11" cy="3" r="2" fill={dnsAccent} />
    <circle cx="-5" cy="6" r="1.5" fill="#94a3b8" opacity="0.65" />
    <circle cx="0" cy="0" r="30" fill="transparent" />
    {#if compact}
      <text
        x="0"
        y="36"
        text-anchor="middle"
        fill={!busy && effectiveVerdict === 'suspected' ? '#fca5a5' : '#f8fafc'}
        font-size="11.5"
        font-weight="600"
      >
        {truncateSvgText(resolverTitle, 12.5)}
      </text>
      <text
        x="0"
        y="51"
        text-anchor="middle"
        fill={!busy && effectiveVerdict === 'suspected' ? '#f87171' : '#94a3b8'}
        font-size="10.5"
      >
        {truncateSvgText(resolverSub, 14)}
      </text>
    {:else}
      <text
        x="0"
        y="-52"
        text-anchor="middle"
        fill={!busy && effectiveVerdict === 'suspected' ? '#fca5a5' : '#f8fafc'}
        font-size="12"
        font-weight="600"
      >
        {truncateSvgText(resolverTitle, 28)}
      </text>
      <text
        x="0"
        y="-37"
        text-anchor="middle"
        fill={!busy && effectiveVerdict === 'suspected' ? '#f87171' : '#94a3b8'}
        font-size="10.5"
      >
        {truncateSvgText(resolverSub, 30)}
      </text>
    {/if}
  </g>
{/snippet}

{#snippet exitNode(prefix: string, ex: Pt, compact: boolean)}
  <g
    class="dfs-node-hit"
    role="button"
    tabindex="0"
    aria-label={fl.exitAria}
    onclick={() => toggleNode('exit')}
    onkeydown={(e) => handleSvgNodeKey(e, () => toggleNode('exit'))}
    transform={`translate(${ex[0]}, ${ex[1]})`}
  >
    <ellipse cx="0" cy="20" rx="28" ry="10" fill={activeExit?.ip ? 'rgba(74, 222, 128, 0.14)' : 'rgba(0,0,0,0.48)'} />
    {#if showExitRipple}
      <ellipse cx="0" cy="18" rx="34" ry="13" fill="none" stroke="var(--sig)" stroke-width="1.5" opacity="0.65" />
    {/if}
    {#if selectedNode === 'exit'}
      <ellipse cx="0" cy="16" rx="35" ry="14" fill="none" stroke="var(--radar-400)" stroke-width="1.4" stroke-dasharray="4 3" />
    {/if}
    <polygon
      points="0,-28 21,-18 0,-8 -21,-18"
      fill={activeExit?.ip ? `url(#${prefix}-top-sig)` : `url(#${prefix}-top)`}
      stroke={exitAccent}
      stroke-width="0.9"
      stroke-dasharray={exitUnavailable ? '3 2' : undefined}
      stroke-opacity={activeExit?.ip ? 0.78 : 0.45}
    />
    <polygon points="-21,-18 0,-8 0,18 -21,8" fill={`url(#${prefix}-left)`} stroke="#334155" stroke-width="0.85" />
    <polygon points="0,-8 21,-18 21,8 0,18" fill={`url(#${prefix}-right)`} stroke="#1e293b" stroke-width="0.85" />
    <line x1="-16" y1="-10" x2="-4" y2="-4" stroke={exitAccent} stroke-width="1.8" stroke-linecap="round" opacity={activeExit?.ip ? 0.92 : 0.4} />
    <line x1="-16" y1="-2" x2="-4" y2="4" stroke="#38bdf8" stroke-width="1.4" stroke-linecap="round" opacity="0.55" />
    <line x1="-16" y1="6" x2="-4" y2="12" stroke="#64748b" stroke-width="1.4" stroke-linecap="round" opacity="0.55" />
    <circle cx="0" cy="0" r="30" fill="transparent" />
    {#if compact}
      <text x="0" y="36" text-anchor="middle" fill="#f8fafc" font-size="11.5" font-weight="600">{truncateSvgText(exitName, 12.5)}</text>
      <text x="0" y="51" text-anchor="middle" fill="#94a3b8" font-size="10.5" font-family={activeExit?.ip ? "'JetBrains Mono', ui-monospace, monospace" : undefined}>{activeExit?.ip ? truncateSvgText(exitDisplayIP, 14) : isIdle ? m.common.idle : exitUnavailable ? truncateSvgText(exitDisplayIP, 14) : fl.exitWaitingCompact}</text>
    {:else}
      <text x="0" y="38" text-anchor="middle" fill="#f8fafc" font-size="12" font-weight="600">{truncateSvgText(exitName, 26)}</text>
      <text x="0" y="53" text-anchor="middle" fill="#94a3b8" font-size="10.5" font-family={activeExit?.ip ? "'JetBrains Mono', ui-monospace, monospace" : undefined}>{activeExit?.ip ? `${truncateSvgText(exitDisplayIP, 28)} · ${fl.exitSuffix}` : isIdle ? m.common.idle : exitUnavailable ? exitDisplayIP : fl.exitSuffix}</text>
    {/if}
  </g>
{/snippet}

<FlowStageShell
  idPrefix="dns"
  {ariaSummary}
  {busy}
  statusAccent={dnsAccent}
  {statusText}
  upper={{
    accent: dnsAccent,
    strokeWidth: busy ? 2.5 : 2.3,
    strokeOpacity: busy && liveProgress?.phase === 'probing' && dnsT < 0.22 ? 0.45 : 0.82,
    halted: isUnobservedBranch,
    active: dnsActive,
    t: dnsT,
    packetLabel: 'DNS',
    packetDesktopW: 42,
    packetMobileW: 38,
    wireLeftLabel: fl.wireDns,
    wireRightLabel: isUnobservedBranch
      ? fl.wireNoCapture
      : effectiveVerdict === 'suspected' && ecsLeakSubnet
        ? fl.wireAuthEcs(displayIPsInText(ecsLeakSubnet, revealExit))
        : fl.wireAuth,
    mobileWireLabel: 'DNS',
    mobileWireW: 44,
  }}
  lower={{
    accent: exitAccent,
    strokeWidth: activeExit?.ip ? 2.4 : 1.8,
    strokeOpacity: activeExit?.ip ? 0.78 : 0.45,
    halted: exitUnavailable,
    active: httpsActive,
    t: httpsT,
    packetLabel: 'HTTPS',
    packetDesktopW: 48,
    packetMobileW: 44,
    wireLeftLabel: fl.wireHttps,
    wireLeftW: 48,
    wireRightLabel: fl.wireApi,
    wireRightW: 38,
    mobileWireLabel: 'HTTPS',
    mobileWireW: 46,
  }}
  browserLabel={fl.browserNode}
  browserAria={fl.browserAria}
  browserSelected={selectedNode === 'browser'}
  onSelectBrowser={() => toggleNode('browser')}
  judgeLabel={fl.authorityNode}
  judgeAria={fl.authorityAria}
  judgeSelected={selectedNode === 'authority'}
  judgeAccent={dnsAccent}
  judgeVerdictTitle={verdictTitleText}
  showJudgeRipple={showAuthorityRipple}
  {verdictPulsing}
  {verdictPulseT}
  onSelectJudge={() => toggleNode('authority')}
  {inspectorInfo}
  closeAria={m.home.feedback.close}
  onCloseInspector={() => {
    selectedNode = null;
  }}
  upperNode={resolverNode}
  lowerNode={exitNode}
/>
