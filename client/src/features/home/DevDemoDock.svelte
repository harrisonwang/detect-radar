<script lang="ts">
  import { isChineseLocale, type Locale } from '../../i18n';
  import type { DevDemoModule } from './createHomeDevDemo.svelte';

  interface Props {
    locale: Locale;
    devDemoMod: DevDemoModule;
    devDemoId: string | null;
    open: boolean;
    comparePreview: boolean;
    canPreview: boolean;
    onToggleOpen: (open: boolean) => void;
    onApplyDemo: (id: string | null, animate?: boolean) => void;
    onToggleCompare: () => void;
    onPreviewPoster: () => void;
  }

  let {
    locale,
    devDemoMod,
    devDemoId,
    open,
    comparePreview,
    canPreview,
    onToggleOpen,
    onApplyDemo,
    onToggleCompare,
    onPreviewPoster,
  }: Props = $props();

  const quickGrades = [
    ['SS', 'ss-clean'],
    ['S', 's-clean'],
    ['A', 'a-partial'],
    ['B', 'b-dc'],
    ['C', 'c-dns'],
    ['D', 'd-worst'],
    ['?', 'q-unknown'],
  ] as const;

  let isEn = $derived(!isChineseLocale(locale));
</script>

{#if open}
  <div
    class="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-24px)] rounded-xl border border-white/15 bg-slate-950/95 px-2.5 py-2 shadow-2xl backdrop-blur-md flex flex-wrap items-center justify-center gap-2 text-xs"
    data-nosnippet
    role="toolbar"
    aria-label="DEV 场景切换"
  >
    <span class="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-mono font-semibold text-[11px]">DEV</span>

    <div class="inline-flex items-center gap-0.5 rounded-lg bg-slate-900 p-0.5 border border-white/10">
      {#each quickGrades as [g, id]}
        {@const active = devDemoId === id}
        <button
          type="button"
          onclick={() => onApplyDemo(id, false)}
          class="px-2 py-1 rounded-md font-mono font-semibold transition-colors cursor-pointer {active
            ? 'bg-slate-700 text-white'
            : 'text-slate-400 hover:text-white'}"
        >{g}</button>
      {/each}
    </div>

    <select
      value={devDemoId ?? 'live'}
      onchange={(e) => {
        const val = (e.currentTarget as HTMLSelectElement).value;
        onApplyDemo(val === 'live' ? null : val, false);
      }}
      class="rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 cursor-pointer max-w-[175px]"
      aria-label="选择模拟场景"
    >
      <option value="live">{isEn ? 'Live scan (real API)' : '真实检测（本机接口）'}</option>
      {#each devDemoMod.DEV_DEMO_PRESETS as p}
        <option value={p.id}>[{p.badge}] {isEn ? p.labelEn : p.labelZh}</option>
      {/each}
    </select>

    <button
      type="button"
      disabled={!devDemoId}
      onclick={() => devDemoId && onApplyDemo(devDemoId, true)}
      class="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/10 text-slate-300 hover:text-white disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors"
    >{isEn ? 'Replay scan' : '回放扫描'}</button>

    <button
      type="button"
      disabled={!canPreview}
      onclick={onToggleCompare}
      class="px-2.5 py-1.5 rounded-lg border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed {comparePreview
        ? 'bg-sky-500/20 border-sky-400/40 text-sky-200'
        : 'bg-slate-900 border-white/10 text-slate-300 hover:text-white'}"
    >{isEn ? 'vs. prev' : '和上次比'}</button>

    <button
      type="button"
      disabled={!canPreview}
      onclick={onPreviewPoster}
      class="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/25 text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors"
    >{isEn ? 'Preview poster' : '预览海报'}</button>

    <button
      type="button"
      onclick={() => onToggleOpen(false)}
      class="px-2 py-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"
      aria-label={isEn ? 'Collapse DEV toolbar' : '收起 DEV 栏'}
      title={isEn ? 'Collapse' : '收起'}
    >✕</button>
  </div>
{:else}
  <button
    type="button"
    onclick={() => onToggleOpen(true)}
    class="fixed bottom-4 left-4 z-40 rounded-full border border-emerald-400/30 bg-slate-950/90 px-3 py-1.5 text-xs font-mono text-emerald-300 shadow-lg backdrop-blur-md hover:bg-slate-900 cursor-pointer"
    data-nosnippet
  >DEV {devDemoId ? `· ${devDemoId}` : isEn ? '· Demo' : '· 场景'}</button>
{/if}
