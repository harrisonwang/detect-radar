<script lang="ts">
  import { tick } from 'svelte';
  import { fade, scale } from 'svelte/transition';
  import { getMessages, type Locale } from '../../i18n';
  import { trackEvent } from '../../lib/analytics';
  import {
    canNativeShareFile,
    triggerBlobDownload,
    type ShareImagePreview,
  } from '../../lib/shareImage';

  interface Props {
    preview: ShareImagePreview | null;
    locale?: Locale;
    switching?: boolean;
    onSwitchLayout?: (layout: 'portrait' | 'landscape') => void;
    onClose: () => void;
    onFeedback?: (message: string, tone?: 'ok' | 'error') => void;
  }

  let {
    preview,
    locale = 'zh-CN',
    switching = false,
    onSwitchLayout,
    onClose,
    onFeedback,
  }: Props = $props();

  let sm = $derived(getMessages(locale).common.shareModal);
  let sharing = $state(false);
  let dialogEl: HTMLDivElement | undefined = $state();

  let shareFile = $derived(
    preview ? new File([preview.blob], preview.filename, { type: 'image/png' }) : null,
  );
  let supportsNativeShare = $derived(shareFile ? canNativeShareFile(shareFile) : false);

  $effect(() => {
    const current = preview;
    if (!current) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    void tick().then(() => dialogEl?.focus());
    return () => {
      document.body.style.overflow = prevOverflow;
      URL.revokeObjectURL(current.url);
    };
  });

  function handleKeydown(e: KeyboardEvent) {
    if (!preview) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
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
      if ((err as Error)?.name !== 'AbortError') {
        onFeedback?.(sm.shareFailed, 'error');
      }
    } finally {
      sharing = false;
    }
  }

  function handleDownload() {
    if (!preview) return;
    triggerBlobDownload(preview.blob, preview.filename);
    trackEvent('share-image-download', { page: preview.page });
    onFeedback?.(getMessages(locale).common.imageSavedOnly, 'ok');
  }
</script>

<svelte:window onkeydown={handleKeydown} />

{#if preview}
  <div class="share-modal-backdrop" transition:fade={{ duration: 150 }}>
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
      transition:scale={{ duration: 170, start: 0.96 }}
    >
      <div class="share-modal-head">
        <div class="min-w-0">
          <p id="share-image-modal-title" class="share-modal-title">{sm.title}</p>
          <p class="share-modal-hint">{sm.hint}</p>
        </div>
        <button
          type="button"
          class="share-modal-close"
          aria-label={sm.close}
          onclick={onClose}
        >
          <i class="fa-solid fa-xmark text-sm" aria-hidden="true"></i>
        </button>
      </div>

      {#if onSwitchLayout && preview.layout}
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
            <i class="fa-solid fa-share-nodes text-xs" aria-hidden="true"></i>
            <span>{sm.nativeShare}</span>
          </button>
        {/if}
        <button
          type="button"
          class="share-modal-secondary"
          onclick={handleDownload}
        >
          <i class="fa-solid fa-download text-xs" aria-hidden="true"></i>
          <span>{sm.download}</span>
        </button>
      </div>
    </div>
  </div>
{/if}
