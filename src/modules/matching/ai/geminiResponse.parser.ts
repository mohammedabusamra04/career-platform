import { WorkType } from '../../../shared/types/job.js';
import type { JobAnalysisResult, MatchingResult } from '../matching.types.js';
import { AIProviderError } from './aiProvider.error.js';

const WORK_TYPE_MAP: Record<string, WorkType> = {
  remote: WorkType.REMOTE,
  hybrid: WorkType.HYBRID,
  'on-site': WorkType.ON_SITE,
  onsite: WorkType.ON_SITE,
};

/**
 * Parses and validates raw JSON responses returned by Gemini endpoints.
 */
export class GeminiResponseParser {
  /**
   * Parses and validates a job matching response `{ score, reason }`.
   */
  public parseMatchingResponse(text: string | undefined): MatchingResult {
    if (!text) {
      throw new AIProviderError('AI returned an empty response');
    }

    const parsed = this.parseJsonObject(text, 'AI returned invalid JSON');
    if (!('score' in parsed) || !('reason' in parsed)) {
      throw new AIProviderError('AI returned an invalid matching result');
    }

    const { score, reason } = parsed;
    if (typeof score !== 'number' || score < 0 || score > 100) {
      throw new AIProviderError('AI returned an invalid score');
    }
    if (typeof reason !== 'string') {
      throw new AIProviderError('AI returned an invalid reason');
    }

    return { score, reason };
  }

  /**
   * Parses and validates a structured job analysis response.
   */
  public parseJobAnalysisResponse(text: string | undefined): JobAnalysisResult {
    if (!text) {
      throw new AIProviderError('AI returned an empty job analysis response');
    }

    const result = this.parseJsonObject(
      text,
      'AI returned invalid JSON for job analysis',
      'AI returned an invalid job analysis result',
    );

    if (
      typeof result.role !== 'string' ||
      !Array.isArray(result.skills) ||
      typeof result.experienceLevel !== 'string' ||
      typeof result.workType !== 'string' ||
      typeof result.summary !== 'string'
    ) {
      throw new AIProviderError('AI returned an invalid job analysis structure');
    }

    if (!result.skills.every((skill) => typeof skill === 'string')) {
      throw new AIProviderError('AI returned invalid job skills');
    }

    const workType = WORK_TYPE_MAP[result.workType.toLowerCase().trim()] ?? WorkType.ANY;

    return {
      role: result.role,
      skills: result.skills,
      experienceLevel: result.experienceLevel,
      workType,
      summary: result.summary,
    };
  }

  private parseJsonObject(
    text: string,
    invalidJsonPrefix: string,
    nonObjectMessage: string = 'AI returned an invalid matching result',
  ): Record<string, unknown> {
    const cleaned = text
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();

    let parsed: unknown;
    try {
      parsed = JSON.parse(cleaned);
    } catch (err: unknown) {
      throw new AIProviderError(`${invalidJsonPrefix}: ${(err as Error).message}`);
    }

    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new AIProviderError(nonObjectMessage);
    }

    return parsed as Record<string, unknown>;
  }
}
