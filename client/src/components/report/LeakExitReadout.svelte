<script lang="ts">
  import { getMessages, type Locale } from '../../i18n';
  import { dnsProvider, dnsRegion, exitUsageLabel } from '../../lib/dnsPresentation';
  import type { DNSExit } from '../../lib/types';
  import Icon from '../Icon.svelte';
  import ExitIPAddress from './ExitIPAddress.svelte';

  interface Props {
    locale: Locale;
    exit: DNSExit | null;
    pending: boolean;
    waiting?: boolean;
    revealed: boolean;
    onToggleReveal: () => void;
    onCopyFeedback: (message: string) => void;
  }

  let {
    locale,
    exit,
    pending,
    waiting = false,
    revealed,
    onToggleReveal,
    onCopyFeedback,
  }: Props = $props();

  let m = $derived(getMessages(locale));
</script>

<div class="reading">
  <p class="field" title={m.common.exitIPTooltip}>
    <Icon name="globe" />{m.common.exitIP}
  </p>
  {#if exit && exit.ip}
    {@const networkType = exitUsageLabel(exit, locale)}
    <div class="network-identity exit-identity">
      <span class="network-name">{dnsProvider(exit.network) || m.common.unknownNetwork}</span>
      <span class="region">{dnsRegion(exit.country, locale)}</span>
    </div>
    <div class="mt-0.5 mb-1.5">
      <ExitIPAddress
        {locale}
        ip={exit.ip}
        {revealed}
        {onToggleReveal}
        {onCopyFeedback}
      />
    </div>
    {#if networkType || exit.asn}
      <div class="exit-meta">
        {#if networkType}<span class="badge">{networkType}</span>{/if}
        {#if exit.asn}<span class="font-mono">{exit.asn}</span>{/if}
      </div>
    {/if}
  {:else}
    <p class="readout-placeholder">{pending ? m.common.fetching : waiting ? m.common.idle : m.common.unavailable}</p>
  {/if}
</div>
