import { providers, byId } from './providers/index.js';
import { unique } from './providers/utils.js';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type'
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8'
    }
  });
}

// Only allow image hosts used by the existing MangaPlay sources.
function isAllowedImageHost(hostname) {
  const host = hostname.toLowerCase();

  return (
    host === 'www.agcscanlation.it' ||

    host === 'acescans.com' ||
    host === 'www.acescans.com' ||
    host === 'media.acescans.com' ||
    host.endsWith('.acescans.com') ||

    host === 'manga.adonisfansub.com' ||
    host.endsWith('.adonisfansub.com') ||

    host === 'lh3.googleusercontent.com' ||
    host === 'lh4.googleusercontent.com'
  );
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: corsHeaders
      });
    }

    if (request.method !== 'GET') {
      return json({ error: 'Method not allowed' }, 405);
    }

    // HEALTH CHECK
    if (path === '/api/health') {
      return json({
        ok: true,
        service: 'MangaPlay API',
        providers: providers.map(p => p.id)
      });
    }

    // SOURCES
    if (path === '/api/sources') {
      return json(
        providers.map(({ id, label, language }) => ({
          id,
          label,
          language
        }))
      );
    }

    // MANGA SEARCH
    if (path === '/api/manga') {
      try {
        const q = String(
          url.searchParams.get('q') || ''
        ).trim();

        if (q.length > 100) {
          return json({
            error: 'Search query too long'
          }, 400);
        }

        const source = url.searchParams.get('source');

        const selected = source
          ? providers.filter(p => p.id === source)
          : providers;

        if (source && !selected.length) {
          return json({
            error: 'Unknown source'
          }, 404);
        }

        const results = await Promise.allSettled(
          selected.map(p => p.search(q))
        );

        const items = results.flatMap(result =>
          result.status === 'fulfilled'
            ? result.value
            : []
        );

        const errors = results.flatMap((result, index) => {
          if (result.status === 'rejected') {
            console.error(
              `Provider ${selected[index].id} failed:`,
              result.reason
            );

            return [{
              source: selected[index].id,
              message: String(
                result.reason?.message || result.reason
              )
            }];
          }

          return [];
        });

        return json({
          items: unique(
            items,
            item =>
              `${(item.title || '').toLowerCase()}|${item.language || ''}`
          ),
          errors
        });

      } catch (error) {
        console.error('Search failed:', error);

        return json({
          error: 'Search failed'
        }, 500);
      }
    }

    // MANGA CHAPTERS
    const chapterMatch = path.match(
      /^\/api\/manga\/([^/]+)\/([^/]+)\/chapters$/
    );

    if (chapterMatch) {
      try {
        const source = decodeURIComponent(chapterMatch[1]);
        const id = decodeURIComponent(chapterMatch[2]);

        const provider = byId(source);

        if (!provider) {
          return json({
            error: 'Unknown source'
          }, 404);
        }

        const items = await provider.chapters(id);

        return json({ items });

      } catch (error) {
        console.error('Chapters failed:', error);

        return json({
          error: 'Could not load chapters from this source'
        }, 502);
      }
    }

    // CHAPTER PAGES
    const pagesMatch = path.match(
      /^\/api\/chapters\/([^/]+)\/pages$/
    );

    if (pagesMatch) {
      try {
        const source = decodeURIComponent(pagesMatch[1]);
        const provider = byId(source);

        if (!provider) {
          return json({
            error: 'Unknown source'
          }, 404);
        }

        const id = url.searchParams.get('id') || '';

        if (!id) {
          return json({
            error: 'Chapter id is required'
          }, 400);
        }

        const items = await provider.pages(id);

        return json({ items });

      } catch (error) {
        console.error('Chapter pages failed:', error);

        return json({
          error: 'Could not load chapter pages from this source'
        }, 502);
      }
    }

    // IMAGE PROXY
    if (path === '/api/image') {
      try {
        const imageUrl = url.searchParams.get('url');

        if (!imageUrl) {
          return json({
            error: 'Image URL required'
          }, 400);
        }

        let target;

        try {
          target = new URL(imageUrl);
        } catch {
          return json({
            error: 'Invalid image URL'
          }, 400);
        }

        if (target.protocol !== 'https:') {
          return json({
            error: 'Only HTTPS image URLs are allowed'
          }, 400);
        }

        // Check original image host.
        if (!isAllowedImageHost(target.hostname)) {
          return json({
            error: 'Image host not allowed'
          }, 400);
        }

        const upstream = await fetch(target.href, {
          headers: {
            'User-Agent': 'Mozilla/5.0',
            'Referer': `${target.origin}/`,
            'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8'
          },
          redirect: 'follow'
        });

        if (!upstream.ok || !upstream.body) {
          return json({
            error: 'Image unavailable'
          }, 502);
        }

        // Validate the final redirect destination too.
        let finalUrl;

        try {
          finalUrl = new URL(upstream.url);
        } catch {
          return json({
            error: 'Invalid image redirect'
          }, 502);
        }

        if (
          finalUrl.protocol !== 'https:' ||
          !isAllowedImageHost(finalUrl.hostname)
        ) {
          return json({
            error: 'Image redirect host not allowed'
          }, 502);
        }

        const contentType =
          upstream.headers.get('Content-Type') || '';

        if (!contentType.toLowerCase().startsWith('image/')) {
          return json({
            error: 'Upstream did not return an image'
          }, 502);
        }

        const headers = new Headers(corsHeaders);

        headers.set('Content-Type', contentType);
        headers.set(
          'Cache-Control',
          'public, max-age=86400'
        );

        const contentLength =
          upstream.headers.get('Content-Length');

        if (contentLength) {
          headers.set('Content-Length', contentLength);
        }

        return new Response(upstream.body, {
          status: 200,
          headers
        });

      } catch (error) {
        console.error('Image stream failed:', error);

        return json({
          error: 'Image streaming failed'
        }, 502);
      }
    }

    return json({
      error: 'Not found'
    }, 404);
  }
};