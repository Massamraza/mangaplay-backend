
import { getPage, parse, absolute } from './utils.js';

const base = 'https://manga.adonisfansub.com';
const headers = {
  referer: `${base}/`,
  'user-agent': 'Mozilla/5.0'
};

function clean(value = '') {
  return String(value).replace(/\s+/g, ' ').trim();
}

function normalize(value = '') {
  return clean(value)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function levenshtein(a, b) {
  const dp = Array.from(
    { length: a.length + 1 },
    () => []
  );

  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;

  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] +
          (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
  }

  return dp[a.length][b.length];
}

function scoreMatch(query, title) {
  const q = normalize(query);
  const t = normalize(title);

  if (!q || !t) return 0;
  if (q === t) return 100;
  if (t.includes(q)) return 95;
  if (q.includes(t)) return 90;

  const queryWords = q.split(/\s+/);
  const titleWords = t.split(/\s+/);

  let matched = 0;

  for (const word of queryWords) {
    const found = titleWords.some(other => {
      if (word === other || word.includes(other) ||
          other.includes(word)) return true;

      if (word.length < 4 || other.length < 4) return false;

      return levenshtein(word, other) <=
        (word.length >= 8 ? 2 : 1);
    });

    if (found) matched++;
  }

  return Math.round(matched / queryWords.length * 80);
}

function getTitle($, el) {
  const node = $(el);

  return clean(
    node.find('.post-title h3, .post-title h2, h3, h2')
      .first().text() ||
    node.attr('title') ||
    node.find('img').attr('alt') ||
    node.text()
  );
}

function getImage($, el, pageUrl) {
  const img = $(el).find('img').first();

  const src =
    img.attr('data-src') ||
    img.attr('data-lazy-src') ||
    img.attr('data-original') ||
    img.attr('src');

  return absolute(src, pageUrl);
}

function validSeriesUrl(url) {
  return url.startsWith(`${base}/`) &&
    !/\/chapter-|\/manga\/list-mode|\/page\/\d+/i.test(url);
}

export const adonisfansub = {
  id: 'adonisfansub',
  label: 'Adonis Fansub',
  language: 'tr',

  async search(q = '') {
    const query = clean(q);

    const searchUrls = query
      ? [
          `${base}/?s=${encodeURIComponent(query)}&post_type=wp-manga`,
          `${base}/manga/list-mode/?s=${encodeURIComponent(query)}`,
          `${base}/manga/list-mode/`
        ]
      : [
          `${base}/manga/list-mode/`
        ];

    const results = new Map();
    let lastError;

    for (const searchUrl of searchUrls) {
      try {
        const { html, url } = await getPage(searchUrl, headers);
        if (!html) continue;

        const $ = parse(html);

        const selectors = [
          '.c-tabs-item__content',
          '.page-item-detail',
          '.manga-item',
          '.item-thumb',
          '.list-trending-item',
          '.manga-list .row',
          'article'
        ];

        for (const selector of selectors) {
          $(selector).each((_, el) => {
            const node = $(el);

            const link =
              node.find('a[href*="/series/"]').first().attr('href') ||
              node.find('a[href*="/manga/"]').first().attr('href') ||
              node.find('a[href]').first().attr('href');

            const id = absolute(link, url);

            if (!id || !validSeriesUrl(id)) return;

            const title = getTitle($, el);

            if (!title || normalize(title).length < 2) return;

            const score = query
              ? scoreMatch(query, title)
              : 0;

            if (query && score < 55) return;

            if (!results.has(id)) {
              results.set(id, {
                id,
                title,
                image: getImage($, el, url),
                source: this.id,
                language: 'tr',
                _score: score
              });
            }
          });
        }

        // Also inspect series links directly.
        $('a[href]').each((_, el) => {
          const id = absolute($(el).attr('href'), url);

          if (!id || !validSeriesUrl(id)) return;

          const title = clean(
            $(el).attr('title') ||
            $(el).find('img').attr('alt') ||
            $(el).text()
          );

          if (!title || normalize(title).length < 2) return;

          const score = query
            ? scoreMatch(query, title)
            : 0;

          if (query && score < 55) return;

          if (!results.has(id)) {
            results.set(id, {
              id,
              title,
              image: getImage($, el, url),
              source: this.id,
              language: 'tr',
              _score: score
            });
          }
        });

        if (query && results.size) break;

      } catch (error) {
        lastError = error;
      }
    }

    if (!results.size && lastError) throw lastError;

    const items = [...results.values()];

    if (query) {
      items.sort((a, b) => b._score - a._score);
    }

    return items.map(({ _score, ...item }) => item);
  },

  async chapters(mangaId) {
    const mangaUrl = absolute(mangaId, base);

    if (!validSeriesUrl(mangaUrl)) {
      throw new Error('Invalid Adonis Fansub manga URL');
    }

    const { html, url } = await getPage(mangaUrl, headers);
    const $ = parse(html);

    const results = [];
    const seen = new Set();

    const selectors = [
      '.wp-manga-chapter a',
      '.listing-chapters_wrap a',
      '.chapter-item a',
      '.version-chap a'
    ];

    for (const selector of selectors) {
      $(selector).each((_, el) => {
        const id = absolute($(el).attr('href'), url);

        if (!id || seen.has(id)) return;
        if (!id.startsWith(`${base}/`)) return;

        seen.add(id);

        results.push({
          id,
          title: clean($(el).text()),
          source: this.id,
          language: 'tr'
        });
      });
    }

    return results;
  },

  async pages(chapterId) {
    const chapterUrl = absolute(chapterId, base);

    if (!chapterUrl.startsWith(`${base}/`)) {
      throw new Error('Invalid Adonis Fansub chapter URL');
    }

    const { html, url } = await getPage(chapterUrl, headers);
    const $ = parse(html);

    const images = [];

    const selectors = [
      '.reading-content img',
      '.reading-content .page-break img',
      '.wp-manga-chapter-img',
      '.reader-area img'
    ];

    for (const selector of selectors) {
      $(selector).each((_, el) => {
        const node = $(el);

        const candidates = [
          node.attr('data-src'),
          node.attr('data-lazy-src'),
          node.attr('data-original'),
          node.attr('src')
        ];

        for (const candidate of candidates) {
          const image = absolute(candidate, url);

          if (!image) continue;

          try {
            const parsed = new URL(image);

            if (
              parsed.protocol === 'https:' &&
              !/logo|avatar|icon|thumbnail/i.test(parsed.pathname)
            ) {
              images.push(image);
            }
          } catch {}
        }
      });
    }

    const uniqueImages = [...new Set(images)];

    if (!uniqueImages.length) {
      throw new Error(
        'No reader images found in Adonis Fansub chapter'
      );
    }

    return uniqueImages;
  }
};
