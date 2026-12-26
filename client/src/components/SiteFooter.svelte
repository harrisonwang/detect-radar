<script lang="ts">
  import { getLocaleConfig, getMessages, localePath, type Locale } from '../i18n';
  import Icon from './Icon.svelte';

  interface Props {
    locale?: Locale;
  }
  let { locale = 'zh-CN' }: Props = $props();
  let m = $derived(getMessages(locale));
  let localeCfg = $derived(getLocaleConfig(locale));
</script>

<footer class="border-t border-slate-800 py-8 relative z-10">
  <div class="max-w-7xl mx-auto px-4 flex flex-col md:flex-row justify-between items-center text-(--slate-400) text-sm gap-3">
    <p>© 2026 DetectRadar.com{#if localeCfg.brandTagline}{' · '}{localeCfg.brandTagline}{/if}</p>
    <nav aria-label={m.footer.ariaLabel} class="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
      <a
        href={localePath('/macos/', locale)}
        data-umami-event="macos-open"
        data-umami-event-from="footer"
        data-umami-event-target="app"
        data-umami-event-locale={locale}
        class="inline-flex items-center gap-1.5 hover:text-white transition"
      >
        <Icon name="apple" class="text-[15px] leading-none -translate-y-[0.5px] shrink-0" />
        <span>{m.footer.macos}</span>
      </a>
      <a
        href={`${localePath('/macos/', locale)}#modules`}
        data-umami-event="macos-open"
        data-umami-event-from="footer"
        data-umami-event-target="modules"
        data-umami-event-locale={locale}
        class="hover:text-white transition"
      >{m.footer.proxyPanels}</a>
      <a href={localePath('/card/', locale)} class="hover:text-white transition">{m.footer.cardApi}</a>
      <span aria-hidden="true" class="hidden sm:inline-block h-3 w-px bg-slate-700/80"></span>
      <a href={localePath('/guides/', locale)} class="hover:text-white transition">{m.footer.guides}</a>
      <a href={localePath('/about/', locale)} class="hover:text-white transition">{m.footer.about}</a>
      <a href={localePath('/privacy/', locale)} class="hover:text-white transition">{m.footer.privacy}</a>
      <a href={localePath('/terms/', locale)} class="hover:text-white transition">{m.footer.terms}</a>
      <a href={localePath('/contact/', locale)} class="hover:text-white transition">{m.footer.contact}</a>
      <a
        href="https://github.com/harrisonwang/detect-radar"
        target="_blank"
        rel="me noopener noreferrer"
        class="inline-flex items-center gap-1.5 hover:text-white transition"
      >
        <Icon name="github" class="text-[14px] leading-none shrink-0" />
        <span>{m.footer.github}</span>
      </a>
    </nav>
  </div>
</footer>
