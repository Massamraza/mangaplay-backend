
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
        title: $(el).find('.nomeserie span').first().text().trim(),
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
      return [];
    }

    const images = [];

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

    return [...new Set(images)];
  }
};
