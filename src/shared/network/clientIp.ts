export interface ClientIpRequest {
  ip?: string;
  socket?: {
    remoteAddress?: string;
  };
}

/**
 * Normalizes IPv6-mapped IPv4 addresses (e.g. ::ffff:127.0.0.1 -> 127.0.0.1)
 * and trims whitespace.
 */
export function normalizeClientIp(rawIp: string | undefined | null): string {
  const trimmed = (rawIp ?? '').trim();
  if (!trimmed) {
    return 'unknown';
  }
  if (trimmed.toLowerCase().startsWith('::ffff:')) {
    return trimmed.slice(7);
  }
  return trimmed;
}

/**
 * Reads the framework-resolved client IP (Express req.ip, honoring app.set('trust proxy', hops))
 * without trusting raw user-supplied X-Forwarded-For prefixes.
 */
export function resolveClientIp(req: ClientIpRequest): string {
  const frameworkIp = normalizeClientIp(req.ip);
  if (frameworkIp !== 'unknown') {
    return frameworkIp;
  }
  return normalizeClientIp(req.socket?.remoteAddress);
}
