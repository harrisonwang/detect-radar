<script lang="ts">
  import { getMessages, localePath, type Locale } from '../../i18n';
  import Icon from '../../components/Icon.svelte';
  import { countryFlag } from '../../lib/countryFlag';
  import { buildLedgerViewModel, formatCheckedDate, type IPCheckProfile } from '../../lib/ipCheck';
  import { displayIP } from '../../lib/ipDisplay';
  import { ipPrivacy } from '../../lib/ipPrivacy.svelte';
  import { LEDGER_TONE_CLASS, TONE_COLOR, TONE_SOFT } from './ipCheckHelpers';

  interface Props {
    locale: Locale;
    profile: IPCheckProfile | null;
    ledger: ReturnType<typeof buildLedgerViewModel> | null;
    loading: boolean;
    infoNotice: string;
    hasDualSelf: boolean;
    revealIP: boolean;
    copiedIP: boolean;
    onSelectSelfStack: (version: 'IPv4' | 'IPv6') => void;
    onBackToSelf: () => void;
    onCopyIP: () => void;
  }

  let {
    locale,
    profile,
    ledger,
    loading,
    infoNotice,
    hasDualSelf,
    revealIP,
    copiedIP,
    onSelectSelfStack,
    onBackToSelf,
    onCopyIP,
  }: Props = $props();

  let m = $derived(getMessages(locale));
  let ic = $derived(m.ipCheck);
  let ld = $derived(ic.ledger);
</script>

<section
  class="glass-card ip-ledger-card"
  data-tone={profile ? profile.verdictTone : 'clean'}
  aria-label={ic.resultAria}
  aria-live="polite"
  data-nosnippet
>
  {#if infoNotice}
    <div class="result-notice">
      <Icon name="circle-info" />
      <span>{infoNotice}</span>
    </div>
  {/if}

  {#if profile && ledger}
    <div
      class="px-4 sm:px-7 pt-4 sm:pt-6 pb-4 sm:pb-6"
      style:--verdict-color={TONE_COLOR[profile.verdictTone]}
      style:--verdict-soft={TONE_SOFT[profile.verdictTone]}
    >
      <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-xs">
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-(--text-muted)">
          <span class="font-medium">
            {profile.isSelf ? ic.selfBadge : ic.targetBadge}
          </span>
          {#if profile.isSelf && hasDualSelf}
            <div
              class="inline-flex items-center rounded-md border border-(--border-default) bg-(--bg-inset) p-0.5 font-mono text-[11px]"
              role="group"
              aria-label="IPv4 / IPv6"
            >
              <button
                type="button"
                onclick={() => onSelectSelfStack('IPv4')}
                aria-pressed={profile.ipVersion === 'IPv4'}
                class="px-2 py-0.5 rounded-[4px] transition-colors cursor-pointer {profile.ipVersion === 'IPv4'
                  ? 'bg-(--bg-hover) text-(--text-strong) font-medium'
                  : 'text-(--text-muted) hover:text-(--text-primary)'}"
              >IPv4</button>
              <button
                type="button"
                onclick={() => onSelectSelfStack('IPv6')}
                aria-pressed={profile.ipVersion === 'IPv6'}
                class="px-2 py-0.5 rounded-[4px] transition-colors cursor-pointer {profile.ipVersion === 'IPv6'
                  ? 'bg-(--bg-hover) text-(--text-strong) font-medium'
                  : 'text-(--text-muted) hover:text-(--text-primary)'}"
              >IPv6</button>
            </div>
          {:else}
            <span class="text-(--text-faint)" aria-hidden="true">·</span>
            <span class="font-mono text-(--text-muted)">{profile.ipVersion}</span>
          {/if}
          {#if !profile.isSelf}
            <span class="text-(--text-faint)" aria-hidden="true">·</span>
            <button
              type="button"
              onclick={onBackToSelf}
              class="font-medium text-(--accent) hover:text-emerald-300 underline decoration-emerald-400/35 hover:decoration-emerald-300 underline-offset-4 transition-colors cursor-pointer"
            >
              {ic.backToSelf}
            </button>
          {/if}
        </div>
        <span class="font-mono tnum text-(--text-dim)">
          {formatCheckedDate(profile.checkedAt)}
        </span>
      </div>

      <div class="mt-3 flex flex-col min-[680px]:flex-row min-[680px]:items-baseline justify-between gap-x-5 gap-y-2 scan-settle">
        <div class="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <p
            class="font-mono tnum font-bold tracking-[-0.03em] text-(--text-strong) leading-tight min-w-0 {profile.ipVersion === 'IPv6'
              ? 'text-[1.16rem] sm:text-[1.7rem] truncate'
              : 'text-[1.4rem] min-[410px]:text-[1.58rem] sm:text-[2.15rem] whitespace-nowrap'}"
            title={profile.ip}
          >
            {displayIP(profile.ip, revealIP)}
          </p>
          <button
            type="button"
            onclick={() => ipPrivacy.toggle()}
            class="inline-flex items-center justify-center size-7 sm:size-8 rounded-lg text-(--text-muted) hover:text-(--text-strong) hover:bg-(--bg-hover-subtle) active:scale-[0.96] transition-[color,background-color,transform] duration-150 cursor-pointer shrink-0"
            title={revealIP ? m.common.ipMask : m.common.ipReveal}
            aria-label={revealIP ? m.common.ipMask : m.common.ipReveal}
            aria-pressed={revealIP}
          >
            <Icon name={revealIP ? 'eye' : 'eye-slash'} class="text-xs" />
          </button>
          <button
            type="button"
            onclick={onCopyIP}
            class="inline-flex items-center justify-center size-7 sm:size-8 rounded-lg text-(--text-muted) hover:text-(--text-strong) hover:bg-(--bg-hover-subtle) active:scale-[0.96] transition-[color,background-color,transform] duration-150 cursor-pointer shrink-0"
            title={m.common.copyFullIP}
            aria-label={m.common.copyFullIP}
          >
            <Icon name={copiedIP ? 'check' : 'copy'} class="text-xs {copiedIP ? 'text-(--sig)' : ''}" />
          </button>
        </div>

        <p class="verdict-title shrink-0">
          <span class="dot" aria-hidden="true"></span>
          <span>{profile.verdictTitle}</span>
        </p>
      </div>

      <div class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] sm:text-sm min-w-0">
        <span class="inline-flex items-center gap-1.5 text-(--text-primary) min-w-0">
          {#if countryFlag(profile.country)}
            <span class="emoji text-base leading-none shrink-0" aria-hidden="true">{countryFlag(profile.country)}</span>
          {/if}
          <span class="truncate">{profile.location}</span>
        </span>
        <span class="text-(--text-faint)" aria-hidden="true">·</span>
        <span class="inline-flex items-baseline gap-1.5 min-w-0">
          <span class="text-(--text-secondary) truncate">{profile.operator}</span>
          {#if profile.asn}
            <span class="font-mono text-xs text-(--text-muted) shrink-0">{profile.asn}</span>
          {/if}
        </span>
      </div>

      {#if profile.rdns && revealIP}
        <p class="mt-1.5 text-xs font-mono text-(--text-dim) truncate" title={profile.rdns}>
          {ld.rdnsPrefix} {profile.rdns}
        </p>
      {/if}

      {#if profile.notes.length > 0}
        <ul class="mt-3 sm:mt-4 pt-3 sm:pt-3.5 border-t border-(--border-subtle) space-y-1.5 sm:space-y-2 text-xs leading-relaxed">
          {#each profile.notes as note}
            <li class="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-x-4 gap-y-1">
              <span class="min-w-0 text-(--text-secondary)">{note.text}</span>
              {#if note.guidePath && note.guideLabel}
                <a
                  href={localePath(note.guidePath, locale)}
                  class="text-(--accent) hover:text-emerald-300 hover:underline underline-offset-4 font-medium shrink-0 transition-colors"
                >
                  {note.guideLabel}
                </a>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </div>

    <div class="progress-track" class:is-active={loading} role="progressbar" aria-hidden={!loading}>
      <span></span>
    </div>

    <dl class="divide-y divide-(--border-subtle) transition-opacity duration-200 {loading ? 'opacity-55' : ''}">
      <div class="ledger-row">
        <dt class="ledger-label">{ld.networkLabel}</dt>
        <dd class="ledger-value">
          <span class={LEDGER_TONE_CLASS[ledger.network.valueTone]}>{ledger.network.value}</span>{#if ledger.network.tag}<span class="mx-1.5 text-(--text-faint)" aria-hidden="true">·</span><span class={ledger.network.tagTone === 'neutral' ? 'text-(--text-secondary) font-normal' : LEDGER_TONE_CLASS[ledger.network.tagTone]}>{ledger.network.tag}</span>{/if}
        </dd>
        <dd class="ledger-basis hidden sm:block">{ledger.network.basis}</dd>
        {#if ledger.network.mobileBasis}
          <dd class="sm:hidden col-span-2 text-right text-[11.5px] leading-snug text-(--text-muted)">{ledger.network.mobileBasis}</dd>
        {/if}
      </div>

      <div class="ledger-row">
        <dt class="ledger-label">{ld.originLabel}</dt>
        <dd class="ledger-value {LEDGER_TONE_CLASS[ledger.origin.tone]}">
          <span>{ledger.origin.value}</span>{#if ledger.origin.countryBadge}<span class="sm:hidden ml-1 font-mono text-xs font-normal text-(--text-muted)">({ledger.origin.countryBadge})</span>{/if}
        </dd>
        <dd class="ledger-basis hidden sm:block">{ledger.origin.basis}</dd>
        {#if ledger.origin.mobileBasis}
          <dd class="sm:hidden col-span-2 text-right text-[11.5px] leading-snug text-(--text-muted)">{ledger.origin.mobileBasis}</dd>
        {/if}
      </div>

      <div class="ledger-row">
        <dt class="ledger-label">{ld.reputationLabel}</dt>
        <dd class="ledger-value {LEDGER_TONE_CLASS[ledger.reputation.tone]}">{ledger.reputation.value}</dd>
        <dd class="ledger-basis hidden sm:block">{ledger.reputation.basis}</dd>
        {#if ledger.reputation.mobileBasis}
          <dd class="sm:hidden col-span-2 text-right text-[11.5px] leading-snug text-(--text-muted)">{ledger.reputation.mobileBasis}</dd>
        {/if}
      </div>

      <div class="ledger-row">
        <dt class="ledger-label">{ld.humanLabel}</dt>
        <dd class="ledger-value font-normal">
          {#if ledger.human.ratio !== null}
            <div class="flex flex-row-reverse sm:flex-row items-center justify-end sm:justify-start gap-2.5 sm:gap-3 min-w-0">
              <span class="font-mono tnum text-[13.5px] sm:text-sm text-(--text-primary)">
                {ledger.human.ratio.toFixed(1)}%
              </span>
              <div class="h-1 w-16 sm:w-28 rounded-full bg-(--bg-hover) overflow-hidden shrink-0" aria-hidden="true">
                <div
                  class="h-full rounded-full transition-[width] duration-300"
                  style="width:{Math.max(6, Math.min(100, ledger.human.ratio))}%; background:{ledger.human.barColor}"
                ></div>
              </div>
            </div>
          {:else}
            <span class="text-(--text-muted)">{ledger.human.emptyText}</span>
          {/if}
        </dd>
        <dd class="ledger-basis hidden sm:block">{ledger.human.basis}</dd>
      </div>
    </dl>
  {:else}
    <div class="px-5 sm:px-7 py-6 space-y-5 animate-pulse">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="space-y-2.5">
          <div class="h-3.5 w-28 rounded bg-(--bg-hover)"></div>
          <div class="h-8 w-56 max-w-full rounded bg-(--bg-hover)"></div>
        </div>
        <div class="h-5 w-32 rounded bg-(--bg-hover)"></div>
      </div>
      <div class="pt-4 border-t border-(--border-subtle) space-y-4">
        <div class="h-4 w-full rounded bg-(--bg-hover)"></div>
        <div class="h-4 w-full rounded bg-(--bg-hover)"></div>
        <div class="h-4 w-full rounded bg-(--bg-hover)"></div>
        <div class="h-4 w-3/4 rounded bg-(--bg-hover)"></div>
      </div>
    </div>
  {/if}
</section>
