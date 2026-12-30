import dns from 'node:dns/promises';
import net from 'node:net';

export interface DnsAddressRecord {
  address: string;
  family: number;
}

export type DnsLookupFn = (hostname: string) => Promise<DnsAddressRecord[]>;

export interface UrlSafetyOptions {
  lookup?: DnsLookupFn;
}

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsafeUrlError';
  }
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
]);

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  if (!net.isIPv4(ip)) {
    return null;
  }
  const parts = ip.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return null;
  }
  return [parts[0], parts[1], parts[2], parts[3]];
}

function isDisallowedIpv4Octets(a: number, b: number, c: number): boolean {
  if (a === 0) return true; // 0.0.0.0/8 unspecified
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 IETF protocol
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
  if (a >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved
  return false;
}

function expandIpv6Hextets(rawIp: string): number[] | null {
  const ip = rawIp.split('%')[0]?.trim().toLowerCase() ?? '';
  if (!net.isIPv6(ip)) {
    return null;
  }

  let normalized = ip;
  const lastColon = normalized.lastIndexOf(':');
  if (lastColon !== -1 && normalized.includes('.')) {
    const ipv4Tail = normalized.slice(lastColon + 1);
    const octets = parseIpv4Octets(ipv4Tail);
    if (!octets) return null;
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    normalized = `${normalized.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = normalized.split('::');
  if (halves.length > 2) return null;

  const left = halves[0] ? halves[0].split(':').filter(Boolean) : [];
  const right = halves[1] ? halves[1].split(':').filter(Boolean) : [];
  const missing = 8 - (left.length + right.length);
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) {
    return null;
  }

  const full = [...left, ...Array<string>(Math.max(0, missing)).fill('0'), ...right];
  if (full.length !== 8) return null;

  const hextets = full.map((h) => Number.parseInt(h, 16));
  if (hextets.some((n) => Number.isNaN(n) || n < 0 || n > 0xffff)) {
    return null;
  }
  return hextets;
}

function isDisallowedIpv6(ip: string): boolean {
  const hextets = expandIpv6Hextets(ip);
  if (!hextets) return true;

  const allZeroPrefix =
    hextets[0] === 0 &&
    hextets[1] === 0 &&
    hextets[2] === 0 &&
    hextets[3] === 0 &&
    hextets[4] === 0;

  // :: (unspecified) and ::1 (loopback)
  if (
    allZeroPrefix &&
    hextets[5] === 0 &&
    hextets[6] === 0 &&
    (hextets[7] === 0 || hextets[7] === 1)
  ) {
    return true;
  }

  // ::ffff:0:0/96 (IPv4-mapped) or ::/96 (IPv4-compatible)
  if (allZeroPrefix && (hextets[5] === 0xffff || hextets[5] === 0)) {
    const a = (hextets[6] >> 8) & 0xff;
    const b = hextets[6] & 0xff;
    const c = (hextets[7] >> 8) & 0xff;
    return isDisallowedIpv4Octets(a, b, c);
  }

  // fc00::/7 (Unique Local Address)
  if ((hextets[0] & 0xfe00) === 0xfc00) {
    return true;
  }

  // fe80::/10 (Link-local)
  if ((hextets[0] & 0xffc0) === 0xfe80) {
    return true;
  }

  // ff00::/8 (Multicast)
  if ((hextets[0] & 0xff00) === 0xff00) {
    return true;
  }

  return false;
}

/**
 * Returns true when an IPv4 or IPv6 literal is loopback, private, link-local,
 * unspecified, multicast, or otherwise non-public.
 */
export function isDisallowedIp(rawIp: string): boolean {
  const ip = rawIp.trim();
  const ipv4 = parseIpv4Octets(ip);
  if (ipv4) {
    return isDisallowedIpv4Octets(ipv4[0], ipv4[1], ipv4[2]);
  }
  if (net.isIPv6(ip.split('%')[0] ?? '')) {
    return isDisallowedIpv6(ip);
  }
  return true;
}

function stripIpv6Brackets(hostname: string): string {
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    return hostname.slice(1, -1);
  }
  return hostname;
}

function isDisallowedHostname(hostname: string): boolean {
  const normalized = hostname.replace(/\.+$/, '').toLowerCase();
  if (!normalized) return true;
  if (BLOCKED_HOSTNAMES.has(normalized)) return true;
  return (
    normalized.endsWith('.localhost') ||
    normalized.endsWith('.local') ||
    normalized.endsWith('.internal')
  );
}

/**
 * Validates that a URL uses http(s), carries no embedded credentials,
 * and targets only publicly routable IP addresses (including after DNS resolution).
 */
export async function assertSafePublicUrl(
  rawUrl: string,
  options?: UrlSafetyOptions,
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new UnsafeUrlError('Invalid URL format');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new UnsafeUrlError(`Disallowed URL scheme: ${parsed.protocol}`);
  }

  if (parsed.username !== '' || parsed.password !== '') {
    throw new UnsafeUrlError('Credentials in URL are not allowed');
  }

  const host = stripIpv6Brackets(parsed.hostname);
  if (!host || isDisallowedHostname(host)) {
    throw new UnsafeUrlError(`Disallowed hostname: ${parsed.hostname || 'empty'}`);
  }

  if (net.isIP(host) !== 0) {
    if (isDisallowedIp(host)) {
      throw new UnsafeUrlError(`Disallowed non-public IP destination: ${host}`);
    }
    return parsed;
  }

  const lookupFn: DnsLookupFn =
    options?.lookup ?? ((hostname) => dns.lookup(hostname, { all: true }));
  const records = await lookupFn(host);
  if (!Array.isArray(records) || records.length === 0) {
    throw new UnsafeUrlError(`Hostname did not resolve to any IP address: ${host}`);
  }

  for (const record of records) {
    if (!record?.address || isDisallowedIp(record.address)) {
      throw new UnsafeUrlError(
        `Hostname ${host} resolved to disallowed non-public IP: ${record?.address ?? 'unknown'}`,
      );
    }
  }

  return parsed;
}
