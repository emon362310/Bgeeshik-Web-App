import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { ToastBanner, type ToastMessage } from './components/CommonUI.tsx';
import { OfflineIndicator } from './components/PWAInstallBanner.tsx';
import { RouteFallbackSkeleton } from './components/SkeletonLoaders.tsx';
import { apiFetch } from './lib/api.ts';
import {
  CACHE_KEYS,
  CACHE_TTL,
  clearAllPrivateUserCaches,
  dedupeFetch,
  readCache,
  writeCache,
} from './lib/cache.ts';
import {
  DEFAULT_LOGO_URL,
  UNION_LIST,
  type AppUser,
  type GlobalSettings,
} from './types/bagishik.ts';

// Route-level code splitting: login, union workspace, and main admin panel load on demand
const AuthPortal = lazy(() =>
  import('./components/AuthPortal.tsx').then((m) => ({ default: m.AuthPortal }))
);
const UnionWorkspace = lazy(() =>
  import('./components/UnionWorkspace.tsx').then((m) => ({ default: m.UnionWorkspace }))
);
const MainAdminPanel = lazy(() =>
  import('./components/MainAdminPanel.tsx').then((m) => ({ default: m.MainAdminPanel }))
);

interface BootstrapPayload {
  globalSettings: GlobalSettings;
  unions: Array<{
    id: string;
    serialNo: number;
    name: string;
    logoUrl: string;
    isClaimed: boolean;
  }>;
}

const LEGACY_BOOTSTRAP_CACHE_KEY = 'bagishik_bootstrap_cache_v1';
const USER_CACHE_KEY = 'bagishik_user_cache_v1';

const FALLBACK_BOOTSTRAP: BootstrapPayload = {
  globalSettings: {
    appName: 'বাংলাদেশ গীতা শিক্ষা কমিটি (বাগীশিক)',
    appLogoUrl: DEFAULT_LOGO_URL,
    adminWhatsapp: '',
    developer: {
      name: '',
      role: '',
      photoUrl: '',
      facebook: '',
      whatsapp: '',
      telegram: '',
      linkedin: '',
      twitter: '',
      portfolio: '',
    },
  },
  unions: UNION_LIST.map((u) => ({
    id: u.id,
    serialNo: u.serialNo,
    name: u.name,
    logoUrl: DEFAULT_LOGO_URL,
    isClaimed: false,
  })),
};

function readInitialBootstrap(): BootstrapPayload {
  const cached = readCache<BootstrapPayload>(CACHE_KEYS.bootstrap);
  if (
    cached?.data?.globalSettings &&
    Array.isArray(cached.data.unions) &&
    cached.data.unions.length > 0
  ) {
    return cached.data;
  }
  try {
    const raw = localStorage.getItem(LEGACY_BOOTSTRAP_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as BootstrapPayload;
      if (parsed?.globalSettings && Array.isArray(parsed?.unions) && parsed.unions.length > 0) {
        return parsed;
      }
    }
  } catch {
    // ignore corrupt cache
  }
  return FALLBACK_BOOTSTRAP;
}

function readInitialUser(): AppUser | null {
  try {
    const raw = localStorage.getItem(USER_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AppUser;
      if (parsed?.id && parsed?.unionId) {
        return parsed;
      }
    }
  } catch {
    // ignore corrupt cache
  }
  return null;
}

function writeCachedUser(user: AppUser | null) {
  try {
    if (user) {
      localStorage.setItem(USER_CACHE_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(USER_CACHE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export default function App() {
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() =>
    window.location.pathname.startsWith('/admin')
  );
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const [bootstrap, setBootstrap] = useState<BootstrapPayload>(readInitialBootstrap);
  const [currentUser, setCurrentUser] = useState<AppUser | null>(readInitialUser);
  const [blockedNotice, setBlockedNotice] = useState<string | null>(null);

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  // Listen to browser navigation
  useEffect(() => {
    const onPopState = () => {
      setIsAdminRoute(window.location.pathname.startsWith('/admin'));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const refreshInitialData = useCallback(async (forceBootstrap = false) => {
    try {
      const cachedBoot = readCache<BootstrapPayload>(CACHE_KEYS.bootstrap);
      const shouldFetchBoot = forceBootstrap || !cachedBoot || !cachedBoot.isFresh;

      const bootTask = shouldFetchBoot
        ? dedupeFetch(CACHE_KEYS.bootstrap, () => apiFetch<BootstrapPayload>('/api/bootstrap'))
        : Promise.resolve(cachedBoot.data);

      const meTask = dedupeFetch('auth:me', () =>
        apiFetch<{ user: AppUser | null; blockedMessage?: string }>('/api/auth/me')
      );

      const [bootResult, meResult] = await Promise.allSettled([bootTask, meTask]);

      if (bootResult.status === 'fulfilled' && bootResult.value) {
        const bootRes = bootResult.value;
        setBootstrap(bootRes);
        if (shouldFetchBoot) {
          writeCache(CACHE_KEYS.bootstrap, bootRes, CACHE_TTL.bootstrap);
        }
      }

      if (meResult.status === 'fulfilled') {
        const meRes = meResult.value;
        setCurrentUser((prev) => {
          // If the authenticated user changed or logged out, isolate private caches
          if ((prev && !meRes.user) || (prev && meRes.user && prev.id !== meRes.user.id)) {
            clearAllPrivateUserCaches();
          }
          return meRes.user;
        });
        writeCachedUser(meRes.user);
        if (meRes.blockedMessage) {
          setBlockedNotice(meRes.blockedMessage);
        }
      }
    } catch {
      // silent background sync
    }
  }, []);

  // Refresh bootstrap & session cookie silently in background (0ms splash)
  useEffect(() => {
    if (isAdminRoute) return;
    void refreshInitialData(false);
  }, [isAdminRoute, refreshInitialData]);

  const handleLogout = useCallback(async () => {
    setCurrentUser(null);
    writeCachedUser(null);
    clearAllPrivateUserCaches();
    showToast('success', 'সফলভাবে লগআউট হয়েছেন।');
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    void refreshInitialData(true);
  }, [refreshInitialData, showToast]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  // Completely Separate Main Admin Panel (/admin)
  if (isAdminRoute) {
    return (
      <MotionConfig reducedMotion="user">
        <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
        <Suspense fallback={<RouteFallbackSkeleton isAdmin />}>
          <MainAdminPanel
            theme={theme}
            onToggleTheme={toggleTheme}
            onToast={showToast}
          />
        </Suspense>
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
      <OfflineIndicator />
      <Suspense fallback={<RouteFallbackSkeleton />}>
        {currentUser ? (
          <UnionWorkspace
            user={currentUser}
            theme={theme}
            onToggleTheme={toggleTheme}
            onLogout={handleLogout}
            onToast={showToast}
          />
        ) : (
          <AuthPortal
            globalSettings={bootstrap.globalSettings}
            unions={bootstrap.unions}
            blockedNotice={blockedNotice}
            onRefreshBootstrap={() => refreshInitialData(true)}
            onAuthenticated={(u) => {
              clearAllPrivateUserCaches();
              setBlockedNotice(null);
              setCurrentUser(u);
              writeCachedUser(u);
              void refreshInitialData(true);
            }}
            onToast={showToast}
          />
        )}
      </Suspense>
    </MotionConfig>
  );
}
