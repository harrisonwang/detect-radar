<script lang="ts">
  import { tick } from 'svelte';
  import { fade, scale } from 'svelte/transition';
  import { getLocaleConfig, getMessages, joinList, type Locale } from '../../i18n';
  import { displayIP, maskIP } from '../../lib/ipDisplay';
  import { GRADE_RGB, gradeHex } from '../../lib/radarProjection';
  import {
    gradeRank,
    hasMeasuredFraudScore,
    MAX_SNAPSHOTS,
    snapshotGrade,
    sortSnapshots,
    type HistorySortKey,
    type ScanSnapshot,
  } from '../../lib/scanHistory';
  import type { RadarGrade, ScanScenario } from '../../lib/types';
  import { copyShareText } from '../../lib/shareSummary';
  import { trackEvent } from '../../lib/analytics';
  import Icon from '../Icon.svelte';

  interface Props {
    locale?: Locale;
    scenario?: ScanScenario;
    open: boolean;
    history: ScanSnapshot[];
    currentScanId?: string;
    baselineId?: string | null;
    revealed?: boolean;
    onClose: () => void;
    onRemove: (id: string) => void;
    onClear: () => void;
    onSetBaseline: (id: string | null) => void;
    onUpdateLabel: (id: string, label: string) => void;
    onFeedback?: (message: string, tone?: 'ok' | 'error') => void;
  }

  let {
    locale = 'zh-CN',
    scenario = 'strict',
    open,
    history,
    currentScanId = '',
    baselineId = null,
    revealed = true,
    onClose,
    onRemove,
    onClear,
    onSetBaseline,
    onUpdateLabel,
    onFeedback,
  }: Props = $props();

  let m = $derived(getMessages(locale));
  let h = $derived(m.home.history);
  let localeCfg = $derived(getLocaleConfig(locale));

  let sortBy = $state<HistorySortKey>('best');
  let sorted = $derived(sortSnapshots(history, sortBy, scenario));
  const nodeGrade = (s: ScanSnapshot): RadarGrade => snapshotGrade(s, scenario);

  let manualLeftId = $state<string | null>(null);
  let manualTargetId = $state<string | null>(null);
  let swapped = $state(false);
  let editingId = $state<string | null>(null);
  let editingDraft = $state('');
  let copiedPulse = $state(false);
  let dialogEl = $state<HTMLDivElement | null>(null);
  let noteInputEl = $state<HTMLInputElement | null>(null);
  let reduceMotion = $derived(
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  );

  $effect(() => {
    if (!open) {
      editingId = null;
      editingDraft = '';
      swapped = false;
      manualLeftId = null;
      manualTargetId = null;
      return;
    }
    const prevActive = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    void tick().then(() => dialogEl?.focus());
    return () => {
      document.body.style.overflow = prevOverflow;
      prevActive?.focus?.();
    };
  });

  $effect(() => {
    if (history.length === 0) {
      swapped = false;
      manualLeftId = null;
      manualTargetId = null;
      editingId = null;
      editingDraft = '';
    }
  });

  function handleDialogKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== 'Tab' || !dialogEl) return;
    const focusables = [...dialogEl.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )].filter((el) => el.offsetParent !== null);
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === dialogEl)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  let effectiveBaseline = $derived.by(() => {
    if (!sorted.length) return null;
    if (manualLeftId) {
      const found = sorted.find((s) => s.id === manualLeftId);
      if (found) return found;
    }
    if (baselineId) {
      const found = sorted.find((s) => s.id === baselineId);
      if (found) return found;
      const legacy = history.find((s) => s.id === baselineId);
      if (legacy) {
        const byIp = sorted.find((s) => s.ip === legacy.ip);
        if (byIp) return byIp;
      }
    }
    if (sorted.length < 2) return null;
    const nonCurrent = sorted.find((s) => s.id !== currentScanId);
    return nonCurrent ?? sorted[1] ?? null;
  });

  let effectiveTarget = $derived.by(() => {
    if (sorted.length < 2 || !effectiveBaseline) return null;
    if (manualTargetId && manualTargetId !== effectiveBaseline.id) {
      const found = sorted.find((s) => s.id === manualTargetId);
      if (found) return found;
    }
    const cur = sorted.find((s) => s.id === currentScanId && s.id !== effectiveBaseline.id);
    if (cur) return cur;
    return sorted.find((s) => s.id !== effectiveBaseline.id) ?? null;
  });

  let leftNode = $derived(swapped ? effectiveTarget : effectiveBaseline);
  let rightNode = $derived(swapped ? effectiveBaseline : effectiveTarget);
  let canCompare = $derived(Boolean(leftNode && rightNode));

  function flag(code?: string): string {
    if (!code || code.length !== 2) return '';
    const cc = code.toUpperCase();
    if (!/^[A-Z]{2}$/.test(cc)) return '';
    return String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
  }

  function formatAgo(ts: number): string {
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 45) return h.justNow;
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return h.minsAgo(mins);
    const hours = Math.floor(mins / 60);
    if (hours < 24) return h.hoursAgo(hours);
    return h.daysAgo(Math.floor(hours / 24));
  }

  function leakLabels(s: ScanSnapshot): string[] {
    const out: string[] = [];
    if (s.leaks.dns === 'leak') out.push(h.leakItem('DNS'));
    if (s.leaks.webrtc === 'leak') out.push(h.leakItem('WebRTC'));
    if (s.leaks.ipv6 === 'leak') {
      out.push(s.leaks.ipv6Carrier ? `${h.leakItem('IPv6')} (${s.leaks.ipv6Carrier})` : h.leakItem('IPv6'));
    }
    return out;
  }

  function gradeTitle(g: RadarGrade): string {
    return g === '?' ? m.home.grade.titles.unknown : m.home.grade.titles[g];
  }

  function gradeDisplay(g: RadarGrade): string {
    return g === '?' ? `? ${gradeTitle(g)}` : `${g} · ${gradeTitle(g)}`;
  }

  function gradeSoft(g: RadarGrade): string {
    return `rgba(${GRADE_RGB[g]}, 0.14)`;
  }

  function usageLabel(t: ScanSnapshot['ipType']): string {
    return m.common.usageType[t] ?? t;
  }

  function shortPlace(geo?: string): string {
    if (!geo || geo === '—') return '';
    return geo.split('·')[0].trim();
  }

  function nodeDisplayName(s: ScanSnapshot): string {
    if (s.label) return s.label;
    const place = shortPlace(s.geo);
    if (place) return place;
    return displayIP(s.ip, revealed);
  }

  function ipText(s: ScanSnapshot): string {
    return displayIP(s.ip, revealed);
  }

  function rowPlaceOrg(s: ScanSnapshot): string {
    const parts: string[] = [];
    if (s.geo && s.geo !== '—') parts.push(s.geo);
    if (s.org && s.org !== '—') parts.push(s.org);
    return parts.join(' · ') || ipText(s);
  }

  function startEditNote(item: ScanSnapshot) {
    editingId = item.id;
    editingDraft = item.label ?? '';
    void tick().then(() => {
      noteInputEl?.focus();
      noteInputEl?.select();
    });
  }

  function commitEditNote(id: string) {
    if (editingId !== id) return;
    onUpdateLabel(id, editingDraft);
    editingId = null;
    editingDraft = '';
  }

  function cancelEditNote() {
    editingId = null;
    editingDraft = '';
  }

  function handleToggleBaseline(id: string) {
    swapped = false;
    manualLeftId = null;
    if (baselineId === id) {
      onSetBaseline(null);
    } else {
      if (manualTargetId === id) {
        manualTargetId = null;
      }
      onSetBaseline(id);
      trackEvent('history-set-baseline');
    }
  }

  function handlePickSlot(slot: 'left' | 'right', id: string) {
    if (!id) return;
    const isEffectiveLeft = (slot === 'left' && !swapped) || (slot === 'right' && swapped);
    if (isEffectiveLeft) {
      if (id === effectiveTarget?.id) {
        swapped = !swapped;
      } else {
        manualLeftId = id;
      }
    } else {
      if (id === effectiveBaseline?.id) {
        swapped = !swapped;
      } else {
        manualTargetId = id;
      }
    }
    trackEvent('history-select-compare');
  }

  function handleSelectCompare(id: string) {
    if (effectiveBaseline && id === effectiveBaseline.id) return;
    swapped = false;
    manualTargetId = id;
    trackEvent('history-select-compare');
  }

  let compareSummary = $derived.by(() => {
    if (!leftNode || !rightNode) return '';
    const a = leftNode;
    const b = rightNode;
    let nameA = nodeDisplayName(a);
    let nameB = nodeDisplayName(b);
    if (nameA === nameB) {
      nameA = `${nameA} (${maskIP(a.ip)})`;
      nameB = `${nameB} (${maskIP(b.ip)})`;
    }
    const notes: string[] = [];
    const sep = localeCfg.listSeparator;

    const gradeA = nodeGrade(a);
    const gradeB = nodeGrade(b);
    if (gradeA !== '?' && gradeB !== '?' && gradeA !== gradeB) {
      if (gradeRank(gradeA) < gradeRank(gradeB)) {
        notes.push(h.summaryHigherGrade(nameA, gradeA, gradeB));
      } else {
        notes.push(h.summaryHigherGrade(nameB, gradeB, gradeA));
      }
    }

    const leaksA = leakLabels(a);
    const leaksB = leakLabels(b);
    if (leaksA.length === 0 && leaksB.length > 0) {
      notes.push(h.summaryNoLeak(nameA, leaksB.join(sep)));
    } else if (leaksB.length === 0 && leaksA.length > 0) {
      notes.push(h.summaryNoLeak(nameB, leaksA.join(sep)));
    }

    if (a.blacklistCount === 0 && b.blacklistCount > 0) {
      notes.push(h.summaryCleanBlacklist(nameA, b.blacklistCount));
    } else if (b.blacklistCount === 0 && a.blacklistCount > 0) {
      notes.push(h.summaryCleanBlacklist(nameB, a.blacklistCount));
    }

    if (hasMeasuredFraudScore(a) && hasMeasuredFraudScore(b)) {
      const fraudDiff = b.fraudScore - a.fraudScore;
      if (fraudDiff >= 10) {
        notes.push(h.summaryFraudLower(nameA, fraudDiff));
      } else if (fraudDiff <= -10) {
        notes.push(h.summaryFraudLower(nameB, Math.abs(fraudDiff)));
      }
    }

    const isAccessNet = (t: ScanSnapshot['ipType']) => t === 'residential' || t === 'isp' || t === 'mobile';
    if (isAccessNet(a.ipType) && b.ipType === 'datacenter') {
      notes.push(h.summaryResidential(nameA));
    } else if (isAccessNet(b.ipType) && a.ipType === 'datacenter') {
      notes.push(h.summaryResidential(nameB));
    }

    if (a.rttMinMS != null && b.rttMinMS != null) {
      const rttDiff = Math.round(b.rttMinMS - a.rttMinMS);
      if (rttDiff >= 15) {
        notes.push(h.summaryFaster(nameA, rttDiff));
      } else if (rttDiff <= -15) {
        notes.push(h.summaryFaster(nameB, Math.abs(rttDiff)));
      }
    }

    if (notes.length === 0) return h.summarySame;
    return notes.slice(0, 3).join(localeCfg.semicolonSeparator);
  });

  function mdCell(text: string): string {
    return text.replace(/\|/g, '\\|');
  }

  function formatCompareMarkdown(a: ScanSnapshot, b: ScanSnapshot): string {
    const sep = localeCfg.listSeparator;
    const nameA = mdCell(`${flag(a.countryCode) ? `${flag(a.countryCode)} ` : ''}${nodeDisplayName(a)} (${maskIP(a.ip)})`);
    const nameB = mdCell(`${flag(b.countryCode) ? `${flag(b.countryCode)} ` : ''}${nodeDisplayName(b)} (${maskIP(b.ip)})`);
    const leakText = (s: ScanSnapshot) => {
      const l = leakLabels(s);
      return mdCell(l.length > 0 ? l.join(sep) : h.noLeaks);
    };
    const blText = (s: ScanSnapshot) => (s.blacklistCount > 0 ? h.blacklistHit(s.blacklistCount) : h.blacklistClean);
    const fraudText = (s: ScanSnapshot) => (hasMeasuredFraudScore(s) ? `${s.fraudScore} / 100` : '—');
    const rttText = (s: ScanSnapshot) => (s.rttMinMS != null ? h.rttLabel(s.rttMinMS.toFixed(0)) : '—');
    const mtuText = (s: ScanSnapshot) => (s.estMTU != null ? String(s.estMTU) : '—');

    const lines = [
      h.copyHeader(nodeDisplayName(a), nodeDisplayName(b)),
      '',
      `| ${h.colMetric} | ${nameA} | ${nameB} |`,
      `| --- | --- | --- |`,
      `| ${h.metricGrade} | ${mdCell(gradeDisplay(nodeGrade(a)))} | ${mdCell(gradeDisplay(nodeGrade(b)))} |`,
      `| ${h.metricType} | ${usageLabel(a.ipType)} | ${usageLabel(b.ipType)} |`,
      ...(hasMeasuredFraudScore(a) || hasMeasuredFraudScore(b)
        ? [`| ${h.metricFraud} | ${fraudText(a)} | ${fraudText(b)} |`]
        : []),
      `| ${h.metricBlacklist} | ${blText(a)} | ${blText(b)} |`,
      `| ${h.metricLeaks} | ${leakText(a)} | ${leakText(b)} |`,
      `| ${h.metricRtt} | ${rttText(a)} | ${rttText(b)} |`,
      `| ${h.metricMtu} | ${mtuText(a)} | ${mtuText(b)} |`,
      '',
      h.copyNoteLine(compareSummary),
    ];
    return lines.join('\n');
  }

  async function handleCopyCompare() {
    if (!leftNode || !rightNode) return;
    trackEvent('history-copy-compare');
    const text = formatCompareMarkdown(leftNode, rightNode);
    const msg = await copyShareText(text, locale, h.copiedCompare);
    copiedPulse = true;
    window.setTimeout(() => {
      copiedPulse = false;
    }, 1600);
    onFeedback?.(msg);
  }
</script>

{#if open}
  <div
    class="history-backdrop"
    role="presentation"
    transition:fade={{ duration: reduceMotion ? 0 : 150 }}
    onclick={(e) => {
      if (e.target === e.currentTarget) onClose();
    }}
  >
    <div
      bind:this={dialogEl}
      class="history-modal"
      class:has-compare={canCompare}
      role="dialog"
      aria-modal="true"
      aria-label={h.boardTitle}
      tabindex="-1"
      transition:scale={{ duration: reduceMotion ? 0 : 180, start: 0.96 }}
      onkeydown={handleDialogKeydown}
    >
      <header class="history-modal-head">
        <div class="min-w-0">
          <p class="text-sm sm:text-base font-semibold text-white">
            {h.boardTitle}
            {#if sorted.length > 0}
              <span class="font-mono text-xs font-normal text-(--slate-400) ml-1.5">({sorted.length}/{MAX_SNAPSHOTS})</span>
            {/if}
          </p>
          <p class="text-xs text-(--slate-500) mt-0.5">{h.boardPrivacy}</p>
        </div>
        <button
          type="button"
          class="tc-icon-close shrink-0"
          aria-label={h.close}
          onclick={onClose}
        >
          <Icon name="xmark" class="text-sm" />
        </button>
      </header>

      <div class="history-toolbar">
        <div
          class="inline-flex items-center gap-0.5 rounded-lg border border-white/10 bg-slate-950/75 p-0.5"
          role="tablist"
          aria-label={h.boardTitle}
        >
          {#each ([
            ['best', h.sortBest],
            ['latest', h.sortLatest],
          ] as const) as [key, label]}
            <button
              type="button"
              role="tab"
              aria-selected={sortBy === key}
              onclick={() => (sortBy = key)}
              class="px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer {sortBy === key
                ? 'bg-slate-800 text-white'
                : 'text-(--slate-400) hover:text-slate-200'}"
            >{label}</button>
          {/each}
        </div>

        <div class="ml-auto flex items-center gap-3">
          {#if canCompare}
            <button
              type="button"
              onclick={handleCopyCompare}
              class="history-action-btn is-primary"
            >
              <Icon name={copiedPulse ? 'check' : 'copy'} class="text-[11px]" />
              <span>{copiedPulse ? h.copiedCompare : h.copyCompare}</span>
            </button>
          {/if}
          {#if history.length > 0}
            <button
              type="button"
              onclick={onClear}
              class="text-xs text-(--slate-500) hover:text-(--leak) transition-colors cursor-pointer whitespace-nowrap"
            >{h.clearAll}</button>
          {/if}
        </div>
      </div>

      <div class="history-body" class:is-split={canCompare}>
        {#if canCompare && leftNode && rightNode}
          {@const leaksL = leakLabels(leftNode)}
          {@const leaksR = leakLabels(rightNode)}
          {@const leftGrade = nodeGrade(leftNode)}
          {@const rightGrade = nodeGrade(rightNode)}
          {@const leftHasFraud = hasMeasuredFraudScore(leftNode)}
          {@const rightHasFraud = hasMeasuredFraudScore(rightNode)}
          {@const fraudDiff = leftHasFraud && rightHasFraud ? rightNode.fraudScore - leftNode.fraudScore : null}
          {@const rttDiff =
            leftNode.rttMinMS != null && rightNode.rttMinMS != null
              ? Math.round(rightNode.rttMinMS - leftNode.rttMinMS)
              : null}
          <section class="history-compare-pane" aria-label={h.compareTitle}>
            <div class="history-compare-head">
              <div class="flex items-center gap-1.5 min-w-0">
                <Icon name="arrow-right-arrow-left" class="text-[11px] text-(--slate-400) shrink-0" />
                <p class="text-xs font-semibold text-white truncate">{h.compareTitle}</p>
              </div>
              <button
                type="button"
                class="history-mini-btn"
                aria-pressed={swapped}
                onclick={() => (swapped = !swapped)}
              >
                <Icon name="arrow-right-arrow-left" class="text-[10px]" />
                <span>{h.swapNodes}</span>
              </button>
            </div>

            <div class="history-compare-grid">
              <div class="history-cmp-row is-header">
                <span class="history-cmp-metric">{h.colMetric}</span>
                <div class="history-cmp-col min-w-0">
                  <div class="flex items-center gap-1 min-w-0">
                    {#if leftNode.id === baselineId}
                      <Icon name="bookmark" class="text-[10px] text-(--radar-400) shrink-0" />
                    {:else if leftNode.id === currentScanId}
                      <span class="dot-xs shrink-0" style="background:var(--radar-400)"></span>
                    {/if}
                    {#if sorted.length >= 3}
                      <select
                        class="history-cmp-select"
                        aria-label={h.compareSelectAria}
                        value={leftNode.id}
                        onchange={(e) => handlePickSlot('left', (e.currentTarget as HTMLSelectElement).value)}
                      >
                        {#each sorted as opt (opt.id)}
                          <option value={opt.id}>{nodeDisplayName(opt)} ({nodeGrade(opt)})</option>
                        {/each}
                      </select>
                    {:else}
                      <span class="text-xs font-medium text-white truncate">
                        {#if flag(leftNode.countryCode)}<span class="mr-0.5 emoji">{flag(leftNode.countryCode)}</span>{/if}{nodeDisplayName(leftNode)}
                      </span>
                    {/if}
                  </div>
                  <span class="font-mono text-[10px] text-(--slate-500) truncate block">{ipText(leftNode)}</span>
                </div>
                <div class="history-cmp-col min-w-0">
                  <div class="flex items-center gap-1 min-w-0">
                    {#if rightNode.id === baselineId}
                      <Icon name="bookmark" class="text-[10px] text-(--radar-400) shrink-0" />
                    {:else if rightNode.id === currentScanId}
                      <span class="dot-xs shrink-0" style="background:var(--radar-400)"></span>
                    {/if}
                    {#if sorted.length >= 3}
                      <select
                        class="history-cmp-select"
                        aria-label={h.compareSelectAria}
                        value={rightNode.id}
                        onchange={(e) => handlePickSlot('right', (e.currentTarget as HTMLSelectElement).value)}
                      >
                        {#each sorted as opt (opt.id)}
                          <option value={opt.id}>{nodeDisplayName(opt)} ({nodeGrade(opt)})</option>
                        {/each}
                      </select>
                    {:else}
                      <span class="text-xs font-medium text-white truncate">
                        {#if flag(rightNode.countryCode)}<span class="mr-0.5 emoji">{flag(rightNode.countryCode)}</span>{/if}{nodeDisplayName(rightNode)}
                      </span>
                    {/if}
                  </div>
                  <span class="font-mono text-[10px] text-(--slate-500) truncate block">{ipText(rightNode)}</span>
                </div>
              </div>

              <div class="history-cmp-row">
                <span class="history-cmp-metric">{h.metricGrade}</span>
                <span class="history-cmp-val font-mono font-semibold" style:color={gradeHex(leftGrade)}>
                  {gradeDisplay(leftGrade)}
                </span>
                <span class="history-cmp-val font-mono font-semibold" style:color={gradeHex(rightGrade)}>
                  {gradeDisplay(rightGrade)}
                </span>
              </div>

              <div class="history-cmp-row">
                <span class="history-cmp-metric">{h.metricType}</span>
                <span class="history-cmp-val">
                  {usageLabel(leftNode.ipType)}
                </span>
                <span class="history-cmp-val">
                  {usageLabel(rightNode.ipType)}
                </span>
              </div>

              {#if leftHasFraud || rightHasFraud}
                <div class="history-cmp-row">
                  <span class="history-cmp-metric">{h.metricFraud}</span>
                  <span class="history-cmp-val font-mono tnum" style:color={leftHasFraud && leftNode.fraudScore > 50 ? 'var(--warn)' : undefined}>
                    {#if leftHasFraud}
                      {leftNode.fraudScore}
                      {#if fraudDiff != null && fraudDiff <= -10}
                        <span class="history-delta is-bad">▲ {h.deltaHigher}</span>
                      {:else if fraudDiff != null && fraudDiff >= 10}
                        <span class="history-delta is-good">▼ {h.deltaLower}</span>
                      {/if}
                    {:else}
                      —
                    {/if}
                  </span>
                  <span class="history-cmp-val font-mono tnum" style:color={rightHasFraud && rightNode.fraudScore > 50 ? 'var(--warn)' : undefined}>
                    {#if rightHasFraud}
                      {rightNode.fraudScore}
                      {#if fraudDiff != null && fraudDiff >= 10}
                        <span class="history-delta is-bad">▲ {h.deltaHigher}</span>
                      {:else if fraudDiff != null && fraudDiff <= -10}
                        <span class="history-delta is-good">▼ {h.deltaLower}</span>
                      {/if}
                    {:else}
                      —
                    {/if}
                  </span>
                </div>
              {/if}

              <div class="history-cmp-row">
                <span class="history-cmp-metric">{h.metricBlacklist}</span>
                <span
                  class="history-cmp-val"
                  style:color={leftNode.blacklistCount > 0 ? 'var(--leak)' : undefined}
                >
                  {leftNode.blacklistCount > 0 ? h.blacklistHit(leftNode.blacklistCount) : h.blacklistClean}
                </span>
                <span
                  class="history-cmp-val"
                  style:color={rightNode.blacklistCount > 0 ? 'var(--leak)' : undefined}
                >
                  {rightNode.blacklistCount > 0 ? h.blacklistHit(rightNode.blacklistCount) : h.blacklistClean}
                </span>
              </div>

              <div class="history-cmp-row">
                <span class="history-cmp-metric">{h.metricLeaks}</span>
                <span class="history-cmp-val" style:color={leaksL.length > 0 ? 'var(--leak)' : undefined}>
                  {leaksL.length > 0 ? joinList(leaksL, locale) : h.noLeaks}
                </span>
                <span class="history-cmp-val" style:color={leaksR.length > 0 ? 'var(--leak)' : undefined}>
                  {leaksR.length > 0 ? joinList(leaksR, locale) : h.noLeaks}
                </span>
              </div>

              <div class="history-cmp-row">
                <span class="history-cmp-metric">{h.metricRtt}</span>
                <span class="history-cmp-val font-mono tnum">
                  {leftNode.rttMinMS != null ? h.rttLabel(leftNode.rttMinMS.toFixed(0)) : '—'}
                  {#if rttDiff != null && rttDiff >= 15}
                    <span class="history-delta is-good">▼ {h.deltaFaster}</span>
                  {:else if rttDiff != null && rttDiff <= -15}
                    <span class="history-delta is-warn">▲ {h.deltaSlower}</span>
                  {/if}
                </span>
                <span class="history-cmp-val font-mono tnum">
                  {rightNode.rttMinMS != null ? h.rttLabel(rightNode.rttMinMS.toFixed(0)) : '—'}
                  {#if rttDiff != null && rttDiff <= -15}
                    <span class="history-delta is-good">▼ {h.deltaFaster}</span>
                  {:else if rttDiff != null && rttDiff >= 15}
                    <span class="history-delta is-warn">▲ {h.deltaSlower}</span>
                  {/if}
                </span>
              </div>

              <div class="history-cmp-row">
                <span class="history-cmp-metric">{h.metricMtu}</span>
                <span class="history-cmp-val font-mono tnum">
                  {leftNode.estMTU != null ? leftNode.estMTU : '—'}
                </span>
                <span class="history-cmp-val font-mono tnum">
                  {rightNode.estMTU != null ? rightNode.estMTU : '—'}
                </span>
              </div>
            </div>

            <div class="history-compare-summary">
              <span class="text-[11px] font-medium text-(--slate-400)">{h.summaryHeading}{localeCfg.colonSeparator}</span>
              <span class="text-xs text-slate-200 leading-relaxed">{compareSummary}</span>
            </div>
          </section>
        {/if}

        <div class="history-list">
          {#if sorted.length === 0}
            <p class="text-xs text-(--slate-500) py-8 text-center">{h.empty}</p>
          {:else}
            {#if sorted.length === 1}
              <p class="history-single-hint">{h.compareSingleHint}</p>
            {/if}
            {#each sorted as item, idx (item.id)}
              {@const itemGrade = nodeGrade(item)}
              {@const leaks = leakLabels(item)}
              {@const isCurrent = item.id === currentScanId}
              {@const isBaseline = item.id === baselineId}
              {@const isInCompare = canCompare && (item.id === leftNode?.id || item.id === rightNode?.id)}
              {@const isBest =
                sortBy === 'best' &&
                idx === 0 &&
                sorted.length >= 2 &&
                leaks.length === 0 &&
                itemGrade !== 'C' &&
                itemGrade !== 'D' &&
                itemGrade !== '?'}
              <div
                class="history-row"
                class:is-current={isCurrent}
                class:is-baseline={isBaseline}
              >
                <div class="history-row-main">
                  <div class="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                    <span
                      class="inline-flex items-center px-1.5 py-0.5 rounded font-mono text-[11px] font-bold leading-none shrink-0"
                      style="color:{gradeHex(itemGrade)}; background:{gradeSoft(itemGrade)}; border:1px solid rgba({GRADE_RGB[itemGrade]}, 0.35)"
                      title={gradeTitle(itemGrade)}
                    >{itemGrade}</span>
                    <span class="text-sm font-medium text-white break-words">
                      {#if flag(item.countryCode)}<span class="mr-1 emoji">{flag(item.countryCode)}</span>{/if}{item.label ? item.label : rowPlaceOrg(item)}
                    </span>
                    <span class="font-mono text-xs text-(--slate-400) break-all">
                      {ipText(item)}
                    </span>
                    {#if isCurrent}
                      <span class="history-chip">{h.currentBadge}</span>
                    {/if}
                    {#if isBaseline}
                      <span class="history-chip is-baseline">{h.baselineBadge}</span>
                    {:else if isInCompare && sorted.length >= 3}
                      <span class="history-chip">{h.comparingBadge}</span>
                    {/if}
                    {#if isBest}
                      <span class="history-chip is-sig">{h.bestBadge}</span>
                    {/if}
                  </div>

                  {#if item.label}
                    <p class="text-[11px] text-(--slate-400) mt-1 truncate">
                      {rowPlaceOrg(item)}
                    </p>
                  {/if}

                  <div class="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-(--slate-400)">
                    <span>{usageLabel(item.ipType)}</span>
                    <span class="text-(--slate-600)">·</span>
                    <span style="color:{gradeHex(itemGrade)}">{gradeTitle(itemGrade)}</span>
                    <span class="text-(--slate-600)">·</span>
                    {#if leaks.length > 0}
                      <span style="color:var(--leak)">{joinList(leaks, locale)}</span>
                    {:else}
                      <span>{h.noLeaks}</span>
                    {/if}
                    {#if item.rttMinMS != null}
                      <span class="text-(--slate-600)">·</span>
                      <span class="font-mono tnum">{h.rttLabel(item.rttMinMS.toFixed(0))}</span>
                    {/if}
                    <span class="text-(--slate-600)">·</span>
                    <span class="text-[11px] font-mono text-(--slate-500)">{formatAgo(item.ts)}</span>
                  </div>

                  <div class="mt-2 flex flex-wrap items-center gap-1.5">
                    {#if editingId === item.id}
                      <form
                        class="history-note-form"
                        onsubmit={(e) => {
                          e.preventDefault();
                          commitEditNote(item.id);
                        }}
                      >
                        <input
                          bind:this={noteInputEl}
                          type="text"
                          class="history-note-input"
                          maxlength={24}
                          placeholder={h.notePlaceholder}
                          bind:value={editingDraft}
                          onkeydown={(e) => {
                            if (e.key === 'Escape') {
                              e.stopPropagation();
                              cancelEditNote();
                            }
                          }}
                          onblur={() => commitEditNote(item.id)}
                          aria-label={h.editNote}
                        />
                        <button
                          type="submit"
                          class="history-mini-btn is-accent"
                          onmousedown={(e) => e.preventDefault()}
                        >{h.saveNote}</button>
                      </form>
                    {:else}
                      <button
                        type="button"
                        class="history-mini-btn"
                        onclick={() => startEditNote(item)}
                      >
                        <Icon name="pen" class="text-[9px]" />
                        <span>{item.label ? h.editNote : h.addNote}</span>
                      </button>
                      <button
                        type="button"
                        class="history-mini-btn"
                        class:is-accent={isBaseline}
                        aria-pressed={isBaseline}
                        onclick={() => handleToggleBaseline(item.id)}
                      >
                        <Icon name={isBaseline ? 'bookmark' : 'bookmark-regular'} class="text-[10px]" />
                        <span>{isBaseline ? h.unsetBaseline : h.setBaseline}</span>
                      </button>
                      {#if sorted.length >= 2 && item.id !== effectiveBaseline?.id && item.id !== effectiveTarget?.id}
                        <button
                          type="button"
                          class="history-mini-btn"
                          onclick={() => handleSelectCompare(item.id)}
                        >
                          <Icon name="arrow-right-arrow-left" class="text-[9px]" />
                          <span>{h.compareAction}</span>
                        </button>
                      {/if}
                    {/if}
                    <button
                      type="button"
                      class="tc-icon-close ml-auto"
                      aria-label={h.deleteItem}
                      title={h.deleteItem}
                      onclick={() => onRemove(item.id)}
                    >
                      <Icon name="xmark" class="text-xs" />
                    </button>
                  </div>
                </div>
              </div>
            {/each}
          {/if}
        </div>
      </div>
    </div>
  </div>
{/if}
