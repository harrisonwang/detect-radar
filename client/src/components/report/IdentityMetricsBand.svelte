<script lang="ts">
  import { getMessages, type Locale } from '../../i18n';
  import type { IdentityReadout, RTTReadout } from '../../lib/report';
  import type { ChannelState } from '../../lib/types';
  import { buildConnSummary, buildReputationMeta, ms, pct } from '../../features/home';

  interface TipButtonHandlers {
    onpointerenter: (e: PointerEvent) => void;
    onpointerleave: (e: PointerEvent) => void;
    onfocus: (e: FocusEvent & { currentTarget: HTMLButtonElement }) => void;
    onblur: () => void;
    onclick: (e: MouseEvent) => void;
  }

  interface Props {
    locale: Locale;
    identity: IdentityReadout;
    rtt?: RTTReadout;
    classState: ChannelState;
    reputationState: ChannelState;
    connTipOpen: boolean;
    connHelpEl?: HTMLDivElement | null;
    connTipHandlers: TipButtonHandlers;
  }

  let {
    locale,
    identity,
    rtt,
    classState,
    reputationState,
    connTipOpen,
    connHelpEl = $bindable(null),
    connTipHandlers,
  }: Props = $props();

  let m = $derived(getMessages(locale));
  let idCopy = $derived(m.home.identity);
  let chCopy = $derived(m.home.channels);
  let rep = $derived(buildReputationMeta(identity, classState, locale));
  let conn = $derived(buildConnSummary(rtt, locale));
</script>

<!-- Band 2: 50/50 Split — Left: IP Reputation | Right: Connection Characteristics -->
<div class="border-t border-(--border-subtle) grid grid-cols-1 {rtt ? 'lg:grid-cols-2' : ''}">
  <div class="px-4 sm:px-6 py-4 min-w-0 {rtt ? 'border-b lg:border-b-0 lg:border-r border-(--border-subtle)' : ''}">
    <div class="flex items-center justify-between gap-2 mb-3.5 min-h-[24px]">
      <span class="text-xs font-semibold text-(--text-secondary) tracking-wide">{chCopy.labels.exit_reputation}</span>
    </div>

    <div class="grid grid-cols-2 {rep.colsClass} gap-x-4 gap-y-3.5 min-w-0">
      <div class="min-w-0" title={identity.blacklist.length > 0 ? identity.blacklist.join(', ') : undefined}>
        <div class="text-xs text-(--text-muted) mb-1">{idCopy.blacklist}</div>
        {#if identity.blacklist.length > 0}
          {@const blColor = reputationState === 'contradiction' ? 'var(--warn)' : 'var(--leak)'}
          <div class="text-sm font-medium whitespace-nowrap" style="color:{blColor}">{idCopy.blacklistHit(identity.blacklist.length)}</div>
          <div class="text-[11px] text-(--text-muted) truncate mt-0.5">{identity.blacklist.join(' · ')}</div>
        {:else}
          <div class="text-sm text-(--text-primary)">{idCopy.blacklistClean}</div>
        {/if}
      </div>

      <div class="min-w-0">
        <div class="text-xs text-(--text-muted) mb-1">{chCopy.proxyTorLabel}</div>
        {#if identity.flags.length > 0}
          <div class="flex flex-wrap items-center gap-1.5">
            {#each identity.flags as f}
              <span class="rep-flag-pill inline-flex items-center text-xs font-medium px-2 py-0.5 rounded-md">{f}</span>
            {/each}
          </div>
        {:else}
          <div class="text-sm text-(--text-primary)">{chCopy.proxyTorClean}</div>
        {/if}
      </div>

      <div
        class="min-w-0 {!identity.fraudScoreAvailable ? 'col-span-2 sm:col-span-1' : ''}"
        title={rep.humanPct !== null && rep.botPct !== null
          ? idCopy.humanTooltip(pct(rep.humanPct), pct(rep.botPct))
          : idCopy.humanNoDataTooltip}
      >
        <div class="text-xs text-(--text-muted) mb-1 flex items-baseline gap-1.5">
          <span class="truncate">{idCopy.humanTraffic}</span>
          <span class="text-[10px] text-(--text-muted) shrink-0">{idCopy.humanTrafficPeriod}</span>
        </div>
        {#if rep.humanPct !== null}
          <div class="rep-human-val text-sm tnum font-medium" style:--human-color={rep.humanValueColor}>{pct(rep.humanPct)}%</div>
          <div class="human-thin-bar">
            <div class="human-thin-fill" style="width:{rep.humanPct}%; background:{rep.humanBarColor}"></div>
          </div>
        {:else}
          <div class="text-sm text-(--text-muted)">{idCopy.humanNoData}</div>
        {/if}
      </div>

      {#if identity.fraudScoreAvailable}
        <div class="min-w-0">
          <div class="text-xs text-(--text-muted) mb-1">{idCopy.fraudScore}</div>
          <div class="text-sm flex flex-wrap items-baseline gap-x-1 sm:whitespace-nowrap">
            <span class="tnum text-(--text-primary)">{identity.fraudScore}</span>
            <span class="text-(--text-muted)">/ 100</span>
            <span style="color:{rep.fraudColor}">({rep.fraudWord})</span>
          </div>
        </div>
      {/if}
    </div>
  </div>

  {#if rtt}
    <div class="px-4 sm:px-6 py-4 min-w-0">
      <div class="relative flex items-center gap-1.5 mb-3.5 min-h-[24px] min-w-0" bind:this={connHelpEl}>
        <span class="text-xs font-semibold text-(--text-secondary) tracking-wide shrink-0">{idCopy.rttTitle}</span>
        {#if conn.summary}
          <span class="text-(--text-faint) shrink-0" aria-hidden="true">·</span>
          <button
            type="button"
            class="id-meta-tag is-{conn.summary.tone} truncate"
            aria-expanded={connTipOpen}
            aria-describedby={connTipOpen && conn.summary.note ? 'conn-char-tip' : undefined}
            {...connTipHandlers}
          >
            <span class="truncate">{conn.summary.label}</span>
          </button>
          {#if connTipOpen && conn.summary.note}
            <div id="conn-char-tip" role="tooltip" class="tc-result-tip is-above">{conn.summary.note}</div>
          {/if}
        {/if}
      </div>

      <div class="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3 min-w-0">
        {#if rtt.clientMinMS != null}
          <div class="min-w-0" title={idCopy.rttClientTooltip(rtt.jitterMS != null ? ms(rtt.jitterMS) : null)}>
            <div class="text-xs text-(--text-muted) mb-1 truncate">{idCopy.rttLatency}</div>
            <div class="font-mono text-sm text-(--text-primary) font-medium tnum whitespace-nowrap">
              {ms(rtt.clientMinMS)}<span class="text-[11px] font-normal text-(--text-muted) ml-0.5">ms</span>
            </div>
          </div>
        {/if}
        {#if rtt.serverTCPMS != null}
          <div class="min-w-0" title={idCopy.rttTcpTooltip}>
            <div class="text-xs text-(--text-muted) mb-1 truncate">{idCopy.rttTcp}</div>
            <div class="font-mono text-sm text-(--text-primary) font-medium tnum whitespace-nowrap">
              {ms(rtt.serverTCPMS)}<span class="text-[11px] font-normal text-(--text-muted) ml-0.5">ms</span>
            </div>
          </div>
        {/if}
        {#if rtt.deltaMS != null}
          <div class="min-w-0" title={idCopy.rttDeltaTooltip}>
            <div class="text-xs text-(--text-muted) mb-1 truncate">{idCopy.rttDelta}</div>
            <div class="font-mono text-sm font-medium tnum whitespace-nowrap" style="color:{conn.hasProxyRelay ? 'var(--info-text)' : 'var(--text-primary)'}">
              {conn.hasProxyRelay && rtt.deltaMS > 0 ? `+${ms(rtt.deltaMS)}` : ms(rtt.deltaMS)}<span class="text-[11px] font-normal text-(--text-muted) ml-0.5">ms</span>
            </div>
          </div>
        {/if}
        {#if rtt.estMTU != null}
          <div class="min-w-0" title={idCopy.rttMtuTooltip(rtt.peerMSS ?? null, rtt.ipVersion ?? null, rtt.mtuClamped, rtt.serverMTU ?? null)}>
            <div class="text-xs text-(--text-muted) mb-1 truncate">{idCopy.rttMtu}</div>
            <div class="font-mono text-sm font-medium tnum whitespace-nowrap" style="color:{conn.hasTunneling ? 'var(--info-text)' : 'var(--text-primary)'}">
              {rtt.estMTU}
            </div>
          </div>
        {/if}
      </div>
    </div>
  {/if}
</div>
