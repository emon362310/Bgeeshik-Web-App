import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { AuthPortal } from './components/AuthPortal.tsx';
import { ToastBanner, type ToastMessage } from './components/CommonUI.tsx';
import { MainAdminPanel } from './components/MainAdminPanel.tsx';
import { OfflineIndicator } from './components/PWAInstallBanner.tsx';
import { UnionWorkspace } from './components/UnionWorkspace.tsx';
import { apiFetch } from './lib/api.ts';
import { VIEW_TRANSITION, VIEW_VARIANTS } from './lib/motionPresets.ts';
import type { AppUser, GlobalSettings } from './types/bagishik.ts';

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

export default function App() {
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() =>
    window.location.pathname.startsWith('/admin')
  );
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const [bootstrapping, setBootstrapping] = useState(true);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [bootstrap, setBootstrap] = useState<BootstrapPayload | null>(null);
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);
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

  const loadInitialData = useCallback(async () => {
    const BOOTSTRAP_CACHE_KEY = 'bagishik_bootstrap_cache_v1';
    setBootstrapping(true);
    setBootstrapError(null);
    try {
      const [bootRes, meRes] = await Promise.all([
        apiFetch<BootstrapPayload>('/api/bootstrap'),
        apiFetch<{ user: AppUser | null; blockedMessage?: string }>('/api/auth/me').catch(() => ({
          user: null as AppUser | null,
          blockedMessage: undefined,
        })),
      ]);
      setBootstrap(bootRes);
      try {
        localStorage.setItem(BOOTSTRAP_CACHE_KEY, JSON.stringify(bootRes));
      } catch {
        // ignore quota errors
      }
      setCurrentUser(meRes.user);
      if (meRes.blockedMessage) {
        setBlockedNotice(meRes.blockedMessage);
      }
    } catch (err: unknown) {
      let restored = false;
      try {
        const cachedRaw = localStorage.getItem(BOOTSTRAP_CACHE_KEY);
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw) as BootstrapPayload;
          if (cached?.globalSettings && Array.isArray(cached?.unions)) {
            setBootstrap(cached);
            restored = true;
          }
        }
      } catch {
        // ignore corrupt cache
      }
      if (!restored) {
        setBootstrapError(
          err instanceof Error && err.message
            ? err.message
            : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।'
        );
      }
    } finally {
      setBootstrapping(false);
    }
  }, []);

  // Load bootstrap & auto-restore persistent session cookie
  useEffect(() => {
    if (isAdminRoute) {
      setBootstrapping(false);
      return;
    }
    void loadInitialData();
  }, [isAdminRoute, loadInitialData]);

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setCurrentUser(null);
    showToast('success', 'সফলভাবে লগআউট হয়েছেন।');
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

  if (bootstrapping) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F2FAFA] dark:bg-[#0B1316]">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 mx-auto rounded-full border-4 border-[#13B4BC] border-t-transparent animate-spin" />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
            বাংলাদেশ গীতা শিক্ষা কমিটি (বাগীশিক) লোড হচ্ছে...
          </p>
        </div>
      </div>
    );
  }

  if (!bootstrap) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F2FAFA] dark:bg-[#0B1316] px-4">
        <div className="max-w-md w-full bg-white dark:bg-[#101C20] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 text-center space-y-4 shadow-sm">
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">
            সার্ভার সংযোগ পাওয়া যায়নি
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {bootstrapError || 'অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।'}
          </p>
          <button
            type="button"
            onClick={() => void loadInitialData()}
            className="min-h-[42px] px-5 py-2 rounded-xl bg-[#13B4BC] text-white text-sm font-semibold cursor-pointer"
          >
            পুনরায় চেষ্টা করুন
          </button>
        </div>
      </div>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
      <OfflineIndicator />
      <AnimatePresence mode="wait">
        {currentUser ? (
          <motion.div
            key="workspace-view"
            variants={VIEW_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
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
            variants={VIEW_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            transition={VIEW_TRANSITION}
          >
            <AuthPortal
              globalSettings={bootstrap.globalSettings}
              unions={bootstrap.unions}
              blockedNotice={blockedNotice}
              onAuthenticated={(u) => {
                setBlockedNotice(null);
                setCurrentUser(u);
              }}
              onToast={showToast}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>
  );
}
