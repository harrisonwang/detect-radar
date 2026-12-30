<script lang="ts">
  import { getMessages, type Locale } from '../../i18n';
  import { guideSlugFromHref, trackEvent } from '../../lib/analytics';
  import type { DiagnosisDiffView, PartnerOffer, PersistedLeakHint } from '../../features/home';
  import Icon from '../Icon.svelte';

  interface Props {
    locale: Locale;
    diffView: DiagnosisDiffView | null;
    persistedLeakHint: PersistedLeakHint | null;
    partner: PartnerOffer | null;
    onOpenFeedback?: () => void;
    onCopyPromo?: (code: string) => void;
    onCopySummary?: () => void;
  }

  let {
    locale,
    diffView,
    persistedLeakHint,
    partner,
    onOpenFeedback,
    onCopyPromo,
    onCopySummary,
  }: Props = $props();

  let msg = $derived(getMessages(locale));
  let d = $derived(msg.home.diagnosis);
  let h = $derived(msg.home.history);
</script>

{#if diffView || onOpenFeedback}
  <div class="history-diff-bar">
    <div class="history-diff-text">
      {#if diffView}
        <span class="history-diff-label">
          <Icon name="arrow-right-arrow-left" class="text-[10px]" />
          <span>{h.comparedPrev}</span>
        </span>
        {#if diffView.kind === 'same'}
          <span class="text-(--slate-400)">{h.noChange}</span>
        {:else if diffView.kind === 'transition'}
          <span class="history-diff-flow">
            {#if diffView.strike}
              <s>{diffView.beforeText}</s>
            {:else}
              <span>{diffView.beforeText}</span>
            {/if}
            <Icon name="arrow-right" class="text-[10px]" />
            <strong style="color:{diffView.afterColor}">{diffView.afterText}</strong>
          </span>
          {#if diffView.exitNote}
            <span class="history-diff-meta">{diffView.exitNote}</span>
          {/if}
        {:else}
          <strong class="font-semibold" style="color:{diffView.color}">{diffView.text}</strong>
          {#if diffView.exitNote}
            <span class="history-diff-meta">{diffView.exitNote}</span>
          {/if}
        {/if}
      {/if}
    </div>

    {#if onOpenFeedback}
      <div class="flex items-center shrink-0 ml-auto">
        <button
          type="button"
          onclick={onOpenFeedback}
          class="min-h-7 text-xs text-(--slate-400) hover:text-(--slate-200) hover:underline underline-offset-4 transition-colors cursor-pointer whitespace-nowrap"
        >{msg.home.feedback.trigger}</button>
      </div>
    {/if}

    {#if persistedLeakHint}
      <p class="basis-full flex items-start gap-2 mt-1 rounded-lg border border-amber-400/20 bg-amber-400/[0.06] px-2.5 py-2 text-xs text-(--slate-300) leading-relaxed">
        <Icon name="circle-info" class="text-[11px] mt-0.5 shrink-0" style="color:var(--warn)" />
        <span>
          {persistedLeakHint.text}
          {#if persistedLeakHint.guideHref && persistedLeakHint.guideLabel}
            <a
              href={persistedLeakHint.guideHref}
              onclick={() => {
                const guide = guideSlugFromHref(persistedLeakHint.guideHref!);
                if (guide) trackEvent('guide-open', { from: 'home', guide, source: 'persisted-hint' });
              }}
              class="ml-1.5 font-medium text-(--radar-400) hover:underline underline-offset-4 transition-colors whitespace-nowrap"
            >{persistedLeakHint.guideLabel}</a>
          {/if}
          {#if onCopySummary}
            <span class="mx-1.5 text-(--slate-500)" aria-hidden="true">·</span>
            <button
              type="button"
              onclick={onCopySummary}
              class="font-medium text-(--slate-200) hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap cursor-pointer"
            >{h.persistedLeakCopyCta}</button>
          {/if}
        </span>
      </p>
    {/if}
  </div>
{/if}

{#if partner}
  <div class="mt-5 pt-4 border-t border-slate-800 flex items-start gap-2.5">
    <span
      class="text-[10px] font-mono px-1.5 py-1 rounded shrink-0 flex items-center gap-1"
      style="color:#38bdf8; background:rgba(56, 189, 248, 0.12)"
    >
      <span class="w-[1.25em] text-center leading-none">✦</span>{partner.badge}
    </span>

    <div class="min-w-0 flex-1">
      <span class="text-sm text-(--slate-200) leading-snug block">{partner.title}</span>
      <div class="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-(--slate-500)">
        <a
          href={partner.url}
          target="_blank"
          rel="noopener sponsored"
          onclick={() => trackEvent('partner-click', { partner: partner.id, locale })}
          class="text-(--slate-300) hover:text-white underline decoration-slate-600 hover:decoration-slate-300 underline-offset-4 transition-colors"
        >{partner.cta}</a>
        {#if partner.code}
          <span class="text-(--slate-600)">·</span>
          <button
            type="button"
            onclick={() => {
              trackEvent('partner-code-copy', { partner: partner.id, code: partner.code, locale });
              onCopyPromo?.(partner.code);
            }}
            class="inline-flex items-center gap-1.5 text-(--slate-400) hover:text-(--slate-200) transition-colors cursor-pointer"
            title={d.partnerCodeTitle}
          >
            <span>{d.partnerCodeLabel}</span>
            <code class="px-1.5 py-0.5 rounded bg-white/5 text-(--slate-300) font-mono text-[11px]">{partner.code}</code>
            <Icon name="copy" class="text-[11px]" />
          </button>
        {/if}
      </div>
    </div>
  </div>
{/if}
