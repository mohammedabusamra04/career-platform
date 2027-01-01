import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(import.meta.dirname, '../../..');
const webRoot = path.join(repoRoot, 'web');
const indexHtmlPath = path.join(webRoot, 'index.html');

function readIndexHtml(): string {
  return fs.readFileSync(indexHtmlPath, 'utf8');
}

function extractTagAttr(html: string, pattern: RegExp): string | null {
  const match = pattern.exec(html);
  return match?.[1] ?? null;
}

describe('TASK-81: web/index.html head tags, self-hosted fonts, favicon, and Open Graph', () => {
  it('does not request external Google Fonts stylesheets or font hosts', () => {
    const html = readIndexHtml();
    expect(html).not.toContain('fonts.googleapis.com');
    expect(html).not.toContain('fonts.gstatic.com');
  });

  it('preloads exactly one self-hosted woff2 hero font on a single line (ibm-plex-sans-arabic-700)', () => {
    const html = readIndexHtml();
    const preloads = html.match(/<link[^>]+rel=["']preload["'][^>]+as=["']font["'][^>]*>/gi) ?? [];
    expect(preloads).toHaveLength(1);
    expect(preloads[0]).not.toContain('\n');
    expect(preloads[0]).toMatch(/href=["']\/fonts\/ibm-plex-sans-arabic-700\.woff2["']/i);
  });

  it('uses ar_PS for og:locale and declares valid robots.txt for /jobs/ and sitemap.xml', () => {
    const html = readIndexHtml();
    expect(html).toMatch(/<meta[^>]+property=["']og:locale["'][^>]+content=["']ar_PS["']/i);

    const robotsPath = path.join(webRoot, 'public', 'robots.txt');
    expect(fs.existsSync(robotsPath), `missing robots.txt at ${robotsPath}`).toBe(true);
    const robots = fs.readFileSync(robotsPath, 'utf8');
    expect(robots).toMatch(/Allow:\s*\/jobs\//i);
    expect(robots).toMatch(/Sitemap:\s*https:\/\/[^\s]+\/sitemap\.xml/i);
  });

  it('declares Open Graph, Twitter Card, and canonical tags with existing og:image asset', () => {
    const html = readIndexHtml();

    const requiredMetaProperties = [
      'og:title',
      'og:description',
      'og:image',
      'og:url',
      'og:type',
      'og:locale',
    ];
    for (const prop of requiredMetaProperties) {
      expect(html, `missing meta property="${prop}"`).toMatch(
        new RegExp(`<meta[^>]+property=["']${prop}["'][^>]+content=["'][^"']+["']`, 'i'),
      );
    }

    expect(html).toMatch(/<meta[^>]+name=["']twitter:card["'][^>]+content=["'][^"']+["']/i);
    expect(html).toMatch(/<link[^>]+rel=["']canonical["'][^>]+href=["']https:\/\/[^"']+["']/i);

    const ogImage = extractTagAttr(
      html,
      /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i,
    );
    expect(ogImage).toBeTruthy();
    if (ogImage) {
      const relativeAsset = ogImage.startsWith('http')
        ? new URL(ogImage).pathname.replace(/^\/+/, '')
        : ogImage.replace(/^\/+/, '');
      const ogImageFile = path.join(webRoot, 'public', relativeAsset);
      expect(fs.existsSync(ogImageFile), `missing og:image asset at ${ogImageFile}`).toBe(true);
    }
  });

  it('declares an SVG or PNG favicon under 10 KB and an apple-touch-icon', () => {
    const html = readIndexHtml();
    const iconHref = extractTagAttr(html, /<link[^>]+rel=["']icon["'][^>]+href=["']([^"']+)["']/i);
    expect(iconHref).toBeTruthy();
    expect(iconHref).toMatch(/\.(svg|png)$/i);

    if (iconHref) {
      const iconFile = path.join(webRoot, 'public', iconHref.replace(/^\/+/, ''));
      expect(fs.existsSync(iconFile), `missing icon file ${iconFile}`).toBe(true);
      const sizeBytes = fs.statSync(iconFile).size;
      expect(sizeBytes).toBeGreaterThan(0);
      expect(sizeBytes).toBeLessThan(10 * 1024);
    }

    const touchIconHref = extractTagAttr(
      html,
      /<link[^>]+rel=["']apple-touch-icon["'][^>]+href=["']([^"']+)["']/i,
    );
    expect(touchIconHref).toBeTruthy();
    if (touchIconHref) {
      const touchIconFile = path.join(webRoot, 'public', touchIconHref.replace(/^\/+/, ''));
      expect(fs.existsSync(touchIconFile), `missing apple-touch-icon ${touchIconFile}`).toBe(true);
      expect(fs.statSync(touchIconFile).size).toBeLessThan(10 * 1024);
    }
  });
});
