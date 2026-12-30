<script lang="ts">
  import { getMessages, type Locale } from '../../i18n';
  import { dnsProvider } from '../../lib/dnsPresentation';
  import type { Pt } from '../../lib/flowStage';
  import { createDualProbeFlowAnim } from '../../lib/flowStageAnim.svelte';
  import { displayIP } from '../../lib/ipDisplay';
  import { stackRegionLabel, type IPv6Progress, type IPv6VerdictState, type StackExit } from '../../lib/ipv6Check';
  import FlowStagePrimitives from './FlowStagePrimitives.svelte';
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
    locale = 'zh-CN', v4, v6, verdictState, verdictNote = '',
    revealExit, busy = false, liveProgress = null, hasResult = false,
  }: Props = $props();

  let m = $derived(getMessages(locale));
  let fl = $derived(m.ipv6.flow);
  let selectedNode = $state<NodeId | null>(null);

  let activeV4 = $derived(busy && liveProgress ? liveProgress.v4 : v4);
  let activeV6 = $derived(busy && liveProgress ? liveProgress.v6 : v6);
  let v4Done = $derived(busy && liveProgress ? liveProgress.v4Done : !busy);
  let v6Done = $derived(busy && liveProgress ? liveProgress.v6Done : !busy);
  let effectiveVerdict = $derived<IPv6VerdictState>(busy ? 'unknown' : verdictState);
  let v4HasIp = $derived(Boolean(activeV4 && activeV4.ip));
  let v6HasIp = $derived(Boolean(activeV6 && activeV6.ip));
  let isV6Halted = $derived(!busy && !v6HasIp);
  let isV4Halted = $derived(!busy && !v4HasIp);

  const anim = createDualProbeFlowAnim({
    busy: () => busy,
    hasResult: () => hasResult,
    v4Done: () => Boolean(liveProgress && liveProgress.v4Done),
    v6Done: () => Boolean(liveProgress && liveProgress.v6Done),
    v4Halted: () => isV4Halted,
    v6Halted: () => isV6Halted,
  });

  let isIdle = $derived(!busy && !hasResult);
  let v4Name = $derived(
    activeV4 && activeV4.ip
      ? `${dnsProvider(activeV4.network) || fl.v4Idle} · ${stackRegionLabel(activeV4, locale)}`
      : isIdle ? fl.v4Idle : busy && !v4Done ? fl.v4Probing : fl.v4Disconnected,
  );
  let v4CompactName = $derived(
    activeV4 && activeV4.ip ? `${stackRegionLabel(activeV4, locale)} · ${dnsProvider(activeV4.network) || fl.v4Idle}` : v4Name,
  );
  let v4DisplayIP = $derived(
    activeV4 && activeV4.ip ? displayIP(activeV4.ip, revealExit) : isIdle ? m.common.idle : busy && !v4Done ? '…' : m.ipv6.page.unreachableShort,
  );

  let v6Name = $derived(
    activeV6 && activeV6.ip
      ? `${dnsProvider(activeV6.network) || fl.v6Idle} · ${stackRegionLabel(activeV6, locale)}`
      : isIdle ? fl.v6Idle : busy && !v6Done ? fl.v6Probing : fl.v6Disconnected,
  );
  let v6CompactName = $derived(
    activeV6 && activeV6.ip ? `${stackRegionLabel(activeV6, locale)} · ${dnsProvider(activeV6.network) || fl.v6Idle}` : v6Name,
  );
  let v6DisplayIP = $derived.by(() => {
    if (activeV6 && activeV6.ip) return displayIP(activeV6.ip, revealExit);
    if (isIdle) return m.common.idle;
    if (busy && !v6Done) return '…';
    return v4HasIp ? fl.v6OnlyV4 : m.ipv6.page.unreachableShort;
  });

  let v6Accent = $derived.by(() => {
    if (busy) {
      if (!v6Done) return 'var(--warn)';
      return v6HasIp ? 'var(--sig)' : 'var(--unknown)';
    }
    if (effectiveVerdict === 'leaked') return 'var(--leak)';
    return isV6Halted ? 'var(--unknown)' : 'var(--sig)';
  });
  let v4Accent = $derived(
    busy ? (v4Done ? (v4HasIp ? 'var(--sig)' : 'var(--unknown)') : 'var(--warn)')
      : isV4Halted ? 'var(--unknown)' : 'var(--sig)',
  );
  let judgeAccent = $derived(
    busy ? 'var(--warn)' : effectiveVerdict === 'leaked' ? 'var(--leak)' : effectiveVerdict === 'clear' ? 'var(--sig)' : 'var(--unknown)',
  );
  let towerTone = $derived<'leak' | 'sig' | 'sky' | 'neutral'>(
    !busy && effectiveVerdict === 'leaked' ? 'leak' : v6HasIp ? 'sig' : 'neutral',
  );
  let livePhase = $derived(liveProgress ? liveProgress.phase : 'probing');
  let verdictTitleText = $derived(
    isIdle ? m.common.idle : busy ? (livePhase === 'comparing' ? fl.verdictComparing : fl.verdictBusy) : m.ipv6.status[effectiveVerdict],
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
    if (selectedNode === 'browser') return fl.inspectorBrowser;
    if (selectedNode === 'v6') {
      return activeV6 && activeV6.ip
        ? fl.inspectorV6(v6Name, v6DisplayIP, activeV6.asn)
        : v4HasIp ? fl.inspectorV6Empty : fl.inspectorV6BothOffline;
    }
    if (selectedNode === 'v4') {
      return activeV4 && activeV4.ip ? fl.inspectorV4(v4Name, v4DisplayIP, activeV4.asn) : fl.inspectorV4Empty;
    }
    const cleanNote = verdictNote ? verdictNote.replace(/[。；.;]+$/, '') : '';
    return fl.inspectorJudge(verdictTitleText, cleanNote && !busy ? cleanNote : '');
  });
  let ariaSummary = $derived(
    isIdle ? fl.ariaIdle : busy && !hasResult ? fl.ariaBusy : fl.ariaResult(v4Name, v4DisplayIP, v6Name, v6DisplayIP, verdictTitleText),
  );
  const toggleNode = (id: NodeId) => { selectedNode = selectedNode === id ? null : id; };
</script>

{#snippet v6Node(prefix: string, pos: Pt, compact: boolean)}
  <FlowStagePrimitives
    kind="tower" {prefix} {pos} {compact} tone={towerTone} accent={v6Accent} dashed={isV6Halted}
    showRipple={busy && v6HasIp && anim.v6T >= 0.44} showSignalArc={false}
    selected={selectedNode === 'v6'} ariaLabel={fl.v6Aria}
    title={v6Name} compactTitle={v6CompactName}
    sub={v6HasIp ? `${v6DisplayIP} · IPv6` : v6DisplayIP} compactSub={v6DisplayIP}
    monoSub={v6HasIp} onSelect={() => toggleNode('v6')}
  />
{/snippet}

{#snippet v4Node(prefix: string, pos: Pt, compact: boolean)}
  <FlowStagePrimitives
    kind="gateway" {prefix} {pos} {compact} hasIp={v4HasIp} accent={v4Accent} dashed={isV4Halted}
    showRipple={busy && v4HasIp && anim.v4T >= 0.44} selected={selectedNode === 'v4'} ariaLabel={fl.v4Aria}
    title={v4Name} compactTitle={v4CompactName}
    sub={v4HasIp ? `${v4DisplayIP} · IPv4` : v4DisplayIP} compactSub={v4DisplayIP}
    monoSub={v4HasIp} onSelect={() => toggleNode('v4')}
  />
{/snippet}

<FlowStageShell
  idPrefix="v6" {ariaSummary} {busy} statusAccent={v6Accent} {statusText}
  upper={{
    accent: v6Accent, strokeWidth: busy ? 2.5 : 2.3, strokeOpacity: busy && !v6Done ? 0.55 : 0.82,
    halted: isV6Halted, active: anim.v6Active, t: anim.v6T,
    packetLabel: 'IPv6', packetDesktopW: 44, packetMobileW: 40,
    wireLeftLabel: fl.wireV6, wireRightLabel: isV6Halted ? fl.wireDisconnected : fl.wireV6Right,
    mobileWireLabel: 'IPv6', mobileWireW: 42,
  }}
  lower={{
    accent: v4Accent, strokeWidth: v4HasIp ? 2.4 : 1.8, strokeOpacity: v4HasIp ? 0.82 : 0.45,
    halted: isV4Halted, active: anim.v4Active, t: anim.v4T,
    packetLabel: 'IPv4', packetDesktopW: 44, packetMobileW: 40,
    wireLeftLabel: fl.wireV4, wireRightLabel: isV4Halted ? fl.wireDisconnected : fl.wireV4Right,
    mobileWireLabel: 'IPv4', mobileWireW: 42,
  }}
  browserLabel={fl.browserNode} browserAria={fl.browserAria} browserSelected={selectedNode === 'browser'}
  onSelectBrowser={() => toggleNode('browser')}
  judgeLabel={fl.judgeNode} judgeAria={fl.judgeAria} judgeSelected={selectedNode === 'judge'}
  {judgeAccent} judgeVerdictTitle={verdictTitleText}
  showJudgeRipple={(!busy && hasResult && !anim.pendingRipple) || (busy && livePhase === 'comparing')}
  verdictPulsing={anim.verdictPulsing} verdictPulseT={anim.verdictPulseT}
  onSelectJudge={() => toggleNode('judge')}
  {inspectorInfo} closeAria={m.home.feedback.close} onCloseInspector={() => { selectedNode = null; }}
  upperNode={v6Node} lowerNode={v4Node}
/>
