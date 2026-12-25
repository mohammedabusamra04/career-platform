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

const STRENGTH_SCORE: Record<FrameworkMatchStrength, number> = {
  NONE: 0,
  DESCRIPTION: 8,
  SKILLS: 12,
  TITLE: 15,
};

const STRENGTH_RANK: Record<FrameworkMatchStrength, number> = {
  NONE: 0,
  DESCRIPTION: 1,
  SKILLS: 2,
  TITLE: 3,
};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeArabicText(value: string): string {
  return value
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي');
}

function matchesTokenInText(rawText: string, token: string): boolean {
  if (!rawText) {
    return false;
  }

  const normToken = normalizeArabicText(token.trim().toLowerCase());
  if (!normToken) {
    return false;
  }

  // Special guard for short ambiguous "go" token
  if (normToken === 'go') {
    return (
      /\bgolang\b/i.test(rawText) ||
      /\bgo\s+(?:developer|engineer|backend|programmer|lang|microservices)\b/i.test(rawText) ||
      /(?:^|[\s(/,])Go(?:[\s/),]|$)/.test(rawText)
    );
  }

  // Special guard for "xd" short token
  if (normToken === 'xd') {
    return /\badobe\s+xd\b/i.test(rawText);
  }

  const normText = normalizeArabicText(rawText.toLowerCase());

  // Tokens with punctuation (e.g., .net, c#, asp.net, next.js, ci/cd)
  if (/[^a-z0-9\u0600-\u06ff\s]/i.test(normToken)) {
    const pattern = new RegExp(`(^|[^a-z0-9_])${escapeRegExp(normToken)}($|[^a-z0-9_])`, 'i');
    return pattern.test(normText);
  }

  const pattern = new RegExp(`(?:^|[^a-z0-9_])${escapeRegExp(normToken)}(?:$|[^a-z0-9_])`, 'i');
  return pattern.test(normText);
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
      if (STRENGTH_RANK[fwStrength] > STRENGTH_RANK[strongest]) {
        strongest = fwStrength;
      }
    }
  }

  const matched = matchedFrameworks.length > 0;
  return {
    matched,
    matchedFrameworks,
    matchStrength: strongest,
    scoreBoost: matched ? STRENGTH_SCORE[strongest] : 0,
  };
}

export function isFrameworkMatch(
  job: FrameworkFilterableJob,
  frameworks?: readonly string[] | null,
): boolean {
  return evaluateFrameworkMatch(job, { frameworks }).matched;
}
