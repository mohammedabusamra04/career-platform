export type UiLang = 'ar' | 'en';

export const SPEC_LABELS: Readonly<Record<string, { ar: string; en: string }>> = {
  BACKEND: { ar: 'Backend', en: 'Backend' },
  FRONTEND: { ar: 'Frontend', en: 'Frontend' },
  FULLSTACK: { ar: 'Full-Stack', en: 'Full-Stack' },
  MOBILE: { ar: 'Mobile', en: 'Mobile' },
  DEVOPS: { ar: 'DevOps', en: 'DevOps' },
  UIUX: { ar: 'UI/UX', en: 'UI/UX' },
  DATA: { ar: 'Data', en: 'Data' },
  QA: { ar: 'QA', en: 'QA' },
  SECURITY: { ar: 'Security', en: 'Security' },
  AI_ENGINEER: { ar: 'AI/ML', en: 'AI/ML' },
};

export const MARKET_LABELS: Readonly<Record<string, { ar: string; en: string }>> = {
  '': { ar: 'الكل', en: 'All' },
  ARAB_REMOTE: { ar: 'عن بُعد (عربي)', en: 'Arab Remote' },
  GLOBAL_REMOTE: { ar: 'عن بُعد (عالمي)', en: 'Global Remote' },
  LOCAL: { ar: 'محلي', en: 'Local' },
};

export const EXPERIENCE_LABELS: Readonly<Record<string, { ar: string; en: string }>> = {
  ALL: { ar: 'كل المستويات', en: 'All Levels' },
  INTERN: { ar: 'Intern', en: 'Intern' },
  JUNIOR: { ar: 'Junior', en: 'Junior' },
  MID: { ar: 'Mid', en: 'Mid' },
  SENIOR: { ar: 'Senior', en: 'Senior' },
};

export const WORK_TYPE_LABELS: Readonly<Record<string, { ar: string; en: string }>> = {
  '': { ar: 'الكل', en: 'All' },
  FULL_TIME: { ar: 'دوام كامل', en: 'Full-time' },
  PART_TIME: { ar: 'دوام جزئي', en: 'Part-time' },
  CONTRACT: { ar: 'فريلانس / عقد', en: 'Freelance / Contract' },
  INTERNSHIP: { ar: 'تدريب', en: 'Internship' },
};

export const WINDOW_LABELS: Readonly<
  Record<'30d' | '7d' | '3d' | '24h', { ar: string; en: string }>
> = {
  '30d': { ar: 'آخر 30 يوم', en: 'Last 30 days' },
  '7d': { ar: 'الكل (آخر 7 أيام)', en: 'All (Last 7 days)' },
  '3d': { ar: 'آخر 3 أيام', en: 'Last 3 days' },
  '24h': { ar: 'آخر 24 ساعة', en: 'Last 24 hours' },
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
    botCta: 'بوت Telegram',
    headlineLead: 'بدك تعرف شو مطلوب في مجالك هاليومين؟',
    headlineAccent: 'تصفح أحدث الفرص على رواق',
    subtitle:
      'تصفح وظائف البرمجة والتقنية عبر كل أنماط العمل بمكان واحد، أو استلم الفرص اللي تناسبك كل مساء على Telegram.',
    eveningBadge: 'ملخص Telegram يومي يجمع لك المهم فقط كل مساء',
    searchPlaceholder: 'ابحث بالمهارة أو المسمى (مثل: Node.js, PostgreSQL, React, Python...)',
    clearSearch: 'مسح البحث',
    quickChipsLabel: 'تصفية سريعة:',
    specLabel: 'التخصص',
    allSpecs: 'كل التخصصات',
    frameworkLabel: 'المهارة / الأداة',
    allFrameworks: 'كل التقنيات',
    marketLabel: 'نظام العمل',
    activeMarketLabel: 'السوق المعروض:',
    activeMarketDefault: 'الشرق الأوسط + العمل عن بُعد عالمياً',
    countryLabel: 'الدولة',
    anyCountry: 'أي دولة',
    expLabel: 'الخبرة',
    workLabel: 'نوع الدوام',
    windowLabel: 'تاريخ النشر',
    sortLabel: 'الترتيب',
    sortLatest: 'الأحدث نزولاً',
    sortBestMatch: 'الأنسب لمهاراتك',
    sortBestMatchNeedsQuery:
      'أدخل كلمة بحث أو تقنية لتفعيل الترتيب حسب التطابق؛ يتم العرض الآن حسب الأحدث.',
    locationNotSpecified: 'غير محدد',
    resetFilters: 'إعادة ضبط',
    activeFiltersLabel: 'الفلاتر المفعّلة:',
    resultsCount: (n: number) => `عرض ${n} فرصة مطابقة`,
    loadingResults: 'جاري تحديث النتائج...',
    pageCounter: (page: number, totalPages: number) => `صفحة ${page} من ${totalPages}`,
    emptyTitle: 'لا توجد فرص مطابقة لبحثك حالياً',
    emptyHint: 'جرّب توسيع تاريخ النشر إلى 30 يوم أو تغيير التخصص أو البحث بكلمة أخرى.',
    apply: 'تقديم مباشر',
    preview: 'التفاصيل',
    close: 'إغلاق',
    reportBroken: 'إبلاغ عن رابط معطل',
    reportedOk: 'تم استلام بلاغك، شكراً لمساعدتك!',
    reportedDup: 'تم تسجيل بلاغك مسبقاً لهذا الرابط.',
    reportError: 'تعذر إرسال البلاغ حالياً.',
    sourceLabel: 'المصدر',
    postedLabel: 'نُشرت',
    addedLabel: 'أُضيفت',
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
    aboutTitle: 'عن',
    aboutSummary:
      'أنا محمد أبو سمرة، مهندس برمجيات. عملت DeployMe لأن الواحد صار يتشتت بين مواقع توظيف كثيرة، والمهارات المطلوبة في السوق بتتغير كل يوم فمش سهل تلاحق شو المطلوب فعلياً. الفكرة بسيطة: مكان واحد يجمع فرص التقنية الموثوقة بكل أنماط العمل، مع بحث واضح بالتقنيات وملخص يوصلك كل مساء على Telegram بدون تسجيل دخول.',
    aboutHighlights: [
      {
        title: 'المهم بس:',
        text: 'تخصصك والمهارات اللي بتهمك، بدون تسجيل دخول.',
      },
      // Note: Restore stronger "verified links / no broken or duplicate links" wording only after #317 (link liveness) and #314 (dedupe) are merged.
      {
        title: 'روابط مباشرة:',
        text: 'فرص متجددة يومياً بروابط تقديم مباشرة مع إتاحة الإبلاغ عن أي رابط معطل.',
      },
      {
        title: 'على راحتك:',
        text: 'تصفحه على الويب وقت ما بدك، أو استلم ملخص هادي كل مساء على Telegram.',
      },
    ],
    contactTitle: 'للتواصل',
    contactSubtitle: 'يسعدني تواصلك لأي استفسار أو تعاون عبر:',
    contactGithub: 'GitHub',
    contactTelegram: 'Telegram',
    contactWhatsapp: 'WhatsApp',
    contactEmail: 'Email',
    footerText: 'DeployMe — رادار الفرص التقنية كل مساء',
  },
  en: {
    brand: 'DeployMe',
    navJobs: 'Jobs',
    navAbout: 'About',
    botCta: 'Telegram Bot',
    headlineLead: 'Want to see what your field is hiring for right now?',
    headlineAccent: 'Browse the latest roles calmly',
    subtitle:
      'Browse software and tech roles across all work modes in one place, or receive matching opportunities every evening on Telegram.',
    eveningBadge: 'Daily Telegram digest with only what matters every evening',
    searchPlaceholder: 'Search by stack or role (e.g., Node.js, PostgreSQL, React, Python...)',
    clearSearch: 'Clear search',
    quickChipsLabel: 'Quick stacks:',
    specLabel: 'Specialization',
    allSpecs: 'All Specializations',
    frameworkLabel: 'Skill / Tool',
    allFrameworks: 'All Technologies',
    marketLabel: 'Work Mode',
    activeMarketLabel: 'Showing market:',
    activeMarketDefault: 'MENA + Worldwide Remote',
    countryLabel: 'Country',
    anyCountry: 'Any Country',
    expLabel: 'Experience',
    workLabel: 'Job Type',
    windowLabel: 'Posted Within',
    sortLabel: 'Sort by',
    sortLatest: 'Latest first',
    sortBestMatch: 'Best match',
    sortBestMatchNeedsQuery: 'Enter a search query or stack for best match — showing latest first.',
    locationNotSpecified: 'Not specified',
    resetFilters: 'Reset',
    activeFiltersLabel: 'Active filters:',
    resultsCount: (n: number) => `Showing ${n} matching roles`,
    loadingResults: 'Updating results...',
    pageCounter: (page: number, totalPages: number) => `Page ${page} of ${totalPages}`,
    emptyTitle: 'No matching jobs found right now',
    emptyHint: 'Try widening the time window to 30 days or clearing one of the active filters.',
    apply: 'Apply Direct',
    preview: 'Details',
    close: 'Close',
    reportBroken: 'Report broken link',
    reportedOk: 'Report submitted — thank you!',
    reportedDup: 'You already reported this link.',
    reportError: 'Unable to submit report right now.',
    sourceLabel: 'Source',
    postedLabel: 'Posted',
    addedLabel: 'Added',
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
    aboutTitle: 'About',
    aboutSummary:
      "I'm Mohammed Abu Samra, a software engineer. I built DeployMe because searching across so many job boards gets scattered fast, and the skills the market asks for keep changing every day. The idea is simple: one place for verified tech roles across all work modes, with clear stack search and a calm evening digest on Telegram, no login required.",
    aboutHighlights: [
      {
        title: 'Only what matters:',
        text: 'Your specialization and the skills you care about, no login required.',
      },
      // Note: Restore stronger "Verified links: no broken or duplicate links" wording only after #317 (link liveness) and #314 (dedupe) are merged.
      {
        title: 'Direct apply links:',
        text: 'Fresh listings updated regularly with direct application links and community broken-link reporting.',
      },
      {
        title: 'At your pace:',
        text: 'Browse on the web whenever you want, or receive a calm evening digest on Telegram.',
      },
    ],
    contactTitle: 'Contact',
    contactSubtitle: 'Feel free to reach out for questions or collaboration:',
    contactGithub: 'GitHub',
    contactTelegram: 'Telegram',
    contactWhatsapp: 'WhatsApp',
    contactEmail: 'Email',
    footerText: 'DeployMe — Tech opportunities radar every evening',
  },
} as const;

const SPEC_LABEL_MAP = new Map<string, { ar: string; en: string }>(Object.entries(SPEC_LABELS));
const MARKET_LABEL_MAP = new Map<string, { ar: string; en: string }>(Object.entries(MARKET_LABELS));
const EXPERIENCE_LABEL_MAP = new Map<string, { ar: string; en: string }>(
  Object.entries(EXPERIENCE_LABELS),
);
const WORK_TYPE_LABEL_MAP = new Map<string, { ar: string; en: string }>(
  Object.entries(WORK_TYPE_LABELS),
);
const WINDOW_LABEL_MAP = new Map<string, { ar: string; en: string }>(Object.entries(WINDOW_LABELS));

export function getUiCopy(lang: UiLang) {
  return lang === 'en' ? UI_COPY.en : UI_COPY.ar;
}

export function getLocalizedText(pair: { ar: string; en: string }, lang: UiLang): string {
  return lang === 'en' ? pair.en : pair.ar;
}

export function getSpecLabel(spec: string | null | undefined, lang: UiLang): string {
  if (!spec) {
    return '';
  }
  const pair = SPEC_LABEL_MAP.get(spec);
  return pair ? getLocalizedText(pair, lang) : spec;
}

export function getMarketLabel(market: string, lang: UiLang): string {
  const pair = MARKET_LABEL_MAP.get(market);
  return pair ? getLocalizedText(pair, lang) : market;
}

export function getExperienceLabel(exp: string, lang: UiLang): string {
  const pair = EXPERIENCE_LABEL_MAP.get(exp);
  return pair ? getLocalizedText(pair, lang) : exp;
}

export function getWorkTypeLabel(workType: string, lang: UiLang): string {
  const pair = WORK_TYPE_LABEL_MAP.get(workType);
  return pair ? getLocalizedText(pair, lang) : workType;
}

export function getWindowLabel(win: string, lang: UiLang): string {
  const pair = WINDOW_LABEL_MAP.get(win);
  return pair ? getLocalizedText(pair, lang) : win;
}

const SOURCE_LABEL_MAP = new Map<string, { ar: string; en: string }>([
  ['google_boolean', { ar: 'محرك البحث (ATS)', en: 'Direct ATS Search' }],
  ['we_work_remotely', { ar: 'We Work Remotely', en: 'We Work Remotely' }],
  ['weworkremotely', { ar: 'We Work Remotely', en: 'We Work Remotely' }],
  ['remote_ok', { ar: 'RemoteOK', en: 'RemoteOK' }],
  ['remoteok', { ar: 'RemoteOK', en: 'RemoteOK' }],
  ['real_work_from_anywhere', { ar: 'Work From Anywhere', en: 'Work From Anywhere' }],
  ['four_day_week', { ar: '4 Day Week', en: '4 Day Week' }],
  ['working_nomads', { ar: 'Working Nomads', en: 'Working Nomads' }],
  ['daily_remote', { ar: 'DailyRemote', en: 'DailyRemote' }],
  ['remote_first_jobs', { ar: 'RemoteFirstJobs', en: 'RemoteFirstJobs' }],
  ['remote_yeah', { ar: 'RemoteYeah', en: 'RemoteYeah' }],
  ['bright_gaza', { ar: 'BrightGaza', en: 'BrightGaza' }],
  ['jobmatch_palestine', { ar: 'JobMatch Palestine', en: 'JobMatch Palestine' }],
  ['ggateway', { ar: 'GGateway', en: 'GGateway' }],
  ['firecrawl_linkedin', { ar: 'LinkedIn', en: 'LinkedIn' }],
  ['linkedin', { ar: 'LinkedIn', en: 'LinkedIn' }],
  ['wuzzuf', { ar: 'Wuzzuf', en: 'Wuzzuf' }],
  ['forasna', { ar: 'Forasna', en: 'Forasna' }],
  ['baeed', { ar: 'Baeed', en: 'Baeed' }],
  ['mostaql', { ar: 'Mostaql', en: 'Mostaql' }],
  ['mostaqel', { ar: 'Mostaql', en: 'Mostaql' }],
  ['bayt', { ar: 'Bayt', en: 'Bayt' }],
  ['tanqeeb', { ar: 'Tanqeeb', en: 'Tanqeeb' }],
  ['naukrigulf', { ar: 'Naukrigulf', en: 'Naukrigulf' }],
  ['akhtaboot', { ar: 'Akhtaboot', en: 'Akhtaboot' }],
  ['gulftalent', { ar: 'GulfTalent', en: 'GulfTalent' }],
  ['for9a', { ar: 'For9a', en: 'For9a' }],
  ['remotive', { ar: 'Remotive', en: 'Remotive' }],
  ['arbeitnow', { ar: 'Arbeitnow', en: 'Arbeitnow' }],
  ['himalayas', { ar: 'Himalayas', en: 'Himalayas' }],
  ['jobicy', { ar: 'Jobicy', en: 'Jobicy' }],
  ['djinni', { ar: 'Djinni', en: 'Djinni' }],
  ['adzuna', { ar: 'Adzuna', en: 'Adzuna' }],
  ['jooble', { ar: 'Jooble', en: 'Jooble' }],
  ['jobgether', { ar: 'Jobgether', en: 'Jobgether' }],
  ['greenhouse', { ar: 'Greenhouse', en: 'Greenhouse' }],
  ['lever', { ar: 'Lever', en: 'Lever' }],
  ['ashby', { ar: 'Ashby', en: 'Ashby' }],
  ['workable', { ar: 'Workable', en: 'Workable' }],
  ['teamtailor', { ar: 'Teamtailor', en: 'Teamtailor' }],
  ['recruitee', { ar: 'Recruitee', en: 'Recruitee' }],
  ['breezy_hr', { ar: 'Breezy HR', en: 'Breezy HR' }],
  ['smart_recruiters', { ar: 'SmartRecruiters', en: 'SmartRecruiters' }],
  ['only_frontend_jobs', { ar: 'OnlyFrontendJobs', en: 'OnlyFrontendJobs' }],
  ['remotely_scaled', { ar: 'Remotely Scaled', en: 'Remotely Scaled' }],
  ['coding_job_board', { ar: 'CodingJobBoard', en: 'CodingJobBoard' }],
  ['jobspresso', { ar: 'Jobspresso', en: 'Jobspresso' }],
  ['remote_only', { ar: 'RemoteOnly', en: 'RemoteOnly' }],
  ['deel_careers', { ar: 'Deel Careers', en: 'Deel Careers' }],
  ['dynamite_jobs', { ar: 'Dynamite Jobs', en: 'Dynamite Jobs' }],
  ['opentrain_ai', { ar: 'OpenTrain AI', en: 'OpenTrain AI' }],
  ['career_spotlight', { ar: 'Career Spotlight', en: 'Career Spotlight' }],
  ['mawahebna', { ar: 'Mawahebna', en: 'Mawahebna' }],
  ['neptune_careers', { ar: 'Neptune Careers', en: 'Neptune Careers' }],
  ['build_saudi', { ar: 'BuildSaudi', en: 'BuildSaudi' }],
  ['unifonic', { ar: 'Unifonic', en: 'Unifonic' }],
  ['tabby', { ar: 'Tabby', en: 'Tabby' }],
  ['yabnee', { ar: 'Yabnee', en: 'Yabnee' }],
]);

export function formatSourceLabel(rawSource: string, lang: UiLang): string {
  const key = rawSource.trim().toLowerCase();
  if (!key) {
    return lang === 'ar' ? 'مصدر مباشر' : 'Direct Source';
  }
  const known = SOURCE_LABEL_MAP.get(key);
  if (known) {
    return getLocalizedText(known, lang);
  }
  return key
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function formatScopeLabel(
  rawScope: string,
  location: string | null | undefined,
  country: string | null | undefined,
  lang: UiLang,
): string | null {
  const norm = rawScope.trim().toUpperCase();
  const displayLoc = (location || country || '').trim();
  const hasRemoteHint =
    /\bremote\b/i.test(displayLoc) ||
    displayLoc.includes('عن بعد') ||
    displayLoc.includes('عن بُعد');

  if (norm === 'WORLDWIDE') {
    return lang === 'ar' ? 'عن بُعد (عالمي)' : 'Remote (Worldwide)';
  }
  if (norm === 'REGION') {
    if (lang === 'ar') {
      return displayLoc ? `عن بُعد إقليمياً (${displayLoc})` : 'عن بُعد إقليمياً';
    }
    return displayLoc ? `Regional Remote (${displayLoc})` : 'Regional Remote';
  }
  if (norm === 'COUNTRY') {
    if (lang === 'ar') {
      return displayLoc ? `محلي (${displayLoc})` : 'عمل محلي';
    }
    return displayLoc ? `Local (${displayLoc})` : 'Local';
  }
  if ((norm === 'UNKNOWN' || !norm) && hasRemoteHint) {
    return lang === 'ar' ? 'عن بُعد (Remote)' : 'Remote';
  }

  return null;
}
