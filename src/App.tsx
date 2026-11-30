import { useCallback, useEffect, useState } from 'react';
import { AuthPortal } from './components/AuthPortal.tsx';
import { ToastBanner, type ToastMessage } from './components/CommonUI.tsx';
import { MainAdminPanel } from './components/MainAdminPanel.tsx';
import { UnionWorkspace } from './components/UnionWorkspace.tsx';
import { apiFetch } from './lib/api.ts';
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

  // Load bootstrap & auto-restore persistent session cookie
  useEffect(() => {
    if (isAdminRoute) {
      setBootstrapping(false);
      return;
    }
    let mounted = true;
    (async () => {
      try {
        const [bootRes, meRes] = await Promise.all([
          apiFetch<BootstrapPayload>('/api/bootstrap'),
          apiFetch<{ user: AppUser | null; blockedMessage?: string }>('/api/auth/me'),
        ]);
        if (!mounted) return;
        setBootstrap(bootRes);
        setCurrentUser(meRes.user);
        if (meRes.blockedMessage) {
          setBlockedNotice(meRes.blockedMessage);
        }
      } catch {
        // ignore initial error
      } finally {
        if (mounted) setBootstrapping(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [isAdminRoute]);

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
      <>
        <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
        <MainAdminPanel
          theme={theme}
          onToggleTheme={toggleTheme}
          onToast={showToast}
        />
      </>
    );
  }

  if (bootstrapping || !bootstrap) {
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

  return (
    <>
      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />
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
          onAuthenticated={(u) => {
            setBlockedNotice(null);
            setCurrentUser(u);
          }}
          onToast={showToast}
        />
      )}
    </>
  );
}
