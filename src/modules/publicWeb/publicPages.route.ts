import { Router, type NextFunction, type Request, type Response } from 'express';
import { buildJobPostingJsonLd } from './jobPostingJsonLd.js';
import { buildJobPath } from './jobSlug.js';
import type { PublicJobsService } from './publicJobs.service.js';
import { DEFAULT_PUBLIC_BASE_URL, type PublicHtmlRenderer } from './publicHtml.renderer.js';

export interface PublicPagesRouterDeps {
  publicJobsService: PublicJobsService;
  htmlRenderer: PublicHtmlRenderer;
  baseUrl?: string;
  cacheTtlMs?: number;
}

interface CacheEntry<T> {
  value: T;
  expiresAtMs: number;
}

const DEFAULT_PAGE_CACHE_TTL_MS = 5 * 60 * 1000;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sendHtmlOrFallback(res: Response, render: () => string, hasTemplate: boolean): void {
  if (!hasTemplate) {
    res.success({ message: 'AI Career Platform API is running' });
    return;
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.status(200).send(render());
}

export function createPublicPagesRouter(deps: PublicPagesRouterDeps): Router {
  const router = Router();
  const baseUrl = (deps.baseUrl ?? DEFAULT_PUBLIC_BASE_URL).replace(/\/+$/, '');
  const ttlMs = deps.cacheTtlMs ?? DEFAULT_PAGE_CACHE_TTL_MS;
  const htmlCache = new Map<string, CacheEntry<string>>();
  let sitemapCache: CacheEntry<string> | null = null;

  router.get('/', (_req: Request, res: Response) => {
    sendHtmlOrFallback(
      res,
      () => deps.htmlRenderer.renderHomeHtml(),
      deps.htmlRenderer.hasTemplate(),
    );
  });

  router.get('/about', (_req: Request, res: Response) => {
    sendHtmlOrFallback(
      res,
      () => deps.htmlRenderer.renderAboutHtml(),
      deps.htmlRenderer.hasTemplate(),
    );
  });

  router.get('/sitemap.xml', (req: Request, res: Response, next: NextFunction) => {
    void (async () => {
      const nowMs = Date.now();
      if (sitemapCache && sitemapCache.expiresAtMs > nowMs) {
        res.setHeader('Content-Type', 'application/xml; charset=utf-8');
        res.status(200).send(sitemapCache.value);
        return;
      }

      const entries = await deps.publicJobsService.getActiveSitemapEntries();
      const urls: string[] = [
        `<url><loc>${escapeXml(`${baseUrl}/`)}</loc><changefreq>hourly</changefreq><priority>1.0</priority></url>`,
        `<url><loc>${escapeXml(`${baseUrl}/about`)}</loc><changefreq>weekly</changefreq><priority>0.6</priority></url>`,
      ];

      for (const entry of entries) {
        const jobUrl = `${baseUrl}${buildJobPath(entry.title, entry.id)}`;
        const lastMod = (entry.lastSeenAt ?? entry.enrichedAt ?? entry.publishedAt).toISOString();
        urls.push(
          `<url><loc>${escapeXml(jobUrl)}</loc><lastmod>${escapeXml(lastMod)}</lastmod><changefreq>daily</changefreq><priority>0.8</priority></url>`,
        );
      }

      const xml =
        `<?xml version="1.0" encoding="UTF-8"?>\n` +
        `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
        urls.map((line) => `  ${line}`).join('\n') +
        `\n</urlset>\n`;

      sitemapCache = { value: xml, expiresAtMs: nowMs + ttlMs };
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.status(200).send(xml);
    })().catch((err) => {
      void req;
      next(err);
    });
  });

  router.get('/jobs/:slugId', (req: Request, res: Response, next: NextFunction) => {
    void (async () => {
      if (!deps.htmlRenderer.hasTemplate()) {
        res.status(404).json({ status: false, message: 'Job page template not built' });
        return;
      }

      const rawParam = req.params.slugId;
      const slugId = Array.isArray(rawParam) ? rawParam[0] : rawParam;
      const result = await deps.publicJobsService.getPublicJobDetailBySlugOrId(slugId);
      if (!result) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.status(404).send(deps.htmlRenderer.renderNotFoundHtml());
        return;
      }

      if (req.path !== result.dto.slugPath) {
        res.redirect(301, result.dto.slugPath);
        return;
      }

      const nowMs = Date.now();
      const cached = htmlCache.get(result.dto.slugPath);
      if (cached && cached.expiresAtMs > nowMs) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.status(200).send(cached.value);
        return;
      }

      const canonicalUrl = `${baseUrl}${result.dto.slugPath}`;
      const jsonLd = buildJobPostingJsonLd(result.entity, canonicalUrl);
      const html = deps.htmlRenderer.renderJobDetailHtml(result.dto, jsonLd);

      if (htmlCache.size > 500) {
        htmlCache.clear();
      }
      htmlCache.set(result.dto.slugPath, { value: html, expiresAtMs: nowMs + ttlMs });

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.status(200).send(html);
    })().catch(next);
  });

  return router;
}
