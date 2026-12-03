import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const SRC_ROOT = path.resolve(process.cwd(), 'src');

function collectTsFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.ts')) {
      files.push(fullPath);
    }
  }

  return files;
}

function isAllowedPrismaBoundaryFile(filePath: string): boolean {
  const normalized = filePath.split(path.sep).join('/');
  return (
    normalized.includes('/repositories/') ||
    normalized.includes('/src/shared/database/') ||
    normalized.includes('/src/testing/') ||
    normalized.includes('/src/scripts/') ||
    normalized.endsWith('/src/server.ts')
  );
}

describe('TASK-50 Architecture Boundary: Prisma Isolation Behind Repositories', () => {
  it('ensures zero files in src/ outside repositories, shared/database, testing, scripts, and server.ts import @prisma/client or prisma.service', () => {
    const allFiles = collectTsFiles(SRC_ROOT);
    const nonDbFiles = allFiles.filter((filePath) => !isAllowedPrismaBoundaryFile(filePath));

    const violations: Array<{ file: string; line: number; text: string }> = [];
    const importRegex =
      /(?:from\s+['"](?:@prisma\/client|[^'"]*prisma\.service(?:\.js)?)['"]|import\s*\(\s*['"](?:@prisma\/client|[^'"]*prisma\.service(?:\.js)?)['"]\s*\))/;

    for (const filePath of nonDbFiles) {
      const content = fs.readFileSync(filePath, 'utf-8');
      const lines = content.split(/\r?\n/);

      lines.forEach((line, index) => {
        if (importRegex.test(line)) {
          violations.push({
            file: path.relative(process.cwd(), filePath).split(path.sep).join('/'),
            line: index + 1,
            text: line.trim(),
          });
        }
      });
    }

    expect(
      violations,
      `Found Prisma boundary violations:\n${violations.map((v) => `  - ${v.file}:${v.line}: ${v.text}`).join('\n')}`,
    ).toEqual([]);
  });
});
