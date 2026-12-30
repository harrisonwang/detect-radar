<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from '../Icon.svelte';

  interface Props {
    comparisonId: string;
    comparisonHeading?: string;
    summary?: string | null;
    previousVerdictTitle?: string;
    improved?: boolean;
    currentTitle?: string;
    accentColor?: string;
    previousScanSr?: string;
    changedToSr?: string;
    showComparison: boolean;
    changes?: Snippet;
    infoId: string;
    howItWorksTitle: string;
    rules: Snippet;
  }

  let {
    comparisonId,
    comparisonHeading = '',
    summary = null,
    previousVerdictTitle = '',
    improved = false,
    currentTitle = '',
    accentColor = 'var(--sig)',
    previousScanSr = '',
    changedToSr = '',
    showComparison,
    changes,
    infoId,
    howItWorksTitle,
    rules,
  }: Props = $props();
</script>

<div class="side-stack">
  {#if showComparison}
    <aside class="glass-card side-card" aria-labelledby={comparisonId} data-nosnippet>
      <p class="side-heading" id={comparisonId}>
        <Icon name="arrow-right-arrow-left" />
        {comparisonHeading}
      </p>
      {#if summary}
        <p class="comparison-summary">{summary}</p>
      {:else}
        {#if previousVerdictTitle}
          <p class="verdict-change" style:--change-color={accentColor}>
            <span class="sr-only">{previousScanSr}</span>
            {#if improved}
              <s>{previousVerdictTitle}</s>
            {:else}
              <span>{previousVerdictTitle}</span>
            {/if}
            <Icon name="arrow-right" />
            <span class="sr-only">{changedToSr}</span>
            <strong>{currentTitle}</strong>
          </p>
        {/if}
        {#if changes}
          <dl class="change-list">
            {@render changes()}
          </dl>
        {/if}
      {/if}
    </aside>
  {/if}

  <aside class="glass-card side-card" aria-labelledby={infoId}>
    <p class="side-heading" id={infoId}>
      <Icon name="circle-info" />{howItWorksTitle}
    </p>
    <ul class="rule-note">
      {@render rules()}
    </ul>
  </aside>
</div>
