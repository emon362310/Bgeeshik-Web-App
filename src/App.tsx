import { useCallback, useEffect, useState } from 'react';
import { MotionConfig, motion } from 'motion/react';
import { AuthPortal } from './components/AuthPortal.tsx';
import { ToastBanner, type ToastMessage } from './components/CommonUI.tsx';
import { MainAdminPanel } from './components/MainAdminPanel.tsx';
import { OfflineIndicator } from './components/PWAInstallBanner.tsx';
import { UnionWorkspace } from './components/UnionWorkspace.tsx';
import { apiFetch } from './lib/api.ts';
import { VIEW_TRANSITION } from './lib/motionPresets.ts';
import {
  DEFAULT_LOGO_URL,
  UNION_LIST,
  type AppUser,
  type GlobalSettings,
} from './types/bagishik.ts';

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

const BOOTSTRAP_CACHE_KEY = 'bagishik_bootstrap_cache_v1';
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
  try {
    const raw = localStorage.getItem(BOOTSTRAP_CACHE_KEY);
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

  const refreshInitialData = useCallback(async () => {
    try {
      const [bootResult, meResult] = await Promise.allSettled([
        apiFetch<BootstrapPayload>('/api/bootstrap'),
        apiFetch<{ user: AppUser | null; blockedMessage?: string }>('/api/auth/me'),
      ]);

      if (bootResult.status === 'fulfilled') {
        const bootRes = bootResult.value;
        setBootstrap(bootRes);
        try {
          localStorage.setItem(BOOTSTRAP_CACHE_KEY, JSON.stringify(bootRes));
        } catch {
          // ignore quota errors
        }
      }

      if (meResult.status === 'fulfilled') {
        const meRes = meResult.value;
        setCurrentUser(meRes.user);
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
    void refreshInitialData();
  }, [isAdminRoute, refreshInitialData]);

  const handleLogout = async () => {
    setCurrentUser(null);
    writeCachedUser(null);
    showToast('success', 'সফলভাবে লগআউট হয়েছেন।');
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    void refreshInitialData();
  };

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  };

  // Completely Separate Main Admin Panel (/admin)
  if (isAdminRoute) {
    return (
      <MotionConfig reducedMotion="user">
        <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
        <MainAdminPanel
          theme={theme}
          onToggleTheme={toggleTheme}
          onToast={showToast}
        />
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
      <OfflineIndicator />
      {currentUser ? (
        <motion.div
          key="workspace-view"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={VIEW_TRANSITION}
        >
          <UnionWorkspace
            user={currentUser}
            theme={theme}
            onToggleTheme={toggleTheme}
            onLogout={handleLogout}
            onToast={showToast}
          />
        </motion.div>
      ) : (
        <motion.div
          key="auth-view"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={VIEW_TRANSITION}
        >
          <AuthPortal
            globalSettings={bootstrap.globalSettings}
            unions={bootstrap.unions}
            blockedNotice={blockedNotice}
            onRefreshBootstrap={refreshInitialData}
            onAuthenticated={(u) => {
              setBlockedNotice(null);
              setCurrentUser(u);
              writeCachedUser(u);
              void refreshInitialData();
            }}
            onToast={showToast}
          />
        </motion.div>
      )}
    </MotionConfig>
  );
}
