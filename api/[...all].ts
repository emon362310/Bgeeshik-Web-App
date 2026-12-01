import type { Request, Response } from 'express';
import { createApiApp } from '../server.ts';
import { store } from '../src/server/store.ts';

const app = createApiApp();

export default async function handler(req: Request, res: Response): Promise<void> {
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
