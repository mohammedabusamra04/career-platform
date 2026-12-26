import { normalizeArabicText } from '../preferences/stackAlias.config.js';
import { normalizeStackQuery } from '../preferences/framework.taxonomy.js';

export type StackFieldStrength = 'NONE' | 'DESCRIPTION' | 'SKILLS' | 'TITLE';

export interface SearchableStackJob {
  title?: string | null;
  skills?: readonly string[] | null;
  description?: string | null;
  company?: string | null;
}

export interface StackSearchMatchResult {
  matched: boolean;
  canonicalSlug: string;
  matchStrength: StackFieldStrength;
  score: number;
}

export interface RankedStackSearchItem<T extends SearchableStackJob> {
  job: T;
  matchStrength: StackFieldStrength;
  score: number;
  canonicalQuery: string;
}

const FIELD_WEIGHTS: Readonly<Record<StackFieldStrength, number>> = {
  NONE: 0,
  DESCRIPTION: 100,
  SKILLS: 200,
  TITLE: 300,
};

function isBoundaryWordChar(ch: string): boolean {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  const isDigit = code >= 48 && code <= 57;
  const isUpper = code >= 65 && code <= 90;
  const isLower = code >= 97 && code <= 122;
  return isDigit || isUpper || isLower || ch === '_';
}

function isTokenBoundaryValid(haystack: string, idx: number, needle: string): boolean {
  const prev = idx > 0 ? haystack.charAt(idx - 1) : '';
  const next = idx + needle.length < haystack.length ? haystack.charAt(idx + needle.length) : '';
  if (isBoundaryWordChar(prev)) {
    return false;
  }
  if (isBoundaryWordChar(next) || next === '+' || next === '#') {
    return false;
  }
  return true;
}

export function containsBoundedToken(haystack: string, needle: string): boolean {
  if (!needle) return false;
  let start = 0;
  while (start <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, start);
    if (idx === -1) {
      return false;
    }
    if (isTokenBoundaryValid(haystack, idx, needle)) {
      return true;
    }
    start = idx + 1;
  }
  return false;
}

export function countBoundedTokenMatches(rawText: string, tokens: readonly string[]): number {
  if (!rawText) return 0;
  const normText = normalizeArabicText(rawText.toLowerCase());
  const matchedSpans: Array<[number, number]> = [];
  let goMatched = false;

  const sortedTokens = [...tokens]
    .map((t) => normalizeArabicText(t.trim().toLowerCase()))
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);

  for (const normToken of sortedTokens) {
    if (normToken === 'go') {
      if (!goMatched && matchesGoToken(rawText)) {
        goMatched = true;
      }
      continue;
    }

    const searchTarget = normToken === 'xd' ? 'adobe xd' : normToken;
    let start = 0;
    while (start <= normText.length - searchTarget.length) {
      const idx = normText.indexOf(searchTarget, start);
      if (idx === -1) break;
      const end = idx + searchTarget.length;
      const overlaps = matchedSpans.some(([s, e]) => idx < e && end > s);
      if (!overlaps && isTokenBoundaryValid(normText, idx, searchTarget)) {
        matchedSpans.push([idx, end]);
      }
      start = end;
    }
  }

  return matchedSpans.length + (goMatched ? 1 : 0);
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

export function matchesBoundedTokenInText(rawText: string, token: string): boolean {
  if (!rawText) return false;
  const normToken = normalizeArabicText(token.trim().toLowerCase());
  if (!normToken) return false;

  if (normToken === 'go') {
    return matchesGoToken(rawText);
  }
  if (normToken === 'xd') {
    return containsBoundedToken(rawText.toLowerCase(), 'adobe xd');
  }

  const normText = normalizeArabicText(rawText.toLowerCase());
  return containsBoundedToken(normText, normToken);
}

/**
 * Evaluates a single search query against a job with canonical alias normalization
 * and strict field precedence (TITLE > SKILLS > DESCRIPTION).
 */
export function evaluateStackSearchMatch(
  job: SearchableStackJob,
  rawQuery: string,
): StackSearchMatchResult {
  const resolved = normalizeStackQuery(rawQuery);
  if (!resolved.canonicalSlug || resolved.matchTokens.length === 0) {
    return { matched: false, canonicalSlug: '', matchStrength: 'NONE', score: 0 };
  }

  const title = job.title ?? '';
  const skills = job.skills ?? [];
  const description = job.description ?? '';
  const tokens = resolved.matchTokens;

  if (tokens.some((tok) => matchesBoundedTokenInText(title, tok))) {
    return {
      matched: true,
      canonicalSlug: resolved.canonicalSlug,
      matchStrength: 'TITLE',
      score: FIELD_WEIGHTS.TITLE,
    };
  }

  const inSkills = skills.some((skill) => {
    const skillQuery = normalizeStackQuery(skill);
    if (skillQuery.canonicalSlug && skillQuery.canonicalSlug === resolved.canonicalSlug) {
      return true;
    }
    if (
      normalizeArabicText(skill.trim().toLowerCase()) === 'go' &&
      resolved.canonicalSlug === 'go'
    ) {
      return true;
    }
    return tokens.some((tok) => matchesBoundedTokenInText(skill, tok));
  });

  if (inSkills) {
    return {
      matched: true,
      canonicalSlug: resolved.canonicalSlug,
      matchStrength: 'SKILLS',
      score: FIELD_WEIGHTS.SKILLS,
    };
  }

  if (tokens.some((tok) => matchesBoundedTokenInText(description, tok))) {
    return {
      matched: true,
      canonicalSlug: resolved.canonicalSlug,
      matchStrength: 'DESCRIPTION',
      score: FIELD_WEIGHTS.DESCRIPTION,
    };
  }

  return {
    matched: false,
    canonicalSlug: resolved.canonicalSlug,
    matchStrength: 'NONE',
    score: 0,
  };
}

/**
 * Filters and ranks jobs by weighted stack search relevance (`title` > `skills` > `description`).
 */
export function rankJobsByStackSearch<T extends SearchableStackJob>(
  jobs: readonly T[],
  rawQuery: string,
): Array<RankedStackSearchItem<T>> {
  const ranked: Array<RankedStackSearchItem<T>> = [];

  for (const job of jobs) {
    const match = evaluateStackSearchMatch(job, rawQuery);
    if (match.matched) {
      ranked.push({
        job,
        matchStrength: match.matchStrength,
        score: match.score,
        canonicalQuery: match.canonicalSlug,
      });
    }
  }

  ranked.sort((a, b) => b.score - a.score);
  return ranked;
}
