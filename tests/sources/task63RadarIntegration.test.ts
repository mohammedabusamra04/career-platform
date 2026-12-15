import { describe, it, expect, vi, beforeEach } from 'vitest';
import { activeJobSources } from '../../src/config/services.js';
import { JobSourceType } from '../../src/modules/jobs/job.types.js';
import { JobSourceRegistry } from '../../src/modules/jobs/sources/jobSource.registry.js';
import {
  ALWAYS_FULL_API_SOURCES,
  SNIPPET_FALLBACK_SOURCES,
  resolveInitialAnalysisStatus,
} from '../../src/modules/jobs/enrichment/enrichmentTrigger.js';
import { FingerprintService } from '../../src/modules/deduplication/fingerprint.service.js';
import { JobSourceCoordinator } from '../../src/modules/jobs/sources/core/jobSourceCoordinator.js';
import { CircuitState } from '../../src/modules/jobs/sources/core/circuitBreaker.js';
import type { JobSource } from '../../src/modules/jobs/sources/core/jobSource.interface.js';

describe('TASK-63 Source Radar Registration, Enrichment Categorization & Circuit Breakers', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('registers all 14 new adapters in activeJobSources and JobSourceRegistry', () => {
    const activeTypes = new Set(activeJobSources.map((s) => s.type));
    const expectedNewTypes: JobSourceType[] = [
      JobSourceType.HIMALAYAS,
      JobSourceType.JOBICY,
      JobSourceType.REMOTE_OK,
      JobSourceType.REAL_WORK_FROM_ANYWHERE,
      JobSourceType.FOUR_DAY_WEEK,
      JobSourceType.WORKING_NOMADS,
      JobSourceType.DAILY_REMOTE,
      JobSourceType.JOBGETHER,
      JobSourceType.BRIGHT_GAZA,
      JobSourceType.GGATEWAY,
      JobSourceType.TABBY,
      JobSourceType.YABNEE,
      JobSourceType.WORKABLE,
      JobSourceType.TEAMTAILOR,
    ];

    for (const sourceType of expectedNewTypes) {
      expect(activeTypes.has(sourceType)).toBe(true);
      expect(JobSourceRegistry.formatSourceBadge(sourceType, 'en')).not.toContain('_');
      expect(JobSourceRegistry.formatSourceBadge(sourceType, 'ar')).toContain('المنصة:');
    }
  });

  it('categorizes full-description API/RSS sources vs snippet-based sources in enrichmentTrigger', () => {
    for (const fullSource of ['himalayas', 'jobicy', 'remote_ok', 'real_work_from_anywhere']) {
      expect(ALWAYS_FULL_API_SOURCES.has(fullSource)).toBe(true);
      expect(
        resolveInitialAnalysisStatus({
          source: fullSource,
          title: 'Backend Engineer',
          description: 'Full description returned by API.',
          url: 'https://example.com/job/1',
        }),
      ).toBe('READY');
    }

    for (const snippetSource of [
      'four_day_week',
      'working_nomads',
      'daily_remote',
      'jobgether',
      'bright_gaza',
      'ggateway',
      'tabby',
      'yabnee',
      'workable',
      'teamtailor',
    ]) {
      expect(SNIPPET_FALLBACK_SOURCES.has(snippetSource)).toBe(true);
      expect(
        resolveInitialAnalysisStatus({
          source: snippetSource,
          title: 'Backend Engineer',
          description: 'Short snippet',
          url: 'https://example.com/job/1',
        }),
      ).toBe('PENDING');
    }
  });

  it('generates deterministic deduplication keys and wraps sources with CircuitBreaker & SourceHealthMonitor', async () => {
    const fp = new FingerprintService();
    const key1 = fp.generate({
      title: 'Senior Backend Engineer',
      company: 'Foothill',
      url: 'https://foothill.na.teamtailor.com/jobs/123?utm_source=radar',
    });
    const key2 = fp.generate({
      title: 'Senior Backend Engineer',
      company: 'Foothill',
      url: 'https://foothill.na.teamtailor.com/jobs/123',
    });
    expect(key1).toBe(key2);

    const flakySource: JobSource = {
      type: JobSourceType.HIMALAYAS,
      fetchJobs: vi.fn().mockRejectedValue(new Error('HTTP 503: Unavailable')),
    };
    const coordinator = new JobSourceCoordinator([flakySource], 1000, { failureThreshold: 2 });

    await coordinator.fetchJobs();
    await coordinator.fetchJobs();

    const breaker = coordinator.getCircuitBreaker(JobSourceType.HIMALAYAS);
    expect(breaker?.getState()).toBe(CircuitState.OPEN);
    const healthMap = coordinator.getSourceHealthMap();
    expect(healthMap[JobSourceType.HIMALAYAS]?.circuitBreakerState).toBe(CircuitState.OPEN);
  });
});
