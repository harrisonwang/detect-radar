<script lang="ts">
  import { ipPrivacy } from '../../lib/ipPrivacy.svelte';
  import { themeStore } from '../../lib/theme.svelte';
  import {
    LOCALE_CONFIGS,
    SUPPORTED_LOCALES,
    getLocaleConfig,
    getMessages,
    switchLocalePath,
    type Locale,
  } from '../../i18n';
  import Icon from '../Icon.svelte';

  interface Props {
    locale: Locale;
    basePath: string;
    isStaticPage: boolean;
    canShare: boolean;
    shareDisabled: boolean;
    shareOpen: boolean;
    langOpen: boolean;
    menuOpen: boolean;
    onCopyText?: () => void;
    onCopyMarkdown?: () => void;
    onCopyBBCode?: () => void;
    onScreenshot?: () => void;
    onToggleShare: () => void;
    onToggleLang: () => void;
    onCloseLang: () => void;
    onToggleMenu: () => void;
    onRunCopyText: () => void;
    onRunCopyMarkdown: () => void;
    onRunCopyBBCode: () => void;
    onRunScreenshot: () => void;
    shareWrapEl?: HTMLDivElement;
    langWrapEl?: HTMLDivElement;
  }

  let {
    locale,
    basePath,
    isStaticPage,
    canShare,
    shareDisabled,
    shareOpen,
    langOpen,
    menuOpen,
    onCopyText,
    onCopyMarkdown,
    onCopyBBCode,
    onScreenshot,
    onToggleShare,
    onToggleLang,
    onCloseLang,
    onToggleMenu,
    onRunCopyText,
    onRunCopyMarkdown,
    onRunCopyBBCode,
    onRunScreenshot,
    shareWrapEl = $bindable(),
    langWrapEl = $bindable(),
  }: Props = $props();

  let m = $derived(getMessages(locale));
  let currentLocaleCfg = $derived(getLocaleConfig(locale));
  let ipToggleLabel = $derived(ipPrivacy.revealed ? m.nav.hideIP : m.nav.showIP);
  let themeLabel = $derived(themeStore.isLight ? m.nav.themeToDark : m.nav.themeToLight);
</script>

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
        <div class="share-wrap" bind:this={shareWrapEl}>
          <button
            type="button"
            onclick={onToggleShare}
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
              <button type="button" role="menuitem" class="share-item" onclick={onRunCopyText}>
                <Icon name="copy" class="share-icon" />
                <span>{m.nav.copyText}</span>
              </button>
              {#if onCopyMarkdown}
                <button type="button" role="menuitem" class="share-item" onclick={onRunCopyMarkdown}>
                  <Icon name="code" class="share-icon" />
                  <span>{m.nav.copyMarkdown}</span>
                </button>
              {/if}
              {#if onCopyBBCode}
                <button type="button" role="menuitem" class="share-item" onclick={onRunCopyBBCode}>
                  <Icon name="terminal" class="share-icon" />
                  <span>{m.nav.copyBBCode}</span>
                </button>
              {/if}
              <button type="button" role="menuitem" class="share-item" onclick={onRunScreenshot}>
                <Icon name="image" class="share-icon" />
                <span>{m.nav.saveImage}</span>
              </button>
            </div>
          {/if}
        </div>
      {/if}
    {/if}

    <button
      type="button"
      onclick={() => themeStore.toggle()}
      class="hbtn theme-btn"
      title={themeLabel}
      aria-label={themeLabel}
      aria-pressed={themeStore.isLight}
      data-theme-toggle={isStaticPage ? 'static' : 'interactive'}
    >
      <Icon name="sun" class="text-sm theme-icon-light" />
      <Icon name="moon" class="text-sm theme-icon-dark" />
    </button>

    <div class="lang-wrap" bind:this={langWrapEl}>
      <button
        type="button"
        onclick={onToggleLang}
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
            href={switchLocalePath(basePath, code)}
            hreflang={cfg.hreflang}
            lang={cfg.htmlLang}
            role="menuitem"
            class="lang-item"
            class:is-active={code === locale}
            aria-current={code === locale ? 'true' : undefined}
            onclick={onCloseLang}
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
      onclick={onToggleMenu}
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
