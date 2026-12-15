import * as cheerio from 'cheerio';
import ms from 'ms';

import type { Job, JobSearchQuery } from '../../job.types.js';
import { JobSourceType } from '../../job.types.js';
import { BaseJobSource } from '../core/base.source.js';
import { negativeExclusionMatcher } from '../../classifier/negativeExclusion.matcher.js';
import {
  DEFAULT_MAX_JOBS_PER_SOURCE,
  DEFAULT_MAX_PAGES_PER_QUERY,
  collectPaginatedItems,
  extractHtmlListingDate,
  fetchHtmlPage,
  isListingOlderThan,
  type PageParseResult,
} from '../core/paginatedSourceCollector.js';
import { enrichMostaqlCandidates, type MostaqlCandidateProject } from './mostaqlProjectEnricher.js';

/**
 * Scrapes Mostaql freelance projects across paginated pages and all 10 specializations.
 * Enforces category scoping, non-technical exclusion, closed project filtering,
 * 48-hour early stop, and concurrency-bounded page enrichment.
 */
export class MostaqlJobSource extends BaseJobSource {
  public readonly type = JobSourceType.MOSTAQEL;
  public readonly displayName = { ar: 'مستقل (Mostaql)', en: 'Mostaql' };

  async fetchJobs(query?: JobSearchQuery): Promise<Job[]> {
    const candidates = await collectPaginatedItems<MostaqlCandidateProject>({
      query,
      maxJobs: DEFAULT_MAX_JOBS_PER_SOURCE,
      maxPages: DEFAULT_MAX_PAGES_PER_QUERY,
      fetchPage: (searchQuery, page) => {
        const baseUrl = this.buildSearchUrl(searchQuery);
        const url = page > 1 ? `${baseUrl}&page=${page}` : baseUrl;
        return fetchHtmlPage('MostaqlJobSource', url, this.defaultHeaders, ms('4.5s'));
      },
      parsePage: (html, _searchQuery, context) => this.parseCandidatesPage(html, context),
    });

    if (candidates.length === 0) {
      return [];
    }

    return enrichMostaqlCandidates(candidates, this.defaultHeaders);
  }

  /**
   * Scopes Mostaql category and keyword based on search query.
   */
  public buildSearchUrl(query?: JobSearchQuery): string {
    const isAiMl =
      Boolean(query?.jobTitle) &&
      /\b(?:ai|ml|machine\s*learning|deep\s*learning|nlp|llm|gpt|chatbot)\b|ذكاء\s*اصطناعي|تعلم\s*الآلة|تعلم\s*عميق|شات\s*بوت/i.test(
        query!.jobTitle,
      );
    const isUiUx =
      Boolean(query?.jobTitle) &&
      /\b(?:ui|ux|ui\/ux|design|figma)\b|تصميم|واجهات/i.test(query!.jobTitle);
    const category = isAiMl ? 'ai-machine-learning' : isUiUx ? 'design' : 'development';
    const keyword = query?.jobTitle?.trim() || '';

    const params = new URLSearchParams();
    params.set('category', category);

    if (keyword && !/^(?:برمجة|تطوير|developer|software|ذكاء اصطناعي)$/i.test(keyword)) {
      params.set('keyword', keyword);
    }

    return `https://mostaql.com/projects?${params.toString()}`;
  }

  private parseCandidatesPage(
    html: string,
    context: { maxAgeMs: number; now: Date },
  ): PageParseResult<MostaqlCandidateProject> {
    const $ = cheerio.load(html);
    const items: MostaqlCandidateProject[] = [];
    const seenUrls = new Set<string>();
    let reachedStaleCutoff = false;

    const pushCandidate = (
      title: string,
      rawHref: string | undefined,
      container: ReturnType<ReturnType<typeof cheerio.load>>,
    ): boolean => {
      const explicitDate = container.length
        ? extractHtmlListingDate($, container.get(0)!, context.now)
        : null;
      if (isListingOlderThan(explicitDate, context.maxAgeMs, context.now)) {
        reachedStaleCutoff = true;
        return false;
      }

      if (!title || !rawHref) return true;

      const link = rawHref.startsWith('http') ? rawHref : `https://mostaql.com${rawHref}`;
      const cleanUrl = link.split('?')[0];
      if (seenUrls.has(cleanUrl)) return true;

      if (negativeExclusionMatcher.evaluate(title).isExcluded) return true;

      const cardStatus = container
        .find('.project__status, .badge, .status, .label, .project-meta .status')
        .text()
        .trim();
      if (/مغلق|مكتمل|قيد التنفيذ|ملغي|منتهي/i.test(cardStatus)) return true;

      const briefDescription =
        container
          .find('.project-brief, .project__brief, .o-card__description, .card--desc, p')
          .first()
          .text()
          .trim()
          .slice(0, 400) || title;

      seenUrls.add(cleanUrl);
      items.push({
        title,
        url: cleanUrl,
        briefDescription,
        publishedAt: explicitDate ?? context.now,
      });
      return true;
    };

    for (const el of $('.project-card, .project-row, li.media, tr.project-row').toArray()) {
      const titleEl = $(el)
        .find('h2 a, .project-title a, a.o-card__title, h2.card--title a, a[href*="/project/"]')
        .first();
      if (!pushCandidate(titleEl.text().trim(), titleEl.attr('href'), $(el))) {
        break;
      }
    }

    if (items.length === 0 && !reachedStaleCutoff) {
      for (const el of $('a[href*="/project/"]').toArray()) {
        const href = $(el).attr('href') || '';
        if (!/\/project\/\d+/.test(href)) continue;
        const title = $(el).text().trim();
        if (title.length < 6) continue;
        const container = $(el).closest('tr, li, article, div');
        if (!pushCandidate(title, href, container)) {
          break;
        }
      }
    }

    return { items, reachedStaleCutoff };
  }
}
