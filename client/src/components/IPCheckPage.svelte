<script lang="ts">
  import { onMount } from 'svelte';
  import { getMessages, localePath, type Locale } from '../i18n';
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

<main class="ip-check-page relative z-10 flex-1 mx-auto w-full max-w-5xl px-4 sm:px-6 lg:px-8 pt-5 sm:pt-10 pb-12 sm:pb-16 min-w-0">
  <header class="mb-3.5 sm:mb-5">
    <h1 class="text-xl sm:text-3xl font-bold tracking-[-0.02em] leading-snug text-white">
      <span class="text-(--radar-400)">{ic.titleAccent}</span>{ic.titleRest}
    </h1>
    <p class="mt-1 sm:mt-2 text-xs sm:text-sm text-(--slate-400) leading-relaxed text-balance">
      {ic.subtitle}
    </p>
  </header>

  <form onsubmit={handleSubmit} class="mb-4 sm:mb-5 w-full" novalidate data-nosnippet>
    <div
      class="flex items-center gap-1.5 rounded-xl border bg-slate-950/80 p-1.5 pl-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition-colors {ip.inputError
        ? 'border-rose-400/55 focus-within:border-rose-400/80'
        : 'border-white/10 focus-within:border-emerald-400/45'}"
    >
      <Icon name="crosshairs" class="text-xs text-(--slate-500) shrink-0 mr-1" />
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
        class="w-full min-w-0 bg-transparent py-1.5 text-sm text-white placeholder:text-(--slate-500) font-mono focus:outline-none"
      />
      {#if !ip.inputValue && !ip.inputFocused}
        <kbd
          aria-hidden="true"
          class="hidden sm:inline-flex items-center justify-center px-1.5 py-0.5 rounded border border-white/10 bg-white/[0.03] font-mono text-[11px] text-(--slate-500) select-none shrink-0"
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
          class="inline-flex items-center justify-center size-8 rounded-lg text-(--slate-400) hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
          aria-label={ic.clearInputAria}
          title={ic.clearInputAria}
        >
          <Icon name="xmark" class="text-xs" />
        </button>
      {/if}
      <button
        type="submit"
        disabled={ip.loading}
        class="inline-flex items-center justify-center gap-1.5 min-h-9 px-4 rounded-lg bg-(--radar-500) hover:bg-(--radar-400) text-slate-950 font-semibold text-sm transition-[background-color,transform] duration-150 active:scale-[0.97] cursor-pointer shrink-0 disabled:opacity-55 disabled:cursor-not-allowed"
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

    <div class="mt-6 flex flex-col items-center gap-3.5" data-nosnippet>
      <ResultShareBar
        {locale}
        capturing={ip.share.capturing}
        disabled={ip.loading}
        onSaveImage={() => void ip.handleSaveShareImage('bar')}
      />
      <p class="text-center text-xs leading-relaxed text-(--slate-400)">
        <span>{ic.fullCheckLead}</span>
        <a
          href={localePath('/', locale)}
          onclick={() => trackEvent('tool-open', { from: 'ip', to: 'home', source: 'cta' })}
          class="ml-1 inline-flex items-center gap-0.5 font-medium text-(--slate-200) hover:text-(--radar-400) transition-colors whitespace-nowrap"
        >
          <span>{ic.fullCheckCta}</span>
          <Icon name="chevron-right" class="text-[9px] text-(--slate-500)" />
        </a>
      </p>
    </div>
  {/if}

  <p class="mt-8 pt-4 border-t border-white/[0.06] text-center text-xs leading-relaxed text-(--slate-400)">
    <span>{m.common.ipGuidesLead}</span>
    <a href={localePath('/about/', locale)} class="ml-1 text-(--radar-400) hover:underline underline-offset-4">{m.common.fullCriteriaLink}</a>
    <span class="mx-1.5 text-(--slate-600)" aria-hidden="true">·</span>
    <a
      href={localePath('/guides/datacenter-vs-residential-ip/', locale)}
      onclick={() => trackEvent('guide-open', { from: 'ip', guide: 'datacenter-vs-residential-ip', source: 'methodology' })}
      class="text-(--radar-400) hover:underline underline-offset-4"
    >{m.common.ipGuideDcLink}</a>
    <span class="mx-1.5 text-(--slate-600)" aria-hidden="true">·</span>
    <a
      href={localePath('/guides/dnsbl-ip-blacklist-check-explained/', locale)}
      onclick={() => trackEvent('guide-open', { from: 'ip', guide: 'dnsbl-ip-blacklist-check-explained', source: 'methodology' })}
      class="text-(--radar-400) hover:underline underline-offset-4"
    >{m.common.ipGuideDnsblLink}</a>
  </p>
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
