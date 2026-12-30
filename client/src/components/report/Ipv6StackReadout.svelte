<script lang="ts">
  import { getMessages, type Locale } from '../../i18n';
  import { dnsProvider, exitUsageLabel } from '../../lib/dnsPresentation';
  import { stackRegionLabel, type StackExit } from '../../lib/ipv6Check';
  import Icon from '../Icon.svelte';
  import ExitIPAddress from './ExitIPAddress.svelte';

  interface Props {
    locale: Locale;
    exit: StackExit | null;
    family: 'v4' | 'v6';
    pending: boolean;
    waiting: boolean;
    revealed: boolean;
    errKind?: 'limited' | 'unreachable';
    hasV4Fallback?: boolean;
    isLeak?: boolean;
    isSplit?: boolean;
    onToggleReveal: () => void;
    onCopyFeedback: (message: string) => void;
  }

  let {
    locale,
    exit,
    family,
    pending,
    waiting,
    revealed,
    errKind,
    hasV4Fallback = false,
    isLeak = false,
    isSplit = false,
    onToggleReveal,
    onCopyFeedback,
  }: Props = $props();

  let m = $derived(getMessages(locale));
  let conn = $derived(exit && exit.connection ? exit.connection : null);
</script>

<div class="reading">
  <p class="field" title={family === 'v4' ? m.ipv6.page.v4Tooltip : m.ipv6.page.v6Tooltip}>
    <Icon name={family === 'v4' ? 'globe' : 'network-wired'} />
    {family === 'v4' ? m.ipv6.page.v4Label : m.ipv6.page.v6Label}
  </p>
  {#if exit && exit.ip}
    {@const networkType = exitUsageLabel(exit, locale)}
    <div class="network-identity exit-identity">
      <span class="network-name" class:leak-text={isLeak}>{dnsProvider(exit.network) || m.common.unknownNetwork}</span>
      <span class="region">{stackRegionLabel(exit, locale)}</span>
    </div>
    <div class="mt-0.5 mb-1.5">
      <ExitIPAddress {locale} ip={exit.ip} {revealed} {onToggleReveal} {onCopyFeedback} />
    </div>
    <div class="exit-meta">
      {#if isLeak}
        <span class="badge danger">{m.ipv6.page.badgeLeak}</span>
      {:else if isSplit}
        <span class="badge">{m.ipv6.page.badgeSplit}</span>
      {/if}
      {#if networkType}<span class="badge">{networkType}</span>{/if}
      {#if conn && conn.est_mtu}
        <span
          class="badge font-mono"
          title={m.home.identity.rttMtuTooltip(
            conn.peer_mss ?? null,
            conn.ip_version ?? (family === 'v6' ? 6 : 4),
            conn.mtu_clamped,
            conn.server_mtu ?? null,
          )}
        >{m.ipv6.page.mtuLabel(conn.est_mtu)}</span>
      {/if}
      {#if exit.asn}<span class="font-mono">{exit.asn}</span>{/if}
      {#if typeof exit.latencyMs === 'number'}<span class="font-mono">{exit.latencyMs} ms</span>{/if}
    </div>
  {:else if pending}
    <div class="mt-3 h-5 w-40 rounded bg-(--bg-hover)" aria-hidden="true"></div>
    <div class="mt-2 h-3 w-24 rounded bg-(--bg-hover-subtle)" aria-hidden="true"></div>
  {:else if waiting}
    <p class="readout-placeholder">{m.common.idle}</p>
  {:else if errKind === 'limited'}
    <p class="readout-placeholder">{m.ipv6.page.errLimited}</p>
  {:else if family === 'v6'}
    <p class="readout-placeholder">{hasV4Fallback ? m.ipv6.page.v6Unreachable : m.ipv6.page.unreachableShort}</p>
  {:else}
    <p class="readout-placeholder">{m.ipv6.page.v4Unreachable}</p>
  {/if}
</div>
