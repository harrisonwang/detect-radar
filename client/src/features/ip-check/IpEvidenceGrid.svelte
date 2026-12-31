<script lang="ts">
  import { getMessages, type Locale } from '../../i18n';
  import Icon from '../../components/Icon.svelte';
  import IPGeoMiniMap from '../../components/IPGeoMiniMap.svelte';
  import { countryFlag } from '../../lib/countryFlag';
  import { buildLedgerViewModel, buildReputationChecklist, type IPCheckProfile } from '../../lib/ipCheck';
  import { displayIP } from '../../lib/ipDisplay';
  import { LEDGER_TONE_CLASS, type RoutingRow } from './ipCheckHelpers';

  interface Props {
    locale: Locale;
    profile: IPCheckProfile;
    ledger: ReturnType<typeof buildLedgerViewModel>;
    repAudit: ReturnType<typeof buildReputationChecklist>;
    routingRows: RoutingRow[];
    coordText: string;
    localTimeText: string;
    loading: boolean;
    recentProfiles: IPCheckProfile[];
    revealIP: boolean;
    onSelectRecent: (item: IPCheckProfile) => void;
    onClearRecent: () => void;
  }

  let {
    locale,
    profile,
    ledger,
    repAudit,
    routingRows,
    coordText,
    localTimeText,
    loading,
    recentProfiles,
    revealIP,
    onSelectRecent,
    onClearRecent,
  }: Props = $props();

  let dt = $derived(getMessages(locale).ipCheck.detail);
</script>

<div
  class="mt-(--card-gap) card-grid grid-cols-1 lg:grid-cols-2 transition-opacity duration-200 {loading ? 'opacity-55' : ''}"
  data-nosnippet
>
  <section class="glass-card ip-detail-card flex flex-col">
    <div class="px-4 sm:px-6 py-3.5 border-b border-(--border-subtle) flex items-center justify-between gap-3">
      <p class="inline-flex items-center gap-2 text-sm font-semibold text-(--text-strong)">
        <Icon name="network-wired" class="text-xs text-(--text-muted)" />
        <span>{dt.routingHeading}</span>
      </p>
      <span class="font-mono text-[11px] text-(--text-dim) tracking-wide">{dt.routingEyebrow}</span>
    </div>

    <dl class="divide-y divide-(--border-subtle) flex-1">
      {#each routingRows as row (row.id)}
        <div class="detail-row">
          <dt class="detail-label">{row.label}</dt>
          <dd class="detail-val min-w-0">
            <span class="{row.mono ? 'font-mono tnum text-[13px]' : 'text-[13.5px]'} {LEDGER_TONE_CLASS[row.tone || 'neutral']} break-words">
              {row.value}
            </span>
            {#if row.sub}
              <span class="block mt-0.5 font-mono text-[11.5px] text-(--text-dim) truncate" title={row.sub}>
                {row.sub}
              </span>
            {/if}
          </dd>
        </div>
      {/each}
    </dl>
  </section>

  <section class="glass-card ip-detail-card flex flex-col">
    <div class="px-4 sm:px-6 py-3.5 border-b border-(--border-subtle) flex items-center justify-between gap-3">
      <p class="inline-flex items-center gap-2 text-sm font-semibold text-(--text-strong)">
        <Icon name="globe" class="text-xs text-(--text-muted)" />
        <span>{dt.geoHeading}</span>
      </p>
      <span class="font-mono text-[11px] text-(--text-dim) tracking-wide">{dt.geoEyebrow}</span>
    </div>

    <div class="px-4 sm:px-6 pt-4 pb-3.5 space-y-3">
      <IPGeoMiniMap
        latitude={profile.latitude}
        longitude={profile.longitude}
        locationLabel={profile.location}
        {coordText}
        postalText={profile.postal ? `${dt.postalPrefix} ${profile.postal}` : ''}
        tone={profile.verdictTone}
        emptyText={dt.mapNoCoord}
      />

      <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs">
        <span class="text-(--text-muted)">{dt.timezoneLabel}</span>
        <span class="font-mono tnum text-(--text-primary) text-right min-w-0">
          {#if ledger.timezone.tone !== 'muted'}
            <span>{ledger.timezone.value}</span>{#if ledger.timezone.shortOffset}<span class="text-(--text-muted)"><span class="mx-1.5 text-(--text-faint)" aria-hidden="true">·</span>{ledger.timezone.shortOffset}</span>{/if}{#if localTimeText}<span class="text-(--text-muted)"><span class="mx-1.5 text-(--text-faint)" aria-hidden="true">·</span>{dt.localTimePrefix} {localTimeText}</span>{/if}
          {:else}
            <span class="text-(--text-dim)">—</span>
          {/if}
        </span>
      </div>
    </div>

    <div class="mt-auto px-4 sm:px-6 py-3.5 border-t border-(--border-subtle) bg-(--bg-surface-muted)">
      <div class="flex items-center justify-between gap-3 mb-2.5">
        <p class="text-xs font-medium text-(--text-secondary)">{dt.repAuditHeading}</p>
        <span class="font-mono tnum text-[11.5px] {LEDGER_TONE_CLASS[repAudit.summaryTone]}">
          {repAudit.summaryText}
        </span>
      </div>

      <ul class="grid grid-cols-2 gap-x-4 sm:gap-x-6 gap-y-1.5 text-xs">
        {#each repAudit.items as item (item.id)}
          <li class="flex items-baseline justify-between gap-2 min-w-0 py-0.5">
            <span class="text-(--text-muted) truncate">{item.label}</span>
            <span class="shrink-0 text-right {LEDGER_TONE_CLASS[item.tone]}">{item.value}</span>
          </li>
        {/each}
      </ul>
    </div>
  </section>
</div>

{#if recentProfiles.length >= 2}
  <section class="mt-(--card-gap) glass-card ip-detail-card overflow-hidden" data-nosnippet>
    <div class="px-4 sm:px-6 py-3 border-b border-(--border-subtle) flex items-center justify-between gap-3">
      <p class="inline-flex items-center gap-2 text-xs font-medium text-(--text-primary)">
        <Icon name="clock-rotate-left" class="text-[11px] text-(--text-muted)" />
        <span>{dt.recentHeading}</span>
        <span class="font-mono text-(--text-dim)">· {dt.recentCount(recentProfiles.length)}</span>
      </p>
      <button
        type="button"
        onclick={onClearRecent}
        class="text-xs text-(--text-muted) hover:text-(--text-strong) transition-colors cursor-pointer"
      >
        {dt.recentClear}
      </button>
    </div>

    <ul class="divide-y divide-(--border-subtle)">
      {#each recentProfiles as item (item.ip)}
        {@const itemLedger = buildLedgerViewModel(item, locale)}
        {@const isActive = profile.ip === item.ip}
        <li>
          <button
            type="button"
            onclick={() => onSelectRecent(item)}
            class="w-full px-4 sm:px-6 py-2.5 text-left transition-colors cursor-pointer block {isActive
              ? 'bg-(--bg-hover-subtle)'
              : 'hover:bg-(--bg-hover-subtle)'}"
          >
            <span class="hidden sm:grid sm:grid-cols-[minmax(10.5rem,1.25fr)_minmax(8rem,1.1fr)_minmax(7.5rem,1fr)_minmax(5.5rem,0.7fr)_4.25rem] items-center gap-x-4">
              <span class="flex items-center gap-2 min-w-0">
                <span class="font-mono tnum text-[13px] text-(--text-strong) truncate" title={item.ip}>
                  {displayIP(item.ip, revealIP)}
                </span>
                {#if isActive}
                  <span class="px-1.5 py-0.5 rounded bg-(--accent-soft) text-[10px] font-medium text-(--accent) shrink-0">
                    {dt.recentCurrent}
                  </span>
                {/if}
              </span>
              <span class="flex items-center gap-1.5 text-xs text-(--text-secondary) min-w-0">
                {#if countryFlag(item.country)}
                  <span class="emoji shrink-0" aria-hidden="true">{countryFlag(item.country)}</span>
                {/if}
                <span class="truncate">{item.location}</span>
              </span>
              <span class="flex flex-wrap items-center gap-x-1.5 text-xs min-w-0">
                <span class="{LEDGER_TONE_CLASS[itemLedger.network.valueTone]} truncate">{itemLedger.network.value}</span>
                {#if itemLedger.network.tag}
                  <span class="text-(--text-faint)" aria-hidden="true">·</span>
                  <span class="{itemLedger.network.tagTone === 'neutral' ? 'text-(--text-muted)' : LEDGER_TONE_CLASS[itemLedger.network.tagTone]} truncate">{itemLedger.network.tag}</span>
                {/if}
              </span>
              <span class="text-xs {LEDGER_TONE_CLASS[itemLedger.origin.tone]} truncate">
                {itemLedger.origin.value}
              </span>
              <span class="font-mono tnum text-xs text-right text-(--text-secondary)">
                {item.humanRatio !== null ? `${item.humanRatio.toFixed(1)}%` : '—'}
              </span>
            </span>

            <span class="flex flex-col gap-1.5 sm:hidden">
              <span class="flex items-center justify-between gap-2 min-w-0">
                <span class="flex items-center gap-1.5 min-w-0">
                  <span class="font-mono tnum text-xs text-(--text-strong) truncate" title={item.ip}>
                    {displayIP(item.ip, revealIP)}
                  </span>
                  {#if isActive}
                    <span class="px-1.5 py-0.5 rounded bg-(--accent-soft) text-[10px] font-medium text-(--accent) shrink-0">
                      {dt.recentCurrent}
                    </span>
                  {/if}
                </span>
                <span class="font-mono tnum text-xs text-(--text-secondary) shrink-0">
                  {item.humanRatio !== null ? `${item.humanRatio.toFixed(1)}%` : '—'}
                </span>
              </span>
              <span class="flex items-center justify-between gap-2 text-xs min-w-0">
                <span class="flex items-center gap-1 text-(--text-muted) min-w-0 truncate">
                  {#if countryFlag(item.country)}
                    <span class="emoji shrink-0" aria-hidden="true">{countryFlag(item.country)}</span>
                  {/if}
                  <span class="truncate">{item.location}</span>
                </span>
                <span class="flex items-center gap-1 shrink-0">
                  <span class={LEDGER_TONE_CLASS[itemLedger.network.valueTone]}>{itemLedger.network.value}</span>
                  <span class="text-(--text-faint)" aria-hidden="true">·</span>
                  <span class={LEDGER_TONE_CLASS[itemLedger.origin.tone]}>{itemLedger.origin.value}</span>
                </span>
              </span>
            </span>
          </button>
        </li>
      {/each}
    </ul>
  </section>
{/if}
