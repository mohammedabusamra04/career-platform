import { FrameworkFilterMode } from '../../shared/types/domain.types.js';
import { getFrameworkOption, normalizeFrameworkAlias } from '../preferences/framework.taxonomy.js';

export interface FrameworkFilterableJob {
  title?: string | null;
  description?: string | null;
  skills?: readonly string[] | null;
}

export interface FrameworkFilterPreferences {
  frameworks?: readonly string[] | null;
  frameworkFilterMode?: FrameworkFilterMode | string | null;
}

export type FrameworkMatchStrength = 'NONE' | 'DESCRIPTION' | 'SKILLS' | 'TITLE';

export interface FrameworkMatchResult {
  matched: boolean;
  matchedFrameworks: string[];
  matchStrength: FrameworkMatchStrength;
  scoreBoost: number;
}

const STRENGTH_SCORE = new Map<FrameworkMatchStrength, number>([
  ['NONE', 0],
  ['DESCRIPTION', 8],
  ['SKILLS', 12],
  ['TITLE', 15],
]);

const STRENGTH_RANK = new Map<FrameworkMatchStrength, number>([
  ['NONE', 0],
  ['DESCRIPTION', 1],
  ['SKILLS', 2],
  ['TITLE', 3],
]);

function normalizeArabicText(value: string): string {
  return value
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي');
}

function isBoundaryWordChar(ch: string): boolean {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  const isDigit = code >= 48 && code <= 57;
  const isUpper = code >= 65 && code <= 90;
  const isLower = code >= 97 && code <= 122;
  return isDigit || isUpper || isLower || ch === '_';
}

function containsBoundedToken(haystack: string, needle: string): boolean {
  let start = 0;
  while (start <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, start);
    if (idx === -1) {
      return false;
    }
    const prev = idx > 0 ? haystack.charAt(idx - 1) : '';
    const next = idx + needle.length < haystack.length ? haystack.charAt(idx + needle.length) : '';
    if (!isBoundaryWordChar(prev) && !isBoundaryWordChar(next)) {
      return true;
    }
    start = idx + 1;
  }
  return false;
}

function matchesGoToken(rawText: string): boolean {
  const lower = rawText.toLowerCase();
  if (containsBoundedToken(lower, 'golang')) {
    return true;
  }
  const goRoles = [
    'go developer',
    'go engineer',
    'go backend',
    'go programmer',
    'go lang',
    'go microservices',
  ];
  if (goRoles.some((role) => containsBoundedToken(lower, role))) {
    return true;
  }
  return containsBoundedToken(rawText, 'Go');
}

function matchesTokenInText(rawText: string, token: string): boolean {
  if (!rawText) {
    return false;
  }

  const normToken = normalizeArabicText(token.trim().toLowerCase());
  if (!normToken) {
    return false;
  }

  if (normToken === 'go') {
    return matchesGoToken(rawText);
  }

  if (normToken === 'xd') {
    return containsBoundedToken(rawText.toLowerCase(), 'adobe xd');
  }

  const normText = normalizeArabicText(rawText.toLowerCase());
  return containsBoundedToken(normText, normToken);
}

function matchesFrameworkInSkills(
  skills: readonly string[] | null | undefined,
  frameworkId: string,
  tokens: readonly string[],
): boolean {
  if (!skills || skills.length === 0) {
    return false;
  }

  for (const rawSkill of skills) {
    const canonical = normalizeFrameworkAlias(rawSkill);
    if (canonical === frameworkId) {
      return true;
    }

    const normSkill = normalizeArabicText(rawSkill.trim().toLowerCase());
    if (normSkill === 'go' && frameworkId === 'GO') {
      return true;
    }
    if (tokens.some((tok) => matchesTokenInText(rawSkill, tok))) {
      return true;
    }
  }

  return false;
}

function getTokensForFramework(frameworkId: string): readonly string[] {
  const option = getFrameworkOption(frameworkId);
  if (option) {
    return option.matchTokens;
  }
  return [frameworkId.toLowerCase().replace(/_/g, ' ')];
}

/**
 * Pure evaluator matching user-selected frameworks (OR semantics) against
 * job.title, job.skills, and job.description.
 */
export function evaluateFrameworkMatch(
  job: FrameworkFilterableJob,
  preferences: FrameworkFilterPreferences,
): FrameworkMatchResult {
  const rawFrameworks = preferences.frameworks;
  if (!rawFrameworks || rawFrameworks.length === 0) {
    return {
      matched: true,
      matchedFrameworks: [],
      matchStrength: 'NONE',
      scoreBoost: 0,
    };
  }

  const canonicalUserFrameworks = Array.from(
    new Set(
      rawFrameworks
        .map((fw) => normalizeFrameworkAlias(fw) ?? fw.trim().toUpperCase())
        .filter((fw) => fw.length > 0),
    ),
  );

  if (canonicalUserFrameworks.length === 0) {
    return {
      matched: true,
      matchedFrameworks: [],
      matchStrength: 'NONE',
      scoreBoost: 0,
    };
  }

  const title = job.title ?? '';
  const description = job.description ?? '';
  const matchedFrameworks: string[] = [];
  let strongest: FrameworkMatchStrength = 'NONE';

  for (const fwId of canonicalUserFrameworks) {
    const tokens = getTokensForFramework(fwId);
    let fwStrength: FrameworkMatchStrength = 'NONE';

    if (tokens.some((tok) => matchesTokenInText(title, tok))) {
      fwStrength = 'TITLE';
    } else if (matchesFrameworkInSkills(job.skills, fwId, tokens)) {
      fwStrength = 'SKILLS';
    } else if (tokens.some((tok) => matchesTokenInText(description, tok))) {
      fwStrength = 'DESCRIPTION';
    }

    if (fwStrength !== 'NONE') {
      matchedFrameworks.push(fwId);
      const currentRank = STRENGTH_RANK.get(fwStrength) ?? 0;
      const bestRank = STRENGTH_RANK.get(strongest) ?? 0;
      if (currentRank > bestRank) {
        strongest = fwStrength;
      }
    }
  }

  const matched = matchedFrameworks.length > 0;
  return {
    matched,
    matchedFrameworks,
    matchStrength: strongest,
    scoreBoost: matched ? (STRENGTH_SCORE.get(strongest) ?? 0) : 0,
  };
}

export function isFrameworkMatch(
  job: FrameworkFilterableJob,
  frameworks?: readonly string[] | null,
): boolean {
  return evaluateFrameworkMatch(job, { frameworks }).matched;
}
