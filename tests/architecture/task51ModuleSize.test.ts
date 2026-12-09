import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const MAX_LOC = 220;

const TARGET_FILES = [
  'src/modules/jobs/job.pipeline.service.ts',
  'src/modules/jobs/pipeline/pipeline.types.ts',
  'src/modules/jobs/pipeline/pipelineCollection.stage.ts',
  'src/modules/jobs/pipeline/pipelineCache.stage.ts',
  'src/modules/jobs/pipeline/pipelineMatch.stage.ts',
  'src/modules/jobs/pipeline/pipelineDispatch.stage.ts',
  'src/modules/matching/ai/gemini.provider.ts',
  'src/modules/matching/ai/geminiPrompt.builder.ts',
  'src/modules/matching/ai/geminiResponse.parser.ts',
  'src/modules/matching/ai/geminiSlotCircuit.ts',
  'src/modules/jobs/job.sanitizer.ts',
  'src/modules/jobs/sanitization/htmlSanitizer.ts',
  'src/modules/jobs/sanitization/urlSanitizer.ts',
  'src/modules/jobs/sanitization/dateNormalizer.ts',
  'src/modules/jobs/sanitization/locationTaxonomy.ts',
  'src/modules/jobs/sanitization/locationNormalizer.ts',
];

describe('TASK-51 Architecture Fitness: Refactored Modules <= 220 LOC', () => {
  it('ensures every refactored module exists and does not exceed 220 lines of code', () => {
    const violations: Array<{ file: string; reason: string }> = [];

    for (const relPath of TARGET_FILES) {
      const fullPath = path.resolve(process.cwd(), relPath);
      if (!fs.existsSync(fullPath)) {
        violations.push({ file: relPath, reason: 'File does not exist' });
        continue;
      }

      const lines = fs.readFileSync(fullPath, 'utf-8').split(/\r?\n/).length;
      if (lines > MAX_LOC) {
        violations.push({ file: relPath, reason: `${lines} LOC exceeds limit of ${MAX_LOC}` });
      }
    }

    expect(
      violations,
      `LOC / existence violations:\n${violations.map((v) => `  - ${v.file}: ${v.reason}`).join('\n')}`,
    ).toEqual([]);
  });
});
