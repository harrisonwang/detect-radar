<script lang="ts">
  import { onDestroy } from 'svelte';
  import { getMessages, type Locale } from '../../i18n';
  import { dnsProvider } from '../../lib/dnsPresentation';
  import {
    easeInOut,
    easeOut,
    handleSvgNodeKey,
    prefersReducedMotion,
    truncateSvgText,
    type Pt,
  } from '../../lib/flowStage';
  import { displayIP } from '../../lib/ipDisplay';
  import {
    stackRegionLabel,
    type IPv6Progress,
    type IPv6VerdictState,
    type StackExit,
  } from '../../lib/ipv6Check';
  import FlowStageShell from './FlowStageShell.svelte';

  type NodeId = 'browser' | 'v6' | 'v4' | 'judge';

  interface Props {
    locale?: Locale;
    v4: StackExit | null;
    v6: StackExit | null;
    verdictState: IPv6VerdictState;
    verdictNote?: string;
    revealExit: boolean;
    busy?: boolean;
    liveProgress?: IPv6Progress | null;
    hasResult?: boolean;
  }

  let {
    locale = 'zh-CN',
    v4,
    v6,
    verdictState,
    verdictNote = '',
    revealExit,
    busy = false,
    liveProgress = null,
    hasResult = false,
  }: Props = $props();

  let m = $derived(getMessages(locale));
  let fl = $derived(m.ipv6.flow);

  let v4T = $state(1);
  let v4Active = $state(false);
  let v6T = $state(1);
  let v6Active = $state(false);
  let verdictPulseT = $state(1);
  let verdictPulsing = $state(false);
  let selectedNode = $state<NodeId | null>(null);

  let rafId = 0;
  let hadLiveScan = false;
  let lastBusy = false;
  let scanStartAt = 0;

  let v4Phase: 'idle' | 'probing' | 'arriving' | 'finishing' | 'docked' = 'idle';
  let v4ArrivedAt = 0;
  let v4FromT = 0;

  let v6Phase: 'idle' | 'probing' | 'arriving' | 'finishing' | 'docked' = 'idle';
  let v6ArrivedAt = 0;
  let v6FromT = 0;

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

    if (v4Phase === 'probing') {
      const u = Math.min(1, (now - scanStartAt) / 850);
      v4T = easeOut(u) * 0.45;
      v4Active = true;
      keepGoing = true;
    } else if (v4Phase === 'arriving' || v4Phase === 'finishing') {
      const u = Math.min(1, (now - v4ArrivedAt) / 850);
      v4T = v4FromT + easeInOut(u) * (1 - v4FromT);
      if (u >= 1) {
        v4T = 1;
        v4Active = false;
        v4Phase = 'docked';
      } else {
        v4Active = true;
        keepGoing = true;
      }
    }

    if (v6Phase === 'probing') {
      const u = Math.min(1, (now - scanStartAt) / 900);
      v6T = easeOut(u) * 0.45;
      v6Active = true;
      keepGoing = true;
    } else if (v6Phase === 'arriving' || v6Phase === 'finishing') {
      const u = Math.min(1, (now - v6ArrivedAt) / 850);
      v6T = v6FromT + easeInOut(u) * (1 - v6FromT);
      if (u >= 1) {
        v6T = 1;
        v6Active = false;
        v6Phase = 'docked';
      } else {
        v6Active = true;
        keepGoing = true;
      }
    }

    if (pendingVerdictRipple && v4Phase === 'docked' && v6Phase === 'docked') {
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

  let activeV4 = $derived(busy && liveProgress ? liveProgress.v4 : v4);
  let activeV6 = $derived(busy && liveProgress ? liveProgress.v6 : v6);
  let v4Done = $derived(busy && liveProgress ? liveProgress.v4Done : !busy);
  let v6Done = $derived(busy && liveProgress ? liveProgress.v6Done : !busy);
  let effectiveVerdict = $derived<IPv6VerdictState>(busy ? 'unknown' : verdictState);

  let isV6Halted = $derived(!busy && !activeV6?.ip);
  let isV4Halted = $derived(!busy && !activeV4?.ip);

  $effect(() => {
    const reduced = prefersReducedMotion();
    const liveV4Ready = Boolean(liveProgress?.v4Done);
    const liveV6Ready = Boolean(liveProgress?.v6Done);

    if (busy) {
      if (!lastBusy) {
        lastBusy = true;
        hadLiveScan = true;
        scanStartAt = performance.now();
        pendingVerdictRipple = false;
        verdictPulsing = false;
        verdictPulseT = 1;

        if (reduced) {
          v4Phase = liveV4Ready ? 'docked' : 'probing';
          v4T = liveV4Ready ? 1 : 0.45;
          v4Active = false;
          v6Phase = liveV6Ready ? 'docked' : 'probing';
          v6T = liveV6Ready ? 1 : 0.45;
          v6Active = false;
          stopAnim();
          return;
        }

        v4Phase = liveV4Ready ? 'arriving' : 'probing';
        v4ArrivedAt = scanStartAt;
        v4FromT = 0;
        v4T = 0;
        v4Active = true;

        v6Phase = liveV6Ready ? 'arriving' : 'probing';
        v6ArrivedAt = scanStartAt;
        v6FromT = 0;
        v6T = 0;
        v6Active = true;
        ensureRaf();
      } else if (reduced) {
        if (liveV4Ready) {
          v4Phase = 'docked';
          v4T = 1;
        }
        if (liveV6Ready) {
          v6Phase = 'docked';
          v6T = 1;
        }
      } else {
        if (liveV4Ready && v4Phase === 'probing') {
          v4Phase = 'arriving';
          v4ArrivedAt = performance.now();
          v4FromT = v4T;
          ensureRaf();
        }
        if (liveV6Ready && v6Phase === 'probing') {
          v6Phase = 'arriving';
          v6ArrivedAt = performance.now();
          v6FromT = v6T;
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
        v4Phase = 'docked';
        v4T = 1;
        v4Active = false;
        v6Phase = 'docked';
        v6T = 1;
        v6Active = false;
        verdictPulsing = false;
        verdictPulseT = 1;
        stopAnim();
      } else {
        const now = performance.now();
        if (v4Active && !isV4Halted && v4T < 0.98) {
          v4Phase = 'finishing';
          v4ArrivedAt = now;
          v4FromT = v4T;
        } else {
          v4Phase = 'docked';
          v4T = 1;
          v4Active = false;
        }
        if (v6Active && !isV6Halted && v6T < 0.98) {
          v6Phase = 'finishing';
          v6ArrivedAt = now;
          v6FromT = v6T;
        } else {
          v6Phase = 'docked';
          v6T = 1;
          v6Active = false;
        }
        pendingVerdictRipple = true;
        ensureRaf();
      }
    } else if (!hasResult || (!pendingVerdictRipple && !verdictPulsing && v4Phase !== 'finishing' && v6Phase !== 'finishing')) {
      hadLiveScan = false;
      pendingVerdictRipple = false;
      v4Phase = 'docked';
      v4T = 1;
      v4Active = false;
      v6Phase = 'docked';
      v6T = 1;
      v6Active = false;
      verdictPulsing = false;
      verdictPulseT = 1;
      stopAnim();
    }
  });

  function toggleNode(id: NodeId) {
    selectedNode = selectedNode === id ? null : id;
  }

  function formatDisplayIP(ip: string): string {
    return displayIP(ip, revealExit);
  }

  let isIdle = $derived(!busy && !hasResult);

  let v4Name = $derived(
    activeV4?.ip
      ? `${dnsProvider(activeV4.network) || fl.v4Idle} · ${stackRegionLabel(activeV4, locale)}`
      : isIdle
        ? fl.v4Idle
        : busy && !v4Done
          ? fl.v4Probing
          : fl.v4Disconnected,
  );
  let v4CompactName = $derived(
    activeV4?.ip
      ? `${stackRegionLabel(activeV4, locale)} · ${dnsProvider(activeV4.network) || fl.v4Idle}`
      : v4Name,
  );
  let v4DisplayIP = $derived(
    activeV4?.ip ? formatDisplayIP(activeV4.ip) : isIdle ? m.common.idle : busy && !v4Done ? '…' : m.ipv6.page.unreachableShort,
  );

  let v6Name = $derived(
    activeV6?.ip
      ? `${dnsProvider(activeV6.network) || fl.v6Idle} · ${stackRegionLabel(activeV6, locale)}`
      : isIdle
        ? fl.v6Idle
        : busy && !v6Done
          ? fl.v6Probing
          : fl.v6Disconnected,
  );
  let v6CompactName = $derived(
    activeV6?.ip
      ? `${stackRegionLabel(activeV6, locale)} · ${dnsProvider(activeV6.network) || fl.v6Idle}`
      : v6Name,
  );
  let v6DisplayIP = $derived(
    activeV6?.ip
      ? formatDisplayIP(activeV6.ip)
      : isIdle
        ? m.common.idle
        : busy && !v6Done
          ? '…'
          : activeV4?.ip
            ? fl.v6OnlyV4
            : m.ipv6.page.unreachableShort,
  );

  let v6Accent = $derived(
    busy
      ? v6Done
        ? activeV6?.ip
          ? 'var(--sig)'
          : 'var(--unknown)'
        : 'var(--warn)'
      : effectiveVerdict === 'leaked'
        ? 'var(--leak)'
        : isV6Halted
          ? 'var(--unknown)'
          : 'var(--sig)',
  );

  let v4Accent = $derived(
    busy
      ? v4Done
        ? activeV4?.ip
          ? 'var(--sig)'
          : 'var(--unknown)'
        : 'var(--warn)'
      : isV4Halted
        ? 'var(--unknown)'
        : 'var(--sig)',
  );

  let judgeAccent = $derived(
    busy
      ? 'var(--warn)'
      : effectiveVerdict === 'leaked'
        ? 'var(--leak)'
        : effectiveVerdict === 'clear'
          ? 'var(--sig)'
          : 'var(--unknown)',
  );

  let showV6Ripple = $derived(busy && Boolean(activeV6?.ip) && v6T >= 0.44);
  let showV4Ripple = $derived(busy && Boolean(activeV4?.ip) && v4T >= 0.44);
  let showJudgeRipple = $derived(
    (!busy && hasResult && !pendingVerdictRipple) ||
    (busy && liveProgress?.phase === 'comparing'),
  );

  let verdictTitleText = $derived(
    isIdle
      ? m.common.idle
      : busy
        ? liveProgress?.phase === 'comparing'
          ? fl.verdictComparing
          : fl.verdictBusy
        : m.ipv6.status[effectiveVerdict],
  );

  let statusText = $derived.by(() => {
    if (!busy) return '';
    if (!liveProgress) return fl.statusInit;
    if (liveProgress.phase === 'comparing') return fl.statusComparing;
    if (liveProgress.v4Done && !liveProgress.v6Done) return fl.statusWaitV6;
    if (!liveProgress.v4Done && liveProgress.v6Done) return fl.statusWaitV4;
    return fl.statusBoth;
  });

  let inspectorInfo = $derived.by(() => {
    if (!selectedNode) return null;
    switch (selectedNode) {
      case 'browser':
        return fl.inspectorBrowser;
      case 'v6':
        return activeV6?.ip
          ? fl.inspectorV6(v6Name, v6DisplayIP, activeV6.asn)
          : activeV4?.ip
            ? fl.inspectorV6Empty
            : fl.inspectorV6BothOffline;
      case 'v4':
        return activeV4?.ip
          ? fl.inspectorV4(v4Name, v4DisplayIP, activeV4.asn)
          : fl.inspectorV4Empty;
      case 'judge': {
        const cleanNote = verdictNote ? verdictNote.replace(/[。；.;]+$/, '') : '';
        return fl.inspectorJudge(verdictTitleText, cleanNote && !busy ? cleanNote : '');
      }
    }
  });

  let ariaSummary = $derived(
    isIdle
      ? fl.ariaIdle
      : busy && !hasResult
        ? fl.ariaBusy
        : fl.ariaResult(v4Name, v4DisplayIP, v6Name, v6DisplayIP, verdictTitleText),
  );
</script>

{#snippet v6Node(prefix: string, n6: Pt, compact: boolean)}
  <g
    class="dfs-node-hit"
    role="button"
    tabindex="0"
    aria-label={fl.v6Aria}
    onclick={() => toggleNode('v6')}
    onkeydown={(e) => handleSvgNodeKey(e, () => toggleNode('v6'))}
    transform={`translate(${n6[0]}, ${n6[1]})`}
  >
    <ellipse
      cx="0"
      cy="20"
      rx="30"
      ry="11"
      fill={!busy && effectiveVerdict === 'leaked'
        ? 'rgba(248, 113, 113, 0.18)'
        : activeV6?.ip
          ? 'rgba(74, 222, 128, 0.14)'
          : 'rgba(0,0,0,0.45)'}
    />
    {#if showV6Ripple}
      <ellipse cx="0" cy="18" rx="35" ry="13" fill="none" stroke={v6Accent} stroke-width="1.6" opacity="0.72" />
    {/if}
    {#if selectedNode === 'v6'}
      <ellipse cx="0" cy="16" rx="36" ry="15" fill="none" stroke="var(--radar-400)" stroke-width="1.4" stroke-dasharray="4 3" />
    {/if}
    <polygon
      points="0,-24 22,-13 0,-2 -22,-13"
      fill={!busy && effectiveVerdict === 'leaked'
        ? `url(#${prefix}-top-leak)`
        : activeV6?.ip
          ? `url(#${prefix}-top-sig)`
          : `url(#${prefix}-top)`}
      stroke={v6Accent}
      stroke-width="0.95"
      stroke-dasharray={isV6Halted ? '3 2' : undefined}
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
    <line x1="0" y1="-13" x2="0" y2="-28" stroke={v6Accent} stroke-width="1.6" stroke-linecap="round" />
    <circle cx="0" cy="-29" r="2.8" fill={v6Accent} />
    <circle cx="-11" cy="3" r="2" fill={v6Accent} />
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
        {truncateSvgText(v6CompactName, 13.5)}
      </text>
      <text
        x="0"
        y="51"
        text-anchor="middle"
        fill={!busy && effectiveVerdict === 'leaked' ? '#f87171' : '#94a3b8'}
        font-size="10.5"
        font-family={activeV6?.ip ? "'JetBrains Mono', ui-monospace, monospace" : undefined}
      >
        {truncateSvgText(v6DisplayIP, 14)}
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
        {truncateSvgText(v6Name, 28)}
      </text>
      <text
        x="0"
        y="-37"
        text-anchor="middle"
        fill={!busy && effectiveVerdict === 'leaked' ? '#f87171' : '#94a3b8'}
        font-size="10.5"
        font-family={activeV6?.ip ? "'JetBrains Mono', ui-monospace, monospace" : undefined}
      >
        {activeV6?.ip ? `${truncateSvgText(v6DisplayIP, 22)} · IPv6` : truncateSvgText(v6DisplayIP, 26)}
      </text>
    {/if}
  </g>
{/snippet}

{#snippet v4Node(prefix: string, n4: Pt, compact: boolean)}
  <g
    class="dfs-node-hit"
    role="button"
    tabindex="0"
    aria-label={fl.v4Aria}
    onclick={() => toggleNode('v4')}
    onkeydown={(e) => handleSvgNodeKey(e, () => toggleNode('v4'))}
    transform={`translate(${n4[0]}, ${n4[1]})`}
  >
    <ellipse cx="0" cy="20" rx="28" ry="10" fill={activeV4?.ip ? 'rgba(74, 222, 128, 0.14)' : 'rgba(0,0,0,0.48)'} />
    {#if showV4Ripple}
      <ellipse cx="0" cy="18" rx="34" ry="13" fill="none" stroke="var(--sig)" stroke-width="1.5" opacity="0.65" />
    {/if}
    {#if selectedNode === 'v4'}
      <ellipse cx="0" cy="16" rx="35" ry="14" fill="none" stroke="var(--radar-400)" stroke-width="1.4" stroke-dasharray="4 3" />
    {/if}
    <polygon
      points="0,-28 21,-18 0,-8 -21,-18"
      fill={activeV4?.ip ? `url(#${prefix}-top-sig)` : `url(#${prefix}-top)`}
      stroke={v4Accent}
      stroke-width="0.9"
      stroke-dasharray={isV4Halted ? '3 2' : undefined}
      stroke-opacity={activeV4?.ip ? 0.78 : 0.45}
    />
    <polygon points="-21,-18 0,-8 0,18 -21,8" fill={`url(#${prefix}-left)`} stroke="#334155" stroke-width="0.85" />
    <polygon points="0,-8 21,-18 21,8 0,18" fill={`url(#${prefix}-right)`} stroke="#1e293b" stroke-width="0.85" />
    <line x1="-16" y1="-10" x2="-4" y2="-4" stroke={v4Accent} stroke-width="1.8" stroke-linecap="round" opacity={activeV4?.ip ? 0.92 : 0.4} />
    <line x1="-16" y1="-2" x2="-4" y2="4" stroke="#38bdf8" stroke-width="1.4" stroke-linecap="round" opacity="0.55" />
    <line x1="-16" y1="6" x2="-4" y2="12" stroke="#64748b" stroke-width="1.4" stroke-linecap="round" opacity="0.55" />
    <circle cx="0" cy="0" r="30" fill="transparent" />
    {#if compact}
      <text x="0" y="36" text-anchor="middle" fill="#f8fafc" font-size="11.5" font-weight="600">{truncateSvgText(v4CompactName, 13.5)}</text>
      <text x="0" y="51" text-anchor="middle" fill="#94a3b8" font-size="10.5" font-family={activeV4?.ip ? "'JetBrains Mono', ui-monospace, monospace" : undefined}>{truncateSvgText(v4DisplayIP, 14)}</text>
    {:else}
      <text x="0" y="38" text-anchor="middle" fill="#f8fafc" font-size="12" font-weight="600">{truncateSvgText(v4Name, 26)}</text>
      <text x="0" y="53" text-anchor="middle" fill="#94a3b8" font-size="10.5" font-family={activeV4?.ip ? "'JetBrains Mono', ui-monospace, monospace" : undefined}>{activeV4?.ip ? `${v4DisplayIP} · IPv4` : v4DisplayIP}</text>
    {/if}
  </g>
{/snippet}

<FlowStageShell
  idPrefix="v6"
  {ariaSummary}
  {busy}
  statusAccent={v6Accent}
  {statusText}
  upper={{
    accent: v6Accent,
    strokeWidth: busy ? 2.5 : 2.3,
    strokeOpacity: busy && !v6Done ? 0.55 : 0.82,
    halted: isV6Halted,
    active: v6Active,
    t: v6T,
    packetLabel: 'IPv6',
    packetDesktopW: 44,
    packetMobileW: 40,
    wireLeftLabel: fl.wireV6,
    wireRightLabel: isV6Halted ? fl.wireDisconnected : fl.wireV6Right,
    mobileWireLabel: 'IPv6',
    mobileWireW: 42,
  }}
  lower={{
    accent: v4Accent,
    strokeWidth: activeV4?.ip ? 2.4 : 1.8,
    strokeOpacity: activeV4?.ip ? 0.82 : 0.45,
    halted: isV4Halted,
    active: v4Active,
    t: v4T,
    packetLabel: 'IPv4',
    packetDesktopW: 44,
    packetMobileW: 40,
    wireLeftLabel: fl.wireV4,
    wireRightLabel: isV4Halted ? fl.wireDisconnected : fl.wireV4Right,
    mobileWireLabel: 'IPv4',
    mobileWireW: 42,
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
  upperNode={v6Node}
  lowerNode={v4Node}
/>
