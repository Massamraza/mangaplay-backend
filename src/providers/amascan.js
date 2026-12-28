
import { getPage, parse, absolute } from './utils.js';

const base = 'https://amascan.com';

function decodeImageUrl(src, pageUrl) {
  if (!src) return '';

  try {
    const encoded = src.split('://').pop();
    const binary = atob(encoded);
    const bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
    const decoded = new TextDecoder().decode(bytes);

    if (/^https?:\/\//i.test(decoded)) {
      return decoded;
    }
  } catch {
    // Use the original URL if decoding fails.
  }

  return absolute(src, pageUrl);
}

export const amascan = {
  id: 'amascan',
  label: 'AMAScan',
  language: 'pt',

  async search(q = '') {
    const { html, url } = await getPage(
      `${base}/changeMangaList?type=text`,
      { 'x-requested-with': 'XMLHttpRequest' }
    );

    const $ = parse(html);

    return $('ul.manga-list li a')
      .map((_, el) => ({
        id: absolute($(el).attr('href'), url),
        title: $(el).text().trim(),
        source: this.id,
        language: 'pt'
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

    return $('ul.chapters li h5.chapter-title-rtl')
      .map((_, el) => {
        const a = $(el).is('a') ? $(el) : $(el).find('a').first();

        return {
          id: absolute(a.attr('href'), url),
          title: $(el).text().replace(/\s*:\s*$/, '').trim(),
          source: this.id,
          language: 'pt'
        };
      })
      .get()
      .filter(x => x.id);
  },

  async pages(chapterId) {
    const { html, url } = await getPage(absolute(chapterId, base));
    const $ = parse(html);

    return $('div#all source.img-responsive')
      .map((_, el) => {
        const src =
          $(el).attr('data-src') ||
          $(el).attr('src') ||
          '';

        return decodeImageUrl(src, url);
      })
      .get()
      .filter(Boolean);
  }
};
