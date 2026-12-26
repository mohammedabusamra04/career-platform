import { z } from 'zod';
import { RemoteScope, Specialization } from '../../../shared/types/domain.types.js';
import { GeminiProvider } from '../../matching/ai/gemini.provider.js';
import { normalizeTargetCountry } from '../../preferences/marketScope.taxonomy.js';
import logger from '../../../shared/utils/logger.js';
import type {
  AmbiguityResolver,
  AmbiguityResolutionInput,
  AmbiguityResolutionOutput,
  RemoteScopeResolutionInput,
  RemoteScopeResolutionOutput,
} from './classificationTypes.js';

/**
 * Zod Schema for Structured AI Ambiguity Resolution (TASK-31.2 / Issue #95).
 * Enforces strict typing against domain Specialization enum with bounded confidence and reasoning.
 */
export const AIAmbiguityResolutionSchema = z.object({
  isTechnical: z.boolean().optional(),
  specialization: z.nativeEnum(Specialization).nullable(),
  confidence: z.number().min(0).max(1),
  reasoning: z.string().max(200),
});

export const AIRemoteScopeResolutionSchema = z.object({
  remoteScope: z.nativeEnum(RemoteScope),
  workType: z.enum(['ON_SITE', 'HYBRID', 'REMOTE']).optional(),
  country: z.string().max(64).nullable().optional(),
  confidence: z.number().min(0).max(1),
  reasoning: z.string().max(200),
});

export type AIAmbiguityResolution = z.infer<typeof AIAmbiguityResolutionSchema>;
export type AIRemoteScopeResolution = z.infer<typeof AIRemoteScopeResolutionSchema>;

/** Minimal interface for text generation capability in AI providers. */
export interface TextGenerator {
  generateText(prompt: string): Promise<string | undefined>;
}

export interface AiClassificationStats {
  totalAiCalls: number;
  specializationResolved: number;
  remoteScopeResolved: number;
  restrictedToCountry: number;
  workTypeConflictsResolved: number;
  aiFailures: number;
  lastUpdatedAt: string | null;
  lastError: string | null;
  failureReasons: Record<string, number>;
}

const aiStats: AiClassificationStats = {
  totalAiCalls: 0,
  specializationResolved: 0,
  remoteScopeResolved: 0,
  restrictedToCountry: 0,
  workTypeConflictsResolved: 0,
  aiFailures: 0,
  lastUpdatedAt: null,
  lastError: null,
  failureReasons: {},
};

export function getAiClassificationStats(): AiClassificationStats {
  return { ...aiStats, failureReasons: { ...aiStats.failureReasons } };
}

function recordAiFailure(reason: string): void {
  aiStats.aiFailures += 1;
  aiStats.lastError = reason.slice(0, 200);
  const lower = reason.toLowerCase();
  let category = 'other';
  if (lower.includes('404') || lower.includes('not found')) {
    category = '404_model_not_found';
  } else if (lower.includes('429') || lower.includes('quota')) {
    category = '429_quota';
  } else if (lower.includes('timed out') || lower.includes('timeout')) {
    category = 'timeout';
  } else if (lower.includes('empty llm response')) {
    category = 'empty_response';
  } else if (lower.includes('zod')) {
    category = 'zod_validation';
  } else if (lower.includes('malformed json')) {
    category = 'malformed_json';
  }
  aiStats.failureReasons[category] = (aiStats.failureReasons[category] ?? 0) + 1;
}

/**
 * Gemini-powered Ambiguity Resolver with Zod Schema Validation (TASK-31.2).
 * Integrates directly with the platform's multi-key rotated GeminiProvider,
 * inheriting automatic key rotation, circuit breakers, and rate limiting.
 */
export class GeminiAmbiguityResolver implements AmbiguityResolver {
  private provider: TextGenerator | null = null;
  private readonly timeoutMs: number;

  public static readonly DEFAULT_TIMEOUT_MS = 5000;

  public static readonly SYSTEM_PROMPT =
    'You are a job specialization classifier. Categorize the role into exactly one of the 10 allowed specializations.';

  public static readonly ALLOWED_SPECIALIZATIONS: readonly Specialization[] = [
    Specialization.BACKEND,
    Specialization.FRONTEND,
    Specialization.FULLSTACK,
    Specialization.MOBILE,
    Specialization.DEVOPS,
    Specialization.DATA,
    Specialization.AI_ENGINEER,
    Specialization.SECURITY,
    Specialization.QA,
    Specialization.UIUX,
  ];

  constructor(options?: { provider?: TextGenerator; timeoutMs?: number }) {
    if (options?.provider) {
      this.provider = options.provider;
    }
    this.timeoutMs = options?.timeoutMs ?? GeminiAmbiguityResolver.DEFAULT_TIMEOUT_MS;
  }

  private getProvider(): TextGenerator {
    if (!this.provider) {
      this.provider = new GeminiProvider();
    }
    return this.provider;
  }

  /**
   * Resolves job specialization by prompting Gemini with clean title and first 500 chars of description.
   * Validates response strictly against AIAmbiguityResolutionSchema.
   * Wrapped in a 5-second timeout (TASK-31.3) to prevent pipeline blockage during AI latency.
   * On validation error, timeout, or failure, returns { specialization: null, confidence: 0 } without throwing.
   */
  public async resolve(input: AmbiguityResolutionInput): Promise<AmbiguityResolutionOutput> {
    const cleanTitle = (input.title || '').trim();
    const cleanDesc = (input.description || '').trim().slice(0, 500);

    const prompt = this.buildPrompt(cleanTitle, cleanDesc);
    aiStats.totalAiCalls += 1;
    aiStats.lastUpdatedAt = new Date().toISOString();

    try {
      const provider = this.getProvider();
      const rawText = await this.executeWithTimeout(provider.generateText(prompt), this.timeoutMs);

      if (!rawText || !rawText.trim()) {
        logger.warn(`[GeminiAmbiguityResolver] Empty response received for title: "${cleanTitle}"`);
        recordAiFailure('Empty LLM response');
        return {
          specialization: null,
          confidence: 0,
          reasoning: 'Empty LLM response',
        };
      }

      const result = this.parseAndValidateResponse(rawText, cleanTitle);
      if (result.specialization) {
        aiStats.specializationResolved += 1;
      } else {
        recordAiFailure(result.reasoning || 'Validation failed');
      }
      return result;
    } catch (err) {
      logger.warn(
        `[GeminiAmbiguityResolver] Outage or API error resolving title "${cleanTitle}": ${err instanceof Error ? err.message : String(err)}`,
      );
      recordAiFailure(err instanceof Error ? err.message : String(err));
      return {
        specialization: null,
        confidence: 0,
        reasoning: err instanceof Error ? err.message : 'AI outage',
      };
    }
  }

  /**
   * Resolves ambiguous/UNKNOWN remoteScope and optional ISO-2 country constraint once at collection time.
   */
  public async resolveRemoteScope(
    input: RemoteScopeResolutionInput,
  ): Promise<RemoteScopeResolutionOutput> {
    const cleanTitle = (input.title || '').trim();
    const cleanLocation = (input.location || '').trim();
    const cleanDesc = (input.description || '').trim().slice(0, 600);
    const prompt = this.buildRemoteScopePrompt(cleanTitle, cleanLocation, cleanDesc);
    aiStats.totalAiCalls += 1;
    aiStats.lastUpdatedAt = new Date().toISOString();

    try {
      const provider = this.getProvider();
      const rawText = await this.executeWithTimeout(provider.generateText(prompt), this.timeoutMs);
      if (!rawText || !rawText.trim()) {
        recordAiFailure('Empty LLM response');
        return { remoteScope: RemoteScope.UNKNOWN, country: null, confidence: 0 };
      }

      const parsed = JSON.parse(this.extractJson(rawText));
      const result = AIRemoteScopeResolutionSchema.safeParse(parsed);
      if (!result.success) {
        logger.warn(
          `[GeminiAmbiguityResolver] RemoteScope Zod validation failed for "${cleanTitle}": ${result.error.message}`,
        );
        recordAiFailure(`Zod validation failed: ${result.error.message}`);
        return { remoteScope: RemoteScope.UNKNOWN, country: null, confidence: 0 };
      }

      const normCountry = result.data.country
        ? (normalizeTargetCountry(result.data.country) ?? null)
        : null;
      if (result.data.remoteScope !== RemoteScope.UNKNOWN) {
        aiStats.remoteScopeResolved += 1;
      }
      if (result.data.remoteScope === RemoteScope.COUNTRY) {
        aiStats.restrictedToCountry += 1;
      }
      if (
        result.data.workType === 'ON_SITE' ||
        result.data.workType === 'HYBRID' ||
        result.data.workType === 'REMOTE'
      ) {
        aiStats.workTypeConflictsResolved += 1;
      }
      return {
        remoteScope: result.data.remoteScope,
        ...(result.data.workType === 'ON_SITE' ||
        result.data.workType === 'HYBRID' ||
        result.data.workType === 'REMOTE'
          ? { workType: result.data.workType }
          : {}),
        country: normCountry,
        confidence: result.data.confidence,
        reasoning: result.data.reasoning,
      };
    } catch (err) {
      logger.warn(
        `[GeminiAmbiguityResolver] RemoteScope resolution error for "${cleanTitle}": ${err instanceof Error ? err.message : String(err)}`,
      );
      recordAiFailure(err instanceof Error ? err.message : String(err));
      return { remoteScope: RemoteScope.UNKNOWN, country: null, confidence: 0 };
    }
  }

  private buildRemoteScopePrompt(title: string, location: string, description: string): string {
    return `SYSTEM: You classify remote work geographic eligibility into WORLDWIDE, REGION, COUNTRY, or UNKNOWN. Also classify workType following strict priority: ON_SITE (if physical attendance at a country/city is required), HYBRID (if partial office + remote is mentioned), REMOTE (only if fully remote), and country as an ISO-2 code (e.g., US for US-based) if COUNTRY, otherwise null.

Job Title: ${title}
Location: ${location || 'Unspecified'}
Description:
${description || 'No description provided.'}

Respond strictly with valid JSON:
{
  "remoteScope": "WORLDWIDE" | "REGION" | "COUNTRY" | "UNKNOWN",
  "workType": "ON_SITE" | "HYBRID" | "REMOTE",
  "country": "<2-letter ISO code if COUNTRY, otherwise null>",
  "confidence": <number between 0.0 and 1.0>,
  "reasoning": "<short explanation, max 200 chars>"
}`;
  }

  /**
   * Wraps a promise in a timeout guard.
   * Rejects early if execution exceeds timeoutMs.
   */
  private async executeWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`AI resolution timed out after ${timeoutMs}ms`));
      }, timeoutMs);
    });

    try {
      return await Promise.race([promise, timeoutPromise]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private buildPrompt(title: string, description: string): string {
    const specializationsList = GeminiAmbiguityResolver.ALLOWED_SPECIALIZATIONS.join(', ');

    return `SYSTEM: ${GeminiAmbiguityResolver.SYSTEM_PROMPT}

Classify the following job role into exactly one of the 10 allowed specializations.
If the role is clearly non-technical (not software, data, AI, DevOps, security, QA, or UI/UX), set "isTechnical": false and "specialization": null.

Allowed Specializations:
[${specializationsList}]

Job Title: ${title}
Job Description:
${description || 'No description provided.'}

Respond strictly with a valid JSON object adhering to this schema:
{
  "isTechnical": <boolean>,
  "specialization": "<ONE_OF_ALLOWED_SPECIALIZATIONS or null>",
  "confidence": <number between 0.0 and 1.0>,
  "reasoning": "<short explanation, maximum 200 characters>"
}`;
  }

  private parseAndValidateResponse(rawText: string, title: string): AmbiguityResolutionOutput {
    try {
      const jsonStr = this.extractJson(rawText);
      const parsed = JSON.parse(jsonStr);

      const parseResult = AIAmbiguityResolutionSchema.safeParse(parsed);

      if (!parseResult.success) {
        logger.warn(
          `[GeminiAmbiguityResolver] Zod validation failed for title "${title}": ${parseResult.error.message}`,
        );
        return {
          specialization: null,
          confidence: 0,
          reasoning: `Zod validation error: ${parseResult.error.issues[0]?.message || 'Invalid schema'}`,
        };
      }

      const isTechnical = parseResult.data.isTechnical ?? parseResult.data.specialization !== null;

      return {
        isTechnical,
        specialization: isTechnical ? parseResult.data.specialization : null,
        confidence: parseResult.data.confidence,
        reasoning: parseResult.data.reasoning,
      };
    } catch (parseError) {
      logger.warn(
        `[GeminiAmbiguityResolver] Malformed JSON response for title "${title}": ${parseError instanceof Error ? parseError.message : String(parseError)}`,
      );
      return {
        specialization: null,
        confidence: 0,
        reasoning: 'Malformed JSON from LLM',
      };
    }
  }

  private extractJson(text: string): string {
    const trimmed = text.trim();
    const codeBlockMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
    if (codeBlockMatch) {
      return codeBlockMatch[1].trim();
    }
    return trimmed;
  }
}

export const geminiAmbiguityResolver = new GeminiAmbiguityResolver();
