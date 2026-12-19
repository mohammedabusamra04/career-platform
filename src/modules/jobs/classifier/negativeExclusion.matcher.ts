export interface ExclusionResult {
  isExcluded: boolean;
  reason?: string;
  matchedPattern?: string;
}

/**
 * TASK-30.2: Explicit Exclusion Negative Matcher.
 * Evaluates job titles against non-technical / recruiter / sales patterns prior to positive classification.
 */
export class NegativeExclusionMatcher {
  private static readonly EXCLUSION_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
    // 1. Recruiter & Talent Acquisition (e.g. "Technical Recruiter", "QA Recruitment Consultant")
    {
      pattern: /\b(?:recruiter|recruitment|talent acquisition|headhunter)\b/i,
      label: 'recruiter',
    },
    // 2. Sales & Account Executives (e.g. "DevOps Sales Manager", "Software Sales Account Executive")
    {
      pattern:
        /\b(?:sales manager|account manager|account executive|software sales|sales representative|business development representative|bdr|sdr)\b/i,
      label: 'sales',
    },
    // 3. Marketing & Content (e.g. "Marketing Specialist", "Content Writer", "Copywriter")
    {
      pattern:
        /\b(?:marketing specialist|marketing manager|digital marketing|content writer|copywriter)\b/i,
      label: 'marketing/writing',
    },
    // 4. Support & Administration (e.g. "Customer Support Specialist", "Executive Assistant", "Tier III Service Desk Engineer")
    {
      pattern:
        /\b(?:customer support|customer service|executive assistant|office manager|service desk|help desk|desktop support|it support(?: technician| engineer| specialist)?)\b/i,
      label: 'support/admin',
    },
    // 5. Native Arabic non-technical patterns
    {
      pattern:
        /(?:مسؤول توظيف|اخصائي توظيف|استقطاب مواهب|مدير مبيعات|مندوب مبيعات|اخصائي تسويق|خدمة عملاء|كاتب محتوى|كتابة محتوى|صانع محتوى|صناعة محتوى|كاتب مقال|كتابة مقال|كتابة مقالات|كتابة نصوص|اعادة صياغة|مساعد تنفيذي|ترجمة|مترجم|مترجمة|تفريغ صوتي|تعليق صوتي|معلق صوتي|معلقة صوتية|تسجيل صوتي|شرح صوتي|صوتي|تفريغ نصوص|ادخال بيانات|تصميم شعار|تصميم لوجو|هوية بصرية|مصمم جرافيك|تصميم جرافيك|جرافيك ديزاين|مونتاج|مونتير|تعديل فيديو|انميشن|انيميشن|رسوم متحركة|محاسبة|محاسب|تسويق الكتروني|تسويق رقمي|ادارة حسابات|ادارة صفحات|نشر محتوى|باحث|باحثة|مقابلات هاتفية|اجراء مقابلات|استبيان|استبيانات|محركات البحث|تحسين محركات البحث|سيو|تدريس|معلم|معلمة|منهج دراسي|شرح منهج)/i,
      label: 'arabic_non_technical',
    },
    // 6. Trainee & Course Placement Programmes (e.g. "Trainee Data Analyst", "Data Analyst Trainee")
    {
      pattern:
        /\b(?:trainee\s+(?:data\s+analyst|software|developer|engineer|programmer|qa|web|it|analyst)|(?:data\s+analyst|software|developer|engineer|programmer|qa|web|it)\s+trainee|placement\s+programme|training\s+programme|job\s+guarantee\s+programme)\b/i,
      label: 'trainee_placement',
    },
    // 7. Hospitality, Food Service & Trades
    {
      pattern: /\b(?:restaurant manager|hospitality|chef|formwork|poultry)\b/i,
      label: 'hospitality/trades',
    },
    // 8. Finance, Business Development & General Management
    {
      pattern: /\b(?:financial planning|business development|assistant manager)\b/i,
      label: 'finance/business',
    },
    // 9. Standalone or non-technical supervisor (excludes technical supervisors)
    {
      pattern:
        /^(?!.*\b(?:it|tech|technical|software|data|network|security|cloud|devops|qa|system|systems|engineering|engineer|developer|database|infrastructure|cyber|ai|ml)\b).*\bsupervisor\b/i,
      label: 'non_technical_supervisor',
    },
    // 10. Non-technical trades, services, media, finance & traditional engineering
    {
      pattern:
        /\b(?:driver|waiter|waitress|crane operator|food production|real estate|safety and health|media buyer|soft services|structural design|banking\s*&\s*investment|electrical engineer|architect engineer|videographer|video editor)\b/i,
      label: 'non_technical_roles',
    },
    // 11. Management, Product & Executive Roles (non-IC roles)
    {
      pattern:
        /\b(?:manager|product\s+lead|product\s+owner|program\s+lead|delivery\s+lead|scrum\s+master|head\s+of|director|vp|vice\s+president|chief\s+(?:executive|operating|financial|technology|product|marketing|people)\s+officer|ceo|coo|cfo|cpo|cto)\b|(?:مدير\s+(?:هندسة|تقني|برمجيات|منتج|مشروع|مشاريع|عمليات|فريق)|مديرة\s+(?:منتج|مشروع|مشاريع|عمليات))/i,
      label: 'management_executive',
    },
  ];

  /**
   * Normalizes Arabic text by removing diacritics/tashkeel, unifying alef, and removing separators.
   */
  public static normalizeArabic(text: string): string {
    return (
      text
        // Remove tashkeel / diacritics (fatha, damma, kasra, shadda, sukun, tanween)
        .replace(/[\u064B-\u065F\u0670]/g, '')
        // Unify alef forms (أ, إ, آ -> ا)
        .replace(/[أإآ]/g, 'ا')
        // Replace slashes, dashes, brackets with space (e.g. مُعلّق/ة -> معلق ة)
        .replace(/[\\/()_-]/g, ' ')
        .toLowerCase()
    );
  }

  /**
   * Evaluates a job title against explicit negative exclusion patterns.
   * If matched, flags the posting as non-technical for rejection.
   */
  public evaluate(title: string): ExclusionResult {
    if (!title || !title.trim()) {
      return { isExcluded: false };
    }

    const clean = title.trim();
    const normalized = NegativeExclusionMatcher.normalizeArabic(clean);

    for (const entry of NegativeExclusionMatcher.EXCLUSION_PATTERNS) {
      if (entry.pattern.test(clean) || entry.pattern.test(normalized)) {
        return {
          isExcluded: true,
          reason: `Matched negative pattern: ${entry.label}`,
          matchedPattern: entry.label,
        };
      }
    }

    return { isExcluded: false };
  }
}

export const negativeExclusionMatcher = new NegativeExclusionMatcher();
