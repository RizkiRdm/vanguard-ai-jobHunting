import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { Request, Route } from 'playwright';

/**
 * Central SSRF destination policy for every browser navigation.
 *
 * A destination is allowed only when it is http(s), its host is not a
 * localhost alias, and every resolved IP is public. Anything that cannot be
 * parsed or resolved is blocked (fail closed).
 *
 * Residual limitation: DNS is checked when the policy runs, but the browser
 * resolves again when connecting, so a rebinding attacker with a near-zero
 * TTL can still race the check. Closing that hole needs browser-level DNS
 * pinning, which the current architecture does not support.
 */
export type ResolveHost = (hostname: string) => Promise<string[]>;

const defaultResolveHost: ResolveHost = async (hostname) => {
  const records = await lookup(hostname, { all: true, verbatim: true });
  return records.map((record) => record.address);
};

function isProhibitedIPv4(a: number, b: number, c: number): boolean {
  return (
    a === 0 ||
    a === 10 ||
    (a === 100 && (b & 0xc0) === 0x40) ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && (b & 0xf0) === 0x10) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 0 && c === 2) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b & 0xfe) === 18) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224
  );
}

function expandIPv6(raw: string): number[] | null {
  const halves = raw.toLowerCase().split('::');
  if (halves.length > 2) return null;
  const parseHalf = (half: string): number[] | null => {
    if (half === '') return [];
    const groups: number[] = [];
    for (const [index, part] of half.split(':').entries()) {
      if (part.includes('.')) {
        if (index !== half.split(':').length - 1) return null;
        const octets = part.split('.').map(Number);
        if (
          octets.length !== 4 ||
          octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)
        ) {
          return null;
        }
        const [o1 = 0, o2 = 0, o3 = 0, o4 = 0] = octets;
        groups.push((o1 << 8) | o2, (o3 << 8) | o4);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
        groups.push(Number.parseInt(part, 16));
      }
    }
    return groups;
  };
  const left = parseHalf(halves[0] ?? '');
  if (left === null) return null;
  if (halves.length === 1) return left.length === 8 ? left : null;
  const right = parseHalf(halves[1] ?? '');
  if (right === null || left.length + right.length > 7) return null;
  return [...left, ...Array<number>(8 - left.length - right.length).fill(0), ...right];
}

function embeddedIPv4(g6: number, g7: number): boolean {
  const a = g6 >> 8;
  const b = g6 & 0xff;
  const c = g7 >> 8;
  return isProhibitedIPv4(a, b, c);
}

function isProhibitedIPv6(hostname: string): boolean {
  const groups = expandIPv6(hostname);
  if (!groups) return true;
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = groups;
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0 && g6 === 0) return true;
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
    return embeddedIPv4(g6, g7);
  }
  if (g0 === 0x64 && g1 === 0xff9b && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0) {
    return embeddedIPv4(g6, g7);
  }
  if (g0 === 0x100 && g1 === 0 && g2 === 0 && g3 === 0) return true;
  if (g0 === 0x2001 && g1 === 0xdb8) return true;
  if ((g0 & 0xfe00) === 0xfc00) return true;
  if ((g0 & 0xffc0) === 0xfe80) return true;
  return (g0 & 0xff00) === 0xff00;
}

/** True when the address is in a prohibited range; unparseable input fails closed. */
export function isProhibitedIp(ip: string): boolean {
  const host = ip.trim().toLowerCase().replace(/^\[/, '').replace(/\]$/, '');
  const version = isIP(host);
  if (version === 4) {
    const octets = host.split('.').map(Number);
    if (octets.length !== 4 || octets.some((octet) => !Number.isInteger(octet))) return true;
    const [a = 0, b = 0, c = 0] = octets;
    return isProhibitedIPv4(a, b, c);
  }
  if (version === 6) return isProhibitedIPv6(host);
  return true;
}

function parseDestination(raw: string): { hostname: string } | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  const hostname = url.hostname
    .replace(/^\[/, '')
    .replace(/\]$/, '')
    .replace(/\.$/, '')
    .toLowerCase();
  return hostname === '' ? null : { hostname };
}

function isBlockedHostname(hostname: string): boolean {
  return hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local');
}

/**
 * Synchronous check: scheme, localhost aliases, and IP-literal ranges.
 * Hostnames pass here and are DNS-checked by `isAllowedDestination`.
 * Note `new URL` already normalizes decimal/octal/hex IPv4 forms to
 * dotted-quad, so equivalent representations land here as plain IPs.
 */
export function passesLiteralPolicy(raw: string): boolean {
  const destination = parseDestination(raw);
  if (!destination) return false;
  if (isBlockedHostname(destination.hostname)) return false;
  return isIP(destination.hostname) === 0 || !isProhibitedIp(destination.hostname);
}

/** Full check: literal policy plus DNS resolution. Fails closed on any error. */
export async function isAllowedDestination(
  raw: string,
  resolveHost: ResolveHost = defaultResolveHost,
): Promise<boolean> {
  const destination = parseDestination(raw);
  if (!destination || !passesLiteralPolicy(raw)) return false;
  if (isIP(destination.hostname) !== 0) return true;
  let addresses: string[];
  try {
    addresses = await resolveHost(destination.hostname);
  } catch {
    return false;
  }
  return addresses.length > 0 && addresses.every((address) => !isProhibitedIp(address));
}

function isHttpUrl(raw: string): boolean {
  try {
    const protocol = new URL(raw).protocol;
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Playwright route guard installed for all requests. Navigation requests get
 * the full DNS policy (this also covers redirect hops and clicks, since each
 * request is intercepted anew); other http(s) requests get the literal
 * policy; non-http subresources (data:, blob:) are not network destinations
 * and pass through untouched.
 */
export function createDestinationGuard(resolveHost: ResolveHost = defaultResolveHost) {
  return async (route: Route, request: Request): Promise<void> => {
    try {
      const url = request.url();
      let allowed: boolean;
      if (request.isNavigationRequest()) {
        allowed = await isAllowedDestination(url, resolveHost);
      } else if (!isHttpUrl(url)) {
        allowed = true;
      } else {
        allowed = passesLiteralPolicy(url);
      }
      if (allowed) {
        await route.continue();
      } else {
        await route.abort('blockedbyclient');
      }
    } catch {
      await route.abort('blockedbyclient').catch(() => undefined);
    }
  };
}
