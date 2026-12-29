<script lang="ts">
  import { getMessages, localePath, type Locale } from '../i18n';
  import Icon from './Icon.svelte';

  interface Props {
    locale?: Locale;
  }
  let { locale = 'zh-CN' }: Props = $props();
  let m = $derived(getMessages(locale));
</script>

<footer class="border-t border-white/[0.08] relative z-10">
  <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
    <div class="py-10 sm:py-12 grid grid-cols-1 md:grid-cols-12 gap-8 lg:gap-12">
      <div class="md:col-span-5 space-y-3">
        <a href={localePath('/', locale)} class="inline-flex items-center gap-2 group">
          <Icon name="crosshairs" class="text-(--radar-400) text-base shrink-0" />
          <span class="text-[15px] font-bold tracking-tight text-white font-mono">
            Detect<span class="text-(--radar-400)">Radar</span>
          </span>
        </a>
        <p class="text-xs leading-relaxed text-(--slate-400) max-w-xs">
          {m.footer.tagline}
        </p>
      </div>

      <nav
        aria-label={m.footer.ariaLabel}
        class="md:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-8"
      >
        <div>
          <p class="text-xs font-medium text-(--slate-200) mb-3">{m.footer.colEcosystem}</p>
          <ul class="space-y-2 text-xs text-(--slate-400)">
            <li>
              <a
                href={localePath('/macos/', locale)}
                data-umami-event="macos-open"
                data-umami-event-from="footer"
                data-umami-event-target="app"
                data-umami-event-locale={locale}
                class="inline-flex items-center gap-1.5 hover:text-white transition-colors"
              >
                <Icon name="apple" class="text-[13px] leading-none -translate-y-[0.5px] shrink-0" />
                <span>{m.footer.macos}</span>
              </a>
            </li>
            <li>
              <a
                href={localePath('/panels/', locale)}
                data-umami-event="macos-open"
                data-umami-event-from="footer"
                data-umami-event-target="modules"
                data-umami-event-locale={locale}
                class="hover:text-white transition-colors"
              >{m.footer.proxyPanels}</a>
            </li>
            <li>
              <a href={localePath('/card/', locale)} class="hover:text-white transition-colors">
                {m.footer.card}
              </a>
            </li>
            <li>
              <a href={localePath('/developers/', locale)} class="hover:text-white transition-colors">
                {m.footer.developers}
              </a>
            </li>
          </ul>
        </div>

        <div>
          <p class="text-xs font-medium text-(--slate-200) mb-3">{m.footer.colResources}</p>
          <ul class="space-y-2 text-xs text-(--slate-400)">
            <li>
              <a href={localePath('/guides/', locale)} class="hover:text-white transition-colors">
                {m.footer.guides}
              </a>
            </li>
            <li>
              <a href={localePath('/about/', locale)} class="hover:text-white transition-colors">
                {m.footer.about}
              </a>
            </li>
            <li>
              <a
                href="https://github.com/harrisonwang/detect-radar"
                target="_blank"
                rel="me noopener noreferrer"
                class="inline-flex items-center gap-1.5 hover:text-white transition-colors"
              >
                <Icon name="github" class="text-[13px] leading-none shrink-0" />
                <span>{m.footer.github}</span>
              </a>
            </li>
          </ul>
        </div>

        <div>
          <p class="text-xs font-medium text-(--slate-200) mb-3">{m.footer.colAbout}</p>
          <ul class="space-y-2 text-xs text-(--slate-400)">
            <li>
              <a href={localePath('/privacy/', locale)} class="hover:text-white transition-colors">
                {m.footer.privacy}
              </a>
            </li>
            <li>
              <a href={localePath('/terms/', locale)} class="hover:text-white transition-colors">
                {m.footer.terms}
              </a>
            </li>
            <li>
              <a href={localePath('/contact/', locale)} class="hover:text-white transition-colors">
                {m.footer.contact}
              </a>
            </li>
          </ul>
        </div>
      </nav>
    </div>

    <div class="border-t border-white/[0.06] py-5 text-xs text-(--slate-500)">
      <p>© 2026 DetectRadar</p>
    </div>
  </div>
</footer>
