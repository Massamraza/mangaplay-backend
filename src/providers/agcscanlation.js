
import { getPage, parse, absolute, unique } from './utils.js';

const base = 'https://www.agcscanlation.it';

const headers = {
  referer: `${base}/`,
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36'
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

      const id = absolute(
        node.attr('href'),
        url
      );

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
      throw new Error(
        'Invalid AGCScanlation manga URL'
      );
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

      const id = absolute(
        node.attr('href'),
        url
      );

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

  // GET CHAPTER PAGES
  async pages(chapterId) {
    const chapterUrl = absolute(chapterId, base);

    if (!validChapterUrl(chapterUrl)) {
      throw new Error(
        'Invalid AGCScanlation chapter URL'
      );
    }

    const chapter = new URL(chapterUrl);

    const mangaSlug =
      chapter.searchParams.get('nome');

    const chapterNumber =
      chapter.searchParams.get('numcap');

    // First try the original desktop reader.
    const desktop = await getPage(
      chapterUrl,
      headers
    );

    let $ = parse(desktop.html);

    let pageCount = Number.parseInt(
      clean($('.maxpag').first().text()),
      10
    );

    let pageSlug =
      clean($('#nomemanga').attr('class')) ||
      mangaSlug;

    let pageChapter =
      clean($('.numcap').first().text()) ||
      chapterNumber;

    let readerUrl = desktop.url;

    // If desktop reader does not expose page count,
    // try the mobile reader.
    if (
      !Number.isInteger(pageCount) ||
      pageCount < 1 ||
      pageCount > 500
    ) {
      const mobileUrl = new URL(
        '/mob/reader.php',
        base
      );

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

      const mobile = await getPage(
        mobileUrl.href,
        {
          ...headers,
          referer: chapterUrl
        }
      );

      $ = parse(mobile.html);
      readerUrl = mobile.url;

      pageCount = Number.parseInt(
        clean($('.maxpag').first().text()),
        10
      );

      pageSlug =
        clean($('#nomemanga').attr('class')) ||
        mangaSlug;

      pageChapter =
        clean($('.numcap').first().text()) ||
        chapterNumber;
    }

    if (
      !Number.isInteger(pageCount) ||
      pageCount < 1 ||
      pageCount > 500
    ) {
      throw new Error(
        'AGCScanlation did not expose a valid page count.'
      );
    }

    if (
      !/^[a-z0-9_-]+$/i.test(pageSlug) ||
      !/^[0-9]+(?:\.[0-9]+)?$/.test(pageChapter)
    ) {
      throw new Error(
        'Invalid AGCScanlation page identifiers.'
      );
    }

    // Use the image path exposed by the reader when available.
    const imageSrc = absolute(
      $('img.corrente').first().attr('src'),
      readerUrl
    );

    let imagePattern = null;

    if (imageSrc) {
      const escapedSlug = pageSlug.replace(
        /[.*+?^${}()|[\]\\]/g,
        '\\$&'
      );

      const escapedChapter = pageChapter.replace(
        /[.*+?^${}()|[\]\\]/g,
        '\\$&'
      );

      const pattern = new RegExp(
        `/${escapedSlug}/cap\\.${escapedChapter}/\\d+\\.(jpg|jpeg|png|webp)(?:\\?.*)?$`,
        'i'
      );

      if (pattern.test(imageSrc)) {
        imagePattern = imageSrc.replace(
          /\/\d+\.(jpg|jpeg|png|webp)(\?.*)?$/i,
          '/{page}.$1$2'
        );
      }
    }

    // AGC reader uses this page naming convention.
    const pageUrl = index => {
      if (imagePattern) {
        return imagePattern.replace(
          '{page}',
          String(index)
        );
      }

      return absolute(
        `../${pageSlug}/cap.${pageChapter}/${index}.jpg`,
        readerUrl
      );
    };

    return Array.from(
      { length: pageCount },
      (_, index) => pageUrl(index + 1)
    );
  }
};
