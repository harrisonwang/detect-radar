<script lang="ts">
  import { localePath, type Locale } from '../i18n';
  import { trackEvent } from '../lib/analytics';
  import { isIPv6Address } from '../lib/ip';
  import { displayIPsInText } from '../lib/ipDisplay';
  import { isRetestShortcut } from '../lib/safeBrowser';
  import { createWebrtcController, WebrtcCandidateReadout } from '../features/webrtc';
  import Icon from './Icon.svelte';
  import AppHeader from './report/AppHeader.svelte';
  import InAppWebviewNotice from './report/InAppWebviewNotice.svelte';
  import LeakDiagnosisHeader from './report/LeakDiagnosisHeader.svelte';
  import LeakExitReadout from './report/LeakExitReadout.svelte';
  import LeakSideStack from './report/LeakSideStack.svelte';
  import ReportToast from './report/ReportToast.svelte';
  import ResultShareBar from './report/ResultShareBar.svelte';
  import ShareImageModal from './report/ShareImageModal.svelte';
  import WebRTCFlowStage from './report/WebRTCFlowStage.svelte';

  interface Props { locale?: Locale; }
  let { locale = 'zh-CN' }: Props = $props();

  let toast: ReturnType<typeof ReportToast> | undefined = $state();
  const showToast = (msg: string, tone: 'ok' | 'error' = 'ok') => toast?.show(msg, tone);
  const rtc = createWebrtcController({ getLocale: () => locale, showToast });
  const isMobileBrowser =
    typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');

  function webrtcGuideHash(reason?: string): string {
    if (reason === 'reverse-split') return '#reverse-split';
    if (isMobileBrowser || rtc.inAppWebview) return '#mobile-webrtc';
    return '';
  }
</script>

<svelte:window
  onkeydown={(e) => {
    if (isRetestShortcut(e, !rtc.busy && rtc.ready && rtc.share.preview === null)) {
      e.preventDefault();
      void rtc.run('retest');
    }
  }}
/>

<AppHeader
  page="webrtc"
  {locale}
  onCopyText={rtc.handleCopyText}
  onScreenshot={rtc.handleScreenshot}
  isScanning={!rtc.ready || rtc.busy}
  ready={Boolean(rtc.current)}
/>

<main class="report-main flex-1 min-w-0">
  <header class="mb-4 sm:mb-6">
    <h1 class="report-title"><span class="text-(--accent)">{rtc.m.webrtc.titleAccent}</span>{rtc.m.webrtc.titleRest}</h1>
  </header>

  <div role="status" class="sr-only" data-nosnippet>
    {rtc.busy ? (rtc.current ? rtc.m.webrtc.page.srRetesting : rtc.m.webrtc.page.srTesting) : rtc.current ? rtc.status.title : ''}
  </div>

  {#if rtc.inAppWebview && !rtc.busy && rtc.current && rtc.verdict && (rtc.verdict.state === 'leaked' || rtc.verdict.state === 'unknown' || Boolean(rtc.current.exitError))}
    <InAppWebviewNotice {locale} app={rtc.inAppWebview} page="webrtc" onFeedback={showToast} class="mb-(--card-gap)" />
  {/if}

  <div class="diagnostic-layout is-webrtc">
    <div class="diagnostic-primary">
    {#if rtc.current && rtc.verdict}
      {@const v = rtc.verdict}
      <section class="glass-card result-card" aria-label={rtc.m.webrtc.page.resultAria} data-nosnippet>
        {#if rtc.current.exitError}
          <div class="result-notice">
            <Icon name="circle-info" />
            <span>{rtc.current.exitError === 'limited' ? rtc.m.webrtc.page.noticeLimited : rtc.m.webrtc.page.noticeUnavailable}</span>
          </div>
        {/if}

        <WebRTCFlowStage
          {locale}
          exit={rtc.current.exit}
          verdictState={v.state}
          verdictReason={v.reason}
          verdictNote={rtc.verdictNote}
          apiSupported={rtc.current.apiSupported}
          publicIPs={rtc.current.publicIPs}
          suspectIPs={v.suspectIPs}
          localIPs={rtc.current.localIPs}
          mdnsHosts={rtc.current.mdnsHosts}
          revealExit={rtc.revealExit}
          busy={rtc.busy}
          liveProgress={rtc.liveProgress}
          hasResult={true}
        />
        <div class="progress-track" class:is-active={rtc.busy} role="progressbar" aria-hidden={!rtc.busy} aria-label={rtc.m.webrtc.page.retestProgressAria}><span></span></div>

        <LeakDiagnosisHeader
          mode="result"
          cardLabel={rtc.busy ? rtc.m.common.retestingPrevious : rtc.m.common.thisScan}
          statusTitle={rtc.status.title}
          verdictColor={rtc.status.color}
          verdictSoft={rtc.status.soft}
          busy={rtc.busy}
          note={rtc.verdictNote}
          rescanLabel={rtc.m.common.rescan}
          rescanTitle={rtc.m.nav.rescan}
          onRescan={() => rtc.run('retest')}
          mobileCompare={rtc.comparison ? {
            label: rtc.busy ? rtc.m.common.lastComparison : rtc.m.common.vsLast,
            summary: rtc.comparison.summary,
            previousTitle: rtc.comparison.previousVerdict ? rtc.statusMap[rtc.comparison.previousVerdict].title : undefined,
            improved: rtc.comparison.improved,
            currentTitle: rtc.status.title,
            changeText: displayIPsInText(rtc.comparison.publicChange, rtc.revealExit),
          } : null}
        >
          {#snippet actions()}
            {#if (!rtc.busy && v.state === 'leaked') || (!rtc.busy && rtc.comparison && rtc.comparison.improved)}
              {@const leakedHasIPv6 = v.suspectIPs.some((ip) => isIPv6Address(ip))}
              {@const guideHref = `${localePath('/guides/fix-webrtc-leak/', locale)}${webrtcGuideHash(v.reason)}`}
              {@const isPersistedLeak = Boolean(!rtc.busy && v.state === 'leaked' && rtc.comparison && rtc.comparison.previousVerdict === 'leaked')}
              <div class="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                {#if !rtc.busy && v.state === 'leaked'}
                  <a
                    href={guideHref}
                    onclick={() => trackEvent('guide-open', { from: 'webrtc', guide: 'fix-webrtc-leak', source: 'verdict' })}
                    class="font-medium text-(--link) hover:text-(--link-hover) hover:underline underline-offset-4 transition-colors"
                  >{rtc.m.webrtc.page.fixGuideCta}</a>
                  {#if leakedHasIPv6}
                    <span class="inline-flex flex-wrap items-center gap-1.5 text-(--text-muted)">
                      <span>{rtc.m.webrtc.page.ipv6LeakCrossHint}</span>
                      <a
                        href={localePath('/ipv6-leak-test/', locale)}
                        onclick={() => trackEvent('tool-open', { from: 'webrtc', to: 'ipv6', source: 'verdict' })}
                        class="inline-flex items-center gap-0.5 font-medium text-(--link) hover:text-(--link-hover) transition-colors"
                      >
                        <span>{rtc.m.webrtc.page.ipv6ToolLink}</span>
                        <Icon name="chevron-right" class="text-[10px]" />
                      </a>
                    </span>
                  {/if}
                {/if}
                {#if !rtc.busy && rtc.comparison && rtc.comparison.improved}
                  <a
                    href={localePath('/', locale)}
                    onclick={() => trackEvent('tool-open', { from: 'webrtc', to: 'home', source: 'improved' })}
                    class="inline-flex items-center gap-1 font-medium text-(--link) hover:text-(--link-hover) transition-colors"
                  >
                    <span>{rtc.m.common.returnHomeImproved}</span>
                    <Icon name="chevron-right" class="text-[9px]" />
                  </a>
                {/if}
              </div>
              {#if isPersistedLeak}
                <p class="mt-2.5 flex items-start gap-2 rounded-lg border border-amber-400/20 bg-amber-400/[0.06] px-2.5 py-2 text-xs text-(--text-secondary) leading-relaxed">
                  <Icon name="circle-info" class="text-[11px] mt-0.5 shrink-0" style="color:var(--warn)" />
                  <span>
                    {rtc.m.common.persistedLeakTip('WebRTC')}
                    <a
                      href={guideHref}
                      onclick={() => trackEvent('guide-open', { from: 'webrtc', guide: 'fix-webrtc-leak', source: 'persisted-hint' })}
                      class="ml-1.5 font-medium text-(--accent) hover:underline underline-offset-4 whitespace-nowrap"
                    >{rtc.m.common.persistedLeakGuideCta}</a>
                    <span class="mx-1.5 text-(--text-dim)" aria-hidden="true">·</span>
                    <button
                      type="button"
                      onclick={() => void rtc.handleCopyText('persisted-hint')}
                      class="font-medium text-(--text-primary) hover:text-(--text-strong) hover:underline underline-offset-4 whitespace-nowrap cursor-pointer"
                    >{rtc.m.common.persistedLeakCopyCta}</button>
                  </span>
                </p>
              {/if}
            {/if}
          {/snippet}
        </LeakDiagnosisHeader>

        <div class="columns" class:retesting={rtc.busy}>
          <LeakExitReadout {locale} exit={rtc.current.exit} pending={false} revealed={rtc.revealExit} onToggleReveal={rtc.toggleReveal} onCopyFeedback={showToast} />
          <WebrtcCandidateReadout
            {locale}
            current={rtc.current}
            comparison={rtc.comparison}
            suspectSet={rtc.suspectSet}
            publicInfoByIP={rtc.publicInfoByIP}
            localScopeByIP={rtc.localScopeByIP}
            removedAll={rtc.removedAll}
            leakedTitle={rtc.statusMap.leaked.title}
            revealExit={rtc.revealExit}
            busy={rtc.busy}
          />
        </div>
      </section>
      <div class="result-share-section" data-nosnippet>
        <ResultShareBar {locale} capturing={rtc.share.capturing} disabled={rtc.busy} onSaveImage={() => rtc.handleScreenshot('bar')} />
      </div>
    {:else}
      {@const isWaiting = rtc.ready && !rtc.busy}
      <section class="glass-card result-card" aria-label={isWaiting ? rtc.m.webrtc.page.waitingTitle : rtc.m.webrtc.page.testingTitle} data-nosnippet>
        <WebRTCFlowStage {locale} exit={rtc.pendingExit} verdictState="unknown" apiSupported={true} publicIPs={[]} suspectIPs={[]} localIPs={[]} mdnsHosts={[]} revealExit={rtc.revealExit} busy={!isWaiting} liveProgress={rtc.liveProgress} hasResult={false} />
        <div class="progress-track" class:is-active={!isWaiting} role="progressbar" aria-hidden={isWaiting} aria-label={rtc.m.webrtc.page.progressAria}><span></span></div>
        <LeakDiagnosisHeader
          mode={isWaiting ? 'waiting' : 'testing'}
          waitingTitle={rtc.m.webrtc.page.waitingTitle}
          waitingDesc={rtc.m.webrtc.page.waitingDesc}
          testingTitle={rtc.m.webrtc.page.testingTitle}
          testingDesc={rtc.m.webrtc.page.testingDesc}
          startLabel={rtc.m.common.startScan}
          onStart={() => rtc.run('manual')}
        />
        <div class="columns">
          <LeakExitReadout {locale} exit={rtc.pendingExit} pending={!isWaiting} waiting={isWaiting} revealed={rtc.revealExit} onToggleReveal={rtc.toggleReveal} onCopyFeedback={showToast} />
          <div class="reading">
            <p class="field"><Icon name="tower-broadcast" />WebRTC</p>
            {#if isWaiting}
              <p class="readout-placeholder">{rtc.m.common.idle}</p>
            {:else}
              <div class="mt-3 h-5 w-40 rounded bg-(--bg-hover)" aria-hidden="true"></div>
              <div class="mt-2 h-3 w-24 rounded bg-(--bg-hover-subtle)" aria-hidden="true"></div>
            {/if}
          </div>
        </div>
      </section>
    {/if}
    </div>

    <LeakSideStack
      comparisonId="webrtc-comparison-title"
      showComparison={Boolean(rtc.comparison)}
      comparisonHeading={rtc.busy ? rtc.m.common.lastComparison : rtc.m.common.vsLast}
      summary={rtc.comparison ? rtc.comparison.summary : null}
      previousVerdictTitle={rtc.comparison && rtc.comparison.previousVerdict ? rtc.statusMap[rtc.comparison.previousVerdict].title : ''}
      improved={Boolean(rtc.comparison && rtc.comparison.improved)}
      currentTitle={rtc.status.title}
      accentColor={rtc.status.color}
      previousScanSr={rtc.m.common.previousScanSr}
      changedToSr={rtc.m.common.changedToSr}
      infoId="webrtc-info-title"
      howItWorksTitle={rtc.m.common.howItWorks}
    >
      {#snippet changes()}
        {#if rtc.comparison}
          <div><dt>{rtc.m.webrtc.page.publicIPLabel}</dt><dd>{displayIPsInText(rtc.comparison.publicChange, rtc.revealExit)}</dd></div>
          <div><dt>{rtc.m.webrtc.page.localAddrLabel}</dt><dd>{displayIPsInText(rtc.comparison.localChange, rtc.revealExit)}</dd></div>
          <div><dt>{rtc.m.common.exitIP}</dt><dd>{displayIPsInText(rtc.comparison.exitChange, rtc.revealExit)}</dd></div>
        {/if}
      {/snippet}
      {#snippet rules()}
        <li>{rtc.m.webrtc.page.rules[0]}</li>
        <li>
          {rtc.m.webrtc.page.rules[1]}<strong>{rtc.statusMap.leaked.title}</strong>{rtc.m.common.seeMethodologyJoin}<a href={localePath('/about/#webrtc', locale)} class="text-(--link) hover:text-(--link-hover) underline decoration-(--link-underline) hover:decoration-(--link-hover) underline-offset-4 transition-colors">{rtc.m.common.fullCriteriaLink}</a>{rtc.m.common.fixGuideJoin}<a href={localePath('/guides/fix-webrtc-leak/', locale)} onclick={() => trackEvent('guide-open', { from: 'webrtc', guide: 'fix-webrtc-leak', source: 'methodology' })} class="text-(--link) hover:text-(--link-hover) underline decoration-(--link-underline) hover:decoration-(--link-hover) underline-offset-4 transition-colors">{rtc.m.webrtc.page.fixGuideLink}</a>
        </li>
        <li>
          {rtc.m.webrtc.page.rules[2]}<a href={localePath('/ipv6-leak-test/', locale)} onclick={() => trackEvent('tool-open', { from: 'webrtc', to: 'ipv6', source: 'note' })} class="text-(--link) hover:text-(--link-hover) underline decoration-(--link-underline) hover:decoration-(--link-hover) underline-offset-4 transition-colors">{rtc.m.webrtc.page.ipv6ToolLink}</a>
        </li>
      {/snippet}
    </LeakSideStack>
  </div>
</main>

<ReportToast bind:this={toast} />
<ShareImageModal {locale} preview={rtc.share.preview} onCopyText={() => rtc.handleCopyText('modal')} onClose={() => rtc.share.closePreview()} onFeedback={showToast} />
