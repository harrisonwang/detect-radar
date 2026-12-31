<script lang="ts">
  import { getMessages, joinList, type Locale } from '../../i18n';
  import type { DNSProgress } from '../../lib/dnsCheck';
  import { dnsProvider, dnsRegion, isLiveResolverSuspect } from '../../lib/dnsPresentation';
  import type { Pt } from '../../lib/flowStage';
  import { createCyclicFlowAnim } from '../../lib/flowStageAnim.svelte';
  import { displayIP, displayIPsInText } from '../../lib/ipDisplay';
  import type { DNSExit } from '../../lib/types';
  import FlowStagePrimitives from './FlowStagePrimitives.svelte';
  import FlowStageShell from './FlowStageShell.svelte';

  interface DNSFlowProviderSummary {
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
    locale = 'zh-CN', exit, verdictState, providers, resolverCount,
    revealExit, busy = false, liveProgress = null, hasResult = false, ecsLeakSubnet = '',
  }: Props = $props();

  let m = $derived(getMessages(locale));
  let fl = $derived(m.dns.flow);
  let selectedNode = $state<NodeId | null>(null);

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
  let activeResolverCount = $derived(busy && liveProgress ? liveProgress.resolvers.length : resolverCount);
  let effectiveVerdict = $derived<VerdictState>(busy ? 'unknown' : verdictState);
  let isUnobservedBranch = $derived(!busy && effectiveVerdict === 'unobserved');

  const anim = createCyclicFlowAnim({
    busy: () => busy,
    hasResult: () => hasResult,
    hasLowerReady: () => Boolean(activeExit && activeExit.ip),
    upperPhase: () => {
      if (!liveProgress || liveProgress.phase === 'probing') return 'probe';
      return liveProgress.phase === 'collecting' ? 'collect' : 'done';
    },
    upperHalted: () => isUnobservedBranch,
    lowerArriveMs: 1400,
    upperCycleMs: 2400,
    upperCollectMs: 1400,
  });

  let isIdle = $derived(!busy && !hasResult);
  let exitUnavailable = $derived(!busy && hasResult && !(activeExit && activeExit.ip));
  let exitAccent = $derived(exitUnavailable ? 'var(--unknown)' : 'var(--sig)');
  let exitHasIp = $derived(Boolean(activeExit && activeExit.ip));
  let exitName = $derived(
    activeExit && activeExit.ip
      ? `${dnsProvider(activeExit.network) || fl.exitDefault} · ${dnsRegion(activeExit.country, locale)}`
      : isIdle ? fl.exitIdle : exitUnavailable ? m.webrtc.flow.subMissingExit : fl.exitFetching,
  );
  let exitDisplayIP = $derived(
    activeExit && activeExit.ip
      ? displayIP(activeExit.ip, revealExit)
      : isIdle ? m.common.idle : exitUnavailable ? m.ipv6.page.unreachableShort : '…',
  );

  let providerSummaryText = $derived.by(() => {
    const list = effectiveVerdict === 'suspected' ? activeProviders.filter((p) => p.suspect) : activeProviders;
    const unique = [...new Set((list.length ? list : activeProviders).map((p) => p.name).filter(Boolean))];
    if (!unique.length) return fl.resolverDefault;
    const joined = joinList(unique.slice(0, 2), locale);
    return unique.length > 2 ? fl.moreProviders(joined) : joined;
  });

  let resolverTitle = $derived.by(() => {
    if (isIdle) return fl.resolverIdle;
    if (busy && activeResolverCount === 0) return fl.resolverWaiting;
    if (!busy && effectiveVerdict === 'unobserved') return fl.resolverUnobserved;
    if (!busy && effectiveVerdict === 'unknown') return activeProviders.length ? providerSummaryText : fl.resolverUnknown;
    const first = activeProviders[0];
    const suspect = activeProviders.find((p) => p.suspect);
    const regionCode = effectiveVerdict === 'suspected'
      ? (suspect ? suspect.country : first ? first.country : '')
      : activeProviders.length === 1 || busy ? (first ? first.country : '') : '';
    return regionCode ? `${providerSummaryText} · ${dnsRegion(regionCode, locale)}` : providerSummaryText;
  });

  let resolverSub = $derived.by(() => {
    if (isIdle) return m.common.idle;
    if (busy) {
      if (liveProgress && liveProgress.phase === 'collecting') {
        return fl.subCollecting(liveProgress.completedRounds, liveProgress.totalRounds, activeResolverCount);
      }
      if (liveProgress && liveProgress.phase === 'assessing') return fl.subAssessing(activeResolverCount);
      const started = liveProgress ? Math.max(1, liveProgress.startedRounds) : 1;
      const total = liveProgress ? liveProgress.totalRounds : 3;
      return fl.subProbing(started, total);
    }
    if (effectiveVerdict === 'suspected') return ecsLeakSubnet ? fl.subSuspectedEcs : fl.subSuspected;
    if (effectiveVerdict === 'clear') {
      return activeProviders.length > 0 && activeProviders.every((p) => p.type === 'public')
        ? fl.subClearPublic(activeResolverCount)
        : fl.subClearCount(activeResolverCount);
    }
    return effectiveVerdict === 'unobserved' ? fl.subUnobserved : fl.subUnknownCount(activeResolverCount);
  });

  let dnsAccent = $derived(
    busy
      ? liveProgress && (liveProgress.phase === 'collecting' || liveProgress.phase === 'assessing') ? 'var(--info)' : 'var(--warn)'
      : effectiveVerdict === 'suspected' ? 'var(--leak)' : effectiveVerdict === 'clear' ? 'var(--sig)' : 'var(--unknown)',
  );
  let towerTone = $derived<'leak' | 'sig' | 'sky' | 'neutral'>(
    !busy && effectiveVerdict === 'suspected' ? 'leak'
      : !busy && effectiveVerdict === 'clear' ? 'sig'
        : busy && activeResolverCount > 0 ? 'sky' : 'neutral',
  );
  let livePhase = $derived(liveProgress ? liveProgress.phase : 'probing');
  let showResolverRipple = $derived(busy && (livePhase === 'collecting' || (!isUnobservedBranch && anim.upperT >= 0.44)));
  let showExitRipple = $derived(busy && exitHasIp && anim.lowerT >= 0.44);
  let showAuthorityRipple = $derived(
    (!busy && hasResult && !anim.pendingRipple) ||
    (busy && (livePhase === 'assessing' || (livePhase === 'collecting' && anim.upperT > 0.94))),
  );
  let verdictTitleText = $derived(
    isIdle ? m.common.idle : busy ? (livePhase === 'assessing' ? fl.verdictAssessing : fl.verdictSampling) : m.dns.status[effectiveVerdict],
  );
  let inspectorInfo = $derived.by(() => {
    if (!selectedNode) return null;
    if (selectedNode === 'browser') return fl.inspectorBrowser;
    if (selectedNode === 'resolver') return fl.inspectorResolver(resolverTitle, resolverSub);
    if (selectedNode === 'exit') return fl.inspectorExit(exitName, exitDisplayIP, activeExit ? activeExit.asn : undefined);
    return fl.inspectorAuthority;
  });
  let statusText = $derived.by(() => {
    if (!busy) return '';
    if (!liveProgress || liveProgress.phase === 'probing') {
      return fl.statusProbing(liveProgress ? Math.max(1, liveProgress.startedRounds) : 1, liveProgress ? liveProgress.totalRounds : 3);
    }
    return liveProgress.phase === 'collecting'
      ? fl.statusCollecting(liveProgress.completedRounds, liveProgress.totalRounds, liveProgress.resolvers.length)
      : fl.statusAssessing;
  });
  let ariaSummary = $derived(
    isIdle ? fl.ariaIdle : busy && !hasResult ? fl.ariaBusy : fl.ariaResult(resolverTitle, resolverSub, exitName, exitDisplayIP, verdictTitleText),
  );
  const toggleNode = (id: NodeId) => { selectedNode = selectedNode === id ? null : id; };
</script>

{#snippet resolverNode(prefix: string, pos: Pt, compact: boolean)}
  <FlowStagePrimitives
    kind="tower" {prefix} {pos} {compact} tone={towerTone} accent={dnsAccent} dashed={isUnobservedBranch}
    showRipple={showResolverRipple} selected={selectedNode === 'resolver'} ariaLabel={fl.resolverAria}
    title={resolverTitle} sub={resolverSub} compactTitle={resolverTitle} compactSub={resolverSub}
    onSelect={() => toggleNode('resolver')}
  />
{/snippet}

{#snippet exitNode(prefix: string, pos: Pt, compact: boolean)}
  <FlowStagePrimitives
    kind="gateway" {prefix} {pos} {compact} hasIp={exitHasIp} accent={exitAccent} dashed={exitUnavailable}
    showRipple={showExitRipple} selected={selectedNode === 'exit'} ariaLabel={fl.exitAria}
    title={exitName} compactTitle={exitName}
    sub={exitHasIp ? `${exitDisplayIP} · ${fl.exitSuffix}` : isIdle ? m.common.idle : exitUnavailable ? exitDisplayIP : fl.exitSuffix}
    compactSub={exitHasIp ? exitDisplayIP : isIdle ? m.common.idle : exitUnavailable ? exitDisplayIP : fl.exitWaitingCompact}
    monoSub={exitHasIp} onSelect={() => toggleNode('exit')}
  />
{/snippet}

<FlowStageShell
  idPrefix="dns" {ariaSummary} {busy} statusAccent={dnsAccent} {statusText}
  upper={{
    accent: dnsAccent, strokeWidth: busy ? 2.5 : 2.3,
    strokeOpacity: busy && livePhase === 'probing' && anim.upperT < 0.22 ? 0.45 : 0.82,
    halted: isUnobservedBranch, active: anim.upperActive, t: anim.upperT,
    packetLabel: 'DNS', packetDesktopW: 42, packetMobileW: 38,
    wireLeftLabel: fl.wireDns,
    wireRightLabel: isUnobservedBranch ? fl.wireNoCapture : effectiveVerdict === 'suspected' && ecsLeakSubnet ? fl.wireAuthEcs(displayIPsInText(ecsLeakSubnet, revealExit)) : fl.wireAuth,
    mobileWireLabel: 'DNS', mobileWireW: 44,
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
  judgeLabel={fl.authorityNode} judgeAria={fl.authorityAria} judgeSelected={selectedNode === 'authority'}
  judgeAccent={dnsAccent} judgeVerdictTitle={verdictTitleText} showJudgeRipple={showAuthorityRipple}
  verdictPulsing={anim.verdictPulsing} verdictPulseT={anim.verdictPulseT}
  onSelectJudge={() => toggleNode('authority')}
  {inspectorInfo} closeAria={m.home.feedback.close} onCloseInspector={() => { selectedNode = null; }}
  upperNode={resolverNode} lowerNode={exitNode}
/>
