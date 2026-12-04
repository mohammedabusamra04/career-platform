import env from '../../../config/env.js';
import type { MatchedJob } from '../../matching/matching.service.js';
import type { JobAnalysis } from '../../matching/matching.types.js';
import type { UserPreferences } from '../../preferences/preference.types.js';
import type { Job } from '../job.types.js';
import type { JobMatcher } from './pipeline.types.js';

/**
 * Analyzes unique jobs once and scores candidate matches against user preferences.
 */
export class PipelineMatchStage {
  constructor(
    private readonly matcher: JobMatcher,
    private readonly minimumMatchScore: number = env.minMatchScore,
  ) {}

  /**
   * Runs AI/rule analysis once per unique job in the batch.
   */
  public async analyzeUniqueJobs(jobs: Job[]): Promise<Map<string, JobAnalysis>> {
    if (jobs.length === 0) {
      return new Map<string, JobAnalysis>();
    }

    return this.matcher.analyzeJobs(jobs);
  }

  /**
   * Matches jobs for one user against precomputed analyses and applies minimum score filter.
   */
  public async matchQualityJobs(
    jobs: Job[],
    preferences: UserPreferences,
    analyses: Map<string, JobAnalysis>,
  ): Promise<MatchedJob[]> {
    const matchedJobs = await this.matcher.matchJobs(jobs, preferences, analyses);
    return matchedJobs.filter((matchedJob) => matchedJob.score >= this.minimumMatchScore);
  }
}
