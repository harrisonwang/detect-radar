<script lang="ts">
  import { tick } from 'svelte';
  import { fade, scale } from 'svelte/transition';
  import { getMessages, type Locale } from '../../i18n';
  import { prefersReducedMotion } from '../../lib/safeBrowser';
  import { trackEvent } from '../../lib/analytics';
  import type { FeedbackCategory } from '../../lib/types';
  import Icon from '../Icon.svelte';

  interface Props {
    locale?: Locale;
    scanId: string;
    open: boolean;
    onClose: () => void;
    onSubmit: (payload: { category: FeedbackCategory; note?: string; replyEmail?: string }) => Promise<void>;
  }
  let { locale = 'zh-CN', scanId, open, onClose, onSubmit }: Props = $props();

  let fb = $derived(getMessages(locale).home.feedback);
  let reduceMotion = $derived(prefersReducedMotion());

  let options = $derived<{ value: FeedbackCategory; label: string }[]>([
    { value: 'false_positive', label: fb.options.false_positive },
    { value: 'missed_detection', label: fb.options.missed_detection },
    { value: 'data_wrong', label: fb.options.data_wrong },
    { value: 'other', label: fb.options.other },
  ]);

  let submitting = $state(false);
  let submitted = $state(false);
  let selected = $state<FeedbackCategory | null>(null);
  let showDetails = $state(false);
  let note = $state('');
  let replyEmail = $state('');
  let submitFailed = $state(false);
  let lastScanId = '';

  let dialogEl: HTMLDivElement | undefined = $state();

  $effect(() => {
    if (scanId && scanId !== lastScanId) {
      lastScanId = scanId;
      submitted = false;
      selected = null;
      showDetails = false;
      note = '';
      submitFailed = false;
    }
  });

  function closeModal() {
    if (submitting) return;
    submitFailed = false;
    onClose();
  }

  function onKeydown(e: KeyboardEvent) {
    if (!open) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      closeModal();
      return;
    }
    if (e.key === 'Tab' && dialogEl) {
      const focusables = [...dialogEl.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
      )].filter((el) => el.offsetParent !== null);
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first || document.activeElement === dialogEl) {
          e.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  $effect(() => {
    if (!open) return;
    submitFailed = false;
    const prevActive = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    void tick().then(() => dialogEl?.focus());
    return () => {
      document.body.style.overflow = prevOverflow;
      prevActive?.focus?.();
    };
  });

  async function submit() {
    if (!selected || submitting) return;
    submitting = true;
    submitFailed = false;
    try {
      await onSubmit({ category: selected, note: note.trim() || undefined, replyEmail: replyEmail.trim() || undefined });
      trackEvent('feedback-submit', { category: selected, has_note: Boolean(note.trim()), locale });
      submitted = true;
    } catch {
      submitFailed = true;
    } finally {
      submitting = false;
    }
  }
</script>

<svelte:window onkeydown={onKeydown} />

{#if open}
  <div class="fixed inset-0 z-50 flex items-center justify-center">
    <div
      class="absolute inset-0 backdrop-blur-sm"
      style="background:var(--bg-scrim)"
      transition:fade={{ duration: reduceMotion ? 0 : 150 }}
      onclick={closeModal}
      aria-hidden="true"
    ></div>

    <div
      bind:this={dialogEl}
      role="dialog"
      aria-modal="true"
      aria-labelledby="feedback-modal-title"
      tabindex="-1"
      class="relative z-10 w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto mx-4 rounded-xl bg-(--bg-elevated) border border-(--border-default) p-5 text-(--text-primary) shadow-(--shadow-elevated) focus:outline-none"
      transition:scale={{ duration: reduceMotion ? 0 : 180, start: 0.96 }}
    >
      {#if submitted}
        <div class="text-center py-4">
          <Icon name="circle-check" class="text-2xl" style="color:var(--sig)" />
          <p id="feedback-modal-title" class="mt-3 text-sm text-(--text-primary) leading-relaxed">
            {fb.received}
          </p>
          <button
            type="button"
            onclick={closeModal}
            class="mt-4 text-xs px-4 py-1.5 rounded-lg text-(--text-muted) hover:text-(--text-strong) transition-colors cursor-pointer"
          >
            {fb.close}
          </button>
        </div>
      {:else}
        <form onsubmit={(event) => { event.preventDefault(); submit(); }}>
          <div class="flex items-start justify-between gap-3 mb-3.5">
            <div class="min-w-0">
              <p id="feedback-modal-title" class="text-base font-semibold text-(--text-strong)">
                {fb.title}
              </p>
              <p class="mt-1 text-xs text-(--text-muted) leading-relaxed">
                {fb.subtitle}
              </p>
            </div>
            <button
              type="button"
              onclick={closeModal}
              disabled={submitting}
              aria-label={fb.close}
              class="inline-flex items-center justify-center w-8 h-8 rounded-md text-(--text-muted) hover:text-(--text-strong) hover:bg-(--bg-hover-subtle) transition-colors cursor-pointer shrink-0"
            >
              ✕
            </button>
          </div>

          <div class="grid grid-cols-2 gap-2.5 mb-3">
            {#each options as opt}
              {@const active = selected === opt.value}
              <button
                type="button"
                aria-pressed={active}
                onclick={() => (selected = opt.value)}
                class="px-3 py-2.5 rounded-lg border text-xs text-left transition-colors cursor-pointer {active
                  ? 'border-(--accent-border) bg-(--accent-soft) text-(--accent) font-medium'
                  : 'border-(--border-default) bg-(--bg-hover-subtle) hover:bg-(--bg-hover-subtle) text-(--text-secondary)'}"
              >
                {opt.label}
              </button>
            {/each}
          </div>

          <div class="mb-1">
            <button
              type="button"
              aria-expanded={showDetails}
              onclick={() => (showDetails = !showDetails)}
              class="inline-flex items-center gap-1.5 text-xs text-(--text-muted) hover:text-(--text-primary) transition-colors cursor-pointer py-1"
            >
              <Icon name="chevron-right" class={`text-[9px] transition-transform duration-150${showDetails ? ' rotate-90' : ''}`} />
              <span>{fb.detailsToggle}</span>
            </button>

            {#if showDetails}
              <div class="mt-2 rounded-lg bg-(--bg-inset) border border-(--border-default) overflow-hidden focus-within:border-(--accent-border-hover) transition-colors">
                <textarea
                  bind:value={note}
                  maxlength="500"
                  rows="3"
                  aria-label={fb.notePlaceholder}
                  placeholder={fb.notePlaceholder}
                  class="w-full bg-transparent px-3 py-2.5 text-xs leading-relaxed text-(--text-primary) placeholder:text-(--text-dim) focus:outline-none resize-none block"
                ></textarea>
                <div class="border-t border-(--border-subtle) bg-(--bg-hover-subtle) px-3 py-2 flex items-center gap-2">
                  <Icon name="envelope" class="text-xs text-(--text-muted) shrink-0" />
                  <input
                    type="email"
                    autocomplete="email"
                    maxlength="254"
                    bind:value={replyEmail}
                    aria-label={fb.emailPlaceholder}
                    placeholder={fb.emailPlaceholder}
                    class="w-full bg-transparent text-xs text-(--text-primary) placeholder:text-(--text-dim) focus:outline-none"
                  />
                </div>
              </div>
            {/if}
          </div>

          {#if submitFailed}
            <p role="alert" class="mt-2 text-xs flex items-center gap-1.5" style="color:var(--leak)">
              <Icon name="triangle-exclamation" /> {fb.failed}
            </p>
          {/if}

          <div class="mt-4 flex items-center justify-end gap-2">
            <button
              type="button"
              onclick={closeModal}
              disabled={submitting}
              class="px-3 py-1.5 text-xs text-(--text-muted) hover:text-(--text-primary) transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {fb.cancel}
            </button>
            <button
              type="submit"
              disabled={!selected || submitting}
              class="px-4 py-1.5 rounded-lg bg-(--accent-strong) hover:bg-(--accent) text-(--text-on-accent) text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {#if submitting}
                <Icon name="spinner" class="animate-spin" /> {fb.submitting}
              {:else if submitFailed}
                {fb.retry}
              {:else}
                {fb.submit}
              {/if}
            </button>
          </div>
        </form>
      {/if}
    </div>
  </div>
{/if}
