import * as cheerio from 'cheerio';
import { decodeHtmlEntities } from '../../sanitization/htmlSanitizer.js';
import { tryParsePublicationDate } from '../../sanitization/dateNormalizer.js';

export interface ParsedRssItem {
  title: string;
  link: string;
  description: string;
  pubDate: Date | null;
  categories: string[];
  company?: string;
  location?: string;
  region?: string;
  country?: string;
}

/**
 * Parses standard RSS 2.0 (`<item>`) and Atom (`<entry>`) XML feeds safely via Cheerio XML mode.
 */
export function parseRssOrAtomFeed(xml: string, now: Date = new Date()): ParsedRssItem[] {
  if (!xml || !xml.trim()) {
    return [];
  }

  const $ = cheerio.load(xml, { xmlMode: true });
  const items: ParsedRssItem[] = [];

  const nodes = $('item').toArray();
  const entries = nodes.length > 0 ? nodes : $('entry').toArray();

  for (const node of entries) {
    const el = $(node);
    const title = decodeHtmlEntities(el.find('title').first().text()).trim();
    const rawLink = el.find('link').first().attr('href') || el.find('link').first().text() || '';
    const link = rawLink.trim();

    if (!title || !link) {
      continue;
    }

    const rawDesc =
      el.find('content\\:encoded, encoded, content, description, summary').first().text() || '';
    const description = decodeHtmlEntities(rawDesc).trim();

    const rawDate =
      el.find('pubDate, published, updated, dc\\:date').first().text().trim() || undefined;
    const pubDate = tryParsePublicationDate(rawDate, now);

    const categories = el
      .find('category')
      .toArray()
      .map((cat) => {
        const $cat = $(cat);
        return ($cat.attr('term') || $cat.text() || '').trim();
      })
      .filter(Boolean);

    const company =
      decodeHtmlEntities(
        el.find('dc\\:creator, creator, company, author > name, author').first().text(),
      ).trim() || undefined;
    const location =
      decodeHtmlEntities(el.find('location, job_location').first().text()).trim() || undefined;
    const region = decodeHtmlEntities(el.find('region').first().text()).trim() || undefined;
    const country = decodeHtmlEntities(el.find('country').first().text()).trim() || undefined;

    items.push({
      title,
      link,
      description,
      pubDate,
      categories,
      company,
      location,
      region,
      country,
    });
  }

  return items;
}
