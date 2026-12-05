import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const MAX_LOC_WARNING = 350;
const MAX_FAN_OUT_WARNING = 8;

interface DepCruiserViolation {
  from: string;
  to: string;
  rule: {
    name: string;
    severity: 'error' | 'warn' | 'info' | 'ignore';
  };
  cycle?: Array<{ name: string }>;
}

interface DepCruiserModule {
  source: string;
  dependencies: Array<{
    resolved: string;
    dependencyTypes?: string[];
  }>;
}

interface DepCruiserJsonOutput {
  modules: DepCruiserModule[];
  summary: {
    violations: DepCruiserViolation[];
    error: number;
    warn: number;
    totalCruised: number;
    totalDependenciesCruised: number;
  };
}

export interface ArchAuditReport {
  errorViolations: DepCruiserViolation[];
  locWarnings: Array<{ file: string; loc: number }>;
  fanOutWarnings: Array<{ file: string; fanOut: number }>;
  namingWarnings: Array<{ file: string; className: string }>;
  totalModules: number;
  totalDependencies: number;
}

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

function runDependencyCruiser(repoRoot: string): DepCruiserJsonOutput {
  const depcruiseBin = path.resolve(
    repoRoot,
    'node_modules/dependency-cruiser/bin/dependency-cruiser.mjs',
  );
  const configPath = path.resolve(repoRoot, '.dependency-cruiser.cjs');

  let rawJson = '';
  try {
    rawJson = execFileSync(
      process.execPath,
      [depcruiseBin, '--config', configPath, '--output-type', 'json', 'src'],
      {
        cwd: repoRoot,
        encoding: 'utf-8',
        maxBuffer: 20 * 1024 * 1024,
      },
    );
  } catch (err: unknown) {
    const execErr = err as { stdout?: string; stderr?: string; message?: string };
    if (execErr.stdout && execErr.stdout.trim().startsWith('{')) {
      rawJson = execErr.stdout;
    } else {
      throw new Error(
        `dependency-cruiser execution failed: ${execErr.stderr || execErr.message || String(err)}`,
        { cause: err },
      );
    }
  }

  return JSON.parse(rawJson) as DepCruiserJsonOutput;
}

function collectLocAndNamingWarnings(repoRoot: string): {
  locWarnings: Array<{ file: string; loc: number }>;
  namingWarnings: Array<{ file: string; className: string }>;
} {
  const srcRoot = path.resolve(repoRoot, 'src');
  const tsFiles = collectTsFiles(srcRoot);
  const locWarnings: Array<{ file: string; loc: number }> = [];
  const namingWarnings: Array<{ file: string; className: string }> = [];
  const vagueClassRegex = /\bclass\s+([A-Za-z0-9_]*(?:Manager|Helper|Utils))\b/g;

  for (const fullPath of tsFiles) {
    const relPath = path.relative(repoRoot, fullPath).split(path.sep).join('/');
    const content = fs.readFileSync(fullPath, 'utf-8');
    const loc = content.split(/\r?\n/).length;

    if (loc > MAX_LOC_WARNING) {
      locWarnings.push({ file: relPath, loc });
    }

    if (relPath.startsWith('src/modules/')) {
      for (const match of content.matchAll(vagueClassRegex)) {
        if (match[1]) {
          namingWarnings.push({ file: relPath, className: match[1] });
        }
      }
    }
  }

  return { locWarnings, namingWarnings };
}

export function runArchAudit(repoRoot: string = process.cwd()): ArchAuditReport {
  const cruiseResult = runDependencyCruiser(repoRoot);
  const errorViolations = cruiseResult.summary.violations.filter(
    (v) => v.rule.severity === 'error',
  );

  const fanOutWarnings: Array<{ file: string; fanOut: number }> = [];
  for (const mod of cruiseResult.modules) {
    const normalizedSource = mod.source.split(path.sep).join('/');
    if (!normalizedSource.startsWith('src/')) continue;

    const fanOut = mod.dependencies.length;
    if (fanOut > MAX_FAN_OUT_WARNING) {
      fanOutWarnings.push({ file: normalizedSource, fanOut });
    }
  }

  const { locWarnings, namingWarnings } = collectLocAndNamingWarnings(repoRoot);

  return {
    errorViolations,
    locWarnings,
    fanOutWarnings,
    namingWarnings,
    totalModules: cruiseResult.summary.totalCruised,
    totalDependencies: cruiseResult.summary.totalDependenciesCruised,
  };
}

function formatReport(report: ArchAuditReport): string {
  const lines: string[] = [];
  lines.push(
    `[audit:arch] Cruised ${report.totalModules} modules (${report.totalDependencies} dependencies).`,
  );
  lines.push(
    `[audit:arch] Thresholds -> max file LOC <= ${MAX_LOC_WARNING} (warn), max import fan-out <= ${MAX_FAN_OUT_WARNING} (warn).`,
  );

  if (report.locWarnings.length > 0) {
    lines.push(`[WARN] Files exceeding ${MAX_LOC_WARNING} LOC (${report.locWarnings.length}):`);
    for (const item of report.locWarnings) {
      lines.push(`  - ${item.file}: ${item.loc} LOC`);
    }
  }

  if (report.fanOutWarnings.length > 0) {
    lines.push(
      `[WARN] Files exceeding import fan-out > ${MAX_FAN_OUT_WARNING} (${report.fanOutWarnings.length}):`,
    );
    for (const item of report.fanOutWarnings) {
      lines.push(`  - ${item.file}: fan-out ${item.fanOut}`);
    }
  }

  if (report.namingWarnings.length > 0) {
    lines.push(
      `[WARN] Vague *Manager/*Helper/*Utils classes in src/modules/ (${report.namingWarnings.length}):`,
    );
    for (const item of report.namingWarnings) {
      lines.push(`  - ${item.file}: ${item.className}`);
    }
  }

  if (report.errorViolations.length > 0) {
    lines.push(`[ERROR] Architecture boundary violations (${report.errorViolations.length}):`);
    for (const v of report.errorViolations) {
      const cycleInfo = v.cycle ? ` (cycle: ${v.cycle.map((c) => c.name).join(' -> ')})` : '';
      lines.push(`  - [${v.rule.name}] ${v.from} -> ${v.to}${cycleInfo}`);
    }
  } else {
    lines.push('[audit:arch] Boundary & circular dependency checks passed (0 errors).');
  }

  return lines.join('\n');
}

const isMainEntry =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainEntry) {
  const report = runArchAudit(process.cwd());
  const output = formatReport(report);
  if (report.errorViolations.length > 0) {
    console.error(output);
    process.exit(1);
  }
  console.log(output);
}
