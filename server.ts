import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { createApiApp } from './src/server/app';
import {
  cleanupStaleChromiumLocksOnStartup,
  closeSharedBrowserContext,
} from './src/server/browser';
import { initializeScheduledFetcher } from './src/server/fetchers/orchestrator';
import {
  attachViewerUpgradeHandler,
  mountChallengeViewerRoutes,
  runViewerStartupSelfCheck,
} from './src/server/viewerProxy';

async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;
  cleanupStaleChromiumLocksOnStartup();

  const app = createApiApp();

  // Proxied live human-verification viewer (cookie-gated + single-use token)
  mountChallengeViewerRoutes(app);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { redirect: false }));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  const httpServer = http.createServer(app);
  attachViewerUpgradeHandler(httpServer);

  const shutdown = async () => {
    await closeSharedBrowserContext('Server shutdown').catch(() => {});
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGTERM', () => {
    void shutdown();
  });
  process.on('SIGINT', () => {
    void shutdown();
  });

  httpServer.listen(PORT, '0.0.0.0', async () => {
    console.log(`JobDeck listening on http://localhost:${PORT}`);
    try {
      await runViewerStartupSelfCheck(PORT);
      console.log('Challenge viewer startup check passed (no redirect loops).');
    } catch (err) {
      console.error('Challenge viewer startup self-check FAILED:', err);
      process.exit(1);
    }
    void initializeScheduledFetcher();
  });
}

startServer().catch((err) => {
  console.error('Failed to start JobDeck server:', err);
  process.exit(1);
});
