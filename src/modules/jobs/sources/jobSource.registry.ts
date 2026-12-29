import type { JobSource, SourceDisplayName } from './core/jobSource.interface.js';
import { INVALID_COMPANY_PLACEHOLDERS } from '../sanitization/companySanitizer.js';
import logger from '../../../shared/utils/logger.js';

export class JobSourceRegistry {
  private static readonly metadataRegistry = new Map<string, SourceDisplayName>([
    ['linkedin', { ar: 'لينكدإن (LinkedIn)', en: 'LinkedIn' }],
    ['firecrawl_linkedin', { ar: 'لينكدإن (LinkedIn)', en: 'LinkedIn' }],
    ['tanqeeb', { ar: 'تنقيب (Tanqeeb)', en: 'Tanqeeb' }],
    ['mostaqel', { ar: 'مستقل (Mostaql)', en: 'Mostaql' }],
    ['mostaql', { ar: 'مستقل (Mostaql)', en: 'Mostaql' }],
    ['baeed', { ar: 'بعيد (Baeed)', en: 'Baeed' }],
    ['wuzzuf', { ar: 'وظف (Wuzzuf)', en: 'Wuzzuf' }],
    ['forasna', { ar: 'فرصنا (Forasna)', en: 'Forasna' }],
    ['bayt', { ar: 'بيت.كوم (Bayt)', en: 'Bayt' }],
    ['adzuna', { ar: 'Adzuna', en: 'Adzuna' }],
    ['jooble', { ar: 'Jooble', en: 'Jooble' }],
    ['arbeitnow', { ar: 'Arbeitnow', en: 'Arbeitnow' }],
    ['remotive', { ar: 'Remotive', en: 'Remotive' }],
    ['we_work_remotely', { ar: 'WeWorkRemotely', en: 'WeWorkRemotely' }],
    ['weworkremotely', { ar: 'WeWorkRemotely', en: 'WeWorkRemotely' }],
    ['naukrigulf', { ar: 'Naukrigulf', en: 'Naukrigulf' }],
    ['for9a', { ar: 'فرصة (For9a)', en: 'For9a' }],
    ['akhtaboot', { ar: 'أخطبوط (Akhtaboot)', en: 'Akhtaboot' }],
    ['gulftalent', { ar: 'جلف تالنت (GulfTalent)', en: 'GulfTalent' }],
    [
      'jobmatch_palestine',
      { ar: 'جوب ماتش فلسطين (JobMatch Palestine)', en: 'JobMatch Palestine' },
    ],
    ['greenhouse', { ar: 'جرين هاوس (Greenhouse)', en: 'Greenhouse' }],
    ['lever', { ar: 'ليفر (Lever)', en: 'Lever' }],
    ['ashby', { ar: 'أشبي (Ashby)', en: 'Ashby' }],
    ['himalayas', { ar: 'هيمالايز (Himalayas)', en: 'Himalayas' }],
    ['jobicy', { ar: 'جوبيسي (Jobicy)', en: 'Jobicy' }],
    ['remote_ok', { ar: 'ريموت أوك (Remote OK)', en: 'Remote OK' }],
    [
      'real_work_from_anywhere',
      { ar: 'ريال وورك فروم أني وير (Real Work From Anywhere)', en: 'Real Work From Anywhere' },
    ],
    ['four_day_week', { ar: 'فور داي ويك (4 Day Week)', en: '4 Day Week' }],
    ['working_nomads', { ar: 'ووركنج نومادز (Working Nomads)', en: 'Working Nomads' }],
    ['daily_remote', { ar: 'ديلي ريموت (DailyRemote)', en: 'DailyRemote' }],
    ['jobgether', { ar: 'جوبجيذر (Jobgether)', en: 'Jobgether' }],
    ['bright_gaza', { ar: 'برايت غزة (BrightGaza)', en: 'BrightGaza' }],
    ['ggateway', { ar: 'جي جيتواي (GGateway)', en: 'GGateway' }],
    ['tabby', { ar: 'تابي (Tabby Careers)', en: 'Tabby' }],
    ['yabnee', { ar: 'يبني (Yabnee)', en: 'Yabnee' }],
    ['workable', { ar: 'Workable (ووركابل)', en: 'Workable' }],
    ['teamtailor', { ar: 'تيم تايلور (Teamtailor ATS)', en: 'Teamtailor' }],
    ['recruitee', { ar: 'ريكروتي (Recruitee ATS)', en: 'Recruitee' }],
    ['breezy_hr', { ar: 'بريزي إتش آر (Breezy HR)', en: 'Breezy HR' }],
    ['smart_recruiters', { ar: 'سمارت ريكروترز (SmartRecruiters)', en: 'SmartRecruiters' }],
    ['remote_first_jobs', { ar: 'ريموت فيرست جوبز (Remote First Jobs)', en: 'Remote First Jobs' }],
    ['djinni', { ar: 'جيني (Djinni)', en: 'Djinni' }],
    ['unifonic', { ar: 'يونيفونيك (Unifonic)', en: 'Unifonic' }],
    ['remote_yeah', { ar: 'ريموت ياه (RemoteYeah)', en: 'RemoteYeah' }],
    ['only_frontend_jobs', { ar: 'أونلي فرونت إند (OnlyFrontendJobs)', en: 'OnlyFrontendJobs' }],
    ['remotely_scaled', { ar: 'ريموتلي سكيلد (Remotely Scaled)', en: 'Remotely Scaled' }],
    ['coding_job_board', { ar: 'كودينج جوب بورد (CodingJobBoard)', en: 'CodingJobBoard' }],
    ['jobspresso', { ar: 'جوبسبريسو (Jobspresso)', en: 'Jobspresso' }],
    ['remote_only', { ar: 'ريموت أونلي (RemoteOnly)', en: 'RemoteOnly' }],
    ['deel_careers', { ar: 'ديل (Deel Careers)', en: 'Deel Careers' }],
    ['dynamite_jobs', { ar: 'ديناميت جوبز (Dynamite Jobs)', en: 'Dynamite Jobs' }],
    ['opentrain_ai', { ar: 'أوبن ترين (OpenTrain AI)', en: 'OpenTrain AI' }],
    ['career_spotlight', { ar: 'ذا كارير سبوتلايت (Career Spotlight)', en: 'Career Spotlight' }],
    ['mawahebna', { ar: 'مواهبنا (Mawahebna)', en: 'Mawahebna' }],
    ['neptune_careers', { ar: 'نبتون كاريرز (Neptune Careers)', en: 'Neptune Careers' }],
    ['build_saudi', { ar: 'بيلد سعودي (BuildSaudi)', en: 'BuildSaudi' }],
    ['google_alerts', { ar: 'تنبيهات جوجل (Google Alerts)', en: 'Google Alerts' }],
    ['google_boolean', { ar: 'Google Boolean Search', en: 'Google Boolean Search' }],
  ]);

  /**
   * Registers a source instance and records its localized display metadata.
   */
  static registerSource(source: JobSource): void {
    if (source.displayName) {
      this.metadataRegistry.set(source.type.toLowerCase(), source.displayName);
    }
  }

  /**
   * Directly registers display metadata for a source type.
   */
  static registerMetadata(sourceType: string, displayName: SourceDisplayName): void {
    this.metadataRegistry.set(sourceType.toLowerCase(), displayName);
  }

  /**
   * Resolves the localized display name for any job source without hardcoded switch/if-else.
   * Completely open for extension: any new class simply declares its displayName.
   * Also verifies URL authenticity: if marked as linkedin but url is from a third-party aggregator
   * (e.g. career.io, greenhouse.io), it resolves the true platform domain rather than falsely claiming LinkedIn.
   */
  static formatSourceBadge(
    sourceType?: string | null,
    lang: 'ar' | 'en' = 'ar',
    jobUrl?: string | null,
  ): string {
    const isAr = lang === 'ar';
    if (!sourceType) {
      return isAr ? 'المنصة: تقديم مباشر' : 'Platform: Direct';
    }

    const key = sourceType.toLowerCase();

    // Verify authenticity for LinkedIn: if url is not a linkedin.com link, extract actual platform
    if (key === 'linkedin' && jobUrl) {
      try {
        const parsed = new URL(jobUrl);
        const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
        if (!host.includes('linkedin.com')) {
          const parts = host.split('.');
          const domainName = (parts.length >= 2 ? parts[parts.length - 2] : parts[0]).toLowerCase();
          const ignoredHosts = new Set([
            'onrender',
            'vercel',
            'netlify',
            'herokuapp',
            'railway',
            'pages',
            'localhost',
          ]);
          if (INVALID_COMPANY_PLACEHOLDERS.has(domainName) || ignoredHosts.has(domainName)) {
            return isAr ? 'المنصة: تقديم مباشر' : 'Platform: Direct';
          }
          const capitalized = domainName.charAt(0).toUpperCase() + domainName.slice(1);
          return isAr ? `المنصة: ${capitalized}` : `Platform: ${capitalized}`;
        }
      } catch (err: unknown) {
        logger.debug(
          `[JobSourceRegistry] Could not parse job URL: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      }
    }

    const meta = this.metadataRegistry.get(key);
    if (meta) {
      const name = isAr ? meta.ar : meta.en;
      return isAr ? `المنصة: ${name}` : `Platform: ${name}`;
    }

    // Dynamic fallback for any arbitrary new source: capitalize automatically
    const cleaned = sourceType.replace(/[_-]+/g, ' ');
    const formatted = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
    return isAr ? `المنصة: ${formatted}` : `Platform: ${formatted}`;
  }

  private readonly sources: JobSource[] = [];

  register(source: JobSource): void {
    this.sources.push(source);
    JobSourceRegistry.registerSource(source);
  }

  getSources(): JobSource[] {
    return [...this.sources];
  }
}
