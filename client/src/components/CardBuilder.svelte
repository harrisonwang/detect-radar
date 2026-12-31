<script lang="ts">
  import { untrack } from 'svelte';
  import { LOCALE_CONFIGS, SUPPORTED_LOCALES, apiLang, getMessages, localePath, type Locale } from '../i18n';
  import { API_BASE } from '../lib/api';
  import { trackEvent } from '../lib/analytics';
  import { writeClipboardText } from '../lib/shareSummaryFormat';
  import Icon from './Icon.svelte';

  interface Props {
    locale?: Locale;
  }

  let { locale = 'zh-CN' }: Props = $props();
  let m = $derived(getMessages(locale).seo.card);
  let common = $derived(getMessages(locale).common);

  type CardTheme = 'dark' | 'light';
  type CardStyle = 'card' | 'compact';
  type SnippetTab = 'markdown' | 'bbcode' | 'html' | 'url';

  const SITE_ORIGIN = 'https://detectradar.com';

  let theme = $state<CardTheme>('dark');
  let style = $state<CardStyle>('card');
  let cardLocale = $state<Locale>(locale);
  let cardLang = $derived(apiLang(cardLocale));
  let mask = $state(false);
  let showRadar = $state(true);
  let showMtu = $state(true);
  let activeTab = $state<SnippetTab>('markdown');
  let copyState = $state<'idle' | 'copied' | 'failed'>('idle');
  let previewNonce = $state(0);
  let imgState = $state<'loading' | 'loaded' | 'error'>('loading');
  let imgEl = $state<HTMLImageElement | null>(null);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

  let styleCardShort = $derived(m.styleCard.split('·')[0].trim());
  let styleCompactShort = $derived(m.styleCompact.split('·')[0].trim());

  let queryString = $derived.by(() => {
    const params = new URLSearchParams();
    params.set('lang', cardLang);
    if (theme !== 'dark') params.set('theme', theme);
    if (style !== 'card') params.set('style', style);
    if (mask) params.set('mask', '1');
    if (!showRadar) params.set('radar', '0');
    if (!showMtu) params.set('mtu', '0');
    return params.toString();
  });

  let svgPublicUrl = $derived(`${SITE_ORIGIN}/api/v1/card.svg?${queryString}`);
  let previewSrc = $derived(`${API_BASE}/card.svg?${queryString}${previewNonce > 0 ? `&_=${previewNonce}` : ''}`);
  let landingUrl = $derived(`${SITE_ORIGIN}${localePath('/', cardLocale)}`);
  let altText = $derived(getMessages(cardLocale).seo.card.altText);

  $effect(() => {
    void previewSrc;
    const el = untrack(() => imgEl);
    if (el && el.complete && el.naturalWidth > 0) {
      imgState = 'loaded';
    } else if (el && el.complete && el.naturalWidth === 0) {
      imgState = 'error';
    } else {
      imgState = 'loading';
    }
  });

  let snippet = $derived.by(() => {
    switch (activeTab) {
      case 'markdown':
        return `[![${altText}](${svgPublicUrl})](${landingUrl})`;
      case 'bbcode':
        return `[url=${landingUrl}][img]${svgPublicUrl}[/img][/url]`;
      case 'html':
        return `<a href="${landingUrl}" target="_blank" rel="noopener noreferrer"><img src="${svgPublicUrl}" alt="${altText}" width="460" height="${style === 'compact' ? 92 : 184}" /></a>`;
      case 'url':
        return svgPublicUrl;
    }
  });

  function segBtnClass(active: boolean): string {
    return active
      ? 'px-2.5 py-1 rounded-md text-xs font-medium text-(--text-strong) bg-(--bg-surface-strong) shadow-sm ring-1 ring-(--border-default) transition-colors cursor-pointer whitespace-nowrap'
      : 'px-2.5 py-1 rounded-md text-xs font-medium text-(--text-muted) hover:text-(--text-primary) transition-colors cursor-pointer whitespace-nowrap';
  }

  function toggleChipClass(active: boolean): string {
    return active
      ? 'inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-(--accent-border) bg-(--accent-soft) text-xs font-medium text-(--accent) transition-colors cursor-pointer whitespace-nowrap'
      : 'inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-(--border-subtle) bg-(--bg-inset) text-xs text-(--text-muted) hover:text-(--text-primary) hover:border-(--border-strong) transition-colors cursor-pointer whitespace-nowrap';
  }

  function tabBtnClass(active: boolean): string {
    return active
      ? 'px-2.5 py-1 rounded-md text-xs font-mono text-(--text-strong) bg-(--bg-surface-strong) ring-1 ring-(--border-default) transition-colors cursor-pointer whitespace-nowrap'
      : 'px-2.5 py-1 rounded-md text-xs font-mono text-(--text-muted) hover:text-(--text-primary) transition-colors cursor-pointer whitespace-nowrap';
  }

  async function handleCopy() {
    const ok = await writeClipboardText(snippet);
    copyState = ok ? 'copied' : 'failed';
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      copyState = 'idle';
    }, 1800);
    if (ok) {
      trackEvent('card-copy', {
        format: activeTab,
        theme,
        style,
        mask,
        card_lang: cardLang,
      });
    }
  }

  function refreshPreview() {
    imgState = 'loading';
    previewNonce += 1;
  }
</script>

<section class="glass-card rounded-xl overflow-hidden" data-nosnippet>
  <div
    class="relative flex items-center justify-center px-5 pt-11 pb-8 sm:px-8 sm:pt-12 sm:pb-10 min-h-[15.5rem] sm:min-h-[17rem] transition-colors"
    style:background={theme === 'light'
      ? 'linear-gradient(180deg, #e2e8f0 0%, #cbd5e1 100%)'
      : 'linear-gradient(180deg, rgba(2, 6, 23, 0.52) 0%, rgba(2, 6, 23, 0.86) 100%)'}
  >
    <div class="absolute top-3 inset-x-4 sm:inset-x-5 flex items-center justify-between gap-3">
      <span
        class="text-[11px] font-mono tnum {theme === 'light' ? /* code-guard: allow-theme-static */ 'text-slate-600' : 'text-(--text-muted)'}"
      >
        {style === 'compact' ? '460 × 92' : '460 × 184'} · SVG
      </span>
      <button
        type="button"
        onclick={refreshPreview}
        title={m.refreshPreview}
        aria-label={m.refreshPreview}
        class="inline-flex items-center justify-center w-7 h-7 rounded-md transition-colors cursor-pointer {theme === 'light'
          ? /* code-guard: allow-theme-static */ 'text-slate-600 hover:text-slate-900 hover:bg-slate-900/10'
          : 'text-(--text-muted) hover:text-(--text-strong) hover:bg-(--bg-hover-subtle)'}"
      >
        <Icon name="rotate-right" class={`text-[11px]${imgState === 'loading' ? ' motion-safe:animate-spin' : ''}`} />
      </button>
    </div>

    {#if imgState === 'error'}
      <div class="text-center space-y-2.5 py-4">
        <p class="text-xs {theme === 'light' ? /* code-guard: allow-theme-static */ 'text-slate-700' : 'text-(--text-secondary)'}">{m.previewError}</p>
        <button
          type="button"
          onclick={refreshPreview}
          class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-(--accent-border) bg-(--accent-soft) text-xs font-medium text-(--accent) hover:bg-(--accent-soft-hover) transition-colors cursor-pointer"
        >
          <Icon name="rotate-right" class="text-[11px]" />
          <span>{m.previewRetry}</span>
        </button>
      </div>
    {:else}
      <img
        bind:this={imgEl}
        src={previewSrc}
        alt={m.altText}
        width="460"
        height={style === 'compact' ? 92 : 184}
        onload={() => (imgState = 'loaded')}
        onerror={() => (imgState = 'error')}
        class="max-w-full h-auto block rounded-[14px] shadow-[0_18px_42px_-12px_rgba(2,6,23,0.75)] transition-opacity duration-150 {imgState === 'loading' ? 'opacity-40' : 'opacity-100'}"
        loading="eager"
        decoding="async"
      />
      {#if imgState === 'loading'}
        <span class="pointer-events-none absolute inline-flex items-center gap-2 rounded-lg border border-(--border-default) bg-(--bg-inset) px-3 py-1.5 text-xs font-mono text-(--text-secondary)">
          <Icon name="spinner" class="text-xs text-(--accent) motion-safe:animate-spin" />
          <span>{m.previewLoading}</span>
        </span>
      {/if}
    {/if}
  </div>

  <div class="px-4 sm:px-6 py-3.5 border-t border-(--border-subtle) bg-(--bg-surface-muted) flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
    <div class="flex flex-wrap items-center gap-2">
      <div
        role="group"
        aria-label={m.themeLabel}
        class="inline-flex items-center gap-0.5 rounded-lg bg-(--bg-inset) p-1 border border-(--border-subtle)"
      >
        <button type="button" aria-pressed={theme === 'dark'} onclick={() => (theme = 'dark')} class={segBtnClass(theme === 'dark')}>
          {m.themeDark}
        </button>
        <button type="button" aria-pressed={theme === 'light'} onclick={() => (theme = 'light')} class={segBtnClass(theme === 'light')}>
          {m.themeLight}
        </button>
      </div>

      <div
        role="group"
        aria-label={m.styleLabel}
        class="inline-flex items-center gap-0.5 rounded-lg bg-(--bg-inset) p-1 border border-(--border-subtle)"
      >
        <button type="button" aria-pressed={style === 'card'} onclick={() => (style = 'card')} class={segBtnClass(style === 'card')}>
          {styleCardShort}
        </button>
        <button type="button" aria-pressed={style === 'compact'} onclick={() => (style = 'compact')} class={segBtnClass(style === 'compact')}>
          {styleCompactShort}
        </button>
      </div>

      <label class="inline-flex items-center">
        <span class="sr-only">{m.langLabel}</span>
        <select
          bind:value={cardLocale}
          aria-label={m.langLabel}
          class="h-8 rounded-lg border border-(--border-subtle) bg-(--bg-inset) px-2.5 pr-7 text-xs font-medium text-(--text-primary) hover:border-(--border-strong) focus:outline-none focus:border-(--accent-border-hover) transition-colors cursor-pointer"
        >
          {#each SUPPORTED_LOCALES as code}
            <option value={code} class="bg-(--bg-elevated) text-(--text-strong)">{LOCALE_CONFIGS[code].nativeLabel}</option>
          {/each}
        </select>
      </label>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <button
        type="button"
        role="switch"
        aria-checked={mask}
        onclick={() => (mask = !mask)}
        class={toggleChipClass(mask)}
      >
        <span>{m.maskHidden}</span>
      </button>
      <button
        type="button"
        role="switch"
        aria-checked={showRadar}
        onclick={() => (showRadar = !showRadar)}
        class={toggleChipClass(showRadar)}
      >
        <span>{m.fieldRadar}</span>
      </button>
      <button
        type="button"
        role="switch"
        aria-checked={showMtu}
        onclick={() => (showMtu = !showMtu)}
        class={toggleChipClass(showMtu)}
      >
        <span>{m.fieldMtu}</span>
      </button>
    </div>
  </div>

  <div class="px-4 sm:px-6 py-4 border-t border-(--border-subtle) bg-(--bg-surface-muted) space-y-3">
    <div class="flex flex-wrap items-center justify-between gap-2.5">
      <div
        class="inline-flex items-center gap-0.5 rounded-lg bg-(--bg-inset) p-1 border border-(--border-subtle) max-w-full overflow-x-auto"
        role="tablist"
        aria-label={m.embedLabel}
      >
        {#each [
          ['markdown', m.tabMarkdown],
          ['bbcode', m.tabBBCode],
          ['html', m.tabHtml],
          ['url', m.tabUrl],
        ] as [id, label]}
          <button
            type="button"
            id={`card-tab-${id}`}
            role="tab"
            aria-selected={activeTab === id}
            aria-controls="card-embed-panel"
            onclick={() => (activeTab = id as SnippetTab)}
            class={tabBtnClass(activeTab === id)}
          >
            {label}
          </button>
        {/each}
      </div>

      <button
        type="button"
        onclick={handleCopy}
        class="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer shrink-0 {copyState === 'copied'
          ? 'bg-(--accent-soft-hover) text-(--accent) border border-(--accent-border-hover)'
          : copyState === 'failed'
            ? 'bg-rose-500/15 text-(--leak) border border-rose-500/40'
            : 'bg-(--accent) text-(--text-on-accent) hover:bg-(--accent-solid-hover)'}"
      >
        <Icon name={copyState === 'copied' ? 'check' : copyState === 'failed' ? 'triangle-exclamation' : 'copy'} class="text-[11px]" />
        <span>{copyState === 'copied' ? m.copiedBtn : copyState === 'failed' ? common.copyFailedShort : m.copyBtn}</span>
      </button>
    </div>

    <div
      id="card-embed-panel"
      role="tabpanel"
      aria-labelledby={`card-tab-${activeTab}`}
      class="rounded-lg bg-(--bg-inset) border border-(--border-subtle) px-3.5 py-2.5"
    >
      <pre class="text-xs font-mono text-(--text-primary) overflow-x-auto whitespace-pre-wrap break-all leading-relaxed m-0 select-all"><code>{snippet}</code></pre>
    </div>
  </div>
</section>
