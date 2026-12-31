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
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function scoreMatch(query, title) {
  const q = normalize(query);
  const t = normalize(title);

  if (!q || !t) return 0;
  if (q === t) return 100;
  if (t.includes(q)) return 95;
  if (q.includes(t)) return 90;

  const words = q.split(' ');
  const titleWords = t.split(' ');

  const matched = words.filter(word =>
    titleWords.some(item =>
      item.includes(word) || word.includes(item)
    )
  ).length;

  return Math.round((matched / words.length) * 80);
}

function getPoster($, element, pageUrl) {
  const node = $(element);

  const image = node.find('img').first();

  const raw =
    image.attr('data-src') ||
    image.attr('data-lazy-src') ||
    image.attr('data-original') ||
    image.attr('src') ||
    node.attr('data-src');

  return absolute(raw, pageUrl);
}

export const agcscanlation = {
  id: 'agcscanlation',
  label: 'AGCScanlation',
  language: 'it',

  async search(query = '') {
    const { html, url } = await getPage(
      `${base}/serie.php`
    );

    const $ = parse(html);
    const results = [];
    const seen = new Set();

    // Old and alternative catalogue selectors
    const selectors = [
      'div.containerprogetti > div.manga > a',
      'a[href*="progetto.php"]',
      'a[href*="serie.php"]'
    ];

    const elements = $(selectors.join(','));

    elements.each((_, element) => {
      const node = $(element);

      const id = absolute(
        node.attr('href'),
        url
      );

      if (!id || seen.has(id)) return;

      const title = clean(
        node.attr('title') ||
        node.find('[title]').first().attr('title') ||
        node.find('.nomeserie span').first().text() ||
        node.find('img').attr('alt') ||
        node.text()
      );

      if (!title) return;

      const score = query
        ? scoreMatch(query, title)
        : 100;

      if (query && score < 55) return;

      seen.add(id);

      results.push({
        id,
        title,
        image: getPoster($, element, url),
        source: 'agcscanlation',
        language: 'it'
      });
    });

    return results.sort((a, b) =>
      scoreMatch(query, b.title) -
      scoreMatch(query, a.title)
    );
  },

  async chapters(mangaId) {
    const mangaUrl = absolute(mangaId, base);
    const { html, url } = await getPage(mangaUrl);
    const $ = parse(html);

    return $('div.capitoli_cont > a')
      .map((_, element) => ({
        id: absolute($(element).attr('href'), url),
        title: clean($(element).text()),
        source: 'agcscanlation',
        language: 'it'
      }))
      .get()
      .filter(item => item.id)
      .reverse();
  },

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

    $('img').each((_, element) => {
      const node = $(element);

      const raw =
        node.attr('data-src') ||
        node.attr('data-lazy-src') ||
        node.attr('data-original') ||
        node.attr('src');

      const imageUrl = absolute(raw, url);

      if (!imageUrl) return;

      try {
        const parsed = new URL(imageUrl);

        if (
          parsed.hostname === 'www.agcscanlation.it' &&
          /\/cap\./i.test(parsed.pathname) &&
          /\.(jpg|jpeg|png|webp)$/i.test(parsed.pathname)
        ) {
          images.push(imageUrl);
        }
      } catch {}
    });

    return [...new Set(images)];
  }
};
