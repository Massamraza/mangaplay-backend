
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';

import { providers, byId } from './providers/index.js';
import { unique } from './providers/utils.js';

const app = express();

// SECURITY
app.use(helmet());

app.use(cors({
  origin: process.env.ALLOWED_ORIGIN?.split(',') || true
}));

app.use(express.json({
  limit: '100kb'
}));

// RATE LIMIT
app.use('/api', rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false
}));

// HEALTH CHECK
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'MangaPlay API',
    providers: providers.map(p => p.id)
  });
});

// GET SOURCES
app.get('/api/sources', (_req, res) => {
  res.json(
    providers.map(({ id, label, language }) => ({
      id,
      label,
      language
    }))
  );
});

// SEARCH MANGA
app.get('/api/manga', async (req, res) => {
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
});

// GET MANGA CHAPTERS
app.get('/api/manga/:source/:id/chapters', async (req, res) => {
  const p = byId(req.params.source);

  if (!p) {
    return res.status(404).json({
      error: 'Unknown source'
    });
  }

  try {
    const id = decodeURIComponent(req.params.id);

    const items = await p.chapters(id);

    res.json({
      items
    });

  } catch (error) {
    console.error(
      `[${req.params.source}] Chapters error:`,
      error
    );

    res.status(502).json({
      error: 'Could not load chapters from this source',
      details: error.message || String(error)
    });
  }
});

// GET CHAPTER READER PAGES
app.get('/api/chapters/:source/pages', async (req, res) => {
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

  try {
    const items = await p.pages(id);

    res.json({
      items
    });

  } catch (error) {
    console.error(
      `[${req.params.source}] Reader error:`,
      error
    );

    res.status(502).json({
      error: 'Could not load chapter pages',
      details: error.message || String(error)
    });
  }
});

// 404
app.use((_req, res) => {
  res.status(404).json({
    error: 'Route not found'
  });
});

// SERVER
const port = Number(process.env.PORT || 3000);

app.listen(port, '0.0.0.0', () => {
  console.log(
    `MangaPlay API running on http://127.0.0.1:${port}`
  );

  console.log(
    'Active providers:',
    providers.map(p => p.id).join(', ')
  );
});
