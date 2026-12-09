import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import ms from 'ms';
import { ESLint } from 'eslint';

const REPO_ROOT = process.cwd();
const TEMP_DIRS: string[] = [];
const SUBPROCESS_TIMEOUT_MS = ms('30s');

function createIsolatedAuditWorkspace(files: Record<string, string>): string {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-audit-'));
  TEMP_DIRS.push(tempRoot);

  // Junction node_modules so dependency-cruiser & tsx resolve without copying dependencies
  const nmLinkType = process.platform === 'win32' ? 'junction' : 'dir';
  fs.symlinkSync(
    path.resolve(REPO_ROOT, 'node_modules'),
    path.join(tempRoot, 'node_modules'),
    nmLinkType,
  );

  for (const configFile of ['.dependency-cruiser.cjs', 'package.json', 'tsconfig.json']) {
    fs.copyFileSync(path.resolve(REPO_ROOT, configFile), path.join(tempRoot, configFile));
  }

  const auditScriptDst = path.join(tempRoot, 'src/scripts/auditArch.ts');
  fs.mkdirSync(path.dirname(auditScriptDst), { recursive: true });
  fs.copyFileSync(path.resolve(REPO_ROOT, 'src/scripts/auditArch.ts'), auditScriptDst);

  for (const [relPath, content] of Object.entries(files)) {
    const targetPath = path.join(tempRoot, relPath);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, content, 'utf-8');
  }

  return tempRoot;
}

function runAuditArch(cwd: string = REPO_ROOT): { exitCode: number; output: string } {
  const cmd = process.platform === 'win32' ? 'cmd.exe' : 'npm';
  const args =
    process.platform === 'win32' ? ['/d', '/s', '/c', 'npm run audit:arch'] : ['run', 'audit:arch'];
  try {
    const stdout = execFileSync(cmd, args, {
      cwd,
      encoding: 'utf-8',
      stdio: 'pipe',
    });
    return { exitCode: 0, output: stdout };
  } catch (err: unknown) {
    const execErr = err as { status?: number; stdout?: string; stderr?: string };
    return {
      exitCode: execErr.status ?? 1,
      output: `${execErr.stdout ?? ''}\n${execErr.stderr ?? ''}`,
    };
  }
}

describe('TASK-54 Architecture Fitness Auditor & Naming Rules', () => {
  afterEach(() => {
    while (TEMP_DIRS.length > 0) {
      const dirPath = TEMP_DIRS.pop();
      if (dirPath && fs.existsSync(dirPath)) {
        fs.rmSync(dirPath, { recursive: true, force: true });
      }
    }
  });

  it('contains .dependency-cruiser.cjs and .github/workflows/arch-audit.yml with PR, main push, and weekly cron triggers', () => {
    const depCruiserPath = path.resolve(REPO_ROOT, '.dependency-cruiser.cjs');
    const workflowPath = path.resolve(REPO_ROOT, '.github/workflows/arch-audit.yml');

    expect(fs.existsSync(depCruiserPath)).toBe(true);
    expect(fs.existsSync(workflowPath)).toBe(true);

    const workflowYaml = fs.readFileSync(workflowPath, 'utf-8');
    expect(workflowYaml).toContain('pull_request:');
    expect(workflowYaml).toContain('push:');
    expect(workflowYaml).toContain('main');
    expect(workflowYaml).toContain('schedule:');
    expect(workflowYaml).toContain('cron:');
    expect(workflowYaml).toContain('npm run audit:arch');
  });

  it(
    'passes npm run audit:arch on the clean repository and reports LOC & fan-out checks',
    () => {
      const result = runAuditArch();
      expect(result.exitCode).toBe(0);
      expect(result.output).toMatch(/LOC/i);
      expect(result.output).toMatch(/fan-out/i);
    },
    SUBPROCESS_TIMEOUT_MS,
  );

  it(
    'fails npm run audit:arch with a clear boundary violation message when a service file imports @prisma/client',
    () => {
      const tempWorkspace = createIsolatedAuditWorkspace({
        'src/modules/jobs/leakyPrisma.service.ts':
          "import type { PrismaClient } from '@prisma/client';\nexport type TempLeak = PrismaClient;\n",
      });

      const result = runAuditArch(tempWorkspace);
      expect(result.exitCode).not.toBe(0);
      expect(result.output).toMatch(/forbid-prisma-outside-repositories|@prisma\/client/i);
      expect(result.output).toContain('leakyPrisma.service.ts');
    },
    SUBPROCESS_TIMEOUT_MS,
  );

  it(
    'fails npm run audit:arch when circular dependencies are introduced',
    () => {
      const tempWorkspace = createIsolatedAuditWorkspace({
        'src/modules/jobs/cycleA.ts':
          "import { cycleB } from './cycleB.js';\nexport const cycleA = (): string => cycleB();\n",
        'src/modules/jobs/cycleB.ts':
          "import { cycleA } from './cycleA.js';\nexport const cycleB = (): string => cycleA();\n",
      });

      const result = runAuditArch(tempWorkspace);
      expect(result.exitCode).not.toBe(0);
      expect(result.output).toMatch(/no-circular|circular/i);
    },
    SUBPROCESS_TIMEOUT_MS,
  );

  it(
    'flags vague *Manager, *Helper, and *Utils class names in src/modules/ via ESLint',
    async () => {
      const eslint = new ESLint({ cwd: REPO_ROOT });
      const results = await eslint.lintText(
        [
          'export class JobStateManager {}',
          'export class FormattingHelper {}',
          'export class StringUtils {}',
          'export class CohesiveJobMatcher {}',
        ].join('\n'),
        { filePath: path.resolve(REPO_ROOT, 'src/modules/jobs/sampleNamingCheck.ts') },
      );

      const messages = results[0]?.messages ?? [];
      const namingMessages = messages.filter((m) => /Manager|Helper|Utils/i.test(m.message));

      expect(namingMessages.length).toBe(3);
    },
    SUBPROCESS_TIMEOUT_MS,
  );
});
