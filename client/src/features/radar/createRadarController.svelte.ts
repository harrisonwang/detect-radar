import { untrack } from 'svelte';
import { getMessages, type Locale } from '../../i18n';
import { trackEvent } from '../../lib/analytics';
import { displayIPsInText } from '../../lib/ipDisplay';
import { BLIP_FINDINGS, blipLabel, hasRelatedBlip } from '../../lib/radarLinks';
import { type RadarSummary } from '../../lib/radarProjection';
import {
  solveAllRadarBlips,
  type RadarBlip,
  type RadarQuadrantId,
  type RadarRing,
} from '../../lib/radarSolver';
import type { Finding } from '../../lib/reportTypes';
import type { SnapshotBlip } from '../../lib/scanHistory';
import type { RadarGrade, ScanScenario } from '../../lib/types';
import { createRadarSweep, DNS_PENDING_ID } from './createRadarSweep.svelte';
import { GRADE_THEME_COLOR, RADAR_THEME_COLORS } from './radarGeometry';

export { DNS_PENDING_ID };

interface RadarControllerOptions {
  uid: string;
  locale: () => Locale;
  scenario: () => ScanScenario;
  summary: () => RadarSummary | null;
  scanId: () => string;
  isScanning: () => boolean;
  liveReady: () => boolean;
  dnsPending: () => boolean;
  scanStageLabel: () => string;
  findings: () => Finding[];
  revealed: () => boolean;
  prevBlips: () => SnapshotBlip[];
  hasPrevScan: () => boolean;
  externalFocusId: () => string | null;
  onBlipFocus: () => ((blipId: string | null) => void) | undefined;
  onLocate: () => ((target: { blipId?: string; quadrant: RadarQuadrantId }) => void) | undefined;
}

const isAnomalyRing = (ring: RadarRing) => ring === 'inner' || ring === 'middle';
const EMPTY_QUADRANTS = new Set<RadarQuadrantId>();

export function createRadarController(opts: RadarControllerOptions) {
  let m = $derived(getMessages(opts.locale()));
  let gr = $derived(m.home.grade);
  let settled = $derived(!opts.isScanning() && Boolean(opts.summary()));
  let liveActive = $derived(opts.isScanning() && opts.liveReady() && Boolean(opts.summary()));
  let gradeInfo = $derived.by(() => {
    const sum = opts.summary();
    return settled && sum ? sum.grade : null;
  });
  let activeGrade = $derived<RadarGrade>(gradeInfo ? gradeInfo.grade : '?');
  let isDoubleGlyph = $derived(activeGrade.length > 1);
  let gradeColor = $derived(settled ? GRADE_THEME_COLOR[activeGrade] : 'var(--text-muted)');
  let cardTone = $derived(settled ? activeGrade : 'pending');
  let titleText = $derived(opts.isScanning() ? gr.titles.scanning : gradeInfo ? gradeInfo.title : gr.titles.idle);
  let anomalyCount = $derived(gradeInfo ? gradeInfo.anomalyCount : 0);
  let outerHintCount = $derived(gradeInfo ? gradeInfo.outerHintCount : 0);
  let outerUnknownCount = $derived(gradeInfo ? gradeInfo.outerUnknownCount : 0);
  let countColor = $derived(anomalyCount === 0 ? RADAR_THEME_COLORS.emerald : gradeColor);
  let cornerLabels = $derived(gr.quadrants);

  let liveDnsPending = $derived(liveActive && opts.dnsPending());
  let blipSource = $derived.by<RadarBlip[]>(() => {
    const sum = opts.summary();
    if (!sum || (!settled && !liveActive)) return [];
    const blips = sum.grade.blips;
    if (!liveDnsPending) return blips;
    const rest = blips.filter((b) => b.id !== 'dns');
    const pending: RadarBlip = { id: DNS_PENDING_ID, quadrant: 'TL', label: gr.blips.dns, ring: 'outer_unknown' };
    const ipv6Idx = rest.findIndex((b) => b.id === 'ipv6');
    if (ipv6Idx >= 0) rest.splice(ipv6Idx, 0, pending);
    else rest.push(pending);
    return rest;
  });
  let solvedBlips = $derived(blipSource.length ? solveAllRadarBlips(blipSource, cornerLabels) : []);
  let cleanSet = $derived.by(() => {
    const sum = opts.summary();
    let result = EMPTY_QUADRANTS;
    if (sum && (settled || liveActive)) {
      const list = sum.grade.cleanQuadrants;
      result = new Set<RadarQuadrantId>(liveDnsPending ? list.filter((q) => q !== 'TL') : list);
    }
    return result;
  });

  let currentFinalIds = $derived.by(() => {
    const sum = opts.summary();
    return new Set(sum ? sum.grade.blips.map((b) => b.id) : []);
  });
  let prevIdSet = $derived(new Set(opts.prevBlips().map((b) => b.id)));
  let hasPrevBaseline = $derived(opts.hasPrevScan() || opts.prevBlips().length > 0);
  let hydratedPrevBlips = $derived<RadarBlip[]>(
    opts.prevBlips().map((b) => ({ ...b, label: blipLabel(b.id, gr.blips as Record<string, string>) })),
  );
  let solvedGhosts = $derived(hydratedPrevBlips.length ? solveAllRadarBlips(hydratedPrevBlips, cornerLabels) : []);

  let isPure = $derived(settled && (activeGrade === 'SS' || activeGrade === 'S'));
  let isAllClear = $derived(isPure && anomalyCount === 0 && outerUnknownCount === 0);
  let originStroke = $derived(isPure ? 'var(--sig)' : 'var(--radar-origin)');
  let beamColor = $derived(settled ? gradeColor : RADAR_THEME_COLORS.emerald);

  let scanKeyBase = $derived.by(() => {
    const id = opts.scanId();
    return id ? id.replace(/-(strict|daily)$/, '') : '';
  });
  let baseScanKey = $derived(settled && gradeInfo ? scanKeyBase || gradeInfo.grade : '');
  let blipGroupKey = $derived.by(() => {
    const sum = opts.summary();
    return scanKeyBase || (sum ? sum.grade.grade : '');
  });

  const sweep = createRadarSweep({
    scenario: opts.scenario,
    summary: opts.summary,
    isScanning: opts.isScanning,
    settled: () => settled,
    liveActive: () => liveActive,
    liveDnsPending: () => liveDnsPending,
    baseScanKey: () => baseScanKey,
    isAllClear: () => isAllClear,
    solvedBlips: () => solvedBlips,
    solvedGhosts: () => solvedGhosts,
    prevBlipsLen: () => opts.prevBlips().length,
    currentFinalIds: () => currentFinalIds,
    cleanSet: () => cleanSet,
  });

  let liveAnomalies = $derived(
    solvedBlips.filter((n) => isAnomalyRing(n.ring) && (sweep.sweepMode === 'idle' || sweep.detectedSet.has(n.id))),
  );
  let liveCount = $derived(liveAnomalies.length);
  let liveCountColor = $derived(
    liveAnomalies.some((n) => n.ring === 'inner') ? RADAR_THEME_COLORS.coral : liveCount > 0 ? RADAR_THEME_COLORS.amber : RADAR_THEME_COLORS.emerald,
  );

  let interactive = $derived(settled && sweep.sweepMode === 'idle');
  let hoverId = $state<string | null>(null);
  let pinnedId = $state<string | null>(null);
  let wrapEl = $state<HTMLDivElement | null>(null);
  let focusPingEpoch = $state(0);
  const tipDomId = `radar-tip-${opts.uid}`;

  let tipId = $derived(interactive ? (pinnedId ?? hoverId) : null);
  let activeId = $derived(interactive ? (tipId ?? opts.externalFocusId()) : null);
  let tipNode = $derived(tipId ? (solvedBlips.find((n) => n.id === tipId) ?? null) : null);
  let tipFindings = $derived(tipNode ? opts.findings().filter((f) => (BLIP_FINDINGS[tipNode.id] ?? []).includes(f.id)) : []);
  let tipTitle = $derived(tipFindings.length > 0 ? tipFindings[0].title : tipNode ? tipNode.label : '');
  let tipLines = $derived.by<string[]>(() => {
    if (!tipNode) return [];
    const facts = tipFindings.map((f) => f.fact).filter(Boolean).slice(0, 2);
    if (facts.length) return facts.map((fact) => displayIPsInText(fact, opts.revealed()));
    if (tipNode.ring === 'outer_hint') return [gr.tip.hint];
    if (tipNode.ring === 'outer_unknown') return [gr.tip.unknown];
    return [gr.tip.anomaly];
  });
  let tipPinned = $derived(tipId !== null && tipId === pinnedId);

  $effect(() => {
    void blipGroupKey;
    if (opts.isScanning()) { hoverId = null; pinnedId = null; }
  });
  $effect(() => { opts.onBlipFocus()?.(tipId); });
  $effect(() => {
    if (opts.externalFocusId() && untrack(() => interactive)) focusPingEpoch = untrack(() => focusPingEpoch) + 1;
  });
  $effect(() => {
    if (!pinnedId) return;
    const onDown = (e: PointerEvent) => {
      if (wrapEl && e.target instanceof Node && wrapEl.contains(e.target)) return;
      pinnedId = null;
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') pinnedId = null; };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  });

  function isNewAnomalyBlip(node: { id: string; ring: RadarRing }): boolean {
    return hasPrevBaseline && isAnomalyRing(node.ring) && !hasRelatedBlip(node.id, prevIdSet);
  }
  function showCleanLock(q: RadarQuadrantId): boolean {
    return cleanSet.has(q) && (sweep.lockedQuadrants.includes(q) || (sweep.sweepMode === 'idle' && settled));
  }
  function blipAria(node: { id: string; label: string }): string {
    const f = opts.findings().find((x) => (BLIP_FINDINGS[node.id] ?? []).includes(x.id));
    return f ? `${node.label}: ${f.title}` : node.label;
  }
  function togglePin(id: string) {
    if (!interactive) return;
    if (pinnedId === id) { pinnedId = null; return; }
    pinnedId = id;
    const found = solvedBlips.find((n) => n.id === id);
    trackEvent('radar-blip-open', { page: 'home', blip: id, ring: found ? found.ring : 'unknown' });
  }
  function handleBlipKey(e: KeyboardEvent, id: string) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); togglePin(id); }
    else if (e.key === 'Escape') { pinnedId = null; hoverId = null; }
  }
  function locateQuadrant(q: RadarQuadrantId) {
    if (interactive) opts.onLocate()?.({ quadrant: q });
  }

  return {
    tipDomId,
    get m() { return m; },
    get gr() { return gr; },
    get settled() { return settled; },
    get liveActive() { return liveActive; },
    get gradeInfo() { return gradeInfo; },
    get activeGrade() { return activeGrade; },
    get isDoubleGlyph() { return isDoubleGlyph; },
    get gradeColor() { return gradeColor; },
    get cardTone() { return cardTone; },
    get titleText() { return titleText; },
    get anomalyCount() { return anomalyCount; },
    get outerHintCount() { return outerHintCount; },
    get outerUnknownCount() { return outerUnknownCount; },
    get countColor() { return countColor; },
    get cornerLabels() { return cornerLabels; },
    get liveDnsPending() { return liveDnsPending; },
    get solvedBlips() { return solvedBlips; },
    get solvedGhosts() { return solvedGhosts; },
    get isPure() { return isPure; },
    get isAllClear() { return isAllClear; },
    get originStroke() { return originStroke; },
    get beamColor() { return beamColor; },
    get blipGroupKey() { return blipGroupKey; },
    get sweepMode() { return sweep.sweepMode; },
    get beamDeg() { return sweep.beamDeg; },
    get beamOpacity() { return sweep.beamOpacity; },
    get beamFading() { return sweep.beamFading; },
    get trailScale() { return sweep.trailScale; },
    get detectedSet() { return sweep.detectedSet; },
    get pingArmedPassId() { return sweep.pingArmedPassId; },
    get allClearEpoch() { return sweep.allClearEpoch; },
    get flashEpochs() { return sweep.flashEpochs; },
    get ghostPassActive() { return sweep.ghostPassActive; },
    get sweptGhostSet() { return sweep.sweptGhostSet; },
    get resolvedGhostSet() { return sweep.resolvedGhostSet; },
    get activeBeamQuadrant() { return sweep.activeBeamQuadrant; },
    get liveCount() { return liveCount; },
    get liveCountColor() { return liveCountColor; },
    get interactive() { return interactive; },
    get activeId() { return activeId; },
    get tipId() { return tipId; },
    get tipNode() { return tipNode; },
    get tipTitle() { return tipTitle; },
    get tipLines() { return tipLines; },
    get tipPinned() { return tipPinned; },
    get pinnedId() { return pinnedId; },
    set pinnedId(v: string | null) { pinnedId = v; },
    get hoverId() { return hoverId; },
    set hoverId(v: string | null) { hoverId = v; },
    get wrapEl() { return wrapEl; },
    set wrapEl(v: HTMLDivElement | null) { wrapEl = v; },
    get focusPingEpoch() { return focusPingEpoch; },
    isNewAnomalyBlip,
    showCleanLock,
    blipAria,
    togglePin,
    handleBlipKey,
    locateQuadrant,
  };
}
