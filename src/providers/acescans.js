
import { getPage, parse, absolute } from './utils.js';

const base = 'https://acescans.com';
const headers = { referer: `${base}/` };

function clean(value = '') {
  return String(value).replace(/\s+/g, ' ').trim();
}

function normalize(value = '') {
  return clean(value)
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// Calculate spelling difference between two words.
function levenshtein(a, b) {
  const dp = Array.from(
    { length: a.length + 1 },
    () => []
  );

  for (let i = 0; i <= a.length; i++) {
    dp[i][0] = i;
  }

  for (let j = 0; j <= b.length; j++) {
    dp[0][j] = j;
  }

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

// Match words even when spelling is slightly incorrect.
function fuzzyMatch(query, title) {
  const queryWords = normalize(query)
    .split(/\s+/)
    .filter(Boolean);

  const titleWords = normalize(title)
    .split(/\s+/)
    .filter(Boolean);

  if (!queryWords.length || !titleWords.length) {
    return false;
  }

  return queryWords.every(word =>
    titleWords.some(titleWord => {
      if (
        titleWord.includes(word) ||
        word.includes(titleWord)
      ) {
        return true;
      }

      if (word.length < 4 || titleWord.length < 4) {
        return false;
      }

      const distance = levenshtein(word, titleWord);
      const allowed = word.length >= 8 ? 2 : 1;

      return distance <= allowed;
    })
  );
}

// Score results to put the closest title first.
function matchScore(query, title) {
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
    const found = titleWords.some(titleWord => {
      if (
        titleWord.includes(word) ||
        word.includes(titleWord)
      ) {
        return true;
      }

      if (word.length < 4 || titleWord.length < 4) {
        return false;
      }

      return levenshtein(word, titleWord) <=
        (word.length >= 8 ? 2 : 1);
    });

    if (found) matched++;
  }

  return Math.round(
    (matched / queryWords.length) * 80
  );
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
    const normalizedQuery = normalize(query);

    if (!normalizedQuery) {
      return [];
    }

    const words = normalizedQuery
      .split(/\s+/)
      .filter(Boolean);

    const searchTerms = [
      query,
      ...words
    ];

    const uniqueTerms = [...new Set(searchTerms)];

    const results = [];
    const seen = new Set();
    let lastError;

    for (const term of uniqueTerms) {
      const candidates = [
        `${base}/browse?search=${encodeURIComponent(term)}`,
        `${base}/browse?q=${encodeURIComponent(term)}`,
        `${base}/?s=${encodeURIComponent(term)}`
      ];

      for (const url of candidates) {
        try {
          const result = await getPage(url, headers);

          if (!result.html) continue;

          const $ = parse(result.html);

          $('a[href*="/series/"]').each((_, el) => {
            const href = absolute(
              $(el).attr('href'),
              result.url
            );

            if (
              !href ||
              !href.startsWith(`${base}/series/`) ||
              /\/chapter-/i.test(href) ||
              seen.has(href)
            ) {
              return;
            }

            const title = titleFrom($, el);

            if (!title || normalize(title).length < 2) {
              return;
            }

            const score = matchScore(query, title);

            // Reject unrelated manga.
            if (score < 55) {
              return;
            }

            seen.add(href);

            results.push({
              id: href,
              title,
              image: imageFrom($, el, result.url),
              source: this.id,
              language: 'en',
              _score: score
            });
          });

        } catch (error) {
          lastError = error;
        }
      }
    }

    // Try direct series URL if catalogue search finds nothing.
    if (!results.length) {
      const slug = normalizedQuery.replace(/\s+/g, '-');
      const seriesUrl = `${base}/series/${slug}`;

      try {
        const page = await getPage(seriesUrl, headers);
        const page$ = parse(page.html);

        const title = clean(
          page$('h1').first().text() ||
          page$('meta[property="og:title"]').attr('content') ||
          page$('title').text()
        );

        if (
          title &&
          matchScore(query, title) >= 55
        ) {
          const image =
            page$('meta[property="og:image"]').attr('content') ||
            imageFrom(page$, page$('body').first(), page.url);

          results.push({
            id: page.url,
            title: title.replace(/\s*[-|]\s*Ace Scans.*$/i, ''),
            image: absolute(image, page.url),
            source: this.id,
            language: 'en',
            _score: matchScore(query, title)
          });
        }
      } catch (error) {
        lastError = error;
      }
    }

    if (!results.length && lastError) {
      throw lastError;
    }

    results.sort((a, b) => b._score - a._score);

    return results.map(({ _score, ...item }) => item);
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
      const id = absolute($(el).attr('href'), url);

      if (!id || seen.has(id)) return;

      seen.add(id);

      const chapterSlug = id.split('/').pop();
      const chapterNumber = chapterSlug.match(
        /chapter-(\d+(?:\.\d+)?)/i
      );

      const title = chapterNumber
        ? `Chapter ${chapterNumber[1]}`
        : titleFrom($, el);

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
