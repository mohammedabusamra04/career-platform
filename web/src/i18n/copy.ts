export type UiLang = 'ar' | 'en';

export const SPEC_LABELS: Readonly<Record<string, { ar: string; en: string }>> = {
  BACKEND: { ar: 'باك إند (Backend)', en: 'Backend' },
  FRONTEND: { ar: 'فرونت إند (Frontend)', en: 'Frontend' },
  FULLSTACK: { ar: 'فول ستاك (Full-Stack)', en: 'Full-Stack' },
  MOBILE: { ar: 'موبايل (Mobile)', en: 'Mobile' },
  DEVOPS: { ar: 'ديف أوبس وسحابة (DevOps)', en: 'DevOps & Cloud' },
  UIUX: { ar: 'تصميم UI/UX', en: 'UI/UX Design' },
  DATA: { ar: 'البيانات والتحليل (Data)', en: 'Data & Analytics' },
  QA: { ar: 'اختبار الجودة (QA)', en: 'QA & Testing' },
  SECURITY: { ar: 'الأمن السيبراني (Security)', en: 'Cybersecurity' },
  AI_ENGINEER: { ar: 'الذكاء الاصطناعي (AI/ML)', en: 'AI / ML' },
};

export const MARKET_LABELS: Readonly<Record<string, { ar: string; en: string }>> = {
  '': { ar: 'كل الأسواق', en: 'All Markets' },
  ARAB_REMOTE: { ar: 'عن بُعد (السوق العربي)', en: 'Arab Remote' },
  GLOBAL_REMOTE: { ar: 'عن بُعد (دولي / عالمي)', en: 'Global Remote' },
  LOCAL: { ar: 'محلي (حسب الدولة)', en: 'Local (By Country)' },
};

export const EXPERIENCE_LABELS: Readonly<Record<string, { ar: string; en: string }>> = {
  ALL: { ar: 'كل المستويات', en: 'All Levels' },
  INTERN: { ar: 'تدريب (Intern)', en: 'Intern' },
  JUNIOR: { ar: 'مبتدئ (Junior)', en: 'Junior' },
  MID: { ar: 'متوسط (Mid)', en: 'Mid-Level' },
  SENIOR: { ar: 'خبير (Senior)', en: 'Senior' },
};

export const WORK_TYPE_LABELS: Readonly<Record<string, { ar: string; en: string }>> = {
  '': { ar: 'كل أنماط التعاقد', en: 'All Contract Types' },
  FULL_TIME: { ar: 'دوام كامل', en: 'Full-time' },
  PART_TIME: { ar: 'دوام جزئي', en: 'Part-time' },
  CONTRACT: { ar: 'عقد / مستقل', en: 'Contract' },
  INTERNSHIP: { ar: 'تدريب', en: 'Internship' },
};

export const COUNTRY_OPTIONS: ReadonlyArray<{ code: string; ar: string; en: string }> = [
  { code: 'EG', ar: 'مصر', en: 'Egypt' },
  { code: 'SA', ar: 'السعودية', en: 'Saudi Arabia' },
  { code: 'AE', ar: 'الإمارات', en: 'UAE' },
  { code: 'JO', ar: 'الأردن', en: 'Jordan' },
  { code: 'PS', ar: 'فلسطين', en: 'Palestine' },
  { code: 'QA', ar: 'قطر', en: 'Qatar' },
  { code: 'KW', ar: 'الكويت', en: 'Kuwait' },
  { code: 'LB', ar: 'لبنان', en: 'Lebanon' },
  { code: 'MA', ar: 'المغرب', en: 'Morocco' },
  { code: 'TN', ar: 'تونس', en: 'Tunisia' },
  { code: 'DE', ar: 'ألمانيا', en: 'Germany' },
  { code: 'GB', ar: 'بريطانيا', en: 'UK' },
  { code: 'US', ar: 'أمريكا', en: 'USA' },
];

export const UI_COPY = {
  ar: {
    brand: 'DeployMe',
    navJobs: 'الوظائف',
    navAbout: 'عن DeployMe',
    botCta: 'اشترك بالملخص المسائي',
    headline: 'كل فرص التقنية، بمكان واحد',
    subtitle:
      'تصفح فرص العمل عن بُعد والهجين وفي المقر عبر 10 تخصصات تقنية محدثة باستمرار، أو استلم ملخصك المفلتر كل مساء عبر Telegram.',
    eveningBadge: 'ملخص تيليجرام مخصص يصلك كل مساء بدون ضجيج',
    searchPlaceholder: 'ابحث بالمهارة أو المسمى (مثل: Node.js, PostgreSQL, React, بايثون...)',
    quickChipsLabel: 'تصفية سريعة:',
    specLabel: 'التخصص',
    allSpecs: 'كل التخصصات (10 مسارات)',
    marketLabel: 'نطاق العمل',
    countryLabel: 'الدولة',
    anyCountry: 'أي دولة',
    expLabel: 'الخبرة',
    workLabel: 'نوع التعاقد',
    windowLabel: 'تاريخ النشر',
    resetFilters: 'إعادة ضبط',
    resultsCount: (n: number) => `عرض ${n} فرصة مطابقة`,
    emptyTitle: 'لا توجد فرص مطابقة لبحثك حالياً',
    emptyHint: 'جرّب توسيع نافذة الوقت إلى 7 أيام أو تغيير التخصص أو البحث بكلمة أخرى.',
    apply: 'تقديم مباشر',
    preview: 'التفاصيل',
    close: 'إغلاق',
    reportBroken: 'إبلاغ عن رابط معطل',
    reportedOk: 'تم استلام بلاغك، شكراً لمساعدتك!',
    reportedDup: 'تم تسجيل بلاغك مسبقاً لهذا الرابط.',
    reportError: 'تعذر إرسال البلاغ حالياً.',
    sourceLabel: 'المصدر',
    postedLabel: 'نُشرت',
    scopeLabel: 'النطاق',
    salaryLabel: 'الراتب',
    prevPage: 'السابق',
    nextPage: 'التالي',
    tickerActive: 'فرصة نشطة',
    ticker24h: 'خلال 24 ساعة',
    tickerRemote: 'عن بُعد',
    tickerHybrid: 'هجين',
    tickerOnsite: 'في المقر',
    tickerTrending: 'الأكثر طلباً:',
    aboutTitle: 'عن DeployMe',
    aboutStory1:
      'بدأت DeployMe من حاجة شخصية لمتابعة سوق التقنية الحقيقي وتغيرات مهارات الذكاء الاصطناعي والبرمجة في مكان واحد، بدل التشتت بين عشرات المنصات واللوحات يومياً.',
    aboutStory2:
      'تجمع المنصة الفرص التقنية الموثقة (عن بُعد، هجين، وفي المقر) وتطابقها حسب التخصص والـ Stack ونطاق السوق، مع خيار الاشتراك في ملخص مسائي هادئ يصلك كل مساء عبر بوت تيليجرام دون تسجيل دخول.',
    contactTitle: 'تواصل مع المطور — محمد أبو سمرة',
    contactSubtitle: 'لأي استفسار أو اقتراح أو تعاون، يمكنك التواصل مباشرة عبر الحسابات التالية:',
    contactGithub: 'جيت هاب (GitHub)',
    contactTelegram: 'تيليجرام (Telegram)',
    contactEmail: 'البريد الإلكتروني (Email)',
    footerText: 'DeployMe — رادار الفرص التقنية كل مساء',
  },
  en: {
    brand: 'DeployMe',
    navJobs: 'Jobs',
    navAbout: 'About',
    botCta: 'Evening Digest Bot',
    headline: 'Every tech opportunity, in one place',
    subtitle:
      'Browse remote, hybrid, and on-site tech roles across 10 engineering tracks, or receive your filtered evening digest on Telegram.',
    eveningBadge: 'Tailored Telegram digest delivered every evening without noise',
    searchPlaceholder: 'Search by stack or role (e.g., Node.js, PostgreSQL, React, Python...)',
    quickChipsLabel: 'Quick stacks:',
    specLabel: 'Track',
    allSpecs: 'All 10 Tech Tracks',
    marketLabel: 'Market Scope',
    countryLabel: 'Country',
    anyCountry: 'Any Country',
    expLabel: 'Experience',
    workLabel: 'Contract Type',
    windowLabel: 'Posted Within',
    resetFilters: 'Reset',
    resultsCount: (n: number) => `Showing ${n} matching roles`,
    emptyTitle: 'No matching jobs found right now',
    emptyHint: 'Try widening the time window to 7d or clearing one of the active filters.',
    apply: 'Apply Direct',
    preview: 'Details',
    close: 'Close',
    reportBroken: 'Report broken link',
    reportedOk: 'Report submitted — thank you!',
    reportedDup: 'You already reported this link.',
    reportError: 'Unable to submit report right now.',
    sourceLabel: 'Source',
    postedLabel: 'Posted',
    scopeLabel: 'Scope',
    salaryLabel: 'Salary',
    prevPage: 'Previous',
    nextPage: 'Next',
    tickerActive: 'active roles',
    ticker24h: 'in last 24h',
    tickerRemote: 'Remote',
    tickerHybrid: 'Hybrid',
    tickerOnsite: 'On-site',
    tickerTrending: 'Trending:',
    aboutTitle: 'About DeployMe',
    aboutStory1:
      'DeployMe started from a personal motivation: tracking real engineering market demand and AI skill shifts in one clean place instead of jumping across scattered job boards every day.',
    aboutStory2:
      'The platform aggregates verified tech opportunities (remote, hybrid, and on-site), normalizes stacks across aliases, and pairs instant web browsing with a calm Telegram digest sent every evening — no login required.',
    contactTitle: 'Contact the Developer — Mohammed Abu Samra',
    contactSubtitle:
      'For questions, feedback, or collaboration, reach out directly via any of the platforms below:',
    contactGithub: 'GitHub',
    contactTelegram: 'Telegram',
    contactEmail: 'Email',
    footerText: 'DeployMe — Tech opportunities radar every evening',
  },
} as const;

const SPEC_LABEL_MAP = new Map<string, { ar: string; en: string }>(Object.entries(SPEC_LABELS));
const WORK_TYPE_LABEL_MAP = new Map<string, { ar: string; en: string }>(
  Object.entries(WORK_TYPE_LABELS),
);

export function getUiCopy(lang: UiLang) {
  return lang === 'en' ? UI_COPY.en : UI_COPY.ar;
}

export function getLocalizedText(pair: { ar: string; en: string }, lang: UiLang): string {
  return lang === 'en' ? pair.en : pair.ar;
}

export function getSpecLabel(spec: string, lang: UiLang): string {
  const pair = SPEC_LABEL_MAP.get(spec);
  return pair ? getLocalizedText(pair, lang) : spec;
}

export function getWorkTypeLabel(workType: string, lang: UiLang): string {
  const pair = WORK_TYPE_LABEL_MAP.get(workType);
  return pair ? getLocalizedText(pair, lang) : workType;
}
