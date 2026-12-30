<script lang="ts">
  import { getMessages, type Locale } from '../../i18n';
  import Icon from '../../components/Icon.svelte';
  import { dnsProvider, dnsRegion } from '../../lib/dnsPresentation';
  import { canonicalIP, isIPv6Address, sameIP, sameIPv6Prefix64 } from '../../lib/ip';
  import { compactIPv6, displayIP } from '../../lib/ipDisplay';
  import type { WebRTCNetworkInfo } from '../../lib/types';
  import { localScopeLabel, type compareWebRTC, type WebRTCCheck } from '../../lib/webrtcCheck';

  interface Props {
    locale: Locale;
    current: WebRTCCheck;
    comparison: ReturnType<typeof compareWebRTC> | null;
    suspectSet: Set<string>;
    publicInfoByIP: Map<string, WebRTCNetworkInfo>;
    localScopeByIP: Map<string, WebRTCCheck['candidates'][number]['localScope']>;
    removedAll: string[];
    leakedTitle: string;
    revealExit: boolean;
    busy: boolean;
  }

  let {
    locale, current, comparison, suspectSet, publicInfoByIP, localScopeByIP,
    removedAll, leakedTitle, revealExit, busy,
  }: Props = $props();

  let m = $derived(getMessages(locale));
  let exitIp = $derived(current.exit ? current.exit.ip : undefined);

  function formatMeta(info: WebRTCNetworkInfo | undefined): string {
    if (!info) return '';
    const parts: string[] = [];
    if (info.country) {
      const region = dnsRegion(info.country, locale);
      if (region && region !== m.common.unknownRegion) parts.push(region);
    }
    const provider = dnsProvider(info.network ? info.network : '');
    if (provider) parts.push(provider);
    if (info.asn) parts.push(info.asn);
    return parts.join(' · ');
  }
</script>

<div class="reading">
  <p class="field"><Icon name="tower-broadcast" />WebRTC</p>
  <ul class="network-list" aria-label={m.webrtc.page.listAria}>
    <li class="network-row network-stack">
      <div class="row-head">
        <span class="row-label">{m.webrtc.page.publicIPLabel}</span>
        {#if !current.apiSupported}
          <span class="badge">{m.webrtc.page.disabledBadge}</span>
        {:else if current.publicIPs.length === 0}
          <span class="region">{m.webrtc.page.noPublicIP}</span>
        {/if}
      </div>
      {#if current.publicIPs.length > 0}
        <ul class="candidate-list" aria-label={m.webrtc.page.publicIPAria}>
          {#each current.publicIPs as ip (ip)}
            {@const canonIP = canonicalIP(ip)}
            {@const candInfo = publicInfoByIP.get(canonIP)}
            {@const candMeta = formatMeta(candInfo)}
            {@const relation = candInfo ? candInfo.relation : undefined}
            {@const isSuspect = suspectSet.has(canonIP)}
            {@const matchesExit = relation === 'matches-exit' || sameIP(ip, exitIp)}
            {@const samePrefix = relation === 'same-prefix' || (!matchesExit && sameIPv6Prefix64(ip, exitIp))}
            {@const isDualStack = relation === 'dual-stack' || (!isSuspect && !matchesExit && !samePrefix && current.verdict.reason === 'dual-stack')}
            {@const isSameNetwork = relation === 'same-network' || (!isSuspect && !matchesExit && !samePrefix && current.verdict.reason === 'same-network')}
            <li class="candidate-item" class:suspect-network={isSuspect}>
              <div class="candidate-main">
                <div class="network-identity">
                  {#if isSuspect}<span class="suspect-dot" aria-hidden="true"></span><span class="sr-only">{leakedTitle}</span>{/if}
                  <span class="ip-address" title={revealExit && compactIPv6(canonIP) !== canonIP ? canonIP : undefined}>{displayIP(canonIP, revealExit)}</span>
                </div>
                {#if candMeta}<span class="candidate-meta">{candMeta}</span>{/if}
              </div>
              <div class="network-tags">
                {#if isIPv6Address(ip)}<span class="badge">IPv6</span>{/if}
                {#if isSuspect}<span class="badge danger">{m.webrtc.page.tagDifferent}</span>
                {:else if matchesExit}<span class="badge">{m.webrtc.page.tagMatch}</span>
                {:else if samePrefix}<span class="badge">{m.webrtc.page.tagSamePrefix}</span>
                {:else if isDualStack}<span class="badge">{m.webrtc.page.tagSameISP}</span>
                {:else if isSameNetwork}<span class="badge">{m.webrtc.page.tagSharedExit}</span>{/if}
                {#if comparison && comparison.addedPublicIPs.has(canonIP)}<span class="badge new">{m.common.added}</span>{/if}
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    </li>

    <li class="network-row network-stack">
      <div class="row-head">
        <span class="row-label">{m.webrtc.page.localAddrLabel}</span>
        {#if !current.apiSupported}
          <span class="region">{m.webrtc.page.apiDisabled}</span>
        {:else if current.localIPs.length === 0 && current.mdnsHosts.length > 0}
          <span class="badge">{m.webrtc.page.mdnsHidden}</span>
        {:else if current.localIPs.length === 0}
          <span class="region">{m.webrtc.page.localNotExposed}</span>
        {/if}
      </div>
      {#if current.localIPs.length > 0}
        <ul class="candidate-list" aria-label={m.webrtc.page.localAddrAria}>
          {#each current.localIPs as ip (ip)}
            <li class="candidate-item">
              <span class="ip-address" title={revealExit && compactIPv6(ip) !== ip ? ip : undefined}>{displayIP(ip, revealExit)}</span>
              <div class="network-tags">
                <span class="badge">{localScopeLabel(localScopeByIP.get(ip), locale)}</span>
                {#if comparison && comparison.addedLocalIPs.has(ip)}<span class="badge new">{m.common.added}</span>{/if}
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    </li>

    <li class="network-row">
      <div class="row-head w-full">
        <span class="row-label">{m.webrtc.page.ipv6AddrLabel}</span>
        {#if current.ipv6Global}
          <span class="ip-address" title={revealExit && compactIPv6(current.ipv6Global) !== current.ipv6Global ? current.ipv6Global : undefined}>{displayIP(current.ipv6Global, revealExit)}</span>
        {:else if !current.apiSupported}
          <span class="region">{m.webrtc.page.ipv6Skipped}</span>
        {:else}
          <span class="region">{m.webrtc.page.ipv6None}</span>
        {/if}
      </div>
    </li>
  </ul>
</div>

{#if current.candidates.length > 0 || removedAll.length > 0}
  <details class="resolver-details" style="grid-column: 1 / -1">
    <summary>
      <span class="summary-name"><Icon name="chevron-right" class="chevron" />{m.webrtc.page.detailsTitle}</span>
      <span class="address-count"><span class="font-mono">{m.webrtc.page.addressCount(current.candidates.length)}</span></span>
    </summary>
    <div class="resolver-groups">
      {#if current.candidates.length > 0}
        <ul class="detail-list" aria-label={m.webrtc.page.rawListAria}>
          {#each current.candidates as cand (`${cand.address}|${cand.type}|${cand.protocol}`)}
            <li class="detail-row">
              <span class="ip-address" title={revealExit && cand.kind !== 'mdns' && compactIPv6(cand.address) !== cand.address ? cand.address : undefined}>{cand.kind === 'mdns' ? cand.address : displayIP(cand.address, revealExit)}</span>
              <div class="network-tags">
                <span class="badge font-mono">{cand.protocol.toUpperCase()}</span>
                <span class="badge font-mono">{cand.type}</span>
                {#if cand.kind === 'mdns'}<span class="badge">mDNS</span>
                {:else if cand.kind === 'local'}<span class="badge">{localScopeLabel(cand.localScope, locale)}</span>
                {:else if suspectSet.has(canonicalIP(cand.address))}<span class="badge danger">{m.webrtc.page.tagDifferent}</span>
                {:else}<span class="badge">{m.webrtc.page.tagPublic}</span>{/if}
              </div>
            </li>
          {/each}
        </ul>
      {/if}
      {#if removedAll.length > 0}
        <div class="old-addresses">
          <p class="region">{busy ? m.common.noLongerSeenPrevious : m.common.noLongerSeenCurrent}</p>
          <ul class="resolver-addresses mt-2">
            {#each removedAll as ip (ip)}
              <li class="resolver-address"><span class="ip-address" title={revealExit && compactIPv6(ip) !== ip ? ip : undefined}>{displayIP(ip, revealExit)}</span></li>
            {/each}
          </ul>
        </div>
      {/if}
    </div>
  </details>
{/if}
