<script lang="ts">
  import { onMount } from 'svelte';
  import { getLocaleConfig, getMessages, localePath, type Locale } from '../i18n';
  import { trackEvent } from '../lib/analytics';
  import { createIpCheckController, IpDevDemoDock, IpEvidenceGrid, IpLedgerCard } from '../features/ip-check';
  import Icon from './Icon.svelte';
  import AppHeader from './report/AppHeader.svelte';
  import ReportToast from './report/ReportToast.svelte';
  import ResultShareBar from './report/ResultShareBar.svelte';
  import ShareImageModal from './report/ShareImageModal.svelte';

  interface Props {
    locale?: Locale;
  }
  let { locale = 'zh-CN' }: Props = $props();

  let toast: ReturnType<typeof ReportToast> | undefined = $state();
  const ip = createIpCheckController({
    getLocale: () => locale,
    onFeedback: (msg, tone) => {
      if (toast) toast.show(msg, tone);
    },
  });

  let m = $derived(getMessages(locale));
  let ic = $derived(m.ipCheck);

  function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    void ip.runLookup(ip.inputValue, true);
  }

  onMount(() => ip.mount());
</script>

<svelte:window onkeydown={ip.handleWindowKeyDown} />

<AppHeader
  page="ip"
  {locale}
  isScanning={ip.loading}
  ready={ip.ready && Boolean(ip.profile)}
  onScreenshot={() => void ip.handleSaveShareImage('header')}
/>

<main class="ip-check-page relative z-10 flex-1 mx-auto w-full max-w-5xl px-4 sm:px-6 lg:px-8 pt-4 sm:pt-8 pb-12 sm:pb-16 min-w-0">
  <header class="mb-3.5 sm:mb-5">
    <h1 class="report-title">
      <span class="text-(--accent)">{ic.titleAccent}</span>{ic.titleRest}
    </h1>
    <p class="mt-1 sm:mt-2 text-xs sm:text-sm text-(--text-muted) leading-relaxed text-balance">
      {ic.subtitle}
    </p>
  </header>

  <form onsubmit={handleSubmit} class="mb-(--card-gap) w-full" novalidate data-nosnippet>
    <div
      class="flex items-center gap-1.5 rounded-xl border bg-(--bg-inset) p-1.5 pl-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition-colors {ip.inputError
        ? 'border-rose-400/55 focus-within:border-rose-400/80'
        : 'border-(--border-default) focus-within:border-(--accent-border-hover)'}"
    >
      <Icon name="crosshairs" class="text-xs text-(--text-dim) shrink-0 mr-1" />
      <input
        bind:this={ip.inputEl}
        bind:value={ip.inputValue}
        type="text"
        inputmode="url"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        placeholder={ic.inputPlaceholder}
        aria-label={ic.inputAria}
        aria-invalid={ip.inputError ? 'true' : undefined}
        onfocus={() => (ip.inputFocused = true)}
        onblur={() => (ip.inputFocused = false)}
        oninput={() => {
          if (ip.inputError) ip.inputError = '';
        }}
        class="w-full min-w-0 bg-transparent py-1.5 text-sm text-(--text-strong) placeholder:text-(--text-dim) font-mono focus:outline-none"
      />
      {#if !ip.inputValue && !ip.inputFocused}
        <kbd
          aria-hidden="true"
          class="hidden sm:inline-flex items-center justify-center px-1.5 py-0.5 rounded border border-(--border-default) bg-(--bg-hover-subtle) font-mono text-[11px] text-(--text-dim) select-none shrink-0"
        >/</kbd>
      {/if}
      {#if ip.inputValue}
        <button
          type="button"
          onclick={() => {
            ip.inputValue = '';
            ip.inputError = '';
            if (ip.inputEl) ip.inputEl.focus();
          }}
          class="inline-flex items-center justify-center size-8 rounded-lg text-(--text-muted) hover:text-(--text-strong) hover:bg-(--bg-hover-subtle) transition-colors cursor-pointer shrink-0"
          aria-label={ic.clearInputAria}
          title={ic.clearInputAria}
        >
          <Icon name="xmark" class="text-xs" />
        </button>
      {/if}
      <button
        type="submit"
        disabled={ip.loading}
        class="btn-accent-solid shrink-0"
      >
        {#if ip.loading}
          <Icon name="spinner" class="text-xs motion-safe:animate-spin" />
        {/if}
        <span>{ip.loading ? ic.checkingLabel : ic.submitLabel}</span>
      </button>
    </div>
    {#if ip.inputError}
      <p role="alert" class="mt-2 px-1 text-xs text-(--leak)">{ip.inputError}</p>
    {/if}
  </form>

  <IpLedgerCard
    {locale}
    profile={ip.profile}
    ledger={ip.ledger}
    loading={ip.loading}
    infoNotice={ip.infoNotice}
    hasDualSelf={ip.hasDualSelf}
    revealIP={ip.revealIP}
    copiedIP={ip.copiedIP}
    onSelectSelfStack={ip.handleSelectSelfStack}
    onBackToSelf={ip.handleBackToSelf}
    onCopyIP={() => void ip.handleCopyIP()}
  />

  {#if ip.profile && ip.ledger && ip.repAudit}
    <IpEvidenceGrid
      {locale}
      profile={ip.profile}
      ledger={ip.ledger}
      repAudit={ip.repAudit}
      routingRows={ip.routingRows}
      coordText={ip.coordText}
      localTimeText={ip.localTimeText}
      loading={ip.loading}
      recentProfiles={ip.recentProfiles}
      revealIP={ip.revealIP}
      onSelectRecent={ip.handleSelectRecent}
      onClearRecent={ip.clearRecent}
    />

    <div class="result-share-section" data-nosnippet>
      <ResultShareBar
        {locale}
        capturing={ip.share.capturing}
        disabled={ip.loading}
        onSaveImage={() => void ip.handleSaveShareImage('bar')}
      />
    </div>
  {/if}

  <aside class="glass-card ip-info-card mt-(--card-gap)" aria-labelledby="ip-info-title">
    <p class="ip-info-heading" id="ip-info-title">
      <Icon name="circle-info" />
      <span>{m.common.howItWorks}</span>
    </p>
    <ul class="ip-rule-note">
      <li>{ic.rules[0]}</li>
      <li>{ic.rules[1]}</li>
      <li>
        {ic.rules[2]}<a href={localePath('/about/', locale)} class="text-(--link) hover:text-(--link-hover) underline decoration-(--link-underline) hover:decoration-(--link-hover) underline-offset-4 transition-colors">{m.common.fullCriteriaLink}</a>{getLocaleConfig(locale).listSeparator}<a href={localePath('/guides/datacenter-vs-residential-ip/', locale)} onclick={() => trackEvent('guide-open', { from: 'ip', guide: 'datacenter-vs-residential-ip', source: 'methodology' })} class="text-(--link) hover:text-(--link-hover) underline decoration-(--link-underline) hover:decoration-(--link-hover) underline-offset-4 transition-colors">{ic.notes.guideDc}</a>{m.common.andJoin}<a href={localePath('/guides/dnsbl-ip-blacklist-check-explained/', locale)} onclick={() => trackEvent('guide-open', { from: 'ip', guide: 'dnsbl-ip-blacklist-check-explained', source: 'methodology' })} class="text-(--link) hover:text-(--link-hover) underline decoration-(--link-underline) hover:decoration-(--link-hover) underline-offset-4 transition-colors">{ic.notes.guideBlacklist}</a>
      </li>
    </ul>
  </aside>
</main>

<ShareImageModal
  preview={ip.share.preview}
  {locale}
  switching={ip.share.switchingLayout}
  onSwitchLayout={ip.handleSwitchShareLayout}
  onClose={() => ip.share.closePreview()}
  onFeedback={(msg, tone) => {
    if (toast) toast.show(msg, tone);
  }}
/>

<ReportToast bind:this={toast} />

{#if import.meta.env.DEV && ip.devDemoMod}
  <IpDevDemoDock
    {locale}
    devDemoMod={ip.devDemoMod}
    devDemoId={ip.devDemoId}
    open={ip.devDockOpen}
    profile={ip.profile}
    loading={ip.loading}
    onApplyPreset={(id, animate, asSelf) => void ip.applyDevPreset(id, animate, asSelf)}
    onToggleSelf={ip.toggleDevSelf}
    onPreviewCard={() => void ip.handleDevPreviewShareImage()}
    onSetOpen={(next) => (ip.devDockOpen = next)}
  />
{/if}
