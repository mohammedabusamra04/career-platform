import {
  SPECIALIZATION_ARABIC_NAMES,
  SPECIALIZATION_ENGLISH_NAMES,
} from '../../matching/scoreReason.builder.js';
import {
  escapeTelegramMarkdown,
  cleanAndEscapeTitle,
  sanitizeApplicationUrl,
  formatRemoteScope,
  formatExperienceLevel,
  formatMatchTone,
} from '../../notifications/telegram/digestCard.formatter.js';
import { JobSourceRegistry } from '../sources/jobSource.registry.js';
import type { JobExplorerResult } from './jobExplorer.types.js';

export const ARABIC_HEADER_TEMPLATES = [
  (count: number) => `🎯 **وجدنا ${count} وظيفة نشطة تناسب تخصصاتك!**`,
  (count: number) => `✨ **استكشف ${count} فرصة عمل واعدة متوافقة مع ملفك المهني:**`,
  (count: number) => `🚀 **أمامك ${count} فرصة متاحة حالياً تناسب مجالك وخبرتك:**`,
  (count: number) => `💼 **جمعنا لك ${count} وظيفة نشطة ومميزة تناسب طموحك:**`,
  (count: number) => `🌟 **إليك ${count} فرصة عمل مختارة ومطابقة لمعاييرك المهنية:**`,
];

export const ENGLISH_HEADER_TEMPLATES = [
  (count: number) => `🎯 **We found ${count} active jobs matching your preferences!**`,
  (count: number) => `✨ **Explore ${count} promising career opportunities tailored for you:**`,
  (count: number) => `🚀 **You have ${count} active openings ready to explore:**`,
  (count: number) =>
    `💼 **Handpicked ${count} active opportunities aligned with your career goals:**`,
  (count: number) => `🌟 **Here are ${count} selected opportunities matching your criteria:**`,
];

/**
 * Returns a varied header banner to keep the user experience dynamic and engaging.
 * Allows passing an optional templateIndex for deterministic testing.
 */
export function formatJobsHeader(
  count: number,
  lang: 'ar' | 'en' = 'ar',
  templateIndex?: number,
): string {
  if (count <= 0) {
    if (lang === 'en') {
      return '🔍 **No active jobs currently match your preferences**\n\nNew opportunities are collected continuously, check back soon or broaden your preferences in /settings!';
    }
    return '🔍 **لا توجد وظائف نشطة مطابقة لتفضيلاتك حالياً**\n\nيتم جمع فرص جديدة باستمرار، تفقد القائمة لاحقاً أو قم بتوسيع نطاق تفضيلاتك عبر /settings!';
  }

  const templates = lang === 'en' ? ENGLISH_HEADER_TEMPLATES : ARABIC_HEADER_TEMPLATES;
  const index =
    typeof templateIndex === 'number'
      ? Math.abs(templateIndex) % templates.length
      : Math.floor(Math.random() * templates.length);

  return templates[index](count);
}

/**
 * Formats candidate jobs for display in Telegram using varied header templates.
 */
export function formatJobsExplorerMessage(
  result: JobExplorerResult,
  options?: {
    language?: 'ar' | 'en';
    templateIndex?: number;
  },
): string {
  const lang = options?.language || 'ar';
  const header = formatJobsHeader(result.totalMatches, lang, options?.templateIndex);

  if (!result.hasMatches || result.jobs.length === 0) {
    return header;
  }

  const isArabic = lang === 'ar';
  const sortLabel =
    result.sort === 'LATEST'
      ? isArabic
        ? '⏱️ الأحدث نشراً'
        : '⏱️ Latest Published'
      : isArabic
        ? '🎯 الأكثر مطابقة'
        : '🎯 Best Match';

  const sortInfo = isArabic
    ? `📊 **الترتيب:** ${sortLabel} | **الصفحة:** ${result.currentPage}/${result.totalPages}\n────────────────────\n\n`
    : `📊 **Sorting:** ${sortLabel} | **Page:** ${result.currentPage}/${result.totalPages}\n────────────────────\n\n`;

  const jobCards = result.jobs
    .map((job, idx) => {
      const indexOnPage = idx + 1;
      const safeTitle = cleanAndEscapeTitle(job.title);
      const safeCompany = escapeTelegramMarkdown(job.company || 'Company');
      const targetUrl = sanitizeApplicationUrl(job.applicationUrl || job.url);

      const applyText = isArabic ? 'التقديم المباشر' : 'Direct Application';
      const titleLink = targetUrl ? `[${safeTitle}](${targetUrl})` : `*${safeTitle}*`;
      const directLinkLine = targetUrl ? `🔗 [${applyText}](${targetUrl})` : '';

      const locationPart = job.location || job.country || '';
      const safeLocation = escapeTelegramMarkdown(locationPart);
      const companyAndLocation = safeLocation
        ? `🏢 *${safeCompany}* | 📍 ${safeLocation}`
        : `🏢 *${safeCompany}*`;

      const remoteLine = formatRemoteScope(job.remoteScope, job.country, job.location, lang);
      const experienceLine = formatExperienceLevel(job.experienceLevel, lang);
      const matchToneLine = formatMatchTone(job.score ?? 70, lang, { plainArabic: true });
      const platformBadge = JobSourceRegistry.formatSourceBadge(
        job.source,
        lang,
        targetUrl || job.url,
      );
      const platformLine = `🌐 ${escapeTelegramMarkdown(platformBadge)}`;

      const specMap = isArabic ? SPECIALIZATION_ARABIC_NAMES : SPECIALIZATION_ENGLISH_NAMES;
      const specLabel = job.primarySpecialization
        ? specMap[job.primarySpecialization] || job.primarySpecialization
        : '';
      const specLine = specLabel ? `🎯 ${escapeTelegramMarkdown(specLabel)}` : '';

      const lines = [
        `*${indexOnPage}.* 💼 ${titleLink}`,
        companyAndLocation,
        platformLine,
        remoteLine,
        ...(specLine ? [specLine] : []),
        experienceLine,
        matchToneLine,
      ];

      if (directLinkLine) {
        lines.push(directLinkLine);
      }

      return lines.join('\n');
    })
    .join('\n\n────────────────────\n\n');

  const disclaimer = isArabic
    ? '💡 *تنبيه:* الروابط أعلاه تنقلك مباشرة إلى موقع التقديم الرسمي. البوت لا يقدّم على الوظائف بالنيابة عنك.'
    : '💡 *Notice:* The links above take you directly to official job listings. The bot does not apply on your behalf.';

  return `${header}\n\n${sortInfo}${jobCards}\n\n────────────────────\n${disclaimer}`;
}
