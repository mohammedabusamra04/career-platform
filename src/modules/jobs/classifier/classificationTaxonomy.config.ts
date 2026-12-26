import type { ExclusionRule } from './classificationTypes.js';
import { TAXONOMY_TOKEN_MAP } from './specializationTaxonomy.js';
import { normalizeArabicText } from '../../preferences/stackAlias.config.js';

/**
 * Targeted lookalike exclusion list (OCP config-driven: extend here without changing classifier logic).
 */
export const LOOKALIKE_EXCLUSION_RULES: readonly ExclusionRule[] = [
  {
    label: 'lookalike:data_entry',
    pattern: /\bdata\s+entry\b|ادخال\s+بيانات/i,
  },
  {
    label: 'lookalike:sales_engineer',
    pattern: /\bsales\s+engineer(?:ing)?\b|مهندس\s+مبيعات/i,
  },
  {
    label: 'lookalike:customer_service',
    pattern: /\bcustomer\s+service\b|خدمه\s+عملاء|خدمة\s+عملاء/i,
  },
  {
    label: 'lookalike:technical_support',
    pattern:
      /\b(?:technical\s+support|tech\s+support|it\s+support|tier\s*[123]\s+support)\b|دعم\s+فني/i,
  },
];

/**
 * Bounded whitelist of generic tech role titles eligible for Stage 3 contextual specialization.
 */
export const GENERIC_TECH_TITLE_PATTERNS: readonly RegExp[] = [
  /\b(?:software|web|application|systems?|cloud|platform|solutions?|full[- ]?stack|back[- ]?end|front[- ]?end|mobile)\s+(?:engineer|developer|programmer|architect|coder|dev)\b/i,
  /\b(?:software|web|app|mobile)\s+dev\b/i,
  /\b(?:programmer|coder|software\s+architect|tech\s+lead|developer)\b/i,
  /(?:مهندس\s+برمجيات|مطور\s+برمجيات|مطور\s+ويب|مطور\s+تطبيقات|مهندس\s+حاسوب|مبرمج)/i,
];

/**
 * Broad generic "engineer" title whitelist excluding non-software disciplines.
 */
const STANDALONE_ENGINEER_RE = /\bengineer\b/i;
const NON_TECH_ENGINEER_DISCIPLINE_RE =
  /\b(?:mechanical|civil|electrical|structural|chemical|industrial|sales|field|service|maintenance|hvac|marine|petroleum|mining|automotive|aerospace|biomedical)\s+engineer\b/i;

/**
 * Gray-zone titles routed to Gemini binary check when no explicit tech title signal exists.
 */
export const GRAY_ZONE_TITLE_PATTERNS: readonly RegExp[] = [
  /\b(?:analyst|specialist|coordinator|lead)\b/i,
  /(?:أخصائي|اخصائي|محلل|منسق)/i,
];

const NON_TECH_DOMAIN_RE =
  /\b(?:finance|m&a|hr|human\s+resources|recruitment|marketing|sales|accounting|legal|logistics|procurement|supply\s+chain|real\s+estate|hospitality)\b/i;

export function hasExplicitTechTitleSignal(title: string): boolean {
  const clean = title.trim();
  if (!clean) {
    return false;
  }

  const normalized = normalizeArabicText(clean.toLowerCase())
    .replace(/[/\\()[\]{},:;*!|•–—~"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const words = normalized.split(' ').filter(Boolean);

  for (let i = 0; i < words.length; i++) {
    const w0 = words.at(i);
    const w1 = words.at(i + 1);
    const w2 = words.at(i + 2);
    if (!w0) continue;

    if (w1 && w2 && TAXONOMY_TOKEN_MAP.has(`${w0} ${w1} ${w2}`)) {
      return true;
    }
    if (w1 && TAXONOMY_TOKEN_MAP.has(`${w0} ${w1}`)) {
      return true;
    }
    if (TAXONOMY_TOKEN_MAP.has(w0)) {
      return true;
    }
  }

  if (GENERIC_TECH_TITLE_PATTERNS.some((re) => re.test(clean))) {
    return true;
  }

  if (STANDALONE_ENGINEER_RE.test(clean) && !NON_TECH_ENGINEER_DISCIPLINE_RE.test(clean)) {
    return true;
  }

  return false;
}

export function isGrayZoneTitle(title: string): boolean {
  const clean = title.trim();
  if (!clean) {
    return false;
  }
  if (NON_TECH_DOMAIN_RE.test(clean)) {
    return false;
  }
  return GRAY_ZONE_TITLE_PATTERNS.some((re) => re.test(clean));
}
