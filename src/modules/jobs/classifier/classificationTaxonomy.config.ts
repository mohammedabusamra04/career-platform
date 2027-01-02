import type { ExclusionRule, ExtendedExclusionEntry } from './classificationTypes.js';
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

const DOMAIN_QUALIFIER_TITLE_RE =
  /\b(?:data|analytics|big\s+data|etl|bi|sql|security|cybersecurity|infosec|appsec|secops|pentest|penetration\s+tester|ethical\s+hacker|information\s+security|soc|mobile|ios|android|flutter|react\s+native|swift|kotlin|sdet|playwright|cypress|selenium|appium|test\s+automation|software\s+test(?:ing|er)?|ui\/ux|ux\/ui|ux|ui|product\s+designer|interaction\s+designer|figma|devops|sre|site\s+reliability|cloud|infrastructure|infra|platform|kubernetes|terraform|sysadmin|backend|back-end|back\s+end|laravel|php|magento|django|spring|golang|rust|node(?:\.js)?|java|python|c#|\.net|ruby|frontend|front-end|front\s+end|react|vue|angular|svelte|next\.js|lovable|web\s+designer|javascript|typescript|fullstack|full-stack|full\s+stack|mern|mean|application\s+developer|ai|ml|machine\s+learning|deep\s+learning|nlp|llm|llms|computer\s+vision|artificial\s+intelligence|data\s+scientist|prompt\s+engineer)\b|(?:بيانات|علم\s+البيانات|أمن\s+سيبراني|أمن\s+معلومات|موبايل|جوال|فحص\s+جودة|جودة\s+البرمجيات|مصمم\s+(?:مواقع|موقع|ويب|واجهات)|تصميم|سحابي|ديف\s*اوبس|خلفي|باك\s*اند|واجهات\s+أمامية|فرونت\s*اند|فول\s+ستاك|مطور\s+شامل|ذكاء\s+اصطناعي|تعلم\s+الآلة|تعلم\s+عميق|شات\s*بوت|لارافيل|فلاتر|رياكت|فيجما)/i;

export function hasExplicitDomainQualifier(title: string): boolean {
  const clean = title.trim();
  if (!clean) {
    return false;
  }
  if (hasSoftwareQaSignal(clean)) {
    return true;
  }
  if (/\b(?:qa|test(?:ing|er)?|quality\s+assurance)\b/i.test(clean)) {
    // Bare QA/test tokens without an explicit software signal only count if another domain qualifier exists.
    const withoutBareQa = clean.replace(/\b(?:qa|test(?:ing|er)?|quality\s+assurance)\b/gi, ' ');
    return DOMAIN_QUALIFIER_TITLE_RE.test(withoutBareQa);
  }
  return DOMAIN_QUALIFIER_TITLE_RE.test(clean);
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

const DEVOPS_SRE_RE = /\b(?:devops|sre|site\s+reliability)\b/i;
const DEVOPS_SYSADMIN_RE = /\b(?:devops|sre|site\s+reliability|sysadmin)\b/i;
const SOFTWARE_SUPPORT_QUALIFIER_RE =
  /\b(?:backend|back-end|back\s+end|platform|apis?|sre|devops)\b/i;
export const EXPLICIT_SOFTWARE_ENGINEERING_ROLE_RE =
  /\b(?:frontend|front-end|front\s+end|backend|back-end|back\s+end|fullstack|full-stack|full\s+stack|software|data|mobile|devops|platform|security|qa\s+automation)\s+(?:engineer|developer|programmer|architect)\b/i;
export const NON_SOFTWARE_ROLE_NOUN_RE =
  /\b(?:manager|lead|director|vp|vice\s+president|representative|account\s+executive|executive|specialist|coordinator|consultant|sdr|bdr|sales\s+engineer(?:ing)?|customer\s+support\s+(?:specialist|engineer|agent|rep))\b/i;

/** TASK-79.1: Extended non-software exclusion table covering 15 domain classes. */
export const EXTENDED_NON_SOFTWARE_EXCLUSION_TABLE: readonly ExtendedExclusionEntry[] = [
  {
    term: 'health safety environment',
    class: 'hse_safety',
    reason: 'HSE / occupational safety role',
    pattern: /\b(?:health[\s,&-]+safety[\s,&-]+environment|hse|safety\s+officer)\b/i,
  },
  {
    term: 'safety engineer',
    class: 'hse_safety',
    reason: 'Occupational safety engineering role',
    pattern: /\bsafety\s+engineer\b/i,
    allowIfTitleMatches: /\b(?:ai\s+safety|trust\s+and\s+safety|software|security)\b/i,
  },
  {
    term: 'civil / structural / mechanical / electrical',
    class: 'civil_structural_mechanical_electrical',
    reason: 'Civil, structural, mechanical, electrical, or industrial engineering role',
    pattern:
      /\b(?:resident\s+engineer|site\s+engineer|civil\s+works|structural|civil\s+engineer(?:ing)?|mechanical\s+(?:design\s+)?engineer(?:ing)?|electrical\s+engineer(?:ing)?|bms|scada|elv)\b/i,
  },
  {
    term: 'ai trainer / data annotation',
    class: 'data_annotation_ai_training',
    reason: 'AI data annotation / trainer gig',
    pattern: /\b(?:ai\s+trainer|ai\s+training|data\s+annotator|annotation\s+specialist)\b/i,
  },
  {
    term: 'teaching / instructing',
    class: 'teaching_instructing',
    reason: 'Teaching, coding school, or instructor role',
    pattern: /\b(?:coding\s+school|instructor|trainer|tutor|lecturer)\b/i,
  },
  {
    term: 'helpdesk / desktop support',
    class: 'helpdesk_desktop_sysadmin',
    reason: 'IT helpdesk, desktop support, or IT support role',
    pattern: /\b(?:help\s*desk|desktop\s+support|it\s+support|support\s+analyst)\b/i,
    allowIfTitleMatches: DEVOPS_SRE_RE,
  },
  {
    term: 'system administrator',
    class: 'helpdesk_desktop_sysadmin',
    reason: 'System administrator without DevOps/SRE/SysAdmin qualifier',
    pattern: /\bsystems?\s+administrator\b/i,
    allowIfTitleMatches: DEVOPS_SYSADMIN_RE,
  },
  {
    term: 'commercial',
    class: 'commercial',
    reason: 'Commercial sales, partner, or account role',
    pattern:
      /\b(?:insurance\s+partner|client\s+partner|account\s+executive|business\s+development|account\s+manager|sales)\b/i,
    allowIfTitleMatches: EXPLICIT_SOFTWARE_ENGINEERING_ROLE_RE,
  },
  {
    term: 'games publishing',
    class: 'games_publishing',
    reason: 'Games publishing / community management role',
    pattern: /\b(?:game\s+scout|producer|publishing|community\s+manager)\b/i,
    allowIfTitleMatches: new RegExp(
      `${EXPLICIT_SOFTWARE_ENGINEERING_ROLE_RE.source}|\\bproducer\\s+tools\\b`,
      'i',
    ),
  },
  {
    term: 'functional consulting',
    class: 'functional_consulting',
    reason: 'ERP / CRM functional or implementation consultant role',
    pattern:
      /\b(?:erpnext\s+consultant|salesforce\s+consultant|functional\s+consultant|implementation\s+consultant)\b/i,
  },
  {
    term: 'marketing',
    class: 'marketing',
    reason: 'Marketing, SEO, or copywriting role',
    pattern: /\b(?:seo|content\s+marketing|growth\s+marketer|copywriter)\b/i,
    allowIfTitleMatches: EXPLICIT_SOFTWARE_ENGINEERING_ROLE_RE,
  },
  {
    term: 'non-software qa',
    class: 'non_software_qa',
    reason: 'Pharmaceutical, lab, SOP, compounding, or physical device QA role',
    pattern:
      /\b(?:pharma(?:ceutical)?\s+qa|pharma|lab\s+qa|sops?|batch\s+records?|compounding|device\s+testers?|tester-supply)\b/i,
  },
  {
    term: 'physical security',
    class: 'physical_security',
    reason: 'Physical / facility / retail loss-prevention security role',
    pattern: /\b(?:loss\s+prevention|security\s+guard|facility\s+security|store\s+security)\b/i,
    allowIfTitleMatches: EXPLICIT_SOFTWARE_ENGINEERING_ROLE_RE,
  },
  {
    term: 'non-engineering research',
    class: 'non_engineering_research',
    reason: 'Non-engineering domain, market, or research analyst role',
    pattern: /\b(?:domain\s+researcher|market\s+researcher|research\s+analyst)\b/i,
    allowIfTitleMatches: /\b(?:ml|machine\s+learning|ai\s+research|security\s+research)\b/i,
  },
  {
    term: 'enablement / training leads',
    class: 'enablement_training_leads',
    reason: 'Organizational knowledge enablement or L&D lead role',
    pattern: /\b(?:knowledge\s+enablement|learning\s+(?:&|and)\s+development|enablement\s+lead)\b/i,
    allowIfTitleMatches: /\b(?:developer\s+enablement|platform\s+engineer)\b/i,
  },
  {
    term: 'hardware design',
    class: 'hardware_design',
    reason: 'PCB, RF, signal integrity, hardware design, or embedded firmware role',
    pattern:
      /\b(?:pcb|signal\s+integrity|rf\s+engineer(?:ing)?|hardware\s+design|embedded\s+software\s+engineer)\b/i,
  },
  {
    term: 'vendor support',
    class: 'vendor_support',
    reason: 'Vendor support / customer success role without software qualifier',
    pattern: /\b(?:support\s+engineer|success\s+engineer|customer\s+support)\b/i,
    allowIfTitleMatches: SOFTWARE_SUPPORT_QUALIFIER_RE,
  },
];
