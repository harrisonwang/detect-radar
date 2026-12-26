<script lang="ts">
  import { getMessages, type Locale } from '../../i18n';
  import Icon from '../Icon.svelte';

  interface Props {
    locale?: Locale;
    capturing?: boolean;
    disabled?: boolean;
    onSaveImage: () => void;
    onCopyText: () => void;
    onCopyMarkdown?: () => void;
  }

  let {
    locale = 'zh-CN',
    capturing = false,
    disabled = false,
    onSaveImage,
    onCopyText,
    onCopyMarkdown,
  }: Props = $props();

  let sb = $derived(getMessages(locale).common.shareBar);
</script>

<div class="result-share-bar" data-nosnippet>
  <button
    type="button"
    class="result-share-btn is-primary"
    disabled={disabled || capturing}
    onclick={onSaveImage}
  >
    <Icon name={capturing ? 'spinner' : 'image'} class={capturing ? 'animate-spin text-xs' : 'text-xs'} />
    <span>{capturing ? sb.generating : sb.saveImage}</span>
  </button>
  <button
    type="button"
    class="result-share-btn"
    disabled={disabled}
    onclick={onCopyText}
  >
    <Icon name="copy" class="text-xs" />
    <span>{sb.copyText}</span>
  </button>
  {#if onCopyMarkdown}
    <button
      type="button"
      class="result-share-btn"
      disabled={disabled}
      onclick={onCopyMarkdown}
    >
      <Icon name="code" class="text-xs" />
      <span>{sb.copyMarkdown}</span>
    </button>
  {/if}
</div>
