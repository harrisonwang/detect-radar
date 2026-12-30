import { formatParen, getMessages, isChineseLocale, joinList, type Locale } from '../i18n';
import type { DNSCheck } from './dnsCheck';
import { dnsExitType, dnsProvider, dnsRegion } from './dnsPresentation';
import type { DNSECSSubnet, DNSExit, DNSResolver } from './types';

function suspectIPs(check: DNSCheck): Set<string> {
  return new Set(check.verdict ? check.verdict.suspect_ips : undefined);
}

function sortedResolvers(check: DNSCheck) {
  const suspects = suspectIPs(check);
  return [...check.resolvers].sort((a, b) =>
    Number(suspects.has(b.ip)) - Number(suspects.has(a.ip)) ||
    b.rounds - a.rounds || a.ip.localeCompare(b.ip));
}

interface DNSNetwork {
  providerKey: string;
  name: string;
  country: string;
  type?: DNSResolver['network_type'];
  suspect: boolean;
  samples: DNSResolver[];
}

export function dnsNetworks(check: DNSCheck): Map<string, DNSNetwork> {
  const groups = new Map<string, DNSNetwork>();
  const suspects = suspectIPs(check);
  for (const resolver of sortedResolvers(check)) {
    const name = dnsProvider(resolver.isp);
    const { country, network_type: type } = resolver;
    const providerKey = name ? `provider:${name.toLowerCase()}` : resolver.asn || resolver.ip;
    const key = `${providerKey}|${country}`;
    const existing = groups.get(key);
    if (existing) {
      existing.samples.push(resolver);
    } else {
      groups.set(key, { providerKey, name, country, type, suspect: suspects.has(resolver.ip), samples: [resolver] });
    }
  }
  return groups;
}

export function dnsProviderGroups(networks: Iterable<DNSNetwork>, locale: Locale = 'zh-CN') {
  const unknownNetwork = getMessages(locale).common.unknownNetwork;
  const providers = new Map<string, DNSNetwork[]>();
  for (const network of networks) {
    const regions = providers.get(network.providerKey);
    if (regions) regions.push(network);
    else providers.set(network.providerKey, [network]);
  }
  return [...providers].map(([key, regions]) => {
    const ecsBySubnet = new Map<string, DNSECSSubnet>();
    for (const region of regions) {
      for (const sample of region.samples) {
        if (sample.ecs && sample.ecs.subnet) {
          const prev = ecsBySubnet.get(sample.ecs.subnet);
          if (!prev || (sample.ecs.suspect && !prev.suspect)) {
            ecsBySubnet.set(sample.ecs.subnet, sample.ecs);
          }
        }
      }
    }
    const ecsList = [...ecsBySubnet.values()].sort((a, b) => Number(Boolean(b.suspect)) - Number(Boolean(a.suspect)));
    const firstEcs = ecsList[0];
    return {
      key,
      name: regions[0].name || unknownNetwork,
      regions,
      suspect: regions.some((region) => region.suspect) || Boolean(firstEcs && firstEcs.suspect),
      type: regions.every((region) => region.type === regions[0].type) ? regions[0].type : undefined,
      ecsList,
    };
  });
}

function networkLabels(networks: DNSNetwork[], other: Set<string>, locale: Locale) {
  return dnsProviderGroups(networks, locale).map(({ key, name, regions }) => {
    if (!other.has(key)) return { name, region: '' };
    const joined = joinList(regions.map((r) => dnsRegion(r.country, locale)), locale);
    return { name, region: formatParen(joined, locale) };
  });
}

interface DNSChange {
  prefix?: string;
  removed?: ReturnType<typeof networkLabels>;
  text?: string;
}

function exitLabel(exit: DNSExit, locale: Locale) {
  const region = dnsRegion(exit.country, locale);
  const provider = dnsProvider(exit.network) || exit.asn;
  if (!provider) return region;
  return provider.startsWith(region) ? provider : `${region} · ${provider}`;
}

export function compareDNS(
  previous: DNSCheck,
  current: DNSCheck,
  after: Map<string, DNSNetwork>,
  tense: 'current' | 'previous' = 'current',
  locale: Locale = 'zh-CN',
) {
  const c = getMessages(locale).dns.compare;
  const cur = tense === 'current';
  const before = dnsNetworks(previous);
  const beforeProviders = new Set([...before.values()].map((network) => network.providerKey));
  const afterProviders = new Set([...after.values()].map((network) => network.providerKey));
  const removed = [...before].filter(([key]) => !after.has(key)).map(([, n]) => n);
  const added = [...after].filter(([key]) => !before.has(key)).map(([, n]) => n);
  const oldDNS = networkLabels(removed, afterProviders, locale);
  const newDNS = joinList(
    networkLabels(added, beforeProviders, locale).map(({ name, region }) => name + region),
    locale,
  );
  const beforeIPs = new Set(previous.resolvers.map((r) => r.ip));
  const afterIPs = new Set(current.resolvers.map((r) => r.ip));
  const addedIPs = new Set([...afterIPs].filter((ip) => !beforeIPs.has(ip)));
  const removedIPs = [...beforeIPs].filter((ip) => !afterIPs.has(ip));
  const dnsIPsChanged = addedIPs.size > 0 || removedIPs.length > 0;
  const sameDNS = !added.length && !removed.length && [...before].every(([key, n]) => {
    const next = after.get(key);
    return Boolean(next && next.type === n.type && next.suspect === n.suspect);
  });

  const dnsChanges: DNSChange[] = [];
  if (oldDNS.length && newDNS && removed.length === before.size && added.length === after.size) {
    dnsChanges.push({ removed: oldDNS, text: ` → ${newDNS}` });
  } else {
    if (oldDNS.length) {
      const base = cur ? c.removedCurrent : c.removedPrevious;
      const space = isChineseLocale(locale) && /^[A-Za-z0-9]/.test(oldDNS[0].name) ? ' ' : '';
      dnsChanges.push({ prefix: `${base}${space}`, removed: oldDNS });
    }
    if (newDNS) {
      const base = cur ? c.addedCurrent : c.addedPrevious;
      const space = isChineseLocale(locale) && /^[A-Za-z0-9]/.test(newDNS) ? ' ' : '';
      dnsChanges.push({ text: `${base}${space}${newDNS}` });
    }
  }
  if (!dnsChanges.length && !sameDNS) dnsChanges.push({ text: c.attributionChanged });
  if (!dnsChanges.length && dnsIPsChanged) dnsChanges.push({ text: c.ipsOnlyChanged });

  const oldExit = previous.exit;
  const newExit = current.exit;
  let exitChange = '';
  if (!oldExit || !oldExit.ip || !newExit || !newExit.ip) {
    const noOld = !oldExit || !oldExit.ip;
    const noNew = !newExit || !newExit.ip;
    exitChange = noOld && noNew
      ? c.bothMissing
      : noOld
        ? c.prevMissing
        : cur
          ? c.curMissingCurrent
          : c.curMissingPrevious;
  } else {
    const sameExitIdentity =
      oldExit.ip === newExit.ip &&
      oldExit.country === newExit.country &&
      (oldExit.asn || '') === (newExit.asn || '') &&
      dnsExitType(oldExit) === dnsExitType(newExit);
    if (!sameExitIdentity && exitLabel(oldExit, locale) !== exitLabel(newExit, locale)) {
      exitChange = `${exitLabel(oldExit, locale)} → ${exitLabel(newExit, locale)}`;
    } else if (oldExit.ip !== newExit.ip) {
      exitChange = c.exitIPChanged;
    } else if (oldExit.asn !== newExit.asn || dnsExitType(oldExit) !== dnsExitType(newExit)) {
      exitChange = c.attributionChanged;
    }
  }

  const beforeStatus = previous.verdict ? previous.verdict.state : undefined;
  const afterStatus = current.verdict ? current.verdict.state : undefined;
  const beforeReason = previous.verdict ? previous.verdict.reason : undefined;
  const afterReason = current.verdict ? current.verdict.reason : undefined;
  const previousVerdict = beforeStatus !== afterStatus ? beforeStatus : undefined;
  const stable = !exitChange && sameDNS && !previousVerdict && beforeReason === afterReason
    && afterStatus !== 'unknown' && previous.observedRounds === previous.totalRounds
    && current.observedRounds === current.totalRounds;
  return {
    previousVerdict,
    improved: beforeStatus === 'suspected' && afterStatus === 'clear',
    summary: stable ? (dnsIPsChanged ? c.sameProvidersNewIPs : c.identical) : '',
    dnsChanges, exitChange, addedIPs, removedIPs,
  };
}
