<script lang="ts">
  import { getLocaleConfig, getMessages, localePath, type Locale } from '../../i18n';
  import { trackEvent } from '../../lib/analytics';
  import { displayIP, displayIPsInText } from '../../lib/ipDisplay';
  import { countryFlag, type SplitCategory, type SplitDrift, type SplitView } from '../../lib/splitRoute';
  import type { TerminalDiagnostics } from '../../lib/types';
  import {
    buildMobileGroupLayout,
    formatDriftTag,
    type createSplitFocusBuilders,
    type SplitActiveFocus,
    type SplitStageModel,
  } from '../../features/split-route/splitStageViewModel';
  import Icon from '../Icon.svelte';
  import SplitRouteMobileTerminalCard from './SplitRouteMobileTerminalCard.svelte';

  interface Props {
    locale: Locale;
    view: SplitView;
    model: SplitStageModel;
    hasTerminal: boolean;
    terminalDiagnostics: TerminalDiagnostics | null;
    revealed: boolean;
    drifts: Map<string, SplitDrift>;
    pinnedFocus: SplitActiveFocus | null;
    expandedMobileGroups: Record<string, boolean>;
    focus: ReturnType<typeof createSplitFocusBuilders>;
    onCopyIP?: (ip: string) => void;
    onUpgradeAI?: () => void;
    onToggleExpand: (groupKey: string) => void;
    onToggleFocus: (f: SplitActiveFocus, e: MouseEvent) => void;
    onCloseFocus: () => void;
  }

  let {
    locale,
    view,
    model,
    hasTerminal,
    terminalDiagnostics,
    revealed,
    drifts,
    pinnedFocus,
    expandedMobileGroups,
    focus,
    onCopyIP,
    onUpgradeAI,
    onToggleExpand,
    onToggleFocus,
    onCloseFocus,
  }: Props = $props();

  let m = $derived(getMessages(locale));
  let s = $derived(m.split);
  let isWide = $derived(getLocaleConfig(locale).isWideLabels);
</script>

{#snippet detailDrawer(cardFocus: SplitActiveFocus, monoMeta = false)}
  <div class="sr-mcard-detail">
    <div class="min-w-0 flex-1">
      <div class="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs">
        <span class="font-medium text-(--text-strong)">{cardFocus.headline}</span>
        {#if cardFocus.meta}
          <span class="{monoMeta ? 'text-(--text-secondary) whitespace-pre-line font-mono tnum' : 'text-(--text-secondary)'}">
            {displayIPsInText(cardFocus.meta, revealed)}
          </span>
        {/if}
      </div>
      {#if cardFocus.subNote}
        <p class="mt-1 text-xs text-(--text-muted) whitespace-pre-line leading-relaxed">{cardFocus.subNote}</p>
      {/if}
      {#if cardFocus.driftNote}
        <p class="mt-1 text-xs leading-relaxed" style="color: var(--warn)">
          {displayIPsInText(cardFocus.driftNote, revealed)}
        </p>
      {/if}
    </div>
    <button
      type="button"
      class="sr-mcard-detail-close"
      aria-label={m.common.close}
      onclick={(e) => {
        e.stopPropagation();
        onCloseFocus();
      }}
    >
      <Icon name="xmark" class="text-[11px]" />
    </button>
  </div>
{/snippet}

<div class="sr-mobile-cards">
  {#if model.terminalExitGroup}
    <div class="sr-msection-label">
      <Icon name="window-maximize" class="text-[10px] text-(--text-muted)" />
      <span>{s.browser}</span>
    </div>
  {/if}

  <div class="sr-mcard-list">
    {#each model.mobileGroups as g (g.key)}
      {@const layout = buildMobileGroupLayout(g, locale, drifts, expandedMobileGroups)}
      {@const siteCount = g.leaves.filter((l) => l.kind !== 'terminal').length || g.bypassLeaves.length}
      {@const hasBypass = g.bypassLeaves.length > 0}
      {@const cardFocus = pinnedFocus && pinnedFocus.branchKey === `browser:${g.key}` && pinnedFocus.headline ? pinnedFocus : null}
      {@const isTerminalLinked = Boolean(hasTerminal && g.terminalJoined)}
      <article
        class="sr-mcard"
        class:is-leak={hasBypass}
        class:is-linked={isTerminalLinked && model.terminalSameExit}
        class:is-linked-warn={isTerminalLinked && !model.terminalSameExit}
      >
        <header class="sr-mcard-head">
          <div class="sr-mcard-row1">
            <div class="sr-mcard-title">
              {#if countryFlag(g.countryCode)}
                <span class="emoji shrink-0">{countryFlag(g.countryCode)}</span>
              {/if}
              <span class="sr-mcard-place">{g.place}</span>
              {#if g.isWarp}<span class="sr-exit-tag is-warp" title={s.warpTooltip}>WARP</span>{/if}
              {#if hasBypass}<span class="sr-exit-tag is-leak">{s.h3BypassLabel}</span>{/if}
            </div>
            <div class="sr-mcard-stats">
              <span class="tnum">{s.mobileSiteCount(siteCount)}</span>
              {#if typeof g.avgLatencyMs === 'number'}
                <span class="sr-msep" aria-hidden="true">·</span>
                <span class="font-mono tnum text-(--text-muted)">{s.page.latencyLabel(g.avgLatencyMs)}</span>
              {/if}
              {#if g.ip && onCopyIP}
                <button
                  type="button"
                  class="sr-mcard-copy"
                  title={s.page.copyIPTooltip}
                  aria-label={s.page.copyIPTooltip}
                  onclick={(e) => {
                    e.stopPropagation();
                    onCopyIP(g.ip);
                  }}
                >
                  <Icon name="copy" class="text-[11px]" />
                </button>
              {/if}
              {#if g.ip}
                <a
                  href={`${localePath('/ip/', locale)}?q=${encodeURIComponent(g.ip)}`}
                  class="sr-mcard-copy"
                  title={m.common.lookupIpTooltip}
                  aria-label={m.common.lookupIpTooltip}
                  onclick={(e) => {
                    e.stopPropagation();
                    trackEvent('tool-open', { from: 'split', to: 'ip', source: 'exit' });
                  }}
                >
                  <Icon name="crosshairs" class="text-[11px]" />
                </a>
              {/if}
            </div>
          </div>
          <div class="sr-mcard-sub">
            {#if g.ip}<span class="font-mono">{displayIP(g.ip, revealed)}</span>{/if}
            {#if g.asn}
              <span class="sr-msep" aria-hidden="true">·</span>
              <span class="font-mono">{g.asn}</span>
            {/if}
            {#if g.isIPv6}
              <span class="sr-msep" aria-hidden="true">·</span>
              <span class="font-mono">IPv6</span>
            {/if}
          </div>
        </header>

        {#if layout.visibleRows.length > 0}
          <div class="sr-mcard-body" class:is-wide={isWide}>
            {#each layout.visibleRows as row (row.key)}
              <div class="sr-mrow">
                <span class="sr-mcat" class:is-leak={row.kind === 'bypass'}>{row.label}</span>
                <div class="sr-msites">
                  {#each row.leaves as leaf (`${row.key}:${leaf.key}`)}
                    {#if row.kind === 'bypass'}
                      {@const bf = focus.bypassLeaf(g, leaf)}
                      <button
                        type="button"
                        class="sr-msite is-leak"
                        class:is-active={Boolean(pinnedFocus && pinnedFocus.id === bf.id)}
                        onclick={(e) => onToggleFocus(bf, e)}
                      >
                        <span>{leaf.label}</span>
                        <span class="sr-msite-tag font-mono">HTTP/3</span>
                      </button>
                    {:else}
                      {@const lf = focus.mobileLeaf(g, leaf)}
                      {@const drift = drifts.get(leaf.key)}
                      <button
                        type="button"
                        class="sr-msite"
                        class:is-self={leaf.kind === 'self'}
                        class:is-drifted={Boolean(drift)}
                        class:is-active={Boolean(pinnedFocus && pinnedFocus.id === lf.id)}
                        onclick={(e) => onToggleFocus(lf, e)}
                      >
                        <span>{leaf.label}</span>
                        {#if drift}<span class="sr-drift-tag">{formatDriftTag(drift)}</span>{/if}
                      </button>
                    {/if}
                  {/each}
                </div>
              </div>
            {/each}
          </div>
        {/if}

        {#if layout.canFold}
          <button type="button" class="sr-mcard-more" aria-expanded={layout.expanded} onclick={() => onToggleExpand(g.key)}>
            <span>
              {layout.expanded
                ? s.mobileCollapseRest
                : s.mobileExpandRest(layout.hiddenRows.length, layout.hiddenRows.slice(0, 3).map((r) => r.label).join('/'), layout.hiddenSiteCount)}
            </span>
            <Icon name="chevron-down" class="sr-mcard-chevron text-[10px]{layout.expanded ? ' is-open' : ''}" />
          </button>
        {/if}

        {#if cardFocus}{@render detailDrawer(cardFocus, true)}{/if}
      </article>
    {/each}

    {#if view.failed.length > 0}
      {@const failCardFocus = pinnedFocus && pinnedFocus.branchKey === 'browser:__failed__' && pinnedFocus.headline ? pinnedFocus : null}
      <article class="sr-mcard is-unreachable">
        <header class="sr-mcard-head">
          <div class="sr-mcard-row1">
            <div class="sr-mcard-title">
              <span class="sr-hollow-dot" aria-hidden="true"></span>
              <span class="sr-mcard-place text-(--text-secondary)">{s.unreachable}</span>
            </div>
            <div class="sr-mcard-stats">
              <span class="tnum text-(--text-muted)">{s.mobileSiteCount(view.failed.length)}</span>
            </div>
          </div>
        </header>
        <div class="sr-mcard-body" class:is-wide={isWide}>
          {#each model.failedRows as row (row.key)}
            <div class="sr-mrow">
              <span class="sr-mcat">{row.key === 'site' ? s.mobileCat.site : s.mobileCat[row.key as SplitCategory]}</span>
              <div class="sr-msites">
                {#each row.leaves as leaf (leaf.key)}
                  {@const ff = focus.failed(leaf)}
                  {@const drift = drifts.get(leaf.key)}
                  <button
                    type="button"
                    class="sr-msite is-muted"
                    class:is-drifted={Boolean(drift)}
                    class:is-active={Boolean(pinnedFocus && pinnedFocus.id === ff.id)}
                    onclick={(e) => onToggleFocus(ff, e)}
                  >
                    <span>{leaf.label}</span>
                    {#if drift}<span class="sr-drift-tag">{formatDriftTag(drift)}</span>{/if}
                  </button>
                {/each}
              </div>
            </div>
          {/each}
        </div>
        {#if failCardFocus}{@render detailDrawer(failCardFocus, false)}{/if}
      </article>
    {/if}
  </div>

  {#if model.terminalExitGroup}
    <SplitRouteMobileTerminalCard
      {locale}
      group={model.terminalExitGroup}
      {model}
      {terminalDiagnostics}
      {revealed}
      {pinnedFocus}
      {focus}
      {onCopyIP}
      {onUpgradeAI}
      {onToggleFocus}
      {onCloseFocus}
    />
  {/if}
</div>
