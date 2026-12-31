<svelte:options namespace="svg" />
<script lang="ts">
  import { fade } from 'svelte/transition';
  import { hasRelatedBlip } from '../../lib/radarLinks';
  import { type RadarRing, type SolvedRadarBlip } from '../../lib/radarSolver';
  import { prefersReducedMotion } from '../../lib/safeBrowser';
  import { connectorStart, DNS_PENDING_ID, RADAR_THEME_COLORS, radarRingTheme } from '../../features/radar';

  interface Props {
    solvedBlips: SolvedRadarBlip[];
    solvedGhosts: SolvedRadarBlip[];
    blipGroupKey: string;
    settled: boolean;
    liveActive: boolean;
    liveDnsPending: boolean;
    ghostPassActive: boolean;
    sweepMode: 'idle' | 'scanning' | 'revealing';
    detectedSet: Set<string>;
    sweptGhostSet: Set<string>;
    resolvedGhostSet: Set<string>;
    pingArmedPassId: number;
    interactive: boolean;
    activeId: string | null;
    tipId: string | null;
    pinnedId: string | null;
    externalFocusId: string | null;
    focusPingEpoch: number;
    tipDomId: string;
    isNewAnomalyBlip: (node: { id: string; ring: RadarRing }) => boolean;
    blipAria: (node: { id: string; label: string }) => string;
    onHover: (id: string | null) => void;
    onTogglePin: (id: string) => void;
    onBlipKey: (e: KeyboardEvent, id: string) => void;
  }

  let {
    solvedBlips,
    solvedGhosts,
    blipGroupKey,
    settled,
    liveActive,
    liveDnsPending,
    ghostPassActive,
    sweepMode,
    detectedSet,
    sweptGhostSet,
    resolvedGhostSet,
    pingArmedPassId,
    interactive,
    activeId,
    tipId,
    pinnedId,
    externalFocusId,
    focusPingEpoch,
    tipDomId,
    isNewAnomalyBlip,
    blipAria,
    onHover,
    onTogglePin,
    onBlipKey,
  }: Props = $props();
</script>

<!-- Previous-Scan Ghosts & Emerald Fix Dissolves (Retest Comparison) -->
{#if ghostPassActive && solvedGhosts.length > 0}
  {#each solvedGhosts as ghost (`${pingArmedPassId}-ghost-${ghost.id}`)}
    {@const gst = radarRingTheme(ghost.ring)}
    {@const gconn = connectorStart(ghost.dx, ghost.dy, ghost.pillBox.x1, ghost.pillBox.y1, ghost.pillBox.x2, ghost.pillBox.y2)}
    {@const isResolving = resolvedGhostSet.has(ghost.id)}
    {@const showGhost =
      !isResolving &&
      sweepMode !== 'idle' &&
      !sweptGhostSet.has(ghost.id) &&
      !hasRelatedBlip(ghost.id, detectedSet) &&
      !(ghost.id === 'dns' && liveDnsPending && detectedSet.has(DNS_PENDING_ID))}
    {#if isResolving}
      <g class="radar-ghost-resolve" aria-hidden="true">
        <circle cx={ghost.dx} cy={ghost.dy} r="4.5" fill="none" stroke={RADAR_THEME_COLORS.emerald} stroke-width="1.25" class="radar-resolve-ring" style={`transform-origin: ${ghost.dx}px ${ghost.dy}px;`} />
        <circle cx={ghost.dx} cy={ghost.dy} r="3.8" fill={RADAR_THEME_COLORS.emerald} class="radar-echo-core" style={`transform-origin: ${ghost.dx}px ${ghost.dy}px;`} />
        <g class="radar-echo-fade">
          <line x1={gconn.lx1} y1={gconn.ly1} x2={gconn.lx2} y2={gconn.ly2} stroke="var(--sig-border)" stroke-width="0.9" stroke-dasharray="1.8 1.8" stroke-linecap="round" />
          <rect x={ghost.pillBox.x1.toFixed(1)} y={ghost.pillBox.y1.toFixed(1)} width={ghost.pw} height={ghost.ph} rx="4" fill="var(--radar-pill-bg)" stroke="var(--sig-border)" stroke-width="0.8" stroke-dasharray="2.2 1.8" />
          <text x={ghost.pillBox.bx.toFixed(1)} y={(ghost.pillBox.by + 3.7).toFixed(1)} text-anchor="middle" fill="var(--sig)" fill-opacity="0.78" font-size="10.5" font-weight="500">{ghost.label}</text>
        </g>
      </g>
    {:else if showGhost}
      <g class="radar-ghost-node" aria-hidden="true">
        <circle cx={ghost.dx} cy={ghost.dy} r="3.9" fill="var(--radar-ghost-dot)" stroke={gst.ping || gst.tick} stroke-opacity="0.52" stroke-width="1.2" stroke-dasharray="2.1 1.8" />
        <line x1={gconn.lx1} y1={gconn.ly1} x2={gconn.lx2} y2={gconn.ly2} stroke={gst.tick} stroke-opacity="0.42" stroke-width="0.9" stroke-dasharray="1.8 1.8" stroke-linecap="round" />
        <rect x={ghost.pillBox.x1.toFixed(1)} y={ghost.pillBox.y1.toFixed(1)} width={ghost.pw} height={ghost.ph} rx="4" fill="var(--radar-pill-bg)" stroke={gst.border} stroke-opacity="0.55" stroke-width="0.8" stroke-dasharray="2.2 1.8" />
        <text x={ghost.pillBox.bx.toFixed(1)} y={(ghost.pillBox.by + 3.7).toFixed(1)} text-anchor="middle" fill={gst.text} fill-opacity="0.56" font-size="10.5" font-weight="500">{ghost.label}</text>
      </g>
    {/if}
  {/each}
{/if}

<!-- Zero-Overlap Solved Blips -->
{#if settled || liveActive}
  {#key blipGroupKey}
    {#each solvedBlips as node (node.id)}
      {@const st = radarRingTheme(node.ring)}
      {@const conn = connectorStart(node.dx, node.dy, node.pillBox.x1, node.pillBox.y1, node.pillBox.x2, node.pillBox.y2)}
      {@const hidden = sweepMode !== 'idle' && !detectedSet.has(node.id)}
      {@const shouldPing = pingArmedPassId > 0 && Boolean(st.ping)}
      {#if !hidden && node.id === DNS_PENDING_ID}
        <g class="radar-blip-node" out:fade|global={{ duration: prefersReducedMotion() ? 0 : 200 }}>
          <g class="radar-blip-dot" style={`transform-origin: ${node.dx}px ${node.dy}px;`}>
            <circle cx={node.dx} cy={node.dy} r="4.1" fill="none" stroke={RADAR_THEME_COLORS.emerald} stroke-width="1.1" class="radar-pending-ring" style={`transform-origin: ${node.dx}px ${node.dy}px;`} />
            <circle cx={node.dx} cy={node.dy} r="4.1" fill="var(--radar-unknown-fill)" stroke={RADAR_THEME_COLORS.emerald} stroke-opacity="0.7" stroke-width="1.35" class="radar-pending-core" />
          </g>
          <g class="radar-blip-label" style={`transform-origin: ${node.dx}px ${node.dy}px;`}>
            <line x1={conn.lx1} y1={conn.ly1} x2={conn.lx2} y2={conn.ly2} stroke={st.tick} stroke-width="1" stroke-linecap="round" />
            <rect x={node.pillBox.x1.toFixed(1)} y={node.pillBox.y1.toFixed(1)} width={node.pw} height={node.ph} rx="4" fill="var(--radar-pill-bg)" stroke={st.border} stroke-width="0.85" />
            <text x={node.pillBox.bx.toFixed(1)} y={(node.pillBox.by + 3.8).toFixed(1)} text-anchor="middle" fill={st.text} font-size="11" font-weight="600">{node.label}</text>
          </g>
        </g>
      {:else if !hidden}
        <g
          class="radar-blip-node"
          class:is-dimmed={activeId !== null && activeId !== node.id}
          class:is-active={activeId === node.id}
          role={interactive ? 'button' : undefined}
          tabindex={interactive ? 0 : undefined}
          aria-label={interactive ? blipAria(node) : undefined}
          aria-describedby={interactive && tipId === node.id ? tipDomId : undefined}
          aria-pressed={interactive ? pinnedId === node.id : undefined}
          onpointerenter={(e) => { if (interactive && e.pointerType === 'mouse') onHover(node.id); }}
          onpointerleave={(e) => { if (e.pointerType === 'mouse') onHover(null); }}
          onfocus={(e) => { if (interactive && e.currentTarget.matches(':focus-visible')) onHover(node.id); }}
          onblur={() => onHover(null)}
          onclick={() => onTogglePin(node.id)}
          onkeydown={(e) => onBlipKey(e, node.id)}
        >
          {#if interactive}
            <circle cx={node.dx} cy={node.dy} r="11" class="radar-blip-hit" />
            {#if activeId === node.id && externalFocusId === node.id && focusPingEpoch > 0}
              {#key focusPingEpoch}
                <circle cx={node.dx} cy={node.dy} r="4.8" fill="none" stroke={st.ping || st.tick} stroke-width="1.2" class="radar-hit-ping" style={`transform-origin: ${node.dx}px ${node.dy}px;`} />
              {/key}
            {/if}
          {/if}
          {#if shouldPing}
            {#key `${pingArmedPassId}-${node.id}`}
              <circle cx={node.dx} cy={node.dy} r={node.ring === 'inner' ? 5.2 : 4.6} fill="none" stroke={st.ping} stroke-width={node.ring === 'inner' ? '1.35' : '1.15'} class="radar-hit-ping" class:is-inner={node.ring === 'inner'} style={`transform-origin: ${node.dx}px ${node.dy}px;`} />
              {#if isNewAnomalyBlip(node)}
                <circle cx={node.dx} cy={node.dy} r={node.ring === 'inner' ? 5.4 : 4.8} fill="none" stroke={st.ping} stroke-width={node.ring === 'inner' ? '1.3' : '1.1'} class="radar-hit-ping is-echo" style={`transform-origin: ${node.dx}px ${node.dy}px;`} />
              {/if}
            {/key}
          {/if}
          <g class="radar-blip-dot" style={`transform-origin: ${node.dx}px ${node.dy}px;`}>
            {#if node.ring === 'inner'}
              <circle cx={node.dx} cy={node.dy} r="8" fill={RADAR_THEME_COLORS.coral} style="fill-opacity:var(--radar-dot-halo-opacity)" />
              <circle cx={node.dx} cy={node.dy} r="4.3" fill={RADAR_THEME_COLORS.coral} stroke="var(--radar-dot-ring)" stroke-width="1.35" />
            {:else if node.ring === 'middle'}
              <circle cx={node.dx} cy={node.dy} r="7.2" fill={RADAR_THEME_COLORS.amber} style="fill-opacity:var(--radar-dot-halo-opacity)" />
              <circle cx={node.dx} cy={node.dy} r="4" fill={RADAR_THEME_COLORS.amber} stroke="var(--radar-dot-ring)" stroke-width="1.35" />
            {:else if node.ring === 'outer_hint'}
              <circle cx={node.dx} cy={node.dy} r="3.8" fill="var(--info-soft)" stroke={RADAR_THEME_COLORS.hint} stroke-width="1.5" />
            {:else}
              <circle cx={node.dx} cy={node.dy} r="4.1" fill="var(--radar-unknown-fill)" stroke="var(--text-dim)" stroke-width="1.35" stroke-dasharray="2.1 1.7" />
            {/if}
          </g>
          <g class="radar-blip-label" style={`transform-origin: ${node.dx}px ${node.dy}px;`}>
            <line x1={conn.lx1} y1={conn.ly1} x2={conn.lx2} y2={conn.ly2} stroke={st.tick} stroke-width="1.05" stroke-linecap="round" />
            <rect x={node.pillBox.x1.toFixed(1)} y={node.pillBox.y1.toFixed(1)} width={node.pw} height={node.ph} rx="5" fill={st.fill} stroke={st.border} stroke-width="0.95" />
            <text x={node.pillBox.bx.toFixed(1)} y={(node.pillBox.by + 3.7).toFixed(1)} text-anchor="middle" fill={st.text} font-size="10.5" font-weight={node.ring === 'inner' || node.ring === 'middle' ? '600' : '500'}>{node.label}</text>
          </g>
        </g>
      {/if}
    {/each}
  {/key}
{/if}
