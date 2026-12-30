import { describe, it, expect } from 'vitest';
import ms from 'ms';
import {
  decodeHtmlEntities,
  stripControlCharacters,
  stripHtml,
  sanitizeSingleLine,
  sanitizeMultiLine,
} from '../../../src/modules/jobs/sanitization/htmlSanitizer.js';
import {
  cleanUrl,
  isValidUrl,
  stripUtmParams,
} from '../../../src/modules/jobs/sanitization/urlSanitizer.js';
import { parsePublicationDate } from '../../../src/modules/jobs/sanitization/dateNormalizer.js';
import { normalizeLocation } from '../../../src/modules/jobs/sanitization/locationNormalizer.js';
import {
  INVALID_COMPANY_PLACEHOLDERS,
  isPlaceholderCompany,
  sanitizeCompanyName,
} from '../../../src/modules/jobs/sanitization/companySanitizer.js';
import { normalizeJob } from '../../../src/modules/jobs/job.normalizer.js';

describe('TASK-51 Job Sanitizer Decomposition Edge Cases', () => {
  it('decodes decimal and hexadecimal HTML entities in htmlSanitizer', () => {
    expect(decodeHtmlEntities('A&#160;B&#x2014;C')).toBe('A\u00A0B—C');
    expect(decodeHtmlEntities('plain text')).toBe('plain text');
    expect(stripControlCharacters('ok\x01\x7F\t\n')).toBe('ok\t\n');
    expect(stripHtml('<p>Hello<br/>World</p>')).toBe('Hello\nWorld');
    expect(sanitizeSingleLine('  <div>Line1\nLine2</div>  ')).toBe('Line1 Line2');
    expect(sanitizeMultiLine('<p>First</p><p>Second</p>')).toBe('First\nSecond');
  });

  it('validates HTTP/HTTPS protocols and strips tracking params in urlSanitizer', () => {
    expect(isValidUrl('ftp://files.example.com/job')).toBe(false);
    expect(isValidUrl('https://jobs.example.com/1')).toBe(true);
    expect(stripUtmParams('   ')).toBe('');
    expect(cleanUrl('https://jobs.example.com/view?utm_source=x&fbclid=y&role=backend')).toBe(
      'https://jobs.example.com/view?role=backend',
    );
  });

  it('handles edge cases in dateNormalizer', () => {
    const now = new Date('2026-12-01T12:00:00Z');
    expect(parsePublicationDate(0, now).getTime()).toBe(now.getTime());
    expect(parsePublicationDate(-100, now).getTime()).toBe(now.getTime());
    expect(parsePublicationDate(new Date('invalid'), now).getTime()).toBe(now.getTime());
    expect(parsePublicationDate('منذ دقيقتين', now).getTime()).toBe(now.getTime() - ms('2m'));
    expect(parsePublicationDate('منذ شهرين', now).getTime()).toBe(now.getTime() - ms('60d'));
    expect(parsePublicationDate('أمس', now).getTime()).toBe(now.getTime() - ms('1d'));
    expect(parsePublicationDate('an hour ago', now).getTime()).toBe(now.getTime() - ms('1h'));
    expect(parsePublicationDate('2 years ago', now).getTime()).toBe(now.getTime() - 2 * ms('365d'));
  });

  it('prioritizes city match before country fallback in locationNormalizer', () => {
    const gaza = normalizeLocation('Gaza, Palestine (Remote)');
    expect(gaza.city).toBe('Gaza');
    expect(gaza.country).toBe('PS');
    expect(gaza.isRemote).toBe(true);

    const countryOnly = normalizeLocation('Germany');
    expect(countryOnly.city).toBeUndefined();
    expect(countryOnly.country).toBe('DE');
    expect(countryOnly.isRemote).toBe(false);
  });

  describe('TASK-74.1: Placeholder Company Predicate & Title Suffix Repair', () => {
    it('exports a unified placeholder set and isPlaceholderCompany predicate', () => {
      const requiredPlaceholders = [
        'goto',
        'Company',
        'Direct Employer',
        'Djinni Employer',
        'Unknown',
        'N/A',
      ];

      for (const placeholder of requiredPlaceholders) {
        expect(isPlaceholderCompany(placeholder)).toBe(true);
        expect(INVALID_COMPANY_PLACEHOLDERS.has(placeholder.toLowerCase())).toBe(true);
      }

      expect(isPlaceholderCompany('  direct   employer  ')).toBe(true);
      expect(isPlaceholderCompany('')).toBe(true);
      expect(isPlaceholderCompany('   ')).toBe(true);
      expect(isPlaceholderCompany(null)).toBe(true);
      expect(isPlaceholderCompany(undefined)).toBe(true);

      expect(isPlaceholderCompany('Headway')).toBe(false);
      expect(isPlaceholderCompany('Stripe')).toBe(false);
      expect(isPlaceholderCompany('Vercel')).toBe(false);
    });

    it('repairs placeholder company from "@ Employer" title suffix in normalizeJob without changing title', () => {
      const title = 'Senior Product Designer, Patient Growth @ Headway';
      const repairedFromDirect = normalizeJob({
        title,
        company: 'Direct Employer',
        url: 'https://boards.greenhouse.io/headway/jobs/1',
      });
      const repairedFromGoto = normalizeJob({
        title,
        company: 'goto',
        url: 'https://boards.greenhouse.io/headway/jobs/1',
      });

      expect(repairedFromDirect.company).toBe('Headway');
      expect(repairedFromDirect.title).toBe(title);
      expect(repairedFromGoto.company).toBe('Headway');
      expect(repairedFromGoto.title).toBe(title);
    });

    it('keeps placeholder status when no real "@ Employer" suffix is present and does not overwrite real companies', () => {
      const unresolved = normalizeJob({
        title: 'Backend Engineer',
        company: 'Company',
        url: 'https://example.com/jobs/2',
      });
      expect(unresolved.title).toBe('Backend Engineer');
      expect(isPlaceholderCompany(unresolved.company)).toBe(true);
      expect(sanitizeCompanyName('Company', '')).toBe('');

      const placeholderInTitle = normalizeJob({
        title: 'Backend Engineer @ Unknown',
        company: 'goto',
        url: 'https://example.com/jobs/3',
      });
      expect(placeholderInTitle.title).toBe('Backend Engineer @ Unknown');
      expect(isPlaceholderCompany(placeholderInTitle.company)).toBe(true);

      const alreadyReal = normalizeJob({
        title: 'Senior Frontend Engineer @ LegacyName',
        company: 'Stripe',
        url: 'https://stripe.com/jobs/4',
      });
      expect(alreadyReal.company).toBe('Stripe');
    });
  });
});
