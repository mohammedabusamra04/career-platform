import type { ExclusionRule, ExtendedExclusionEntry } from './classificationTypes.js';
import {
  EXPLICIT_SOFTWARE_ENGINEERING_ROLE_RE,
  EXTENDED_NON_SOFTWARE_EXCLUSION_TABLE,
  LOOKALIKE_EXCLUSION_RULES,
  NON_SOFTWARE_DOMAIN_EXCLUSION_RULES,
  NON_SOFTWARE_ROLE_NOUN_RE,
  isEmployerOnlyOrFragmentTitle,
} from './classificationTaxonomy.config.js';

export type { ExclusionRule, ExtendedExclusionEntry };
export { EXTENDED_NON_SOFTWARE_EXCLUSION_TABLE };

export interface ExclusionResult {
  isExcluded: boolean;
  reason?: string;
  matchedPattern?: string;
  matchedTerm?: string;
  exclusionClass?: string;
}

/**
 * Single source of truth for unambiguous non-technical domain root tokens.
 * Shared across NegativeExclusionMatcher and source category/title guards.
 */
export const UNAMBIGUOUS_NON_TECH_RULES: readonly ExclusionRule[] = [
  {
    label: 'recruiter',
    pattern:
      /\b(?:recruiter|recruiting|recruitment|talent\s+acquisition|executive\s+search|sourcer|headhunter|human\s+resources|hr)\b/i,
  },
  {
    label: 'sales',
    pattern:
      /\b(?:sales|presales|pre-sales|sdr|bdr|account\s+executive|account\s+manager|business\s+development)\b/i,
  },
  {
    label: 'marketing/writing',
    pattern: /\b(?:marketing|copywriter|content\s+writer|social\s+media|media\s+buyer)\b/i,
  },
  {
    label: 'finance/accounting',
    pattern:
      /\b(?:accountant|accounting|bookkeeper|payroll|treasury|audit|tax|financial\s+planning|banking\s*&\s*investment)\b/i,
  },
  {
    label: 'legal/compliance',
    pattern:
      /\b(?:legal|compliance|dpo|data\s+protection\s+officer|paralegal|general\s+counsel|counsel|attorney|lawyer)\b/i,
  },
  {
    label: 'c_suite',
    pattern: /\b(?:chief\s+[a-z]+\s+officer|ceo|coo|cfo|cpo|cmo|cco|cro|chro|clo|cso|cto)\b/i,
  },
];

const CONTEXTUAL_EXCLUSION_RULES: readonly ExclusionRule[] = [
  {
    label: 'support/admin',
    pattern:
      /\b(?:customer\s+support|customer\s+service|executive\s+assistant|office\s+manager|service\s+desk|help\s+desk|desktop\s+support|it\s+support(?:\s+(?:technician|engineer|specialist))?)\b/i,
  },
  {
    label: 'arabic_non_technical',
    pattern:
      /(?:مسؤول توظيف|اخصائي توظيف|استقطاب مواهب|مدير مبيعات|مندوب مبيعات|اخصائي تسويق|خدمة عملاء|كاتب محتوى|كتابة محتوى|صانع محتوى|صناعة محتوى|كاتب مقال|كتابة مقال|كتابة مقالات|كتابة نصوص|اعادة صياغة|مساعد تنفيذي|ترجمة|مترجم|مترجمة|تفريغ صوتي|تعليق صوتي|معلق صوتي|معلقة صوتية|تسجيل صوتي|شرح صوتي|صوتي|تفريغ نصوص|ادخال بيانات|تصميم شعار|تصميم لوجو|هوية بصرية|مصمم جرافيك|تصميم جرافيك|جرافيك ديزاين|مونتاج|مونتير|تعديل فيديو|انميشن|انيميشن|رسوم متحركة|محاسبة|محاسب|تسويق الكتروني|تسويق رقمي|ادارة حسابات|ادارة صفحات|نشر محتوى|باحث|باحثة|مقابلات هاتفية|اجراء مقابلات|استبيان|استبيانات|محركات البحث|تحسين محركات البحث|سيو|تدريس|معلم|معلمة|منهج دراسي|شرح منهج)/i,
  },
  {
    label: 'trainee_placement',
    pattern:
      /\b(?:trainee\s+(?:data\s+analyst|software|developer|engineer|programmer|qa|web|it|analyst)|(?:data\s+analyst|software|developer|engineer|programmer|qa|web|it)\s+trainee|placement\s+programme|training\s+programme|job\s+guarantee\s+programme)\b/i,
  },
  {
    label: 'hospitality/trades',
    pattern: /\b(?:restaurant\s+manager|hospitality|chef|formwork|poultry)\b/i,
  },
  {
    label: 'non_technical_supervisor',
    pattern:
      /^(?!.*\b(?:it|tech|technical|software|data|network|security|cloud|devops|qa|system|systems|engineering|engineer|developer|database|infrastructure|cyber|ai|ml)\b).*\bsupervisor\b/i,
  },
  {
    label: 'non_technical_roles',
    pattern:
      /\b(?:driver|waiter|waitress|crane\s+operator|food\s+production|real\s+estate|safety\s+and\s+health|soft\s+services|structural\s+design|electrical\s+engineer|architect\s+engineer|videographer|video\s+editor)\b/i,
  },
  {
    label: 'management_executive',
    pattern:
      /\b(?:manager|product\s+lead|product\s+owner|program\s+lead|delivery\s+lead|scrum\s+master|head\s+of|director|vp|vice\s+president)\b|(?:مدير\s+(?:هندسة|تقني|برمجيات|منتج|مشروع|مشاريع|عمليات|فريق)|مديرة\s+(?:منتج|مشروع|مشاريع|عمليات))/i,
  },
];

const SOFTWARE_DOMAIN_SAFE_LABELS = new Set(['sales', 'marketing/writing', 'support/admin']);

function isSoftwareDomainContextSafe(title: string): boolean {
  return (
    EXPLICIT_SOFTWARE_ENGINEERING_ROLE_RE.test(title) && !NON_SOFTWARE_ROLE_NOUN_RE.test(title)
  );
}

/**
 * Finds the first matching exclusion rule for a text string.
 */
export function findMatchingExclusionRule(
  text: string,
  rules: readonly ExclusionRule[] = UNAMBIGUOUS_NON_TECH_RULES,
  normalizedText?: string,
): ExclusionRule | null {
  for (const rule of rules) {
    if (
      rule.pattern.test(text) ||
      (normalizedText !== undefined && rule.pattern.test(normalizedText))
    ) {
      return rule;
    }
  }
  return null;
}

interface ExtendedMatchResult {
  entry: ExtendedExclusionEntry;
  matchedTerm: string;
}

function findExtendedExclusionMatch(clean: string, normalized: string): ExtendedMatchResult | null {
  for (const entry of EXTENDED_NON_SOFTWARE_EXCLUSION_TABLE) {
    const cleanMatch = entry.pattern.exec(clean);
    const normalizedMatch = cleanMatch ? null : entry.pattern.exec(normalized);
    const match = cleanMatch ?? normalizedMatch;
    if (!match) {
      continue;
    }
    if (
      entry.allowIfTitleMatches &&
      (entry.allowIfTitleMatches.test(clean) || entry.allowIfTitleMatches.test(normalized)) &&
      !NON_SOFTWARE_ROLE_NOUN_RE.test(clean)
    ) {
      continue;
    }
    return {
      entry,
      matchedTerm: match[0].toLowerCase().trim() || entry.term,
    };
  }
  return null;
}

/**
 * TASK-30.2 & TASK-79.1: Explicit Exclusion Negative Matcher.
 * Evaluates job titles against non-technical patterns and extended non-software exclusion table.
 */
export class NegativeExclusionMatcher {
  private static readonly EXCLUSION_PATTERNS: readonly ExclusionRule[] = [
    ...UNAMBIGUOUS_NON_TECH_RULES,
    ...LOOKALIKE_EXCLUSION_RULES,
    ...NON_SOFTWARE_DOMAIN_EXCLUSION_RULES,
    ...CONTEXTUAL_EXCLUSION_RULES,
  ];

  private readonly rules: readonly ExclusionRule[];
  private readonly useExtendedTable: boolean;

  constructor(rules?: readonly ExclusionRule[]) {
    this.rules = rules ?? NegativeExclusionMatcher.EXCLUSION_PATTERNS;
    this.useExtendedTable = rules === undefined;
  }

  /**
   * Normalizes Arabic text by removing diacritics/tashkeel, unifying alef, and removing separators.
   */
  public static normalizeArabic(text: string): string {
    return text
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/[\\/()_-]/g, ' ')
      .toLowerCase();
  }

  /**
   * Evaluates a job title (and optional company context) against negative exclusion rules
   * and employer-only / fragment guards.
   */
  public evaluate(title: string, company?: string): ExclusionResult {
    if (!title || !title.trim()) {
      return { isExcluded: false };
    }

    if (isEmployerOnlyOrFragmentTitle(title, company)) {
      return {
        isExcluded: true,
        reason: 'Excluded employer-only or fragment title',
        matchedPattern: 'employer_only_fragment',
        matchedTerm: title.trim(),
        exclusionClass: 'employer_only_fragment',
      };
    }

    const clean = title.trim();
    const normalized = NegativeExclusionMatcher.normalizeArabic(clean);

    if (this.useExtendedTable) {
      const extendedMatch = findExtendedExclusionMatch(clean, normalized);
      if (extendedMatch) {
        return {
          isExcluded: true,
          reason: `Excluded [${extendedMatch.entry.class}] term "${extendedMatch.matchedTerm}": ${extendedMatch.entry.reason}`,
          matchedPattern: extendedMatch.entry.class,
          matchedTerm: extendedMatch.matchedTerm,
          exclusionClass: extendedMatch.entry.class,
        };
      }
    }

    const matched = findMatchingExclusionRule(clean, this.rules, normalized);

    if (matched) {
      if (SOFTWARE_DOMAIN_SAFE_LABELS.has(matched.label) && isSoftwareDomainContextSafe(clean)) {
        return { isExcluded: false };
      }
      return {
        isExcluded: true,
        reason: `Matched negative pattern: ${matched.label}`,
        matchedPattern: matched.label,
        matchedTerm: matched.label,
        exclusionClass: matched.label,
      };
    }

    return { isExcluded: false };
  }
}

export const negativeExclusionMatcher = new NegativeExclusionMatcher();
