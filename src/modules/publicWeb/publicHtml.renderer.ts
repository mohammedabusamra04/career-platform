import fs from 'node:fs';
import path from 'node:path';
import type { PublicJobDto } from './publicWeb.types.js';
import { isValidJobPostingJsonLd } from './jobPostingJsonLd.js';

export const DEFAULT_PUBLIC_BASE_URL = 'https://career-platform-6p7y.onrender.com';

export interface PublicHtmlRendererDeps {
  baseUrl?: string;
  indexHtmlPath?: string;
  templateProvider?: () => string;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeHtmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeJsonForScriptTag(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
}

function replaceMetaOrLink(
  html: string,
  pattern: RegExp,
  replacement: string,
  fallbackInsertBeforeHeadEnd: string,
): string {
  if (pattern.test(html)) {
    return html.replace(pattern, replacement);
  }
  return html.replace('</head>', `  ${fallbackInsertBeforeHeadEnd}\n  </head>`);
}

/**
 * Renders server-side HTML shells for `/`, `/about`, `/jobs/:slugId`, and `404`
 * from the built Vite `dist/web/index.html` template with per-route canonicals,
 * Open Graph tags, `JobPosting` JSON-LD, and CSP-safe JSON hydration payloads.
 */
export class PublicHtmlRenderer {
  private readonly baseUrl: string;
  private readonly indexHtmlPath: string;
  private readonly templateProvider?: () => string;
  private cachedTemplate: string | null = null;
  private cachedMtimeMs = -1;

  constructor(deps: PublicHtmlRendererDeps = {}) {
    this.baseUrl = (deps.baseUrl ?? DEFAULT_PUBLIC_BASE_URL).replace(/\/+$/, '');
    this.indexHtmlPath =
      deps.indexHtmlPath ?? path.resolve(process.cwd(), 'dist', 'web', 'index.html');
    this.templateProvider = deps.templateProvider;
  }

  public hasTemplate(): boolean {
    if (this.templateProvider) {
      return true;
    }
    return fs.existsSync(this.indexHtmlPath);
  }

  private getTemplate(): string {
    if (this.templateProvider) {
      return this.templateProvider();
    }
    const stat = fs.statSync(this.indexHtmlPath);
    if (!this.cachedTemplate || stat.mtimeMs !== this.cachedMtimeMs) {
      this.cachedTemplate = fs.readFileSync(this.indexHtmlPath, 'utf8');
      this.cachedMtimeMs = stat.mtimeMs;
    }
    return this.cachedTemplate;
  }

  public renderHomeHtml(): string {
    const canonical = `${this.baseUrl}/`;
    return this.applyHeadMetadata(this.getTemplate(), {
      canonicalUrl: canonical,
      ogUrl: canonical,
    });
  }

  public renderAboutHtml(): string {
    const canonical = `${this.baseUrl}/about`;
    return this.applyHeadMetadata(this.getTemplate(), {
      title: 'عن DeployMe — كل فرص التقنية، بمكان واحد',
      description:
        'تعرّف على DeployMe — منصة تجمع فرص البرمجة والتقنية العربية والعالمية وتصنفها عبر 10 تخصصات تقنية مع ملخص مسائي عبر @DeployMeRadarBot.',
      canonicalUrl: canonical,
      ogUrl: canonical,
    });
  }

  public renderJobDetailHtml(job: PublicJobDto, jsonLd: Record<string, unknown> | null): string {
    const canonicalUrl = `${this.baseUrl}${job.slugPath}`;
    const pageTitle = `${job.title} — ${job.company} | DeployMe`;
    const plainDesc = job.description.replace(/\s+/g, ' ').trim();
    const metaDesc = `${job.title} في ${job.company}${plainDesc ? ` — ${plainDesc}` : ''}`.slice(
      0,
      155,
    );

    let html = this.applyHeadMetadata(this.getTemplate(), {
      title: pageTitle,
      description: metaDesc,
      canonicalUrl,
      ogUrl: canonicalUrl,
      ogType: 'article',
    });

    const jsonLdTag = isValidJobPostingJsonLd(jsonLd)
      ? `<script type="application/ld+json">${escapeJsonForScriptTag(jsonLd)}</script>`
      : '';
    const stateTag = `<script id="deployme-initial-job" type="application/json">${escapeJsonForScriptTag({ job })}</script>`;
    const injectedScripts = [jsonLdTag, stateTag].filter(Boolean).join('\n    ');
    html = html.replace('</head>', `  ${injectedScripts}\n  </head>`);

    const ssrBody =
      `<div id="root"><main class="container"><article class="about-card job-detail-card">` +
      `<h1 class="job-detail-title" dir="auto">${escapeHtmlText(job.title)}</h1>` +
      `<p dir="auto">${escapeHtmlText(job.company)}</p>` +
      `<div class="job-detail-description" dir="auto">${escapeHtmlText(plainDesc.slice(0, 800))}</div>` +
      `</article></main></div>`;
    html = html.replace(/<div\s+id=["']root["']\s*><\/div>/i, ssrBody);
    return html;
  }

  public renderNotFoundHtml(): string {
    let html = this.applyHeadMetadata(this.getTemplate(), {
      title: 'الفرصة غير متوفرة | DeployMe',
      description: 'هذه الفرصة لم تعد متاحة أو تم إغلاقها على DeployMe.',
      robots: 'noindex, nofollow',
      removeCanonical: true,
    });
    const stateTag = `<script id="deployme-initial-job" type="application/json">{"notFound":true}</script>`;
    html = html.replace('</head>', `  ${stateTag}\n  </head>`);
    return html;
  }

  private applyHeadMetadata(
    template: string,
    meta: {
      title?: string;
      description?: string;
      canonicalUrl?: string;
      ogUrl?: string;
      ogType?: string;
      robots?: string;
      removeCanonical?: boolean;
    },
  ): string {
    let html = template;

    if (meta.title) {
      const escapedTitle = escapeHtmlText(meta.title);
      const attrTitle = escapeHtmlAttr(meta.title);
      html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapedTitle}</title>`);
      html = replaceMetaOrLink(
        html,
        /<meta[^>]+property=["']og:title["'][^>]*>/i,
        `<meta property="og:title" content="${attrTitle}" />`,
        `<meta property="og:title" content="${attrTitle}" />`,
      );
      html = replaceMetaOrLink(
        html,
        /<meta[^>]+name=["']twitter:title["'][^>]*>/i,
        `<meta name="twitter:title" content="${attrTitle}" />`,
        `<meta name="twitter:title" content="${attrTitle}" />`,
      );
    }

    if (meta.description) {
      const attrDesc = escapeHtmlAttr(meta.description);
      html = replaceMetaOrLink(
        html,
        /<meta[^>]+name=["']description["'][^>]*>/i,
        `<meta name="description" content="${attrDesc}" />`,
        `<meta name="description" content="${attrDesc}" />`,
      );
      html = replaceMetaOrLink(
        html,
        /<meta[^>]+property=["']og:description["'][^>]*>/i,
        `<meta property="og:description" content="${attrDesc}" />`,
        `<meta property="og:description" content="${attrDesc}" />`,
      );
      html = replaceMetaOrLink(
        html,
        /<meta[^>]+name=["']twitter:description["'][^>]*>/i,
        `<meta name="twitter:description" content="${attrDesc}" />`,
        `<meta name="twitter:description" content="${attrDesc}" />`,
      );
    }

    if (meta.removeCanonical) {
      html = html.replace(/<link[^>]+rel=["']canonical["'][^>]*>\s*/gi, '');
    } else if (meta.canonicalUrl) {
      const attrUrl = escapeHtmlAttr(meta.canonicalUrl);
      html = replaceMetaOrLink(
        html,
        /<link[^>]+rel=["']canonical["'][^>]*>/i,
        `<link rel="canonical" href="${attrUrl}" />`,
        `<link rel="canonical" href="${attrUrl}" />`,
      );
    }

    if (meta.ogUrl) {
      const attrOgUrl = escapeHtmlAttr(meta.ogUrl);
      html = replaceMetaOrLink(
        html,
        /<meta[^>]+property=["']og:url["'][^>]*>/i,
        `<meta property="og:url" content="${attrOgUrl}" />`,
        `<meta property="og:url" content="${attrOgUrl}" />`,
      );
    }

    if (meta.ogType) {
      const attrOgType = escapeHtmlAttr(meta.ogType);
      html = replaceMetaOrLink(
        html,
        /<meta[^>]+property=["']og:type["'][^>]*>/i,
        `<meta property="og:type" content="${attrOgType}" />`,
        `<meta property="og:type" content="${attrOgType}" />`,
      );
    }

    if (meta.robots) {
      const attrRobots = escapeHtmlAttr(meta.robots);
      html = replaceMetaOrLink(
        html,
        /<meta[^>]+name=["']robots["'][^>]*>/i,
        `<meta name="robots" content="${attrRobots}" />`,
        `<meta name="robots" content="${attrRobots}" />`,
      );
    }

    return html;
  }
}
