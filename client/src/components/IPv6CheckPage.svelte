<script lang="ts">
  import { localePath, type Locale } from '../i18n';
  import { trackEvent } from '../lib/analytics';
  import { displayIPsInText } from '../lib/ipDisplay';
  import { isRetestShortcut } from '../lib/safeBrowser';
  import { createIpv6Controller, Ipv6DevDemoDock } from '../features/ipv6';
  import Icon from './Icon.svelte';
  import AppHeader from './report/AppHeader.svelte';
  import InAppWebviewNotice from './report/InAppWebviewNotice.svelte';
  import IPv6FlowStage from './report/IPv6FlowStage.svelte';
  import Ipv6StackReadout from './report/Ipv6StackReadout.svelte';
  import LeakDiagnosisHeader from './report/LeakDiagnosisHeader.svelte';
  import LeakSideStack from './report/LeakSideStack.svelte';
  import ReportToast from './report/ReportToast.svelte';
  import ResultShareBar from './report/ResultShareBar.svelte';
  import ShareImageModal from './report/ShareImageModal.svelte';

  interface Props { locale?: Locale; }
  let { locale = 'zh-CN' }: Props = $props();

  let toast: ReturnType<typeof ReportToast> | undefined = $state();
  const showToast = (msg: string, tone: 'ok' | 'error' = 'ok') => toast?.show(msg, tone);
  const v6 = createIpv6Controller({ getLocale: () => locale, showToast });
</script>

<svelte:window
  onkeydown={(e) => {
    if (isRetestShortcut(e, !v6.busy && v6.ready && v6.share.preview === null)) {
      e.preventDefault();
      void v6.run('retest');
    }
  }}
/>

<AppHeader
  page="ipv6"
  {locale}
  onCopyText={v6.handleCopyText}
  onScreenshot={v6.handleScreenshot}
  isScanning={!v6.ready || v6.busy}
  ready={Boolean(v6.current)}
/>

<main class="report-main flex-1 min-w-0">
  <header class="mb-4 sm:mb-6">
    <h1 class="report-title"><span class="text-(--accent)">{v6.m.ipv6.titleAccent}</span>{v6.m.ipv6.titleRest}</h1>
  </header>

  <div role="status" class="sr-only" data-nosnippet>
    {v6.busy ? (v6.current ? v6.m.ipv6.page.srRetesting : v6.m.ipv6.page.srTesting) : v6.current ? v6.status.title : ''}
  </div>

  {#if v6.inAppWebview && !v6.busy && ((v6.current && v6.verdict && (v6.verdict.state === 'leaked' || v6.verdict.state === 'unknown')) || v6.transientBothFailed)}
    <InAppWebviewNotice {locale} app={v6.inAppWebview} page="ipv6" onFeedback={showToast} class="mb-(--card-gap)" />
  {/if}

  <div class="diagnostic-layout is-ipv6">
    <div class="diagnostic-primary">
    {#if v6.current && v6.verdict}
      {@const v = v6.verdict}
      <section class="glass-card result-card" aria-label={v6.m.ipv6.page.resultAria} data-nosnippet>
        {#if v6.transientBothFailed}
          <div class="result-notice"><Icon name="circle-info" /><span>{v6.m.ipv6.page.noticeBothFailed}</span></div>
        {:else if v6.current.v4Error === 'limited' || v6.current.v6Error === 'limited'}
          <div class="result-notice"><Icon name="circle-info" /><span>{v6.m.ipv6.page.noticeLimited}</span></div>
        {/if}

        <IPv6FlowStage
          {locale}
          v4={v6.current.v4}
          v6={v6.current.v6}
          verdictState={v.state}
          verdictNote={v6.verdictNote}
          revealExit={v6.revealExit}
          busy={v6.busy}
          liveProgress={v6.liveProgress}
          hasResult={true}
        />
        <div class="progress-track" class:is-active={v6.busy} role="progressbar" aria-hidden={!v6.busy} aria-label={v6.m.ipv6.page.retestProgressAria}><span></span></div>

        <LeakDiagnosisHeader
          mode="result"
          cardLabel={v6.busy ? v6.m.common.retestingPrevious : v6.transientBothFailed ? v6.m.common.previousResult : v6.m.common.thisScan}
          statusTitle={v6.status.title}
          verdictColor={v6.status.color}
          verdictSoft={v6.status.soft}
          busy={v6.busy}
          note={v6.verdictNote}
          extraNote={v6.mtuAsym ? v6.m.ipv6.page.mtuAsymmetryNote(v6.mtuAsym.v4MTU, v6.mtuAsym.v6MTU) : ''}
          rescanLabel={v6.m.common.rescan}
          rescanTitle={v6.m.nav.rescan}
          onRescan={() => v6.run('retest')}
          mobileCompare={v6.comparison ? {
            label: v6.busy ? v6.m.common.lastComparison : v6.m.common.vsLast,
            summary: v6.comparison.summary,
            previousTitle: v6.comparison.previousVerdict ? v6.statusMap[v6.comparison.previousVerdict].title : undefined,
            improved: v6.comparison.improved,
            currentTitle: v6.status.title,
            changeText: displayIPsInText(v6.comparison.v6Change, v6.revealExit),
          } : null}
        >
          {#snippet actions()}
            {#if (!v6.busy && v.state === 'leaked') || (!v6.busy && v6.comparison && v6.comparison.improved)}
              <div class="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                {#if !v6.busy && v.state === 'leaked'}
                  <a
                    href={localePath('/guides/fix-ipv6-leak/', locale)}
                    onclick={() => trackEvent('guide-open', { from: 'ipv6', guide: 'fix-ipv6-leak', source: 'verdict' })}
                    class="font-medium text-(--link) hover:text-(--link-hover) hover:underline underline-offset-4 transition-colors"
                  >{v6.m.ipv6.page.fixGuideCta}</a>
                  <span class="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-(--text-muted)">
                    <span>{v6.m.ipv6.page.crossCheckLead}</span>
                    <a href={localePath('/webrtc-leak-test/', locale)} onclick={() => trackEvent('tool-open', { from: 'ipv6', to: 'webrtc', source: 'verdict' })} class="inline-flex items-center gap-0.5 font-medium text-(--text-secondary) hover:text-(--accent) transition-colors">
                      <span>{v6.m.ipv6.page.webrtcToolLink}</span><Icon name="chevron-right" class="text-[9px]" />
                    </a>
                    <span class="text-(--text-faint)" aria-hidden="true">·</span>
                    <a href={localePath('/split-routing-test/', locale)} onclick={() => trackEvent('tool-open', { from: 'ipv6', to: 'split', source: 'verdict' })} class="inline-flex items-center gap-0.5 font-medium text-(--text-secondary) hover:text-(--accent) transition-colors">
                      <span>{v6.m.ipv6.page.splitToolLink}</span><Icon name="chevron-right" class="text-[9px]" />
                    </a>
                  </span>
                {/if}
                {#if !v6.busy && v6.comparison && v6.comparison.improved}
                  <a href={localePath('/', locale)} onclick={() => trackEvent('tool-open', { from: 'ipv6', to: 'home', source: 'improved' })} class="inline-flex items-center gap-1 font-medium text-(--link) hover:text-(--link-hover) transition-colors">
                    <span>{v6.m.common.returnHomeImproved}</span><Icon name="chevron-right" class="text-[9px]" />
                  </a>
                {/if}
              </div>
            {/if}
          {/snippet}
        </LeakDiagnosisHeader>

        <div class="columns" class:retesting={v6.busy}>
          <Ipv6StackReadout {locale} exit={v6.current.v4} family="v4" pending={false} waiting={false} revealed={v6.revealExit} errKind={v6.current.v4Error} onToggleReveal={v6.toggleReveal} onCopyFeedback={showToast} />
          <Ipv6StackReadout {locale} exit={v6.current.v6} family="v6" pending={false} waiting={false} revealed={v6.revealExit} errKind={v6.current.v6Error} hasV4Fallback={Boolean(v6.current.v4 && v6.current.v4.ip)} isLeak={v.state === 'leaked'} isSplit={v.reason === 'overseas-split'} onToggleReveal={v6.toggleReveal} onCopyFeedback={showToast} />
        </div>
      </section>
      <div class="result-share-section" data-nosnippet>
        <ResultShareBar {locale} capturing={v6.share.capturing} disabled={v6.busy} onSaveImage={() => v6.handleScreenshot('bar')} />
      </div>
    {:else}
      {@const isWaiting = v6.ready && !v6.busy}
      {@const lp = v6.liveProgress}
      <section class="glass-card result-card" aria-label={isWaiting ? v6.m.ipv6.page.waitingTitle : v6.m.ipv6.page.testingTitle} data-nosnippet>
        <IPv6FlowStage {locale} v4={lp ? lp.v4 : null} v6={lp ? lp.v6 : null} verdictState="unknown" revealExit={v6.revealExit} busy={!isWaiting} liveProgress={lp} hasResult={false} />
        <div class="progress-track" class:is-active={!isWaiting} role="progressbar" aria-hidden={isWaiting} aria-label={v6.m.ipv6.page.progressAria}><span></span></div>
        <LeakDiagnosisHeader
          mode={isWaiting ? 'waiting' : 'testing'}
          waitingTitle={v6.m.ipv6.page.waitingTitle}
          waitingDesc={v6.m.ipv6.page.waitingDesc}
          testingTitle={v6.m.ipv6.page.testingTitle}
          testingDesc={v6.m.ipv6.page.testingDesc}
          startLabel={v6.m.common.startScan}
          onStart={() => v6.run('manual')}
        />
        <div class="columns">
          <Ipv6StackReadout {locale} exit={lp ? lp.v4 : null} family="v4" pending={!isWaiting && !(lp && lp.v4Done)} waiting={isWaiting} revealed={v6.revealExit} onToggleReveal={v6.toggleReveal} onCopyFeedback={showToast} />
          <Ipv6StackReadout {locale} exit={lp ? lp.v6 : null} family="v6" pending={!isWaiting && !(lp && lp.v6Done)} waiting={isWaiting} revealed={v6.revealExit} onToggleReveal={v6.toggleReveal} onCopyFeedback={showToast} />
        </div>
      </section>
    {/if}
    </div>

    <LeakSideStack
      comparisonId="ipv6-comparison-title"
      showComparison={Boolean(v6.comparison)}
      comparisonHeading={v6.busy ? v6.m.common.lastComparison : v6.m.common.vsLast}
      summary={v6.comparison ? v6.comparison.summary : null}
      previousVerdictTitle={v6.comparison && v6.comparison.previousVerdict ? v6.statusMap[v6.comparison.previousVerdict].title : ''}
      improved={Boolean(v6.comparison && v6.comparison.improved)}
      currentTitle={v6.status.title}
      accentColor={v6.status.color}
      previousScanSr={v6.m.common.previousScanSr}
      changedToSr={v6.m.common.changedToSr}
      infoId="ipv6-info-title"
      howItWorksTitle={v6.m.common.howItWorks}
    >
      {#snippet changes()}
        {#if v6.comparison}
          <div><dt>{v6.m.ipv6.page.v4Label}</dt><dd>{displayIPsInText(v6.comparison.v4Change, v6.revealExit)}</dd></div>
          <div><dt>{v6.m.ipv6.page.v6Label}</dt><dd>{displayIPsInText(v6.comparison.v6Change, v6.revealExit)}</dd></div>
        {/if}
      {/snippet}
      {#snippet rules()}
        <li>{v6.m.ipv6.page.rules[0]}</li>
        <li>{v6.m.ipv6.page.rules[1]}<strong>{v6.statusMap.leaked.title}</strong></li>
        <li>
          {v6.m.ipv6.page.rules[2]}<strong>{v6.statusMap.clear.title}</strong>{v6.m.common.seeMethodologyJoin}<a href={localePath('/about/#ipv6', locale)} class="text-(--link) hover:text-(--link-hover) underline decoration-(--link-underline) hover:decoration-(--link-hover) underline-offset-4 transition-colors">{v6.m.common.fullCriteriaLink}</a>{v6.m.common.fixGuideJoin}<a href={localePath('/guides/fix-ipv6-leak/', locale)} onclick={() => trackEvent('guide-open', { from: 'ipv6', guide: 'fix-ipv6-leak', source: 'methodology' })} class="text-(--link) hover:text-(--link-hover) underline decoration-(--link-underline) hover:decoration-(--link-hover) underline-offset-4 transition-colors">{v6.m.ipv6.page.fixGuideLink}</a>
        </li>
      {/snippet}
    </LeakSideStack>
  </div>
</main>

<ReportToast bind:this={toast} />
<ShareImageModal {locale} preview={v6.share.preview} onCopyText={() => v6.handleCopyText('modal')} onClose={() => v6.share.closePreview()} onFeedback={showToast} />

{#if import.meta.env.DEV && v6.devDemoMod}
  <Ipv6DevDemoDock
    {locale}
    devDemoMod={v6.devDemoMod}
    devDemoId={v6.devDemoId}
    open={v6.devDockOpen}
    busy={v6.busy}
    hasResult={Boolean(v6.current)}
    onApplyPreset={(id) => void v6.applyDevPreset(id)}
    onReplay={() => void v6.run('retest')}
    onPreviewCard={() => void v6.handleDevPreviewShareImage()}
    onSetOpen={(open) => { v6.devDockOpen = open; }}
  />
{/if}
