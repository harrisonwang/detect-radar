<script lang="ts">
  import { apiLang, getMessages, localePath, type Locale } from '../i18n';
  import { trackEvent } from '../lib/analytics';
  import Icon from './Icon.svelte';

  interface Props {
    locale?: Locale;
  }

  let { locale = 'zh-CN' }: Props = $props();
  let m = $derived(getMessages(locale).seo.card);

  type CardTheme = 'dark' | 'light';
  type CardStyle = 'card' | 'compact';
  type CardLang = 'zh' | 'en';
  type SnippetTab = 'markdown' | 'bbcode' | 'html' | 'url';

  const SITE_ORIGIN = 'https://detectradar.com';

  let theme = $state<CardTheme>('dark');
  let style = $state<CardStyle>('card');
  let cardLang = $state<CardLang>(apiLang(locale) === 'en' ? 'en' : 'zh');
  let mask = $state(false);
  let showRadar = $state(true);
  let showMtu = $state(true);
  let activeTab = $state<SnippetTab>('markdown');
  let copied = $state(false);
  let previewNonce = $state(0);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;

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
  let previewSrc = $derived(`/api/v1/card.svg?${queryString}${previewNonce > 0 ? `&_=${previewNonce}` : ''}`);
  let cardLocale = $derived<Locale>(cardLang === 'en' ? 'en' : 'zh-CN');
  let landingUrl = $derived(`${SITE_ORIGIN}${localePath('/', cardLocale)}`);
  let altText = $derived(getMessages(cardLocale).seo.card.altText);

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

  function optionBtnClass(active: boolean): string {
    return active
      ? 'px-3 py-2 rounded-lg text-xs font-medium border transition cursor-pointer bg-emerald-500/15 text-(--radar-400) border-emerald-500/40'
      : 'px-3 py-2 rounded-lg text-xs font-medium border transition cursor-pointer bg-slate-950/60 text-(--slate-300) border-slate-800 hover:border-slate-700';
  }

  function tabBtnClass(active: boolean): string {
    return active
      ? 'px-2.5 py-1 rounded-md text-xs font-mono transition cursor-pointer border bg-emerald-500/15 text-(--radar-400) border-emerald-500/40'
      : 'px-2.5 py-1 rounded-md text-xs font-mono transition cursor-pointer border bg-slate-900/70 text-(--slate-400) border-slate-800 hover:text-(--slate-200)';
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(snippet);
      copied = true;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        copied = false;
      }, 1800);
      trackEvent('card-copy', {
        format: activeTab,
        theme,
        style,
        mask,
        card_lang: cardLang,
      });
    } catch {
    }
  }

  function refreshPreview() {
    previewNonce += 1;
  }
</script>

<section class="glass-card rounded-2xl p-5 sm:p-7" data-nosnippet>
  <div class="grid gap-6 lg:grid-cols-12 lg:items-start">
    <div class="lg:col-span-7 min-w-0">
      <div class="flex items-center justify-between gap-3 mb-3">
        <p class="text-xs font-mono uppercase tracking-wider text-(--slate-400)">{m.previewLabel}</p>
        <button
          type="button"
          onclick={refreshPreview}
          class="inline-flex items-center gap-1.5 text-xs font-mono text-(--slate-400) hover:text-(--radar-400) transition cursor-pointer"
        >
          <Icon name="rotate-right" class="text-[11px]" />
          <span>{m.refreshPreview}</span>
        </button>
      </div>

      <div
        class="rounded-xl border border-slate-800/90 p-4 sm:p-6 flex items-center justify-center min-h-[15rem] transition-colors"
        style:background={theme === 'light' ? 'radial-gradient(circle at 50% 0%, #e2e8f0, #cbd5e1)' : 'radial-gradient(circle at 50% 0%, rgba(15, 23, 42, 0.9), rgba(2, 6, 23, 0.96))'}
      >
        <img
          src={previewSrc}
          alt={m.altText}
          width="460"
          height={style === 'compact' ? 92 : 184}
          class="max-w-full h-auto block rounded-[14px] shadow-xl"
          loading="eager"
          decoding="async"
        />
      </div>

      <p class="mt-2.5 text-xs text-(--slate-400) leading-relaxed">{m.previewNote}</p>

      <div class="mt-5 pt-5 border-t border-slate-800/80">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
          <p class="text-xs font-mono uppercase tracking-wider text-(--slate-400)">{m.embedLabel}</p>
          <div class="flex flex-wrap gap-1.5" role="tablist" aria-label={m.embedLabel}>
            {#each [
              ['markdown', m.tabMarkdown],
              ['bbcode', m.tabBBCode],
              ['html', m.tabHtml],
              ['url', m.tabUrl],
            ] as [id, label]}
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === id}
                onclick={() => (activeTab = id as SnippetTab)}
                class={tabBtnClass(activeTab === id)}
              >
                {label}
              </button>
            {/each}
          </div>
        </div>

        <div class="rounded-xl bg-[#050b18] border border-slate-800/90 p-3.5">
          <pre class="text-xs font-mono text-(--slate-200) overflow-x-auto whitespace-pre-wrap break-all leading-relaxed m-0"><code>{snippet}</code></pre>
        </div>

        <div class="mt-3 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onclick={handleCopy}
            class="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition cursor-pointer border"
            style:background={copied ? 'rgba(74, 222, 128, 0.18)' : 'rgba(74, 222, 128, 0.12)'}
            style:border-color="rgba(74, 222, 128, 0.35)"
            style:color="var(--radar-400)"
          >
            <Icon name={copied ? 'check' : 'copy'} class="text-xs" />
            <span>{copied ? m.copiedBtn : m.copyBtn}</span>
          </button>
          <a
            href={svgPublicUrl}
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center gap-1 text-xs font-mono text-(--slate-400) hover:text-white underline decoration-slate-700 underline-offset-4"
          >
            <span>{m.openSvg}</span>
            <Icon name="arrow-up-right-from-square" class="text-[10px]" />
          </a>
        </div>
      </div>
    </div>

    <div class="lg:col-span-5 min-w-0 space-y-4 rounded-xl bg-slate-900/45 border border-slate-800/80 p-4 sm:p-5">
      <div>
        <p class="text-xs font-mono text-(--slate-400) mb-2">{m.themeLabel}</p>
        <div class="grid grid-cols-2 gap-2">
          <button type="button" onclick={() => (theme = 'dark')} class={optionBtnClass(theme === 'dark')}>
            {m.themeDark}
          </button>
          <button type="button" onclick={() => (theme = 'light')} class={optionBtnClass(theme === 'light')}>
            {m.themeLight}
          </button>
        </div>
      </div>

      <div>
        <p class="text-xs font-mono text-(--slate-400) mb-2">{m.styleLabel}</p>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button type="button" onclick={() => (style = 'card')} class={optionBtnClass(style === 'card')}>
            {m.styleCard}
          </button>
          <button type="button" onclick={() => (style = 'compact')} class={optionBtnClass(style === 'compact')}>
            {m.styleCompact}
          </button>
        </div>
      </div>

      <div>
        <p class="text-xs font-mono text-(--slate-400) mb-2">{m.langLabel}</p>
        <div class="grid grid-cols-2 gap-2">
          <button type="button" onclick={() => (cardLang = 'zh')} class={optionBtnClass(cardLang === 'zh')}>
            {m.langZh}
          </button>
          <button type="button" onclick={() => (cardLang = 'en')} class={optionBtnClass(cardLang === 'en')}>
            {m.langEn}
          </button>
        </div>
      </div>

      <div>
        <p class="text-xs font-mono text-(--slate-400) mb-2">{m.maskLabel}</p>
        <div class="grid grid-cols-2 gap-2">
          <button type="button" onclick={() => (mask = false)} class={optionBtnClass(!mask)}>
            {m.maskFull}
          </button>
          <button type="button" onclick={() => (mask = true)} class={optionBtnClass(mask)}>
            {m.maskHidden}
          </button>
        </div>
      </div>

      <div>
        <p class="text-xs font-mono text-(--slate-400) mb-2">{m.fieldsLabel}</p>
        <div class="flex flex-wrap gap-2">
          <label class="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-800 bg-slate-950/60 text-xs text-(--slate-200) cursor-pointer select-none">
            <input type="checkbox" bind:checked={showRadar} class="accent-emerald-400" />
            <span>{m.fieldRadar}</span>
          </label>
          <label class="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-800 bg-slate-950/60 text-xs text-(--slate-200) cursor-pointer select-none">
            <input type="checkbox" bind:checked={showMtu} class="accent-emerald-400" />
            <span>{m.fieldMtu}</span>
          </label>
        </div>
      </div>
    </div>
  </div>
</section>
