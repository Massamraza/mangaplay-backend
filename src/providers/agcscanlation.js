
import { getPage, parse, absolute } from './utils.js';

const base = 'https://www.agcscanlation.it';

export const agcscanlation = {
  id: 'agcscanlation',
  label: 'AGCScanlation',
  language: 'it',

  // Search manga
  async search(q = '') {
    const { html, url } = await getPage(
      `${base}/serie.php`
    );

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

  // Get manga chapters
  async chapters(mangaId) {
    const mangaUrl = absolute(mangaId, base);
    const { html, url } = await getPage(mangaUrl);

    const $ = parse(html);

    return $('div.capitoli_cont > a')
      .map((_, el) => ({
        id: absolute(
          $(el).attr('href'),
          url
        ),
        title: $(el).text().trim(),
        source: this.id,
        language: 'it'
      }))
      .get()
      .filter(x => x.id)
      .reverse();
  },

  // Get chapter pages
  async pages(chapterId) {
    const chapterUrl = absolute(chapterId, base);

    const { html, url } = await getPage(chapterUrl);

    const $ = parse(html);

    return $('div.centrailcorrente > source')
      .map((_, el) => {
        const src =
          $(el).attr('data-src') ||
          $(el).attr('src');

        return absolute(src, url);
      })
      .get()
      .filter(Boolean);
  }
};
