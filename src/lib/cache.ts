// Unified client-side cache with in-memory layer, localStorage persistence,
// TTL expiration, in-flight request deduplication, and strict per-user / admin isolation.

interface CacheEnvelope<T> {
  data: T;
  ts: number;
  ttlMs: number;
}

const memoryCache = new Map<string, CacheEnvelope<unknown>>();
const inflightRequests = new Map<string, Promise<unknown>>();

const STORAGE_PREFIX = 'bgk_cache_v2_';

export const CACHE_KEYS = {
  bootstrap: 'public:bootstrap',
  adminStatus: 'admin:status',
  adminOverview: 'admin:overview',
  adminUsers: 'admin:users',
  adminTeachers: 'admin:teachers',
  adminSql: 'admin:sql',
  adminUnion: (unionId: string) => `admin:union:${unionId}`,
  adminAttendance: (filterKey: string) => `admin:att:${filterKey}`,
  userDashboard: (userId: string, unionId: string) => `user:${userId}:dash:${unionId}`,
  userAttendance: (userId: string, unionId: string, filterKey: string) =>
    `user:${userId}:att:${unionId}:${filterKey}`,
} as const;

export const CACHE_TTL = {
  bootstrap: 5 * 60 * 1000, // 5 min (background revalidated)
  dashboard: 60 * 1000, // 1 min
  userAttendance: 45 * 1000, // 45s
  adminStatus: 2 * 60 * 1000, // 2 min
  adminOverview: 45 * 1000, // 45s
  adminUnion: 45 * 1000, // 45s
  adminUsers: 60 * 1000, // 1 min
  adminTeachers: 60 * 1000, // 1 min
  adminAttendance: 45 * 1000, // 45s
  adminSql: 30 * 60 * 1000, // 30 min
} as const;

function storageKey(key: string): string {
  return `${STORAGE_PREFIX}${key}`;
}

export function readCache<T>(key: string): { data: T; isFresh: boolean; ts: number } | null {
  const mem = memoryCache.get(key) as CacheEnvelope<T> | undefined;
  if (mem) {
    return {
      data: mem.data,
      isFresh: Date.now() - mem.ts < mem.ttlMs,
      ts: mem.ts,
    };
  }
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(storageKey(key));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEnvelope<T>;
    if (!parsed || typeof parsed.ts !== 'number') return null;
    memoryCache.set(key, parsed as CacheEnvelope<unknown>);
    return {
      data: parsed.data,
      isFresh: Date.now() - parsed.ts < (parsed.ttlMs || 60_000),
      ts: parsed.ts,
    };
  } catch {
    return null;
  }
}

export function writeCache<T>(
  key: string,
  data: T,
  ttlMs: number,
  compactFallback?: (data: T) => T
): void {
  const envelope: CacheEnvelope<T> = { data, ts: Date.now(), ttlMs };
  memoryCache.set(key, envelope as CacheEnvelope<unknown>);
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(storageKey(key), JSON.stringify(envelope));
  } catch {
    if (compactFallback) {
      try {
        const compactEnv: CacheEnvelope<T> = {
          data: compactFallback(data),
          ts: envelope.ts,
          ttlMs,
        };
        localStorage.setItem(storageKey(key), JSON.stringify(compactEnv));
      } catch {
        // Ignore quota errors on mobile browsers
      }
    }
  }
}

export function invalidateCacheKey(key: string): void {
  memoryCache.delete(key);
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(storageKey(key));
  } catch {
    // ignore
  }
}

export function invalidateCachePrefix(prefix: string): void {
  for (const k of Array.from(memoryCache.keys())) {
    if (k.startsWith(prefix)) {
      memoryCache.delete(k);
    }
  }
  if (typeof localStorage === 'undefined') return;
  try {
    const fullPrefix = storageKey(prefix);
    const toDelete: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(fullPrefix)) {
        toDelete.push(k);
      }
    }
    toDelete.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore
  }
}

// Clear all private user caches (also sweeps legacy v1 dashboard cache keys) on logout
export function clearAllPrivateUserCaches(): void {
  invalidateCachePrefix('user:');
  if (typeof localStorage === 'undefined') return;
  try {
    const legacyToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k.startsWith('bagishik_dashboard_cache_v1_') || k === 'bagishik_user_cache_v1')) {
        legacyToRemove.push(k);
      }
    }
    legacyToRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore
  }
}

// Clear all admin caches (also sweeps legacy v1 keys) on admin logout
export function clearAllAdminCaches(): void {
  invalidateCachePrefix('admin:');
  if (typeof localStorage === 'undefined') return;
  try {
    const legacyToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (
        k &&
        (k.startsWith('bagishik_admin_') ||
          k.startsWith('bagishik_att_records_cache_v1_') ||
          k === 'bagishik_att_teachers_cache_v1')
      ) {
        legacyToRemove.push(k);
      }
    }
    legacyToRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore
  }
}

export function dedupeFetch<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const existing = inflightRequests.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = fetcher().finally(() => {
    inflightRequests.delete(key);
  });
  inflightRequests.set(key, promise as Promise<unknown>);
  return promise;
}
