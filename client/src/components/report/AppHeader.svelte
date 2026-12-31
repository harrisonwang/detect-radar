<script lang="ts">
  import { onMount } from 'svelte';
  import { trackEvent, type SpecialistTool } from '../../lib/analytics';
  import { ipPrivacy } from '../../lib/ipPrivacy.svelte';
  import { themeStore } from '../../lib/theme.svelte';
  import {
    getMessages,
    localePath,
    stripLocalePrefix,
    type Locale,
  } from '../../i18n';
  import Icon from '../Icon.svelte';
  import HeaderActions from './HeaderActions.svelte';

  interface Props {
    page?: 'home' | 'ip' | 'dns' | 'webrtc' | 'ipv6' | 'split' | 'guides' | 'card' | 'static';
    locale?: Locale;
    currentPath?: string;
    onCopyText?: () => void;
    onCopyMarkdown?: () => void;
    onCopyBBCode?: () => void;
    onScreenshot?: () => void;
    isScanning?: boolean;
    ready?: boolean;
  }
  let {
    page = 'home',
    locale = 'zh-CN',
    currentPath,
    onCopyText,
    onCopyMarkdown,
    onCopyBBCode,
    onScreenshot,
    isScanning = false,
    ready = false,
  }: Props = $props();

  const PAGE_BASE: Record<'home' | 'ip' | 'dns' | 'webrtc' | 'ipv6' | 'split' | 'guides' | 'card', string> = {
    home: '/',
    ip: '/ip/',
    dns: '/dns-leak-test/',
    webrtc: '/webrtc-leak-test/',
    ipv6: '/ipv6-leak-test/',
    split: '/split-routing-test/',
    guides: '/guides/',
    card: '/card/',
  };

  let isStaticPage = $derived(page === 'static' || page === 'guides' || page === 'card');
  let isLeaksActive = $derived(page === 'dns' || page === 'webrtc' || page === 'ipv6');
  let isGuidesActive = $derived(
    page === 'guides' || Boolean(currentPath && stripLocalePrefix(currentPath).startsWith('/guides')),
  );
  let m = $derived(getMessages(locale));
  let basePath = $derived(currentPath ?? (page !== 'static' ? PAGE_BASE[page] : '/'));
  let canShare = $derived(Boolean(onCopyText || onScreenshot));
  let shareDisabled = $derived(isScanning || !ready);

  onMount(() => {
    ipPrivacy.sync();
    themeStore.sync();
  });

  let shareOpen = $state(false);
  let langOpen = $state(false);
  let leaksOpen = $state(false);
  let menuOpen = $state(false);
  let shareWrap: HTMLDivElement | undefined = $state();
  let langWrap: HTMLDivElement | undefined = $state();
  let leaksWrap: HTMLDivElement | undefined = $state();
  let headerEl: HTMLElement | undefined = $state();

  $effect(() => {
    if (shareDisabled && shareOpen) shareOpen = false;
  });

  function closeAll() {
    shareOpen = false;
    langOpen = false;
    leaksOpen = false;
    menuOpen = false;
  }

  function toggleShareMenu() {
    if (shareDisabled) return;
    if (onCopyText && onScreenshot) {
      const next = !shareOpen;
      closeAll();
      shareOpen = next;
      return;
    }
    closeAll();
    if (onCopyText) onCopyText();
    else if (onScreenshot) onScreenshot();
  }

  function toggleLangMenu() {
    const next = !langOpen;
    closeAll();
    langOpen = next;
  }

  function toggleLeaksMenu() {
    const next = !leaksOpen;
    shareOpen = false;
    langOpen = false;
    leaksOpen = next;
  }

  function toggleNavMenu() {
    const next = !menuOpen;
    closeAll();
    menuOpen = next;
  }

  function handleToolNavClick(target: SpecialistTool) {
    menuOpen = false;
    leaksOpen = false;
    if (!isStaticPage && page !== target) {
      trackEvent('tool-open', { from: page, to: target, source: 'nav' });
    }
  }

  function handleWindowPointerDown(e: PointerEvent) {
    const target = e.target as Node | null;
    if (!target) return;
    if (shareOpen && shareWrap && !shareWrap.contains(target)) shareOpen = false;
    if (langOpen && langWrap && !langWrap.contains(target)) langOpen = false;
    if (leaksOpen && leaksWrap && !leaksWrap.contains(target)) leaksOpen = false;
    if (menuOpen && headerEl && !headerEl.contains(target)) menuOpen = false;
  }

  function handleWindowKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape') closeAll();
  }

  function runAction(cb?: () => void) {
    shareOpen = false;
    if (cb) cb();
  }
</script>

<svelte:window onpointerdown={handleWindowPointerDown} onkeydown={handleWindowKeyDown} />

<header bind:this={headerEl} class="site-header border-b border-(--border-subtle) bg-(--bg-header) sticky top-0 z-50 backdrop-blur-md">
  <div class="header-wrap max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
    <div class="header-row">
      <a href={localePath('/', locale)} class="brand flex items-center gap-1.5 sm:gap-3 group">
        <span class="relative size-6 sm:size-8 flex items-center justify-center">
          <Icon name="crosshairs" class="text-(--sig) text-xl group-hover:rotate-180 transition-transform duration-700" />
        </span>
        <span class="text-lg sm:text-xl font-bold tracking-tight text-(--text-strong) font-mono">Detect<span class="text-(--accent)">Radar</span></span>
      </a>

      <nav id="site-nav" aria-label={m.nav.ariaLabel} class="site-nav" class:is-open={menuOpen}>
        <a href={localePath('/', locale)} aria-current={page === 'home' ? 'page' : undefined} onclick={() => { menuOpen = false; leaksOpen = false; }}>{m.nav.home}</a>
        <a
          href={localePath('/ip/', locale)}
          aria-current={page === 'ip' ? 'page' : undefined}
          onclick={() => handleToolNavClick('ip')}
          data-umami-event={isStaticPage ? 'tool-open' : undefined}
          data-umami-event-from={isStaticPage ? 'static' : undefined}
          data-umami-event-to={isStaticPage ? 'ip' : undefined}
          data-umami-event-source={isStaticPage ? 'nav' : undefined}
          data-umami-event-locale={isStaticPage ? locale : undefined}
        >{m.nav.ip}</a>

        <div class="nav-group" class:is-open={leaksOpen} bind:this={leaksWrap}>
          <button
            type="button"
            class="nav-trigger"
            class:is-active={isLeaksActive}
            class:is-open={leaksOpen}
            onclick={toggleLeaksMenu}
            aria-haspopup="menu"
            aria-expanded={leaksOpen}
            aria-controls="leaks-menu"
            data-leaks-toggle={isStaticPage ? 'static' : undefined}
          >
            <span>{m.nav.leaks}</span>
            <svg aria-hidden="true" class="nav-caret" viewBox="0 0 10 6" fill="none">
              <path d="M1.5 1.5L5 5L8.5 1.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
          <div id="leaks-menu" class="nav-submenu" class:is-open={leaksOpen} role="menu" aria-label={m.nav.leaks}>
            {#each [['dns', '/dns-leak-test/'], ['webrtc', '/webrtc-leak-test/'], ['ipv6', '/ipv6-leak-test/']] as const as [tool, path]}
              <a
                href={localePath(path, locale)}
                role="menuitem"
                aria-current={page === tool ? 'page' : undefined}
                onclick={() => handleToolNavClick(tool)}
                data-umami-event={isStaticPage ? 'tool-open' : undefined}
                data-umami-event-from={isStaticPage ? 'static' : undefined}
                data-umami-event-to={isStaticPage ? tool : undefined}
                data-umami-event-source={isStaticPage ? 'nav' : undefined}
                data-umami-event-locale={isStaticPage ? locale : undefined}
              >{m.nav[tool]}</a>
            {/each}
          </div>
        </div>

        <a
          href={localePath('/split-routing-test/', locale)}
          aria-current={page === 'split' ? 'page' : undefined}
          onclick={() => handleToolNavClick('split')}
          data-umami-event={isStaticPage ? 'tool-open' : undefined}
          data-umami-event-from={isStaticPage ? 'static' : undefined}
          data-umami-event-to={isStaticPage ? 'split' : undefined}
          data-umami-event-source={isStaticPage ? 'nav' : undefined}
          data-umami-event-locale={isStaticPage ? locale : undefined}
        >{m.nav.split}</a>
        <a
          href={localePath('/guides/', locale)}
          aria-current={isGuidesActive ? 'page' : undefined}
          onclick={() => { menuOpen = false; leaksOpen = false; }}
        >{m.nav.guides}</a>
      </nav>

      <HeaderActions
        {locale}
        {basePath}
        {isStaticPage}
        {canShare}
        {shareDisabled}
        {shareOpen}
        {langOpen}
        {menuOpen}
        {onCopyText}
        {onCopyMarkdown}
        {onCopyBBCode}
        {onScreenshot}
        onToggleShare={toggleShareMenu}
        onToggleLang={toggleLangMenu}
        onCloseLang={() => { langOpen = false; }}
        onToggleMenu={toggleNavMenu}
        onRunCopyText={() => runAction(onCopyText)}
        onRunCopyMarkdown={() => runAction(onCopyMarkdown)}
        onRunCopyBBCode={() => runAction(onCopyBBCode)}
        onRunScreenshot={() => runAction(onScreenshot)}
        bind:shareWrapEl={shareWrap}
        bind:langWrapEl={langWrap}
      />
    </div>
  </div>
</header>
