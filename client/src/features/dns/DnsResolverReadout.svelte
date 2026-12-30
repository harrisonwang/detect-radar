<script lang="ts">
  import { getMessages, joinList, type Locale } from '../../i18n';
  import Icon from '../../components/Icon.svelte';
  import type { DNSCheck, compareDNS, dnsProviderGroups } from '../../lib/dnsCheck';
  import { dnsProvider, dnsRegion } from '../../lib/dnsPresentation';
  import { compactIPv6, displayIP, displayIPsInText } from '../../lib/ipDisplay';

  interface Props {
    locale: Locale;
    current: DNSCheck;
    providers: ReturnType<typeof dnsProviderGroups>;
    comparison: ReturnType<typeof compareDNS> | null;
    suspectedTitle: string;
    revealExit: boolean;
    busy: boolean;
    hasError: boolean;
  }

  let {
    locale,
    current,
    providers,
    comparison,
    suspectedTitle,
    revealExit,
    busy,
    hasError,
  }: Props = $props();

  let m = $derived(getMessages(locale));
  let suspectIPs = $derived(current.verdict && current.verdict.suspect_ips ? current.verdict.suspect_ips : []);
</script>

<div class="reading">
  <p class="field"><Icon name="diagram-project" />DNS</p>
  <ul class="network-list" aria-label={m.dns.page.networkListAria}>
    {#each providers as provider (provider.key)}
      <li class="network-row" class:suspect-network={provider.suspect}>
        <div class="network-row-main">
          <div class="network-identity">
            {#if provider.suspect}
              <span class="suspect-dot" aria-hidden="true"></span><span class="sr-only">{suspectedTitle}</span>
            {/if}
            <span class="network-name">{provider.name}</span>
            <span class="region">{joinList(provider.regions.map((region) => dnsRegion(region.country, locale)), locale)}</span>
          </div>
          <div class="network-tags">
            {#if provider.type === 'public'}
              <span class="badge">{m.dns.page.tagPublic}</span>
            {:else if provider.type === 'access'}
              <span class="badge">{m.dns.page.tagAccess}</span>
            {/if}
          </div>
        </div>
        {#if provider.ecsList.length > 0}
          <div class="ecs-list">
            {#each provider.ecsList as ecs (ecs.subnet)}
              {@const ecsPlace = [dnsProvider(ecs.isp ? ecs.isp : ''), ecs.country ? dnsRegion(ecs.country, locale) : ''].filter(Boolean).join(' · ')}
              <div class="ecs-subrow" class:is-suspect={ecs.suspect}>
                <span class="ecs-arrow" aria-hidden="true">↳</span>
                <span class="ecs-label">{m.dns.page.ecsSubnetLabel}</span>
                {#if ecsPlace}<span class="ecs-place">{ecsPlace}</span>{/if}
                <span class="ecs-cidr font-mono">{displayIPsInText(ecs.subnet, revealExit)}</span>
                {#if ecs.suspect}
                  <span class="badge ecs-leak">{m.dns.page.ecsMismatchTag}</span>
                {/if}
              </div>
            {/each}
          </div>
        {/if}
      </li>
    {/each}
  </ul>
</div>

{#if providers.length}
  <details class="resolver-details" style="grid-column: 1 / -1">
    <summary>
      <span class="summary-name">
        <Icon name="chevron-right" class="chevron" />
        {m.dns.page.detailsTitle}
      </span>
      <span class="address-count"><span class="font-mono">{m.dns.page.addressCount(current.resolvers.length)}</span></span>
    </summary>
    <div class="resolver-groups">
      <ul aria-label={m.dns.page.groupedAria}>
        {#each providers as provider (provider.key)}
          <li class="resolver-provider">
            <div class="network-identity provider-heading">
              <span class="network-name">{provider.name}</span>
              {#if provider.regions.length === 1}<span class="region">{dnsRegion(provider.regions[0].country, locale)}</span>{/if}
            </div>
            <div class="region-groups">
              {#each provider.regions as region (region.country)}
                <div>
                  {#if provider.regions.length > 1}<p class="region mb-1.5">{dnsRegion(region.country, locale)}</p>{/if}
                  <ul class="resolver-addresses">
                    {#each region.samples as resolver (resolver.ip)}
                      {@const ecsSub = resolver.ecs && resolver.ecs.subnet ? resolver.ecs.subnet : ''}
                      {@const ecsSuspect = Boolean(resolver.ecs && resolver.ecs.suspect)}
                      <li class="resolver-address">
                        {#if suspectIPs.includes(resolver.ip) || ecsSuspect}
                          <span class="suspect-dot" aria-hidden="true"></span><span class="sr-only">{suspectedTitle}</span>
                        {/if}
                        <span class="ip-address" title={revealExit && compactIPv6(resolver.ip) !== resolver.ip ? resolver.ip : undefined}>{displayIP(resolver.ip, revealExit)}</span>
                        {#if ecsSub}
                          <span class="badge" class:ecs-leak={ecsSuspect}>{m.dns.page.ecsDetailTag(displayIPsInText(ecsSub, revealExit))}</span>
                        {/if}
                        {#if !hasError && comparison && comparison.addedIPs.has(resolver.ip)}<span class="badge new">{m.common.added}</span>{/if}
                      </li>
                    {/each}
                  </ul>
                </div>
              {/each}
            </div>
          </li>
        {/each}
      </ul>
      {#if !hasError && comparison && comparison.removedIPs.length}
        <div class="old-addresses">
          <p class="region">{busy ? m.common.noLongerSeenPrevious : m.common.noLongerSeenCurrent}</p>
          <ul class="resolver-addresses mt-2">
            {#each comparison.removedIPs as ip (ip)}
              <li class="resolver-address"><span class="ip-address" title={revealExit && compactIPv6(ip) !== ip ? ip : undefined}>{displayIP(ip, revealExit)}</span></li>
            {/each}
          </ul>
        </div>
      {/if}
    </div>
  </details>
{/if}
