import { describe, expect, it } from 'vitest';
import {
  buildJobPath,
  buildJobSlug,
  parseJobLookupToken,
  toShortJobId,
} from '../../../src/modules/publicWeb/jobSlug.js';

describe('TASK-82: jobSlug generation and short-id round-trip', () => {
  const sampleUuid = '41e24acb-9b2f-4c8d-8e1a-1234567890ab';

  it('produces a stable, ASCII-safe slug with trailing 8-char short id', () => {
    const slugA = buildJobSlug('Senior Backend Engineer (Node.js / TypeScript)', sampleUuid);
    const slugB = buildJobSlug('Senior Backend Engineer (Node.js / TypeScript)', sampleUuid);

    expect(slugA).toBe(slugB);
    expect(slugA).toMatch(/^[a-z0-9-]+$/);
    expect(slugA).toBe('senior-backend-engineer-node-js-typescript-41e24acb');
    expect(buildJobPath('Senior Backend Engineer', sampleUuid)).toBe(
      '/jobs/senior-backend-engineer-41e24acb',
    );
  });

  it('falls back to a safe ASCII prefix for Arabic-only titles and preserves short id', () => {
    const slug = buildJobSlug('مهندس برمجيات خلفية', sampleUuid);
    expect(slug).toMatch(/^[a-z0-9-]+$/);
    expect(slug.endsWith('-41e24acb')).toBe(true);
    expect(parseJobLookupToken(slug)).toEqual({
      isFullUuid: false,
      lookupId: '41e24acb',
    });
  });

  it('round-trips short id and accepts full UUID tokens', () => {
    expect(toShortJobId(sampleUuid)).toBe('41e24acb');
    const pathSlug = buildJobSlug('Staff Platform Engineer', sampleUuid);
    expect(parseJobLookupToken(pathSlug)).toEqual({
      isFullUuid: false,
      lookupId: '41e24acb',
    });
    expect(parseJobLookupToken(sampleUuid)).toEqual({
      isFullUuid: true,
      lookupId: sampleUuid,
    });
  });
});
