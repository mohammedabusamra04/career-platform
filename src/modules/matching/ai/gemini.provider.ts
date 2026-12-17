import { GoogleGenAI } from '@google/genai';
import env from '../../../config/env.js';
import logger from '../../../shared/utils/logger.js';
import type { AIProvider } from './aiProvider.interface.js';
import { AIProviderError } from './aiProvider.error.js';
import type { JobAnalysisResult, MatchingInput, MatchingResult } from '../matching.types.js';
import type { Job } from '../../jobs/job.types.js';
import { GeminiPromptBuilder } from './geminiPrompt.builder.js';
import { GeminiResponseParser } from './geminiResponse.parser.js';
import { GeminiSlotCircuit, RateLimiter } from './geminiSlotCircuit.js';

interface Slot {
  keyIndex: number;
  client: GoogleGenAI;
  model: string;
}

/**
 * Handles Gemini API transport, key/model fallback rotation, retries, and rate limiting.
 */
export class GeminiProvider implements AIProvider {
  private readonly modelNames: string[] = [
    'gemini-4-hydrogen',
    'gemini-3.8-flash',
    'gemini-3.5-flash-lite',
  ];
  private readonly slots: Slot[];
  private readonly rateLimiters: RateLimiter[];
  private readonly circuit: GeminiSlotCircuit;
  private readonly promptBuilder: GeminiPromptBuilder;
  private readonly responseParser: GeminiResponseParser;

  constructor(
    apiKeysInput?: string[],
    deps?: { promptBuilder?: GeminiPromptBuilder; responseParser?: GeminiResponseParser },
  ) {
    const apiKeys = this.resolveApiKeys(apiKeysInput);
    if (apiKeys.length === 0 || !apiKeys[0]) {
      throw new AIProviderError('No Gemini API key configured');
    }

    const clients = apiKeys.map((apiKey) => new GoogleGenAI({ apiKey }));
    this.rateLimiters = clients.map(() => new RateLimiter(8));
    this.slots = clients.flatMap((client, keyIndex) =>
      this.modelNames.map((model) => ({ keyIndex, client, model })),
    );
    this.circuit = new GeminiSlotCircuit(this.slots.map((slot) => this.circuitKey(slot)));
    this.promptBuilder = deps?.promptBuilder ?? new GeminiPromptBuilder();
    this.responseParser = deps?.responseParser ?? new GeminiResponseParser();

    if (apiKeys.length > 1) {
      logger.info(
        `Gemini provider initialised with ${apiKeys.length} API keys x ${this.modelNames.length} models (${this.slots.length} fallback slots).`,
      );
    }
  }

  public async match(input: MatchingInput): Promise<MatchingResult> {
    const prompt = this.promptBuilder.buildMatchingPrompt(input);
    const response = await this.executeTransport(prompt, 'Failed to generate AI matching result');
    return this.responseParser.parseMatchingResponse(response.text);
  }

  public async analyzeJob(job: Job): Promise<JobAnalysisResult> {
    const prompt = this.promptBuilder.buildJobAnalysisPrompt(job);
    const response = await this.executeTransport(prompt, 'Failed to analyze job');
    return this.responseParser.parseJobAnalysisResponse(response.text);
  }

  public async generateText(prompt: string): Promise<string | undefined> {
    const response = await this.generateWithFallback(prompt);
    return response.text;
  }

  public msUntilAvailable(): number {
    return this.circuit.msUntilAvailable();
  }

  public hasAvailableSlot(): boolean {
    return this.circuit.hasAvailableSlot();
  }

  private resolveApiKeys(apiKeysInput?: string[]): string[] {
    if (apiKeysInput !== undefined) {
      return apiKeysInput;
    }

    const configured =
      env.geminiApiKeys.length > 0 ? env.geminiApiKeys : env.geminiApiKey ? [env.geminiApiKey] : [];

    if (
      (configured.length === 0 || !configured[0]) &&
      (process.env.NODE_ENV === 'test' || process.env.VITEST)
    ) {
      return ['test-api-key'];
    }

    return configured;
  }

  private async executeTransport(
    prompt: string,
    errorPrefix: string,
  ): Promise<{ text: string | undefined }> {
    try {
      return await this.generateWithFallback(prompt);
    } catch (err) {
      if (err instanceof AIProviderError && err.skipped) {
        throw err;
      }

      throw new AIProviderError(
        `${errorPrefix}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private async generateWithFallback(prompt: string): Promise<{ text: string | undefined }> {
    let lastSkipReason = 'unavailable';

    for (const slot of this.slots) {
      const key = this.circuitKey(slot);
      if (!this.circuit.isAvailable(key)) {
        lastSkipReason = this.circuit.reason(key);
        continue;
      }

      try {
        return await this.generateWithRetry(slot, prompt);
      } catch (err) {
        if (err instanceof AIProviderError && err.skipped) {
          lastSkipReason = err.reason ?? lastSkipReason;
          continue;
        }
        throw err;
      }
    }

    throw new AIProviderError(`All Gemini keys/models unavailable (${lastSkipReason})`, {
      skipped: true,
      reason: lastSkipReason,
    });
  }

  private async generateWithRetry(
    slot: Slot,
    prompt: string,
    maxRetries = 2,
  ): Promise<{ text: string | undefined }> {
    let lastError: unknown;
    let saw503 = false;
    const key = this.circuitKey(slot);
    const rateLimiter = this.rateLimiters[slot.keyIndex];

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      await rateLimiter.acquire();

      try {
        const response = await slot.client.models.generateContent({
          model: slot.model,
          contents: prompt,
        });
        this.circuit.close(key, `Gemini key #${slot.keyIndex} / model ${slot.model}`);
        return response;
      } catch (err) {
        lastError = err;
        const status = (err as { status?: number })?.status;
        if (status === 503) saw503 = true;

        const category = this.circuit.classifyError(err);
        if (category === 'daily-quota' || category === 'invalid-key') {
          this.circuit.openAndThrowSkipped(key, slot.keyIndex, slot.model, category);
        }

        if (category !== 'retryable' || attempt === maxRetries) {
          if (saw503) {
            this.circuit.openAndThrowSkipped(key, slot.keyIndex, slot.model, 'sustained-503');
          }
          throw err;
        }

        const errorMessage = err instanceof Error ? err.message : String(err);
        const waitMs = this.circuit.computeBackoffMs(errorMessage, attempt);
        logger.warn(
          `Transient Gemini error (status ${status}) on key #${slot.keyIndex} / ${slot.model}, retrying in ${(
            waitMs / 1000
          ).toFixed(3)}s (attempt ${attempt + 1}/${maxRetries + 1})`,
        );
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
    }

    throw lastError;
  }

  private circuitKey(slot: Slot): string {
    return `${slot.keyIndex}:${slot.model}`;
  }
}
