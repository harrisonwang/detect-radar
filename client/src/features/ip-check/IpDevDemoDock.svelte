<script lang="ts">
  import { isChineseLocale, type Locale } from '../../i18n';
  import type { IPCheckProfile } from '../../lib/ipCheck';

  type DevDemoModule = typeof import('../../lib/devDemo');

  interface Props {
    locale: Locale;
    devDemoMod: DevDemoModule;
    devDemoId: string | null;
    open: boolean;
    profile: IPCheckProfile | null;
    loading: boolean;
    onApplyPreset: (id: string, animate: boolean, asSelf: boolean) => void;
    onToggleSelf: () => void;
    onPreviewCard: () => void;
    onSetOpen: (open: boolean) => void;
  }

  let {
    locale,
    devDemoMod,
    devDemoId,
    open,
    profile,
    loading,
    onApplyPreset,
    onToggleSelf,
    onPreviewCard,
    onSetOpen,
  }: Props = $props();

  let isZh = $derived(isChineseLocale(locale));
</script>

{#if open}
  <div
    class="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-24px)] rounded-xl border border-white/15 bg-slate-950/95 px-2.5 py-1.5 shadow-2xl backdrop-blur-md flex flex-wrap sm:flex-nowrap items-center justify-center gap-1.5 text-xs"
    data-nosnippet
    role="toolbar"
    aria-label="DEV IP 场景切换"
  >
    <span class="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-mono font-semibold text-[11px] shrink-0">DEV</span>

    <div class="inline-flex items-center gap-0.5 rounded-lg bg-slate-900 p-0.5 border border-white/10 shrink-0">
      {#each devDemoMod.IP_DEV_DEMO_PRESETS as p}
        {@const active = devDemoId === p.id}
        <button
          type="button"
          onclick={() => onApplyPreset(p.id, false, false)}
          class="px-2 py-1 rounded-md font-medium whitespace-nowrap transition-colors cursor-pointer {active
            ? 'bg-slate-700 text-white'
            : 'text-slate-400 hover:text-white'}"
        >{isZh ? p.shortZh : p.shortEn}</button>
      {/each}
    </div>

    <button
      type="button"
      disabled={!profile}
      onclick={onToggleSelf}
      class="px-2 py-1.5 rounded-lg bg-slate-900 border border-white/10 text-slate-300 hover:text-white disabled:opacity-40 whitespace-nowrap cursor-pointer transition-colors"
    >{profile && profile.isSelf ? (isZh ? '指定态' : 'Lookup') : (isZh ? '本机态' : 'My IP')}</button>

    <button
      type="button"
      disabled={!devDemoId || devDemoId === 'custom'}
      onclick={() => devDemoId && devDemoId !== 'custom' && onApplyPreset(devDemoId, true, Boolean(profile && profile.isSelf))}
      class="px-2 py-1.5 rounded-lg bg-slate-900 border border-white/10 text-slate-300 hover:text-white disabled:opacity-40 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed transition-colors"
    >{isZh ? '回放' : 'Replay'}</button>

    <button
      type="button"
      disabled={!profile || loading}
      onclick={onPreviewCard}
      class="px-2 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/25 text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed transition-colors"
    >{isZh ? '分享图' : 'Card'}</button>

    <button
      type="button"
      onclick={() => onSetOpen(false)}
      class="px-1.5 py-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer shrink-0"
      aria-label={isZh ? '收起 DEV 栏' : 'Collapse DEV toolbar'}
    >✕</button>
  </div>
{:else}
  <button
    type="button"
    onclick={() => onSetOpen(true)}
    class="fixed bottom-4 left-4 z-40 rounded-full border border-emerald-400/30 bg-slate-950/90 px-3 py-1.5 text-xs font-mono text-emerald-300 shadow-lg backdrop-blur-md hover:bg-slate-900 cursor-pointer"
    data-nosnippet
  >DEV {devDemoId ? `· ${devDemoId}` : isZh ? '· IP 场景' : '· IP Demo'}</button>
{/if}
