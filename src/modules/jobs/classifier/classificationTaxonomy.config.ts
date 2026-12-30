import type { ExclusionRule } from './classificationTypes.js';
import { Specialization } from '../../../shared/types/domain.types.js';
import { TAXONOMY_TOKEN_MAP } from './specializationTaxonomy.js';
import { normalizeArabicText } from '../../preferences/stackAlias.config.js';
import { isPlaceholderCompany } from '../sanitization/companySanitizer.js';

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
 * Data-driven default-deny exclusion rules for non-software engineering, operational,
 * scientific, creative, and pre-sales titles (Open/Closed: add rules here without branching).
 */
export const NON_SOFTWARE_DOMAIN_EXCLUSION_RULES: readonly ExclusionRule[] = [
  {
    label: 'domain:mechanical',
    pattern:
      /\b(?:mechanical|liquid\s+cooling|thermal\s+systems?|hvac|piping|cad\s+design|solidworks|manufacturing\s+engineer(?:ing)?)\b/i,
  },
  {
    label: 'domain:chemical',
    pattern: /\b(?:chemical|chemist|metallurgical|polymer|process\s+chemist)\b/i,
  },
  {
    label: 'domain:civil',
    pattern:
      /\b(?:civil\s+(?:structural\s+)?engineer(?:ing)?|geotechnical|surveying|structural\s+engineer(?:ing)?|construction\s+engineer(?:ing)?)\b/i,
  },
  {
    label: 'domain:clinical',
    pattern:
      /\b(?:clinical|radiology|nursing|pharmacy|pharmacist|patient\s+care|medical\s+(?:technician|specialist|assistant))\b/i,
  },
  {
    label: 'domain:trust_and_safety',
    pattern: /\b(?:trust\s*(?:&|and)\s*safety|content\s+moderat(?:or|ion)|policy\s+enforcement)\b/i,
  },
  {
    label: 'domain:public_relations',
    pattern:
      /\b(?:public\s+relations|pr\s+(?:specialist|coordinator|manager|lead|director|associate|assistant)|communications\s+(?:specialist|coordinator))\b/i,
  },
  {
    label: 'domain:field_technician',
    pattern:
      /\b(?:field\s+(?:technician|service|journeyman|engineer)|journeyman|site\s+acceptance\s+technician|acceptance\s+technician)\b/i,
  },
  {
    label: 'domain:presales_solutions',
    pattern:
      /\b(?:(?:pre-?sales\s+)?solutions\s+engineer(?:ing)?|customer\s+engineer(?:ing)?|value\s+engineer(?:ing)?|pre-?sales\s+engineer(?:ing)?)\b/i,
  },
  {
    label: 'domain:non_software_creative_lab',
    pattern:
      /\b(?:presentation\s+designer|google\s+slides|micro\s+and\s+nano\s+technology|nanotechnology|material\s+quality\s+assurance|(?:qa|quality\s+assurance)\s+documentation|lab\s+test|hardware\s+test)\b/i,
  },
  {
    label: 'domain:marketing_ads',
    pattern: /\b(?:google\s+ads|advertising)\b/i,
  },
];

/**
 * Software signals required before ambiguous QA / test / quality-assurance tokens map to QA.
 */
export const QA_SOFTWARE_SIGNAL_REGEX =
  /\b(?:sdet|selenium|playwright|cypress|appium|testrail|testng|cucumber|test\s+automation|automated\s+test(?:ing)?|software\s+test(?:ing|er)?|api\s+test(?:ing)?|mobile\s+qa|qa\s+automation|automation\s+tester|manual\s*(?:&|and)\s*automated|manual\s*(?:&|and)\s*automation|qc\s+test\s+engineer|software\s+quality\s+assurance)\b|(?:فاحص\s+برمجيات|جودة\s+البرمجيات|فحص\s+جودة\s+البرمجيات|آلي)/i;

export const CONDITIONAL_QA_TOKENS: ReadonlySet<string> = new Set([
  'qa',
  'qa engineer',
  'quality assurance',
  'test engineer',
  'tester',
  'qc',
  'qc engineer',
  'ضمان الجودة',
]);

export function hasSoftwareQaSignal(title: string): boolean {
  return QA_SOFTWARE_SIGNAL_REGEX.test(title);
}

/**
 * Rejects empty titles or titles that merely repeat the employer name.
 */
export function isEmployerOnlyOrFragmentTitle(title: string, company?: string): boolean {
  const cleanTitle = title.trim();
  if (!cleanTitle) {
    return true;
  }

  if (company && !isPlaceholderCompany(company)) {
    const cleanCompany = company.trim().toLowerCase().replace(/\s+/g, ' ');
    const normalizedTitle = cleanTitle.toLowerCase().replace(/\s+/g, ' ');
    if (cleanCompany.length > 0 && normalizedTitle === cleanCompany) {
      return true;
    }
  }

  return false;
}

/**
 * Bounded whitelist of generic tech role titles eligible for Stage 3 contextual specialization.
 */
export const GENERIC_TECH_TITLE_PATTERNS: readonly RegExp[] = [
  /\b(?:software|web|application|systems?|cloud|platform|full[- ]?stack|back[- ]?end|front[- ]?end|mobile)\s+(?:engineer|developer|programmer|architect|coder|dev)\b/i,
  /\b(?:software|web|app|mobile)\s+dev\b/i,
  /\b(?:programmer|coder|software\s+architect|tech\s+lead|developer)\b/i,
  /(?:مهندس\s+برمجيات|مطور\s+برمجيات|مطور\s+ويب|مطور\s+تطبيقات|مهندس\s+حاسوب|مبرمج)/i,
];

/**
 * Broad generic "engineer" title whitelist excluding non-software disciplines.
 */
const STANDALONE_ENGINEER_RE = /\bengineer\b/i;
const NON_TECH_ENGINEER_DISCIPLINE_RE =
  /\b(?:mechanical|civil|electrical|structural|chemical|industrial|sales|pre-?sales|solutions|customer|value|field|service|maintenance|hvac|marine|petroleum|mining|automotive|aerospace|biomedical|clinical|thermal|manufacturing|metallurgical|geotechnical|nuclear|optical|hardware|process)(?:\s+[a-z-]+){0,2}\s+engineer\b/i;

/**
 * Gray-zone titles routed to Gemini binary check when no explicit tech title signal exists.
 */
export const GRAY_ZONE_TITLE_PATTERNS: readonly RegExp[] = [
  /\b(?:analyst|specialist|coordinator|lead)\b/i,
  /(?:أخصائي|اخصائي|محلل|منسق)/i,
];

const NON_TECH_DOMAIN_RE =
  /\b(?:finance|m&a|hr|human\s+resources|recruitment|marketing|sales|accounting|legal|logistics|procurement|supply\s+chain|real\s+estate|hospitality|mechanical|chemical|civil|clinical|public\s+relations|trust\s*(?:&|and)\s*safety|field\s+service|google\s+slides|data\s+entry|google\s+ads|advertising|laboratory|lab\s+test|material\s+quality|qa\s+documentation|quality\s+assurance\s+documentation)\b/i;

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
  const qaSoftwareAllowed = hasSoftwareQaSignal(clean);

  const isAllowedSignal = (token: string): boolean => {
    const entry = TAXONOMY_TOKEN_MAP.get(token);
    if (!entry) {
      return false;
    }
    if (
      entry.spec === Specialization.QA &&
      CONDITIONAL_QA_TOKENS.has(token) &&
      !qaSoftwareAllowed
    ) {
      return false;
    }
    return true;
  };

  for (let i = 0; i < words.length; i++) {
    const w0 = words.at(i);
    const w1 = words.at(i + 1);
    const w2 = words.at(i + 2);
    if (!w0) continue;

    if (w1 && w2 && isAllowedSignal(`${w0} ${w1} ${w2}`)) {
      return true;
    }
    if (w1 && isAllowedSignal(`${w0} ${w1}`)) {
      return true;
    }
    if (isAllowedSignal(w0)) {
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
