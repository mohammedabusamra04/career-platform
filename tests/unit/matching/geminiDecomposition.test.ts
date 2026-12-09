import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GeminiPromptBuilder } from '../../../src/modules/matching/ai/geminiPrompt.builder.js';
import { GeminiResponseParser } from '../../../src/modules/matching/ai/geminiResponse.parser.js';
import { GeminiSlotCircuit } from '../../../src/modules/matching/ai/geminiSlotCircuit.js';
import { AIProviderError } from '../../../src/modules/matching/ai/aiProvider.error.js';
import { ExperienceLevel, WorkType } from '../../../src/shared/types/job.js';
import { JobSourceType, type Job } from '../../../src/modules/jobs/job.types.js';

const sampleJob: Job = {
  title: 'Backend Engineer',
  company: 'TechCo',
  source: JobSourceType.REMOTIVE,
  applicationUrl: 'https://techco.test/apply',
  url: 'https://techco.test/job',
  workType: WorkType.REMOTE,
  experienceLevel: ExperienceLevel.MID,
  skills: ['Node.js'],
  publicationDate: new Date('2026-12-01T00:00:00Z'),
  scrapedAt: new Date('2026-12-01T00:00:00Z'),
};

const samplePreferences = {
  jobTitle: 'Backend Engineer',
  workType: WorkType.REMOTE,
  experienceLevel: ExperienceLevel.MID,
  location: 'Remote',
  skills: ['Node.js'],
  timezone: 'Asia/Gaza',
  notificationTimes: ['21:00'],
};

describe('TASK-51 Gemini Decomposition Unit Tests', () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  describe('GeminiPromptBuilder', () => {
    const builder = new GeminiPromptBuilder();

    it('builds matching prompt containing serialized preferences and job', () => {
      const prompt = builder.buildMatchingPrompt({
        job: sampleJob,
        preferences: samplePreferences,
      });
      expect(prompt).toContain('USER PREFERENCES:');
      expect(prompt).toContain('JOB POSTING:');
      expect(prompt).toContain('"title":"Backend Engineer"');
      expect(prompt).toContain('Return ONLY valid JSON:');
    });

    it('builds job analysis prompt with expected JSON format rules', () => {
      const prompt = builder.buildJobAnalysisPrompt(sampleJob);
      expect(prompt).toContain('You are a job posting analysis assistant.');
      expect(prompt).toContain('"experienceLevel": "junior"');
      expect(prompt).toContain('"title":"Backend Engineer"');
    });
  });

  describe('GeminiResponseParser', () => {
    const parser = new GeminiResponseParser();

    it('parses fenced matching JSON and validates bounds', () => {
      const res = parser.parseMatchingResponse(
        '```json\n{"score": 82, "reason": "Solid fit"}\n```',
      );
      expect(res).toEqual({ score: 82, reason: 'Solid fit' });

      expect(() => parser.parseMatchingResponse('')).toThrow(AIProviderError);
      expect(() => parser.parseMatchingResponse('{"score": -5, "reason": "bad"}')).toThrow(
        AIProviderError,
      );
      expect(() => parser.parseMatchingResponse('{"score": 50}')).toThrow(AIProviderError);
    });

    it('parses job analysis response and normalizes workType variants', () => {
      const onsite = parser.parseJobAnalysisResponse(
        JSON.stringify({
          role: 'backend',
          skills: ['Go', 'Docker'],
          experienceLevel: 'senior',
          workType: 'On-Site',
          summary: 'API work',
        }),
      );
      expect(onsite.workType).toBe(WorkType.ON_SITE);

      const hybrid = parser.parseJobAnalysisResponse(
        JSON.stringify({
          role: 'backend',
          skills: ['Go'],
          experienceLevel: 'mid',
          workType: 'hybrid',
          summary: 'API work',
        }),
      );
      expect(hybrid.workType).toBe(WorkType.HYBRID);

      expect(() =>
        parser.parseJobAnalysisResponse(
          JSON.stringify({
            role: 'backend',
            skills: [123],
            experienceLevel: 'mid',
            workType: 'remote',
            summary: 'bad skills',
          }),
        ),
      ).toThrow(AIProviderError);
    });
  });

  describe('GeminiSlotCircuit', () => {
    it('extracts retryDelay in ms and tracks slot availability', () => {
      const circuit = new GeminiSlotCircuit(['0:gemini-3.6-flash', '1:gemini-3.6-flash']);

      expect(circuit.hasAvailableSlot()).toBe(true);
      expect(circuit.msUntilAvailable()).toBe(0);
      expect(circuit.extractRetryDelay('Please retry; retryDelay: "12.5s"')).toBe(12500);
      expect(circuit.extractRetryDelay('No retry delay')).toBeNull();

      circuit.open('0:gemini-3.6-flash', 30_000, 'daily-quota-exhausted');
      expect(circuit.isAvailable('0:gemini-3.6-flash')).toBe(false);
      expect(circuit.hasAvailableSlot()).toBe(true);

      circuit.open('1:gemini-3.6-flash', 20_000, 'service-unavailable');
      expect(circuit.hasAvailableSlot()).toBe(false);
      expect(circuit.msUntilAvailable()).toBeGreaterThan(0);

      circuit.close('0:gemini-3.6-flash');
      expect(circuit.isAvailable('0:gemini-3.6-flash')).toBe(true);
    });

    it('classifies daily quota and invalid API key errors accurately', () => {
      const circuit = new GeminiSlotCircuit(['0:gemini-3.6-flash']);
      expect(
        circuit.classifyError(new Error('GenerateRequestsPerDayPerModel-FreeTier exceeded')),
      ).toBe('daily-quota');
      expect(circuit.classifyError(Object.assign(new Error('bad key'), { status: 401 }))).toBe(
        'invalid-key',
      );
      expect(circuit.classifyError(Object.assign(new Error('busy'), { status: 503 }))).toBe(
        'retryable',
      );
      expect(circuit.classifyError(new Error('fatal'))).toBe('fatal');
    });
  });
});
