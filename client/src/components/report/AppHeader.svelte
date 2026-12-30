<script lang="ts">
  import { onMount } from 'svelte';
  import { trackEvent, type SpecialistTool } from '../../lib/analytics';
  import { ipPrivacy } from '../../lib/ipPrivacy.svelte';
  import {
    LOCALE_CONFIGS,
    SUPPORTED_LOCALES,
    getLocaleConfig,
    getMessages,
    localePath,
    stripLocalePrefix,
    switchLocalePath,
    type Locale,
  } from '../../i18n';
  import Icon from '../Icon.svelte';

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
  let currentLocaleCfg = $derived(getLocaleConfig(locale));
  let basePath = $derived(currentPath ?? (page !== 'static' ? PAGE_BASE[page] : '/'));
  function localeHref(target: Locale): string {
    return switchLocalePath(basePath, target);
  }
  let canShare = $derived(Boolean(onCopyText || onScreenshot));
  let shareDisabled = $derived(isScanning || !ready);
  let ipToggleLabel = $derived(ipPrivacy.revealed ? m.nav.hideIP : m.nav.showIP);

  onMount(() => {
    ipPrivacy.sync();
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
    if (shareDisabled && shareOpen) {
      shareOpen = false;
    }
  });

  function toggleShareMenu() {
    if (shareDisabled) return;
    if (onCopyText && onScreenshot) {
      const next = !shareOpen;
      shareOpen = next;
      if (next) {
        menuOpen = false;
        langOpen = false;
        leaksOpen = false;
      }
      return;
    }
    menuOpen = false;
    langOpen = false;
    leaksOpen = false;
    if (onCopyText) onCopyText();
    else if (onScreenshot) onScreenshot();
  }

  function toggleLangMenu() {
    const next = !langOpen;
    langOpen = next;
    if (next) {
      shareOpen = false;
      menuOpen = false;
      leaksOpen = false;
    }
  }

  function closeLangMenu() {
    langOpen = false;
  }

  function toggleLeaksMenu() {
    const next = !leaksOpen;
    leaksOpen = next;
    if (next) {
      shareOpen = false;
      langOpen = false;
    }
  }

  function closeLeaksMenu() {
    leaksOpen = false;
  }

  function toggleNavMenu() {
    const next = !menuOpen;
    menuOpen = next;
    if (next) {
      shareOpen = false;
      langOpen = false;
      leaksOpen = false;
    }
  }

  function closeNavMenu() {
    menuOpen = false;
    leaksOpen = false;
  }

  function handleToolNavClick(target: SpecialistTool) {
    closeNavMenu();
    if (!isStaticPage && page !== target) {
      trackEvent('tool-open', { from: page, to: target, source: 'nav' });
    }
  }

  function handleWindowPointerDown(e: PointerEvent) {
    const target = e.target as Node | null;
    if (shareOpen && shareWrap && target && !shareWrap.contains(target)) {
      shareOpen = false;
    }
    if (langOpen && langWrap && target && !langWrap.contains(target)) {
      langOpen = false;
    }
    if (leaksOpen && leaksWrap && target && !leaksWrap.contains(target)) {
      leaksOpen = false;
    }
    if (menuOpen && headerEl && target && !headerEl.contains(target)) {
      menuOpen = false;
    }
  }

  function handleWindowKeyDown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      shareOpen = false;
      langOpen = false;
      leaksOpen = false;
      menuOpen = false;
    }
  }

  function runCopyText() {
    shareOpen = false;
    onCopyText?.();
  }

  function runCopyMarkdown() {
    shareOpen = false;
    onCopyMarkdown?.();
  }

  function runCopyBBCode() {
    shareOpen = false;
    onCopyBBCode?.();
  }

  function runScreenshot() {
    shareOpen = false;
    onScreenshot?.();
  }
</script>

<svelte:window onpointerdown={handleWindowPointerDown} onkeydown={handleWindowKeyDown} />

<header bind:this={headerEl} class="border-b border-slate-800/60 bg-space-950/80 sticky top-0 z-50 backdrop-blur-md">
  <div class="header-wrap max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
    <div class="header-row">
      <a href={localePath('/', locale)} class="brand flex items-center gap-1.5 sm:gap-3 group">
        <span class="relative size-6 sm:size-8 flex items-center justify-center">
          <Icon name="crosshairs" class="text-(--radar-400) text-xl group-hover:rotate-180 transition-transform duration-700" />
        </span>
        <span class="text-lg sm:text-xl font-bold tracking-tight text-white font-mono">Detect<span class="text-(--radar-400)">Radar</span></span>
      </a>

      <nav id="site-nav" aria-label={m.nav.ariaLabel} class="site-nav" class:is-open={menuOpen}>
        <a href={localePath('/', locale)} aria-current={page === 'home' ? 'page' : undefined} onclick={closeNavMenu}>{m.nav.home}</a>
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
            <a
              href={localePath('/dns-leak-test/', locale)}
              role="menuitem"
              aria-current={page === 'dns' ? 'page' : undefined}
              onclick={() => { closeLeaksMenu(); handleToolNavClick('dns'); }}
              data-umami-event={isStaticPage ? 'tool-open' : undefined}
              data-umami-event-from={isStaticPage ? 'static' : undefined}
              data-umami-event-to={isStaticPage ? 'dns' : undefined}
              data-umami-event-source={isStaticPage ? 'nav' : undefined}
              data-umami-event-locale={isStaticPage ? locale : undefined}
            >{m.nav.dns}</a>
            <a
              href={localePath('/webrtc-leak-test/', locale)}
              role="menuitem"
              aria-current={page === 'webrtc' ? 'page' : undefined}
              onclick={() => { closeLeaksMenu(); handleToolNavClick('webrtc'); }}
              data-umami-event={isStaticPage ? 'tool-open' : undefined}
              data-umami-event-from={isStaticPage ? 'static' : undefined}
              data-umami-event-to={isStaticPage ? 'webrtc' : undefined}
              data-umami-event-source={isStaticPage ? 'nav' : undefined}
              data-umami-event-locale={isStaticPage ? locale : undefined}
            >{m.nav.webrtc}</a>
            <a
              href={localePath('/ipv6-leak-test/', locale)}
              role="menuitem"
              aria-current={page === 'ipv6' ? 'page' : undefined}
              onclick={() => { closeLeaksMenu(); handleToolNavClick('ipv6'); }}
              data-umami-event={isStaticPage ? 'tool-open' : undefined}
              data-umami-event-from={isStaticPage ? 'static' : undefined}
              data-umami-event-to={isStaticPage ? 'ipv6' : undefined}
              data-umami-event-source={isStaticPage ? 'nav' : undefined}
              data-umami-event-locale={isStaticPage ? locale : undefined}
            >{m.nav.ipv6}</a>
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
          onclick={closeNavMenu}
        >{m.nav.guides}</a>
      </nav>

      <div class="report-actions">
        <div class="icon-actions" class:is-static={isStaticPage}>
          {#if !isStaticPage}
            <button
              type="button"
              onclick={() => ipPrivacy.toggle()}
              class="hbtn"
              class:is-active={!ipPrivacy.revealed}
              title={ipToggleLabel}
              aria-label={ipToggleLabel}
              aria-pressed={!ipPrivacy.revealed}
              data-ip-privacy-toggle
            >
              <Icon name={ipPrivacy.revealed ? 'eye' : 'eye-slash'} class="text-sm" />
            </button>
            {#if canShare}
              <div class="share-wrap" bind:this={shareWrap}>
                <button
                  type="button"
                  onclick={toggleShareMenu}
                  disabled={shareDisabled}
                  class="hbtn"
                  class:is-open={shareOpen}
                  title={m.nav.share}
                  aria-label={m.nav.share}
                  aria-haspopup={onCopyText && onScreenshot ? 'menu' : undefined}
                  aria-expanded={onCopyText && onScreenshot ? shareOpen : undefined}
                >
                  <Icon name="share-nodes" class="text-sm" />
                </button>
                {#if shareOpen && onCopyText && onScreenshot}
                  <div class="share-menu" role="menu" aria-label={m.nav.share}>
                    <button type="button" role="menuitem" class="share-item" onclick={runCopyText}>
                      <Icon name="copy" class="share-icon" />
                      <span>{m.nav.copyText}</span>
                    </button>
                    {#if onCopyMarkdown}
                      <button type="button" role="menuitem" class="share-item" onclick={runCopyMarkdown}>
                        <Icon name="code" class="share-icon" />
                        <span>{m.nav.copyMarkdown}</span>
                      </button>
                    {/if}
                    {#if onCopyBBCode}
                      <button type="button" role="menuitem" class="share-item" onclick={runCopyBBCode}>
                        <Icon name="terminal" class="share-icon" />
                        <span>{m.nav.copyBBCode}</span>
                      </button>
                    {/if}
                    <button type="button" role="menuitem" class="share-item" onclick={runScreenshot}>
                      <Icon name="image" class="share-icon" />
                      <span>{m.nav.saveImage}</span>
                    </button>
                  </div>
                {/if}
              </div>
            {/if}
          {/if}

          <div class="lang-wrap" bind:this={langWrap}>
            <button
              type="button"
              onclick={toggleLangMenu}
              class="hbtn lang-btn"
              class:is-open={langOpen}
              title={m.nav.switchTitle}
              aria-label={m.nav.switchTitle}
              aria-haspopup="menu"
              aria-expanded={langOpen}
              aria-controls="lang-menu"
              data-lang-toggle={isStaticPage ? 'static' : undefined}
            >
              <span lang={currentLocaleCfg.htmlLang}>{currentLocaleCfg.shortLabel}</span>
              <svg aria-hidden="true" class="lang-caret" viewBox="0 0 10 6" fill="none">
                <path d="M1.5 1.5L5 5L8.5 1.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </button>
            <div id="lang-menu" class="lang-menu" class:is-open={langOpen} role="menu" aria-label={m.nav.switchTitle}>
              {#each SUPPORTED_LOCALES as code}
                {@const cfg = LOCALE_CONFIGS[code]}
                <a
                  href={localeHref(code)}
                  hreflang={cfg.hreflang}
                  lang={cfg.htmlLang}
                  role="menuitem"
                  class="lang-item"
                  class:is-active={code === locale}
                  aria-current={code === locale ? 'true' : undefined}
                  onclick={closeLangMenu}
                >
                  <span>{cfg.nativeLabel}</span>
                  <span class="lang-code">{cfg.hreflang.toUpperCase()}</span>
                </a>
              {/each}
            </div>
          </div>

          <button
            type="button"
            class="hbtn menu-btn"
            class:is-open={menuOpen}
            onclick={toggleNavMenu}
            title={menuOpen ? m.nav.closeMenu : m.nav.openMenu}
            aria-label={menuOpen ? m.nav.closeMenu : m.nav.openMenu}
            aria-expanded={menuOpen}
            aria-controls="site-nav"
            data-nav-toggle={isStaticPage ? 'static' : undefined}
          >
            <Icon name="bars" class="text-sm menu-icon-open" />
            <Icon name="xmark" class="text-sm menu-icon-close" />
          </button>
        </div>
      </div>
    </div>
  </div>
</header>

<style>
  .header-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    grid-template-areas: "brand nav actions";
    column-gap: 0.5rem;
    align-items: center;
    min-height: 4rem;
  }
  .brand { grid-area: brand; justify-self: start; }
  .report-actions {
    grid-area: actions;
    justify-self: end;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    max-width: 100%;
    gap: 0 0.5rem;
  }
  .icon-actions { display: flex; align-items: center; column-gap: inherit; }
  .site-nav {
    grid-area: nav;
    place-self: center;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    gap: 0.25rem clamp(0.75rem, 1.5vw, 1.35rem);
  }
  .site-nav a {
    display: flex;
    align-items: center;
    min-height: 44px;
    padding-inline: 0.25rem;
    border-radius: 6px;
    color: var(--slate-300);
    font-size: 0.875rem;
    font-weight: 500;
    line-height: 1.35;
    white-space: nowrap;
  }
  .site-nav a[aria-current="page"] { color: var(--radar-400); font-weight: 600; }
  .nav-group {
    position: relative;
    display: flex;
    align-items: center;
  }
  .nav-trigger {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    min-height: 44px;
    padding-inline: 0.25rem;
    border-radius: 6px;
    color: var(--slate-300);
    font-size: 0.875rem;
    font-weight: 500;
    line-height: 1.35;
    white-space: nowrap;
    cursor: pointer;
    transition: color 0.15s var(--ease-out);
  }
  .nav-trigger.is-active {
    color: var(--radar-400);
    font-weight: 600;
  }
  .nav-caret {
    width: 0.55rem;
    height: 0.35rem;
    opacity: 0.72;
    transition: transform 0.16s var(--ease-out);
    flex-shrink: 0;
  }
  .nav-trigger.is-open .nav-caret,
  .nav-group:hover .nav-caret {
    transform: rotate(180deg);
  }
  .nav-submenu {
    display: none;
    position: absolute;
    left: -0.5rem;
    top: calc(100% + 0.15rem);
    z-index: 60;
    min-width: 10.5rem;
    padding: 0.35rem;
    border-radius: 0.65rem;
    border: 1px solid rgba(148, 163, 184, 0.18);
    background: rgba(15, 23, 42, 0.96);
    box-shadow: 0 14px 32px rgba(2, 6, 23, 0.6);
    backdrop-filter: blur(14px);
    flex-direction: column;
    gap: 0.1rem;
    transform-origin: top left;
  }
  .nav-submenu::before {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    top: -0.5rem;
    height: 0.5rem;
  }
  .nav-submenu.is-open {
    display: flex;
    transition: opacity 0.15s var(--ease-out), transform 0.15s var(--ease-out);
  }
  @starting-style {
    .nav-submenu.is-open {
      opacity: 0;
      transform: scale(0.96);
    }
  }
  .nav-submenu a {
    min-height: 36px;
    padding: 0.45rem 0.65rem;
    border-radius: 0.45rem;
    font-size: 0.84rem;
    color: var(--slate-200);
    transition: background-color 0.15s var(--ease-out), color 0.15s var(--ease-out);
  }
  .nav-submenu a[aria-current="page"] {
    color: var(--radar-400);
    background: rgba(74, 222, 128, 0.08);
  }
  @media (hover: hover) and (pointer: fine) {
    .site-nav a:hover,
    .nav-trigger:hover { color: white; }
    .nav-group:hover .nav-submenu { display: flex; }
    .nav-submenu a:hover {
      background: rgba(30, 41, 59, 0.85);
      color: #fff;
    }
  }
  .site-nav a:focus-visible, .nav-trigger:focus-visible, .hbtn:focus-visible {
    outline: 2px solid var(--radar-400);
    outline-offset: 2px;
  }

  .hbtn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 38px;
    height: 38px;
    border-radius: 8px;
    color: var(--slate-400);
    background: rgba(30, 41, 59, 0.5);
    transition:
      color 0.18s var(--ease-out),
      background-color 0.18s var(--ease-out),
      border-color 0.18s var(--ease-out),
      box-shadow 0.18s var(--ease-out),
      transform 0.12s var(--ease-out);
    cursor: pointer;
    flex-shrink: 0;
  }
  .hbtn:active:not(:disabled) {
    transform: scale(0.97);
  }
  .lang-wrap {
    position: relative;
  }
  .lang-btn {
    width: auto;
    min-width: 38px;
    padding-inline: 0.48rem;
    gap: 0.25rem;
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 0.75rem;
    font-weight: 600;
    letter-spacing: 0.02em;
    white-space: nowrap;
  }
  .lang-caret {
    width: 0.55rem;
    height: 0.35rem;
    opacity: 0.72;
    transition: transform 0.16s ease;
    flex-shrink: 0;
  }
  .lang-btn.is-open .lang-caret {
    transform: rotate(180deg);
  }
  .lang-menu {
    display: none;
    position: absolute;
    right: 0;
    top: calc(100% + 0.5rem);
    z-index: 60;
    min-width: 8.5rem;
    max-width: calc(100vw - 1.5rem);
    padding: 0.3rem;
    border-radius: 0.65rem;
    border: 1px solid rgba(148, 163, 184, 0.18);
    background: rgba(15, 23, 42, 0.96);
    box-shadow: 0 14px 32px rgba(2, 6, 23, 0.6);
    backdrop-filter: blur(14px);
    flex-direction: column;
    gap: 0.15rem;
    transform-origin: top right;
  }
  .lang-menu.is-open {
    display: flex;
    transition: opacity 0.15s var(--ease-out), transform 0.15s var(--ease-out);
  }
  @starting-style {
    .lang-menu.is-open {
      opacity: 0;
      transform: scale(0.96);
    }
  }
  .lang-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    width: 100%;
    padding: 0.45rem 0.65rem;
    border-radius: 0.45rem;
    white-space: nowrap;
    font-size: 0.84rem;
    font-weight: 500;
    line-height: 1.25;
    color: var(--slate-200);
    transition: background-color 0.15s var(--ease-out), color 0.15s var(--ease-out);
  }
  .lang-item:focus-visible {
    background: rgba(30, 41, 59, 0.85);
    color: #fff;
    outline: none;
    box-shadow: inset 0 0 0 1.5px var(--radar-400);
  }
  .lang-item.is-active {
    color: var(--radar-400);
    background: rgba(74, 222, 128, 0.08);
    font-weight: 600;
  }
  .lang-code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 0.68rem;
    color: var(--slate-400);
    letter-spacing: 0.03em;
  }
  .lang-item.is-active .lang-code {
    color: var(--radar-400);
  }
  .hbtn.is-open {
    color: var(--radar-400);
    background: var(--slate-700);
  }
  .hbtn.is-active {
    color: var(--radar-400);
    background: rgba(74, 222, 128, 0.12);
    box-shadow: inset 0 0 0 1px rgba(74, 222, 128, 0.28);
  }
  @media (hover: hover) and (pointer: fine) {
    .lang-item:hover {
      background: rgba(30, 41, 59, 0.85);
      color: #fff;
    }
    .hbtn:hover:not(:disabled) {
      color: var(--radar-400);
      background: var(--slate-700);
    }
    .hbtn.is-active:hover:not(:disabled) {
      background: rgba(74, 222, 128, 0.2);
    }
  }
  .hbtn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .menu-btn {
    display: none;
  }
  .menu-btn :global(.menu-icon-close) {
    display: none;
  }
  .menu-btn.is-open :global(.menu-icon-open) {
    display: none;
  }
  .menu-btn.is-open :global(.menu-icon-close) {
    display: inline-block;
  }

  @media (max-width: 74rem) {
    .header-row {
      grid-template-areas: "brand actions";
      grid-template-columns: minmax(0, 1fr) auto;
      min-height: 3.5rem;
    }
    .menu-btn {
      display: flex;
    }
    .site-nav {
      display: none;
      grid-area: auto;
      place-self: auto;
    }
    .site-nav.is-open {
      display: flex;
      position: absolute;
      top: 100%;
      left: 0;
      right: 0;
      width: 100%;
      z-index: 55;
      flex-direction: column;
      align-items: stretch;
      gap: 0.25rem;
      padding: 0.625rem 0.5rem 0.875rem;
      background: #060d1e;
      border-top: 1px solid rgba(148, 163, 184, 0.14);
      border-bottom: 1px solid rgba(148, 163, 184, 0.2);
      box-shadow: 0 20px 44px rgba(2, 6, 23, 0.85);
    }
    .site-nav.is-open a {
      min-height: 44px;
      padding: 0.6rem 0.5rem;
      border-radius: 0.55rem;
      font-size: 0.9375rem;
      color: var(--slate-200);
      transition: background-color 0.15s ease, color 0.15s ease;
    }
    .site-nav.is-open a:focus-visible {
      background: rgba(30, 41, 59, 0.78);
      color: #fff;
    }
    @media (hover: hover) and (pointer: fine) {
      .site-nav.is-open a:hover {
        background: rgba(30, 41, 59, 0.78);
        color: #fff;
      }
    }
    .site-nav.is-open a[aria-current="page"] {
      color: var(--radar-400);
      background: rgba(74, 222, 128, 0.08);
      font-weight: 600;
    }
    .site-nav.is-open .nav-group {
      flex-direction: column;
      align-items: stretch;
      margin-top: 0.2rem;
      padding-top: 0.35rem;
      border-top: 1px solid rgba(148, 163, 184, 0.1);
    }
    .site-nav.is-open .nav-trigger {
      min-height: 30px;
      padding: 0.25rem 0.5rem;
      font-size: 0.75rem;
      font-weight: 600;
      letter-spacing: 0.02em;
      color: var(--slate-400);
      pointer-events: none;
    }
    .site-nav.is-open .nav-caret {
      display: none;
    }
    .site-nav.is-open .nav-submenu {
      display: flex;
      position: static;
      min-width: 0;
      padding: 0 0 0.25rem 0.5rem;
      border: 0;
      border-radius: 0;
      background: transparent;
      box-shadow: none;
      backdrop-filter: none;
      gap: 0.1rem;
    }
    .site-nav.is-open .nav-submenu::before {
      display: none;
    }
    .site-nav.is-open .nav-submenu a {
      min-height: 42px;
      padding: 0.5rem 0.5rem;
      font-size: 0.9rem;
    }
  }

  .share-wrap {
    position: relative;
  }
  .share-menu {
    position: absolute;
    right: 0;
    top: calc(100% + 0.5rem);
    z-index: 60;
    min-width: 8.5rem;
    max-width: calc(100vw - 1.5rem);
    padding: 0.3rem;
    border-radius: 0.65rem;
    border: 1px solid rgba(148, 163, 184, 0.18);
    background: rgba(15, 23, 42, 0.96);
    box-shadow: 0 14px 32px rgba(2, 6, 23, 0.6);
    backdrop-filter: blur(14px);
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    transform-origin: top right;
    transition: opacity 0.15s var(--ease-out), transform 0.15s var(--ease-out);
  }
  @starting-style {
    .share-menu {
      opacity: 0;
      transform: scale(0.96);
    }
  }
  .share-item {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    width: 100%;
    padding: 0.5rem 0.65rem;
    border-radius: 0.45rem;
    text-align: left;
    white-space: nowrap;
    font-size: 0.84rem;
    font-weight: 500;
    line-height: 1.25;
    color: var(--slate-200);
    transition: background-color 0.15s var(--ease-out), color 0.15s var(--ease-out);
    cursor: pointer;
  }
  .share-item:focus-visible {
    background: rgba(30, 41, 59, 0.85);
    color: #fff;
    outline: none;
    box-shadow: inset 0 0 0 1.5px var(--radar-400);
  }
  @media (hover: hover) and (pointer: fine) {
    .share-item:hover {
      background: rgba(30, 41, 59, 0.85);
      color: #fff;
    }
  }
  .share-item :global(.share-icon) {
    width: 1rem;
    color: var(--radar-400);
    font-size: 0.85rem;
    flex-shrink: 0;
  }
  @media (max-width: 26rem) {
    .report-actions { column-gap: 0.22rem; }
    .hbtn { width: 36px; height: 36px; }
    .icon-actions.is-static .hbtn { width: 38px; height: 38px; }
    .lang-btn { width: auto; min-width: 36px; padding-inline: 0.38rem; font-size: 0.72rem; }
    .icon-actions.is-static .lang-btn { min-width: 38px; padding-inline: 0.48rem; }
    .header-wrap { padding-inline: 0.6875rem; }
    .brand { gap: 0.3rem; }
    .brand > span:last-child { font-size: 0.98rem; }
  }
  @media (max-width: 22.5rem) {
    .report-actions { column-gap: 0.18rem; }
    .hbtn { width: 32px; height: 32px; }
    .lang-btn { width: auto; min-width: 32px; padding-inline: 0.34rem; }
    .header-wrap { padding-inline: 0.625rem; }
    .brand > span:last-child { font-size: 0.95rem; }
  }
  @media (max-width: 20rem) {
    .brand > span:first-child { display: none; }
  }
</style>
