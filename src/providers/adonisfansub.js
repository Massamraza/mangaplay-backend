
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
    .replace(/['’]/g, '')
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

function wordMatches(a, b) {
  if (
    a === b ||
    a.includes(b) ||
    b.includes(a)
  ) {
    return true;
  }

  if (a.length < 4 || b.length < 4) {
    return false;
  }

  return levenshtein(a, b) <=
    (a.length >= 8 ? 2 : 1);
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
    if (titleWords.some(other =>
      wordMatches(word, other)
    )) {
      matched++;
    }
  }

  return Math.round(
    matched / queryWords.length * 80
  );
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

function isMangaUrl(id) {
  try {
    const url = new URL(id);

    return (
      url.origin === base &&
      /^\/manga\/[^/]+\/?$/i.test(url.pathname)
    );
  } catch {
    return false;
  }
}

function isChapterUrl(id) {
  try {
    const url = new URL(id);

    return (
      url.origin === base &&
      /-bolum-[\w.-]+\/?$/i.test(url.pathname)
    );
  } catch {
    return false;
  }
}

export const adonisfansub = {
  id: 'adonisfansub',
  label: 'Adonis Fansub',
  language: 'tr',

  // SEARCH MANGA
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
        const { html, url } = await getPage(
          searchUrl,
          headers
        );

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
              node.find('a[href*="/manga/"]')
                .first().attr('href') ||
              node.find('a[href]')
                .first().attr('href');

            const id = absolute(link, url);

            if (!id || !isMangaUrl(id)) return;

            const title = getTitle($, el);

            if (!title || normalize(title).length < 2) {
              return;
            }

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

        // Direct manga links as a fallback.
        $('a[href*="/manga/"]').each((_, el) => {
          const id = absolute(
            $(el).attr('href'),
            url
          );

          if (!id || !isMangaUrl(id)) return;

          const title = clean(
            $(el).attr('title') ||
            $(el).find('img').attr('alt') ||
            $(el).text()
          );

          if (!title || normalize(title).length < 2) {
            return;
          }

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

    if (!results.size && lastError) {
      throw lastError;
    }

    const items = [...results.values()];

    if (query) {
      items.sort((a, b) => b._score - a._score);
    }

    return items.map(({ _score, ...item }) => item);
  },

  // GET CHAPTERS
  async chapters(mangaId) {
    const mangaUrl = absolute(mangaId, base);

    if (!isMangaUrl(mangaUrl)) {
      throw new Error(
        'Invalid Adonis Fansub manga URL'
      );
    }

    const { html, url } = await getPage(
      mangaUrl,
      headers
    );

    const $ = parse(html);

    const results = [];
    const seen = new Set();

    $('a[href]').each((_, el) => {
      const node = $(el);

      const id = absolute(
        node.attr('href'),
        url
      );

      if (!id || seen.has(id)) return;
      if (!isChapterUrl(id)) return;

      const slug = new URL(id).pathname
        .split('/')
        .filter(Boolean)
        .pop();

      const chapterNumber = slug.match(
        /-bolum-([\w.-]+)$/i
      );

      const title = clean(node.text()) ||
        (
          chapterNumber
            ? `Bölüm ${chapterNumber[1]}`
            : slug.replace(/-/g, ' ')
        );

      seen.add(id);

      results.push({
        id,
        title,
        source: this.id,
        language: 'tr'
      });
    });

    return results;
  },

  // GET CHAPTER PAGES
  async pages(chapterId) {
    const chapterUrl = absolute(
      chapterId,
      base
    );

    if (!isChapterUrl(chapterUrl)) {
      throw new Error(
        'Invalid Adonis Fansub chapter URL'
      );
    }

    const { html, url } = await getPage(
      chapterUrl,
      headers
    );

    const $ = parse(html);
    const images = [];

    function addImage(candidate) {
      if (!candidate) return;

      const image = absolute(
        String(candidate)
          .replace(/&amp;/g, '&')
          .trim(),
        url
      );

      if (!image) return;

      try {
        const parsed = new URL(image);

        if (
          !['https:', 'http:'].includes(parsed.protocol)
        ) return;

        if (
          /logo|avatar|icon|emoji|profile/i.test(
            parsed.pathname
          )
        ) return;

        images.push(image);
      } catch {}
    }

    // Check all possible image attributes.
    $('img').each((_, el) => {
      const node = $(el);

      const attributes = [
        'src',
        'data-src',
        'data-lazy-src',
        'data-original',
        'data-url',
        'data-image',
        'data-cfsrc',
        'data-echo',
        'data-lazyload',
        'data-flickity-lazyload'
      ];

      for (const attr of attributes) {
        addImage(node.attr(attr));
      }

      // Check srcset candidates.
      const srcsets = [
        node.attr('srcset'),
        node.attr('data-srcset')
      ];

      for (const srcset of srcsets) {
        if (!srcset) continue;

        for (const item of srcset.split(',')) {
          addImage(
            item.trim().split(/\s+/)[0]
          );
        }
      }

      // Check parent image link.
      addImage(
        node.parent('a').attr('href')
      );
    });

    // Check image links directly.
    $('a[href]').each((_, el) => {
      const href = $(el).attr('href');

      if (
        href &&
        /drive\.google\.com|\.jpe?g|\.png|\.webp/i.test(href)
      ) {
        addImage(href);
      }
    });

    // Check Google Drive URLs embedded in HTML.
    const driveMatches = html.match(
      /https?:\\?\/\\?\/drive\.google\.com\\?\/(?:thumbnail|uc)[^"'\\\s<>]+/gi
    ) || [];

    for (const match of driveMatches) {
      addImage(
        match.replace(/\\\//g, '/')
      );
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
