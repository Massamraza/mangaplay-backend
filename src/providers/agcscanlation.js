
import { getPage, parse, absolute } from './utils.js';

const base = 'https://www.agcscanlation.it';

export const agcscanlation = {
  id: 'agcscanlation',
  label: 'AGCScanlation',
  language: 'it',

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
        x.title &&
        x.title.toLowerCase().includes(q.toLowerCase())
      );
  },

  async chapters(mangaId) {
    const { html, url } = await getPage(absolute(mangaId, base));
    const $ = parse(html);

    return $('div.capitoli_cont > a')
      .map((_, el) => ({
        id: absolute($(el).attr('href'), url)
          .replace('reader.php', 'readerr.php'),
        title: $(el).text().trim(),
        source: this.id,
        language: 'it'
      }))
      .get()
      .reverse();
  },

  async pages(chapterId) {
    const { html, url } = await getPage(absolute(chapterId, base));
    const $ = parse(html);

    return $('div.centrailcorrente > source')
      .map((_, el) => absolute($(el).attr('src'), url))
      .get();
  }
};
