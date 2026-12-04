const NAMED_HTML_ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&nbsp;': ' ',
  '&copy;': '©',
  '&reg;': '®',
  '&trade;': '™',
  '&mdash;': '—',
  '&ndash;': '–',
  '&hellip;': '…',
  '&laquo;': '«',
  '&raquo;': '»',
  '&bull;': '•',
  '&middot;': '·',
  '&cent;': '¢',
  '&pound;': '£',
  '&yen;': '¥',
  '&euro;': '€',
  '&sect;': '§',
};

const CLOSING_BLOCK_TAGS_RE = /<\/(p|div|li|h[1-6]|tr|blockquote|section|article)>/gi;
const BR_TAGS_RE = /<br\s*\/?>/gi;
const SCRIPT_STYLE_BLOCKS_RE = /<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi;
const CONTROL_CHARS_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;

/**
 * Decodes named, decimal, and hexadecimal HTML entities from a string.
 */
export function decodeHtmlEntities(text: string): string {
  if (!text || !text.includes('&')) {
    return text;
  }

  return text
    .replace(/&[a-z0-9]+;/gi, (entity) => NAMED_HTML_ENTITIES[entity.toLowerCase()] ?? entity)
    .replace(/&#(\d+);/g, (_, code: string) => {
      const codeNum = parseInt(code, 10);
      return Number.isNaN(codeNum) ? '' : String.fromCharCode(codeNum);
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const codeNum = parseInt(hex, 16);
      return Number.isNaN(codeNum) ? '' : String.fromCharCode(codeNum);
    });
}

/**
 * Removes dangerous non-printable control characters while preserving tabs and newlines.
 */
export function stripControlCharacters(text: string): string {
  return text.replace(CONTROL_CHARS_RE, '');
}

/**
 * Strips HTML tags, script/style blocks, and entities while preserving paragraph line breaks.
 */
export function stripHtml(html: string): string {
  if (!html) return '';

  const withoutScripts = html.replace(SCRIPT_STYLE_BLOCKS_RE, ' ');
  const withLineBreaks = withoutScripts
    .replace(BR_TAGS_RE, '\n')
    .replace(CLOSING_BLOCK_TAGS_RE, '\n');
  const noTags = withLineBreaks.replace(/<[^>]*>/g, ' ');
  const cleanChars = stripControlCharacters(noTags);
  const decoded = decodeHtmlEntities(cleanChars);

  const cleanedLines: string[] = [];
  for (const line of decoded.split(/\r?\n/)) {
    const trimmed = line.replace(/[ \t]+/g, ' ').trim();
    if (trimmed.length > 0) {
      cleanedLines.push(trimmed);
    }
  }

  return cleanedLines.join('\n').trim();
}

/**
 * Sanitizes single-line fields (e.g., job title, company name) by collapsing whitespace.
 */
export function sanitizeSingleLine(text: string | undefined | null): string {
  if (!text) return '';
  return stripHtml(text).replace(/\s+/g, ' ').trim();
}

/**
 * Sanitizes multi-line text (e.g., job description) while preserving line breaks.
 */
export function sanitizeMultiLine(text: string | undefined | null): string {
  if (!text) return '';
  return stripHtml(text);
}
