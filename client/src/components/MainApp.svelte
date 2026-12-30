<script lang="ts">
  import Icon from './Icon.svelte';
  import AppHeader from './report/AppHeader.svelte';
  import RadarCard from './report/RadarCard.svelte';
  import DiagnosisCard from './report/DiagnosisCard.svelte';
  import IdentityCard from './report/IdentityCard.svelte';
  import ReportToast from './report/ReportToast.svelte';
  import ReadoutCard from './report/ReadoutCard.svelte';
  import FeedbackCard from './report/FeedbackCard.svelte';
  import InAppWebviewNotice from './report/InAppWebviewNotice.svelte';
  import ResultShareBar from './report/ResultShareBar.svelte';
  import ShareImageModal from './report/ShareImageModal.svelte';
  import { createHomeController, DevDemoDock } from '../features/home';
  import type { Locale } from '../i18n';

  interface Props {
    locale?: Locale;
  }
  let { locale = 'zh-CN' }: Props = $props();

  let toast: ReturnType<typeof ReportToast> | undefined = $state();
  function showToast(message: string, tone: 'ok' | 'error' = 'ok') {
    toast?.show(message, tone);
  }

  const home = createHomeController({
    getLocale: () => locale,
    showToast,
    dismissToast: () => toast?.dismiss(),
  });
</script>

<svelte:window onkeydown={home.handleGlobalKeydown} />

<AppHeader
  {locale}
  onCopyText={() => home.handleCopyText('header')}
  onCopyMarkdown={() => home.handleCopyMarkdown('header')}
  onCopyBBCode={() => home.handleCopyBBCode('header')}
  onScreenshot={() => home.handleScreenshot('header')}
  isScanning={home.isScanning}
  ready={Boolean(home.report && !home.isScanning)}
/>

<main class="report-main flex-1">
  <div class="mb-4 sm:mb-6 flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between min-w-0">
    <div class="min-w-0">
      <h1 class="report-title mb-1 sm:mb-1.5">
        {home.m.home.titlePrefix}<span class="text-(--accent)">{home.m.home.titleAccent}</span>
      </h1>
      <p class="text-xs sm:text-sm text-(--text-muted) leading-relaxed">{home.m.home.scenarios[home.scenario].subtitle}</p>
    </div>

    <div
      class="grid grid-cols-2 w-full sm:inline-flex sm:w-auto items-center gap-1 rounded-lg border border-(--border-default) bg-(--bg-subtle) p-1 shrink-0 sm:mt-1"
      role="radiogroup"
      aria-label={home.m.home.scenarioAria}
      data-nosnippet
    >
      {#each (['strict', 'daily'] as const) as mode}
        {@const active = home.scenario === mode}
        <button
          type="button"
          role="radio"
          aria-checked={active}
          onclick={() => home.selectScenario(mode)}
          class="inline-flex items-center justify-center px-3.5 py-1.5 rounded-md text-xs font-medium text-center whitespace-nowrap transition-colors cursor-pointer {active
            ? 'bg-(--bg-surface-strong) text-(--text-strong) shadow-sm ring-1 ring-(--border-default)'
            : 'text-(--text-muted) hover:text-(--text-primary)'}"
        >
          <span>{home.m.home.scenarios[mode].label}</span>
        </button>
      {/each}
    </div>
  </div>

  <div class="card-stack">
    {#if home.inAppWebview && home.report && !home.isScanning && (home.report.findings.some((f) => f.severity !== 'info') || home.report.radarSummary.grade.outerUnknownCount > 0 || home.report.radarSummary.verdictState === 'unknown')}
      <InAppWebviewNotice {locale} app={home.inAppWebview} page="home" onFeedback={showToast} />
    {/if}

    <div class="card-grid grid-cols-1 lg:grid-cols-12 items-start">
      <div class="lg:col-span-4 lg:sticky lg:top-20">
        <RadarCard
          {locale}
          scenario={home.scenario}
          summary={home.report ? home.report.radarSummary : null}
          scanId={home.report ? home.report.meta.scanId : ''}
          isScanning={home.isScanning}
          liveReady={home.revealedKeys.includes('identity')}
          dnsPending={home.dnsPending}
          scanStageLabel={home.displayStageLabel}
          findings={home.report ? home.report.findings : []}
          revealed={home.ipRevealed}
          prevBlips={home.radarPrevBlips}
          hasPrevScan={home.radarHasPrevScan}
          externalFocusId={home.findingFocusBlip}
          onBlipFocus={(id) => { home.radarFocusBlip = id; }}
          onLocate={home.locateFromRadar}
        />
      </div>
      <div class="lg:col-span-8">
        <DiagnosisCard
          {locale}
          report={home.report}
          isScanning={home.isScanning}
          retesting={home.retesting}
          dnsPending={home.dnsPending}
          scanStageLabel={home.displayStageLabel}
          revealed={home.ipRevealed}
          active={home.activeDimension === 'identity'}
          scanDiff={home.scanDiff}
          onOpenFeedback={home.report && !home.isScanning ? home.openFeedback : undefined}
          onCopyPromo={home.handleCopyPromo}
          onCopySummary={home.report && !home.isScanning ? () => void home.handleCopyText('persisted-hint') : undefined}
          onStart={() => home.runScan('manual')}
          onRescan={() => home.runScan('retest')}
          highlightFindingIds={home.linkedFindingIds}
          onFindingHover={(id) => { home.hoveredFindingId = id; }}
          locateRequest={home.locateRequest}
        />
      </div>
    </div>

    {#if home.scanError}
      <div class="glass-card rounded-xl p-8 text-center" data-nosnippet>
        <Icon name="plug-circle-xmark" class="text-2xl mb-3" style="color:var(--leak)" />
        <p class="text-[15px] text-(--text-strong)">{home.m.home.errors.incomplete}</p>
        <p class="mt-1.5 text-xs text-(--text-dim) max-w-md mx-auto">{home.scanError}</p>
        <button
          onclick={() => home.runScan('retest')}
          class="btn-accent-soft mt-5"
        >{home.m.common.rescan}</button>
      </div>
    {:else}
      <div class="scroll-mt-20 transition-opacity duration-150" class:opacity-60={home.retesting && home.isScanning} id="report-identity">
        <IdentityCard
          {locale}
          identity={home.report ? home.report.identity : home.emptyIdentity}
          rtt={home.report ? home.report.rtt : undefined}
          classState={home.channelStateOf('exit_class')}
          reputationState={home.channelStateOf('exit_reputation')}
          isScanning={home.isScanning && !home.retesting}
          idle={!home.isScanning && !home.report}
          revealed={home.ipRevealed}
          settled={home.retesting || home.revealedKeys.includes('identity')}
          active={home.activeDimension === 'identity'}
          onToggleReveal={home.toggleReveal}
          onCopyFeedback={showToast}
          compareStatus={home.compare.status}
          compareSession={home.compare.session}
          compareCommand={home.compare.command}
          compareCmdOS={home.compare.cmdOS}
          compareCmdMode={home.compare.cmdMode}
          compareScriptSourceUrl={home.compare.scriptSourceUrl}
          compareAutoCopied={home.compare.autoCopied}
          compareCopiedFeedback={home.compare.copiedFeedback}
          compareRemainingSec={home.compare.remainingSec}
          onStartCompare={() => home.compare.start(home.report ? home.report.meta.scanId : undefined)}
          onChangeCompareOS={(next) => home.compare.changeOS(next)}
          onChangeCompareMode={(next) => home.compare.changeMode(next)}
          onCopyCompareCommand={() => home.compare.copyCommand()}
          onCloseCompare={() => home.compare.reset()}
        />
      </div>

      <div class="card-grid grid-cols-1 lg:grid-cols-2 transition-opacity duration-150" class:opacity-60={home.retesting && home.isScanning}>
        <div id="report-leaks" class="scroll-mt-20 h-full">
          <ReadoutCard
            {locale}
            title={home.m.home.channels.labels.leak}
            icon="shield-halved"
            rows={home.report ? home.report.leaks : []}
            isScanning={home.isScanning && !home.retesting}
            revealed={home.ipRevealed}
            settled={home.retesting || home.revealedKeys.includes('identity') || home.revealedKeys.includes('leak')}
            pendingRowKey={home.isScanning && !home.retesting && home.dnsPending && home.report ? 'dns' : null}
            pendingText={home.m.home.diagnosis.phase1DnsChecking}
            active={home.activeDimension === 'leak'}
            skeletonRows={3}
          />
        </div>
        <div id="report-environment" class="scroll-mt-20 h-full">
          <ReadoutCard
            {locale}
            title={home.m.home.channels.labels.browser}
            icon="fingerprint"
            summaryRows={home.report ? home.report.browserSummary : []}
            rows={home.report ? home.report.consistency : []}
            secondaryRows={home.report ? home.report.environment : []}
            headerNote={home.scenario === 'daily' && !(home.report && home.report.radarSummary.hardSpoof) ? home.m.home.channels.regionReferenceOnly : undefined}
            isScanning={home.isScanning && !home.retesting}
            revealed={home.ipRevealed}
            settled={home.retesting || home.revealedKeys.includes('consistency') || home.revealedKeys.includes('environment')}
            active={home.activeDimension === 'consistency' || home.activeDimension === 'environment'}
            skeletonRows={3}
          />
        </div>
      </div>

      {#if home.report && !home.isScanning}
        <div class="result-share-section" data-nosnippet>
          <ResultShareBar {locale} capturing={home.share.capturing} onSaveImage={() => home.handleScreenshot('bar')} />
        </div>
      {/if}
    {/if}
  </div>
</main>

<ReportToast bind:this={toast} suppressed={home.share.capturing} />

{#if home.report}
  <FeedbackCard
    {locale}
    scanId={home.report.meta.scanId}
    open={home.feedbackOpen}
    onClose={() => { home.feedbackOpen = false; }}
    onSubmit={home.submitFeedback}
  />
{/if}

<ShareImageModal
  {locale}
  preview={home.share.preview}
  switching={home.share.switchingLayout}
  diffToggleLabel={home.shareDiffToggleLabel}
  includeDiff={home.shareIncludeDiff}
  onToggleDiff={home.handleToggleShareDiff}
  onCopyText={() => home.handleCopyText('modal')}
  onSwitchLayout={home.handleSwitchShareLayout}
  hideLayoutSwitchOnMobile={true}
  onClose={() => home.share.closePreview()}
  onFeedback={showToast}
/>

{#if home.share.capturing}
  <div class="fixed inset-0 z-50 pointer-events-none">
    <div class="absolute bottom-8 left-1/2 -translate-x-1/2 w-[320px]">
      <div class="glass-card rounded-lg px-4 py-3">
        <div class="text-xs text-(--text-secondary) font-mono">{home.m.home.captureProgress(Math.round(home.share.progress))}</div>
        <div class="mt-2 h-1.5 bg-(--bg-hover) overflow-hidden rounded">
          <div class="h-full transition-all duration-200" style="width:{home.share.progress}%; background:var(--accent)"></div>
        </div>
      </div>
    </div>
  </div>
{/if}

{#if import.meta.env.DEV && home.devDemoMod}
  <DevDemoDock
    {locale}
    devDemoMod={home.devDemoMod}
    devDemoId={home.devDemoId}
    open={home.devDockOpen}
    comparePreview={home.devComparePreview}
    canPreview={Boolean(home.report && !home.isScanning)}
    onToggleOpen={(open) => { home.devDockOpen = open; }}
    onApplyDemo={(id, animate) => void home.applyDevDemo(id, animate)}
    onToggleCompare={() => { home.devComparePreview = !home.devComparePreview; }}
    onPreviewPoster={() => void home.previewDevPoster()}
  />
{/if}
