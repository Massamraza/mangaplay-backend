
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

    // Health check
    if (path === '/api/health') {
      return json({
        ok: true,
        service: 'MangaPlay API',
        providers: providers.map(p => p.id)
      });
    }

    // Available sources
    if (path === '/api/sources') {
      return json(
        providers.map(({ id, label, language }) => ({
          id,
          label,
          language
        }))
      );
    }

    // Search manga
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

        const errors = results.flatMap((r, i) =>
          r.status === 'rejected'
            ? [{
                source: selected[i].id,
                message: 'Source unavailable right now'
              }]
            : []
        );

        return json({
          items: unique(
            items,
            x => `${(x.title || '').toLowerCase()}|${x.language || ''}`
          ),
          errors
        });

      } catch {
        return json({ error: 'Search failed' }, 500);
      }
    }

    // Manga chapters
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

      } catch {
        return json({
          error: 'Could not load chapters from this source'
        }, 502);
      }
    }

    // Chapter pages
    if (path === '/api/chapters/amascan/pages' ||
        path.startsWith('/api/chapters/')) {
      try {
        const parts = path.split('/');
        const source = parts[3];

        if (parts.length !== 5 || parts[4] !== 'pages') {
          return json({ error: 'Not found' }, 404);
        }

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

      } catch {
        return json({
          error: 'Could not load chapter pages from this source'
        }, 502);
      }
    }

    return json({ error: 'Not found' }, 404);
  }
};
