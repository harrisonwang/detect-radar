<script lang="ts">
  import { getLocaleConfig, getMessages, type Locale } from '../../i18n';
  import { displayIP } from '../../lib/ipDisplay';
  import Icon from '../Icon.svelte';

  interface Props {
    locale?: Locale;
    ip: string;
    revealed: boolean;
    leaked?: boolean;
    onToggleReveal?: () => void;
    onCopyFeedback?: (message: string) => void;
  }

  let { locale = 'zh-CN', ip, revealed, leaked = false, onToggleReveal, onCopyFeedback }: Props = $props();
  let c = $derived(getMessages(locale).common);
  let address = $derived(displayIP(ip, revealed));
  let action = $derived(revealed ? c.ipMask : c.ipReveal);
  let titleText = $derived(revealed && ip && address !== ip ? `${ip} · ${action}` : action);

  async function copyIP() {
    try {
      await navigator.clipboard.writeText(ip);
      onCopyFeedback?.(c.ipCopied);
    } catch {
      onCopyFeedback?.(c.copyFailedShort);
    }
  }
</script>

<div class="flex min-w-0 items-center gap-2.5">
  <button
    type="button"
    class="min-w-0 break-all text-left font-mono font-semibold hover:text-(--accent) transition-colors cursor-pointer {leaked ? '' : 'text-(--text-strong)'}"
    style:color={leaked ? 'var(--leak)' : undefined}
    class:text-base={revealed && ip.includes(':')}
    class:text-2xl={!revealed || !ip.includes(':')}
    onclick={onToggleReveal}
    title={titleText}
    aria-label={`${action}${getLocaleConfig(locale).commaSeparator}${address}`}
    data-ip-display
  >{address}</button>
  {#if ip && onCopyFeedback}
    <button
      type="button"
      class="shrink-0 inline-flex items-center justify-center min-w-9 min-h-9 -my-1.5 rounded-lg text-(--text-muted) hover:text-(--accent) hover:bg-(--bg-hover-subtle) transition-colors cursor-pointer"
      onclick={copyIP}
      title={c.copyFullIP}
      aria-label={c.copyAction}
    >
      <Icon name="copy" class="text-sm" />
    </button>
  {/if}
</div>
