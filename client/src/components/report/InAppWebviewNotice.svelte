<script lang="ts">
  import { getMessages, type Locale } from '../../i18n';
  import { trackEvent } from '../../lib/analytics';
  import Icon from '../Icon.svelte';

  interface Props {
    locale?: Locale;
    app: string;
    page: 'home' | 'dns' | 'webrtc' | 'ipv6';
    onFeedback?: (message: string, tone?: 'ok' | 'error') => void;
    class?: string;
  }

  let {
    locale = 'zh-CN',
    app,
    page,
    onFeedback,
    class: className = '',
  }: Props = $props();

  let m = $derived(getMessages(locale));

  async function handleCopyUrl() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      trackEvent('webview-copy-url', { app, page, locale });
      onFeedback?.(m.home.diagnosis.webviewUrlCopied);
    } catch {
      onFeedback?.(m.common.copyFailedShort, 'error');
    }
  }
</script>

<div
  class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-(--border-default) bg-(--bg-subtle) px-3 py-2 text-xs text-(--text-secondary) {className}"
  data-nosnippet
>
  <span class="flex items-start gap-1.5 min-w-0 flex-1 leading-relaxed">
    <Icon name="mobile-screen" class="text-[11px] mt-0.5 shrink-0 text-(--info)" />
    <span>{m.home.diagnosis.webviewHint}</span>
  </span>
  <button
    type="button"
    onclick={handleCopyUrl}
    class="inline-flex items-center gap-1 min-h-8 px-2.5 py-1 rounded-lg border border-(--accent-border) bg-(--accent-soft) text-(--accent) hover:bg-(--accent-soft-hover) transition-colors cursor-pointer whitespace-nowrap shrink-0"
  >
    <Icon name="copy" class="text-[10px]" />
    <span>{m.home.diagnosis.webviewCopyUrl}</span>
  </button>
</div>
