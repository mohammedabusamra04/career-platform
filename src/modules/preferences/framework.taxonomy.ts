import { FrameworkFilterMode, Specialization } from '../../shared/types/domain.types.js';
import { FRAMEWORK_TAXONOMY, type FrameworkOption } from './framework.catalog.js';
import {
  STACK_SEARCH_ALIASES,
  normalizeArabicText,
  normalizeStackLookupKey,
} from './stackAlias.config.js';

export { FRAMEWORK_TAXONOMY, type FrameworkOption };

export interface CanonicalStackQuery {
  raw: string;
  canonicalSlug: string;
  taxonomyId: string | null;
  matchTokens: readonly string[];
}

export const ALL_FRAMEWORK_OPTIONS: readonly FrameworkOption[] = Object.freeze(
  Object.values(FRAMEWORK_TAXONOMY).flat(),
);

export const APPROVED_FRAMEWORK_IDS: readonly string[] = Object.freeze(
  ALL_FRAMEWORK_OPTIONS.map((item) => item.id),
);

const FRAMEWORK_BY_ID = new Map<string, FrameworkOption>(
  ALL_FRAMEWORK_OPTIONS.map((item) => [item.id, item]),
);

const TAXONOMY_BY_SPEC = new Map<Specialization, readonly FrameworkOption[]>(
  Object.entries(FRAMEWORK_TAXONOMY) as Array<[Specialization, readonly FrameworkOption[]]>,
);

function normalizeLookupKey(value: string): string {
  return normalizeStackLookupKey(value);
}

const ALIAS_TO_CANONICAL = new Map<string, string>();
for (const opt of ALL_FRAMEWORK_OPTIONS) {
  ALIAS_TO_CANONICAL.set(normalizeLookupKey(opt.id), opt.id);
  ALIAS_TO_CANONICAL.set(normalizeLookupKey(opt.labelEn), opt.id);
  ALIAS_TO_CANONICAL.set(normalizeLookupKey(opt.labelAr), opt.id);
  for (const alias of opt.aliases) {
    const key = normalizeLookupKey(alias);
    if (!ALIAS_TO_CANONICAL.has(key)) {
      ALIAS_TO_CANONICAL.set(key, opt.id);
    }
  }
}

const SEARCH_ALIAS_BY_KEY = new Map<string, (typeof STACK_SEARCH_ALIASES)[number]>();
for (const group of STACK_SEARCH_ALIASES) {
  SEARCH_ALIAS_BY_KEY.set(normalizeLookupKey(group.canonicalSlug), group);
  for (const alias of group.aliases) {
    const key = normalizeLookupKey(alias);
    if (!SEARCH_ALIAS_BY_KEY.has(key)) {
      SEARCH_ALIAS_BY_KEY.set(key, group);
    }
  }
}

/**
 * Resolves a stack search query or alias (e.g. node/nodejs/node.js -> node.js, postgres/postgresql -> postgresql)
 * to a canonical slug, optional taxonomy ID, and safe matching tokens.
 */
export function normalizeStackQuery(input?: string | null): CanonicalStackQuery {
  const raw = (input ?? '').trim();
  const key = normalizeLookupKey(raw);
  if (!key) {
    return { raw: '', canonicalSlug: '', taxonomyId: null, matchTokens: [] };
  }

  const directAlias = SEARCH_ALIAS_BY_KEY.get(key);
  if (directAlias) {
    return {
      raw,
      canonicalSlug: directAlias.canonicalSlug,
      taxonomyId: directAlias.taxonomyId,
      matchTokens: directAlias.matchTokens,
    };
  }

  const taxonomyId = normalizeFrameworkAlias(raw);
  if (taxonomyId) {
    const option = getFrameworkOption(taxonomyId);
    if (option) {
      return {
        raw,
        canonicalSlug: normalizeLookupKey(option.labelEn),
        taxonomyId: option.id,
        matchTokens: option.aliases,
      };
    }
  }

  return {
    raw,
    canonicalSlug: key,
    taxonomyId: null,
    matchTokens: [normalizeArabicText(key)],
  };
}

export function isApprovedFramework(value: string): boolean {
  return FRAMEWORK_BY_ID.has(value.trim().toUpperCase());
}

export function getFrameworkOption(id: string): FrameworkOption | undefined {
  return FRAMEWORK_BY_ID.get(id.trim().toUpperCase());
}

export function getFrameworksForSpecializations(
  specializations: readonly Specialization[],
): FrameworkOption[] {
  const seen = new Set<string>();
  const result: FrameworkOption[] = [];

  for (const spec of specializations) {
    const items = TAXONOMY_BY_SPEC.get(spec) ?? [];
    for (const item of items) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        result.push(item);
      }
    }
  }

  return result;
}

export function normalizeFrameworkAlias(input?: string | null): string | null {
  if (!input || !input.trim()) {
    return null;
  }

  const key = normalizeLookupKey(input);
  const direct = ALIAS_TO_CANONICAL.get(key);
  if (direct) {
    return direct;
  }

  const upper = input.trim().toUpperCase();
  return FRAMEWORK_BY_ID.has(upper) ? upper : null;
}

export function normalizeFrameworkList(inputs: readonly string[]): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const raw of inputs) {
    const canonical = normalizeFrameworkAlias(raw);
    if (canonical && !seen.has(canonical)) {
      seen.add(canonical);
      normalized.push(canonical);
    }
  }

  return normalized;
}

export function formatFrameworkLabel(id: string, lang: 'ar' | 'en' = 'ar'): string {
  const opt = getFrameworkOption(id);
  if (!opt) {
    return id;
  }
  return lang === 'en' ? opt.labelEn : opt.labelAr;
}

export function formatFrameworksSummary(
  frameworks: readonly string[],
  mode: FrameworkFilterMode | string | null | undefined = FrameworkFilterMode.BOOST,
  lang: 'ar' | 'en' = 'ar',
): string {
  if (frameworks.length === 0) {
    return lang === 'en' ? 'All Frameworks (No filter)' : 'كل الفريموركس (بدون تقييد)';
  }

  const names = frameworks.map((id) => formatFrameworkLabel(id, lang)).join(', ');
  const normMode = (mode || FrameworkFilterMode.BOOST).toUpperCase();
  const modeBadge =
    normMode === FrameworkFilterMode.STRICT
      ? lang === 'en'
        ? 'Strict'
        : 'Strict · المطابق فقط'
      : lang === 'en'
        ? 'Boost'
        : 'Boost · أولوية للمطابق';

  return `${names} (${modeBadge})`;
}
