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
    botCta: 'بوت تيليجرام',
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
    aboutIntroTitle: 'القصة والمشكلة',
    aboutStory1:
      'أنا محمد أبو سمرة، مهندس برمجيات. بدأت مشروع DeployMe من حاجة شخصية لمتابعة سوق التقنية الحقيقي وتغيرات مهارات البرمجة والذكاء الاصطناعي؛ فالمشكلة كانت التشتت اليومي بين عشرات منصات التوظيف، وتكرار الإعلانات، وتسلل وظائف غير تقنية أو غير واضحة النطاق، مما يضيع وقت المطور قبل أن يجد الفرص المناسبة لتخصصه وخبراته.',
    aboutSolutionTitle: 'الحل في DeployMe',
    aboutStory2:
      'بنيت DeployMe لتجمع الفرص التقنية الموثقة (عن بُعد، هجين، وفي المقر) بمكان واحد عبر 10 مسارات تقنية، مع تصفية صارمة للإعلانات غير البرمجية، وتوحيد مسميات التقنيات والـ Stack للبحث الدقيق، وإتاحة الاشتراك في ملخص مسائي هادئ يصلك كل مساء عبر بوت تيليجرام دون الحاجة لتسجيل دخول.',
    contactTitle: 'للتواصل',
    contactSubtitle: 'لأي استفسار، ملاحظة، أو تعاون تقني يسعدني تواصلك عبر:',
    contactGithub: 'جيت هاب (GitHub)',
    contactTelegram: 'تيليجرام (Telegram)',
    contactWhatsapp: 'واتساب (WhatsApp)',
    contactEmail: 'البريد الإلكتروني (Email)',
    footerText: 'DeployMe — رادار الفرص التقنية كل مساء',
  },
  en: {
    brand: 'DeployMe',
    navJobs: 'Jobs',
    navAbout: 'About',
    botCta: 'Telegram Bot',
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
    aboutIntroTitle: 'Background & Problem',
    aboutStory1:
      "I'm Mohammed Abu Samra, a Software Engineer. I started DeployMe out of a personal need to follow real tech market demand and shifts in engineering and AI skills. The problem was daily fragmentation across dozens of job boards, duplicate posts, and noisy non-technical listings that waste time before finding roles that truly fit your stack and market scope.",
    aboutSolutionTitle: 'The Solution',
    aboutStory2:
      'I built DeployMe to aggregate verified tech opportunities (remote, hybrid, and on-site) across 10 engineering tracks in one place — with strict non-tech filtering, unified stack-alias search, and an optional calm Telegram digest delivered every evening without requiring sign-up.',
    contactTitle: 'Contact',
    contactSubtitle: 'For questions, feedback, or technical collaboration, feel free to reach out:',
    contactGithub: 'GitHub',
    contactTelegram: 'Telegram',
    contactWhatsapp: 'WhatsApp',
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
  ['baeed', { ar: 'بعيد (Baeed)', en: 'Baeed' }],
  ['mostaql', { ar: 'مستقل (Mostaql)', en: 'Mostaql' }],
  ['mostaqel', { ar: 'مستقل (Mostaql)', en: 'Mostaql' }],
  ['bayt', { ar: 'Bayt', en: 'Bayt' }],
  ['tanqeeb', { ar: 'Tanqeeb', en: 'Tanqeeb' }],
  ['naukrigulf', { ar: 'Naukrigulf', en: 'Naukrigulf' }],
  ['akhtaboot', { ar: 'Akhtaboot', en: 'Akhtaboot' }],
  ['gulftalent', { ar: 'GulfTalent', en: 'GulfTalent' }],
  ['for9a', { ar: 'فرصة (For9a)', en: 'For9a' }],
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
