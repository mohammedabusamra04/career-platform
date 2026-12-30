import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, afterEach } from 'vitest';

const UNSAFE_RAW_SQL_PATTERN = /\$queryRawUnsafe\b/;

export interface UnsafeRawSqlFinding {
  file: string;
  line: number;
  snippet: string;
}

export function findUnsafeRawSqlUsages(rootDir: string): UnsafeRawSqlFinding[] {
  const findings: UnsafeRawSqlFinding[] = [];

  function walk(currentDir: string): void {
    const entries = readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === 'dist') {
          continue;
        }
        walk(fullPath);
        continue;
      }

      if (!entry.isFile() || (!entry.name.endsWith('.ts') && !entry.name.endsWith('.tsx'))) {
        continue;
      }

      const content = readFileSync(fullPath, 'utf8');
      const lines = content.split(/\r?\n/);
      lines.forEach((lineText, idx) => {
        if (UNSAFE_RAW_SQL_PATTERN.test(lineText)) {
          findings.push({
            file: fullPath,
            line: idx + 1,
            snippet: lineText.trim(),
          });
        }
      });
    }
  }

  walk(rootDir);
  return findings;
}

describe('TASK-78: No Unsafe Raw SQL ($queryRawUnsafe) Architecture Guard', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('detects $queryRawUnsafe on a fixture containing interpolated unsafe SQL', () => {
    const tempRoot = mkdtempSync(path.join(tmpdir(), 'unsafe-sql-fixture-'));
    tempDirs.push(tempRoot);
    const subDir = path.join(tempRoot, 'database');
    mkdirSync(subDir, { recursive: true });
    writeFileSync(
      path.join(subDir, 'badQuery.ts'),
      'export async function run(db: any, id: number) {\n  return db.$queryRawUnsafe(`SELECT ${id}`);\n}\n',
      'utf8',
    );

    const findings = findUnsafeRawSqlUsages(tempRoot);
    expect(findings).toHaveLength(1);
    expect(findings[0]!.line).toBe(2);
    expect(findings[0]!.snippet).toContain('$queryRawUnsafe');
  });

  it('enforces zero $queryRawUnsafe usages anywhere under src/', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const findings = findUnsafeRawSqlUsages(srcRoot);
    expect(findings).toEqual([]);
  });
});
