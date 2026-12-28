
import { getPage, parse, absolute } from './utils.js';

const base = 'https://www.agcscanlation.it';

export const agcscanlation = {
  id: 'agcscanlation',
  label: 'AGCScanlation',
  language: 'it',

  // SEARCH MANGA
  async search(q = '') {
    const { html, url } = await getPage(`${base}/serie.php`);
    const $ = parse(html);

    return $('div.containerprogetti > div.manga > a')
      .map((_, el) => ({
        id: absolute($(el).attr('href'), url),
        title: $(el)
          .find('.nomeserie span')
          .first()
          .text()
          .trim(),
        source: this.id,
        language: 'it'
      }))
      .get()
      .filter(x =>
        x.id &&
        x.title &&
        x.title.toLowerCase().includes(q.toLowerCase())
      );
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

    // 1. Extract image URLs already present in the HTML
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

    // 2. Discover numbered JPG pages
    const prefix =
      `${base}/${mangaName}/cap.${chapterNumber}/`;

    for (let page = 1; page <= 200; page++) {
      const imageUrl = `${prefix}${page}.jpg`;

      try {
        let response = await fetch(imageUrl, {
          method: 'HEAD',
          redirect: 'follow'
        });

        // Fallback for servers that do not support HEAD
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
