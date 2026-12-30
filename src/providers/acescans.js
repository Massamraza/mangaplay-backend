
import { getPage, parse, absolute } from './utils.js';

const base = 'https://acescans.com';
const headers = { referer: `${base}/` };

function clean(value = '') {
  return String(value).replace(/\s+/g, ' ').trim();
}

function titleFrom($, el) {
  const node = $(el);
  return clean(
    node.find('[title]').first().attr('title') ||
    node.find('h1,h2,h3,h4,[class*="title"]').first().text() ||
    node.text()
  );
}

function imageFrom($, el, pageUrl) {
  const node = $(el).find('img').first();
  const src =
    node.attr('data-src') ||
    node.attr('data-lazy-src') ||
    node.attr('src') ||
    node.attr('srcset')?.split(',')[0]?.trim().split(' ')[0];

  return absolute(src, pageUrl);
}

function extractNextData(html) {
  const found = [];
  const patterns = [
    /self\.__next_f\.push\(\s*\[\s*\d+\s*,\s*"((?:\\.|[^"\\])*)"\s*\]\s*\)/g,
    /<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/gi
  ];

  for (const re of patterns) {
    let match;

    while ((match = re.exec(html))) {
      try {
        found.push(JSON.parse(match[1]));
      } catch {
        found.push(match[1]);
      }
    }
  }

  return found;
}

function findImageUrls(html, pageUrl) {
  const $ = parse(html);
  const urls = [];

  $('img').each((_, el) => {
    const node = $(el);
    const raw =
      node.attr('data-src') ||
      node.attr('src') ||
      node.attr('data-lazy-src');

    const srcset = node.attr('srcset');

    const candidates = [
      raw,
      ...(srcset
        ? srcset.split(',').map(x => x.trim().split(/\s+/)[0])
        : [])
    ];

    for (const candidate of candidates) {
      const url = absolute(candidate, pageUrl);

      if (!url) continue;

      if (
        /\.(?:jpe?g|png|webp|avif)(?:\?|$)/i.test(url) ||
        /image|chapter|page/i.test(url)
      ) {
        urls.push(url);
      }
    }
  });

  for (const payload of extractNextData(html)) {
    const text =
      typeof payload === 'string'
        ? payload
        : JSON.stringify(payload);

    const matches =
      text.match(
        /https?:\\?\/\\?\/[^"'\\\s]+?\.(?:jpe?g|png|webp|avif)(?:\?[^"'\\\s]*)?/gi
      ) || [];

    for (const raw of matches) {
      const url = raw
        .replace(/\\\//g, '/')
        .replace(/\\u0026/g, '&');

      if (/cover|avatar|logo|icon/i.test(url)) continue;

      urls.push(url);
    }
  }

  return [...new Set(urls)];
}

export const acescans = {
  id: 'acescans',
  label: 'Ace Scans',
  language: 'en',

  async search(q = '') {
    const query = clean(q);

    const candidates = query
      ? [
          `${base}/browse?search=${encodeURIComponent(query)}`,
          `${base}/browse?q=${encodeURIComponent(query)}`,
          `${base}/?s=${encodeURIComponent(query)}`
        ]
      : [
          `${base}/browse`,
          base
        ];

    let html = '';
    let pageUrl = '';
    let lastError;

    for (const url of candidates) {
      try {
        const result = await getPage(url, headers);
        html = result.html;
        pageUrl = result.url;

        if (html) break;
      } catch (error) {
        lastError = error;
      }
    }

    if (!html) {
      throw lastError ||
        new Error('AceScans search page unavailable');
    }

    const $ = parse(html);
    const results = [];
    const seen = new Set();

    $('a[href*="/series/"]').each((_, el) => {
      const href = absolute(
        $(el).attr('href'),
        pageUrl
      );

      if (
        !href ||
        /\/chapter-/i.test(href) ||
        seen.has(href)
      ) {
        return;
      }

      const title = titleFrom($, el);

      if (!title || title.length < 2) return;

      if (
        query &&
        !title.toLowerCase().includes(query.toLowerCase())
      ) {
        return;
      }

      seen.add(href);

      results.push({
        id: href,
        title,
        image: imageFrom($, el, pageUrl),
        source: this.id,
        language: 'en'
      });
    });

    // Fallback: verify the direct series page when search has no result.
    if (!results.length && query) {
      const slug = query
        .toLowerCase()
        .replace(/['’]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');

      const seriesUrl = `${base}/series/${slug}`;

      try {
        const page = await getPage(seriesUrl, headers);
        const page$ = parse(page.html);

        const title = clean(
          page$('h1').first().text() ||
          page$('meta[property="og:title"]').attr('content') ||
          page$('title').text()
        );

        const normalizedTitle = title
          .toLowerCase()
          .replace(/['’]/g, '')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');

        if (
          title &&
          normalizedTitle.includes(slug)
        ) {
          const image =
            page$('meta[property="og:image"]').attr('content') ||
            imageFrom(page$, page$('body').first(), page.url);

          results.push({
            id: seriesUrl,
            title: title.replace(/\s*[-|]\s*Ace Scans.*$/i, ''),
            image: absolute(image, page.url),
            source: this.id,
            language: 'en'
          });
        }
      } catch (error) {
        // Direct series page was unavailable.
      }
    }

    return results;
  },

  async chapters(mangaId) {
    const mangaUrl = absolute(mangaId, base);

    if (!mangaUrl.startsWith(`${base}/series/`)) {
      throw new Error('Invalid AceScans manga URL');
    }

    const { html, url } = await getPage(mangaUrl, headers);
    const $ = parse(html);

    const results = [];
    const seen = new Set();

    $('a[href*="/chapter-"]').each((_, el) => {
      const id = absolute(
        $(el).attr('href'),
        url
      );

      if (!id || seen.has(id)) return;

      seen.add(id);

      const title =
        titleFrom($, el) ||
        id.split('/').pop().replace(/-/g, ' ');

      results.push({
        id,
        title,
        source: this.id,
        language: 'en'
      });
    });

    return results;
  },

  async pages(chapterId) {
    const chapterUrl = absolute(chapterId, base);

    if (
      !chapterUrl.startsWith(`${base}/series/`) ||
      !chapterUrl.includes('/chapter-')
    ) {
      throw new Error('Invalid AceScans chapter URL');
    }

    const { html, url } = await getPage(chapterUrl, headers);

    const images = findImageUrls(html, url).filter(image => {
      try {
        const parsed = new URL(image);

        return (
          parsed.protocol === 'https:' &&
          !/logo|avatar|icon|thumbnail|cover/i.test(
            parsed.pathname
          )
        );
      } catch {
        return false;
      }
    });

    if (!images.length) {
      throw new Error(
        'No reader page images found in AceScans chapter'
      );
    }

    return images;
  }
};
