<script lang="ts">
  import { tick } from 'svelte';
  import { getMessages, type Locale } from '../../i18n';
  import { maskIP } from '../../lib/ipDisplay';
  import type { IdentityReadout } from '../../lib/report';
  import {
    buildSplitView,
    countryFlag,
    type SplitGroup,
    type SplitLeaf,
    type SplitResults,
    type SplitStatus,
  } from '../../lib/splitRoute';
  import type { CompareEndpoint } from '../../lib/types';

  interface Props {
    locale?: Locale;
    status: SplitStatus;
    results: SplitResults;
    finishedAt?: number | null;
    identity: IdentityReadout;
    terminal?: CompareEndpoint | null;
    revealed?: boolean;
    onRetest?: () => void;
    onClose?: () => void;
  }

  let {
    locale = 'zh-CN',
    status,
    results,
    finishedAt = null,
    identity,
    terminal = null,
    revealed = true,
    onRetest,
    onClose,
  }: Props = $props();

  let m = $derived(getMessages(locale));
  let s = $derived(m.home.identity.split);
  let hCopy = $derived(m.home.history);

  let view = $derived(
    buildSplitView({
      results,
      identity,
      terminal,
      locale,
      finished: status === 'done',
    }),
  );

  let allBranches = $derived<SplitGroup[]>([
    ...view.groups,
    ...(view.terminalGroup ? [view.terminalGroup] : []),
  ]);
  let hasTerminal = $derived(Boolean(terminal?.ip));

  interface ActiveFocus {
    id: string;
    branchKey: string;
    origin: 'browser' | 'terminal' | 'both' | 'none';
    headline: string;
    ip: string;
    meta: string;
  }

  let hoveredFocus = $state<ActiveFocus | null>(null);
  let pinnedFocus = $state<ActiveFocus | null>(null);
  let activeFocus = $derived(pinnedFocus ?? hoveredFocus);

  let stageEl = $state<HTMLDivElement | null>(null);
  let graphEl = $state<HTMLDivElement | null>(null);
  let browserOriginEl = $state<HTMLDivElement | null>(null);
  let terminalOriginEl = $state<HTMLDivElement | null>(null);
  let tipStyle = $state('left: 0px; top: 0px;');

  interface ConnectorLine {
    key: string;
    branchKey: string;
    origin: 'browser' | 'terminal';
    dashed: boolean;
    d: string;
    arrow: string;
  }

  let svgW = $state(0);
  let svgH = $state(0);
  let lines = $state<ConnectorLine[]>([]);

  function formatDisplayIP(ip: string): string {
    if (!ip) return '';
    return revealed ? ip : maskIP(ip);
  }

  function buildGroupMeta(g: SplitGroup): string {
    const flag = countryFlag(g.countryCode);
    const placePart = `${flag ? `${flag} ` : ''}${g.place}`.trim();
    const asnPart = g.asn ? ` (${g.asn})` : '';
    const parts = [`${placePart}${asnPart}`.trim()];
    if (g.isSelf) parts.push(s.sameAsSite);
    return parts.filter(Boolean).join(' · ');
  }

  function focusForGroup(g: SplitGroup): ActiveFocus {
    const browserHas = view.groups.some((bg) => bg.key === g.key);
    const origin: ActiveFocus['origin'] =
      browserHas && g.terminalJoined ? 'both' : g.terminalJoined ? 'terminal' : 'browser';
    return {
      id: `group:${g.key}`,
      branchKey: g.key,
      origin,
      headline: '',
      ip: formatDisplayIP(g.ip),
      meta: buildGroupMeta(g),
    };
  }

  function focusForLeaf(g: SplitGroup, leaf: SplitLeaf): ActiveFocus {
    const isTerm = leaf.kind === 'terminal';
    return {
      id: `leaf:${g.key}:${leaf.key}`,
      branchKey: g.key,
      origin: isTerm ? 'terminal' : 'browser',
      headline: isTerm ? s.terminalSees : s.sees(leaf.label),
      ip: formatDisplayIP(g.ip),
      meta: buildGroupMeta(g),
    };
  }

  function focusForFailed(leaf: SplitLeaf): ActiveFocus {
    return {
      id: `failed:${leaf.key}`,
      branchKey: '__failed__',
      origin: 'browser',
      headline: leaf.label,
      ip: '',
      meta: s.unreachableHint,
    };
  }

  function positionTip(anchor: HTMLElement | null) {
    if (!anchor || !stageEl) return;
    const sRect = stageEl.getBoundingClientRect();
    const aRect = anchor.getBoundingClientRect();
    const maxLeft = Math.max(0, sRect.width - 280);
    const left = Math.max(0, Math.min(aRect.left - sRect.left, maxLeft));
    const top = aRect.bottom - sRect.top + 6;
    tipStyle = `left: ${Math.round(left)}px; top: ${Math.round(top)}px;`;
  }

  function enterFocus(f: ActiveFocus, el: HTMLElement, pointerType?: string) {
    if (pointerType === 'touch') return;
    hoveredFocus = f;
    if (!pinnedFocus) positionTip(el);
  }

  function leaveFocus(f: ActiveFocus, pointerType?: string) {
    if (pointerType === 'touch') return;
    if (hoveredFocus?.id === f.id) hoveredFocus = null;
  }

  function togglePin(f: ActiveFocus, el: HTMLElement, e: MouseEvent) {
    e.stopPropagation();
    if (pinnedFocus?.id === f.id) {
      pinnedFocus = null;
      hoveredFocus = null;
      return;
    }
    pinnedFocus = f;
    positionTip(el);
  }

  function orthogonalPath(x0: number, y0: number, x1: number, y1: number, midX: number): string {
    const dy = y1 - y0;
    if (Math.abs(dy) < 2) {
      return `M ${x0} ${y0} L ${x1} ${y1}`;
    }
    const r = Math.min(6, Math.abs(dy) / 2, Math.max(2, (midX - x0) / 2), Math.max(2, (x1 - midX) / 2));
    const sy = dy > 0 ? 1 : -1;
    return [
      `M ${x0} ${y0}`,
      `L ${midX - r} ${y0}`,
      `Q ${midX} ${y0} ${midX} ${y0 + sy * r}`,
      `L ${midX} ${y1 - sy * r}`,
      `Q ${midX} ${y1} ${midX + r} ${y1}`,
      `L ${x1} ${y1}`,
    ].join(' ');
  }

  function arrowPath(x1: number, y1: number): string {
    return `M ${x1 - 5} ${y1 - 3.5} L ${x1} ${y1} L ${x1 - 5} ${y1 + 3.5}`;
  }

  function measureLines() {
    if (!graphEl || !browserOriginEl) {
      lines = [];
      return;
    }
    const gRect = graphEl.getBoundingClientRect();
    if (gRect.width <= 0 || gRect.height <= 0) {
      lines = [];
      return;
    }
    svgW = Math.round(gRect.width);
    svgH = Math.round(gRect.height);

    const bRect = browserOriginEl.getBoundingClientRect();
    const bx = Math.round(bRect.right - gRect.left + 4);
    const by = Math.round(bRect.top + bRect.height / 2 - gRect.top);

    const tRect = terminalOriginEl?.getBoundingClientRect() ?? null;
    const tx = tRect ? Math.round(tRect.right - gRect.left + 4) : bx;
    const ty = tRect ? Math.round(tRect.top + tRect.height / 2 - gRect.top) : by;

    const headEls = graphEl.querySelectorAll<HTMLElement>('[data-sr-head]');
    const nextLines: ConnectorLine[] = [];

    headEls.forEach((headEl) => {
      const bKey = headEl.dataset.srHead ?? '';
      const fromBrowser = headEl.dataset.srBrowser === 'true';
      const fromTerminal = headEl.dataset.srTerminal === 'true';
      const isDashed = headEl.dataset.srDashed === 'true';

      const hRect = headEl.getBoundingClientRect();
      const hx = Math.round(hRect.left - gRect.left - 5);
      const hy = Math.round(hRect.top + hRect.height / 2 - gRect.top);
      const trunkX = Math.round(bx + Math.max(16, (hx - bx) * 0.45));

      if (fromBrowser) {
        nextLines.push({
          key: `b:${bKey}`,
          branchKey: bKey,
          origin: 'browser',
          dashed: isDashed,
          d: orthogonalPath(bx, by, hx, hy, trunkX),
          arrow: arrowPath(hx, hy),
        });
      }
      if (fromTerminal && tRect) {
        const termTrunkX = fromBrowser ? Math.min(hx - 10, trunkX + 12) : trunkX;
        nextLines.push({
          key: `t:${bKey}`,
          branchKey: bKey,
          origin: 'terminal',
          dashed: false,
          d: orthogonalPath(tx, ty, hx, hy, termTrunkX),
          arrow: arrowPath(hx, hy),
        });
      }
    });

    lines = nextLines;
  }

  function isLineHighlighted(line: ConnectorLine): boolean {
    if (!activeFocus || activeFocus.branchKey !== line.branchKey) return false;
    if (activeFocus.origin === 'both') return true;
    return activeFocus.origin === line.origin;
  }

  let highlightBrowser = $derived(
    Boolean(activeFocus && (activeFocus.origin === 'browser' || activeFocus.origin === 'both')),
  );
  let highlightTerminal = $derived(
    Boolean(activeFocus && (activeFocus.origin === 'terminal' || activeFocus.origin === 'both')),
  );

  let orderedLines = $derived(
    [...lines].sort((a, b) => Number(isLineHighlighted(a)) - Number(isLineHighlighted(b))),
  );

  let elapsedLabel = $derived.by(() => {
    if (!finishedAt) return '';
    const mins = Math.floor((Date.now() - finishedAt) / 60000);
    return mins < 1 ? hCopy.justNow : hCopy.minsAgo(mins);
  });

  $effect(() => {
    void view;
    void status;
    void hasTerminal;
    void revealed;
    pinnedFocus = null;
    hoveredFocus = null;
    void tick().then(measureLines);
  });

  $effect(() => {
    if (!graphEl || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measureLines());
    ro.observe(graphEl);
    return () => ro.disconnect();
  });
</script>

<svelte:window
  onclick={(e) => {
    const target = e.target as Node;
    if (pinnedFocus && stageEl && !stageEl.contains(target)) {
      pinnedFocus = null;
    }
  }}
  onkeydown={(e) => {
    if (e.key === 'Escape' && (pinnedFocus || hoveredFocus)) {
      pinnedFocus = null;
      hoveredFocus = null;
    }
  }}
/>

{#snippet siteMark(leaf: SplitLeaf)}
  {#if leaf.kind === 'self'}
    <span class="sr-self-dot" aria-hidden="true"></span>
  {:else if leaf.kind === 'terminal'}
    <span class="tc-charm-prompt text-[10px]" aria-hidden="true">&gt;_</span>
  {:else if leaf.targetId === 'chatgpt'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" aria-hidden="true">
      <circle cx="8" cy="8" r="5.2" />
      <path d="M8 2.8v10.4M3.5 5.4l9 5.2M12.5 5.4l-9 5.2" />
    </svg>
  {:else if leaf.targetId === 'claude'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" aria-hidden="true">
      <path d="M8 2.3v11.4M2.3 8h11.4M4 4l8 8M12 4l-8 8" />
    </svg>
  {:else if leaf.targetId === 'perplexity'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" aria-hidden="true">
      <path d="M8 2.2v11.6M3.2 4.5L8 8l4.8-3.5v7L8 8l-4.8 3.5z" />
    </svg>
  {:else if leaf.targetId === 'x'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M9.3 6.9 13.5 2h-1L8.8 6.2 5.9 2H2.5l4.4 6.4L2.5 13.5h1l3.9-4.5 3.1 4.5h3.4L9.3 6.9Zm-1.4 1.6-.4-.6L4 2.8h1.5l2.9 4.1.4.6 3.7 5.3H11L7.9 8.5Z" />
    </svg>
  {:else if leaf.targetId === 'cloudflare' || leaf.targetId === 'cfcn'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" aria-hidden="true">
      <path d="M4.2 11.8h7.9a2.5 2.5 0 0 0 .4-4.96A3.8 3.8 0 0 0 5.1 5.9a2.8 2.8 0 0 0-.9 5.9Z" />
    </svg>
  {:else}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" aria-hidden="true">
      <circle cx="8" cy="8" r="5.5" />
      <path d="M2.6 8h10.8M8 2.5c1.7 1.6 1.7 9.4 0 11M8 2.5c-1.7 1.6-1.7 9.4 0 11" />
    </svg>
  {/if}
{/snippet}

<div class="sr-stage" bind:this={stageEl}>
  <div class="flex flex-wrap items-center justify-between gap-2">
    <div class="flex items-center gap-2 min-w-0">
      <span class="text-xs font-mono text-(--slate-400) tracking-wider">{s.title}</span>
      {#if status === 'running'}
        <span class="text-xs font-mono text-(--slate-500) tnum">· {s.progress(view.done, view.total)}</span>
      {/if}
    </div>

    <div class="flex items-center gap-1.5 shrink-0">
      {#if status === 'done'}
        {#if elapsedLabel}
          <span class="text-[11px] text-(--slate-500)">{elapsedLabel}</span>
          <span class="text-(--slate-700)">·</span>
        {/if}
        <button type="button" class="tc-subtle-btn" onclick={() => onRetest?.()}>
          <i class="fa-solid fa-rotate-right text-[10px]" aria-hidden="true"></i>
          <span>{s.retest}</span>
        </button>
      {/if}
      {#if onClose}
        <button type="button" class="tc-icon-close" aria-label={m.common.close} onclick={() => onClose?.()}>
          <i class="fa-solid fa-xmark text-xs" aria-hidden="true"></i>
        </button>
      {/if}
    </div>
  </div>

  {#if status === 'done' && view.summary}
    <p class="mt-1.5 text-xs text-(--slate-300) leading-relaxed">{view.summary}</p>
  {/if}

  <!-- Desktop SVG Fork Diagram (>= 640px) -->
  <div class="sr-desktop-graph mt-3.5" bind:this={graphEl}>
    {#if svgW > 0 && svgH > 0}
      <svg class="sr-svg" width={svgW} height={svgH} viewBox="0 0 {svgW} {svgH}" aria-hidden="true">
        {#each orderedLines as line (line.key)}
          {@const active = isLineHighlighted(line)}
          {@const dimmed = Boolean(activeFocus) && !active}
          <g class="sr-connector" class:is-active={active} class:is-dimmed={dimmed}>
            <path
              d={line.d}
              fill="none"
              stroke-dasharray={line.dashed ? '3.5 3.5' : undefined}
            />
            {#if line.arrow}
              <path d={line.arrow} fill="none" />
            {/if}
          </g>
        {/each}
      </svg>
    {/if}

    <div class="sr-origins">
      <div class="sr-origin-pill" class:is-active={highlightBrowser} bind:this={browserOriginEl}>
        <i class="fa-regular fa-window-maximize text-[10px] text-(--slate-400)" aria-hidden="true"></i>
        <span>{s.browser}</span>
      </div>
      {#if hasTerminal}
        <div class="sr-origin-pill" class:is-active={highlightTerminal} bind:this={terminalOriginEl}>
          <span class="tc-charm-prompt" aria-hidden="true">&gt;_</span>
          <span>{s.terminal}</span>
        </div>
      {/if}
    </div>

    <div class="sr-branches">
      {#each allBranches as g (g.key)}
        {@const fromBrowser = view.groups.some((bg) => bg.key === g.key)}
        {@const branchActive = activeFocus?.branchKey === g.key}
        {@const branchDimmed = Boolean(activeFocus) && !branchActive}
        <div class="sr-branch" class:is-dimmed={branchDimmed}>
          <button
            type="button"
            class="sr-exit-head"
            class:is-active={branchActive}
            data-sr-head={g.key}
            data-sr-browser={fromBrowser}
            data-sr-terminal={g.terminalJoined}
            data-sr-dashed="false"
            onpointerenter={(e) => enterFocus(focusForGroup(g), e.currentTarget, e.pointerType)}
            onpointerleave={(e) => leaveFocus(focusForGroup(g), e.pointerType)}
            onclick={(e) => togglePin(focusForGroup(g), e.currentTarget, e)}
          >
            {#if countryFlag(g.countryCode)}
              <span class="emoji">{countryFlag(g.countryCode)}</span>
            {/if}
            <span class="font-medium text-(--slate-200)">{g.place}</span>
          </button>

          <div class="sr-leaves">
            {#each g.leaves as leaf (leaf.key)}
              {@const lf = focusForLeaf(g, leaf)}
              {@const leafSelected = activeFocus?.id === lf.id || activeFocus?.id === `group:${g.key}`}
              <button
                type="button"
                class="sr-leaf-pill"
                class:is-active={leafSelected}
                class:is-self={leaf.kind === 'self'}
                onpointerenter={(e) => enterFocus(lf, e.currentTarget, e.pointerType)}
                onpointerleave={(e) => leaveFocus(lf, e.pointerType)}
                onclick={(e) => togglePin(lf, e.currentTarget, e)}
              >
                {@render siteMark(leaf)}
                <span>{leaf.label}</span>
              </button>
            {/each}
          </div>
        </div>
      {/each}

      {#if view.failed.length > 0}
        {@const failActive = activeFocus?.branchKey === '__failed__'}
        {@const failDimmed = Boolean(activeFocus) && !failActive}
        <div class="sr-branch" class:is-dimmed={failDimmed}>
          <span
            class="sr-exit-head is-muted"
            data-sr-head="__failed__"
            data-sr-browser="true"
            data-sr-terminal="false"
            data-sr-dashed="true"
          >
            <span class="sr-hollow-dot" aria-hidden="true"></span>
            <span>{s.unreachable}</span>
          </span>
          <div class="sr-leaves">
            {#each view.failed as leaf (leaf.key)}
              {@const ff = focusForFailed(leaf)}
              <button
                type="button"
                class="sr-leaf-pill is-muted"
                class:is-active={activeFocus?.id === ff.id}
                onpointerenter={(e) => enterFocus(ff, e.currentTarget, e.pointerType)}
                onpointerleave={(e) => leaveFocus(ff, e.pointerType)}
                onclick={(e) => togglePin(ff, e.currentTarget, e)}
              >
                {@render siteMark(leaf)}
                <span>{leaf.label}</span>
              </button>
            {/each}
          </div>
        </div>
      {/if}
    </div>
  </div>

  <!-- Mobile Tree View (< 640px) -->
  <div class="sr-mobile-tree mt-3">
    <div class="sr-tree-group">
      <div class="sr-tree-origin">
        <i class="fa-regular fa-window-maximize text-[10px] text-(--slate-400)" aria-hidden="true"></i>
        <span>{s.browser}</span>
      </div>
      <div class="sr-tree-children">
        {#each view.groups as g, idx (g.key)}
          {@const isLast = idx === view.groups.length - 1 && view.failed.length === 0}
          <div class="sr-tree-item" class:is-last={isLast}>
            <button
              type="button"
              class="sr-exit-head"
              onclick={(e) => togglePin(focusForGroup(g), e.currentTarget, e)}
            >
              {#if countryFlag(g.countryCode)}
                <span class="emoji">{countryFlag(g.countryCode)}</span>
              {/if}
              <span class="font-medium text-(--slate-200)">{g.place}</span>
            </button>
            <div class="sr-leaves mt-1.5">
              {#each g.leaves.filter((l) => l.kind !== 'terminal') as leaf (leaf.key)}
                {@const lf = focusForLeaf(g, leaf)}
                <button
                  type="button"
                  class="sr-leaf-pill"
                  class:is-active={activeFocus?.id === lf.id}
                  class:is-self={leaf.kind === 'self'}
                  onclick={(e) => togglePin(lf, e.currentTarget, e)}
                >
                  {@render siteMark(leaf)}
                  <span>{leaf.label}</span>
                </button>
              {/each}
            </div>
          </div>
        {/each}

        {#if view.failed.length > 0}
          <div class="sr-tree-item is-last is-dashed">
            <span class="sr-exit-head is-muted">
              <span class="sr-hollow-dot" aria-hidden="true"></span>
              <span>{s.unreachable}</span>
            </span>
            <div class="sr-leaves mt-1.5">
              {#each view.failed as leaf (leaf.key)}
                {@const ff = focusForFailed(leaf)}
                <button
                  type="button"
                  class="sr-leaf-pill is-muted"
                  class:is-active={activeFocus?.id === ff.id}
                  onclick={(e) => togglePin(ff, e.currentTarget, e)}
                >
                  {@render siteMark(leaf)}
                  <span>{leaf.label}</span>
                </button>
              {/each}
            </div>
          </div>
        {/if}
      </div>
    </div>

    {#if hasTerminal}
      {@const termTarget = view.terminalGroup ?? view.groups.find((g) => g.terminalJoined) ?? null}
      {#if termTarget}
        <div class="sr-tree-group mt-2.5">
          <div class="sr-tree-origin">
            <span class="tc-charm-prompt" aria-hidden="true">&gt;_</span>
            <span>{s.terminal}</span>
          </div>
          <div class="sr-tree-children">
            <div class="sr-tree-item is-last">
              <button
                type="button"
                class="sr-exit-head"
                onclick={(e) => togglePin(focusForGroup(termTarget), e.currentTarget, e)}
              >
                {#if countryFlag(termTarget.countryCode)}
                  <span class="emoji">{countryFlag(termTarget.countryCode)}</span>
                {/if}
                <span class="font-medium text-(--slate-200)">{termTarget.place}</span>
              </button>
              <div class="sr-leaves mt-1.5">
                {#each termTarget.leaves.filter((l) => l.kind === 'terminal') as leaf (leaf.key)}
                  {@const lf = focusForLeaf(termTarget, leaf)}
                  <button
                    type="button"
                    class="sr-leaf-pill"
                    class:is-active={activeFocus?.id === lf.id}
                    onclick={(e) => togglePin(lf, e.currentTarget, e)}
                  >
                    {@render siteMark(leaf)}
                    <span>{leaf.label}</span>
                  </button>
                {/each}
              </div>
            </div>
          </div>
        </div>
      {/if}
    {/if}
  </div>

  {#if status === 'running' && view.pending.length > 0}
    <div class="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] text-(--slate-500)">
      <span>⋯ {s.waiting}</span>
      {#each view.pending as leaf (leaf.key)}
        <span class="sr-pending-pill">
          {@render siteMark(leaf)}
          <span>{leaf.label}</span>
        </span>
      {/each}
    </div>
  {/if}

  {#if activeFocus}
    <div class="sr-tip" role="tooltip" style={tipStyle}>
      {#if activeFocus.headline || activeFocus.ip}
        <div class="flex flex-wrap items-baseline gap-1.5">
          {#if activeFocus.headline}
            <span class="text-(--slate-400)">{activeFocus.headline}</span>
          {/if}
          {#if activeFocus.ip}
            <span class="font-mono font-semibold text-white break-all">{activeFocus.ip}</span>
          {/if}
        </div>
      {/if}
      {#if activeFocus.meta}
        <div class="text-(--slate-300)" class:mt-1={Boolean(activeFocus.headline || activeFocus.ip)}>
          {activeFocus.meta}
        </div>
      {/if}
    </div>
  {/if}
</div>
