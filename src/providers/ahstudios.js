
import { getPage, postPage, parse, absolute } from './utils.js';

const base = 'https://ahstudios.net';

export const ahstudios = {
  id: 'ahstudios',
  label: 'A.H Studio',
  language: 'es',

  async search(q = '') {
    const found = [];

    for (let page = 0; page < 4; page++) {
      const form = new URLSearchParams({
        action: 'madara_load_more',
        template: 'madara-core/content/content-archive',
        page: String(page),
        'vars[paged]': '0',
        'vars[post_type]': 'wp-manga',
        'vars[posts_per_page]': '250'
      });

      const { html, url } = await postPage(
        `${base}/wp-admin/admin-ajax.php`,
        form.toString(),
        {
          'content-type': 'application/x-www-form-urlencoded',
          'x-referer': base
        }
      );

      const $ = parse(html);
      const nodes = $('div.post-title h3 a, div.post-title h5 a');

      if (!nodes.length) break;

      nodes.each((_, el) => {
        found.push({
          id: absolute($(el).attr('href'), url),
          title: $(el).text().trim(),
          source: 'ahstudios',
          language: 'es'
        });
      });
    }

    return found.filter(x =>
      x.title && x.title.toLowerCase().includes(q.toLowerCase())
    );
  },

  async chapters(mangaId) {
    const { html, url } = await getPage(absolute(mangaId, base));
    const $ = parse(html);

    let nodes = $('li.wp-manga-chapter > a');

    if (!nodes.length) {
      const holder = $('[id^="manga-chapters-holder"][data-id]').first();

      if (holder.length) {
        const endpoint = absolute(
          `${mangaId.replace(/\/$/, '')}/ajax/chapters/`,
          base
        );

        const result = await getPage(endpoint, {
          'x-requested-with': 'XMLHttpRequest',
          referer: url
        });

        const $$ = parse(result.html);
        nodes = $$('li.wp-manga-chapter > a');

        return nodes.map((_, el) => ({
          id: absolute($$(el).attr('href'), result.url),
          title: $$(el).text().trim(),
          source: 'ahstudios',
          language: 'es'
        })).get();
      }
    }

    return nodes.map((_, el) => ({
      id: absolute($(el).attr('href'), url),
      title: $(el).text().trim(),
      source: 'ahstudios',
      language: 'es'
    })).get();
  },

  async pages(chapterId) {
    const target = new URL(absolute(chapterId, base));
    target.searchParams.set('style', 'list');

    let { html, url } = await getPage(target.href);
    let $ = parse(html);

    if (!$('div.page-break source').length) {
      target.searchParams.delete('style');
      ({ html, url } = await getPage(target.href));
      $ = parse(html);
    }

    return $('div.page-break source')
      .map((_, el) => absolute(
        $(el).attr('data-src') ||
        $(el).attr('data-url') ||
        $(el).attr('src'),
        url
      ))
      .get()
      .filter(Boolean);
  }
};
