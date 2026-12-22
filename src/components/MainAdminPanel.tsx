import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Award,
  Ban,
  Bell,
  Building2,
  Calendar,
  CalendarCheck,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  GraduationCap,
  ImagePlus,
  Info,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Moon,
  Pencil,
  Search,
  Send,
  Settings,
  Sliders,
  Sun,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { apiFetch, copyTextToClipboard, formatBdt, formatWhatsAppHref, readFileAsResizedDataUrl } from '../lib/api.ts';
import {
  CACHE_KEYS,
  CACHE_TTL,
  clearAllAdminCaches,
  dedupeFetch,
  readCache,
  writeCache,
} from '../lib/cache.ts';
import { NAV_SPRING, VIEW_TRANSITION, VIEW_VARIANTS } from '../lib/motionPresets.ts';
import {
  DEFAULT_LOGO_URL,
  type CommitteeDirector,
  type GlobalSettings,
  type PasswordResetRequest,
  type SliderImage,
  type SupabaseStorageMetrics,
  type UnionDashboardPayload,
  type UnionInfo,
  type UnionRankingEntry,
} from '../types/bagishik.ts';
import { LogoBadge, SafeImage } from './CommonUI.tsx';
import { AdminTableSkeleton } from './SkeletonLoaders.tsx';

// Lazy-load heavy admin sub-panels so /admin dashboard opens instantaneously
const AdminUnionInspector = lazy(() =>
  import('./AdminUnionInspector.tsx').then((m) => ({ default: m.AdminUnionInspector }))
);
const AdminUsersDirectory = lazy(() =>
  import('./AdminUsersDirectory.tsx').then((m) => ({ default: m.AdminUsersDirectory }))
);
const AdminAttendancePanel = lazy(() =>
  import('./AdminAttendancePanel.tsx').then((m) => ({ default: m.AdminAttendancePanel }))
);

type AdminSection =
  | 'overview'
  | 'rankings'
  | 'unions'
  | 'users'
  | 'userApprovals'
  | 'teacherApprovals'
  | 'teachers'
  | 'attendance'
  | 'resets'
  | 'slider'
  | 'settings'
  | 'about'
  | 'supabase';

interface OverviewPayload {
  globalSettings: GlobalSettings;
  sliderImages: SliderImage[];
  committeeDirectors: CommitteeDirector[];
  unions: UnionInfo[];
  rankings: UnionRankingEntry[];
  passwordResetRequests: PasswordResetRequest[];
  supabaseStorage?: SupabaseStorageMetrics;
  totals: {
    unionsCount: number;
    claimedUnionsCount: number;
    totalSchools: number;
    totalStudents: number;
    totalMembers: number;
    totalEvents: number;
    totalMeetings: number;
    totalUsers: number;
    pendingUserApprovals?: number;
    totalIncome: number;
    totalExpense: number;
    totalBalance: number;
    pendingResets: number;
    pendingTeacherApprovals?: number;
    approvedAttendanceTeachers?: number;
    totalAttendanceTeachers?: number;
    totalAttendanceRecords?: number;
  };
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

interface CachedAdminStatus {
  claimed: boolean;
  authenticated: boolean;
  supabaseConnected: boolean;
}

function readCachedAdminStatus(): CachedAdminStatus | null {
  const c = readCache<CachedAdminStatus>(CACHE_KEYS.adminStatus);
  if (c?.data && typeof c.data.claimed === 'boolean' && typeof c.data.authenticated === 'boolean') {
    return c.data;
  }
  return null;
}

function writeCachedAdminStatus(next: CachedAdminStatus) {
  writeCache(CACHE_KEYS.adminStatus, next, CACHE_TTL.adminStatus);
}

function readCachedOverview(): OverviewPayload | null {
  const c = readCache<OverviewPayload>(CACHE_KEYS.adminOverview);
  if (c?.data?.globalSettings && Array.isArray(c.data.unions) && c.data.totals) {
    return c.data;
  }
  return null;
}

function writeCachedOverview(payload: OverviewPayload | null) {
  if (!payload) {
    clearAllAdminCaches();
    return;
  }
  writeCache(CACHE_KEYS.adminOverview, payload, CACHE_TTL.adminOverview, (p) => ({
    ...p,
    sliderImages: p.sliderImages.map((s) => ({
      ...s,
      imageUrl: s.imageUrl.startsWith('data:') ? '' : s.imageUrl,
    })),
  }));
}

function readCachedUnionDetail(id: string): UnionDashboardPayload | null {
  const c = readCache<UnionDashboardPayload>(CACHE_KEYS.adminUnion(id));
  if (c?.data?.union?.id) return c.data;
  return null;
}

function writeCachedUnionDetail(id: string, payload: UnionDashboardPayload) {
  writeCache(CACHE_KEYS.adminUnion(id), payload, CACHE_TTL.adminUnion, (p) => ({
    ...p,
    gallery: [],
    events: p.events.map((e) => ({ ...e, photos: e.photos.slice(0, 1) })),
  }));
}

interface MainAdminPanelProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onToast: (type: 'success' | 'error', text: string) => void;
}

function MiniSparkline({
  color,
  points,
}: {
  color: string;
  points: number[];
}) {
  const max = Math.max(1, ...points);
  const min = Math.min(0, ...points);
  const span = Math.max(1, max - min);
  const coords = points
    .map((v, i) => {
      const x = (i / Math.max(1, points.length - 1)) * 64;
      const y = 24 - ((v - min) / span) * 20;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width="68" height="28" viewBox="0 0 68 28" className="shrink-0 overflow-visible">
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={coords}
      />
    </svg>
  );
}

interface DonutSlice {
  label: string;
  value: number;
  color: string;
}

function DonutChart({
  slices,
  centerValue,
  centerLabel,
  centerIcon,
}: {
  slices: DonutSlice[];
  centerValue?: string;
  centerLabel?: string;
  centerIcon?: React.ReactNode;
}) {
  const total = slices.reduce((s, d) => s + Math.max(0, d.value), 0);
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="relative w-40 h-40 shrink-0 flex items-center justify-center">
      <svg width="160" height="160" viewBox="0 0 140 140" className="-rotate-90">
        <circle
          cx="70"
          cy="70"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="18"
          className="text-slate-100 dark:text-slate-800"
        />
        {total > 0 &&
          slices.map((slice) => {
            const pct = Math.max(0, slice.value) / total;
            const dash = pct * circumference;
            const el = (
              <circle
                key={slice.label}
                cx="70"
                cy="70"
                r={radius}
                fill="none"
                stroke={slice.color}
                strokeWidth="18"
                strokeDasharray={`${dash} ${circumference}`}
                strokeDashoffset={-offset}
                strokeLinecap="butt"
                style={{ transition: 'stroke-dasharray 550ms cubic-bezier(0.22, 1, 0.36, 1), stroke-dashoffset 550ms cubic-bezier(0.22, 1, 0.36, 1)' }}
              />
            );
            offset += dash;
            return el;
          })}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3">
        {centerIcon ? (
          centerIcon
        ) : (
          <>
            <span className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 leading-tight">
              {centerValue}
            </span>
            {centerLabel && (
              <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {centerLabel}
              </span>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export const MainAdminPanel: React.FC<MainAdminPanelProps> = ({
  theme,
  onToggleTheme,
  onToast,
}) => {
  const [initialStatus] = useState<CachedAdminStatus | null>(() => readCachedAdminStatus());
  const [claimed, setClaimed] = useState(() => initialStatus?.claimed ?? true);
  const [authenticated, setAuthenticated] = useState(() => initialStatus?.authenticated ?? false);
  const [supabaseConnected, setSupabaseConnected] = useState(
    () => initialStatus?.supabaseConnected ?? false
  );

  const [passcode, setPasscode] = useState('');
  const [confirmPasscode, setConfirmPasscode] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const [section, setSection] = useState<AdminSection>('overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [overview, setOverview] = useState<OverviewPayload | null>(() =>
    initialStatus?.authenticated ? readCachedOverview() : null
  );
  const [searchQuery, setSearchQuery] = useState('');

  // Overview Chart states
  const [chartMetric, setChartMetric] = useState<'score' | 'students' | 'events'>('score');
  const [hoveredUnionIdx, setHoveredUnionIdx] = useState<number | null>(null);

  // Union Inspector state
  const [selectedUnionId, setSelectedUnionId] = useState('union-01');
  const [unionDetail, setUnionDetail] = useState<UnionDashboardPayload | null>(() =>
    readCachedUnionDetail('union-01')
  );

  // Password Reset state
  const [newPasswords, setNewPasswords] = useState<Record<string, string>>({});
  const [resolvedPasswords, setResolvedPasswords] = useState<Record<string, string>>({});

  // Slider Form
  const [slideImage, setSlideImage] = useState('');
  const [slideCaption, setSlideCaption] = useState('');

  // Settings Form
  const [appName, setAppName] = useState(() => overview?.globalSettings.appName || '');
  const [appLogoUrl, setAppLogoUrl] = useState(() => overview?.globalSettings.appLogoUrl || '');
  const [adminWhatsapp, setAdminWhatsapp] = useState(
    () => overview?.globalSettings.adminWhatsapp || ''
  );

  // Main Admin Password Change
  const [curAdminPass, setCurAdminPass] = useState('');
  const [newAdminPass, setNewAdminPass] = useState('');
  const [confirmAdminPass, setConfirmAdminPass] = useState('');
  const [changingAdminPass, setChangingAdminPass] = useState(false);

  // Developer & Directors Form
  const [devForm, setDevForm] = useState<GlobalSettings['developer'] | null>(
    () => overview?.globalSettings.developer || null
  );
  const [dirName, setDirName] = useState('');
  const [dirRole, setDirRole] = useState('');
  const [dirWhatsapp, setDirWhatsapp] = useState('');
  const [dirPhoto, setDirPhoto] = useState('');
  const [addingDirector, setAddingDirector] = useState(false);
  const [editingDirId, setEditingDirId] = useState<string | null>(null);
  const [editDirForm, setEditDirForm] = useState<{
    name: string;
    role: string;
    whatsapp: string;
    photoUrl: string;
  }>({ name: '', role: '', whatsapp: '', photoUrl: '' });
  const [savingDirId, setSavingDirId] = useState<string | null>(null);
  const [deletingDirId, setDeletingDirId] = useState<string | null>(null);

  // Supabase SQL & Live Sync
  const [supabaseSql, setSupabaseSql] = useState('');
  const [copiedSql, setCopiedSql] = useState(false);
  const [supabaseStatusMsg, setSupabaseStatusMsg] = useState('');
  const [supabaseSyncBusy, setSupabaseSyncBusy] = useState(false);

  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'Bageeshik Admin';
    return () => {
      document.title = prevTitle;
    };
  }, []);

  const loadStatus = async () => {
    try {
      const res = await apiFetch<{
        claimed: boolean;
        authenticated: boolean;
        supabaseConnected: boolean;
      }>('/api/main-admin/status');
      setClaimed(res.claimed);
      setAuthenticated(res.authenticated);
      setSupabaseConnected(res.supabaseConnected);
      writeCachedAdminStatus({
        claimed: res.claimed,
        authenticated: res.authenticated,
        supabaseConnected: res.supabaseConnected,
      });
      if (!res.authenticated) {
        writeCachedOverview(null);
      }
    } catch {
      // preserve cached status on transient offline error
    }
  };

  const loadOverview = useCallback(async (force = false) => {
    try {
      const res = await dedupeFetch(
        force ? `${CACHE_KEYS.adminOverview}:force` : CACHE_KEYS.adminOverview,
        () => apiFetch<OverviewPayload>(force ? '/api/main-admin/overview?refresh=1' : '/api/main-admin/overview')
      );
      setOverview(res);
      writeCachedOverview(res);
      setAppName(res.globalSettings.appName);
      setAppLogoUrl(res.globalSettings.appLogoUrl);
      setAdminWhatsapp(res.globalSettings.adminWhatsapp);
      setDevForm(res.globalSettings.developer);
    } catch (err: unknown) {
      if (!overview) {
        onToast('error', err instanceof Error ? err.message : 'ড্যাশবোর্ড লোড হয়নি।');
      }
    }
  }, [overview, onToast]);

  const loadUnionDetail = useCallback(async (id: string, force = false) => {
    const cached = readCachedUnionDetail(id);
    if (cached) {
      setUnionDetail(cached);
    }
    try {
      const url = force
        ? `/api/main-admin/unions/${id}?refresh=1`
        : `/api/main-admin/unions/${id}`;
      const res = await dedupeFetch(CACHE_KEYS.adminUnion(id), () =>
        apiFetch<UnionDashboardPayload>(url)
      );
      setUnionDetail(res);
      writeCachedUnionDetail(id, res);
    } catch {
      if (!cached) {
        setUnionDetail(null);
      }
    }
  }, []);

  const loadSupabaseSql = useCallback(async () => {
    const cached = readCache<{ sql: string }>(CACHE_KEYS.adminSql);
    if (cached?.data?.sql) {
      setSupabaseSql(cached.data.sql);
      if (cached.isFresh) return;
    }
    try {
      const res = await dedupeFetch(CACHE_KEYS.adminSql, () =>
        apiFetch<{ sql: string }>('/api/main-admin/supabase-sql')
      );
      setSupabaseSql(res.sql);
      writeCache(CACHE_KEYS.adminSql, res, CACHE_TTL.adminSql);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, []);

  useEffect(() => {
    if (authenticated) {
      void loadOverview();
    }
  }, [authenticated]);

  useEffect(() => {
    if (!authenticated) return;
    if (section === 'unions' && selectedUnionId) {
      void loadUnionDetail(selectedUnionId);
    } else if (section === 'supabase' && !supabaseSql) {
      void loadSupabaseSql();
    }
  }, [section, selectedUnionId, authenticated]);

  const handleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (passcode !== confirmPasscode) {
      onToast('error', 'পাসওয়ার্ড এবং কনফার্ম পাসওয়ার্ড মেলেনি।');
      return;
    }
    setAuthBusy(true);
    try {
      await apiFetch('/api/main-admin/claim', {
        method: 'POST',
        body: JSON.stringify({ passcode }),
      });
      setAuthenticated(true);
      setClaimed(true);
      writeCachedAdminStatus({ claimed: true, authenticated: true, supabaseConnected });
      onToast('success', 'মেইন এডমিন পাসওয়ার্ড সেটআপ সম্পন্ন হয়েছে!');
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'সেটআপ ব্যর্থ হয়েছে।');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    try {
      await apiFetch('/api/main-admin/login', {
        method: 'POST',
        body: JSON.stringify({ passcode }),
      });
      setAuthenticated(true);
      writeCachedAdminStatus({ claimed: true, authenticated: true, supabaseConnected });
      onToast('success', 'মেইন এডমিন প্যানেলে স্বাগতম!');
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'পাসওয়ার্ড সঠিক নয়।');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    setAuthenticated(false);
    setPasscode('');
    writeCachedOverview(null);
    writeCachedAdminStatus({ claimed, authenticated: false, supabaseConnected });
    try {
      await apiFetch('/api/main-admin/logout', { method: 'POST' });
    } catch {
      // ignore
    }
  };

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newAdminPass.trim().length < 6) {
      onToast('error', 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
      return;
    }
    if (newAdminPass.trim() !== confirmAdminPass.trim()) {
      onToast('error', 'নতুন পাসওয়ার্ড এবং কনফার্ম পাসওয়ার্ড মেলেনি।');
      return;
    }
    setChangingAdminPass(true);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>(
        '/api/main-admin/change-password',
        {
          method: 'POST',
          body: JSON.stringify({
            currentPassword: curAdminPass,
            newPassword: newAdminPass.trim(),
            confirmPassword: confirmAdminPass.trim(),
          }),
        }
      );
      setCurAdminPass('');
      setNewAdminPass('');
      setConfirmAdminPass('');
      onToast('success', res.message || 'মেইন এডমিন পাসওয়ার্ড পরিবর্তন হয়েছে!');
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'পাসওয়ার্ড পরিবর্তন করা যায়নি।');
    } finally {
      setChangingAdminPass(false);
    }
  };

  const handleToggleUnionBlock = async (unionId: string) => {
    try {
      await apiFetch(`/api/main-admin/unions/${unionId}/toggle-block`, { method: 'PATCH' });
      onToast('success', 'ইউনিয়ন অ্যাক্সেস স্ট্যাটাস আপডেট হয়েছে।');
      await loadOverview();
      await loadUnionDetail(unionId);
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'আপডেট ব্যর্থ হয়েছে।');
    }
  };

  const handleToggleUserBlock = async (userId: string) => {
    try {
      await apiFetch(`/api/main-admin/users/${userId}/toggle-block`, { method: 'PATCH' });
      onToast('success', 'ইউজার অ্যাক্সেস স্ট্যাটাস আপডেট হয়েছে।');
      await loadUnionDetail(selectedUnionId);
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'আপডেট ব্যর্থ হয়েছে।');
    }
  };

  const handleResolveReset = async (reqItem: PasswordResetRequest) => {
    const pwd = newPasswords[reqItem.id]?.trim();
    if (!pwd || pwd.length < 6) {
      onToast('error', 'কমপক্ষে ৬ অক্ষরের নতুন পাসওয়ার্ড লিখুন।');
      return;
    }
    try {
      await apiFetch(`/api/main-admin/password-resets/${reqItem.id}/resolve`, {
        method: 'POST',
        body: JSON.stringify({ newPassword: pwd }),
      });
      setResolvedPasswords((prev) => ({ ...prev, [reqItem.id]: pwd }));
      onToast('success', 'নতুন পাসওয়ার্ড সেট হয়েছে! এখন ডানপাশের সেন্ড বাটনে ক্লিক করে হোয়াটসঅ্যাপে পাঠান।');
      await loadOverview();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'পাসওয়ার্ড সেট করা যায়নি।');
    }
  };

  const buildUserNewPassWhatsApp = (reqItem: PasswordResetRequest, newPass: string) => {
    return [
      `🙏নমস্কার ${reqItem.userName},`,
      ``,
      `*বাংলাদেশ গীতা শিক্ষা কমিটি (বাগীশিক)* এর পক্ষ থেকে আপনার পাসওয়ার্ড রিসেট সম্পন্ন হয়েছে।`,
      ``,
      `☸️ ইউনিয়ন: ${reqItem.unionName}`,
      `☎️ মোবাইল নাম্বার: ${reqItem.phone}`,
      `♾️ ইউনিক কোড: ${reqItem.uniqueCode}`,
      `⚠️ নতুন পাসওয়ার্ড: ${newPass}`,
      ``,
      `অনুগ্রহ করে এই নতুন পাসওয়ার্ড দিয়ে অ্যাপে লগইন করুন।`,
    ].join('\n');
  };

  const copyUserNewPassMessage = async (
    reqItem: PasswordResetRequest,
    newPass: string,
    viaSend = false
  ) => {
    const ok = await copyTextToClipboard(buildUserNewPassWhatsApp(reqItem, newPass));
    if (ok) {
      onToast(
        'success',
        viaSend
          ? 'ইমোজি-সহ মেসেজ কপি হয়েছে! WhatsApp-এ ইমোজি না এলে পেস্ট (Ctrl+V) করুন।'
          : 'ইমোজি-সহ মেসেজ কপি করা হয়েছে!'
      );
    } else if (!viaSend) {
      onToast('error', 'মেসেজ কপি করা যায়নি।');
    }
  };

  const handleAddSlide = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/main-admin/slider', {
        method: 'POST',
        body: JSON.stringify({ imageUrl: slideImage, caption: slideCaption }),
      });
      setSlideImage('');
      setSlideCaption('');
      onToast('success', 'নতুন স্লাইডার ছবি যুক্ত হয়েছে!');
      await loadOverview();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'স্লাইড যুক্ত করা যায়নি।');
    }
  };

  const handleDeleteSlide = async (id: string) => {
    try {
      await apiFetch(`/api/main-admin/slider/${id}`, { method: 'DELETE' });
      onToast('success', 'স্লাইডার ছবি মুছে ফেলা হয়েছে।');
      await loadOverview();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    }
  };

  const handleSaveGlobalSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/main-admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({ appName, appLogoUrl, adminWhatsapp }),
      });
      onToast('success', 'অ্যাপ ব্র্যান্ডিং ও সেটিংস আপডেট হয়েছে!');
      await loadOverview();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'আপডেট ব্যর্থ হয়েছে।');
    }
  };

  const handleSaveDeveloper = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!devForm) return;
    try {
      await apiFetch('/api/main-admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({ developer: devForm }),
      });
      onToast('success', 'ডেভেলপার তথ্য আপডেট হয়েছে!');
      await loadOverview();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'আপডেট ব্যর্থ হয়েছে।');
    }
  };

  const syncOverviewDirectors = (nextDirectors: CommitteeDirector[]) => {
    setOverview((prev) => {
      if (!prev) return prev;
      const next = { ...prev, committeeDirectors: nextDirectors };
      writeCachedOverview(next);
      return next;
    });
  };

  const handleAddDirector = async (e: React.FormEvent) => {
    e.preventDefault();
    if (addingDirector) return;
    setAddingDirector(true);
    try {
      const res = await apiFetch<{
        director: CommitteeDirector;
        committeeDirectors?: CommitteeDirector[];
      }>('/api/main-admin/directors', {
        method: 'POST',
        body: JSON.stringify({
          name: dirName,
          role: dirRole,
          whatsapp: dirWhatsapp,
          photoUrl: dirPhoto,
        }),
      });
      if (Array.isArray(res.committeeDirectors)) {
        syncOverviewDirectors(res.committeeDirectors);
      }
      setDirName('');
      setDirRole('');
      setDirWhatsapp('');
      setDirPhoto('');
      onToast('success', 'পরিচালক যুক্ত করা হয়েছে!');
      await loadOverview();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'যুক্ত করা যায়নি।');
    } finally {
      setAddingDirector(false);
    }
  };

  const startEditDirector = (d: CommitteeDirector) => {
    setEditingDirId(d.id);
    setEditDirForm({
      name: d.name || '',
      role: d.role || '',
      whatsapp: d.whatsapp || '',
      photoUrl: d.photoUrl || '',
    });
  };

  const handleCancelEditDirector = () => {
    setEditingDirId(null);
    setEditDirForm({ name: '', role: '', whatsapp: '', photoUrl: '' });
  };

  const handleSaveDirectorEdit = async (e: React.FormEvent, id: string) => {
    e.preventDefault();
    if (!editDirForm.name.trim() || !editDirForm.role.trim()) {
      onToast('error', 'পরিচালকের নাম ও পদবী লিখুন।');
      return;
    }
    setSavingDirId(id);
    try {
      const res = await apiFetch<{
        director: CommitteeDirector;
        committeeDirectors?: CommitteeDirector[];
      }>(`/api/main-admin/directors/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editDirForm.name.trim(),
          role: editDirForm.role.trim(),
          whatsapp: editDirForm.whatsapp.trim(),
          photoUrl: editDirForm.photoUrl,
        }),
      });
      if (Array.isArray(res.committeeDirectors)) {
        syncOverviewDirectors(res.committeeDirectors);
      } else if (overview) {
        syncOverviewDirectors(
          overview.committeeDirectors.map((item) => (item.id === id ? res.director : item))
        );
      }
      setEditingDirId(null);
      onToast('success', 'পরিচালকের তথ্য আপডেট হয়েছে!');
      await loadOverview();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'তথ্য আপডেট করা যায়নি।');
    } finally {
      setSavingDirId(null);
    }
  };

  const handleDeleteDirector = async (id: string) => {
    if (deletingDirId) return;
    setDeletingDirId(id);
    try {
      const res = await apiFetch<{ ok: boolean; committeeDirectors?: CommitteeDirector[] }>(
        `/api/main-admin/directors/${id}`,
        { method: 'DELETE' }
      );
      if (editingDirId === id) {
        setEditingDirId(null);
      }
      if (Array.isArray(res.committeeDirectors)) {
        syncOverviewDirectors(res.committeeDirectors);
      } else if (overview) {
        syncOverviewDirectors(overview.committeeDirectors.filter((item) => item.id !== id));
      }
      onToast('success', 'পরিচালক মুছে ফেলা হয়েছে।');
      await loadOverview();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    } finally {
      setDeletingDirId(null);
    }
  };

  const handleExportCsv = () => {
    if (!overview) return;
    const header = ['Rank', 'Union', 'Score', 'Schools', 'Students', 'Members', 'Events', 'Income', 'Expense'];
    const rows = overview.rankings.map((r) => [
      r.rank,
      `"${r.unionName.replace(/"/g, '""')}"`,
      r.score,
      r.schoolCount,
      r.studentCount,
      r.memberCount,
      r.eventCount,
      r.totalIncome,
      r.totalExpense,
    ]);
    const csv = [header.join(','), ...rows.map((row) => row.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bagishik-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('success', '১৩টি ইউনিয়নের রিপোর্ট CSV ডাউনলোড হয়েছে!');
  };

  // Derived data for Analytics Overview charts
  const filteredRankings = useMemo(() => {
    if (!overview) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return overview.rankings;
    return overview.rankings.filter((r) => r.unionName.toLowerCase().includes(q));
  }, [overview, searchQuery]);

  const filteredUnions = useMemo(() => {
    if (!overview) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return overview.unions;
    return overview.unions.filter((u) => u.name.toLowerCase().includes(q));
  }, [overview, searchQuery]);

  const brandLogoUrl =
    overview?.globalSettings.appLogoUrl ||
    appLogoUrl ||
    (() => {
      try {
        const raw = localStorage.getItem('bagishik_bootstrap_cache_v1');
        if (raw) {
          const parsed = JSON.parse(raw) as { globalSettings?: { appLogoUrl?: string } };
          if (parsed?.globalSettings?.appLogoUrl) return parsed.globalSettings.appLogoUrl;
        }
      } catch {
        // ignore
      }
      return DEFAULT_LOGO_URL;
    })();

  // LOGIN / FIRST-RUN SETUP SCREEN
  if (!authenticated) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4 bg-[#F6F7FB] dark:bg-[#0D101B] text-slate-900 dark:text-slate-100">
        <div className="w-full max-w-md bg-white dark:bg-[#151828] rounded-3xl border border-slate-200/80 dark:border-slate-800 p-8 shadow-xl space-y-6">
          <div className="flex flex-col items-center text-center gap-3">
            <div className="p-1.5 rounded-full bg-gradient-to-br from-[#6D4AFF]/20 to-[#13B4BC]/25 border border-slate-200/80 dark:border-slate-700/70 shadow-md">
              <LogoBadge
                src={brandLogoUrl}
                alt="Bageeshik Admin"
                sizeClass="w-20 h-20"
              />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                Bageeshik Admin
              </h1>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-0.5">
                বাংলাদেশ গীতা শিক্ষা কমিটি (বাগীশিক)
              </p>
              <p className="text-[11px] font-medium text-[#6D4AFF] dark:text-[#A78BFA] mt-0.5">
                কেন্দ্রীয় নিয়ন্ত্রণ কনসোল
              </p>
            </div>
          </div>

          {!claimed ? (
            <form onSubmit={handleClaim} className="space-y-4">
              <div className="rounded-2xl bg-violet-50 dark:bg-violet-950/40 border border-violet-200 dark:border-violet-800/60 p-3.5 text-xs text-violet-900 dark:text-violet-200 leading-relaxed">
                প্রথমবার মেইন এডমিন প্যানেলে প্রবেশ করছেন। নিরাপত্তার জন্য আপনার নিজস্ব মেইন এডমিন পাসওয়ার্ড সেট করুন।
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">নতুন মেইন এডমিন পাসওয়ার্ড</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    minLength={6}
                    required
                    placeholder="কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড"
                    className="w-full min-h-[46px] pl-10 pr-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D4AFF]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">পাসওয়ার্ড নিশ্চিত করুন</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    value={confirmPasscode}
                    onChange={(e) => setConfirmPasscode(e.target.value)}
                    minLength={6}
                    required
                    placeholder="পুনরায় পাসওয়ার্ড দিন"
                    className="w-full min-h-[46px] pl-10 pr-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D4AFF]"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={authBusy}
                className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-[#6D4AFF] to-[#8B5CF6] text-white font-semibold text-sm shadow-lg shadow-indigo-500/25 cursor-pointer"
              >
                {authBusy ? 'সেটআপ হচ্ছে...' : 'মেইন এডমিন সেটআপ সম্পন্ন করুন'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold mb-1.5">মেইন এডমিন পাসওয়ার্ড</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    required
                    placeholder="আপনার এডমিন পাসওয়ার্ড লিখুন"
                    className="w-full min-h-[46px] pl-10 pr-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-sm focus:outline-none focus:ring-2 focus:ring-[#6D4AFF]"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={authBusy}
                className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-[#6D4AFF] to-[#8B5CF6] text-white font-semibold text-sm shadow-lg shadow-indigo-500/25 cursor-pointer"
              >
                {authBusy ? 'যাচাই হচ্ছে...' : 'মেইন প্যানেলে লগইন করুন'}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  const sidebarItems: Array<{ id: AdminSection; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'overview', label: 'ড্যাশবোর্ড', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'rankings', label: 'রেটিং ও বিশ্লেষণ', icon: <Award className="w-4 h-4" /> },
    { id: 'unions', label: '১৩টি ইউনিয়ন', icon: <Building2 className="w-4 h-4" /> },
    {
      id: 'users',
      label: 'ইউজার',
      icon: <Users className="w-4 h-4" />,
      badge: overview?.totals.totalUsers || 0,
    },
    {
      id: 'userApprovals',
      label: 'ইউজার অনুমোদন',
      icon: <UserPlus className="w-4 h-4" />,
      badge: overview?.totals.pendingUserApprovals || 0,
    },
    {
      id: 'teacherApprovals',
      label: 'শিক্ষক অনুমোদন',
      icon: <UserCheck className="w-4 h-4" />,
      badge: overview?.totals.pendingTeacherApprovals || 0,
    },
    {
      id: 'teachers',
      label: 'শিক্ষক',
      icon: <GraduationCap className="w-4 h-4" />,
      badge: overview?.totals.approvedAttendanceTeachers || 0,
    },
    {
      id: 'attendance',
      label: 'অ্যাটেনডেন্স',
      icon: <CalendarCheck className="w-4 h-4" />,
    },
    {
      id: 'resets',
      label: 'পাসওয়ার্ড রিসেট',
      icon: <KeyRound className="w-4 h-4" />,
      badge: overview?.totals.pendingResets || 0,
    },
    { id: 'slider', label: 'স্লাইডার কন্ট্রোল', icon: <Sliders className="w-4 h-4" /> },
    { id: 'settings', label: 'অ্যাপ সেটিংস', icon: <Settings className="w-4 h-4" /> },
    { id: 'about', label: 'Apps পরিচিতি', icon: <Info className="w-4 h-4" /> },
    { id: 'supabase', label: 'Supabase SQL', icon: <Database className="w-4 h-4" /> },
  ];

  const sectionTitleMap: Record<AdminSection, { title: string; subtitle: string }> = {
    overview: {
      title: 'অ্যানালিটিক্স ওভারভিউ',
      subtitle: '১৩টি ইউনিয়নের সামগ্রিক কার্যক্রম, শিক্ষার্থী ও আর্থিক পরিসংখ্যান পর্যবেক্ষণ করুন।',
    },
    rankings: {
      title: 'ইউনিয়ন রেটিং ও পারফরম্যান্স',
      subtitle: 'স্কুল, শিক্ষার্থী, ইভেন্ট ও কার্যক্রমের ভিত্তিতে স্বয়ংক্রিয় র‍্যাংকিং চার্ট।',
    },
    unions: {
      title: '১৩টি ইউনিয়ন ব্যবস্থাপনা',
      subtitle: 'প্রতিটি ইউনিয়নের সদস্য, স্কুল, শিক্ষার্থী, গ্যালারি ও ব্লক অবস্থা নিয়ন্ত্রণ করুন।',
    },
    users: {
      title: 'সকল ইউনিয়নের এডমিন ও ইউজার তালিকা',
      subtitle: 'প্রতিটি ইউনিয়নের এডমিন ও ইউজারদের নাম, ছবি, নাম্বার ও পাসওয়ার্ড দেখুন এবং পরিচালনা করুন।',
    },
    userApprovals: {
      title: 'ইউজার অ্যাকাউন্ট অনুমোদন',
      subtitle: 'নতুন নিবন্ধিত সাধারণ ইউজারদের আবেদন যাচাই করে অনুমোদন বা বাতিল করুন। অনুমোদনের পরই ইউজার লগইন করতে পারবেন।',
    },
    teacherApprovals: {
      title: 'শিক্ষক অ্যাকাউন্ট অনুমোদন',
      subtitle: 'অ্যাটেনডেন্স অ্যাপে নিবন্ধিত শিক্ষকদের আবেদন যাচাই করে অনুমোদন বা বাতিল করুন।',
    },
    teachers: {
      title: 'অনুমোদিত গীতা শিক্ষক তালিকা',
      subtitle: 'অ্যাটেনডেন্স অ্যাপে নিবন্ধিত ও অনুমোদিত সকল শিক্ষকের স্কুল, ইউনিয়ন ও প্রোফাইল দেখুন।',
    },
    attendance: {
      title: 'শিক্ষার্থী উপস্থিতি (অ্যাটেনডেন্স)',
      subtitle: 'স্কুল ভিত্তিক মাসিক উপস্থিতি কলাম আকারে দেখুন এবং মাস শেষে ডিজাইনড শিট ডাউনলোড করুন।',
    },
    resets: {
      title: 'পাসওয়ার্ড রিসেট রিকোয়েস্ট',
      subtitle: 'ইউনিক কোড মিলিয়ে নতুন পাসওয়ার্ড সেট করুন এবং হোয়াটসঅ্যাপে পাঠান।',
    },
    slider: {
      title: 'হোমপেজ স্লাইডার কন্ট্রোল',
      subtitle: 'সকল ইউনিয়নের হোমপেজে ৩.৫ সেকেন্ড পরপর প্রদর্শিত ইমেজ স্লাইডার পরিচালনা করুন।',
    },
    settings: {
      title: 'অ্যাপ সেটিংস ও নিরাপত্তা',
      subtitle: 'মূল অ্যাপের নাম, লোগো, এডমিন হোয়াটসঅ্যাপ এবং মেইন এডমিন পাসওয়ার্ড পরিবর্তন করুন।',
    },
    about: {
      title: 'Apps সম্পর্কে জানুন এডিটর',
      subtitle: 'পরিচালনা কমিটি ও ডেভেলপার প্রোফাইলের তথ্য ও সোশ্যাল মিডিয়া লিংক হালনাগাদ করুন।',
    },
    supabase: {
      title: 'Supabase ডাটাবেজ স্কিমা',
      subtitle: 'আপনার নিজস্ব Supabase প্রজেক্টে টেবিল তৈরির সম্পূর্ণ PostgreSQL কোড।',
    },
  };

  // Line Chart data for Overview (based on the 13 unions)
  const chartPoints = (overview?.unions || []).map((u) => {
    const rankObj = overview?.rankings.find((r) => r.unionId === u.id);
    const val =
      chartMetric === 'students'
        ? rankObj?.studentCount || 0
        : chartMetric === 'events'
        ? rankObj?.eventCount || 0
        : rankObj?.score || 0;
    return {
      id: u.id,
      shortLabel: `ইউ-${u.serialNo}`,
      fullName: u.name,
      value: val,
    };
  });
  const maxLineVal = Math.max(10, ...chartPoints.map((p) => p.value));

  const chartW = 620;
  const chartH = 210;
  const padX = 28;
  const padY = 20;
  const plotW = chartW - padX * 2;
  const plotH = chartH - padY * 2;

  const svgCoords = chartPoints.map((pt, i) => {
    const x = padX + (i / Math.max(1, chartPoints.length - 1)) * plotW;
    const y = padY + plotH - (pt.value / maxLineVal) * plotH;
    return { ...pt, x, y };
  });

  const linePolyline = svgCoords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPolygon =
    svgCoords.length > 0
      ? `${svgCoords[0].x.toFixed(1)},${padY + plotH} ${linePolyline} ${svgCoords[
          svgCoords.length - 1
        ].x.toFixed(1)},${padY + plotH}`
      : '';

  // Donut 1: Activity Breakdown
  const activitySlices: DonutSlice[] = overview
    ? [
        { label: 'শিক্ষার্থী', value: overview.totals.totalStudents, color: '#6D4AFF' },
        { label: 'সদস্য', value: overview.totals.totalMembers, color: '#38BDF8' },
        { label: 'স্কুল', value: overview.totals.totalSchools, color: '#22C55E' },
        { label: 'ইভেন্ট', value: overview.totals.totalEvents, color: '#F59E0B' },
        { label: 'সভা সিডিউল', value: overview.totals.totalMeetings, color: '#EC4899' },
      ]
    : [];
  const activityTotal = activitySlices.reduce((s, d) => s + d.value, 0);

  // Donut 2: Union Registration & Finance Ratio
  const claimedCount = overview?.totals.claimedUnionsCount || 0;
  const unclaimedCount = Math.max(0, (overview?.totals.unionsCount || 13) - claimedCount);
  const blockedCount = (overview?.unions || []).filter((u) => u.isBlocked).length;
  const unionStateSlices: DonutSlice[] = [
    { label: 'নিবন্ধিত সক্রিয়', value: Math.max(0, claimedCount - blockedCount), color: '#6D4AFF' },
    { label: 'অনিবন্ধিত', value: unclaimedCount, color: '#38BDF8' },
    { label: 'ব্লকড ইউনিয়ন', value: blockedCount, color: '#22C55E' },
  ];
  const unionStateTotal = Math.max(1, unionStateSlices.reduce((s, d) => s + d.value, 0));

  const supaMetrics = overview?.supabaseStorage;
  const supaTotalUsedBytes =
    (supaMetrics?.dbUsedBytes || 0) + (supaMetrics?.storageUsedBytes || 0);
  const supaCombinedQuotaBytes =
    (supaMetrics?.dbQuotaBytes || 500 * 1024 * 1024) +
    (supaMetrics?.storageQuotaBytes || 1024 * 1024 * 1024);
  const supaUsagePct =
    supaCombinedQuotaBytes > 0 ? (supaTotalUsedBytes / supaCombinedQuotaBytes) * 100 : 0;
  const supaPctText =
    supaUsagePct <= 0
      ? '0%'
      : supaUsagePct < 0.1
      ? `${supaUsagePct.toFixed(2)}%`
      : `${supaUsagePct.toFixed(1)}%`;
  const supaIsLive = Boolean(
    supaMetrics ? supaMetrics.connected && supaMetrics.tablesReady : supabaseConnected
  );

  return (
    <div className="min-h-screen bg-[#F6F7FB] dark:bg-[#0B0E17] text-slate-900 dark:text-slate-100 flex">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
        />
      )}

      {/* Left Deep Indigo/Navy Sidebar (DashPro Reference Match) */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 h-screen w-[252px] shrink-0 bg-[#13152A] text-white flex flex-col justify-between transition-transform lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex-1 flex flex-col overflow-hidden">
          {/* Sidebar Brand Logo */}
          <div className="h-16 px-5 flex items-center justify-between">
            <div className="flex items-center gap-3 min-w-0">
              <LogoBadge
                src={brandLogoUrl}
                alt="Bageeshik Admin"
                sizeClass="w-9 h-9"
              />
              <div className="min-w-0">
                <span className="block text-base font-bold tracking-tight truncate leading-tight">
                  Bageeshik Admin
                </span>
                <span className="block text-[10px] text-slate-400 truncate">
                  বাংলাদেশ গীতা শিক্ষা কমিটি
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Sidebar Nav Items with Video-Matched Sliding Active Indicator */}
          <nav className="flex-1 px-3 py-3 space-y-1 overflow-y-auto">
            {sidebarItems.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSection(item.id);
                    setSidebarOpen(false);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className={`relative w-full min-h-[42px] px-3.5 py-2.5 rounded-xl text-[13px] font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    active
                      ? 'text-white font-semibold'
                      : 'text-slate-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="admin-sidebar-active-pill"
                      transition={NAV_SPRING}
                      className="absolute inset-0 rounded-xl bg-gradient-to-r from-[#6D4AFF] to-[#8B5CF6] shadow-lg shadow-indigo-600/30"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-3 truncate">
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className="relative z-10 px-2 py-0.5 rounded-full bg-[#6D4AFF] text-white text-[11px] font-mono tabular-nums border border-white/20">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Supabase Storage & Status Card inside Sidebar */}
        <div className="p-3.5">
          <div className="rounded-2xl bg-white/[0.06] border border-white/10 p-3.5 space-y-3">
            <button
              type="button"
              onClick={() => {
                setSection('supabase');
                setSidebarOpen(false);
              }}
              className="w-full text-left space-y-2.5 cursor-pointer group"
              title="Supabase স্টোরেজ ও বিস্তারিত দেখুন"
            >
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 border ${
                    supaIsLive
                      ? 'bg-emerald-500/20 border-emerald-400/50'
                      : 'bg-[#6D4AFF]/25 border-[#6D4AFF]/50'
                  }`}
                >
                  <Database
                    className={`w-4 h-4 ${supaIsLive ? 'text-emerald-300' : 'text-[#A78BFA]'}`}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <p className="text-xs font-semibold text-white truncate group-hover:text-violet-200 transition-colors">
                      Supabase স্টোরেজ
                    </p>
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        supaIsLive ? 'bg-emerald-400' : 'bg-amber-400'
                      }`}
                    />
                  </div>
                  <p className="text-[11px] text-slate-400 truncate tabular-nums">
                    {formatBytes(supaTotalUsedBytes)} / {formatBytes(supaCombinedQuotaBytes)}
                  </p>
                </div>
              </div>

              <div>
                <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      supaIsLive
                        ? 'bg-gradient-to-r from-emerald-400 to-[#6D4AFF]'
                        : 'bg-gradient-to-r from-[#6D4AFF] to-[#A78BFA]'
                    }`}
                    style={{ width: `${Math.max(6, Math.min(100, supaUsagePct))}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-400 mt-1.5 font-mono tabular-nums">
                  <span className="font-sans">
                    {supaIsLive
                      ? `সিঙ্কড (${supaMetrics?.totalRows || 0} রেকর্ড)`
                      : supaMetrics?.connected
                      ? 'টেবিল অসম্পূর্ণ'
                      : `লোকাল (${supaMetrics?.totalRows || 0} রেকর্ড)`}
                  </span>
                  <span>{supaPctText}</span>
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="w-full min-h-[38px] rounded-xl bg-gradient-to-r from-[#6D4AFF] to-[#8B5CF6] hover:opacity-95 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-md shadow-indigo-600/25 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>লগআউট করুন</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean White Top Bar */}
        <header className="sticky top-0 z-30 bg-[#F6F7FB]/[0.98] dark:bg-[#0B0E17]/[0.98] border-b border-slate-200/70 dark:border-slate-800/70 px-4 sm:px-7 py-4">
          <div className="max-w-[1280px] mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            {/* Left Title + Subtitle */}
            <div className="flex items-start gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="lg:hidden mt-0.5 min-h-[40px] min-w-[40px] rounded-xl bg-white dark:bg-[#151828] border border-slate-200 dark:border-slate-800 flex items-center justify-center shrink-0"
              >
                <Menu className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white truncate">
                  {sectionTitleMap[section].title}
                </h1>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {sectionTitleMap[section].subtitle}
                </p>
              </div>
            </div>

            {/* Right Search + Bell + Admin Profile */}
            <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
              <div className="relative flex-1 sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="যেকোনো ইউনিয়ন খুঁজুন..."
                  className="w-full min-h-[40px] pl-10 pr-4 py-1.5 rounded-xl bg-white dark:bg-[#151828] border border-slate-200/80 dark:border-slate-800 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#6D4AFF]"
                />
              </div>

              <button
                type="button"
                onClick={() => setSection('resets')}
                className="relative min-h-[40px] min-w-[40px] rounded-xl bg-white dark:bg-[#151828] border border-slate-200/80 dark:border-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:border-[#6D4AFF] cursor-pointer"
                title="পাসওয়ার্ড রিসেট রিকোয়েস্ট"
              >
                <Bell className="w-4 h-4" />
                {(overview?.totals.pendingResets || 0) > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#6D4AFF] text-white text-[10px] font-mono font-bold flex items-center justify-center">
                    {overview?.totals.pendingResets}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={onToggleTheme}
                className="min-h-[40px] min-w-[40px] rounded-xl bg-white dark:bg-[#151828] border border-slate-200/80 dark:border-slate-800 flex items-center justify-center text-slate-600 dark:text-amber-400 hover:border-[#6D4AFF] cursor-pointer"
                aria-label="থিম পরিবর্তন"
              >
                {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
              </button>

              <div className="hidden md:flex items-center gap-2.5 pl-2 pr-3 py-1.5 rounded-xl bg-white dark:bg-[#151828] border border-slate-200/80 dark:border-slate-800">
                <LogoBadge
                  src={brandLogoUrl}
                  alt="Bageeshik Admin"
                  sizeClass="w-7 h-7"
                />
                <div className="leading-tight">
                  <p className="text-xs font-bold text-slate-900 dark:text-white">Bageeshik Admin</p>
                  <p className="text-[10px] text-slate-500">সিস্টেম প্রধান</p>
                </div>
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-7 pb-8 max-w-[1280px] w-full mx-auto space-y-5">
          {!overview ? (
            <div className="p-12 text-center text-sm text-slate-500">তথ্য লোড হচ্ছে...</div>
          ) : (
              <motion.div
                key={section}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                className="space-y-5"
              >
              {/* ============================================================
                  1. OVERVIEW DASHBOARD (DASHPRO EXACT CLEAN LAYOUT)
                 ============================================================ */}
              {section === 'overview' && (
                <div className="space-y-5">
                  {/* Action Strip: Date / Period & Export Report Button */}
                  <div className="flex items-center justify-end gap-3 flex-wrap">
                    <div className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white dark:bg-[#151828] border border-slate-200/80 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 inline-flex items-center gap-2 font-mono tabular-nums">
                      <Calendar className="w-3.5 h-3.5 text-slate-500" />
                      <span>সকল ১৩ ইউনিয়ন · {new Date().toLocaleDateString('bn-BD')}</span>
                    </div>
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-gradient-to-r from-[#6D4AFF] to-[#8B5CF6] text-white text-xs font-semibold inline-flex items-center gap-2 shadow-md shadow-indigo-500/20 hover:opacity-95 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>রিপোর্ট এক্সপোর্ট</span>
                    </button>
                  </div>

                  {/* Top 4 KPI Cards with Soft Icons & Mini Sparklines */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                    {[
                      {
                        label: 'মোট শিক্ষার্থী',
                        value: overview.totals.totalStudents.toLocaleString('en-US'),
                        sub: `${overview.totals.totalSchools}টি স্কুল থেকে সংগৃহীত`,
                        icon: <GraduationCap className="w-5 h-5" />,
                        iconBg: 'bg-violet-50 text-[#6D4AFF] dark:bg-violet-950/60 dark:text-violet-400',
                        sparkColor: '#6D4AFF',
                        points: chartPoints.slice(0, 7).map((p) => p.value + 2),
                      },
                      {
                        label: 'মোট কমিটির সদস্য',
                        value: overview.totals.totalMembers.toLocaleString('en-US'),
                        sub: `${overview.totals.totalUsers}টি নিবন্ধিত অ্যাকাউন্ট`,
                        icon: <Users className="w-5 h-5" />,
                        iconBg: 'bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400',
                        sparkColor: '#0EA5E9',
                        points: [3, 6, 4, 8, 7, 11, Math.max(4, overview.totals.totalMembers)],
                      },
                      {
                        label: 'সম্পন্ন ইভেন্ট ও সভা',
                        value: (overview.totals.totalEvents + overview.totals.totalMeetings).toLocaleString(
                          'en-US'
                        ),
                        sub: `${overview.totals.totalEvents} ইভেন্ট · ${overview.totals.totalMeetings} সভা`,
                        icon: <Award className="w-5 h-5" />,
                        iconBg: 'bg-rose-50 text-rose-500 dark:bg-rose-950/60 dark:text-rose-400',
                        sparkColor: '#F43F5E',
                        points: [2, 5, 4, 6, 5, 9, Math.max(3, overview.totals.totalEvents + 2)],
                      },
                      {
                        label: 'সামগ্রিক তহবিল উদ্বৃত্ত',
                        value: formatBdt(overview.totals.totalBalance),
                        sub: `আয় ${formatBdt(overview.totals.totalIncome)} · ব্যয় ${formatBdt(
                          overview.totals.totalExpense
                        )}`,
                        icon: <Wallet className="w-5 h-5" />,
                        iconBg: 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400',
                        sparkColor: '#F59E0B',
                        points: [5, 7, 6, 9, 8, 12, 14],
                      },
                    ].map((kpi) => (
                      <div
                        key={kpi.label}
                        className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${kpi.iconBg}`}
                            >
                              {kpi.icon}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                                {kpi.label}
                              </p>
                              <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
                                {kpi.value}
                              </p>
                            </div>
                          </div>
                          <MiniSparkline color={kpi.sparkColor} points={kpi.points} />
                        </div>
                        <p className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 truncate tabular-nums">
                          {kpi.sub}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Middle Row: Line Area Chart (7 cols) + Donut Chart (5 cols) */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    {/* Left: Visitors Overview -> Union Performance Line Chart */}
                    <div className="lg:col-span-7 bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-5 shadow-xs flex flex-col justify-between">
                      <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
                        <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                          ১৩টি ইউনিয়নের কার্যক্রম বিশ্লেষণ
                        </h2>
                        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0D101B] border border-slate-200/70 dark:border-slate-800">
                          {[
                            { id: 'score' as const, label: 'মোট স্কোর' },
                            { id: 'students' as const, label: 'শিক্ষার্থী' },
                            { id: 'events' as const, label: 'ইভেন্ট' },
                          ].map((m) => {
                            const activeMetric = chartMetric === m.id;
                            return (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => setChartMetric(m.id)}
                                className={`relative px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                                  activeMetric
                                    ? 'text-white'
                                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                                }`}
                              >
                                {activeMetric && (
                                  <motion.span
                                    layoutId="admin-chart-metric-pill"
                                    transition={NAV_SPRING}
                                    className="absolute inset-0 rounded-lg bg-gradient-to-r from-[#6D4AFF] to-[#8B5CF6] shadow-xs"
                                  />
                                )}
                                <span className="relative z-10">{m.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="relative w-full overflow-x-auto">
                        <svg
                          viewBox={`0 0 ${chartW} ${chartH + 24}`}
                          className="w-full min-w-[460px] h-56 select-none"
                        >
                          <defs>
                            <linearGradient id="unionAreaGrad" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#6D4AFF" stopOpacity="0.22" />
                              <stop offset="100%" stopColor="#6D4AFF" stopOpacity="0.0" />
                            </linearGradient>
                          </defs>

                          {/* Horizontal Grid Lines */}
                          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                            const y = padY + plotH - frac * plotH;
                            const labelVal = Math.round(frac * maxLineVal);
                            return (
                              <g key={frac}>
                                <line
                                  x1={padX}
                                  y1={y}
                                  x2={chartW - padX}
                                  y2={y}
                                  stroke="currentColor"
                                  strokeDasharray="3 3"
                                  className="text-slate-200 dark:text-slate-800"
                                />
                                <text
                                  x={padX - 6}
                                  y={y + 4}
                                  textAnchor="end"
                                  className="fill-slate-400 text-[10px] font-mono"
                                >
                                  {labelVal}
                                </text>
                              </g>
                            );
                          })}

                          {/* Gradient Area + Line */}
                          <motion.g
                            key={chartMetric}
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={VIEW_TRANSITION}
                          >
                            {areaPolygon && <polygon points={areaPolygon} fill="url(#unionAreaGrad)" />}
                            {linePolyline && (
                              <polyline
                                fill="none"
                                stroke="#6D4AFF"
                                strokeWidth="2.5"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                points={linePolyline}
                              />
                            )}
                          </motion.g>

                          {/* Interactive Nodes + X-axis labels */}
                          {svgCoords.map((pt, idx) => {
                            const isHovered = hoveredUnionIdx === idx;
                            return (
                              <g
                                key={pt.id}
                                onMouseEnter={() => setHoveredUnionIdx(idx)}
                                onMouseLeave={() => setHoveredUnionIdx(null)}
                                onClick={() => {
                                  setSelectedUnionId(pt.id);
                                  setSection('unions');
                                }}
                                className="cursor-pointer"
                              >
                                <motion.circle
                                  cx={pt.x}
                                  animate={{ cy: pt.y, r: isHovered ? 6 : 4 }}
                                  transition={NAV_SPRING}
                                  fill="#FFFFFF"
                                  stroke="#6D4AFF"
                                  strokeWidth="2.5"
                                />
                                <text
                                  x={pt.x}
                                  y={padY + plotH + 18}
                                  textAnchor="middle"
                                  className="fill-slate-400 text-[9.5px] font-medium"
                                >
                                  {pt.shortLabel}
                                </text>
                              </g>
                            );
                          })}
                        </svg>

                        {/* Floating Tooltip matching Visitors Overview */}
                        {hoveredUnionIdx !== null && svgCoords[hoveredUnionIdx] && (
                          <div className="mt-1 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3.5 py-2 shadow-md inline-flex items-center gap-3 text-xs">
                            <span className="font-semibold text-slate-700 dark:text-slate-200">
                              {svgCoords[hoveredUnionIdx].fullName}
                            </span>
                            <span className="font-bold font-mono tabular-nums text-[#6D4AFF] dark:text-violet-400">
                              {svgCoords[hoveredUnionIdx].value}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Right: Traffic by Source -> Activity Distribution Donut */}
                    <div className="lg:col-span-5 bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-5 shadow-xs flex flex-col justify-between">
                      <div className="flex items-center justify-between gap-2 mb-4">
                        <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                          সামগ্রিক কার্যক্রম বণ্টন
                        </h2>
                        <span className="text-xs text-slate-500">মোট হিসাব</span>
                      </div>

                      <div className="flex flex-col sm:flex-row items-center justify-between gap-5 my-auto">
                        <DonutChart
                          slices={activitySlices}
                          centerValue={activityTotal.toLocaleString('en-US')}
                          centerLabel="মোট এন্ট্রি"
                        />

                        <div className="flex-1 w-full space-y-2.5">
                          {activitySlices.map((s) => {
                            const pct =
                              activityTotal > 0 ? ((s.value / activityTotal) * 100).toFixed(1) : '0.0';
                            return (
                              <div
                                key={s.label}
                                className="flex items-center justify-between gap-2 text-xs"
                              >
                                <span className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                                  <span
                                    className="w-2.5 h-2.5 rounded-full shrink-0"
                                    style={{ backgroundColor: s.color }}
                                  />
                                  <span>{s.label}</span>
                                </span>
                                <span className="font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                                  {pct}%
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Bottom Row: Top Unions Table (7 cols) + Union Status Donut (5 cols) */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    {/* Left: Top Unions Table (matching Top Pages table with thin progress bars) */}
                    <div className="lg:col-span-7 bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-5 shadow-xs">
                      <div className="flex items-center justify-between mb-4">
                        <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                          শীর্ষ ইউনিয়নসমূহ
                        </h2>
                        <span className="text-xs text-slate-500 tabular-nums">
                          শীর্ষ ৫টি ইউনিয়ন
                        </span>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] font-semibold text-slate-400">
                              <th className="pb-2.5 pr-3">ইউনিয়ন</th>
                              <th className="pb-2.5 px-2 text-right">স্কুল</th>
                              <th className="pb-2.5 px-2 text-right">শিক্ষার্থী</th>
                              <th className="pb-2.5 px-2 text-right">ইভেন্ট</th>
                              <th className="pb-2.5 pl-2 text-right">স্কোর</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
                            {filteredRankings.slice(0, 5).map((r) => {
                              const topScore = Math.max(1, overview.rankings[0]?.score || 1);
                              const barPct = Math.max(8, Math.round((r.score / topScore) * 100));
                              return (
                                <tr
                                  key={r.unionId}
                                  onClick={() => {
                                    setSelectedUnionId(r.unionId);
                                    setSection('unions');
                                  }}
                                  className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                                >
                                  <td className="py-3 pr-3 min-w-[190px]">
                                    <p className="font-semibold text-slate-800 dark:text-slate-100 truncate max-w-[220px]">
                                      {r.unionName}
                                    </p>
                                    <div className="mt-1.5 h-1.5 w-36 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                      <div
                                        className="h-full rounded-full bg-[#6D4AFF]"
                                        style={{ width: `${barPct}%` }}
                                      />
                                    </div>
                                  </td>
                                  <td className="py-3 px-2 text-right font-mono tabular-nums font-medium">
                                    {r.schoolCount}
                                  </td>
                                  <td className="py-3 px-2 text-right font-mono tabular-nums font-medium">
                                    {r.studentCount}
                                  </td>
                                  <td className="py-3 px-2 text-right font-mono tabular-nums font-medium">
                                    {r.eventCount}
                                  </td>
                                  <td className="py-3 pl-2 text-right font-mono tabular-nums font-bold text-[#6D4AFF] dark:text-violet-400">
                                    {r.score}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      <div className="pt-4 mt-2 border-t border-slate-100 dark:border-slate-800 text-center">
                        <button
                          type="button"
                          onClick={() => setSection('rankings')}
                          className="text-xs font-semibold text-[#6D4AFF] dark:text-violet-400 hover:underline cursor-pointer"
                        >
                          সকল ১৩টি ইউনিয়নের রেটিং দেখুন
                        </button>
                      </div>
                    </div>

                    {/* Right: Device Breakdown -> Union Registration & Status Breakdown */}
                    <div className="lg:col-span-5 bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-5 shadow-xs flex flex-col justify-between gap-4">
                      <div className="flex items-center justify-between">
                        <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                          ইউনিয়ন নিবন্ধন অবস্থা
                        </h2>
                        <span className="text-xs text-slate-500">১৩টি ইউনিয়ন</span>
                      </div>

                      <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                        <DonutChart
                          slices={unionStateSlices}
                          centerIcon={
                            <Building2 className="w-7 h-7 text-slate-400 dark:text-slate-500" />
                          }
                        />

                        <div className="flex-1 w-full space-y-3">
                          {unionStateSlices.map((s) => {
                            const pct = ((s.value / unionStateTotal) * 100).toFixed(1);
                            return (
                              <div
                                key={s.label}
                                className="flex items-center justify-between gap-2 text-xs"
                              >
                                <div className="flex items-center gap-2">
                                  <span
                                    className="w-2.5 h-2.5 rounded-full shrink-0"
                                    style={{ backgroundColor: s.color }}
                                  />
                                  <div>
                                    <p className="font-semibold text-slate-800 dark:text-slate-200">
                                      {s.label}
                                    </p>
                                    <p className="text-[11px] text-slate-400 font-mono tabular-nums">
                                      {s.value}টি ইউনিয়ন
                                    </p>
                                  </div>
                                </div>
                                <span className="font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                                  {pct}%
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Bottom Insight Row matching the screenshot */}
                      <button
                        type="button"
                        onClick={() => setSection('unions')}
                        className="w-full rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200/70 dark:border-slate-800 px-3.5 py-3 flex items-center justify-between gap-3 text-left hover:border-[#6D4AFF]/50 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Info className="w-4 h-4 text-[#6D4AFF] shrink-0" />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                              সব ইউনিয়নের বিস্তারিত তথ্য ও ব্লক নিয়ন্ত্রণ
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              যেকোনো ইউনিয়নে প্রবেশ করে সদস্য, স্কুল ও হিসাব যাচাই করুন।
                            </p>
                          </div>
                        </div>
                        <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* ============================================================
                  2. UNION RANKINGS & REASON CHART
                 ============================================================ */}
              {section === 'rankings' && (
                <div className="space-y-3">
                  {filteredRankings.map((r) => (
                    <div
                      key={r.unionId}
                      onClick={() => {
                        setSelectedUnionId(r.unionId);
                        setSection('unions');
                      }}
                      className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 hover:border-[#6D4AFF]/50 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-xs cursor-pointer transition-all"
                    >
                      <div className="flex items-start gap-4">
                        <div
                          className={`w-11 h-11 rounded-2xl font-bold font-mono tabular-nums text-base flex items-center justify-center shrink-0 ${
                            r.rank === 1
                              ? 'bg-gradient-to-br from-[#6D4AFF] to-[#8B5CF6] text-white shadow-md shadow-indigo-500/25'
                              : r.rank === 2
                              ? 'bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300'
                              : r.rank === 3
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          #{r.rank}
                        </div>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-base font-bold">{r.unionName}</h3>
                            <span className="text-xs font-mono tabular-nums text-[#6D4AFF] dark:text-violet-400 font-semibold">
                              স্কোর: {r.score}
                            </span>
                          </div>
                          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                            {r.reasonText}
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-4 gap-3 text-center bg-slate-50 dark:bg-[#0D101B] rounded-xl p-3 border border-slate-200/70 dark:border-slate-800 shrink-0 tabular-nums text-xs">
                        <div>
                          <p className="text-slate-500">স্কুল</p>
                          <p className="font-bold font-mono text-sm mt-0.5">{r.schoolCount}</p>
                        </div>
                        <div>
                          <p className="text-slate-500">শিক্ষার্থী</p>
                          <p className="font-bold font-mono text-sm mt-0.5">{r.studentCount}</p>
                        </div>
                        <div>
                          <p className="text-slate-500">ইভেন্ট</p>
                          <p className="font-bold font-mono text-sm mt-0.5">{r.eventCount}</p>
                        </div>
                        <div>
                          <p className="text-slate-500">ব্যয়</p>
                          <p className="font-bold font-mono text-sm mt-0.5">
                            {formatBdt(r.totalExpense)}
                          </p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* ============================================================
                  3. 13 UNIONS INSPECTOR, PER-UNION GRAPHS & FULL EDIT
                 ============================================================ */}
              {section === 'unions' && (
                <Suspense fallback={<AdminTableSkeleton rows={6} />}>
                  <AdminUnionInspector
                    unions={filteredUnions}
                    rankings={overview.rankings}
                    selectedUnionId={selectedUnionId}
                    onSelectUnion={setSelectedUnionId}
                    unionDetail={unionDetail}
                    onRefreshUnion={loadUnionDetail}
                    onRefreshOverview={loadOverview}
                    onToggleUnionBlock={handleToggleUnionBlock}
                    onToggleUserBlock={handleToggleUserBlock}
                    onToast={onToast}
                  />
                </Suspense>
              )}

              {/* ============================================================
                  3B. ALL UNION ADMINS & USERS DIRECTORY (NAME, IMAGE, PHONE, PASSWORD)
                 ============================================================ */}
              {section === 'users' && (
                <Suspense fallback={<AdminTableSkeleton rows={6} />}>
                  <AdminUsersDirectory
                    mode="directory"
                    unions={overview.unions}
                    searchQuery={searchQuery}
                    onRefreshOverview={loadOverview}
                    onToast={onToast}
                  />
                </Suspense>
              )}

              {/* ============================================================
                  3B2. REGISTERED USERS APPROVAL QUEUE
                 ============================================================ */}
              {section === 'userApprovals' && (
                <Suspense fallback={<AdminTableSkeleton rows={6} />}>
                  <AdminUsersDirectory
                    mode="approvals"
                    unions={overview.unions}
                    searchQuery={searchQuery}
                    onRefreshOverview={loadOverview}
                    onToast={onToast}
                  />
                </Suspense>
              )}

              {/* ============================================================
                  3C. ATTENDANCE TEACHERS APPROVAL
                 ============================================================ */}
              {section === 'teacherApprovals' && (
                <Suspense fallback={<AdminTableSkeleton rows={6} />}>
                  <AdminAttendancePanel
                    mode="teachers"
                    appName={overview.globalSettings.appName}
                    unions={overview.unions}
                    searchQuery={searchQuery}
                    onRefreshOverview={loadOverview}
                    onToast={onToast}
                  />
                </Suspense>
              )}

              {/* ============================================================
                  3C2. APPROVED TEACHERS DIRECTORY ("শিক্ষক")
                 ============================================================ */}
              {section === 'teachers' && (
                <Suspense fallback={<AdminTableSkeleton rows={6} />}>
                  <AdminAttendancePanel
                    mode="directory"
                    appName={overview.globalSettings.appName}
                    unions={overview.unions}
                    searchQuery={searchQuery}
                    onRefreshOverview={loadOverview}
                    onToast={onToast}
                  />
                </Suspense>
              )}

              {/* ============================================================
                  3D. MONTHLY ATTENDANCE REGISTER & DESIGNED SHEET EXPORT
                 ============================================================ */}
              {section === 'attendance' && (
                <Suspense fallback={<AdminTableSkeleton rows={8} />}>
                  <AdminAttendancePanel
                    mode="attendance"
                    appName={overview.globalSettings.appName}
                    unions={overview.unions}
                    searchQuery={searchQuery}
                    onRefreshOverview={loadOverview}
                    onToast={onToast}
                  />
                </Suspense>
              )}

              {/* ============================================================
                  4. PASSWORD RESET REQUESTS
                 ============================================================ */}
              {section === 'resets' && (
                <div className="space-y-3">
                  {overview.passwordResetRequests.length === 0 ? (
                    <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-10 text-center text-sm text-slate-500">
                      এখনো কোনো পাসওয়ার্ড রিসেট রিকোয়েস্ট আসেনি।
                    </div>
                  ) : (
                    overview.passwordResetRequests.map((reqItem) => {
                      const savedNewPass =
                        resolvedPasswords[reqItem.id] || newPasswords[reqItem.id] || '';
                      return (
                        <div
                          key={reqItem.id}
                          className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-xs"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-base font-bold">{reqItem.userName}</span>
                              <span className="text-xs font-mono font-bold text-[#6D4AFF] dark:text-violet-400">
                                কোড: {reqItem.uniqueCode}
                              </span>
                              <span
                                className={`text-xs font-semibold ${
                                  reqItem.status === 'completed'
                                    ? 'text-emerald-600'
                                    : 'text-amber-600'
                                }`}
                              >
                                · {reqItem.status === 'completed' ? 'সম্পন্ন' : 'অপেক্ষমাণ'}
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 font-mono tabular-nums">
                              নাম্বার: {reqItem.phone} · ইউনিয়ন: {reqItem.unionName}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={newPasswords[reqItem.id] || ''}
                              onChange={(e) =>
                                setNewPasswords((prev) => ({
                                  ...prev,
                                  [reqItem.id]: e.target.value,
                                }))
                              }
                              placeholder="নতুন পাসওয়ার্ড লিখুন"
                              className="min-h-[42px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs font-mono"
                            />
                            <button
                              type="button"
                              onClick={() => handleResolveReset(reqItem)}
                              className="min-h-[42px] px-4 py-1.5 rounded-xl bg-gradient-to-r from-[#6D4AFF] to-[#8B5CF6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <CheckCircle2 className="w-4 h-4" />
                              <span>সেট করুন</span>
                            </button>

                            <a
                              href={formatWhatsAppHref(
                                reqItem.phone,
                                buildUserNewPassWhatsApp(
                                  reqItem,
                                  savedNewPass || '[সেট করা নতুন পাসওয়ার্ড]'
                                )
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() =>
                                void copyUserNewPassMessage(
                                  reqItem,
                                  savedNewPass || '[সেট করা নতুন পাসওয়ার্ড]',
                                  true
                                )
                              }
                              className="min-h-[42px] px-4 py-1.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                            >
                              <Send className="w-3.5 h-3.5" />
                              <span>সেন্ড</span>
                            </a>
                            <button
                              type="button"
                              onClick={() =>
                                void copyUserNewPassMessage(
                                  reqItem,
                                  savedNewPass || '[সেট করা নতুন পাসওয়ার্ড]',
                                  false
                                )
                              }
                              className="min-h-[42px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D101B] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              <span>কপি</span>
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* ============================================================
                  5. GLOBAL SLIDER CONTROL
                 ============================================================ */}
              {section === 'slider' && (
                <div className="space-y-5">
                  <form
                    onSubmit={handleAddSlide}
                    className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-5 space-y-4 shadow-xs"
                  >
                    <h2 className="text-base font-bold flex items-center gap-2">
                      <ImagePlus className="w-5 h-5 text-[#6D4AFF]" />
                      <span>হোমপেজ স্লাইডারে নতুন ছবি যুক্ত করুন</span>
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <label className="min-h-[44px] px-4 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] flex items-center gap-2 cursor-pointer text-xs">
                        <Upload className="w-4 h-4 text-[#6D4AFF]" />
                        <span>{slideImage ? 'ছবি নির্বাচিত হয়েছে' : 'ছবি আপলোড করুন'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            if (f) setSlideImage(await readFileAsResizedDataUrl(f, 1200, 0.84));
                          }}
                          className="hidden"
                        />
                      </label>
                      <input
                        type="text"
                        value={slideCaption}
                        onChange={(e) => setSlideCaption(e.target.value)}
                        placeholder="স্লাইড ক্যাপশন (ঐচ্ছিক)"
                        className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-sm"
                      />
                    </div>
                    <button
                      type="submit"
                      className="min-h-[42px] px-5 py-2 rounded-xl bg-gradient-to-r from-[#6D4AFF] to-[#8B5CF6] text-white text-xs font-semibold cursor-pointer"
                    >
                      স্লাইড যুক্ত করুন
                    </button>
                  </form>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    {overview.sliderImages.map((s) => (
                      <div
                        key={s.id}
                        className="relative bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 overflow-hidden shadow-xs"
                      >
                        <SafeImage
                          src={s.imageUrl}
                          alt={s.caption || 'স্লাইড'}
                          className="w-full h-40 object-cover"
                        />
                        <p className="p-3 text-xs font-medium truncate">
                          {s.caption || 'ক্যাপশন নেই'}
                        </p>
                        <button
                          type="button"
                          onClick={() => handleDeleteSlide(s.id)}
                          className="absolute top-2 right-2 w-8 h-8 rounded-full bg-rose-600 text-white flex items-center justify-center cursor-pointer shadow"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ============================================================
                  6. GLOBAL APP SETTINGS & MAIN ADMIN PASSWORD CHANGE
                 ============================================================ */}
              {section === 'settings' && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                  <form
                    onSubmit={handleSaveGlobalSettings}
                    className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-6 space-y-4 shadow-xs"
                  >
                    <h2 className="text-base font-bold">অ্যাপের নাম, লোগো ও এডমিন হোয়াটসঅ্যাপ</h2>
                    <div>
                      <label className="block text-xs font-semibold mb-1.5">অ্যাপের নাম</label>
                      <input
                        type="text"
                        value={appName}
                        onChange={(e) => setAppName(e.target.value)}
                        required
                        className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1.5">
                        অ্যাপ লোগো (লিংক দিন অথবা ফাইল আপলোড করুন)
                      </label>
                      <div className="flex items-center gap-3">
                        <LogoBadge src={appLogoUrl} alt={appName} sizeClass="w-12 h-12" />
                        <input
                          type="text"
                          value={appLogoUrl}
                          onChange={(e) => setAppLogoUrl(e.target.value)}
                          className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
                        />
                        <label className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer flex items-center text-xs font-semibold">
                          আপলোড
                          <input
                            type="file"
                            accept="image/*"
                            onChange={async (e) => {
                              const f = e.target.files?.[0];
                              if (f) setAppLogoUrl(await readFileAsResizedDataUrl(f, 400, 0.85));
                            }}
                            className="hidden"
                          />
                        </label>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold mb-1.5">
                        মেইন এডমিন হোয়াটসঅ্যাপ নাম্বার (ফরগট পাসওয়ার্ড রিকোয়েস্টের জন্য)
                      </label>
                      <input
                        type="text"
                        value={adminWhatsapp}
                        onChange={(e) => setAdminWhatsapp(e.target.value)}
                        required
                        className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-sm font-mono"
                      />
                    </div>
                    <button
                      type="submit"
                      className="min-h-[44px] px-6 py-2 rounded-xl bg-gradient-to-r from-[#6D4AFF] to-[#8B5CF6] text-white text-sm font-semibold cursor-pointer"
                    >
                      সেটিংস সেভ করুন
                    </button>
                  </form>

                  <form
                    onSubmit={handleChangeAdminPassword}
                    className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-6 space-y-4 shadow-xs"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-[#6D4AFF]/15 text-[#6D4AFF] dark:text-violet-300 flex items-center justify-center shrink-0">
                        <Lock className="w-4 h-4" />
                      </div>
                      <div>
                        <h2 className="text-base font-bold">মেইন এডমিন পাসওয়ার্ড পরিবর্তন</h2>
                        <p className="text-xs text-slate-500">
                          নিরাপত্তার জন্য এডমিন প্যানেলে প্রবেশের পাসওয়ার্ড এখান থেকে পরিবর্তন করুন।
                        </p>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold mb-1.5">বর্তমান পাসওয়ার্ড</label>
                      <input
                        type="password"
                        value={curAdminPass}
                        onChange={(e) => setCurAdminPass(e.target.value)}
                        required
                        placeholder="বর্তমান মেইন এডমিন পাসওয়ার্ড"
                        className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold mb-1.5">নতুন পাসওয়ার্ড</label>
                      <input
                        type="password"
                        value={newAdminPass}
                        onChange={(e) => setNewAdminPass(e.target.value)}
                        required
                        minLength={6}
                        placeholder="কমপক্ষে ৬ অক্ষরের নতুন পাসওয়ার্ড"
                        className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold mb-1.5">নতুন পাসওয়ার্ড নিশ্চিত করুন</label>
                      <input
                        type="password"
                        value={confirmAdminPass}
                        onChange={(e) => setConfirmAdminPass(e.target.value)}
                        required
                        minLength={6}
                        placeholder="পুনরায় নতুন পাসওয়ার্ড দিন"
                        className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-sm"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={changingAdminPass}
                      className="min-h-[44px] px-6 py-2 rounded-xl bg-slate-900 dark:bg-[#6D4AFF] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {changingAdminPass ? 'পরিবর্তন হচ্ছে...' : 'পাসওয়ার্ড পরিবর্তন করুন'}
                    </button>
                  </form>
                </div>
              )}

              {/* ============================================================
                  7. ABOUT APP & DEVELOPER EDITOR
                 ============================================================ */}
              {section === 'about' && devForm && (
                <div className="space-y-6">
                  <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-5 space-y-4 shadow-xs">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-base font-bold">অ্যাপ পরিচালনা কমিটি যুক্ত ও এডিট করুন</h2>
                      <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                        মোট {overview.committeeDirectors.length} জন
                      </span>
                    </div>
                    <form onSubmit={handleAddDirector} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        value={dirName}
                        onChange={(e) => setDirName(e.target.value)}
                        placeholder="পরিচালকের নাম"
                        required
                        className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-sm"
                      />
                      <input
                        type="text"
                        value={dirRole}
                        onChange={(e) => setDirRole(e.target.value)}
                        placeholder="পদবী"
                        required
                        className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-sm"
                      />
                      <input
                        type="text"
                        value={dirWhatsapp}
                        onChange={(e) => setDirWhatsapp(e.target.value)}
                        placeholder="হোয়াটসঅ্যাপ নাম্বার"
                        className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-sm font-mono"
                      />
                      <div className="flex items-center gap-2">
                        <label className="flex-1 min-h-[42px] px-3 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 flex items-center gap-2 cursor-pointer text-xs">
                          <Upload className="w-4 h-4 text-[#6D4AFF] shrink-0" />
                          <span className="truncate">
                            {dirPhoto ? 'ছবি নির্বাচিত হয়েছে' : 'ছবি আপলোড'}
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={async (e) => {
                              const f = e.target.files?.[0];
                              if (f) setDirPhoto(await readFileAsResizedDataUrl(f, 400, 0.82));
                              e.target.value = '';
                            }}
                            className="hidden"
                          />
                        </label>
                        {dirPhoto && (
                          <button
                            type="button"
                            onClick={() => setDirPhoto('')}
                            title="নির্বাচিত ছবি সরান"
                            className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs text-rose-600 cursor-pointer shrink-0"
                          >
                            সরান
                          </button>
                        )}
                      </div>
                      <button
                        type="submit"
                        disabled={addingDirector}
                        className="sm:col-span-2 min-h-[42px] rounded-xl bg-gradient-to-r from-[#6D4AFF] to-[#8B5CF6] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                      >
                        {addingDirector ? 'যুক্ত হচ্ছে...' : 'পরিচালক যুক্ত করুন'}
                      </button>
                    </form>

                    {overview.committeeDirectors.length === 0 ? (
                      <div className="p-6 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500">
                        পরিচালনা কমিটির কোনো সদস্য যুক্ত নেই। উপরের ফর্ম থেকে নতুন সদস্য যুক্ত করুন।
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                        {overview.committeeDirectors.map((d) => {
                          const isEditing = editingDirId === d.id;
                          const isSaving = savingDirId === d.id;
                          const isDeleting = deletingDirId === d.id;
                          return (
                            <div
                              key={d.id}
                              className={`p-3.5 rounded-xl border transition-colors ${
                                isEditing
                                  ? 'sm:col-span-2 border-[#6D4AFF]/50 bg-slate-50/70 dark:bg-[#0D101B]/70'
                                  : 'border-slate-200/80 dark:border-slate-800'
                              }`}
                            >
                              {isEditing ? (
                                <form
                                  onSubmit={(e) => handleSaveDirectorEdit(e, d.id)}
                                  className="space-y-3"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <p className="text-xs font-bold text-[#6D4AFF]">
                                      পরিচালকের তথ্য এডিট করুন
                                    </p>
                                    <button
                                      type="button"
                                      onClick={handleCancelEditDirector}
                                      className="text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 cursor-pointer inline-flex items-center gap-1"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                      <span>বাতিল</span>
                                    </button>
                                  </div>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <input
                                      type="text"
                                      value={editDirForm.name}
                                      onChange={(e) =>
                                        setEditDirForm((prev) => ({ ...prev, name: e.target.value }))
                                      }
                                      placeholder="পরিচালকের নাম"
                                      required
                                      className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#151828] text-sm"
                                    />
                                    <input
                                      type="text"
                                      value={editDirForm.role}
                                      onChange={(e) =>
                                        setEditDirForm((prev) => ({ ...prev, role: e.target.value }))
                                      }
                                      placeholder="পদবী"
                                      required
                                      className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#151828] text-sm"
                                    />
                                    <input
                                      type="text"
                                      value={editDirForm.whatsapp}
                                      onChange={(e) =>
                                        setEditDirForm((prev) => ({
                                          ...prev,
                                          whatsapp: e.target.value,
                                        }))
                                      }
                                      placeholder="হোয়াটসঅ্যাপ নাম্বার"
                                      className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#151828] text-sm font-mono"
                                    />
                                    <div className="flex items-center gap-2">
                                      {editDirForm.photoUrl && (
                                        <SafeImage
                                          src={editDirForm.photoUrl}
                                          alt={editDirForm.name || d.name}
                                          className="w-10 h-10 rounded-xl object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                                        />
                                      )}
                                      <label className="flex-1 min-h-[40px] px-3 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#151828] flex items-center gap-2 cursor-pointer text-xs">
                                        <Upload className="w-3.5 h-3.5 text-[#6D4AFF] shrink-0" />
                                        <span className="truncate">
                                          {editDirForm.photoUrl ? 'ছবি পরিবর্তন' : 'ছবি আপলোড'}
                                        </span>
                                        <input
                                          type="file"
                                          accept="image/*"
                                          onChange={async (e) => {
                                            const f = e.target.files?.[0];
                                            if (f) {
                                              const url = await readFileAsResizedDataUrl(f, 400, 0.82);
                                              setEditDirForm((prev) => ({ ...prev, photoUrl: url }));
                                            }
                                            e.target.value = '';
                                          }}
                                          className="hidden"
                                        />
                                      </label>
                                      {editDirForm.photoUrl && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setEditDirForm((prev) => ({ ...prev, photoUrl: '' }))
                                          }
                                          className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#151828] text-xs text-rose-600 cursor-pointer shrink-0"
                                        >
                                          ছবি সরান
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                  <div className="flex items-center justify-end gap-2">
                                    <button
                                      type="button"
                                      onClick={handleCancelEditDirector}
                                      className="min-h-[38px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                                    >
                                      বাতিল
                                    </button>
                                    <button
                                      type="submit"
                                      disabled={isSaving}
                                      className="min-h-[38px] px-4 rounded-xl bg-gradient-to-r from-[#6D4AFF] to-[#8B5CF6] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                                    >
                                      {isSaving ? 'সেভ হচ্ছে...' : 'তথ্য সেভ করুন'}
                                    </button>
                                  </div>
                                </form>
                              ) : (
                                <div className="flex items-center justify-between gap-3">
                                  <div className="flex items-center gap-3 min-w-0">
                                    <SafeImage
                                      src={d.photoUrl}
                                      alt={d.name}
                                      fallbackLabel={d.name.slice(0, 2)}
                                      className="w-11 h-11 rounded-xl object-cover shrink-0"
                                    />
                                    <div className="min-w-0">
                                      <p className="text-sm font-bold truncate">{d.name}</p>
                                      <p className="text-xs text-slate-500 truncate">{d.role}</p>
                                      {d.whatsapp && (
                                        <p className="text-[11px] font-mono text-slate-400 mt-0.5 truncate">
                                          {d.whatsapp}
                                        </p>
                                      )}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => startEditDirector(d)}
                                      title="তথ্য এডিট করুন"
                                      className="p-2 rounded-lg text-[#6D4AFF] hover:bg-[#6D4AFF]/10 cursor-pointer transition-colors"
                                    >
                                      <Pencil className="w-4 h-4" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isDeleting}
                                      onClick={() => handleDeleteDirector(d.id)}
                                      title="পরিচালক ডিলিট করুন"
                                      className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer transition-colors disabled:opacity-50"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <form
                    onSubmit={handleSaveDeveloper}
                    className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-5 space-y-4 shadow-xs"
                  >
                    <h2 className="text-base font-bold">ডেভেলপার ইনফো ও সোশ্যাল মিডিয়া বাটন এডিট</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <input
                        type="text"
                        value={devForm.name}
                        onChange={(e) => setDevForm({ ...devForm, name: e.target.value })}
                        placeholder="ডেভেলপারের নাম"
                        className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-sm"
                      />
                      <input
                        type="text"
                        value={devForm.role}
                        onChange={(e) => setDevForm({ ...devForm, role: e.target.value })}
                        placeholder="পদবী"
                        className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-sm"
                      />
                      <input
                        type="url"
                        value={devForm.facebook}
                        onChange={(e) => setDevForm({ ...devForm, facebook: e.target.value })}
                        placeholder="Facebook URL"
                        className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
                      />
                      <input
                        type="url"
                        value={devForm.whatsapp}
                        onChange={(e) => setDevForm({ ...devForm, whatsapp: e.target.value })}
                        placeholder="WhatsApp URL"
                        className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
                      />
                      <input
                        type="url"
                        value={devForm.telegram}
                        onChange={(e) => setDevForm({ ...devForm, telegram: e.target.value })}
                        placeholder="Telegram URL"
                        className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
                      />
                      <input
                        type="url"
                        value={devForm.linkedin}
                        onChange={(e) => setDevForm({ ...devForm, linkedin: e.target.value })}
                        placeholder="LinkedIn URL"
                        className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
                      />
                      <input
                        type="url"
                        value={devForm.twitter}
                        onChange={(e) => setDevForm({ ...devForm, twitter: e.target.value })}
                        placeholder="Twitter URL"
                        className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
                      />
                      <input
                        type="url"
                        value={devForm.portfolio}
                        onChange={(e) => setDevForm({ ...devForm, portfolio: e.target.value })}
                        placeholder="Portfolio URL"
                        className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
                      />
                    </div>
                    <div className="flex items-center gap-3">
                      <label className="min-h-[42px] px-4 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 flex items-center gap-2 cursor-pointer text-xs">
                        <Upload className="w-4 h-4 text-[#6D4AFF]" />
                        <span>ডেভেলপার ছবি পরিবর্তন</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            if (f) {
                              const url = await readFileAsResizedDataUrl(f, 500, 0.84);
                              setDevForm({ ...devForm, photoUrl: url });
                            }
                          }}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="submit"
                        className="min-h-[42px] px-6 py-2 rounded-xl bg-gradient-to-r from-[#6D4AFF] to-[#8B5CF6] text-white text-xs font-semibold cursor-pointer"
                      >
                        ডেভেলপার তথ্য সেভ করুন
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {/* ============================================================
                  8. SUPABASE STORAGE, LIVE SYNC & SQL SCHEMA
                 ============================================================ */}
              {section === 'supabase' && (
                <div className="space-y-4">
                  {/* Live Storage & Quota Overview */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-4 shadow-xs">
                      <p className="text-xs font-medium text-slate-500">ডাটাবেজ ব্যবহার (৫০০ MB)</p>
                      <p className="text-xl font-bold mt-1 font-mono tabular-nums text-[#6D4AFF]">
                        {formatBytes(supaMetrics?.dbUsedBytes || 0)}
                      </p>
                      <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden mt-2.5">
                        <div
                          className="h-full rounded-full bg-[#6D4AFF]"
                          style={{
                            width: `${Math.max(
                              4,
                              Math.min(
                                100,
                                ((supaMetrics?.dbUsedBytes || 0) /
                                  (supaMetrics?.dbQuotaBytes || 500 * 1024 * 1024)) *
                                  100
                              )
                            )}%`,
                          }}
                        />
                      </div>
                    </div>

                    <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-4 shadow-xs">
                      <p className="text-xs font-medium text-slate-500">বাকেট ফাইল স্টোরেজ (১ GB)</p>
                      <p className="text-xl font-bold mt-1 font-mono tabular-nums text-sky-600 dark:text-sky-400">
                        {formatBytes(supaMetrics?.storageUsedBytes || 0)}
                      </p>
                      <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden mt-2.5">
                        <div
                          className="h-full rounded-full bg-sky-500"
                          style={{
                            width: `${Math.max(
                              3,
                              Math.min(
                                100,
                                ((supaMetrics?.storageUsedBytes || 0) /
                                  (supaMetrics?.storageQuotaBytes || 1024 * 1024 * 1024)) *
                                  100
                              )
                            )}%`,
                          }}
                        />
                      </div>
                    </div>

                    <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-4 shadow-xs">
                      <p className="text-xs font-medium text-slate-500">মোট সংরক্ষিত রেকর্ড</p>
                      <p className="text-xl font-bold mt-1 font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                        {supaMetrics?.totalRows || 0} টি
                      </p>
                      <p className="text-[11px] text-slate-500 mt-1.5">
                        ১৮টি ডাটাবেজ টেবিল জুড়ে
                      </p>
                    </div>

                    <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-4 shadow-xs">
                      <p className="text-xs font-medium text-slate-500">Supabase ক্লাউড অবস্থা</p>
                      <p
                        className={`text-sm font-bold mt-1 ${
                          supaIsLive
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {supaIsLive
                          ? 'সংযুক্ত ও অটো-সিঙ্ক চালু'
                          : supaMetrics?.connected
                          ? 'সংযুক্ত (টেবিল যাচাই প্রয়োজন)'
                          : 'অফলাইন (সার্ভার Secrets সেট করুন)'}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-1.5 truncate">
                        {supaMetrics?.lastSyncAt
                          ? `শেষ সিঙ্ক: ${new Date(supaMetrics.lastSyncAt).toLocaleString('bn-BD')}`
                          : 'এখনো ম্যানুয়াল সিঙ্ক হয়নি'}
                      </p>
                    </div>
                  </div>

                  {!supaMetrics?.connected && (
                    <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 p-4 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                      <strong>গুরুত্বপূর্ণ নির্দেশনা:</strong> আপনি Supabase-এ SQL কোড রান করার পর অ্যাপের সকল ডাটা সরাসরি আপনার Supabase ডাটাবেজে সেভ করতে প্রজেক্টের <strong>Settings → Secrets</strong> থেকে <code>SUPABASE_URL</code> এবং <code>SUPABASE_SERVICE_ROLE_KEY</code> যুক্ত করুন। যুক্ত করার সাথে সাথেই সকল ফর্ম ও এডমিন প্যানেলের ডাটা স্বয়ংক্রিয়ভাবে Supabase-এ সিঙ্ক হতে থাকবে।
                    </div>
                  )}

                  {supaMetrics?.lastError && (
                    <div className="rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 p-3.5 text-xs text-rose-800 dark:text-rose-200">
                      সিঙ্ক ত্রুটি: {supaMetrics.lastError}
                    </div>
                  )}

                  {/* Per-Table Live Row Counts */}
                  {supaMetrics && (
                    <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-5 shadow-xs space-y-3">
                      <h3 className="text-sm font-bold">২০টি Supabase টেবিলের বর্তমান ডাটা</h3>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                        {supaMetrics.tableCounts.map((tb) => (
                          <div
                            key={tb.table}
                            className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0D101B] px-3 py-2.5 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold truncate">{tb.label}</p>
                              <p className="text-[10px] font-mono text-slate-400 truncate">
                                {tb.table}
                              </p>
                            </div>
                            <span className="px-2 py-0.5 rounded-lg bg-[#6D4AFF]/10 text-[#6D4AFF] dark:text-violet-300 text-xs font-mono font-bold tabular-nums shrink-0">
                              {tb.rows}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* SQL Schema & Sync Controls */}
                  <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-5 space-y-4 shadow-xs">
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <div>
                        <h2 className="text-base font-bold">
                          সম্পূর্ণ ওয়েবসাইট ও এডমিন প্যানেল — Supabase PostgreSQL SQL স্কিমা
                        </h2>
                        <p className="text-xs text-slate-500 mt-0.5">
                          বর্তমান স্ট্যাটাস:{' '}
                          {supaIsLive
                            ? 'Supabase সংযুক্ত ও সক্রিয় রয়েছে'
                            : 'লোকাল বিল্ট-ইন স্টোরেজ সক্রিয় (Supabase SQL প্রস্তুত)'}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={supabaseSyncBusy}
                          onClick={async () => {
                            setSupabaseSyncBusy(true);
                            try {
                              const res = await apiFetch<{
                                connected: boolean;
                                ready: boolean;
                                message: string;
                              }>('/api/main-admin/supabase-status');
                              setSupabaseStatusMsg(res.message);
                              await Promise.all([loadStatus(), loadOverview()]);
                              onToast(res.ready ? 'success' : 'error', res.message);
                            } catch (err: unknown) {
                              onToast('error', err instanceof Error ? err.message : 'যাচাই ব্যর্থ');
                            } finally {
                              setSupabaseSyncBusy(false);
                            }
                          }}
                          className="min-h-[38px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                        >
                          সংযোগ যাচাই
                        </button>
                        <button
                          type="button"
                          disabled={supabaseSyncBusy}
                          onClick={async () => {
                            setSupabaseSyncBusy(true);
                            try {
                              const res = await apiFetch<{ ok: boolean; message: string }>(
                                '/api/main-admin/supabase-sync',
                                { method: 'POST' }
                              );
                              setSupabaseStatusMsg(res.message);
                              await Promise.all([loadStatus(), loadOverview()]);
                              onToast('success', res.message);
                            } catch (err: unknown) {
                              onToast('error', err instanceof Error ? err.message : 'সিঙ্ক ব্যর্থ');
                            } finally {
                              setSupabaseSyncBusy(false);
                            }
                          }}
                          className="min-h-[38px] px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                        >
                          সব ডাটা Supabase-এ সিঙ্ক করুন
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const blob = new Blob([supabaseSql], { type: 'text/sql;charset=utf-8' });
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = 'bagishik_supabase_schema.sql';
                            a.click();
                            URL.revokeObjectURL(url);
                          }}
                          className="min-h-[38px] px-3.5 py-2 rounded-xl border border-indigo-200 dark:border-indigo-800 text-[#6D4AFF] dark:text-violet-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Download className="w-4 h-4" />
                          <span>.sql ডাউনলোড</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await copyTextToClipboard(supabaseSql);
                            if (ok) {
                              setCopiedSql(true);
                              setTimeout(() => setCopiedSql(false), 2000);
                              onToast('success', 'সম্পূর্ণ SQL কোড কপি হয়েছে!');
                            }
                          }}
                          className="min-h-[38px] px-4 py-2 rounded-xl bg-gradient-to-r from-[#6D4AFF] to-[#8B5CF6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          {copiedSql ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                          <span>{copiedSql ? 'SQL কপি হয়েছে' : 'সম্পূর্ণ SQL কপি করুন'}</span>
                        </button>
                      </div>
                    </div>

                    {supabaseStatusMsg && (
                      <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-200">
                        {supabaseStatusMsg}
                      </div>
                    )}

                    <pre className="p-4 rounded-xl bg-[#0D101B] text-slate-100 text-xs font-mono overflow-x-auto max-h-[540px]">
                      {supabaseSql}
                    </pre>
                  </div>
                </div>
              )}
              </motion.div>
          )}
        </main>
      </div>
    </div>
  );
};
