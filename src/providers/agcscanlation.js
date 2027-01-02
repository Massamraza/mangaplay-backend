
import { getPage, parse, absolute, unique } from './utils.js';

const base = 'https://www.agcscanlation.it';

const headers = {
  referer: `${base}/`,
  'user-agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'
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

function getImage($, el, pageUrl) {
  const img = $(el).find('img').first();

  const src =
    img.attr('data-src') ||
    img.attr('data-lazy-src') ||
    img.attr('src') ||
    img.attr('data-original');

  return absolute(src, pageUrl);
}

function getTitle($, el) {
  const node = $(el);

  return clean(
    node.attr('title') ||
    node.find('img').attr('alt') ||
    node.find('h1,h2,h3,h4').first().text() ||
    node.text()
  );
}

function validMangaUrl(value) {
  try {
    const url = new URL(value);

    return (
      url.origin === base &&
      /progetto\.php$/i.test(url.pathname) &&
      /^[a-z0-9_-]+$/i.test(
        url.searchParams.get('nome') || ''
      )
    );
  } catch {
    return false;
  }
}

function validChapterUrl(value) {
  try {
    const url = new URL(value);

    return (
      url.origin === base &&
      /reader+r?\.php$/i.test(url.pathname) &&
      /^[a-z0-9_-]+$/i.test(
        url.searchParams.get('nome') || ''
      ) &&
      /^[0-9]+(?:\.[0-9]+)?$/.test(
        url.searchParams.get('numcap') || ''
      )
    );
  } catch {
    return false;
  }
}

export const agcscanlation = {
  id: 'agcscanlation',
  label: 'AGC Scanlation',
  language: 'it',

  // SEARCH MANGA
  async search(q = '') {
    const query = clean(q);

    if (!query) return [];

    const searchUrl =
      `${base}/serie.php?search=${encodeURIComponent(query)}`;

    const { html, url } = await getPage(
      searchUrl,
      headers
    );

    const $ = parse(html);
    const results = [];

    $('div.containerprogetti div.manga a').each((_, el) => {
      const node = $(el);

      const id = absolute(node.attr('href'), url);

      if (!id || !validMangaUrl(id)) return;

      const title = getTitle($, el);

      if (!title) return;

      results.push({
        id,
        title,
        image: getImage($, el, url),
        source: this.id,
        language: this.language
      });
    });

    return unique(results, item => item.id);
  },

  // GET CHAPTERS
  async chapters(mangaId) {
    const mangaUrl = absolute(mangaId, base);

    if (!validMangaUrl(mangaUrl)) {
      throw new Error('Invalid AGCScanlation manga URL');
    }

    const { html, url } = await getPage(
      mangaUrl,
      headers
    );

    const $ = parse(html);
    const results = [];
    const seen = new Set();

    $('div.capitoli_cont a').each((_, el) => {
      const node = $(el);

      const id = absolute(node.attr('href'), url);

      if (!id || !validChapterUrl(id) || seen.has(id)) {
        return;
      }

      seen.add(id);

      const chapterNumber =
        new URL(id).searchParams.get('numcap');

      results.push({
        id,
        title:
          clean(node.text()) ||
          `Capitolo ${chapterNumber}`,
        source: this.id,
        language: this.language
      });
    });

    return results;
  },

  // GET ALL CHAPTER PAGES
  async pages(chapterId) {
    const chapterUrl = absolute(chapterId, base);

    if (!validChapterUrl(chapterUrl)) {
      throw new Error('Invalid AGCScanlation chapter URL');
    }

    const chapter = new URL(chapterUrl);

    const mangaSlug =
      chapter.searchParams.get('nome');

    // Always use mobile reader because its HTML
    // exposes the actual page count (.maxpag).
    const mobileUrl = new URL('/mob/reader.php', base);

    for (const key of [
      'nome',
      'numcap',
      'nomecompleto'
    ]) {
      const value = chapter.searchParams.get(key);

      if (value !== null) {
        mobileUrl.searchParams.set(key, value);
      }
    }

    const { html, url } = await getPage(
      mobileUrl.href,
      {
        ...headers,
        referer: chapterUrl
      }
    );

    const $ = parse(html);

    const pageCount = Number.parseInt(
      clean($('.maxpag').first().text()),
      10
    );

    const pageSlug =
      clean($('#nomemanga').attr('class')) ||
      mangaSlug;

    const pageChapter =
      clean($('.numcap').first().text()) ||
      chapter.searchParams.get('numcap');

    if (
      !Number.isInteger(pageCount) ||
      pageCount < 1 ||
      pageCount > 500
    ) {
      throw new Error(
        'AGCScanlation: invalid or missing page count'
      );
    }

    if (
      !/^[a-z0-9_-]+$/i.test(pageSlug) ||
      !/^[0-9]+(?:\.[0-9]+)?$/.test(pageChapter)
    ) {
      throw new Error(
        'AGCScanlation: invalid page identifiers'
      );
    }

    // Read the first image URL from the actual reader HTML.
    const firstImage = absolute(
      $('img.corrente').first().attr('src'),
      url
    );

    if (!firstImage) {
      throw new Error(
        'AGCScanlation: reader image URL not found'
      );
    }

    // Keep the actual image extension and URL pattern.
    const imageMatch = firstImage.match(
      /^(.*\/)\d+\.(jpg|jpeg|png|webp)(\?.*)?$/i
    );

    if (!imageMatch) {
      throw new Error(
        'AGCScanlation: unsupported reader image URL'
      );
    }

    const imageBase = imageMatch[1];
    const extension = imageMatch[2];
    const query = imageMatch[3] || '';

    // Return every page in the chapter.
    return Array.from(
      { length: pageCount },
      (_, index) =>
        `${imageBase}${index + 1}.${extension}${query}`
    );
  }
};
