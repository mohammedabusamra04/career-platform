import logger from '../../../shared/utils/logger.js';

/**
 * Unwraps Google Alerts / Google redirect URLs (`google.com/url?url=...` or `?q=...`)
 * back to their destination target URL.
 */
export function unwrapRedirectUrl(rawUrl: string | undefined | null): string {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return '';

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if ((host === 'google.com' || host.endsWith('.google.com')) && parsed.pathname === '/url') {
      const target = parsed.searchParams.get('url') || parsed.searchParams.get('q');
      if (target && /^https?:\/\//i.test(target.trim())) {
        return target.trim();
      }
    }
  } catch (err: unknown) {
    logger.debug(`[RedirectUrl] Redirect unwrap skipped for ${trimmed}: ${(err as Error).message}`);
  }

  return trimmed;
}
