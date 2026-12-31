<script lang="ts">
  import { getLocaleConfig, localePath, type Locale } from '../i18n';
  import { trackEvent } from '../lib/analytics';
  import { isRetestShortcut } from '../lib/safeBrowser';
  import { createDnsController, DnsResolverReadout } from '../features/dns';
  import Icon from './Icon.svelte';
  import AppHeader from './report/AppHeader.svelte';
  import DNSFlowStage from './report/DNSFlowStage.svelte';
  import InAppWebviewNotice from './report/InAppWebviewNotice.svelte';
  import LeakDiagnosisHeader from './report/LeakDiagnosisHeader.svelte';
  import LeakExitReadout from './report/LeakExitReadout.svelte';
  import LeakSideStack from './report/LeakSideStack.svelte';
  import ReportToast from './report/ReportToast.svelte';
  import ResultShareBar from './report/ResultShareBar.svelte';
  import ShareImageModal from './report/ShareImageModal.svelte';

  interface Props { locale?: Locale; }
  let { locale = 'zh-CN' }: Props = $props();

  let toast: ReturnType<typeof ReportToast> | undefined = $state();
  const showToast = (msg: string, tone: 'ok' | 'error' = 'ok') => toast?.show(msg, tone);
  const dns = createDnsController({ getLocale: () => locale, showToast });
</script>

<svelte:window
  onkeydown={(e) => {
    if (isRetestShortcut(e, !dns.busy && dns.ready && dns.share.preview === null)) {
      e.preventDefault();
      void dns.run('retest');
    }
  }}
/>

<AppHeader
  page="dns"
  {locale}
  onCopyText={dns.handleCopyText}
  onScreenshot={dns.handleScreenshot}
  isScanning={!dns.ready || dns.busy}
  ready={Boolean(dns.current)}
/>

<main class="report-main flex-1 min-w-0">
  <header class="mb-4 sm:mb-6">
    <h1 class="report-title"><span class="text-(--accent)">{dns.m.dns.titleAccent}</span>{dns.m.dns.titleRest}</h1>
  </header>

  <div role="status" class="sr-only" data-nosnippet>
    {dns.busy ? (dns.current ? dns.m.dns.page.srRetesting : dns.m.dns.page.srTesting) : dns.error ? dns.error.title : dns.current ? dns.status.title : ''}
  </div>

  {#if dns.inAppWebview && !dns.busy && ((dns.current && (dns.verdictState === 'suspected' || dns.verdictState === 'unobserved' || dns.verdictState === 'unknown')) || Boolean(dns.error))}
    <InAppWebviewNotice {locale} app={dns.inAppWebview} page="dns" onFeedback={showToast} class="mb-(--card-gap)" />
  {/if}

  <div class="diagnostic-layout is-dns">
    <div class="diagnostic-primary">
    {#if dns.current}
      <section class="glass-card result-card" aria-label={dns.m.dns.page.resultAria} data-nosnippet>
        {#if dns.error}
          <div class="result-notice">
            <Icon name="circle-info" />
            <span>{dns.failure === 'empty' ? dns.m.dns.failures.noticeEmpty : dns.m.dns.failures.noticeOther(dns.error.note)}</span>
          </div>
        {/if}

        <DNSFlowStage
          {locale}
          exit={dns.current.exit}
          verdictState={dns.verdictState}
          providers={dns.flowProviders}
          resolverCount={dns.current.resolvers.length}
          revealExit={dns.revealExit}
          busy={dns.busy}
          liveProgress={dns.liveProgress}
          hasResult={true}
          ecsLeakSubnet={dns.ecsLeakSubnet}
        />
        <div class="progress-track" class:is-active={dns.busy} role="progressbar" aria-hidden={!dns.busy} aria-label={dns.m.dns.page.retestProgressAria}><span></span></div>

        <LeakDiagnosisHeader
          mode="result"
          cardLabel={dns.busy ? dns.m.common.retestingPrevious : dns.error ? dns.m.common.previousResult : dns.m.common.thisScan}
          statusTitle={dns.status.title}
          verdictColor={dns.status.color}
          verdictSoft={dns.status.soft}
          busy={dns.busy}
          note={dns.note}
          rescanLabel={dns.m.common.rescan}
          rescanTitle={dns.m.nav.rescan}
          onRescan={() => dns.run('retest')}
          mobileCompare={dns.comparison && !dns.error ? {
            label: dns.busy ? dns.m.common.lastComparison : dns.m.common.vsLast,
            summary: dns.comparison.summary,
            previousTitle: dns.comparison.previousVerdict ? dns.statusMap[dns.comparison.previousVerdict].title : undefined,
            improved: dns.comparison.improved,
            currentTitle: dns.status.title,
            changeText: dns.comparison.exitChange || dns.m.dns.page.providerUnchanged,
          } : null}
        >
          {#snippet actions()}
            {#if (!dns.busy && dns.verdictState === 'suspected') || (!dns.busy && dns.comparison && dns.comparison.improved)}
              {@const guideHref = `${localePath('/guides/fix-dns-leak/', locale)}${dns.mixedPublicAndIsp ? '#mixed-dns' : ''}`}
              {@const isPersistedLeak = Boolean(!dns.busy && !dns.error && dns.verdictState === 'suspected' && dns.comparison && dns.comparison.previousVerdict === 'suspected')}
              <div class="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                {#if !dns.busy && dns.verdictState === 'suspected'}
                  <a
                    href={guideHref}
                    onclick={() => trackEvent('guide-open', { from: 'dns', guide: 'fix-dns-leak', source: 'verdict' })}
                    class="font-medium text-(--link) hover:text-(--link-hover) hover:underline underline-offset-4 transition-colors"
                  >{dns.m.dns.page.fixGuideCta}</a>
                  <button
                    type="button"
                    onclick={() => void dns.handleCopyAiPrompt('verdict')}
                    class="inline-flex items-center gap-1.5 font-medium text-(--text-primary) hover:text-(--text-strong) hover:underline underline-offset-4 transition-colors cursor-pointer"
                  >
                    <Icon name="copy" class="text-[11px] text-(--text-muted)" />
                    <span>{dns.m.dns.page.copyAiPromptCta}</span>
                  </button>
                {/if}
                {#if !dns.busy && dns.comparison && dns.comparison.improved}
                  <a
                    href={localePath('/', locale)}
                    onclick={() => trackEvent('tool-open', { from: 'dns', to: 'home', source: 'improved' })}
                    class="inline-flex items-center gap-1 font-medium text-(--link) hover:text-(--link-hover) transition-colors"
                  >
                    <span>{dns.m.common.returnHomeImproved}</span>
                    <Icon name="chevron-right" class="text-[9px]" />
                  </a>
                {/if}
              </div>
              {#if isPersistedLeak}
                <p class="mt-2.5 flex items-start gap-2 rounded-lg border border-amber-400/20 bg-amber-400/[0.06] px-2.5 py-2 text-xs text-(--text-secondary) leading-relaxed">
                  <Icon name="circle-info" class="text-[11px] mt-0.5 shrink-0" style="color:var(--warn)" />
                  <span>
                    {dns.m.common.persistedLeakTip('DNS')}
                    <a
                      href={guideHref}
                      onclick={() => trackEvent('guide-open', { from: 'dns', guide: 'fix-dns-leak', source: 'persisted-hint' })}
                      class="ml-1.5 font-medium text-(--accent) hover:underline underline-offset-4 whitespace-nowrap"
                    >{dns.m.common.persistedLeakGuideCta}</a>
                    <span class="mx-1.5 text-(--text-dim)" aria-hidden="true">·</span>
                    <button
                      type="button"
                      onclick={() => void dns.handleCopyText('persisted-hint')}
                      class="font-medium text-(--text-primary) hover:text-(--text-strong) hover:underline underline-offset-4 whitespace-nowrap cursor-pointer"
                    >{dns.m.common.persistedLeakCopyCta}</button>
                  </span>
                </p>
              {/if}
            {/if}
          {/snippet}
        </LeakDiagnosisHeader>

        <div class="columns" class:retesting={dns.busy}>
          <LeakExitReadout {locale} exit={dns.current.exit} pending={false} revealed={dns.revealExit} onToggleReveal={dns.toggleReveal} onCopyFeedback={showToast} />
          <DnsResolverReadout
            {locale}
            current={dns.current}
            providers={dns.providers}
            comparison={dns.comparison}
            suspectedTitle={dns.statusMap.suspected.title}
            revealExit={dns.revealExit}
            busy={dns.busy}
            hasError={Boolean(dns.error)}
          />
        </div>
      </section>
      <div class="result-share-section" data-nosnippet>
        <ResultShareBar {locale} capturing={dns.share.capturing} disabled={dns.busy} onSaveImage={() => dns.handleScreenshot('bar')} />
      </div>
    {:else if dns.error}
      <section class="glass-card result-card" aria-label={dns.error.title} data-nosnippet>
        <div class="failure-card">
          <p class="verdict-title">{dns.error.title}</p>
          <p class="diagnosis-note">{dns.error.note}</p>
          <button type="button" onclick={() => dns.run('retest')} class="btn-accent-soft mt-3">{dns.m.common.rescan}</button>
        </div>
      </section>
    {:else}
      {@const isWaiting = dns.ready && !dns.busy}
      <section class="glass-card result-card" aria-label={isWaiting ? dns.m.dns.page.waitingTitle : dns.m.dns.page.testingTitle} data-nosnippet>
        <DNSFlowStage {locale} exit={dns.pendingExit} verdictState="unknown" providers={[]} resolverCount={0} revealExit={dns.revealExit} busy={!isWaiting} liveProgress={dns.liveProgress} hasResult={false} />
        <div class="progress-track" class:is-active={!isWaiting} role="progressbar" aria-hidden={isWaiting} aria-label={dns.m.dns.page.progressAria}><span></span></div>
        <LeakDiagnosisHeader
          mode={isWaiting ? 'waiting' : 'testing'}
          waitingTitle={dns.m.dns.page.waitingTitle}
          waitingDesc={dns.m.dns.page.waitingDesc}
          testingTitle={dns.m.dns.page.testingTitle}
          testingDesc={dns.m.dns.page.testingDesc}
          startLabel={dns.m.common.startScan}
          onStart={() => dns.run('manual')}
        />
        <div class="columns">
          <LeakExitReadout {locale} exit={dns.pendingExit} pending={!isWaiting} waiting={isWaiting} revealed={dns.revealExit} onToggleReveal={dns.toggleReveal} onCopyFeedback={showToast} />
          <div class="reading">
            <p class="field"><Icon name="diagram-project" />DNS</p>
            {#if isWaiting}
              <p class="readout-placeholder">{dns.m.common.idle}</p>
            {:else if dns.liveProviders.length > 0}
              <p class="mt-2 text-xs font-mono text-(--text-muted)">{dns.m.dns.page.liveDiscovered(dns.liveProgress ? dns.liveProgress.resolvers.length : dns.liveProviders.length)}</p>
              <ul class="network-list">
                {#each dns.liveProviders.slice(0, 4) as item (`${item.name}|${item.region}`)}
                  <li class="network-row"><div class="network-identity"><span class="network-name">{item.name}</span>{#if item.region}<span class="region">{item.region}</span>{/if}</div></li>
                {/each}
              </ul>
            {:else}
              <div class="mt-3 h-5 w-36 rounded bg-(--bg-hover)" aria-hidden="true"></div>
              <div class="mt-2 h-3 w-21 rounded bg-(--bg-hover-subtle)" aria-hidden="true"></div>
            {/if}
          </div>
        </div>
      </section>
    {/if}
    </div>

    <LeakSideStack
      comparisonId="dns-comparison-title"
      showComparison={Boolean(dns.comparison && !dns.error)}
      comparisonHeading={dns.busy ? dns.m.common.lastComparison : dns.m.common.vsLast}
      summary={dns.comparison ? dns.comparison.summary : null}
      previousVerdictTitle={dns.comparison && dns.comparison.previousVerdict ? dns.statusMap[dns.comparison.previousVerdict].title : ''}
      improved={Boolean(dns.comparison && dns.comparison.improved)}
      currentTitle={dns.status.title}
      accentColor={dns.status.color}
      previousScanSr={dns.m.common.previousScanSr}
      changedToSr={dns.m.common.changedToSr}
      infoId="dns-info-title"
      howItWorksTitle={dns.m.common.howItWorks}
    >
      {#snippet changes()}
        {#if dns.comparison}
          <div><dt>DNS</dt><dd>
            {#each dns.comparison.dnsChanges as { prefix = '', removed = [], text = '' }}
              <p>{prefix}{#each removed as { name, region }, index}{index > 0 ? getLocaleConfig(locale).listSeparator : ''}{#if region}{name}{region.startsWith(' ') ? ' ' : ''}<s>{region.trim()}</s>{:else}<s>{name}</s>{/if}{/each}{text}</p>
            {:else}
              {dns.m.dns.page.providerUnchanged}
            {/each}
          </dd></div>
          <div><dt>{dns.m.common.exitIP}</dt><dd>{dns.comparison.exitChange || dns.m.common.unchanged}</dd></div>
        {/if}
      {/snippet}
      {#snippet rules()}
        <li>{dns.m.dns.page.rules[0]}</li>
        <li>{dns.m.dns.page.rules[1]}<strong>{dns.statusMap.suspected.title}</strong></li>
        <li>
          {dns.m.dns.page.rules[2]}<strong>{dns.statusMap.clear.title}</strong>{dns.m.common.seeMethodologyJoin}<a href={localePath('/about/#dns', locale)} class="text-(--link) hover:text-(--link-hover) underline decoration-(--link-underline) hover:decoration-(--link-hover) underline-offset-4 transition-colors">{dns.m.common.fullCriteriaLink}</a>{dns.m.common.fixGuideJoin}<a href={localePath('/guides/fix-dns-leak/', locale)} onclick={() => trackEvent('guide-open', { from: 'dns', guide: 'fix-dns-leak', source: 'methodology' })} class="text-(--link) hover:text-(--link-hover) underline decoration-(--link-underline) hover:decoration-(--link-hover) underline-offset-4 transition-colors">{dns.m.dns.page.fixGuideLink}</a>
        </li>
      {/snippet}
    </LeakSideStack>
  </div>
</main>

<ReportToast bind:this={toast} />
<ShareImageModal {locale} preview={dns.share.preview} onCopyText={() => dns.handleCopyText('modal')} onClose={() => dns.share.closePreview()} onFeedback={showToast} />
