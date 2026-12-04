<script lang="ts">
  import { getMessages, localePath, type Locale } from '../../i18n';
  import type { ReportModel, Severity } from '../../lib/report';
  import { stateVar, stateSoft } from '../../lib/report';
  import type { ScanDiff } from '../../lib/scanHistory';
  import { guideSlugFromHref, specialistToolFromHref, trackEvent } from '../../lib/analytics';
  import type { IconName } from '../../lib/icons';
  import Icon from '../Icon.svelte';

  interface Props {
    locale?: Locale;
    report: ReportModel | null;
    isScanning?: boolean;
    active?: boolean;
    scanDiff?: ScanDiff | null;
    historyCount?: number;
    onOpenHistory?: () => void;
    onCopyPromo?: (code: string) => void;
    onStart?: () => void;
  }
  const FINDING_LINKS: Record<string, string> = {
    'dns-leak': '/dns-leak-test/',
    'webrtc-leak': '/webrtc-leak-test/',
    'ipv6-leak': '/ipv6-leak-test/',
    'tz-mismatch': '/guides/timezone-language-mismatch/',
    'lang-mismatch': '/guides/timezone-language-mismatch/',
    'datacenter': '/guides/datacenter-vs-residential-ip/',
    'blacklist': '/guides/datacenter-vs-residential-ip/#blacklist',
    'proxy-flag': '/guides/datacenter-vs-residential-ip/',
    'tor-exit': '/guides/datacenter-vs-residential-ip/',
    'fraud-score': '/guides/understanding-score-and-modes/',
    'fp-hooked': '/guides/understanding-score-and-modes/',
    'webgl-mismatch': '/guides/understanding-score-and-modes/',
    'webdriver': '/guides/understanding-score-and-modes/',
  };

  let {
    locale = 'zh-CN',
    report,
    isScanning = false,
    active = false,
    scanDiff = null,
    historyCount = 0,
    onOpenHistory,
    onCopyPromo,
    onStart,
  }: Props = $props();

  let msg = $derived(getMessages(locale));
  let d = $derived(msg.home.diagnosis);
  let h = $derived(msg.home.history);

  function shortFindingName(id: string): string {
    const map = d.findingShort as Record<string, string>;
    return map[id] ?? id;
  }

  function prioritizeFindings(ids: string[]): string[] {
    return [...ids].sort((a, b) => {
      const al = a.endsWith('-leak') ? 0 : 1;
      const bl = b.endsWith('-leak') ? 0 : 1;
      return al - bl;
    });
  }

  function formatFindingList(ids: string[]): string {
    const sep = locale === 'en' ? ', ' : '、';
    return prioritizeFindings(ids).slice(0, 2).map(shortFindingName).join(sep);
  }

  function shortPlace(geo?: string): string {
    if (!geo || geo === '—') return '';
    return geo.split('·')[0].trim();
  }

  let diffView = $derived.by(() => {
    if (!scanDiff || !report) return null;
    if (!scanDiff.hasMeaningfulChange) {
      return { kind: 'same' as const };
    }
    const resolved = prioritizeFindings(scanDiff.resolvedFindings);
    const added = prioritizeFindings(scanDiff.newFindings);
    const active = report.findings.filter((f) => f.severity !== 'info');
    const activeSorted = [...active].sort((a, b) => (a.severity === 'leak' ? 0 : 1) - (b.severity === 'leak' ? 0 : 1));

    const prevPlace = shortPlace(scanDiff.prev.geo);
    const curPlace = shortPlace(report.identity.geo);
    const exitNote = scanDiff.ipChanged
      ? prevPlace && curPlace && prevPlace !== curPlace
        ? `${prevPlace} → ${curPlace}`
        : h.exitSwitched
      : '';

    if (resolved.length > 0 && added.length === 0) {
      let afterText = d.noIssues;
      let afterColor = 'var(--sig)';
      if (activeSorted.length === 1) {
        afterText = shortFindingName(activeSorted[0].id);
        afterColor = activeSorted[0].severity === 'leak' ? 'var(--leak)' : 'var(--warn)';
      } else if (activeSorted.length > 1) {
        afterText = h.remainingMore(shortFindingName(activeSorted[0].id), activeSorted.length);
        afterColor = activeSorted.some((f) => f.severity === 'leak') ? 'var(--leak)' : 'var(--warn)';
      }
      return {
        kind: 'transition' as const,
        strike: true,
        beforeText: formatFindingList(resolved),
        afterText,
        afterColor,
        exitNote,
      };
    }

    if (added.length > 0) {
      const addedHasLeak = added.some(
        (id) => activeSorted.find((f) => f.id === id)?.severity === 'leak',
      );
      const addedColor = addedHasLeak ? 'var(--leak)' : 'var(--warn)';
      if (resolved.length > 0) {
        return {
          kind: 'transition' as const,
          strike: true,
          beforeText: formatFindingList(resolved),
          afterText: formatFindingList(added),
          afterColor: addedColor,
          exitNote,
        };
      }
      if (scanDiff.prev.findingIds.length === 0) {
        return {
          kind: 'transition' as const,
          strike: false,
          beforeText: d.noIssues,
          afterText: formatFindingList(added),
          afterColor: addedColor,
          exitNote,
        };
      }
      return {
        kind: 'single' as const,
        text: h.added(formatFindingList(added)),
        color: addedColor,
        exitNote,
      };
    }

    if (scanDiff.scoreDelta >= 10) {
      return { kind: 'single' as const, text: h.riskBetter, color: 'var(--sig)', exitNote };
    }
    if (scanDiff.scoreDelta <= -10) {
      return { kind: 'single' as const, text: h.riskWorse, color: 'var(--leak)', exitNote };
    }
    if (exitNote) {
      return { kind: 'single' as const, text: exitNote, color: 'var(--slate-300)', exitNote: '' };
    }
    return { kind: 'same' as const };
  });

  let sevMap = $derived<Record<Severity, { color: string; soft: string; label: string; icon: IconName }>>({
    leak: { color: 'var(--leak)', soft: 'var(--leak-soft)', label: d.sev.leak, icon: 'triangle-exclamation' },
    contradiction: { color: 'var(--warn)', soft: 'var(--warn-soft)', label: d.sev.contradiction, icon: 'not-equal' },
    caution: { color: 'var(--warn)', soft: 'var(--warn-soft)', label: d.sev.caution, icon: 'circle-exclamation' },
    info: { color: 'var(--unknown)', soft: 'var(--unknown-soft)', label: d.sev.info, icon: 'circle-info' },
  });

  const ENV = (import.meta as unknown as { env?: Record<string, string | boolean> }).env ?? {};
  const partnerEnabled = ENV.PUBLIC_PARTNER_ENABLED === true || ENV.PUBLIC_PARTNER_ENABLED === 'true' || ENV.PUBLIC_PARTNER_ENABLED === '1';
  const IP_QUALITY_FINDINGS = new Set(['datacenter', 'blacklist', 'proxy-flag', 'fraud-score', 'open-proxy-port']);

  function envText(key: string): string {
    const val = ENV[key];
    return typeof val === 'string' ? val.trim() : '';
  }

  function partnerSlug(url: string): string {
    try {
      return new URL(url).hostname.replace(/^www\./, '') || 'partner';
    } catch {
      return 'partner';
    }
  }

  let partner = $derived.by(() => {
    if (!partnerEnabled || !report) return null;
    const suffix = locale === 'en' ? 'EN' : 'ZH';
    const url = envText(`PUBLIC_PARTNER_URL_${suffix}`) || envText('PUBLIC_PARTNER_URL');
    if (!url) return null;
    const hasIPQualityIssue =
      report.findings.some((f) => IP_QUALITY_FINDINGS.has(f.id)) ||
      (typeof report.identity.humanRatio === 'number' && report.identity.humanRatio < 50);
    if (!hasIPQualityIssue) return null;
    return {
      id: envText(`PUBLIC_PARTNER_ID_${suffix}`) || envText('PUBLIC_PARTNER_ID') || partnerSlug(url),
      url,
      code: envText(`PUBLIC_PARTNER_CODE_${suffix}`) || envText('PUBLIC_PARTNER_CODE'),
      badge: envText(`PUBLIC_PARTNER_BADGE_${suffix}`) || envText('PUBLIC_PARTNER_BADGE') || d.partnerBadge,
      title: envText(`PUBLIC_PARTNER_TITLE_${suffix}`) || envText('PUBLIC_PARTNER_TITLE') || d.partnerTitle,
      cta: envText(`PUBLIC_PARTNER_CTA_${suffix}`) || envText('PUBLIC_PARTNER_CTA') || d.partnerCta,
    };
  });
</script>

<div class="glass-card rounded-xl p-6 h-full flex flex-col" class:scan-focus={active}>
  {#if isScanning}
    <div class="space-y-3 min-h-[12rem] lg:min-h-0">
      <div class="h-6 w-2/5 bg-slate-800 rounded animate-pulse"></div>
      <div class="h-4 w-4/5 bg-slate-800/70 rounded animate-pulse"></div>
      <div class="h-4 w-3/5 bg-slate-800/50 rounded animate-pulse mt-6"></div>
    </div>
  {:else if report}
    <div class="flex flex-col flex-1 scan-settle" data-nosnippet>
      <div class="flex items-start gap-3">
        <span class="dot mt-2" style="background:{stateVar(report.verdict.state)}; --_soft:{stateSoft(report.verdict.state)}"></span>
        <div>
          <p class="text-xl md:text-2xl font-bold text-white leading-snug">{report.verdict.headline}</p>
          <p class="text-sm text-(--slate-400) mt-1.5 leading-relaxed max-w-xl">{report.verdict.sub}</p>
        </div>
      </div>

      <div class="mt-5 pt-4 border-t border-slate-800 flex-1">
        {#if report.findings.length === 0}
          <div class="flex items-center gap-2 text-sm text-(--slate-300)">
            <Icon name="circle-check" style="color:var(--sig)" /> {d.noIssues}
          </div>
        {:else}
          <div class="flex items-center justify-between mb-3">
            <span class="text-xs font-mono text-(--slate-500) tracking-wider">{d.findingsLabel}</span>
            <span class="text-xs font-mono text-(--slate-600)">{report.findings.length}</span>
          </div>
          <ul class="space-y-2.5">
            {#each report.findings as f}
              {@const m = sevMap[f.severity]}
              {@const baseHref = FINDING_LINKS[f.id]}
              {@const href = baseHref ? localePath(baseHref, locale) : undefined}
              <li class="flex items-start gap-2.5">
                <span class="text-[10px] font-mono px-1.5 py-1 rounded shrink-0 flex items-center gap-1" style="color:{m.color}; background:{m.soft}">
                  <Icon name={m.icon} />{m.label}
                </span>
                <div class="min-w-0 flex-1">
                  {#if href}
                    <a
                      {href}
                      onclick={() => {
                        const to = specialistToolFromHref(href);
                        if (to) {
                          trackEvent('tool-open', { from: 'home', to, source: 'finding' });
                          return;
                        }
                        const guide = guideSlugFromHref(href);
                        if (guide) {
                          trackEvent('guide-open', { from: 'home', guide, source: 'finding' });
                        }
                      }}
                      class="text-sm text-(--slate-200) leading-snug hover:text-(--radar-400) underline decoration-slate-600 underline-offset-4 wrap-anywhere"
                    >
                      {f.title}<Icon name="arrow-right" class="ml-1.5 text-[10px]" />
                    </a>
                  {:else}
                    <span class="text-sm text-(--slate-200) leading-snug wrap-anywhere">{f.title}</span>
                  {/if}
                  {#if f.fact}
                    <span class="text-xs text-(--slate-400) block mt-0.5 leading-relaxed wrap-anywhere">{f.fact}</span>
                  {/if}
                </div>
              </li>
            {/each}
          </ul>
        {/if}
      </div>

      {#if diffView || historyCount >= 2}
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

          {#if onOpenHistory && historyCount >= 2}
            <button
              type="button"
              class="history-open-btn"
              onclick={onOpenHistory}
            >
              <Icon name="clock-rotate-left" class="text-[10px]" />
              <span>{h.openBoard(historyCount)}</span>
            </button>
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
            <span class="text-sm text-(--slate-200) leading-snug block">
              {partner.title}
            </span>
            <div class="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-(--slate-500)">
              <a
                href={partner.url}
                target="_blank"
                rel="noopener sponsored"
                onclick={() => trackEvent('partner-click', { partner: partner.id, locale })}
                class="text-(--slate-300) hover:text-white underline decoration-slate-600 hover:decoration-slate-300 underline-offset-4 transition-colors"
              >
                {partner.cta}
              </a>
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
    </div>
  {:else}
    <div class="flex flex-col items-start justify-center h-full gap-2.5">
      <div class="text-lg font-semibold text-white" data-nosnippet>{msg.common.idle}</div>
      <p class="text-sm text-(--slate-400) leading-relaxed max-w-xl">
        {d.idleDesc}
      </p>
      {#if onStart}
        <div data-nosnippet>
          <button
            type="button"
            onclick={onStart}
            class="mt-1 text-sm px-4 py-2 rounded-lg transition-colors cursor-pointer"
            style="color:var(--radar-400); background:var(--sig-soft)"
          >{msg.common.startScan}</button>
        </div>
      {/if}
    </div>
  {/if}
</div>
