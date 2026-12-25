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

  try {
    const pathOnly = (req.url || '').split('?')[0];
    const isLightweightRoute =
      pathOnly === '/api/bootstrap' ||
      pathOnly === '/api/auth/me' ||
      pathOnly === '/api/auth/register-union' ||
      pathOnly === '/api/auth/register-user' ||
      pathOnly === '/api/auth/login' ||
      pathOnly === '/api/auth/logout' ||
      pathOnly === '/api/auth/forgot-password' ||
      pathOnly === '/api/union/dashboard' ||
      pathOnly === '/api/union/attendance/records' ||
      pathOnly === '/api/main-admin/status' ||
      pathOnly === '/api/main-admin/login' ||
      pathOnly === '/api/main-admin/overview' ||
      pathOnly === '/api/main-admin/users' ||
      pathOnly === '/api/main-admin/supabase-sql' ||
      pathOnly === '/api/main-admin/supabase-status' ||
      pathOnly === '/api/main-admin/attendance/teachers' ||
      pathOnly === '/api/main-admin/attendance/records' ||
      pathOnly === '/api/main-admin/attendance/month' ||
      /^\/api\/main-admin\/attendance\/records\/[^/]+$/.test(pathOnly) ||
      pathOnly === '/api/main-admin/directors' ||
      /^\/api\/main-admin\/directors\/[^/]+$/.test(pathOnly) ||
      (req.method === 'PATCH' && /^\/api\/main-admin\/users\/[^/]+\/approval$/.test(pathOnly)) ||
      (req.method === 'DELETE' && /^\/api\/main-admin\/users\/[^/]+$/.test(pathOnly)) ||
      (req.method === 'DELETE' && /^\/api\/main-admin\/unions\/[^/]+\/users\/[^/]+$/.test(pathOnly)) ||
      (req.method === 'POST' && /^\/api\/main-admin\/unions\/[^/]+\/reset$/.test(pathOnly)) ||
      (req.method === 'PATCH' && /^\/api\/main-admin\/unions\/[^/]+\/toggle-block$/.test(pathOnly)) ||
      (req.method === 'GET' && /^\/api\/main-admin\/unions\/[^/]+$/.test(pathOnly));

    if (!isLightweightRoute) {
      await store.ensureReady();
    }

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
  } catch (err: unknown) {
    if (!res.headersSent) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'সার্ভার অনুরোধ প্রক্রিয়াকরণে সমস্যা হয়েছে।',
      });
    }
  }
}
