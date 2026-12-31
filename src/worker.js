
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

    if (path === '/api/health') {
      return json({
        ok: true,
        service: 'MangaPlay API',
        providers: providers.map(p => p.id)
      });
    }

    if (path === '/api/sources') {
      return json(
        providers.map(({ id, label, language }) => ({
          id,
          label,
          language
        }))
      );
    }

    if (path === '/api/manga') {
      try {
        const q = String(url.searchParams.get('q') || '').trim();

        if (q.length > 100) {
          return json({ error: 'Search query too long' }, 400);
        }

        const source = url.searchParams.get('source');
        const selected = source
          ? providers.filter(p => p.id === source)
          : providers;

        if (source && !selected.length) {
          return json({ error: 'Unknown source' }, 404);
        }

        const results = await Promise.allSettled(
          selected.map(p => p.search(q))
        );

        const items = results.flatMap(r =>
          r.status === 'fulfilled' ? r.value : []
        );

        const errors = results.flatMap((r, i) => {
          if (r.status === 'rejected') {
            console.error(
              `Provider ${selected[i].id} failed:`,
              r.reason
            );

            return [{
              source: selected[i].id,
              message: String(r.reason?.message || r.reason)
            }];
          }

          return [];
        });

        return json({
          items: unique(
            items,
            x => `${(x.title || '').toLowerCase()}|${x.language || ''}`
          ),
          errors
        });

      } catch (error) {
        console.error('Search failed:', error);
        return json({ error: 'Search failed' }, 500);
      }
    }

    const chapterMatch = path.match(
      /^\/api\/manga\/([^/]+)\/([^/]+)\/chapters$/
    );

    if (chapterMatch) {
      try {
        const source = decodeURIComponent(chapterMatch[1]);
        const id = decodeURIComponent(chapterMatch[2]);
        const provider = byId(source);

        if (!provider) {
          return json({ error: 'Unknown source' }, 404);
        }

        return json({
          items: await provider.chapters(id)
        });

      } catch (error) {
        console.error('Chapters failed:', error);

        return json({
          error: 'Could not load chapters from this source'
        }, 502);
      }
    }

    const pagesMatch = path.match(
      /^\/api\/chapters\/([^/]+)\/pages$/
    );

    if (pagesMatch) {
      try {
        const source = decodeURIComponent(pagesMatch[1]);
        const provider = byId(source);

        if (!provider) {
          return json({ error: 'Unknown source' }, 404);
        }

        const id = url.searchParams.get('id') || '';

        if (!id) {
          return json({ error: 'Chapter id is required' }, 400);
        }

        return json({
          items: await provider.pages(id)
        });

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
          return json({ error: 'Image URL required' }, 400);
        }

        let target;

        try {
          target = new URL(imageUrl);
        } catch {
          return json({ error: 'Invalid image URL' }, 400);
        }

        if (target.protocol !== 'https:') {
          return json({
            error: 'Only HTTPS image URLs are allowed'
          }, 400);
        }

        // AGCScanlation
        const isAgcImage =
          target.hostname === 'www.agcscanlation.it' &&
          /\.(jpg|jpeg|png|webp|avif)$/i.test(target.pathname);

        // AceScans
        const isAceScansImage =
          target.hostname === 'acescans.com' &&
          /\.(jpg|jpeg|png|webp|avif)$/i.test(target.pathname);

        // AdonisFansub
        const isAdonisImage =
          (
            target.hostname === 'manga.adonisfansub.com' ||
            target.hostname.endsWith('.adonisfansub.com')
          ) &&
          /\.(jpg|jpeg|png|webp|avif)$/i.test(target.pathname);

        if (
          !isAgcImage &&
          !isAceScansImage &&
          !isAdonisImage
        ) {
          return json({ error: 'Invalid image URL' }, 400);
        }

        const upstream = await fetch(target.href, {
          headers: {
            'User-Agent': 'Mozilla/5.0',
            'Referer': `${target.origin}/`
          },
          redirect: 'follow'
        });

        if (!upstream.ok || !upstream.body) {
          return json({ error: 'Image unavailable' }, 502);
        }

        const finalUrl = new URL(upstream.url);

        const finalHostAllowed =
          (
            isAgcImage &&
            finalUrl.hostname === 'www.agcscanlation.it'
          ) ||
          (
            isAceScansImage &&
            finalUrl.hostname === 'acescans.com'
          ) ||
          (
            isAdonisImage &&
            (
              finalUrl.hostname === 'manga.adonisfansub.com' ||
              finalUrl.hostname.endsWith('.adonisfansub.com')
            )
          );

        if (
          !finalHostAllowed ||
          finalUrl.protocol !== 'https:'
        ) {
          return json({
            error: 'Invalid image redirect'
          }, 502);
        }

        const contentType =
          upstream.headers.get('Content-Type') || 'image/jpeg';

        if (!contentType.toLowerCase().startsWith('image/')) {
          return json({
            error: 'Upstream did not return an image'
          }, 502);
        }

        const headers = new Headers(corsHeaders);

        headers.set('Content-Type', contentType);
        headers.set('Cache-Control', 'public, max-age=86400');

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

    return json({ error: 'Not found' }, 404);
  }
};
