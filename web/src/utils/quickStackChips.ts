import { Specialization } from '../../../src/shared/types/domain.types.js';
import {
  ALL_FRAMEWORK_OPTIONS,
  FRAMEWORK_TAXONOMY,
  getFrameworksForSpecializations,
  normalizeStackQuery,
} from '../../../src/modules/preferences/framework.taxonomy.js';
import { normalizeArabicText } from '../../../src/modules/preferences/stackAlias.config.js';
import { getSpecLabel } from '../i18n/copy.js';
import type { TrendingStackItem } from '../types/publicApi.js';

export interface QuickStackChip {
  id: string;
  slug: string;
  labelEn: string;
  labelAr: string;
}

export interface GroupedFrameworkOptions {
  specialization: Specialization;
  label: string;
  options: QuickStackChip[];
}

const TRACK_KEYWORD_MAP: ReadonlyArray<{
  spec: Specialization;
  keywords: readonly string[];
}> = [
  {
    spec: Specialization.BACKEND,
    keywords: ['backend', 'back-end', 'back end', 'باك اند', 'باك إند', 'خلفي', 'خلفية'],
  },
  {
    spec: Specialization.FRONTEND,
    keywords: ['frontend', 'front-end', 'front end', 'فرونت اند', 'فرونت إند', 'واجهات'],
  },
  {
    spec: Specialization.FULLSTACK,
    keywords: ['fullstack', 'full-stack', 'full stack', 'فول ستاك', 'شامل'],
  },
  {
    spec: Specialization.MOBILE,
    keywords: ['mobile', 'موبايل', 'جوال', 'تطبيقات'],
  },
  {
    spec: Specialization.DEVOPS,
    keywords: ['devops', 'sre', 'cloud', 'ديف اوبس', 'سحابي'],
  },
  {
    spec: Specialization.DATA,
    keywords: ['data', 'analytics', 'bi', 'بيانات', 'تحليل بيانات'],
  },
  {
    spec: Specialization.AI_ENGINEER,
    keywords: ['ai', 'ml', 'machine learning', 'llm', 'ذكاء اصطناعي', 'تعلم الالة'],
  },
  {
    spec: Specialization.SECURITY,
    keywords: ['security', 'cybersecurity', 'appsec', 'امن سيبراني', 'أمن سيبراني', 'امن معلومات'],
  },
  {
    spec: Specialization.QA,
    keywords: ['qa', 'testing', 'automation', 'sdet', 'جودة', 'اختبار', 'فحص'],
  },
  {
    spec: Specialization.UIUX,
    keywords: ['ui/ux', 'ui ux', 'ux', 'design', 'figma', 'تصميم', 'تجربة المستخدم'],
  },
];

const STATIC_FALLBACK_CHIPS: readonly QuickStackChip[] = [
  { id: 'NODEJS_TS', slug: 'node.js', labelEn: 'Node.js / TS', labelAr: 'Node.js / TS' },
  { id: 'REACT', slug: 'react', labelEn: 'React', labelAr: 'React' },
  { id: 'DJANGO_PYTHON', slug: 'python', labelEn: 'Python / Django', labelAr: 'Python / Django' },
  { id: 'DOCKER_K8S', slug: 'docker', labelEn: 'Docker & K8s', labelAr: 'Docker & K8s' },
  { id: 'FLUTTER', slug: 'flutter', labelEn: 'Flutter', labelAr: 'Flutter' },
  { id: 'SQL_POSTGRES', slug: 'postgresql', labelEn: 'PostgreSQL', labelAr: 'PostgreSQL' },
];

function detectSpecializationFromQuery(query: string): Specialization | null {
  const normalized = normalizeArabicText(query.trim().toLowerCase());
  if (!normalized) {
    return null;
  }

  for (const entry of TRACK_KEYWORD_MAP) {
    for (const kw of entry.keywords) {
      const normKw = normalizeArabicText(kw.toLowerCase());
      if (normalized === normKw || normalized.includes(normKw)) {
        return entry.spec;
      }
    }
  }

  return null;
}

/**
 * Resolves Quick Stack Chips client-side using a hybrid strategy:
 * 1) Specialization dropdown selection -> chips from FRAMEWORK_TAXONOMY[specialization]
 * 2) Track keyword typed in search box -> instant swap via FRAMEWORK_TAXONOMY
 * 3) Default -> top 6 trending stacks from GET /api/public/stats (with static fallback)
 * Technical labels remain in English across both UI languages.
 */
const APPROVED_CHIP_SPECS = new Set<string>(Object.keys(FRAMEWORK_TAXONOMY));

export function resolveQuickStackChips(params: {
  trendingStacks: readonly TrendingStackItem[];
  specialization: string;
  query: string;
}): QuickStackChip[] {
  const upperSpec = params.specialization.trim().toUpperCase();
  const activeSpec = APPROVED_CHIP_SPECS.has(upperSpec)
    ? (upperSpec as Specialization)
    : detectSpecializationFromQuery(params.query);

  if (activeSpec) {
    const options = getFrameworksForSpecializations([activeSpec]).slice(0, 6);
    return options.map((opt) => ({
      id: opt.id,
      slug: opt.aliases[0] ?? opt.labelEn.toLowerCase(),
      labelEn: opt.labelEn,
      labelAr: opt.labelEn,
    }));
  }

  if (params.trendingStacks.length > 0) {
    return params.trendingStacks.slice(0, 6).map((item) => ({
      id: item.id,
      slug: item.slug,
      labelEn: item.labelEn,
      labelAr: item.labelEn,
    }));
  }

  return [...STATIC_FALLBACK_CHIPS];
}

export function resolveFrameworkSelectOptions(specialization: string): QuickStackChip[] {
  const upperSpec = specialization.trim().toUpperCase();
  const options = APPROVED_CHIP_SPECS.has(upperSpec)
    ? getFrameworksForSpecializations([upperSpec as Specialization])
    : ALL_FRAMEWORK_OPTIONS;

  return options.map((opt) => ({
    id: opt.id,
    slug: opt.aliases[0] ?? opt.labelEn.toLowerCase(),
    labelEn: opt.labelEn,
    labelAr: opt.labelEn,
  }));
}

export function resolveGroupedFrameworkOptions(): GroupedFrameworkOptions[] {
  return (Object.keys(FRAMEWORK_TAXONOMY) as Specialization[]).map((spec) => ({
    specialization: spec,
    label: getSpecLabel(spec, 'en'),
    options: getFrameworksForSpecializations([spec]).map((opt) => ({
      id: opt.id,
      slug: opt.aliases[0] ?? opt.labelEn.toLowerCase(),
      labelEn: opt.labelEn,
      labelAr: opt.labelEn,
    })),
  }));
}

export function resolveSelectedFrameworkSlug(
  query: string,
  options: readonly QuickStackChip[],
): string {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) {
    return '';
  }

  const normalized = normalizeStackQuery(query);
  if (normalized.taxonomyId) {
    const byTaxonomy = options.find((opt) => opt.id === normalized.taxonomyId);
    if (byTaxonomy) {
      return byTaxonomy.slug;
    }
  }

  const direct = options.find((opt) => opt.slug.toLowerCase() === trimmed);
  return direct ? direct.slug : '';
}
