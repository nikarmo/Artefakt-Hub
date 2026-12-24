import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { app } from './server/app.ts';

// `npm start` passes --production, so hosting without NODE_ENV never exposes the dev server.
const isProduction =
  process.env['NODE_ENV'] === 'production' || process.argv.includes('--production');

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  const httpServer = http.createServer(app);

  if (isProduction) {
    const distPath = path.resolve('dist');
    if (!fs.existsSync(path.join(distPath, 'index.html'))) {
      console.error('Brak katalogu dist/. Uruchom najpierw: npm run build');
      process.exit(1);
    }
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`ArtefaktHub server listening on http://0.0.0.0:${port}`);
  });
}

void startServer();
