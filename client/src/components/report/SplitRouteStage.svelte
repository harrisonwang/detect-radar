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

  // Planar non-crossing order: browser-only groups -> failed (browser) -> shared terminal group -> terminal-only group
  let browserOnlyGroups = $derived<SplitGroup[]>(view.groups.filter((g) => !g.terminalJoined));
  let sharedTerminalGroups = $derived<SplitGroup[]>(view.groups.filter((g) => g.terminalJoined));
  let hasTerminal = $derived(Boolean(terminal?.ip));
  let totalDesktopRows = $derived(
    browserOnlyGroups.length +
      (view.failed.length > 0 ? 1 : 0) +
      sharedTerminalGroups.length +
      (view.terminalGroup ? 1 : 0),
  );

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
    junction?: { x: number; y: number };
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

  function elbowUpToJunction(x0: number, y0: number, jx: number, jy: number, x1: number): string {
    const dy = jy - y0;
    const r = Math.min(6, Math.abs(dy) / 2, Math.max(2, (jx - x0) / 2));
    const sy = dy > 0 ? 1 : -1;
    return [
      `M ${x0} ${y0}`,
      `L ${jx - r} ${y0}`,
      `Q ${jx} ${y0} ${jx} ${y0 + sy * r}`,
      `L ${jx} ${jy}`,
      `M ${jx} ${jy}`,
      `L ${x1} ${jy}`,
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

    const originRight = Math.max(bx, tx);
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

      const gap = Math.max(36, hx - originRight);
      const browserTrunkX = Math.round(originRight + gap * 0.58);
      const termTrunkX = Math.round(originRight + gap * 0.28);

      if (fromBrowser) {
        nextLines.push({
          key: `b:${bKey}`,
          branchKey: bKey,
          origin: 'browser',
          dashed: isDashed,
          d: orthogonalPath(bx, by, hx, hy, browserTrunkX),
          arrow: arrowPath(hx, hy),
        });
      }

      if (fromTerminal && tRect) {
        if (fromBrowser) {
          // Shared exit at bottom of browser rows: merge cleanly at (browserTrunkX, hy) without crossing
          const d =
            ty > hy + 2
              ? elbowUpToJunction(tx, ty, browserTrunkX, hy, hx)
              : `${orthogonalPath(tx, ty, browserTrunkX, hy, termTrunkX)} L ${hx} ${hy}`;
          nextLines.push({
            key: `t:${bKey}`,
            branchKey: bKey,
            origin: 'terminal',
            dashed: false,
            d,
            arrow: arrowPath(hx, hy),
            junction: { x: browserTrunkX, y: hy },
          });
        } else {
          // Separate terminal exit strictly below all browser rows: stay on termTrunkX (< browserTrunkX)
          nextLines.push({
            key: `t:${bKey}`,
            branchKey: bKey,
            origin: 'terminal',
            dashed: false,
            d: orthogonalPath(tx, ty, hx, hy, termTrunkX),
            arrow: arrowPath(hx, hy),
          });
        }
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
  {:else if leaf.targetId === 'grok'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" aria-hidden="true">
      <circle cx="8" cy="8" r="5" />
      <path d="M3.2 12.8 12.8 3.2" />
    </svg>
  {:else if leaf.targetId === 'perplexity'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" aria-hidden="true">
      <path d="M8 2.2v11.6M3.2 4.5L8 8l4.8-3.5v7L8 8l-4.8 3.5z" />
    </svg>
  {:else if leaf.targetId === 'bytedance'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
      <path d="M3.2 5.2v6.6M6.4 3.4v9.2M9.6 6.2v5.4M12.8 4.2v8.2" />
    </svg>
  {:else if leaf.targetId === 'netease'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" aria-hidden="true">
      <circle cx="8" cy="8" r="5.3" />
      <path d="M6.2 9.8a2.1 2.1 0 1 1 3.3-1.7c0 1.4-1.1 2.4-2.4 2.4" />
    </svg>
  {:else if leaf.targetId === 'npm'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" aria-hidden="true">
      <rect x="2.5" y="4.2" width="11" height="7.6" rx="1" />
      <path d="M6 11.8V7h2.5v4.8" />
    </svg>
  {:else if leaf.targetId === 'aws'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M8 2.4 13 5.2v5.6L8 13.6 3 10.8V5.2L8 2.4Z" />
      <path d="M3 5.2 8 8l5-2.8M8 8v5.6" />
    </svg>
  {:else if leaf.targetId === 'notion'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" aria-hidden="true">
      <rect x="3" y="2.6" width="10" height="10.8" rx="1.5" />
      <path d="M6 10.8V5.2l4 5.6V5.2" />
    </svg>
  {:else if leaf.targetId === 'linuxdo' || leaf.targetId === 'nodeseek' || leaf.targetId === 'v2ex'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="2.3" y="3" width="11.4" height="10" rx="2" />
      <path d="m5.2 6.4 1.9 1.6-1.9 1.6M8.6 9.8h2.2" />
    </svg>
  {:else if leaf.targetId === 'producthunt'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="8" cy="8" r="5.5" />
      <path d="M6.4 10.8V5.3h2.1a1.65 1.65 0 0 1 0 3.3H6.4" />
    </svg>
  {:else if leaf.targetId === 'paypal' || leaf.targetId === 'wise'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="2.2" y="3.8" width="11.6" height="8.4" rx="1.6" />
      <path d="M2.2 6.8h11.6M5 9.8h2.4" />
    </svg>
  {:else if leaf.targetId === 'okx' || leaf.targetId === 'coinbase' || leaf.targetId === 'polymarket'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" aria-hidden="true">
      <path d="M8 2.3 13.2 8 8 13.7 2.8 8 8 2.3Z" />
      <circle cx="8" cy="8" r="1.6" />
    </svg>
  {:else if leaf.targetId === 'x'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M9.3 6.9 13.5 2h-1L8.8 6.2 5.9 2H2.5l4.4 6.4L2.5 13.5h1l3.9-4.5 3.1 4.5h3.4L9.3 6.9Zm-1.4 1.6-.4-.6L4 2.8h1.5l2.9 4.1.4.6 3.7 5.3H11L7.9 8.5Z" />
    </svg>
  {:else if leaf.targetId === 'discord'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" aria-hidden="true">
      <path d="M4.2 4.4c2.4-1 5.2-1 7.6 0 .9 2.1 1.2 4.3.9 6.6-1 .8-2.1 1.3-3.2 1.6l-.6-1.1c-.6.1-1.2.1-1.8 0l-.6 1.1c-1.1-.3-2.2-.8-3.2-1.6-.3-2.3 0-4.5.9-6.6Z" />
      <circle cx="6.3" cy="8.2" r="0.8" fill="currentColor" stroke="none" />
      <circle cx="9.7" cy="8.2" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  {:else}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" aria-hidden="true">
      <circle cx="8" cy="8" r="5.5" />
      <path d="M2.6 8h10.8M8 2.5c1.7 1.6 1.7 9.4 0 11M8 2.5c-1.7 1.6-1.7 9.4 0 11" />
    </svg>
  {/if}
{/snippet}

{#snippet desktopBranchRow(g: SplitGroup)}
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
            {#if line.junction}
              <circle class="sr-junction" cx={line.junction.x} cy={line.junction.y} r="2" />
            {/if}
          </g>
        {/each}
      </svg>
    {/if}

    <div class="sr-origins" class:is-spread={hasTerminal && totalDesktopRows >= 2}>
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
      {#each browserOnlyGroups as g (g.key)}
        {@render desktopBranchRow(g)}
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

      {#each sharedTerminalGroups as g (g.key)}
        {@render desktopBranchRow(g)}
      {/each}

      {#if view.terminalGroup}
        {@render desktopBranchRow(view.terminalGroup)}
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
