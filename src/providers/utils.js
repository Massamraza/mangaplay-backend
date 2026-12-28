
import * as cheerio from 'cheerio';

export async function getPage(url, headers = {}, requestOptions = {}) {
  const controller = new AbortController();

  const timer = setTimeout(() => {
    controller.abort();
  }, 15000);

  try {
    const response = await fetch(url, {
      ...requestOptions,
      signal: controller.signal,
      headers: {
        'user-agent': 'Mozilla/5.0 (compatible; MangaPlay/1.0)',
        'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        ...headers,
        ...(requestOptions.headers || {})
      },
      redirect: 'follow'
    });

    if (!response.ok) {
      throw new Error(`Source returned HTTP ${response.status}`);
    }

    return {
      html: await response.text(),
      url: response.url
    };

  } finally {
    clearTimeout(timer);
  }
}

export function parse(html) {
  return cheerio.load(html);
}

export function absolute(href, base) {
  if (!href) return '';

  try {
    return new URL(href, base).href;
  } catch {
    return '';
  }
}

export function unique(items, key = x => (x.title || '').toLowerCase()) {
  const seen = new Set();

  return items.filter(item => {
    const k = key(item);

    if (!k || seen.has(k)) return false;

    seen.add(k);
    return true;
  });
}

export async function postPage(url, body, headers = {}) {
  return getPage(url, headers, {
    method: 'POST',
    body
  });
}
