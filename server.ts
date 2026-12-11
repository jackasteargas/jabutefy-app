import 'dotenv/config';
import http from 'http';
import fs from 'fs';
import path from 'path';
import express from 'express';
import { lt } from 'drizzle-orm';
import { createServer as createViteServer } from 'vite';
import { db } from './src/db/index.ts';
import { stories } from './src/db/schema.ts';
import { registerAuthRoutes } from './src/server/routes/authRoutes.ts';
import { registerSocialRoutes } from './src/server/routes/socialRoutes.ts';
import { registerVideoRoutes } from './src/server/routes/videoRoutes.ts';
import { registerCommunityRoutes } from './src/server/routes/communityRoutes.ts';
import { registerAdminRoutes } from './src/server/routes/adminRoutes.ts';
import { registerMediaRoutes } from './src/server/media.ts';
import { setupWebSocketServer } from './src/server/ws.ts';
import { openApiSpec } from './src/server/openapi.ts';

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '4mb' }));

  // Basic security headers (avoiding X-Frame-Options because AI Studio runs inside an iframe)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'jabutefy-api' });
  });

  app.get('/api/docs', (_req, res) => {
    res.json(openApiSpec);
  });

  registerAuthRoutes(app);
  registerMediaRoutes(app);
  registerSocialRoutes(app);
  registerVideoRoutes(app);
  registerCommunityRoutes(app);
  registerAdminRoutes(app);

  // Background story cleanup every 15 minutes (removes stories expired > 24h ago)
  const cleanupTimer = setInterval(async () => {
    try {
      const cutoff = new Date(Date.now() - 24 * 3_600_000);
      await db.delete(stories).where(lt(stories.expiresAt, cutoff));
    } catch {
      // Non-fatal background task
    }
  }, 15 * 60_000);
  cleanupTimer.unref();

  const server = http.createServer(app);
  server.requestTimeout = 300_000;
  setupWebSocketServer(server);

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  const portArgIdx = process.argv.findIndex((a) => a === '--port' || a.startsWith('--port='));
  let cliPort: number | undefined;
  if (portArgIdx !== -1) {
    const arg = process.argv[portArgIdx];
    const raw = arg.includes('=') ? arg.split('=')[1] : process.argv[portArgIdx + 1];
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed > 0) cliPort = parsed;
  }

  const PORT = cliPort ?? (isProd ? Number(process.env.PORT || 3000) : 3000);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Jabutefy server listening on port ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
