<script lang="ts">
  import { tick } from 'svelte';
  import { fade, scale } from 'svelte/transition';
  import { getMessages, type Locale } from '../../i18n';
  import { trackEvent } from '../../lib/analytics';
  import { prefersReducedMotion } from '../../lib/safeBrowser';
  import {
    canCopyImageToClipboard,
    canNativeShareFile,
    copyBlobToClipboard,
    isMobileOrInAppBrowser,
    triggerBlobDownload,
    type ShareImagePreview,
  } from '../../lib/shareImage';
  import Icon from '../Icon.svelte';

  interface Props {
    preview: ShareImagePreview | null;
    locale?: Locale;
    switching?: boolean;
    diffToggleLabel?: string;
    includeDiff?: boolean;
    onToggleDiff?: () => void;
    onCopyText?: () => void | Promise<void>;
    onSwitchLayout?: (layout: 'portrait' | 'landscape') => void;
    hideLayoutSwitchOnMobile?: boolean;
    onClose: () => void;
    onFeedback?: (message: string, tone?: 'ok' | 'error') => void;
  }

  let {
    preview,
    locale = 'zh-CN',
    switching = false,
    diffToggleLabel,
    includeDiff = true,
    onToggleDiff,
    onCopyText,
    onSwitchLayout,
    hideLayoutSwitchOnMobile = false,
    onClose,
    onFeedback,
  }: Props = $props();

  let sm = $derived(getMessages(locale).common.shareModal);
  let sharing = $state(false);
  let copying = $state(false);
  let copiedPulse = $state(false);
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;
  let copyingText = $state(false);
  let copiedTextPulse = $state(false);
  let copiedTextTimer: ReturnType<typeof setTimeout> | undefined;
  let dialogEl: HTMLDivElement | undefined = $state();
  let reduceMotion = $derived(prefersReducedMotion());

  let isMobile = $derived(isMobileOrInAppBrowser());
  let supportsCopyImage = $derived(canCopyImageToClipboard());
  let shareFile = $derived(
    preview ? new File([preview.blob], preview.filename, { type: 'image/png' }) : null,
  );
  let supportsNativeShare = $derived(isMobile && shareFile ? canNativeShareFile(shareFile) : false);
  let showCopyPrimary = $derived(!supportsNativeShare && supportsCopyImage);
  let showLayoutSwitch = $derived(
    Boolean(onSwitchLayout && preview && preview.layout && !(hideLayoutSwitchOnMobile && isMobile)),
  );

  $effect(() => {
    const current = preview;
    copiedPulse = false;
    copiedTextPulse = false;
    clearTimeout(copiedTimer);
    clearTimeout(copiedTextTimer);
    if (!current) return;
    const prevActive = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    void tick().then(() => {
      if (dialogEl) dialogEl.focus();
    });
    return () => {
      clearTimeout(copiedTimer);
      clearTimeout(copiedTextTimer);
      document.body.style.overflow = prevOverflow;
      URL.revokeObjectURL(current.url);
      if (prevActive && typeof prevActive.focus === 'function') prevActive.focus();
    };
  });

  function handleKeydown(e: KeyboardEvent) {
    if (!preview) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'Tab' && dialogEl) {
      const focusables = [...dialogEl.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )].filter((el) => el.offsetParent !== null);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === dialogEl)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  async function handleNativeShare() {
    if (!preview || !shareFile || sharing) return;
    sharing = true;
    try {
      await navigator.share({
        files: [shareFile],
        title: 'DetectRadar',
      });
      trackEvent('share-image-native', { page: preview.page });
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      if (!isAbort && onFeedback) {
        onFeedback(sm.shareFailed, 'error');
      }
    } finally {
      sharing = false;
    }
  }

  async function handleCopyImage() {
    if (!preview || copying) return;
    copying = true;
    try {
      const ok = await copyBlobToClipboard(preview.blob);
      if (ok) {
        copiedPulse = true;
        clearTimeout(copiedTimer);
        copiedTimer = setTimeout(() => {
          copiedPulse = false;
        }, 2000);
        trackEvent('share-image-copy', { page: preview.page });
        if (onFeedback) onFeedback(sm.copyImageDone, 'ok');
      } else if (onFeedback) {
        onFeedback(sm.copyImageFailed, 'error');
      }
    } finally {
      copying = false;
    }
  }

  async function handleCopyText() {
    if (!preview || !onCopyText || copyingText) return;
    copyingText = true;
    try {
      await onCopyText();
      copiedTextPulse = true;
      clearTimeout(copiedTextTimer);
      copiedTextTimer = setTimeout(() => {
        copiedTextPulse = false;
      }, 2000);
    } finally {
      copyingText = false;
    }
  }

  function handleDownload() {
    if (!preview) return;
    triggerBlobDownload(preview.blob, preview.filename);
    trackEvent('share-image-download', { page: preview.page });
    if (onFeedback) onFeedback(sm.downloaded, 'ok');
  }
</script>

<svelte:window onkeydown={handleKeydown} />

{#if preview}
  <div class="share-modal-backdrop" transition:fade={{ duration: reduceMotion ? 0 : 150 }}>
    <button
      type="button"
      class="share-modal-scrim"
      aria-label={sm.close}
      onclick={onClose}
    ></button>

    <div
      bind:this={dialogEl}
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-image-modal-title"
      tabindex="-1"
      class="share-modal-dialog"
      transition:scale={{ duration: reduceMotion ? 0 : 170, start: 0.96 }}
    >
      <div class="share-modal-head">
        <div class="min-w-0">
          <p id="share-image-modal-title" class="share-modal-title">{sm.title}</p>
          <p class="share-modal-hint">{isMobile ? sm.hint : sm.hintDesktop}</p>
        </div>
        <button
          type="button"
          class="share-modal-close"
          aria-label={sm.close}
          onclick={onClose}
        >
          <Icon name="xmark" class="text-sm" />
        </button>
      </div>

      {#if showLayoutSwitch || (diffToggleLabel && onToggleDiff)}
        <div class="share-modal-toolbar">
          {#if showLayoutSwitch && onSwitchLayout && preview.layout}
            <div class="share-modal-layout" role="group" aria-label={sm.title}>
              <button
                type="button"
                class="share-modal-layout-btn"
                class:is-active={preview.layout === 'portrait'}
                disabled={switching || preview.layout === 'portrait'}
                onclick={() => onSwitchLayout('portrait')}
              >
                {switching && preview.layout !== 'portrait' ? sm.switching : sm.portraitLabel}
              </button>
              <button
                type="button"
                class="share-modal-layout-btn"
                class:is-active={preview.layout === 'landscape'}
                disabled={switching || preview.layout === 'landscape'}
                onclick={() => onSwitchLayout('landscape')}
              >
                {switching && preview.layout !== 'landscape' ? sm.switching : sm.landscapeLabel}
              </button>
            </div>
          {/if}
          {#if diffToggleLabel && onToggleDiff}
            <button
              type="button"
              role="switch"
              aria-checked={includeDiff}
              disabled={switching}
              class="share-modal-diff-toggle"
              class:is-active={includeDiff}
              onclick={() => onToggleDiff()}
            >
              <span class="share-modal-switch-track" aria-hidden="true">
                <span class="share-modal-switch-thumb"></span>
              </span>
              <span>{diffToggleLabel}</span>
            </button>
          {/if}
        </div>
      {/if}

      <div class="share-modal-preview">
        <img
          src={preview.url}
          alt={sm.imgAlt}
          class="share-modal-img"
        />
      </div>

      <div class="share-modal-actions">
        {#if supportsNativeShare}
          <button
            type="button"
            class="share-modal-primary"
            disabled={sharing}
            onclick={handleNativeShare}
          >
            <Icon name="share-nodes" class="text-xs" />
            <span>{sm.nativeShare}</span>
          </button>
        {:else if showCopyPrimary}
          <button
            type="button"
            class="share-modal-primary"
            disabled={copying}
            onclick={handleCopyImage}
          >
            <Icon name={copiedPulse ? 'check' : 'copy'} class="text-xs" />
            <span>{copiedPulse ? sm.copiedImage : sm.copyImage}</span>
          </button>
        {/if}
        <button
          type="button"
          class={supportsNativeShare || showCopyPrimary ? 'share-modal-secondary' : 'share-modal-primary'}
          onclick={handleDownload}
        >
          <Icon name="download" class="text-xs" />
          <span>{sm.download}</span>
        </button>
        {#if onCopyText}
          <button
            type="button"
            class="share-modal-secondary"
            disabled={copyingText}
            onclick={handleCopyText}
          >
            <Icon name={copiedTextPulse ? 'check' : 'copy'} class="text-xs" />
            <span>{copiedTextPulse ? sm.copiedText : sm.copyText}</span>
          </button>
        {/if}
      </div>
    </div>
  </div>
{/if}
