
import { getPage, parse, absolute } from './utils.js';

const base = 'https://www.agcscanlation.it';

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

function wordMatches(a, b) {
  if (a === b || a.includes(b) || b.includes(a)) {
    return true;
  }

  if (a.length < 4 || b.length < 4) {
    return false;
  }

  return levenshtein(a, b) <=
    (a.length >= 8 ? 2 : 1);
}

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
    if (titleWords.some(titleWord =>
      wordMatches(word, titleWord)
    )) {
      matched++;
    }
  }

  return Math.round(
    matched / queryWords.length * 80
  );
}

export const agcscanlation = {
  id: 'agcscanlation',
  label: 'AGCScanlation',
  language: 'it',

  // SEARCH MANGA WITH SMART MATCHING
  async search(q = '') {
    const { html, url } = await getPage(
      `${base}/serie.php`
    );

    const $ = parse(html);
    const query = clean(q);

    const allManga = $('div.containerprogetti > div.manga > a')
      .map((_, el) => {
        const node = $(el);

        return {
          id: absolute(node.attr('href'), url),
          title: clean(
            node.find('.nomeserie span').first().text() ||
            node.attr('title') ||
            node.text()
          ),
          source: this.id,
          language: 'it'
        };
      })
      .get()
      .filter(item => item.id && item.title);

    // Empty query: return catalogue.
    if (!normalize(query)) {
      return allManga;
    }

    // Score and rank actual catalogue entries.
    return allManga
      .map(item => ({
        ...item,
        score: matchScore(query, item.title)
      }))
      .filter(item => item.score >= 55)
      .sort((a, b) => b.score - a.score)
      .map(({ score, ...item }) => item);
  },

  // GET CHAPTERS
  async chapters(mangaId) {
    const mangaUrl = absolute(mangaId, base);
    const { html, url } = await getPage(mangaUrl);
    const $ = parse(html);

    return $('div.capitoli_cont > a')
      .map((_, el) => ({
        id: absolute($(el).attr('href'), url),
        title: $(el).text().trim(),
        source: this.id,
        language: 'it'
      }))
      .get()
      .filter(x => x.id)
      .reverse();
  },

  // GET CHAPTER PAGES
  async pages(chapterId) {
    const chapterUrl = absolute(chapterId, base);
    const { html, url } = await getPage(chapterUrl);
    const $ = parse(html);

    const chapter = new URL(url);
    const mangaName = chapter.searchParams.get('nome');
    const chapterNumber = chapter.searchParams.get('numcap');

    if (!mangaName || !chapterNumber) {
      throw new Error('Invalid AGCScanlation chapter URL');
    }

    const images = [];

    // 1. Extract image URLs already present in HTML.
    $('img, source, a[href]').each((_, el) => {
      const node = $(el);

      const candidates = [
        node.attr('data-src'),
        node.attr('data-lazy-src'),
        node.attr('data-original'),
        node.attr('src'),
        node.attr('href')
      ];

      for (const candidate of candidates) {
        const imageUrl = absolute(candidate, url);
        if (!imageUrl) continue;

        try {
          const image = new URL(imageUrl);

          const validExtension =
            /\.(jpg|jpeg|png|webp)$/i.test(image.pathname);

          const validChapterPath =
            image.pathname.includes(
              `/${mangaName}/cap.${chapterNumber}/`
            );

          if (
            image.hostname === 'www.agcscanlation.it' &&
            validExtension &&
            validChapterPath
          ) {
            images.push(image.href);
          }
        } catch {}
      }
    });

    // 2. Discover numbered JPG pages.
    const prefix =
      `${base}/${mangaName}/cap.${chapterNumber}/`;

    for (let page = 1; page <= 200; page++) {
      const imageUrl = `${prefix}${page}.jpg`;

      try {
        let response = await fetch(imageUrl, {
          method: 'HEAD',
          redirect: 'follow'
        });

        if (
          response.status === 405 ||
          response.status === 403
        ) {
          response = await fetch(imageUrl, {
            headers: {
              Range: 'bytes=0-0'
            },
            redirect: 'follow'
          });
        }

        if (!response.ok) break;

        const contentType =
          response.headers.get('content-type') || '';

        if (
          contentType &&
          !contentType.toLowerCase().startsWith('image/')
        ) {
          break;
        }

        images.push(imageUrl);

      } catch {
        break;
      }
    }

    return [...new Set(images)];
  }
};
