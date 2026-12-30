<script lang="ts">
  import type { IPCheckTone } from '../lib/ipCheck';

  interface Props {
    latitude?: number;
    longitude?: number;
    locationLabel?: string;
    coordText?: string;
    postalText?: string;
    tone?: IPCheckTone;
    emptyText?: string;
  }

  let {
    latitude,
    longitude,
    locationLabel = '',
    coordText = '',
    postalText = '',
    tone = 'clean',
    emptyText = '',
  }: Props = $props();

  const LANDMASSES = [
    // North America
    'M 12.0,16.5 L 18.0,12.4 L 40.0,12.4 L 55.0,12.4 L 70.0,13.4 L 85.0,13.4 L 98.0,19.7 L 102.0,31.2 L 114.0,33.3 L 124.0,31.2 L 127.0,36.4 L 120.0,37.4 L 113.0,38.5 L 110.0,41.6 L 105.0,45.8 L 104.0,48.9 L 99.0,53.1 L 100.0,59.4 L 98.0,59.4 L 97.0,55.2 L 91.0,54.1 L 83.0,58.3 L 84.0,65.6 L 92.0,63.6 L 93.0,68.8 L 97.0,75.0 L 102.0,77.1 L 98.0,77.1 L 93.0,71.9 L 87.0,69.8 L 75.0,64.6 L 70.0,60.4 L 66.0,53.1 L 63.0,51.0 L 58.0,46.8 L 56.0,41.6 L 55.0,34.3 L 44.0,24.9 L 29.0,22.8 L 18.0,28.0 L 14.0,22.8 Z',
    // Greenland
    'M 128.0,22.8 L 137.0,22.8 L 147.0,14.4 L 162.0,8.2 L 158.0,4.0 L 135.0,4.0 L 112.0,6.1 L 122.0,13.4 Z',
    // South America
    'M 102.0,76.1 L 109.0,73.0 L 118.0,75.0 L 130.0,84.4 L 145.0,91.8 L 142.0,100.1 L 139.0,108.5 L 132.0,112.7 L 126.0,122.1 L 118.0,127.3 L 114.0,141.9 L 108.0,141.9 L 105.0,133.6 L 109.0,116.8 L 109.0,104.3 L 99.0,90.7 L 101.0,83.4 Z',
    // UK & Ireland
    'M 174.0,33.3 L 181.8,32.0 L 181.5,30.1 L 178.0,24.9 L 174.0,25.4 L 175.0,29.6 Z',
    'M 170.0,31.7 L 174.0,31.2 L 174.0,28.0 L 170.0,28.6 Z',
    // Eurasia
    'M 171.0,46.8 L 171.0,40.6 L 178.0,40.0 L 176.0,35.3 L 182.0,32.2 L 185.0,29.9 L 188.5,29.1 L 190.0,25.4 L 192.0,27.0 L 199.0,28.0 L 201.0,23.9 L 208.0,22.8 L 200.0,18.6 L 205.0,16.5 L 194.0,14.4 L 206.0,11.3 L 222.0,15.5 L 240.0,12.4 L 260.0,9.2 L 285.0,6.1 L 315.0,11.3 L 345.0,13.4 L 359.0,16.5 L 350.0,22.8 L 341.0,23.9 L 336.0,32.2 L 322.0,29.1 L 315.0,39.5 L 309.0,43.7 L 309.0,48.9 L 306.0,48.9 L 306.0,45.8 L 302.0,43.7 L 298.0,44.7 L 302.0,46.8 L 300.0,50.0 L 302.0,53.1 L 301.0,56.2 L 297.0,60.9 L 293.0,62.5 L 288.0,63.6 L 289.0,73.0 L 285.0,76.1 L 280.0,71.9 L 281.0,78.2 L 284.0,84.1 L 279.0,79.2 L 277.0,68.8 L 272.0,62.5 L 267.0,63.6 L 260.0,77.1 L 253.0,65.6 L 248.0,60.4 L 241.0,59.4 L 236.0,57.3 L 228.0,54.1 L 232.0,60.4 L 240.0,62.5 L 232.0,69.8 L 224.0,71.9 L 219.0,63.6 L 214.0,55.2 L 212.0,53.1 L 215.0,50.0 L 216.0,46.8 L 207.0,46.8 L 206.0,42.7 L 209.0,42.7 L 218.0,42.7 L 221.0,39.5 L 213.0,37.4 L 208.0,41.6 L 203.0,46.8 L 200.0,43.7 L 194.0,38.5 L 196.0,42.7 L 192.0,42.7 L 189.0,39.5 L 185.0,40.6 L 180.0,44.7 L 174.5,47.9 Z',
    // Scandinavia
    'M 185.0,23.9 L 190.0,23.9 L 192.0,27.0 L 198.0,23.9 L 200.0,18.6 L 205.0,16.5 L 198.0,13.4 L 191.0,18.6 L 185.0,21.8 Z',
    // Africa & Madagascar
    'M 163.0,69.8 L 167.0,56.2 L 174.0,47.9 L 190.0,46.8 L 191.0,51.0 L 200.0,52.1 L 212.0,53.1 L 215.0,56.2 L 223.0,73.0 L 231.0,74.0 L 222.0,84.4 L 220.0,95.9 L 215.0,110.6 L 208.0,120.0 L 198.0,121.0 L 194.0,108.5 L 192.0,91.8 L 189.0,81.3 L 172.0,80.3 L 164.0,74.0 Z',
    'M 224.0,111.6 L 227.0,111.6 L 230.0,99.1 L 227.0,101.2 L 224.0,106.4 Z',
    // Japan, Taiwan, SE Asia Islands, Philippines
    'M 310.0,52.6 L 312.0,51.0 L 316.0,49.4 L 320.5,48.4 L 321.5,42.7 L 325.0,39.5 L 321.0,38.5 L 320.0,43.7 L 316.0,46.8 L 311.0,50.0 Z',
    'M 300.2,62.5 L 301.6,62.0 L 301.9,59.2 L 300.9,59.4 L 300.1,61.5 Z',
    'M 276.0,80.3 L 285.0,91.8 L 295.0,93.9 L 298.0,87.6 L 297.0,80.3 L 290.0,84.4 L 284.0,86.5 Z',
    'M 300.0,66.7 L 303.0,70.9 L 306.0,78.2 L 302.0,78.2 L 300.0,70.9 Z',
    // Australia & New Zealand
    'M 294.0,108.5 L 302.0,103.3 L 311.0,98.0 L 316.0,98.0 L 322.0,97.0 L 326.0,104.3 L 333.0,114.7 L 330.0,124.1 L 321.0,125.2 L 316.0,122.1 L 309.0,118.9 L 295.0,121.0 L 293.0,112.7 Z',
    'M 347.0,133.6 L 353.0,128.3 L 358.0,124.1 L 354.0,122.1 L 352.0,127.3 L 349.0,133.6 Z',
  ];

  const PIN_COLOR: Record<IPCheckTone, string> = {
    clean: '#4ade80',
    neutral: '#38bdf8',
    caution: '#fbbf24',
    flagged: '#f87171',
  };

  let hasCoords = $derived(
    typeof latitude === 'number' &&
      typeof longitude === 'number' &&
      Number.isFinite(latitude) &&
      Number.isFinite(longitude) &&
      (latitude !== 0 || longitude !== 0),
  );

  let pinX = $derived(
    hasCoords ? Math.max(8, Math.min(352, Number(longitude) + 180)) : 180,
  );
  let pinY = $derived(
    hasCoords
      ? Math.max(8, Math.min(140, ((78 - Number(latitude)) / 134) * 140 + 4))
      : 74,
  );
  let pinStroke = $derived(PIN_COLOR[tone] ?? '#4ade80');
</script>

<div
  class="relative overflow-hidden rounded-lg border border-(--border-subtle) bg-(--bg-inset)"
  role="img"
  aria-label={hasCoords ? `${locationLabel} ${coordText}`.trim() : emptyText}
>
  <svg
    viewBox="0 0 360 148"
    class="block w-full h-[144px] sm:h-[164px]"
    preserveAspectRatio="xMidYMid meet"
    aria-hidden="true"
  >
    <!-- Subtle latitude/longitude graticule -->
    <g stroke="rgba(148, 163, 184, 0.07)" stroke-width="0.6">
      <line x1="0" y1="37" x2="360" y2="37" />
      <line x1="0" y1="74" x2="360" y2="74" stroke-dasharray="2 3" stroke="rgba(148, 163, 184, 0.11)" />
      <line x1="0" y1="111" x2="360" y2="111" />
      <line x1="60" y1="0" x2="60" y2="148" />
      <line x1="120" y1="0" x2="120" y2="148" />
      <line x1="180" y1="0" x2="180" y2="148" stroke-dasharray="2 3" stroke="rgba(148, 163, 184, 0.11)" />
      <line x1="240" y1="0" x2="240" y2="148" />
      <line x1="300" y1="0" x2="300" y2="148" />
    </g>

    <!-- Landmass silhouettes -->
    <g fill="rgba(148, 163, 184, 0.14)" stroke="rgba(148, 163, 184, 0.24)" stroke-width="0.65" stroke-linejoin="round">
      {#each LANDMASSES as d}
        <path {d} />
      {/each}
    </g>

    {#if hasCoords}
      <!-- Crosshair axes through target -->
      <g stroke={pinStroke} stroke-opacity="0.18" stroke-width="0.65" stroke-dasharray="2 3">
        <line x1="0" y1={pinY} x2="360" y2={pinY} />
        <line x1={pinX} y1="0" x2={pinX} y2="148" />
      </g>
      <!-- Concentric radar marker -->
      <circle cx={pinX} cy={pinY} r="13" fill={pinStroke} fill-opacity="0.09" stroke={pinStroke} stroke-opacity="0.28" stroke-width="0.8" />
      <circle cx={pinX} cy={pinY} r="6.5" fill={pinStroke} fill-opacity="0.18" />
      <circle cx={pinX} cy={pinY} r="2.8" fill={pinStroke} stroke="#060d1b" stroke-width="0.9" />
    {/if}
  </svg>

  <div class="pointer-events-none absolute inset-x-2.5 bottom-2 flex items-center justify-between gap-2 text-[11px] font-mono tnum">
    {#if hasCoords && coordText}
      <span class="rounded bg-(--bg-inset) px-1.5 py-0.5 text-(--text-secondary) border border-(--border-subtle)">
        {coordText}
      </span>
    {:else if emptyText}
      <span class="rounded bg-(--bg-inset) px-1.5 py-0.5 text-(--text-dim) border border-(--border-subtle)">
        {emptyText}
      </span>
    {:else}
      <span></span>
    {/if}
    {#if postalText}
      <span class="rounded bg-(--bg-inset) px-1.5 py-0.5 text-(--text-muted) border border-(--border-subtle)">
        {postalText}
      </span>
    {/if}
  </div>
</div>
