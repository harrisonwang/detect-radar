<script lang="ts">
  import { getMessages, type Locale } from '../../i18n';
  import { dnsProvider, dnsRegion } from '../../lib/dnsPresentation';
  import type { Pt } from '../../lib/flowStage';
  import { createCyclicFlowAnim } from '../../lib/flowStageAnim.svelte';
  import { displayIP } from '../../lib/ipDisplay';
  import type { DNSExit } from '../../lib/types';
  import type { WebRTCProgress, WebRTCVerdictReason, WebRTCVerdictState } from '../../lib/webrtcCheck';
  import { buildWebrtcFlowView } from '../../features/webrtc';
  import FlowStagePrimitives from './FlowStagePrimitives.svelte';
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
    locale = 'zh-CN', exit, verdictState, verdictReason, verdictNote = '',
    apiSupported, publicIPs, suspectIPs, localIPs, mdnsHosts,
    revealExit, busy = false, liveProgress = null, hasResult = false,
  }: Props = $props();

  let m = $derived(getMessages(locale));
  let fl = $derived(m.webrtc.flow);
  let dnsFl = $derived(m.dns.flow);
  let selectedNode = $state<NodeId | null>(null);

  let activeExit = $derived(busy && liveProgress ? liveProgress.exit : exit);
  let activeApiSupported = $derived(busy && liveProgress ? liveProgress.apiSupported : apiSupported);
  let activePublicIPs = $derived(busy && liveProgress ? liveProgress.publicIPs : publicIPs);
  let activeLocalIPs = $derived(busy && liveProgress ? liveProgress.localIPs : localIPs);
  let activeMdnsHosts = $derived(busy && liveProgress ? liveProgress.mdnsHosts : mdnsHosts);
  let activeCandidateCount = $derived(
    busy && liveProgress ? liveProgress.candidateCount : publicIPs.length + localIPs.length + mdnsHosts.length,
  );
  let effectiveVerdict = $derived<WebRTCVerdictState>(busy ? 'unknown' : verdictState);
  let isHaltedBranch = $derived(!busy && (!activeApiSupported || verdictReason === 'no-candidates'));
  let livePhase = $derived(liveProgress ? liveProgress.phase : 'gathering');

  const anim = createCyclicFlowAnim({
    busy: () => busy,
    hasResult: () => hasResult,
    hasLowerReady: () => Boolean(activeExit && activeExit.ip),
    upperPhase: () => livePhase === 'collected' ? 'collect' : livePhase === 'comparing' ? 'done' : 'probe',
    upperHalted: () => isHaltedBranch,
    lowerArriveMs: 1100,
    upperCycleMs: 2000,
    upperCollectMs: 1000,
  });

  let isIdle = $derived(!busy && !hasResult);
  let exitHasIp = $derived(Boolean(activeExit && activeExit.ip));
  let exitUnavailable = $derived(!busy && hasResult && !exitHasIp);
  let exitAccent = $derived(exitUnavailable ? 'var(--unknown)' : 'var(--sig)');
  let exitName = $derived(
    activeExit && activeExit.ip
      ? `${dnsProvider(activeExit.network) || dnsFl.exitDefault} · ${dnsRegion(activeExit.country, locale)}`
      : isIdle ? dnsFl.exitIdle : exitUnavailable ? fl.subMissingExit : dnsFl.exitFetching,
  );
  let exitDisplayIP = $derived(
    activeExit && activeExit.ip
      ? displayIP(activeExit.ip, revealExit)
      : isIdle ? m.common.idle : exitUnavailable ? m.ipv6.page.unreachableShort : '…',
  );

  let view = $derived(buildWebrtcFlowView({
    locale, busy, isIdle, hasResult, verdictState: effectiveVerdict, verdictReason, verdictNote,
    activePublicIPs, activeLocalIPs, activeMdnsHosts, suspectIPs, activeCandidateCount,
    revealExit, liveProgress, exitName, exitDisplayIP, exitAsn: activeExit ? activeExit.asn : undefined,
  }));

  let stunAccent = $derived.by(() => {
    if (busy) {
      return livePhase === 'collected' || livePhase === 'comparing' ? 'var(--info)' : 'var(--warn)';
    }
    if (effectiveVerdict === 'leaked') return 'var(--leak)';
    if (isHaltedBranch) return 'var(--unknown)';
    return effectiveVerdict === 'clear' ? 'var(--sig)' : 'var(--unknown)';
  });
  let judgeAccent = $derived(
    busy ? stunAccent : effectiveVerdict === 'leaked' ? 'var(--leak)' : effectiveVerdict === 'clear' ? 'var(--sig)' : 'var(--unknown)',
  );
  let towerTone = $derived<'leak' | 'sig' | 'sky' | 'neutral'>(
    !busy && effectiveVerdict === 'leaked' ? 'leak'
      : !busy && effectiveVerdict === 'clear' && !isHaltedBranch ? 'sig'
        : busy && activeCandidateCount > 0 ? 'sky' : 'neutral',
  );
  let showStunRipple = $derived(busy && (livePhase === 'collected' || (!isHaltedBranch && anim.upperT >= 0.44)));
  let showExitRipple = $derived(busy && exitHasIp && anim.lowerT >= 0.44);
  let showJudgeRipple = $derived(
    (!busy && hasResult && !anim.pendingRipple) ||
    (busy && (livePhase === 'comparing' || (livePhase === 'collected' && anim.upperT > 0.94))),
  );
  const toggleNode = (id: NodeId) => { selectedNode = selectedNode === id ? null : id; };
</script>

{#snippet stunNode(prefix: string, pos: Pt, compact: boolean)}
  <FlowStagePrimitives
    kind="tower" {prefix} {pos} {compact} tone={towerTone} accent={stunAccent} dashed={isHaltedBranch}
    showRipple={showStunRipple} selected={selectedNode === 'stun'} ariaLabel={fl.stunAria}
    title={view.stunTitle} sub={view.stunSub} compactTitle={view.stunTitle} compactSub={view.stunSubCompact}
    monoSub={view.stunSubIsIP} onSelect={() => toggleNode('stun')}
  />
{/snippet}

{#snippet exitNode(prefix: string, pos: Pt, compact: boolean)}
  <FlowStagePrimitives
    kind="gateway" {prefix} {pos} {compact} hasIp={exitHasIp} accent={exitAccent} dashed={exitUnavailable}
    showRipple={showExitRipple} selected={selectedNode === 'exit'} ariaLabel={fl.exitAria}
    title={exitName} compactTitle={exitName}
    sub={exitHasIp ? `${exitDisplayIP} · ${dnsFl.exitSuffix}` : isIdle ? m.common.idle : exitUnavailable ? exitDisplayIP : dnsFl.exitSuffix}
    compactSub={exitHasIp ? exitDisplayIP : isIdle ? m.common.idle : exitUnavailable ? exitDisplayIP : dnsFl.exitWaitingCompact}
    monoSub={exitHasIp} onSelect={() => toggleNode('exit')}
  />
{/snippet}

<FlowStageShell
  idPrefix="w" ariaSummary={view.ariaSummary} {busy} statusAccent={stunAccent} statusText={view.statusText}
  upper={{
    accent: stunAccent, strokeWidth: busy ? 2.5 : 2.3,
    strokeOpacity: busy && livePhase === 'gathering' && anim.upperT < 0.22 ? 0.45 : 0.82,
    halted: isHaltedBranch, active: anim.upperActive, t: anim.upperT,
    packetLabel: 'WebRTC', packetDesktopW: 54, packetMobileW: 48,
    wireLeftLabel: fl.wireStun, wireRightLabel: isHaltedBranch ? fl.wireNoReturn : fl.wireLocalRead,
    mobileWireLabel: 'WebRTC', mobileWireW: 50,
  }}
  lower={{
    accent: exitAccent, strokeWidth: exitHasIp ? 2.4 : 1.8, strokeOpacity: exitHasIp ? 0.78 : 0.45,
    halted: exitUnavailable, active: anim.lowerActive, t: anim.lowerT,
    packetLabel: 'HTTPS', packetDesktopW: 48, packetMobileW: 44,
    wireLeftLabel: fl.wireHttps, wireLeftW: 48, wireRightLabel: fl.wireApi, wireRightW: 38,
    mobileWireLabel: 'HTTPS', mobileWireW: 46,
  }}
  browserLabel={fl.browserNode} browserAria={fl.browserAria} browserSelected={selectedNode === 'browser'}
  onSelectBrowser={() => toggleNode('browser')}
  judgeLabel={fl.judgeNode} judgeAria={fl.judgeAria} judgeSelected={selectedNode === 'judge'}
  {judgeAccent} judgeVerdictTitle={view.verdictTitleText} showJudgeRipple={showJudgeRipple}
  verdictPulsing={anim.verdictPulsing} verdictPulseT={anim.verdictPulseT}
  onSelectJudge={() => toggleNode('judge')}
  inspectorInfo={view.inspectorFor(selectedNode)} closeAria={m.home.feedback.close}
  onCloseInspector={() => { selectedNode = null; }}
  upperNode={stunNode} lowerNode={exitNode}
/>
