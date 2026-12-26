<script lang="ts">
  import { onDestroy } from 'svelte';
  import { getMessages, type Locale } from '../../i18n';
  import { dnsProvider, dnsRegion } from '../../lib/dnsPresentation';
  import {
    easeInOut,
    easeOut,
    handleSvgNodeKey,
    prefersReducedMotion,
    truncateSvgText,
    type Pt,
  } from '../../lib/flowStage';
  import { displayIP } from '../../lib/ipDisplay';
  import type { DNSExit } from '../../lib/types';
  import type { WebRTCProgress, WebRTCVerdictReason, WebRTCVerdictState } from '../../lib/webrtcCheck';
  import FlowStageShell from './FlowStageShell.svelte';

  type NodeId = 'browser' | 'stun' | 'exit' | 'judge';

  interface Props {
    locale?: Locale;
    exit: DNSExit | null;
    verdictState: WebRTCVerdictState;
    verdictReason?: WebRTCVerdictReason;
    verdictNote?: string;
    apiSupported: boolean;
    publicIPs: string[];
    suspectIPs: string[];
    localIPs: string[];
    mdnsHosts: string[];
    revealExit: boolean;
    busy?: boolean;
    liveProgress?: WebRTCProgress | null;
    hasResult?: boolean;
  }

  let {
    locale = 'zh-CN',
    exit,
    verdictState,
    verdictReason,
    verdictNote = '',
    apiSupported,
    publicIPs,
    suspectIPs,
    localIPs,
    mdnsHosts,
    revealExit,
    busy = false,
    liveProgress = null,
    hasResult = false,
  }: Props = $props();

  let m = $derived(getMessages(locale));
  let fl = $derived(m.webrtc.flow);
  let dnsFl = $derived(m.dns.flow);

  let httpsT = $state(1);
  let httpsActive = $state(false);
  let stunT = $state(1);
  let stunActive = $state(false);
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

  let stunPhase: 'idle' | 'gathering' | 'collected' | 'comparing' | 'finishing' | 'docked' = 'idle';
  let stunPhaseStartAt = 0;
  let stunFromT = 0;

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
      const u = Math.min(1, (now - httpsArrivedAt) / 1100);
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

    if (stunPhase === 'gathering') {
      stunActive = true;
      const dur = 2000;
      const cycle = ((now - scanStartAt) % dur) / dur;
      if (cycle < 0.72) {
        stunT = easeInOut(cycle / 0.72) * 0.51;
      } else {
        stunT = 0.51 - Math.sin(((cycle - 0.72) / 0.28) * Math.PI) * 0.025;
      }
      keepGoing = true;
    } else if (stunPhase === 'collected') {
      const u = Math.min(1, (now - stunPhaseStartAt) / 1000);
      stunT = stunFromT + easeInOut(u) * (1 - stunFromT);
      if (u >= 1) {
        stunT = 1;
        stunActive = false;
        stunPhase = 'docked';
      } else {
        stunActive = true;
        keepGoing = true;
      }
    } else if (stunPhase === 'finishing') {
      const u = Math.min(1, (now - stunPhaseStartAt) / 750);
      stunT = stunFromT + easeInOut(u) * (1 - stunFromT);
      if (u >= 1) {
        stunT = 1;
        stunActive = false;
        stunPhase = 'docked';
      } else {
        stunActive = true;
        keepGoing = true;
      }
    }

    if (pendingVerdictRipple && httpsPhase === 'docked' && stunPhase === 'docked') {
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
  let activeApiSupported = $derived(
    busy && liveProgress ? liveProgress.apiSupported : apiSupported,
  );
  let activePublicIPs = $derived(busy && liveProgress ? liveProgress.publicIPs : publicIPs);
  let activeLocalIPs = $derived(busy && liveProgress ? liveProgress.localIPs : localIPs);
  let activeMdnsHosts = $derived(busy && liveProgress ? liveProgress.mdnsHosts : mdnsHosts);
  let activeCandidateCount = $derived(
    busy && liveProgress
      ? liveProgress.candidateCount
      : publicIPs.length + localIPs.length + mdnsHosts.length,
  );

  let effectiveVerdict = $derived<WebRTCVerdictState>(busy ? 'unknown' : verdictState);
  let isHaltedBranch = $derived(
    !busy && (!activeApiSupported || verdictReason === 'no-candidates'),
  );

  $effect(() => {
    const reduced = prefersReducedMotion();
    const hasLiveExit = Boolean(activeExit?.ip);
    const livePhase = liveProgress?.phase ?? 'gathering';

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
          stunPhase = livePhase;
          stunT = livePhase === 'gathering' ? 0.5 : 1;
          stunActive = false;
          stopAnim();
          return;
        }

        httpsPhase = hasLiveExit ? 'arriving' : 'probing';
        httpsArrivedAt = scanStartAt;
        httpsFromT = 0;
        httpsT = 0;
        httpsActive = true;

        stunPhase = livePhase === 'comparing' ? 'docked' : livePhase;
        stunPhaseStartAt = scanStartAt;
        stunFromT = 0;
        stunT = 0;
        stunActive = stunPhase !== 'docked';
        ensureRaf();
      } else if (reduced) {
        if (hasLiveExit) {
          httpsPhase = 'docked';
          httpsT = 1;
        }
        stunT = livePhase === 'gathering' ? 0.5 : 1;
      } else {
        if (hasLiveExit && httpsPhase === 'probing') {
          httpsPhase = 'arriving';
          httpsArrivedAt = performance.now();
          httpsFromT = httpsT;
          ensureRaf();
        }
        if (livePhase === 'collected' && stunPhase === 'gathering') {
          stunPhase = 'collected';
          stunPhaseStartAt = performance.now();
          stunFromT = Math.max(stunT, 0.48);
          stunActive = true;
          ensureRaf();
        } else if (livePhase === 'comparing') {
          if (stunPhase === 'gathering') {
            stunPhase = 'collected';
            stunPhaseStartAt = performance.now();
            stunFromT = Math.max(stunT, 0.48);
            stunActive = true;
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
        stunPhase = 'docked';
        stunT = 1;
        stunActive = false;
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
        if (stunActive && !isHaltedBranch && stunT < 0.98) {
          stunPhase = 'finishing';
          stunPhaseStartAt = now;
          stunFromT = stunT;
        } else {
          stunPhase = 'docked';
          stunT = 1;
          stunActive = false;
        }
        pendingVerdictRipple = true;
        ensureRaf();
      }
    } else if (!hasResult || (!pendingVerdictRipple && !verdictPulsing && httpsPhase !== 'finishing' && stunPhase !== 'finishing')) {
      hadLiveScan = false;
      pendingVerdictRipple = false;
      httpsPhase = 'docked';
      httpsT = 1;
      httpsActive = false;
      stunPhase = 'docked';
      stunT = 1;
      stunActive = false;
      verdictPulsing = false;
      verdictPulseT = 1;
      stopAnim();
    }
  });

  function toggleNode(id: NodeId) {
    selectedNode = selectedNode === id ? null : id;
  }

  function formatCandidateIP(ip: string): string {
    return displayIP(ip, revealExit);
  }

  let isIdle = $derived(!busy && !hasResult);
  let exitUnavailable = $derived(!busy && hasResult && !activeExit?.ip);
  let exitAccent = $derived(exitUnavailable ? 'var(--unknown)' : 'var(--sig)');

  let exitName = $derived(
    activeExit?.ip
      ? `${dnsProvider(activeExit.network) || dnsFl.exitDefault} · ${dnsRegion(activeExit.country, locale)}`
      : isIdle
        ? dnsFl.exitIdle
        : exitUnavailable
          ? fl.subMissingExit
          : dnsFl.exitFetching,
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

  let stunTitle = $derived.by(() => {
    if (isIdle) return fl.titleProbe;
    if (busy) {
      if (activePublicIPs.length > 0) return fl.titlePublic;
      if (activeLocalIPs.length > 0) return fl.titleLocal;
      if (activeMdnsHosts.length > 0) return fl.titleMdns;
      return fl.titleProbe;
    }

    switch (verdictReason) {
      case 'disabled':
        return fl.titleDisabled;
      case 'no-candidates':
        return fl.titleNoCands;
      case 'mdns-protected':
        return fl.titleMdns;
      case 'local-exposed':
        return fl.titleLocal;
      case 'dual-stack':
        return fl.titlePublic;
      case 'same-prefix':
        return fl.titleIPv6;
      case 'same-network':
        return fl.titleSameNet;
      case 'reverse-split':
      case 'public-leak':
      case 'matches-exit':
      case 'missing-exit':
      case 'assessment-unavailable':
      default:
        return fl.titlePublic;
    }
  });

  let stunSub = $derived.by(() => {
    if (isIdle) return m.common.idle;
    if (busy) {
      const firstPub = activePublicIPs[0];
      if (firstPub) return formatCandidateIP(firstPub);
      const firstLocal = activeLocalIPs[0];
      if (firstLocal) return formatCandidateIP(firstLocal);
      if (activeCandidateCount > 0) return fl.subCount(activeCandidateCount);
      return fl.subGathering;
    }

    switch (verdictReason) {
      case 'disabled':
        return fl.subDisabled;
      case 'no-candidates':
        return fl.subNoCands;
      case 'mdns-protected':
        return fl.subMdns(activeMdnsHosts.length);
      case 'local-exposed': {
        const ip = activeLocalIPs[0];
        if (!ip) return fl.subLocalFallback;
        return activeLocalIPs.length > 1
          ? fl.subLocalMore(formatCandidateIP(ip), activeLocalIPs.length)
          : fl.subLocalSingle(formatCandidateIP(ip));
      }
      case 'reverse-split': {
        const ip = suspectIPs[0] ?? activePublicIPs[0];
        if (!ip) return fl.subReverseSplitFallback;
        return suspectIPs.length > 1
          ? fl.subReverseSplitMore(formatCandidateIP(ip), suspectIPs.length)
          : fl.subReverseSplitSingle(formatCandidateIP(ip));
      }
      case 'public-leak': {
        const ip = suspectIPs[0] ?? activePublicIPs[0];
        if (!ip) return fl.subLeakFallback;
        return suspectIPs.length > 1
          ? fl.subLeakMore(formatCandidateIP(ip), suspectIPs.length)
          : fl.subLeakSingle(formatCandidateIP(ip));
      }
      case 'dual-stack': {
        const ip = activePublicIPs[0];
        return fl.subDual(ip ? formatCandidateIP(ip) : undefined);
      }
      case 'same-prefix': {
        const ip = activePublicIPs[0];
        return fl.subPrefix(ip ? formatCandidateIP(ip) : undefined);
      }
      case 'same-network': {
        const ip = activePublicIPs[0];
        return fl.subSameNet(ip ? formatCandidateIP(ip) : undefined);
      }
      case 'assessment-unavailable': {
        const ip = activePublicIPs[0];
        return fl.subUnavail(ip ? formatCandidateIP(ip) : undefined);
      }
      case 'missing-exit': {
        const ip = activePublicIPs[0];
        return ip ? formatCandidateIP(ip) : fl.subMissingExit;
      }
      case 'matches-exit':
      default: {
        const ip = activePublicIPs[0] ?? activeLocalIPs[0];
        return fl.subMatch(ip ? formatCandidateIP(ip) : undefined);
      }
    }
  });

  let stunSubCompact = $derived.by(() => {
    if (isIdle) return m.common.idle;
    if (busy) return stunSub;
    switch (verdictReason) {
      case 'mdns-protected':
        return fl.subMdnsCompact(activeMdnsHosts.length);
      case 'local-exposed':
        return activeLocalIPs[0] ? formatCandidateIP(activeLocalIPs[0]) : fl.subLocalCompactFallback;
      case 'reverse-split': {
        const ip = suspectIPs[0] ?? activePublicIPs[0];
        return ip ? formatCandidateIP(ip) : fl.subReverseSplitFallback;
      }
      case 'public-leak': {
        const ip = suspectIPs[0] ?? activePublicIPs[0];
        return ip ? formatCandidateIP(ip) : fl.subLeakFallback;
      }
      case 'dual-stack':
      case 'same-prefix':
      case 'same-network':
      case 'assessment-unavailable':
      case 'missing-exit':
      case 'matches-exit':
      default: {
        const ip = activePublicIPs[0] ?? activeLocalIPs[0];
        return ip ? formatCandidateIP(ip) : stunSub;
      }
    }
  });

  let stunSubIsIP = $derived(/^(?:\d{1,3}\.){2}|^[0-9a-fA-F]{1,4}:/.test(stunSub));

  let stunAccent = $derived(
    busy
      ? liveProgress?.phase === 'collected' || liveProgress?.phase === 'comparing'
        ? '#38bdf8'
        : 'var(--warn)'
      : effectiveVerdict === 'leaked'
        ? 'var(--leak)'
        : isHaltedBranch
          ? 'var(--unknown)'
          : effectiveVerdict === 'clear'
            ? 'var(--sig)'
            : 'var(--unknown)',
  );

  let judgeAccent = $derived(
    busy
      ? stunAccent
      : effectiveVerdict === 'leaked'
        ? 'var(--leak)'
        : effectiveVerdict === 'clear'
          ? 'var(--sig)'
          : 'var(--unknown)',
  );

  let showStunRipple = $derived(
    busy && (liveProgress?.phase === 'collected' || (!isHaltedBranch && stunT >= 0.44)),
  );
  let showExitRipple = $derived(busy && Boolean(activeExit?.ip) && httpsT >= 0.44);
  let showJudgeRipple = $derived(
    (!busy && hasResult && !pendingVerdictRipple) ||
    (busy && (liveProgress?.phase === 'comparing' || (liveProgress?.phase === 'collected' && stunT > 0.94))),
  );

  let verdictTitleText = $derived(
    isIdle
      ? m.common.idle
      : busy
        ? liveProgress?.phase === 'comparing'
          ? fl.verdictComparing
          : fl.verdictBusy
        : m.webrtc.status[effectiveVerdict],
  );

  let inspectorInfo = $derived.by(() => {
    if (!selectedNode) return null;
    switch (selectedNode) {
      case 'browser':
        return fl.inspectorBrowser;
      case 'stun':
        return fl.inspectorStun(stunTitle, stunSub);
      case 'exit':
        return fl.inspectorExit(exitName, exitDisplayIP, activeExit?.asn);
      case 'judge': {
        const cleanNote = verdictNote ? verdictNote.replace(/[。；.;]+$/, '') : '';
        return fl.inspectorJudge(verdictTitleText, cleanNote && !busy ? cleanNote : '');
      }
    }
  });

  let statusText = $derived.by(() => {
    if (!busy) return '';
    if (!liveProgress || liveProgress.phase === 'gathering') {
      return fl.statusGathering;
    }
    if (liveProgress.phase === 'collected') {
      return fl.statusCollected(liveProgress.candidateCount);
    }
    return fl.statusComparing;
  });

  let ariaSummary = $derived(
    isIdle
      ? fl.ariaIdle
      : busy && !hasResult
        ? fl.ariaBusy
        : fl.ariaResult(stunTitle, stunSub, exitName, exitDisplayIP, verdictTitleText),
  );
</script>

{#snippet stunNode(prefix: string, st: Pt, compact: boolean)}
  <g
    class="dfs-node-hit"
    role="button"
    tabindex="0"
    aria-label={fl.stunAria}
    onclick={() => toggleNode('stun')}
    onkeydown={(e) => handleSvgNodeKey(e, () => toggleNode('stun'))}
    transform={`translate(${st[0]}, ${st[1]})`}
  >
    <ellipse
      cx="0"
      cy="20"
      rx="30"
      ry="11"
      fill={!busy && effectiveVerdict === 'leaked'
        ? 'rgba(248, 113, 113, 0.18)'
        : !busy && effectiveVerdict === 'clear' && !isHaltedBranch
          ? 'rgba(74, 222, 128, 0.14)'
          : busy && activeCandidateCount > 0
            ? 'rgba(56, 189, 248, 0.16)'
            : 'rgba(0,0,0,0.45)'}
    />
    {#if showStunRipple}
      <ellipse cx="0" cy="18" rx="35" ry="13" fill="none" stroke={stunAccent} stroke-width="1.6" opacity="0.72" />
    {/if}
    {#if selectedNode === 'stun'}
      <ellipse cx="0" cy="16" rx="36" ry="15" fill="none" stroke="var(--radar-400)" stroke-width="1.4" stroke-dasharray="4 3" />
    {/if}
    <polygon
      points="0,-24 22,-13 0,-2 -22,-13"
      fill={!busy && effectiveVerdict === 'leaked'
        ? `url(#${prefix}-top-leak)`
        : !busy && effectiveVerdict === 'clear' && !isHaltedBranch
          ? `url(#${prefix}-top-sig)`
          : `url(#${prefix}-top)`}
      stroke={stunAccent}
      stroke-width="0.95"
      stroke-dasharray={isHaltedBranch ? '3 2' : undefined}
      stroke-opacity="0.82"
    />
    <polygon
      points="-22,-13 0,-2 0,18 -22,7"
      fill={`url(#${prefix}-left)`}
      stroke={!busy && effectiveVerdict === 'leaked' ? 'rgba(248,113,113,0.4)' : '#334155'}
      stroke-width="0.85"
    />
    <polygon
      points="0,-2 22,-13 22,7 0,18"
      fill={`url(#${prefix}-right)`}
      stroke={!busy && effectiveVerdict === 'leaked' ? 'rgba(248,113,113,0.28)' : '#1e293b'}
      stroke-width="0.85"
    />
    <line x1="0" y1="-13" x2="0" y2="-28" stroke={stunAccent} stroke-width="1.6" stroke-linecap="round" />
    <circle cx="0" cy="-29" r="2.8" fill={stunAccent} />
    <path d="M -9 -24 A 11 5 0 0 1 9 -24" fill="none" stroke={stunAccent} stroke-width="1.1" opacity="0.65" />
    <circle cx="-11" cy="3" r="2" fill={stunAccent} />
    <circle cx="-5" cy="6" r="1.5" fill="#94a3b8" opacity="0.65" />
    <circle cx="0" cy="0" r="30" fill="transparent" />
    {#if compact}
      <text
        x="0"
        y="36"
        text-anchor="middle"
        fill={!busy && effectiveVerdict === 'leaked' ? '#fca5a5' : '#f8fafc'}
        font-size="11.5"
        font-weight="600"
      >
        {truncateSvgText(stunTitle, 12.5)}
      </text>
      <text
        x="0"
        y="51"
        text-anchor="middle"
        fill={!busy && effectiveVerdict === 'leaked' ? '#f87171' : '#94a3b8'}
        font-size="10.5"
        font-family={stunSubIsIP ? "'JetBrains Mono', ui-monospace, monospace" : undefined}
      >
        {truncateSvgText(stunSubCompact, 14)}
      </text>
    {:else}
      <text
        x="0"
        y="-52"
        text-anchor="middle"
        fill={!busy && effectiveVerdict === 'leaked' ? '#fca5a5' : '#f8fafc'}
        font-size="12"
        font-weight="600"
      >
        {truncateSvgText(stunTitle, 28)}
      </text>
      <text
        x="0"
        y="-37"
        text-anchor="middle"
        fill={!busy && effectiveVerdict === 'leaked' ? '#f87171' : '#94a3b8'}
        font-size="10.5"
        font-family={stunSubIsIP ? "'JetBrains Mono', ui-monospace, monospace" : undefined}
      >
        {truncateSvgText(stunSub, 30)}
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
      <text x="0" y="51" text-anchor="middle" fill="#94a3b8" font-size="10.5" font-family={activeExit?.ip ? "'JetBrains Mono', ui-monospace, monospace" : undefined}>{activeExit?.ip ? truncateSvgText(exitDisplayIP, 14) : isIdle ? m.common.idle : exitUnavailable ? truncateSvgText(exitDisplayIP, 14) : dnsFl.exitWaitingCompact}</text>
    {:else}
      <text x="0" y="38" text-anchor="middle" fill="#f8fafc" font-size="12" font-weight="600">{truncateSvgText(exitName, 26)}</text>
      <text x="0" y="53" text-anchor="middle" fill="#94a3b8" font-size="10.5" font-family={activeExit?.ip ? "'JetBrains Mono', ui-monospace, monospace" : undefined}>{activeExit?.ip ? `${truncateSvgText(exitDisplayIP, 28)} · ${dnsFl.exitSuffix}` : isIdle ? m.common.idle : exitUnavailable ? exitDisplayIP : dnsFl.exitSuffix}</text>
    {/if}
  </g>
{/snippet}

<FlowStageShell
  idPrefix="w"
  {ariaSummary}
  {busy}
  statusAccent={stunAccent}
  {statusText}
  upper={{
    accent: stunAccent,
    strokeWidth: busy ? 2.5 : 2.3,
    strokeOpacity: busy && liveProgress?.phase === 'gathering' && stunT < 0.22 ? 0.45 : 0.82,
    halted: isHaltedBranch,
    active: stunActive,
    t: stunT,
    packetLabel: 'WebRTC',
    packetDesktopW: 54,
    packetMobileW: 48,
    wireLeftLabel: fl.wireStun,
    wireRightLabel: isHaltedBranch ? fl.wireNoReturn : fl.wireLocalRead,
    mobileWireLabel: 'WebRTC',
    mobileWireW: 50,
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
  judgeLabel={fl.judgeNode}
  judgeAria={fl.judgeAria}
  judgeSelected={selectedNode === 'judge'}
  {judgeAccent}
  judgeVerdictTitle={verdictTitleText}
  {showJudgeRipple}
  {verdictPulsing}
  {verdictPulseT}
  onSelectJudge={() => toggleNode('judge')}
  {inspectorInfo}
  closeAria={m.home.feedback.close}
  onCloseInspector={() => {
    selectedNode = null;
  }}
  upperNode={stunNode}
  lowerNode={exitNode}
/>
