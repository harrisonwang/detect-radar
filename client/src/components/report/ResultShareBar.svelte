<script lang="ts">
  import { getMessages, type Locale } from '../../i18n';

  interface Props {
    locale?: Locale;
    capturing?: boolean;
    disabled?: boolean;
    onSaveImage: () => void;
    onCopyText: () => void;
  }

  let {
    locale = 'zh-CN',
    capturing = false,
    disabled = false,
    onSaveImage,
    onCopyText,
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
    <i class="{capturing ? 'fa-solid fa-spinner fa-spin' : 'fa-regular fa-image'} text-xs" aria-hidden="true"></i>
    <span>{capturing ? sb.generating : sb.saveImage}</span>
  </button>
  <button
    type="button"
    class="result-share-btn"
    disabled={disabled}
    onclick={onCopyText}
  >
    <i class="fa-regular fa-copy text-xs" aria-hidden="true"></i>
    <span>{sb.copyText}</span>
  </button>
</div>
