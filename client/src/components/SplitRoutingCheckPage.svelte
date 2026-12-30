<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { getLocaleConfig, getMessages, localePath, type Locale } from '../i18n';
  import { trackEvent } from '../lib/analytics';
  import { isRetestShortcut } from '../lib/safeBrowser';
  import { createSplitRouteController } from '../features/split-route';
  import Icon from './Icon.svelte';
  import AppHeader from './report/AppHeader.svelte';
  import ReportToast from './report/ReportToast.svelte';
  import ResultShareBar from './report/ResultShareBar.svelte';
  import ShareImageModal from './report/ShareImageModal.svelte';
  import SplitRouteStage from './report/SplitRouteStage.svelte';
  import TerminalCompareAnchor from './report/TerminalCompareAnchor.svelte';

  interface Props {
    locale?: Locale;
  }
  let { locale = 'zh-CN' }: Props = $props();

  let toast: ReturnType<typeof ReportToast> | undefined = $state();
  const sr = createSplitRouteController({
    getLocale: () => locale,
    onFeedback: (msg, tone = 'ok') => {
      if (toast) toast.show(msg, tone);
    },
  });

  let m = $derived(getMessages(locale));
  let s = $derived(m.split);
  let p = $derived(s.page);

  onMount(() => sr.mount());
  onDestroy(() => sr.destroy());
</script>

<svelte:window
  onkeydown={(e) => {
    const canRun = sr.status !== 'running' && sr.compare.status !== 'waiting' && sr.share.preview === null;
    if (isRetestShortcut(e, canRun)) {
      e.preventDefault();
      void sr.run('retest');
    }
  }}
/>

<AppHeader
  page="split"
  {locale}
  onCopyText={sr.handleCopyText}
  onScreenshot={sr.handleScreenshot}
  isScanning={!sr.ready || sr.status === 'running'}
  ready={sr.status === 'done'}
/>

<main class="report-main flex-1 min-w-0">
  <header class="mb-6">
    <h1 class="report-title"><span class="text-radar">{s.titleAccent}</span>{s.titleRest}</h1>
  </header>

  <section class="glass-card split-card" aria-label={p.resultAria} data-nosnippet>
    <div
      class="split-diagnosis"
      style:--verdict-color={sr.statusColor}
      style:--verdict-soft={sr.statusSoft}
    >
      <div class="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div class="min-w-0 flex-1">
          <div class="flex items-center justify-between gap-2 mb-1.5 sm:block sm:mb-0">
            <p class="split-card-label !mb-0 sm:!mb-2">{sr.status === 'running' ? m.common.scanning : m.common.thisScan}</p>
            {#if sr.status === 'done' && sr.currentSnap}
              <div class="sm:hidden shrink-0">
                <button type="button" class="tc-charm" onclick={() => void sr.run('retest')} title={m.nav.rescan}>
                  <Icon name="rotate-right" class="text-[11px] text-(--slate-400)" />
                  <span>{m.common.rescan}</span>
                </button>
              </div>
            {/if}
          </div>
          <p class="split-headline">
            <span class="dot" class:loading-dot={sr.status === 'running'} aria-hidden="true"></span>
            <span>{sr.headline}</span>
          </p>
          <div class="split-subline flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span>{sr.subline}</span>
          </div>
          {#if sr.status === 'done' && sr.view.bypassCount > 0}
            <div class="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-(--slate-300)">
              <span>{p.h3FixLead}</span>
              <a
                href={localePath('/guides/multiple-exit-ips-split-routing/', locale)}
                onclick={() => trackEvent('guide-open', { from: 'split', guide: 'multiple-exit-ips-split-routing', source: 'verdict' })}
                class="font-medium text-(--radar-400) hover:underline underline-offset-4 whitespace-nowrap"
              >{p.splitGuideLink}</a>
              <span class="text-(--slate-600)" aria-hidden="true">·</span>
              <a
                href={localePath('/webrtc-leak-test/', locale)}
                onclick={() => trackEvent('tool-open', { from: 'split', to: 'webrtc', source: 'verdict' })}
                class="inline-flex items-center gap-0.5 text-(--slate-300) hover:text-(--radar-400) transition-colors whitespace-nowrap"
              >
                <span>{p.webrtcToolLink}</span>
                <Icon name="chevron-right" class="text-[9px]" />
              </a>
            </div>
          {/if}
          {#if sr.status === 'done' && sr.lastDiffSummary}
            <p class="split-diff-line flex flex-wrap items-center gap-1.5">
              <Icon name="arrow-right-arrow-left" class="text-[11px] text-(--slate-500)" />
              <span class="text-(--slate-400)">{p.vsLastLabel}</span>
              <span
                class="font-medium"
                style:color={sr.lastDiff && sr.lastDiff.changes.length > 0 ? 'var(--warn)' : 'var(--slate-200)'}
              >{sr.lastDiffSummary}</span>
            </p>
          {/if}
        </div>

        <div class="flex flex-wrap items-center gap-2 shrink-0 {sr.compare.status === 'idle' ? 'hidden sm:flex' : 'flex'}">
          {#if sr.status === 'done' && sr.currentSnap}
            <div class="hidden sm:inline-flex shrink-0">
              <button type="button" class="tc-charm" onclick={() => void sr.run('retest')} title={m.nav.rescan}>
                <Icon name="rotate-right" class="text-[11px] text-(--slate-400)" />
                <span>{m.common.rescan}</span>
              </button>
            </div>
          {/if}
          <div class="{sr.compare.status === 'idle' ? 'hidden sm:flex' : 'flex'} items-center gap-2 shrink-0">
            <TerminalCompareAnchor
              {locale}
              status={sr.compare.status === 'completed' && !sr.completedTerminal ? 'idle' : sr.compare.status}
              command={sr.compare.command}
              autoCopied={sr.compare.autoCopied}
              copiedFeedback={sr.compare.copiedFeedback}
              remainingSec={sr.compare.remainingSec}
              cmdOS={sr.compare.cmdOS}
              cmdMode={sr.compare.cmdMode}
              scriptSourceUrl={sr.compare.scriptSourceUrl}
              completedLabel={s.terminalLeaf}
              idleLabel={m.home.identity.terminalCompare.triggerSplitAi}
              onStart={() => sr.compare.start()}
              onClose={() => sr.compare.reset()}
              onCopyCommand={() => sr.compare.copyCommand()}
              onChangeOS={(os) => void sr.compare.changeOS(os)}
            />
          </div>
        </div>
      </div>
    </div>

    <div class="progress-track" class:is-active={sr.status === 'running'} role="progressbar" aria-hidden={sr.status !== 'running'} aria-label={p.progressAria}>
      <span></span>
    </div>

    <div class="p-3.5 sm:p-6">
      {#if sr.status === 'idle'}
        <div class="py-8 flex flex-col items-start gap-3">
          <p class="text-sm text-(--slate-400) max-w-xl leading-relaxed">{p.waitingDesc}</p>
          <button
            type="button"
            onclick={() => void sr.run('manual')}
            class="text-sm px-4 py-2 rounded-lg transition-colors cursor-pointer"
            style="color:var(--radar-400); background:var(--sig-soft)"
          >{m.common.startScan}</button>
        </div>
      {:else}
        <SplitRouteStage
          {locale}
          status={sr.status}
          view={sr.view}
          hasTerminal={Boolean(sr.completedTerminal)}
          terminalDiagnostics={sr.completedDiagnostics}
          revealed={sr.revealed}
          drifts={sr.driftMap}
          onCopyIP={sr.handleCopyIP}
          onUpgradeAI={() => void sr.compare.startWithMode('ai')}
        />
      {/if}
    </div>

    {#if sr.status === 'done' && sr.view.exitCount > 0}
      <div class="result-share-strip flex-col gap-2.5">
        <ResultShareBar
          {locale}
          capturing={sr.share.capturing}
          onSaveImage={() => void sr.handleScreenshot('bar')}
        />
        <p class="text-center text-xs leading-relaxed text-(--slate-400)">
          <span>{m.common.splitNextLead}</span>
          <a
            href={localePath('/', locale)}
            onclick={() => trackEvent('tool-open', { from: 'split', to: 'home', source: 'cta' })}
            class="ml-1 inline-flex items-center gap-0.5 font-medium text-(--slate-200) hover:text-(--radar-400) transition-colors whitespace-nowrap"
          >
            <span>{m.common.splitNextCta}</span>
            <Icon name="chevron-right" class="text-[9px] text-(--slate-500)" />
          </a>
        </p>
      </div>
    {/if}
  </section>

  <aside class="glass-card split-info-card mt-4" aria-labelledby="split-info-title">
    <p class="split-info-heading" id="split-info-title">
      <Icon name="circle-info" />
      <span>{m.common.howItWorks}</span>
    </p>
    <ul class="split-rule-note">
      <li>{p.rules[0]}</li>
      <li>{p.rules[1]}</li>
      <li>
        {p.rules[2]}<a href={localePath('/about/', locale)} class="text-(--radar-400) underline underline-offset-4">{m.common.fullCriteriaLink}</a>{getLocaleConfig(locale).listSeparator}<a href={localePath('/guides/multiple-exit-ips-split-routing/', locale)} onclick={() => trackEvent('guide-open', { from: 'split', guide: 'multiple-exit-ips-split-routing', source: 'methodology' })} class="text-(--radar-400) underline underline-offset-4">{p.splitGuideLink}</a>{getLocaleConfig(locale).listSeparator}<a href={localePath('/guides/ai-terminal-exit-mismatch/', locale)} onclick={() => trackEvent('guide-open', { from: 'split', guide: 'ai-terminal-exit-mismatch', source: 'methodology' })} class="text-(--radar-400) underline underline-offset-4">{p.aiGuideLink}</a>{m.common.andJoin}<a href={localePath('/privacy/', locale)} class="text-(--radar-400) underline underline-offset-4">{p.privacyLink}</a>
      </li>
    </ul>
  </aside>
</main>

<ReportToast bind:this={toast} />

<ShareImageModal
  {locale}
  preview={sr.share.preview}
  switching={sr.share.switchingLayout}
  onSwitchLayout={sr.handleSwitchShareLayout}
  onCopyText={() => void sr.handleCopyText('modal')}
  onClose={() => sr.share.closePreview()}
  onFeedback={(msg, tone = 'ok') => {
    if (toast) toast.show(msg, tone);
  }}
/>
