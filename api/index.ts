import type { Request, Response } from 'express';
import { createApiApp } from '../server.ts';
import { store } from '../src/server/store.ts';

const app = createApiApp();

export default async function handler(req: Request, res: Response): Promise<void> {
  // Reconstruct original /api/* path when Vercel rewrites /api/(.*) -> /api/index?__vercel_path=$1
  try {
    const parsed = new URL(req.url || '/', 'http://localhost');
    if (parsed.searchParams.has('__vercel_path')) {
      const subPath = (parsed.searchParams.get('__vercel_path') || '').replace(/^\/+/, '');
      parsed.searchParams.delete('__vercel_path');
      const qs = parsed.searchParams.toString();
      req.url = `/api/${subPath}${qs ? `?${qs}` : ''}`;
      delete (req as unknown as { _parsedUrl?: unknown })._parsedUrl;
    }
  } catch {
    // keep original req.url if URL parsing fails
  }

  await store.ensureReady();
  await new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    res.once('finish', done);
    res.once('close', done);
    app(req, res);
  });
  await store.flushSync();
}
