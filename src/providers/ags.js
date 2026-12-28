
import { getPage, parse, absolute } from './utils.js';

const base = 'https://agscomics.com';

export const ags = {
  id: 'ags',
  label: 'AGS (Animated Glitched Scans)',
  language: 'en',

  async search(q = '') {
    const { html, url } = await getPage(`${base}/series/?list`);
    const $ = parse(html);

    return $('div#content div.soralist ul li a.series')
      .map((_, el) => ({
        id: absolute($(el).attr('href'), url),
        title: ($(el).attr('title') || $(el).text()).trim(),
        source: this.id,
        language: 'en'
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

    return $('div#chapterlist ul li div.eph-num a')
      .map((_, el) => {
        const node = $(el).find('span.chapternum').first();

        return {
          id: absolute($(el).attr('href'), url),
          title: (node.length ? node.text() : $(el).text()).trim(),
          source: this.id,
          language: 'en'
        };
      })
      .get();
  },

  async pages(chapterId) {
    const { html, url } = await getPage(
      absolute(chapterId, base),
      { referer: base }
    );

    const $ = parse(html);

    return $('div#readerarea img[src]:not([src=""])')
      .map((_, el) =>
        absolute(
          $(el).attr('data-lazy-src') ||
          $(el).attr('data-src') ||
          $(el).attr('original') ||
          $(el).attr('src'),
          url
        )
      )
      .get()
      .filter(Boolean);
  }
};
