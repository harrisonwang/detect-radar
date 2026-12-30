<script lang="ts">
  import type { SplitLeaf } from '../../lib/splitRoute';
  import type { AIProbeID } from '../../lib/types';

  interface Props {
    kind: 'site' | 'ai';
    leaf?: SplitLeaf;
    aiId?: AIProbeID;
  }

  let { kind, leaf, aiId }: Props = $props();
</script>

{#if kind === 'ai'}
  {#if aiId === 'claude_code' || aiId === 'claude_api'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" aria-hidden="true">
      <path d="M8 2.3v11.4M2.3 8h11.4M4 4l8 8M12 4l-8 8" />
    </svg>
  {:else if aiId === 'codex' || aiId === 'gpt_api'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" aria-hidden="true">
      <circle cx="8" cy="8" r="5.2" />
      <path d="M8 2.8v10.4M3.5 5.4l9 5.2M12.5 5.4l-9 5.2" />
    </svg>
  {:else}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" aria-hidden="true">
      <path d="M8 2.2C8.5 5.4 10.6 7.5 13.8 8 10.6 8.5 8.5 10.6 8 13.8 7.5 10.6 5.4 8.5 2.2 8 5.4 7.5 7.5 5.4 8 2.2Z" />
    </svg>
  {/if}
{:else if leaf && leaf.kind === 'self'}
  <span class="sr-self-dot" aria-hidden="true"></span>
{:else if leaf && leaf.kind === 'terminal'}
  <span class="tc-charm-prompt text-[10px]" aria-hidden="true">&gt;_</span>
{:else if leaf && leaf.targetId === 'chatgpt'}
  <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" aria-hidden="true">
    <circle cx="8" cy="8" r="5.2" />
    <path d="M8 2.8v10.4M3.5 5.4l9 5.2M12.5 5.4l-9 5.2" />
  </svg>
{:else if leaf && leaf.targetId === 'claude'}
  <svg class="sr-brand-svg" viewBox="0 0 16 16" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" aria-hidden="true">
    <path d="M8 2.3v11.4M2.3 8h11.4M4 4l8 8M12 4l-8 8" />
  </svg>
{:else if leaf && leaf.targetId === 'grok'}
  <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" aria-hidden="true">
    <circle cx="8" cy="8" r="5" />
    <path d="M3.2 12.8 12.8 3.2" />
  </svg>
{:else if leaf && leaf.targetId === 'perplexity'}
  <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" aria-hidden="true">
    <path d="M8 2.2v11.6M3.2 4.5L8 8l4.8-3.5v7L8 8l-4.8 3.5z" />
  </svg>
{:else if leaf && leaf.targetId === 'openrouter'}
  <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="3.5" cy="8" r="1.4" />
    <circle cx="12.5" cy="4.2" r="1.4" />
    <circle cx="12.5" cy="11.8" r="1.4" />
    <path d="M4.9 7.4 11.1 4.8M4.9 8.6l6.2 2.6" />
  </svg>
{:else if leaf && leaf.targetId === 'midjourney'}
  <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M3 11.8c2-4.6 4.2-7.5 7.4-8.8-.8 3.1-.5 6 .6 8.8M2.4 12.2c2.5-.8 8.7-.8 11.2 0" />
  </svg>
{:else if leaf && leaf.targetId === 'tencent'}
  <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="8" cy="7.2" r="4.5" />
    <path d="M5.2 12.4c1.7.7 3.9.7 5.6 0M6.4 6.6h.1M9.6 6.6h.1M7 8.7h2" />
  </svg>
{:else if leaf && leaf.targetId === 'bytedance'}
  <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
    <path d="M3.2 5.2v6.6M6.4 3.4v9.2M9.6 6.2v5.4M12.8 4.2v8.2" />
  </svg>
{:else if leaf && leaf.targetId === 'netease'}
  <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" aria-hidden="true">
    <circle cx="8" cy="8" r="5.3" />
    <path d="M6.2 9.8a2.1 2.1 0 1 1 3.3-1.7c0 1.4-1.1 2.4-2.4 2.4" />
  </svg>
{:else if leaf && leaf.targetId === 'npm'}
  <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" aria-hidden="true">
    <rect x="2.5" y="4.2" width="11" height="7.6" rx="1" />
    <path d="M6 11.8V7h2.5v4.8" />
  </svg>
{:else if leaf && leaf.targetId === 'aws'}
  <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M8 2.4 13 5.2v5.6L8 13.6 3 10.8V5.2L8 2.4Z" />
    <path d="M3 5.2 8 8l5-2.8M8 8v5.6" />
  </svg>
{:else if leaf && leaf.targetId === 'gitlab'}
  <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" aria-hidden="true">
    <path d="M8 13.4 2.4 9.2l1.5-5.8L5.8 7h4.4l1.9-3.6 1.5 5.8L8 13.4Z" />
  </svg>
{:else if leaf && leaf.targetId === 'docker'}
  <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M2.4 8.6h9.6c.4 0 1.2-.2 1.6-.8-.2 2.8-2.2 4.8-5.4 4.8-3.4 0-5.4-1.6-5.8-4Z" />
    <path d="M5 8.6V6.2h2.2v2.4M7.2 8.6V6.2h2.2v2.4M7.2 6.2V4h2.2v2.2" />
  </svg>
{:else if leaf && leaf.targetId === 'cloudflare'}
  <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M4.6 11.4h7.2a2.2 2.2 0 0 0 .3-4.4A3.4 3.4 0 0 0 5.6 6a2.6 2.6 0 0 0-1 5.4Z" />
  </svg>
{:else if leaf && leaf.targetId === 'notion'}
  <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" aria-hidden="true">
    <rect x="3" y="2.6" width="10" height="10.8" rx="1.5" />
    <path d="M6 10.8V5.2l4 5.6V5.2" />
  </svg>
{:else if leaf && (leaf.targetId === 'linuxdo' || leaf.targetId === 'nodeseek' || leaf.targetId === 'v2ex' || leaf.targetId === 'stackoverflow')}
  <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="2.3" y="3" width="11.4" height="10" rx="2" />
    <path d="m5.2 6.4 1.9 1.6-1.9 1.6M8.6 9.8h2.2" />
  </svg>
{:else if leaf && leaf.targetId === 'producthunt'}
  <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="8" cy="8" r="5.5" />
    <path d="M6.4 10.8V5.3h2.1a1.65 1.65 0 0 1 0 3.3H6.4" />
  </svg>
{:else if leaf && (leaf.targetId === 'wise' || leaf.targetId === 'revolut' || leaf.targetId === 'lemonsqueezy' || leaf.targetId === 'polar')}
  <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="2.2" y="3.8" width="11.6" height="8.4" rx="1.6" />
    <path d="M2.2 6.8h11.6M5 9.8h2.4" />
  </svg>
{:else if leaf && (leaf.targetId === 'okx' || leaf.targetId === 'coinbase' || leaf.targetId === 'kraken' || leaf.targetId === 'bitget')}
  <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" aria-hidden="true">
    <path d="M8 2.3 13.2 8 8 13.7 2.8 8 8 2.3Z" />
    <circle cx="8" cy="8" r="1.6" />
  </svg>
{:else if leaf && (leaf.targetId === 'polymarket' || leaf.targetId === 'metaculus')}
  <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M2.6 11.8 6.2 8.2l2.6 2.2 4.6-5.8" />
    <path d="M10.4 4.6h3v3" />
  </svg>
{:else if leaf && (leaf.targetId === 'medium' || leaf.targetId === 'substack')}
  <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <rect x="2.6" y="3" width="10.8" height="10" rx="1.5" />
    <path d="M5.2 6.2h5.6M5.2 8.5h5.6M5.2 10.8h3.6" />
  </svg>
{:else if leaf && leaf.targetId === 'x'}
  <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
    <path d="M9.3 6.9 13.5 2h-1L8.8 6.2 5.9 2H2.5l4.4 6.4L2.5 13.5h1l3.9-4.5 3.1 4.5h3.4L9.3 6.9Zm-1.4 1.6-.4-.6L4 2.8h1.5l2.9 4.1.4.6 3.7 5.3H11L7.9 8.5Z" />
  </svg>
{:else if leaf && leaf.targetId === 'discord'}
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
