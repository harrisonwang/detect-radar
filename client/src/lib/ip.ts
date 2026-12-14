
function parseIPv4Octets(raw: string): number[] | null {
  const parts = raw.split('.');
  if (parts.length !== 4) return null;
  const out: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    if (part.length > 1 && part.startsWith('0')) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    out.push(n);
  }
  return out;
}

export function parseIPv6Words(raw: string): number[] | null {
  let s = raw.trim().toLowerCase();
  if (!s || !s.includes(':')) return null;
  const zoneIdx = s.indexOf('%');
  if (zoneIdx !== -1) s = s.slice(0, zoneIdx);

  const doubleColonParts = s.split('::');
  if (doubleColonParts.length > 2) return null;

  const parseSide = (side: string): number[] | null => {
    if (!side) return [];
    const tokens = side.split(':');
    const words: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (!tok) return null;
      if (tok.includes('.')) {
        if (i !== tokens.length - 1) return null;
        const octets = parseIPv4Octets(tok);
        if (!octets) return null;
        words.push((octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(tok)) return null;
        words.push(parseInt(tok, 16));
      }
    }
    return words;
  };

  if (doubleColonParts.length === 1) {
    const words = parseSide(doubleColonParts[0]);
    return words && words.length === 8 ? words : null;
  }

  const left = parseSide(doubleColonParts[0]);
  const right = parseSide(doubleColonParts[1]);
  if (!left || !right) return null;
  const missing = 8 - left.length - right.length;
  if (missing < 1) return null;
  return [...left, ...new Array<number>(missing).fill(0), ...right];
}

function isIPv4MappedWords(words: number[]): boolean {
  return (
    words[0] === 0 &&
    words[1] === 0 &&
    words[2] === 0 &&
    words[3] === 0 &&
    words[4] === 0 &&
    words[5] === 0xffff
  );
}

function formatIPv6RFC5952(words: number[]): string {
  if (isIPv4MappedWords(words)) {
    return `${words[6] >> 8}.${words[6] & 0xff}.${words[7] >> 8}.${words[7] & 0xff}`;
  }

  let bestStart = -1;
  let bestLen = 0;
  let curStart = -1;
  let curLen = 0;
  for (let i = 0; i < 8; i++) {
    if (words[i] === 0) {
      if (curStart === -1) curStart = i;
      curLen++;
      if (curLen > bestLen) {
        bestStart = curStart;
        bestLen = curLen;
      }
    } else {
      curStart = -1;
      curLen = 0;
    }
  }

  const hex = words.map((w) => w.toString(16));
  if (bestLen < 2) return hex.join(':');
  const left = hex.slice(0, bestStart).join(':');
  const right = hex.slice(bestStart + bestLen).join(':');
  return `${left}::${right}`;
}

export function canonicalIP(raw: string | null | undefined): string {
  const s = (raw ?? '').trim();
  if (!s) return '';
  const v4 = parseIPv4Octets(s);
  if (v4) return v4.join('.');
  const v6 = parseIPv6Words(s);
  if (v6) return formatIPv6RFC5952(v6);
  return s.toLowerCase();
}

export function parseStrictIP(raw: string | null | undefined): string {
  let s = (raw ?? '').trim().replace(/^["']+|["']+$/g, '').trim();
  if (!s) return '';

  // Handle bracketed IPv6 with optional :port, e.g. "[240e::1]:443"
  if (s.startsWith('[')) {
    const closeIdx = s.indexOf(']');
    if (closeIdx > 1) {
      const rest = s.slice(closeIdx + 1);
      if (rest === '' || /^:\d{1,5}$/.test(rest)) {
        s = s.slice(1, closeIdx);
      }
    }
  } else if (s.includes('.') && !s.includes('::')) {
    // Handle IPv4:port, e.g. "111.23.133.85:54321"
    const m = s.match(/^(\d{1,3}(?:\.\d{1,3}){3})(?::\d{1,5})?$/);
    if (m) s = m[1];
  }

  const v4 = parseIPv4Octets(s);
  if (v4) return v4.join('.');
  const v6 = parseIPv6Words(s);
  if (v6) return formatIPv6RFC5952(v6);
  return '';
}

function isPublicIPv4Octets(o: number[]): boolean {
  const [a, b, c] = o;
  if (a === 0 || a === 10 || a === 127) return false;
  if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT 100.64.0.0/10
  if (a === 169 && b === 254) return false; // link-local
  if (a === 172 && b >= 16 && b <= 31) return false; // RFC1918
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false;
  if (a === 192 && b === 168) return false; // RFC1918
  if (a === 198 && (b === 18 || b === 19)) return false; // benchmark / Fake-IP 198.18.0.0/15
  if (a === 198 && b === 51 && c === 100) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  if (a >= 224) return false; // multicast & reserved
  return true;
}

export function isPublicGlobalIP(raw: string | null | undefined): boolean {
  const ip = parseStrictIP(raw);
  if (!ip) return false;
  const v4 = parseIPv4Octets(ip);
  if (v4) return isPublicIPv4Octets(v4);

  const w = parseIPv6Words(ip);
  if (!w) return false;
  if (isIPv4MappedWords(w)) {
    return isPublicIPv4Octets([w[6] >> 8, w[6] & 0xff, w[7] >> 8, w[7] & 0xff]);
  }
  const allZero = w.every((x) => x === 0);
  if (allZero) return false; // ::
  if (w.slice(0, 7).every((x) => x === 0) && w[7] === 1) return false; // ::1
  if ((w[0] & 0xffc0) === 0xfe80) return false; // fe80::/10 link-local
  if ((w[0] & 0xfe00) === 0xfc00) return false; // fc00::/7 ULA
  if ((w[0] & 0xff00) === 0xff00) return false; // ff00::/8 multicast
  if (w[0] === 0x2001 && w[1] === 0x0db8) return false; // 2001:db8::/32 documentation
  return true;
}

export function extractFirstPublicIP(raw: string | null | undefined): string {
  const s = (raw ?? '').trim();
  if (!s) return '';
  for (const token of s.split(/[\s,;]+/)) {
    const ip = parseStrictIP(token);
    if (ip && isPublicGlobalIP(ip)) return ip;
  }
  return '';
}

export function isIPv6Address(raw: string | null | undefined): boolean {
  const words = parseIPv6Words(raw ?? '');
  return words !== null && !isIPv4MappedWords(words);
}

export function sameIP(a: string | null | undefined, b: string | null | undefined): boolean {
  const ca = canonicalIP(a);
  const cb = canonicalIP(b);
  return ca !== '' && ca === cb;
}

export function sameIPv6Prefix64(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const wa = parseIPv6Words(a ?? '');
  const wb = parseIPv6Words(b ?? '');
  if (!wa || !wb || isIPv4MappedWords(wa) || isIPv4MappedWords(wb)) return false;
  return wa[0] === wb[0] && wa[1] === wb[1] && wa[2] === wb[2] && wa[3] === wb[3];
}

export function sameExitOrPrefix64(
  candidateIP: string | null | undefined,
  exitIP: string | null | undefined,
): boolean {
  return sameIP(candidateIP, exitIP) || sameIPv6Prefix64(candidateIP, exitIP);
}
