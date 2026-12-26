import { FrameworkFilterMode } from '../../shared/types/domain.types.js';
import {
  ALL_FRAMEWORK_OPTIONS,
  getFrameworkOption,
  normalizeFrameworkAlias,
} from '../preferences/framework.taxonomy.js';
import { normalizeArabicText } from '../preferences/stackAlias.config.js';
import {
  countBoundedTokenMatches,
  evaluateStackSearchMatch,
  matchesBoundedTokenInText,
  rankJobsByStackSearch,
  type RankedStackSearchItem,
  type SearchableStackJob,
  type StackFieldStrength,
  type StackSearchMatchResult,
} from './stackSearch.evaluator.js';

export {
  evaluateStackSearchMatch,
  rankJobsByStackSearch,
  type RankedStackSearchItem,
  type SearchableStackJob,
  type StackFieldStrength,
  type StackSearchMatchResult,
};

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
  ['DESCRIPTION', 15],
  ['SKILLS', 20],
  ['TITLE', 25],
]);

const STRENGTH_RANK = new Map<FrameworkMatchStrength, number>([
  ['NONE', 0],
  ['DESCRIPTION', 1],
  ['SKILLS', 2],
  ['TITLE', 3],
]);

const STRICT_SECTION_HEADERS = [
  'requirements',
  'requirement',
  'qualifications',
  'qualification',
  'technology stack',
  'tech stack',
  'stack',
  'skills',
  'must have',
  'required skills',
  'what you bring',
  'المتطلبات',
  'المهارات المطلوبة',
  'المهارات',
  'التقنيات',
] as const;

function isStrictSectionHeader(line: string): boolean {
  const normalized = line.toLowerCase().replace(/\s+/g, ' ').trim();
  return STRICT_SECTION_HEADERS.some((header) => {
    if (!normalized.startsWith(header)) {
      return false;
    }
    const nextChar = normalized.charAt(header.length);
    return (
      !nextChar || nextChar === ':' || nextChar === '：' || nextChar === '-' || nextChar === ' '
    );
  });
}

function extractRequirementsAndStackText(description: string): string {
  const lines = description.split(/\r?\n/);
  const captured: string[] = [];
  let inSection = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      inSection = false;
      continue;
    }

    if (isStrictSectionHeader(line)) {
      inSection = true;
      captured.push(line);
      continue;
    }

    if (inSection) {
      if (line.endsWith(':') && line.length <= 32 && !isStrictSectionHeader(line)) {
        inSection = false;
        continue;
      }
      captured.push(line);
    }
  }

  return captured.join('\n');
}

function hasStrictDescriptionEvidence(description: string, tokens: readonly string[]): boolean {
  if (!description.trim()) {
    return false;
  }

  const sectionText = extractRequirementsAndStackText(description);
  if (sectionText && tokens.some((tok) => matchesBoundedTokenInText(sectionText, tok))) {
    return true;
  }

  return countBoundedTokenMatches(description, tokens) >= 2;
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
    if (tokens.some((tok) => matchesBoundedTokenInText(rawSkill, tok))) {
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

function hasCompetingFrameworkInTitle(
  title: string,
  canonicalUserFrameworks: readonly string[],
): boolean {
  if (!title.trim()) {
    return false;
  }

  const userSet = new Set(canonicalUserFrameworks);
  const userSpecs = new Set(
    canonicalUserFrameworks
      .map((id) => getFrameworkOption(id)?.specialization)
      .filter((s): s is NonNullable<typeof s> => Boolean(s)),
  );

  for (const opt of ALL_FRAMEWORK_OPTIONS) {
    if (userSet.has(opt.id)) {
      continue;
    }
    if (userSpecs.size > 0 && !userSpecs.has(opt.specialization)) {
      continue;
    }
    if (opt.matchTokens.some((tok) => matchesBoundedTokenInText(title, tok))) {
      return true;
    }
  }

  return false;
}

/**
 * Pure evaluator matching user-selected frameworks (OR semantics) against
 * job.title, job.skills, and job.description, with tightened STRICT description evidence.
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

  const isStrict =
    (preferences.frameworkFilterMode || FrameworkFilterMode.BOOST).trim().toUpperCase() ===
    FrameworkFilterMode.STRICT;
  const title = job.title ?? '';
  const description = job.description ?? '';
  const matchedFrameworks: string[] = [];
  let strongest: FrameworkMatchStrength = 'NONE';
  let titleLockedElsewhere: boolean | undefined;

  for (const fwId of canonicalUserFrameworks) {
    const tokens = getTokensForFramework(fwId);
    let fwStrength: FrameworkMatchStrength = 'NONE';

    if (tokens.some((tok) => matchesBoundedTokenInText(title, tok))) {
      fwStrength = 'TITLE';
    } else if (matchesFrameworkInSkills(job.skills, fwId, tokens)) {
      fwStrength = 'SKILLS';
    } else if (tokens.some((tok) => matchesBoundedTokenInText(description, tok))) {
      titleLockedElsewhere ??= hasCompetingFrameworkInTitle(title, canonicalUserFrameworks);
      if (
        !titleLockedElsewhere &&
        (!isStrict || hasStrictDescriptionEvidence(description, tokens))
      ) {
        fwStrength = 'DESCRIPTION';
      }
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
