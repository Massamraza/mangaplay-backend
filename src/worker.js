
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';

import { httpServerHandler } from 'cloudflare:node';
import { createServer } from 'node:http';

import { providers, byId } from './providers/index.js';
import { unique } from './providers/utils.js';

const app = express();

// Security
app.use(helmet());

// CORS
app.use(cors());

// JSON
app.use(express.json({ limit: '100kb' }));

// Rate limiting
app.use('/api', rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false
}));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'MangaPlay API',
    providers: providers.map(p => p.id)
  });
});

// Available sources
app.get('/api/sources', (_req, res) => {
  res.json(
    providers.map(({ id, label, language }) => ({
      id,
      label,
      language
    }))
  );
});

// Search manga
app.get('/api/manga', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();

    if (q.length > 100) {
      return res.status(400).json({
        error: 'Search query too long'
      });
    }

    const selected = req.query.source
      ? providers.filter(p => p.id === req.query.source)
      : providers;

    if (req.query.source && !selected.length) {
      return res.status(404).json({
        error: 'Unknown source'
      });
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

    res.json({
      items: unique(
        items,
        x => `${x.title.toLowerCase()}|${x.language || ''}`
      ),
      errors
    });

  } catch {
    res.status(500).json({
      error: 'Search failed'
    });
  }
});

// Manga chapters
app.get('/api/manga/:source/:id/chapters', async (req, res) => {
  try {
    const p = byId(req.params.source);

    if (!p) {
      return res.status(404).json({
        error: 'Unknown source'
      });
    }

    const id = decodeURIComponent(req.params.id);

    res.json({
      items: await p.chapters(id)
    });

  } catch {
    res.status(502).json({
      error: 'Could not load chapters from this source'
    });
  }
});

// Chapter pages
app.get('/api/chapters/:source/pages', async (req, res) => {
  try {
    const p = byId(req.params.source);

    if (!p) {
      return res.status(404).json({
        error: 'Unknown source'
      });
    }

    const id = String(req.query.id || '');

    if (!id) {
      return res.status(400).json({
        error: 'Chapter id is required'
      });
    }

    res.json({
      items: await p.pages(id)
    });

  } catch {
    res.status(502).json({
      error: 'Could not load chapter pages from this source'
    });
  }
});

// Cloudflare Worker handler
const server = createServer(app);

export default httpServerHandler(server);
