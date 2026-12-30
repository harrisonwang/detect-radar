<script lang="ts">
  import { onMount } from 'svelte';
  import { getMessages, localePath, type Locale } from '../i18n';
  import Icon from './Icon.svelte';
  import AppHeader from './report/AppHeader.svelte';
  import ExitIPAddress from './report/ExitIPAddress.svelte';
  import InAppWebviewNotice from './report/InAppWebviewNotice.svelte';
  import ReportToast from './report/ReportToast.svelte';
  import ResultShareBar from './report/ResultShareBar.svelte';
  import ShareImageModal from './report/ShareImageModal.svelte';
  import IPv6FlowStage from './report/IPv6FlowStage.svelte';
  import { dnsProvider, exitUsageLabel } from '../lib/dnsPresentation';
  import {
    compareIPv6,
    getIPv6Status,
    ipv6History,
    ipv6MTUAsymmetry,
    ipv6VerdictNote,
    measureIPv6,
    stackRegionLabel,
    type IPv6Check,
    type IPv6History,
    type IPv6Progress,
    type StackExit,
  } from '../lib/ipv6Check';
  import { emptyHistory } from '../lib/recentHistory';
  import { trackEvent } from '../lib/analytics';
  import { isAutomatedCrawler } from '../lib/crawler';
  import { detectInAppWebview } from '../lib/inAppWebview';
  import { displayIPsInText } from '../lib/ipDisplay';
  import { ipPrivacy } from '../lib/ipPrivacy.svelte';
  import { createShareController, type ShareCopySource } from '../lib/shareController.svelte';
  import { formatIPv6ShareText } from '../lib/shareSummary';

  interface Props {
    locale?: Locale;
  }
  let { locale = 'zh-CN' }: Props = $props();

  let m = $derived(getMessages(locale));
  let statusMap = $derived(getIPv6Status(locale));

  let history = $state.raw<IPv6History>(emptyHistory<IPv6Check>());
  let ready = $state(false);
  let busy = $state(false);
  let transientBothFailed = $state(false);
  let liveProgress = $state.raw<IPv6Progress | null>(null);
  let revealExit = $derived(ipPrivacy.revealed);
  let inAppWebview = $state<string | null>(null);
  let toast: ReturnType<typeof ReportToast> | undefined = $state();

  const share = createShareController({
    page: 'ipv6',
    getLocale: () => locale,
    onFeedback: (msg, tone) => toast?.show(msg, tone),
  });

  let current = $derived(history.current);
  let comparison = $derived(
    current && history.previous ? compareIPv6(history.previous, current, locale) : null,
  );
  let verdict = $derived(current?.verdict);
  let verdictNote = $derived(current && verdict ? ipv6VerdictNote(verdict, current.v4, current.v6, locale) : '');
  let mtuAsym = $derived(current ? ipv6MTUAsymmetry(current.v4, current.v6) : null);
  let status = $derived(verdict ? statusMap[verdict.state] : statusMap.unknown);

  onMount(() => {
    if (isAutomatedCrawler()) {
      ready = true;
      return;
    }
    inAppWebview = detectInAppWebview();
    async function restore() {
      try {
        history = await ipv6History();
      } catch { /* code-guard: allow-empty-catch -- optional history lookup must not block live test */ }
      ready = true;
      const navigation = performance.getEntriesByType('navigation')[0] as
        | PerformanceNavigationTiming
        | undefined;
      if (!history.current || navigation?.type === 'navigate' || (history.current.locale && history.current.locale !== locale)) await run('auto');
    }
    void restore();
  });

  async function run(mode: 'auto' | 'manual' | 'retest' = 'retest') {
    if (busy || !ready) return;
    if (mode === 'retest') trackEvent('scan-retest', { page: 'ipv6' });
    else if (mode === 'manual') trackEvent('scan-start', { page: 'ipv6', trigger: mode });
    busy = true;
    transientBothFailed = false;
    liveProgress = null;
    try {
      const result = await measureIPv6(
        (progress) => {
          liveProgress = progress;
        },
        {},
        locale,
      );
      if (
        result.verdict.reason === 'both-failed' &&
        history.current &&
        history.current.verdict.reason !== 'both-failed'
      ) {
        transientBothFailed = true;
      } else {
        try {
          history = await ipv6History(result, history.current);
        } catch {
          history = { previous: history.current, current: result };
        }
      }
    } finally {
      liveProgress = null;
      busy = false;
    }
  }

  async function handleScreenshot(source: 'header' | 'bar' = 'header') {
    if (!current || busy || !verdict) return;
    const item = current;
    const v = verdict;
    await share.capture(
      async () => {
        const { renderIPv6ShareCard } = await import('../lib/shareCards/ipv6');
        return renderIPv6ShareCard({
          time: item.time,
          verdictState: v.state,
          verdictTitle: status.title,
          verdictReason: v.reason,
          verdictNote,
          v4: item.v4,
          v4NetworkName: item.v4?.ip
            ? (dnsProvider(item.v4.network) || m.common.unknownNetwork)
            : m.ipv6.page.unreachableShort,
          v4Region: item.v4?.ip ? stackRegionLabel(item.v4, locale) : '',
          v4TypeLabel: item.v4?.ip ? exitUsageLabel(item.v4, locale) : '',
          v6: item.v6,
          v6NetworkName: item.v6?.ip
            ? (dnsProvider(item.v6.network) || m.common.unknownNetwork)
            : m.ipv6.page.unreachableShort,
          v6Region: item.v6?.ip ? stackRegionLabel(item.v6, locale) : '',
          v6TypeLabel: item.v6?.ip ? exitUsageLabel(item.v6, locale) : '',
          locale,
        });
      },
      { prefix: 'detectradar-ipv6', source },
    );
  }

  async function handleCopyText(source: ShareCopySource = 'header') {
    if (!current || busy || !verdict) return;
    const text = formatIPv6ShareText(
      {
        verdictState: verdict.state,
        verdictTitle: status.title,
        verdictReason: verdict.reason,
        verdictNote,
        v4: current.v4,
        v4NetworkName: current.v4?.ip
          ? (dnsProvider(current.v4.network) || m.common.unknownNetwork)
          : m.ipv6.page.unreachableShort,
        v4Region: current.v4?.ip ? stackRegionLabel(current.v4, locale) : '',
        v4TypeLabel: current.v4?.ip ? exitUsageLabel(current.v4, locale) : '',
        v6: current.v6,
        v6NetworkName: current.v6?.ip
          ? (dnsProvider(current.v6.network) || m.common.unknownNetwork)
          : m.ipv6.page.unreachableShort,
        v6Region: current.v6?.ip ? stackRegionLabel(current.v6, locale) : '',
        v6TypeLabel: current.v6?.ip ? exitUsageLabel(current.v6, locale) : '',
        comparisonSummary: comparison?.summary,
      },
      locale,
    );
    await share.copy(text, { source });
  }
</script>

<svelte:window
  onkeydown={(e) => {
    if (
      (e.key === 'r' || e.key === 'R') &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.isComposing &&
      !busy &&
      ready &&
      share.preview === null &&
      !document.querySelector('[aria-modal="true"]') &&
      !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement)
    ) {
      e.preventDefault();
      void run('retest');
    }
  }}
/>

{#snippet stackReadout(
  exit: StackExit | null,
  family: 'v4' | 'v6',
  pending: boolean,
  waiting: boolean,
  errKind?: 'limited' | 'unreachable',
  isLeak = false,
  isSplit = false,
)}
  <div class="reading">
    <p class="field" title={family === 'v4' ? m.ipv6.page.v4Tooltip : m.ipv6.page.v6Tooltip}>
      <Icon name={family === 'v4' ? 'globe' : 'network-wired'} />
      {family === 'v4' ? m.ipv6.page.v4Label : m.ipv6.page.v6Label}
    </p>
    {#if exit?.ip}
      {@const networkType = exitUsageLabel(exit, locale)}
      <div class="network-identity exit-identity">
        <span class="network-name" class:leak-text={isLeak}>{dnsProvider(exit.network) || m.common.unknownNetwork}</span>
        <span class="region">{stackRegionLabel(exit, locale)}</span>
      </div>
      <div class="mt-0.5 mb-1.5">
        <ExitIPAddress
          {locale}
          ip={exit.ip}
          revealed={revealExit}
          onToggleReveal={() => ipPrivacy.toggle()}
          onCopyFeedback={(message) => toast?.show(message)}
        />
      </div>
      <div class="exit-meta">
        {#if isLeak}
          <span class="badge danger">{m.ipv6.page.badgeLeak}</span>
        {:else if isSplit}
          <span class="badge">{m.ipv6.page.badgeSplit}</span>
        {/if}
        {#if networkType}<span class="badge">{networkType}</span>{/if}
        {#if exit.connection?.est_mtu}
          <span
            class="badge font-mono"
            title={m.home.identity.rttMtuTooltip(
              exit.connection.peer_mss ?? null,
              exit.connection.ip_version ?? (family === 'v6' ? 6 : 4),
              exit.connection.mtu_clamped,
              exit.connection.server_mtu ?? null,
            )}
          >{m.ipv6.page.mtuLabel(exit.connection.est_mtu)}</span>
        {/if}
        {#if exit.asn}<span class="font-mono">{exit.asn}</span>{/if}
        {#if typeof exit.latencyMs === 'number'}<span class="font-mono">{exit.latencyMs} ms</span>{/if}
      </div>
    {:else if pending}
      <div class="mt-3 h-5 w-40 rounded bg-white/8" aria-hidden="true"></div>
      <div class="mt-2 h-3 w-24 rounded bg-white/5" aria-hidden="true"></div>
    {:else if waiting}
      <p class="readout-placeholder">{m.common.idle}</p>
    {:else if errKind === 'limited'}
      <p class="readout-placeholder">{m.ipv6.page.errLimited}</p>
    {:else if family === 'v6'}
      <p class="readout-placeholder">{current?.v4?.ip ? m.ipv6.page.v6Unreachable : m.ipv6.page.unreachableShort}</p>
    {:else}
      <p class="readout-placeholder">{m.ipv6.page.v4Unreachable}</p>
    {/if}
  </div>
{/snippet}

<AppHeader
  page="ipv6"
  {locale}
  onCopyText={handleCopyText}
  onScreenshot={handleScreenshot}
  isScanning={!ready || busy}
  ready={!!current}
/>

<main class="report-main flex-1 min-w-0">
  <header class="mb-6">
    <h1 class="report-title"><span class="text-radar">{m.ipv6.titleAccent}</span>{m.ipv6.titleRest}</h1>
  </header>

  <div role="status" class="sr-only" data-nosnippet>
    {busy
      ? current
        ? m.ipv6.page.srRetesting
        : m.ipv6.page.srTesting
      : current
        ? status.title
        : ''}
  </div>

  {#if inAppWebview && !busy && ((current && (verdict?.state === 'leaked' || verdict?.state === 'unknown')) || transientBothFailed)}
    <InAppWebviewNotice
      {locale}
      app={inAppWebview}
      page="ipv6"
      onFeedback={(msg, tone) => toast?.show(msg, tone)}
      class="mb-4"
    />
  {/if}

  <div class="diagnostic-layout">
    {#if current}
      <section class="glass-card result-card" aria-label={m.ipv6.page.resultAria} data-nosnippet>
        {#if transientBothFailed}
          <div class="result-notice">
            <Icon name="circle-info" />
            <span>{m.ipv6.page.noticeBothFailed}</span>
          </div>
        {:else if current.v4Error === 'limited' || current.v6Error === 'limited'}
          <div class="result-notice">
            <Icon name="circle-info" />
            <span>{m.ipv6.page.noticeLimited}</span>
          </div>
        {/if}

        <IPv6FlowStage
          {locale}
          v4={current.v4}
          v6={current.v6}
          verdictState={verdict?.state ?? 'unknown'}
          {verdictNote}
          {revealExit}
          {busy}
          {liveProgress}
          hasResult={true}
        />

        <div class="progress-track" class:is-active={busy} role="progressbar" aria-hidden={!busy} aria-label={m.ipv6.page.retestProgressAria}>
          <span></span>
        </div>

        <header
          class="diagnosis"
          style:--verdict-color={status.color}
          style:--verdict-soft={status.soft}
        >
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0 flex-1">
              <p class="card-label">{busy ? m.common.retestingPrevious : transientBothFailed ? m.common.previousResult : m.common.thisScan}</p>
              <p class="verdict-title">
                <span class="dot" class:loading-dot={busy} aria-hidden="true"></span>{status.title}
              </p>
            </div>
            <button
              type="button"
              onclick={() => run('retest')}
              disabled={busy}
              class="inline-flex items-center gap-1.5 min-h-8 px-2.5 py-1 rounded-lg border border-white/10 bg-slate-900/75 text-xs font-medium text-(--slate-300) hover:text-white hover:border-white/25 transition-colors cursor-pointer shrink-0 disabled:opacity-45 disabled:cursor-not-allowed"
              title={m.nav.rescan}
            >
              <Icon name="rotate-right" class={`text-[11px]${busy ? ' motion-safe:animate-spin' : ''}`} />
              <span class="whitespace-nowrap">{m.common.rescan}</span>
            </button>
          </div>
          {#if verdictNote}
            <p class="diagnosis-note">{verdictNote}</p>
          {/if}
          {#if mtuAsym}
            <p class="diagnosis-note mtu-corroboration">{m.ipv6.page.mtuAsymmetryNote(mtuAsym.v4MTU, mtuAsym.v6MTU)}</p>
          {/if}
          {#if comparison}
            <p class="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-(--slate-400) lg:hidden">
              <Icon name="arrow-right-arrow-left" class="text-[10px]" />
              <span>{busy ? m.common.lastComparison : m.common.vsLast}</span>
              {#if comparison.summary}
                <span class="text-(--slate-200) font-medium">{comparison.summary}</span>
              {:else if comparison.previousVerdict}
                {#if comparison.improved}
                  <s>{statusMap[comparison.previousVerdict].title}</s>
                {:else}
                  <span>{statusMap[comparison.previousVerdict].title}</span>
                {/if}
                <Icon name="arrow-right" class="text-[9px]" />
                <strong style:color={status.color}>{status.title}</strong>
              {:else}
                <span class="text-(--slate-200)">{displayIPsInText(comparison.v6Change, revealExit)}</span>
              {/if}
            </p>
          {/if}
          {#if (!busy && verdict?.state === 'leaked') || (!busy && comparison?.improved)}
            <div class="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
              {#if !busy && verdict?.state === 'leaked'}
                <a
                  href={localePath('/guides/fix-ipv6-leak/', locale)}
                  onclick={() => trackEvent('guide-open', { from: 'ipv6', guide: 'fix-ipv6-leak', source: 'verdict' })}
                  class="font-medium text-(--radar-400) hover:underline underline-offset-4 hover:text-emerald-300 transition-colors"
                >{m.ipv6.page.fixGuideCta}</a>
                <span class="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-(--slate-400)">
                  <span>{m.ipv6.page.crossCheckLead}</span>
                  <a
                    href={localePath('/webrtc-leak-test/', locale)}
                    onclick={() => trackEvent('tool-open', { from: 'ipv6', to: 'webrtc', source: 'verdict' })}
                    class="inline-flex items-center gap-0.5 font-medium text-(--slate-300) hover:text-(--radar-400) transition-colors"
                  >
                    <span>{m.ipv6.page.webrtcToolLink}</span>
                    <Icon name="chevron-right" class="text-[9px]" />
                  </a>
                  <span class="text-(--slate-600)" aria-hidden="true">·</span>
                  <a
                    href={localePath('/split-routing-test/', locale)}
                    onclick={() => trackEvent('tool-open', { from: 'ipv6', to: 'split', source: 'verdict' })}
                    class="inline-flex items-center gap-0.5 font-medium text-(--slate-300) hover:text-(--radar-400) transition-colors"
                  >
                    <span>{m.ipv6.page.splitToolLink}</span>
                    <Icon name="chevron-right" class="text-[9px]" />
                  </a>
                </span>
              {/if}
              {#if !busy && comparison?.improved}
                <a
                  href={localePath('/', locale)}
                  onclick={() => trackEvent('tool-open', { from: 'ipv6', to: 'home', source: 'improved' })}
                  class="inline-flex items-center gap-1 font-medium text-(--radar-400) hover:text-emerald-300 transition-colors"
                >
                  <span>{m.common.returnHomeImproved}</span>
                  <Icon name="chevron-right" class="text-[9px]" />
                </a>
              {/if}
            </div>
          {/if}
        </header>

        <div class="columns" class:retesting={busy}>
          {@render stackReadout(current.v4, 'v4', false, false, current.v4Error)}
          {@render stackReadout(
            current.v6,
            'v6',
            false,
            false,
            current.v6Error,
            verdict?.state === 'leaked',
            verdict?.reason === 'overseas-split',
          )}
        </div>

        <div class="result-share-strip">
          <ResultShareBar
            {locale}
            capturing={share.capturing}
            disabled={busy}
            onSaveImage={() => handleScreenshot('bar')}
          />
        </div>
      </section>
    {:else}
      {@const isWaiting = ready && !busy}
      <section class="glass-card result-card" aria-label={isWaiting ? m.ipv6.page.waitingTitle : m.ipv6.page.testingTitle} data-nosnippet>
        <IPv6FlowStage
          {locale}
          v4={liveProgress?.v4 ?? null}
          v6={liveProgress?.v6 ?? null}
          verdictState="unknown"
          {revealExit}
          busy={!isWaiting}
          {liveProgress}
          hasResult={false}
        />
        <div class="progress-track" class:is-active={!isWaiting} role="progressbar" aria-hidden={isWaiting} aria-label={m.ipv6.page.progressAria}>
          <span></span>
        </div>
        <header class="diagnosis">
          {#if isWaiting}
            <p class="verdict-title">
              <span class="dot" aria-hidden="true"></span>{m.ipv6.page.waitingTitle}
            </p>
            <p class="diagnosis-note">{m.ipv6.page.waitingDesc}</p>
            <button
              type="button"
              onclick={() => run('manual')}
              class="mt-3 text-sm px-3.5 py-1.5 rounded-lg transition-colors cursor-pointer"
              style="color:var(--radar-400); background:var(--sig-soft)"
            >{m.common.startScan}</button>
          {:else}
            <p class="verdict-title">
              <span class="dot loading-dot" aria-hidden="true"></span>{m.ipv6.page.testingTitle}
            </p>
            <p class="diagnosis-note">{m.ipv6.page.testingDesc}</p>
          {/if}
        </header>
        <div class="columns">
          {@render stackReadout(liveProgress?.v4 ?? null, 'v4', !isWaiting && !liveProgress?.v4Done, isWaiting)}
          {@render stackReadout(liveProgress?.v6 ?? null, 'v6', !isWaiting && !liveProgress?.v6Done, isWaiting)}
        </div>
      </section>
    {/if}

    <div class="side-stack">
      {#if comparison}
        <aside class="glass-card side-card" aria-labelledby="ipv6-comparison-title" data-nosnippet>
          <p class="side-heading" id="ipv6-comparison-title">
            <Icon name="arrow-right-arrow-left" />
            {busy ? m.common.lastComparison : m.common.vsLast}
          </p>
          {#if comparison.summary}
            <p class="comparison-summary">{comparison.summary}</p>
          {:else}
            {#if comparison.previousVerdict}
              <p class="verdict-change" style:--change-color={status.color}>
                <span class="sr-only">{m.common.previousScanSr}</span>
                {#if comparison.improved}
                  <s>{statusMap[comparison.previousVerdict].title}</s>
                {:else}
                  <span>{statusMap[comparison.previousVerdict].title}</span>
                {/if}
                <Icon name="arrow-right" />
                <span class="sr-only">{m.common.changedToSr}</span>
                <strong>{status.title}</strong>
              </p>
            {/if}
            <dl class="change-list">
              <div>
                <dt>{m.ipv6.page.v4Label}</dt>
                <dd>{displayIPsInText(comparison.v4Change, revealExit)}</dd>
              </div>
              <div>
                <dt>{m.ipv6.page.v6Label}</dt>
                <dd>{displayIPsInText(comparison.v6Change, revealExit)}</dd>
              </div>
            </dl>
          {/if}
        </aside>
      {/if}

      <aside class="glass-card side-card" aria-labelledby="ipv6-info-title">
        <p class="side-heading" id="ipv6-info-title">
          <Icon name="circle-info" />{m.common.howItWorks}
        </p>
        <ul class="rule-note">
          <li>{m.ipv6.page.rules[0]}</li>
          <li>{m.ipv6.page.rules[1]}<strong>{statusMap.leaked.title}</strong></li>
          <li>
            {m.ipv6.page.rules[2]}<strong>{statusMap.clear.title}</strong>{m.common.seeMethodologyJoin}<a href={localePath('/about/#ipv6', locale)} class="text-(--radar-400) underline underline-offset-4">{m.common.fullCriteriaLink}</a>{m.common.fixGuideJoin}<a href={localePath('/guides/fix-ipv6-leak/', locale)} onclick={() => trackEvent('guide-open', { from: 'ipv6', guide: 'fix-ipv6-leak', source: 'methodology' })} class="text-(--radar-400) underline underline-offset-4">{m.ipv6.page.fixGuideLink}</a>
          </li>
        </ul>
      </aside>
    </div>
  </div>
</main>

<ReportToast bind:this={toast} />

<ShareImageModal
  {locale}
  preview={share.preview}
  onCopyText={() => handleCopyText('modal')}
  onClose={() => share.closePreview()}
  onFeedback={(msg, tone) => toast?.show(msg, tone)}
/>

<style>
  .result-card {
    border-radius: 0.875rem;
    overflow: hidden;
  }
  .diagnosis {
    padding: 1.125rem 1.25rem 1.25rem;
    border-bottom: 1px solid var(--line);
    background: linear-gradient(110deg, var(--verdict-soft, var(--sig-soft)), transparent 66%);
  }
  .card-label,
  .side-heading {
    color: var(--slate-400);
    font-size: 0.8125rem;
    font-weight: 500;
  }
  .card-label {
    margin-bottom: 0.5rem;
  }
  .diagnostic-layout {
    display: grid;
    gap: 1rem;
    align-items: start;
  }
  .diagnostic-layout > * {
    min-width: 0;
  }
  .side-stack {
    display: grid;
    gap: 1rem;
  }
  .side-card {
    border-radius: 0.875rem;
    padding: 1.125rem 1.25rem;
  }
  .side-heading {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .side-heading :global(.dr-icon) {
    font-size: 0.75rem;
  }
  .comparison-summary {
    margin-top: 0.825rem;
    font-weight: 600;
    color: var(--slate-200);
  }
  .rule-note {
    margin-top: 0.7rem;
    color: var(--slate-300);
    font-size: 0.875rem;
    line-height: 1.65;
    list-style: disc;
    padding-inline-start: 1rem;
  }
  .rule-note li + li {
    margin-top: 0.375rem;
  }
  .rule-note strong {
    color: var(--slate-200);
    font-weight: 600;
  }
  .change-list {
    margin-top: 0.875rem;
    display: grid;
    gap: 0.5rem;
    font-size: 0.875rem;
  }
  .verdict-change + .change-list {
    border-top: 1px solid var(--line);
    padding-top: 0.875rem;
  }
  .change-list > div {
    display: grid;
    grid-template-columns: minmax(4.75rem, auto) minmax(0, 1fr);
    align-items: baseline;
    gap: 0.5rem;
  }
  .change-list dt {
    color: var(--slate-400);
    font-size: 0.8125rem;
    white-space: nowrap;
  }
  .change-list dd {
    color: var(--slate-200);
    overflow-wrap: anywhere;
  }
  .change-list s {
    color: var(--slate-400);
  }
  .verdict-title {
    position: relative;
    min-width: 0;
    color: white;
    font-size: 1.125rem;
    font-weight: 700;
    line-height: 1.4;
  }
  .diagnosis .verdict-title {
    padding-inline-start: 0.975rem;
  }
  .verdict-title .dot {
    position: absolute;
    inset-inline-start: 0;
    top: 0.47em;
    background: var(--verdict-color, var(--sig));
    --_soft: var(--verdict-soft, var(--sig-soft));
  }
  .verdict-change {
    margin-top: 0.75rem;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.55rem;
    color: var(--slate-400);
    font-size: 0.875rem;
  }
  .verdict-change :global(.dr-icon) {
    font-size: 0.7rem;
  }
  .verdict-change strong {
    color: var(--change-color);
    font-weight: 600;
    font-size: 1.125rem;
  }
  .diagnosis-note {
    margin-top: 0.45rem;
    color: var(--slate-300);
    font-size: 0.875rem;
    line-height: 1.55;
    text-wrap: pretty;
  }
  .result-notice {
    display: flex;
    align-items: baseline;
    gap: 0.5rem;
    padding: 0.55rem 1.25rem;
    background: var(--warn-soft);
    border-bottom: 1px solid var(--line);
    color: var(--slate-200);
    font-size: 0.8125rem;
  }
  .result-notice :global(.dr-icon) {
    color: var(--warn);
    flex: none;
  }
  .columns {
    display: grid;
    transition: opacity 0.2s ease;
  }
  .columns.retesting {
    opacity: 0.55;
  }
  .columns > :global(.reading) + :global(.reading) {
    border-top: 1px solid var(--line);
  }
  .reading {
    min-width: 0;
    padding: 1rem 1.25rem;
  }
  .field {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    color: var(--slate-400);
    font-size: 0.8125rem;
    font-weight: 500;
  }
  .field :global(.dr-icon) {
    font-size: 0.75rem;
  }
  .network-identity {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.12rem 0.5rem;
  }
  .network-name {
    min-width: 0;
    color: var(--slate-200);
    font-size: 1rem;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .network-name.leak-text {
    color: var(--leak);
  }
  .region {
    color: var(--slate-400);
    font-size: 0.8125rem;
  }
  .exit-identity,
  .readout-placeholder {
    margin-top: 0.625rem;
  }
  .readout-placeholder {
    color: var(--slate-400);
    font-size: 0.9375rem;
  }
  .exit-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.375rem 0.45rem;
    color: var(--slate-400);
    font-size: 0.75rem;
  }
  .badge {
    display: inline-block;
    padding: 0.02rem 0.4rem;
    border: 1px solid var(--line);
    border-radius: 0.3rem;
    color: var(--slate-300);
    font-size: 0.6875rem;
    line-height: 1.5;
    white-space: nowrap;
  }
  .badge.danger {
    color: var(--leak);
    background: var(--leak-soft);
    border-color: transparent;
  }
  .mtu-corroboration {
    color: var(--slate-400);
    font-size: 0.8125rem;
  }
  .progress-track {
    height: 0.1875rem;
    background: var(--line);
    overflow: hidden;
    opacity: 0;
    transition: opacity 0.15s ease;
  }
  .progress-track.is-active {
    opacity: 1;
  }
  .progress-track > span {
    display: block;
    width: 30%;
    height: 100%;
    border-radius: 999px;
    background: var(--radar-400);
    opacity: 0.6;
  }
  @media (min-width: 40rem) {
    .diagnosis,
    .reading {
      padding-inline: 1.5rem;
    }
    .side-card {
      padding: 1.25rem 1.5rem;
    }
    .verdict-title {
      font-size: 1.375rem;
    }
    .columns {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    }
    .columns > :global(.reading) + :global(.reading) {
      border-top: 0;
      border-left: 1px solid var(--line);
    }
  }
  @media (min-width: 64rem) {
    .diagnostic-layout {
      grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
      gap: 0 1.5rem;
    }
  }
  @media (prefers-reduced-motion: no-preference) {
    .progress-track.is-active > span {
      animation: sampling 1.7s ease-in-out infinite alternate;
    }
    @keyframes sampling {
      from {
        transform: translateX(-60%);
      }
      to {
        transform: translateX(220%);
      }
    }
  }
</style>
