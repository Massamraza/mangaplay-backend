import { getPage, parse, absolute } from './utils.js';

const base = 'https://www.agcscanlation.it';
const headers = {
  referer: `${base}/`,
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36'
};

function clean(value = '') {
  return String(value).replace(/\s+/g, ' ').trim();
}

function normalize(value = '') {
  return clean(value).toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

function scoreMatch(query, title) {
  const q = normalize(query), t = normalize(title);
  if (!q || !t) return 0;
  if (q === t) return 100;
  if (t.includes(q)) return 95;
  if (q.includes(t)) return 90;
  const words = q.split(' '), tw = t.split(' ');
  const matched = words.filter(w => tw.some(x => x.includes(w) || w.includes(x))).length;
  return Math.round(matched / words.length * 80);
}

function getPoster($, element, pageUrl) {
  const node = $(element), img = node.find('img').first();
  const raw = img.attr('data-src') || img.attr('data-lazy-src') ||
    img.attr('data-original') || img.attr('src') || node.attr('data-src');
  return absolute(raw, pageUrl);
}

function decodeUrl(value, pageUrl) {
  if (!value) return null;
  let raw = String(value).trim().replace(/&amp;/g, '&').replace(/\\\//g, '/');
  if (!raw || /^(data:|blob:|javascript:)/i.test(raw)) return null;
  raw = raw.replace(/^url\(["']?/, '').replace(/["']?\)$/, '');
  const url = absolute(raw, pageUrl);
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !/(^|\.)agcscanlation\.it$/i.test(u.hostname)) return null;
    if (/logo|avatar|banner|sfondo|background|icon|emoji/i.test(u.pathname)) return null;
    return u.href;
  } catch { return null; }
}

function extractReaderImages(html, pageUrl) {
  const $ = parse(html);
  const candidates = [];
  const add = value => {
    const url = decodeUrl(value, pageUrl);
    if (url) candidates.push(url);
  };
  const attrs = ['data-src','data-lazy-src','data-original','data-url','data-image','data-lazy','data-cfsrc','src','data-srcset','srcset'];
  const readerSelectors = [
    '#reader', '#lettura', '#readerarea', '.reader', '.lettura',
    '.pagina', '.pagine', '.capitolo', '.contenuto', 'main', 'body'
  ];
  let reader = $();
  for (const selector of readerSelectors) {
    const found = $(selector).filter((_, el) => $(el).find('img').length > 0);
    if (found.length) { reader = found.first(); break; }
  }
  if (!reader.length) reader = $('body');

  reader.find('img, picture source').each((_, el) => {
    const node = $(el);
    for (const attr of attrs) {
      const value = node.attr(attr);
      if (!value) continue;
      if (attr.includes('srcset')) {
        for (const item of value.split(',')) add(item.trim().split(/\s+/)[0]);
      } else add(value);
    }
  });

  // Some reader templates place page URLs in inline scripts or CSS rather than img.src.
  const rawBlocks = [];
  $('script, noscript, [style]').each((_, el) => {
    const node = $(el);
    rawBlocks.push(node.html() || node.attr('style') || '');
  });
  rawBlocks.push(html);
  for (const block of rawBlocks) {
    const text = String(block).replace(/\\u0026/g, '&').replace(/\\\//g, '/').replace(/&amp;/g, '&');
    const re = /(?:https?:)?\/\/[^\s"'<>\\]+/gi;
    let match;
    while ((match = re.exec(text))) {
      const candidate = match[0].replace(/[),;]+$/, '');
      if (/\.(?:jpe?g|png|webp|avif)(?:[?#]|$)/i.test(candidate) || /\/cap\./i.test(candidate)) add(candidate);
    }
    const css = /url\(["']?([^"')]+)["']?\)/gi;
    while ((match = css.exec(text))) add(match[1]);
  }

  const unique = [...new Set(candidates)];
  // Reader page assets are normally named cap.*; if present, prefer them and retain DOM order.
  const chapterPages = unique.filter(url => /(?:cap\.|\/cap|pagina|page)/i.test(url));
  return chapterPages.length ? chapterPages : unique.filter(url => /\.(?:jpe?g|png|webp|avif)(?:[?#]|$)/i.test(url));
}

export const agcscanlation = {
  id: 'agcscanlation',
  label: 'AGCScanlation',
  language: 'it',

  async search(query = '') {
    const { html, url } = await getPage(`${base}/serie.php`, headers);
    const $ = parse(html), results = [], seen = new Set();
    const selectors = ['div.containerprogetti > div.manga > a','a[href*="progetto.php"]','a[href*="serie.php"]'];
    $(selectors.join(',')).each((_, element) => {
      const node = $(element), id = absolute(node.attr('href'), url);
      if (!id || seen.has(id)) return;
      const title = clean(node.attr('title') || node.find('[title]').first().attr('title') ||
        node.find('.nomeserie span').first().text() || node.find('img').attr('alt') || node.text());
      if (!title) return;
      const score = query ? scoreMatch(query, title) : 100;
      if (query && score < 55) return;
      seen.add(id);
      results.push({ id, title, image: getPoster($, element, url), source: 'agcscanlation', language: 'it' });
    });
    return results.sort((a,b) => scoreMatch(query,b.title) - scoreMatch(query,a.title));
  },

  async chapters(mangaId) {
    const mangaUrl = absolute(mangaId, base);
    if (!mangaUrl || !mangaUrl.startsWith(`${base}/progetto.php`)) throw new Error('Invalid AGCScanlation manga URL');
    const { html, url } = await getPage(mangaUrl, headers), $ = parse(html);
    const found = [], seen = new Set();
    $('div.capitoli_cont a, a[href*="reader.php"], a[href*="readerr.php"]').each((_, el) => {
      const id = absolute($(el).attr('href'), url);
      if (!id || seen.has(id) || !/reader+r?\.php/i.test(new URL(id).pathname)) return;
      seen.add(id);
      found.push({ id, title: clean($(el).text()) || `Chapter ${found.length + 1}`, source: 'agcscanlation', language: 'it' });
    });
    return found.reverse();
  },

  async pages(chapterId) {
    const chapterUrl = absolute(chapterId, base);
    if (!chapterUrl || !chapterUrl.startsWith(`${base}/`) || !/reader+r?\.php/i.test(new URL(chapterUrl).pathname)) {
      throw new Error('Invalid AGCScanlation chapter URL');
    }
    const { html, url } = await getPage(chapterUrl, { ...headers, referer: `${base}/` });
    const images = extractReaderImages(html, url);
    if (!images.length) throw new Error('AGCScanlation reader returned no page images; the page may require browser-side JavaScript or a different reader endpoint.');
    return images;
  }
};
