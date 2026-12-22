import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Check,
  Clock,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, copyTextToClipboard, readFileAsResizedDataUrl } from '../lib/api.ts';
import { CACHE_KEYS, CACHE_TTL, dedupeFetch, readCache, writeCache } from '../lib/cache.ts';
import type {
  AdminUserDirectoryEntry,
  UnionInfo,
  UserApprovalStatus,
  UserRole,
} from '../types/bagishik.ts';
import { SafeImage } from './CommonUI.tsx';
import { AdminTableSkeleton } from './SkeletonLoaders.tsx';

interface AdminUsersDirectoryProps {
  mode?: 'directory' | 'approvals';
  unions: UnionInfo[];
  searchQuery?: string;
  onRefreshOverview: () => Promise<void>;
  onToast: (type: 'success' | 'error', text: string) => void;
}

const ROLE_LABELS: Record<UserRole, string> = {
  union_admin: 'ইউনিয়ন এডমিন',
  sub_admin: 'সাব-এডমিন',
  user: 'সাধারণ ইউজার',
};

function readCachedAdminUsers(): AdminUserDirectoryEntry[] {
  const c = readCache<AdminUserDirectoryEntry[]>(CACHE_KEYS.adminUsers);
  return Array.isArray(c?.data) ? c.data : [];
}

function writeCachedAdminUsers(list: AdminUserDirectoryEntry[]) {
  writeCache(CACHE_KEYS.adminUsers, list, CACHE_TTL.adminUsers, (arr) =>
    arr.map((u) => ({ ...u, photoUrl: '' }))
  );
}

export const AdminUsersDirectory: React.FC<AdminUsersDirectoryProps> = ({
  mode = 'directory',
  unions,
  searchQuery = '',
  onRefreshOverview,
  onToast,
}) => {
  const [users, setUsers] = useState<AdminUserDirectoryEntry[]>(readCachedAdminUsers);
  const [loading, setLoading] = useState(() => readCachedAdminUsers().length === 0);
  const [busy, setBusy] = useState(false);

  // Filters
  const [unionFilter, setUnionFilter] = useState<string>('all');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | UserApprovalStatus>(() =>
    mode === 'approvals' ? 'pending' : 'all'
  );
  const [localSearch, setLocalSearch] = useState('');
  const [userPage, setUserPage] = useState(1);
  const USER_PAGE_SIZE = 24;

  useEffect(() => {
    setStatusFilter(mode === 'approvals' ? 'pending' : 'all');
    setUserPage(1);
  }, [mode]);

  useEffect(() => {
    setUserPage(1);
  }, [unionFilter, roleFilter, statusFilter, localSearch, searchQuery]);

  // Revealed password state map
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Add User Form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createForm, setCreateForm] = useState({
    unionId: unions[0]?.id || 'union-01',
    name: '',
    designation: 'ইউনিয়ন এডমিন',
    phone: '',
    photoUrl: '',
    role: 'union_admin' as UserRole,
    password: '',
  });

  // Edit User Inline State
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({
    unionId: '',
    name: '',
    designation: '',
    phone: '',
    photoUrl: '',
    role: 'user' as UserRole,
    newPassword: '',
  });

  const loadUsers = async () => {
    try {
      const res = await dedupeFetch(CACHE_KEYS.adminUsers, () =>
        apiFetch<{ users: AdminUserDirectoryEntry[] }>('/api/main-admin/users')
      );
      setUsers(res.users);
      writeCachedAdminUsers(res.users);
    } catch (err: unknown) {
      if (users.length === 0) {
        onToast('error', err instanceof Error ? err.message : 'ইউজার তালিকা লোড হয়নি।');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadUsers();
  }, []);

  const filteredUsers = useMemo(() => {
    const q = (localSearch || searchQuery).trim().toLowerCase();
    return users.filter((u) => {
      if (unionFilter !== 'all' && u.unionId !== unionFilter) return false;
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      const approval = u.approvalStatus || 'approved';
      if (statusFilter !== 'all' && approval !== statusFilter) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) ||
        u.phone.toLowerCase().includes(q) ||
        u.unionName.toLowerCase().includes(q) ||
        u.designation.toLowerCase().includes(q)
      );
    });
  }, [users, unionFilter, roleFilter, statusFilter, localSearch, searchQuery]);

  const counts = useMemo(() => {
    return {
      total: users.length,
      unionAdmin: users.filter((u) => u.role === 'union_admin').length,
      subAdmin: users.filter((u) => u.role === 'sub_admin').length,
      general: users.filter((u) => u.role === 'user').length,
      blocked: users.filter((u) => u.isBlocked).length,
      pending: users.filter((u) => (u.approvalStatus || 'approved') === 'pending').length,
      approved: users.filter((u) => (u.approvalStatus || 'approved') === 'approved').length,
      rejected: users.filter((u) => (u.approvalStatus || 'approved') === 'rejected').length,
    };
  }, [users]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch('/api/main-admin/users', {
        method: 'POST',
        body: JSON.stringify(createForm),
      });
      setCreateForm({
        unionId: unions[0]?.id || 'union-01',
        name: '',
        designation: 'ইউনিয়ন এডমিন',
        phone: '',
        photoUrl: '',
        role: 'union_admin',
        password: '',
      });
      setShowCreateForm(false);
      onToast('success', 'নতুন ইউজার/এডমিন অ্যাকাউন্ট তৈরি হয়েছে!');
      await Promise.all([loadUsers(), onRefreshOverview()]);
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'তৈরি করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(editForm),
      });
      setEditingId(null);
      onToast('success', 'ইউজারের তথ্য ও পাসওয়ার্ড আপডেট হয়েছে!');
      await Promise.all([loadUsers(), onRefreshOverview()]);
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleBlock = async (id: string) => {
    try {
      await apiFetch(`/api/main-admin/users/${id}/toggle-block`, { method: 'PATCH' });
      onToast('success', 'অ্যাকাউন্ট স্ট্যাটাস পরিবর্তন হয়েছে।');
      await Promise.all([loadUsers(), onRefreshOverview()]);
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'পরিবর্তন ব্যর্থ হয়েছে।');
    }
  };

  const handleApproval = async (id: string, approvalStatus: UserApprovalStatus) => {
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/users/${id}/approval`, {
        method: 'PATCH',
        body: JSON.stringify({ approvalStatus }),
      });
      try {
        localStorage.removeItem('bagishik_admin_overview_v1');
        localStorage.removeItem('bagishik_admin_users_v1');
      } catch {
        // ignore
      }
      onToast(
        'success',
        approvalStatus === 'approved'
          ? 'ইউজার অ্যাকাউন্ট অনুমোদিত হয়েছে! এখন ইউজার লগইন করতে পারবেন।'
          : approvalStatus === 'rejected'
          ? 'ইউজার আবেদনটি বাতিল করা হয়েছে।'
          : 'ইউজার স্ট্যাটাস অপেক্ষমাণ করা হয়েছে।'
      );
      await Promise.all([loadUsers(), onRefreshOverview()]);
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'অনুমোদন পরিবর্তন ব্যর্থ হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const [confirmDeleteUser, setConfirmDeleteUser] = useState<AdminUserDirectoryEntry | null>(null);

  const executeDeleteUser = async (target: AdminUserDirectoryEntry) => {
    setBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; unionReset?: boolean }>(
        `/api/main-admin/users/${target.id}`,
        { method: 'DELETE' }
      );
      try {
        localStorage.removeItem(`bagishik_admin_union_v1_${target.unionId}`);
        localStorage.removeItem(`bagishik_union_dashboard_v1_${target.unionId}`);
        localStorage.removeItem('bagishik_admin_overview_v1');
        localStorage.removeItem('bagishik_admin_users_v1');
        localStorage.removeItem('bagishik_bootstrap_cache_v1');
      } catch {
        // ignore storage errors
      }
      setConfirmDeleteUser(null);
      if (res.unionReset) {
        onToast(
          'success',
          'ইউনিয়ন এডমিন ও উক্ত ইউনিয়নের সকল ডেটা মুছে ফেলা হয়েছে। ইউনিয়নটি এখন অনিবন্ধিত।'
        );
      } else {
        onToast('success', 'ইউজার অ্যাকাউন্ট মুছে ফেলা হয়েছে।');
      }
      await Promise.all([loadUsers(), onRefreshOverview()]);
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteUser = (target: AdminUserDirectoryEntry) => {
    if (target.role === 'union_admin') {
      setConfirmDeleteUser(target);
      return;
    }
    void executeDeleteUser(target);
  };

  const handleCopy = async (id: string, val: string, label: string) => {
    const ok = await copyTextToClipboard(val);
    if (ok) {
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
      onToast('success', `${label} কপি হয়েছে!`);
    }
  };

  const inputCls =
    'w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs outline-none focus:border-[#6D4AFF]';

  return (
    <div className="space-y-5">
      {/* Top KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {(mode === 'approvals'
          ? [
              { label: 'অপেক্ষমাণ আবেদন', val: counts.pending, color: 'text-amber-600' },
              { label: 'অনুমোদিত ইউজার', val: counts.approved, color: 'text-emerald-600' },
              { label: 'বাতিলকৃত আবেদন', val: counts.rejected, color: 'text-rose-600' },
              { label: 'সাধারণ ইউজার', val: counts.general, color: 'text-[#6D4AFF]' },
              { label: 'মোট অ্যাকাউন্ট', val: counts.total, color: 'text-slate-700 dark:text-slate-200' },
            ]
          : [
              { label: 'মোট অ্যাকাউন্ট', val: counts.total, color: 'text-[#6D4AFF]' },
              { label: 'অনুমোদনের অপেক্ষায়', val: counts.pending, color: 'text-amber-600' },
              { label: 'ইউনিয়ন এডমিন', val: counts.unionAdmin, color: 'text-emerald-600' },
              { label: 'সাধারণ ইউজার', val: counts.general, color: 'text-slate-700 dark:text-slate-200' },
              { label: 'ব্লককৃত', val: counts.blocked, color: 'text-rose-600' },
            ]
        ).map((item) => (
          <div
            key={item.label}
            className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-3.5 shadow-xs"
          >
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {item.label}
            </p>
            <p className={`text-xl font-bold font-mono tabular-nums mt-1 ${item.color}`}>
              {item.val}
            </p>
          </div>
        ))}
      </div>

      {/* Filter & Create Bar */}
      <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={localSearch}
                onChange={(e) => setLocalSearch(e.target.value)}
                placeholder="নাম, নাম্বার বা ইউনিয়ন দিয়ে খুঁজুন..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs outline-none focus:border-[#6D4AFF]"
              />
            </div>

            <select
              value={unionFilter}
              onChange={(e) => setUnionFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs outline-none focus:border-[#6D4AFF]"
            >
              <option value="all">সকল ১৩টি ইউনিয়ন ({users.length})</option>
              {unions.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>

            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'all' | UserRole)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs outline-none focus:border-[#6D4AFF]"
            >
              <option value="all">সকল রোল</option>
              <option value="union_admin">ইউনিয়ন এডমিন</option>
              <option value="sub_admin">সাব-এডমিন</option>
              <option value="user">সাধারণ ইউজার</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | UserApprovalStatus)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs outline-none focus:border-[#6D4AFF]"
            >
              <option value="all">সকল অনুমোদন স্ট্যাটাস ({counts.total})</option>
              <option value="pending">অনুমোদনের অপেক্ষায় ({counts.pending})</option>
              <option value="approved">অনুমোদিত ({counts.approved})</option>
              <option value="rejected">বাতিলকৃত ({counts.rejected})</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                setLoading(true);
                await Promise.all([loadUsers(), onRefreshOverview()]);
              }}
              className="min-h-[38px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:border-[#6D4AFF]"
              title="Supabase থেকে সর্বশেষ ইউজার তালিকা রিফ্রেশ করুন"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>রিফ্রেশ</span>
            </button>
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="min-h-[38px] px-4 py-2 rounded-xl bg-gradient-to-r from-[#6D4AFF] to-[#8B5CF6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <Plus className="w-4 h-4" />
              <span>{showCreateForm ? 'বন্ধ করুন' : 'নতুন ইউজার / এডমিন যোগ'}</span>
            </button>
          </div>
        </div>

        {/* Create User Form */}
        {showCreateForm && (
          <form
            onSubmit={handleCreateUser}
            className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-2.5"
          >
            <select
              value={createForm.unionId}
              onChange={(e) => setCreateForm({ ...createForm, unionId: e.target.value })}
              className={inputCls}
            >
              {unions.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>

            <select
              value={createForm.role}
              onChange={(e) =>
                setCreateForm({ ...createForm, role: e.target.value as UserRole })
              }
              className={inputCls}
            >
              <option value="union_admin">ইউনিয়ন এডমিন</option>
              <option value="sub_admin">সাব-এডমিন</option>
              <option value="user">সাধারণ ইউজার</option>
            </select>

            <input
              placeholder="নাম *"
              value={createForm.name}
              onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
              className={inputCls}
              required
            />

            <input
              placeholder="পদবী *"
              value={createForm.designation}
              onChange={(e) => setCreateForm({ ...createForm, designation: e.target.value })}
              className={inputCls}
              required
            />

            <input
              placeholder="মোবাইল নাম্বার *"
              value={createForm.phone}
              onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
              className={`${inputCls} font-mono`}
              required
            />

            <input
              type="text"
              placeholder="পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর) *"
              value={createForm.password}
              onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
              className={`${inputCls} font-mono`}
              minLength={6}
              required
            />

            <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                <input
                  placeholder="ছবির লিংক (ঐচ্ছিক)"
                  value={createForm.photoUrl}
                  onChange={(e) => setCreateForm({ ...createForm, photoUrl: e.target.value })}
                  className={inputCls}
                />
                <label className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-xs font-semibold cursor-pointer inline-flex items-center gap-1 shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>ছবি আপলোড</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const dataUrl = await readFileAsResizedDataUrl(f, 420);
                      setCreateForm((prev) => ({ ...prev, photoUrl: dataUrl }));
                    }}
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                অ্যাকাউন্ট সংরক্ষণ করুন
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Users Cards Grid */}
      {loading ? (
        <AdminTableSkeleton rows={6} />
      ) : filteredUsers.length === 0 ? (
        <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-10 text-center text-sm text-slate-500">
          কোনো নিবন্ধিত ইউজার বা এডমিন পাওয়া যায়নি।
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {filteredUsers
            .slice((Math.min(userPage, Math.max(1, Math.ceil(filteredUsers.length / USER_PAGE_SIZE))) - 1) * USER_PAGE_SIZE, Math.min(userPage, Math.max(1, Math.ceil(filteredUsers.length / USER_PAGE_SIZE))) * USER_PAGE_SIZE)
            .map((u) => {
            const isRevealed = Boolean(revealedIds[u.id]);
            const isEditing = editingId === u.id;

            return (
              <div
                key={u.id}
                className={`bg-white dark:bg-[#151828] rounded-2xl border p-4 shadow-xs space-y-3 transition-all ${
                  u.isBlocked
                    ? 'border-rose-300 dark:border-rose-900/60 bg-rose-50/20 dark:bg-rose-950/10'
                    : 'border-slate-200/80 dark:border-slate-800'
                }`}
              >
                {isEditing ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold text-[#6D4AFF]">
                        ইউজার তথ্য ও পাসওয়ার্ড এডিট করুন
                      </p>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <select
                        value={editForm.unionId}
                        onChange={(e) => setEditForm({ ...editForm, unionId: e.target.value })}
                        className={inputCls}
                      >
                        {unions.map((un) => (
                          <option key={un.id} value={un.id}>
                            {un.name}
                          </option>
                        ))}
                      </select>
                      <select
                        value={editForm.role}
                        onChange={(e) =>
                          setEditForm({ ...editForm, role: e.target.value as UserRole })
                        }
                        className={inputCls}
                      >
                        <option value="union_admin">ইউনিয়ন এডমিন</option>
                        <option value="sub_admin">সাব-এডমিন</option>
                        <option value="user">সাধারণ ইউজার</option>
                      </select>
                      <input
                        value={editForm.name}
                        onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                        className={inputCls}
                        placeholder="নাম"
                      />
                      <input
                        value={editForm.designation}
                        onChange={(e) =>
                          setEditForm({ ...editForm, designation: e.target.value })
                        }
                        className={inputCls}
                        placeholder="পদবী"
                      />
                      <input
                        value={editForm.phone}
                        onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                        className={`${inputCls} font-mono`}
                        placeholder="মোবাইল নাম্বার"
                      />
                      <input
                        type="text"
                        value={editForm.newPassword}
                        onChange={(e) =>
                          setEditForm({ ...editForm, newPassword: e.target.value })
                        }
                        className={`${inputCls} font-mono`}
                        placeholder="নতুন পাসওয়ার্ড (খালি রাখলে আগেরটি থাকবে)"
                      />
                    </div>

                    <div className="flex items-center gap-2">
                      <SafeImage
                        src={editForm.photoUrl}
                        alt={editForm.name}
                        className="w-10 h-10 rounded-xl object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                      />
                      <input
                        value={editForm.photoUrl}
                        onChange={(e) => setEditForm({ ...editForm, photoUrl: e.target.value })}
                        className={`${inputCls} flex-1`}
                        placeholder="ছবির লিংক"
                      />
                      <label className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-xs font-semibold cursor-pointer inline-flex items-center gap-1 shrink-0">
                        <Upload className="w-3.5 h-3.5" />
                        <span>ছবি</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            const dataUrl = await readFileAsResizedDataUrl(f, 420);
                            setEditForm((prev) => ({ ...prev, photoUrl: dataUrl }));
                          }}
                        />
                      </label>
                    </div>

                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                      >
                        বাতিল
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleSaveEdit(u.id)}
                        className="px-4 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>সেভ করুন</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Top Row: Avatar, Name, Union, Role, Action Buttons */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <SafeImage
                          src={u.photoUrl || ''}
                          alt={u.name}
                          className="w-14 h-14 rounded-2xl object-cover shrink-0 border-2 border-indigo-100 dark:border-indigo-900/60"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                              {u.name}
                            </h3>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold inline-flex items-center gap-1 ${
                                u.role === 'union_admin'
                                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : u.role === 'sub_admin'
                                  ? 'bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300'
                                  : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {u.role === 'union_admin' ? (
                                <ShieldCheck className="w-3 h-3" />
                              ) : u.role === 'sub_admin' ? (
                                <UserCheck className="w-3 h-3" />
                              ) : (
                                <Users className="w-3 h-3" />
                              )}
                              {ROLE_LABELS[u.role]}
                            </span>
                            {(u.approvalStatus || 'approved') === 'pending' && (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                অনুমোদনের অপেক্ষায়
                              </span>
                            )}
                            {(u.approvalStatus || 'approved') === 'rejected' && (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300">
                                বাতিলকৃত
                              </span>
                            )}
                            {mode === 'approvals' && (u.approvalStatus || 'approved') === 'approved' && (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                                অনুমোদিত
                              </span>
                            )}
                            {u.isBlocked && (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300">
                                ব্লককৃত
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {u.designation || 'পদবী উল্লেখ নেই'}
                          </p>
                          <p className="text-[11px] font-semibold text-[#6D4AFF] dark:text-violet-400 truncate mt-0.5">
                            {u.unionName}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(u.id);
                            setEditForm({
                              unionId: u.unionId,
                              name: u.name,
                              designation: u.designation,
                              phone: u.phone,
                              photoUrl: u.photoUrl || '',
                              role: u.role,
                              newPassword: '',
                            });
                          }}
                          className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-indigo-50 hover:text-[#6D4AFF] cursor-pointer"
                          title="এডিট"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleBlock(u.id)}
                          className={`p-2 rounded-xl cursor-pointer ${
                            u.isBlocked
                              ? 'bg-emerald-600 text-white'
                              : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                          }`}
                          title={u.isBlocked ? 'আনব্লক' : 'ব্লক'}
                        >
                          <Ban className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteUser(u)}
                          className="p-2 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 cursor-pointer"
                          title={
                            u.role === 'union_admin'
                              ? 'এডমিন রিমুভ ও সম্পূর্ণ ইউনিয়ন রিসেট করুন'
                              : 'মুছুন'
                          }
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Approval Action Bar for Pending / Rejected Users */}
                    {u.role !== 'union_admin' &&
                      ((u.approvalStatus || 'approved') !== 'approved' || mode === 'approvals') && (
                        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-900/50">
                          <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                            {(u.approvalStatus || 'approved') === 'pending'
                              ? 'ইউজার রেজিস্ট্রেশন অনুমোদন করুন'
                              : (u.approvalStatus || 'approved') === 'rejected'
                              ? 'বাতিলকৃত আবেদন — চাইলে পুনরায় অনুমোদন করতে পারেন'
                              : 'ইতিমধ্যে অনুমোদিত অ্যাকাউন্ট'}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {(u.approvalStatus || 'approved') !== 'approved' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleApproval(u.id, 'approved')}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>অনুমোদন করুন</span>
                              </button>
                            )}
                            {(u.approvalStatus || 'approved') === 'pending' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleApproval(u.id, 'rejected')}
                                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                              >
                                <X className="w-3.5 h-3.5" />
                                <span>বাতিল করুন</span>
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                    {/* Credentials Info Box: Number + Password */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                      {/* Phone Box */}
                      <div className="rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200/70 dark:border-slate-800 px-3 py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold text-slate-400 flex items-center gap-1">
                            <Phone className="w-3 h-3" />
                            <span>মোবাইল নাম্বার</span>
                          </p>
                          <p className="text-xs font-bold font-mono tabular-nums text-slate-800 dark:text-slate-100 truncate mt-0.5">
                            {u.phone}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopy(`phone-${u.id}`, u.phone, 'মোবাইল নাম্বার')}
                          className="p-1.5 rounded-lg bg-white dark:bg-[#151828] border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-[#6D4AFF] cursor-pointer shrink-0"
                          title="নাম্বার কপি"
                        >
                          {copiedId === `phone-${u.id}` ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      {/* Password Box */}
                      <div className="rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200/70 dark:border-slate-800 px-3 py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold text-slate-400 flex items-center gap-1">
                            <KeyRound className="w-3 h-3" />
                            <span>পাসওয়ার্ড</span>
                          </p>
                          {u.passwordVisible ? (
                            <p className="text-xs font-bold font-mono text-slate-800 dark:text-slate-100 truncate mt-0.5">
                              {isRevealed ? u.passwordVisible : '••••••••'}
                            </p>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(u.id);
                                setEditForm({
                                  unionId: u.unionId,
                                  name: u.name,
                                  designation: u.designation,
                                  phone: u.phone,
                                  photoUrl: u.photoUrl || '',
                                  role: u.role,
                                  newPassword: '',
                                });
                              }}
                              className="text-[11px] font-semibold text-[#6D4AFF] hover:underline mt-0.5 cursor-pointer"
                            >
                              নতুন পাসওয়ার্ড সেট করুন
                            </button>
                          )}
                        </div>

                        {u.passwordVisible && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setRevealedIds((prev) => ({
                                  ...prev,
                                  [u.id]: !prev[u.id],
                                }))
                              }
                              className="p-1.5 rounded-lg bg-white dark:bg-[#151828] border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-[#6D4AFF] cursor-pointer"
                              title={isRevealed ? 'লুকান' : 'দেখুন'}
                            >
                              {isRevealed ? (
                                <EyeOff className="w-3.5 h-3.5" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleCopy(
                                  `pwd-${u.id}`,
                                  u.passwordVisible || '',
                                  'পাসওয়ার্ড'
                                )
                              }
                              className="p-1.5 rounded-lg bg-white dark:bg-[#151828] border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-[#6D4AFF] cursor-pointer"
                              title="পাসওয়ার্ড কপি"
                            >
                              {copiedId === `pwd-${u.id}` ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}

      {!loading && filteredUsers.length > USER_PAGE_SIZE && (
        <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/80 dark:border-slate-800 px-4 py-3 flex items-center justify-between gap-3 text-xs">
          <span className="text-slate-500 tabular-nums">
            মোট {filteredUsers.length} জন · পৃষ্ঠা{' '}
            {Math.min(userPage, Math.ceil(filteredUsers.length / USER_PAGE_SIZE))} /{' '}
            {Math.ceil(filteredUsers.length / USER_PAGE_SIZE)}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={userPage <= 1}
              onClick={() => setUserPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer disabled:opacity-40"
            >
              আগেরটি
            </button>
            <button
              type="button"
              disabled={userPage >= Math.ceil(filteredUsers.length / USER_PAGE_SIZE)}
              onClick={() =>
                setUserPage((p) =>
                  Math.min(Math.ceil(filteredUsers.length / USER_PAGE_SIZE), p + 1)
                )
              }
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer disabled:opacity-40"
            >
              পরেরটি
            </button>
          </div>
        </div>
      )}

      {confirmDeleteUser && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#151828] border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  ইউনিয়ন এডমিন রিমুভ ও ডেটা মুছবেন?
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  এডমিন &ldquo;{confirmDeleteUser.name}&rdquo;-কে রিমুভ করলে &ldquo;{confirmDeleteUser.unionName}&rdquo;-এর সকল ডেটা (সদস্য, স্কুল, শিক্ষার্থী, ইভেন্ট, হিসাব, মিটিং, গ্যালারি, নীতিমালা ও সকল অ্যাকাউন্ট) স্থায়ীভাবে মুছে যাবে এবং রেজিস্টার পেজে এটি &ldquo;অনিবন্ধিত&rdquo; হিসেবে দেখাবে।
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmDeleteUser(null)}
                className="min-h-[38px] px-4 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void executeDeleteUser(confirmDeleteUser)}
                className="min-h-[38px] px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {busy ? 'মুছে ফেলা হচ্ছে...' : 'হ্যাঁ, রিমুভ ও অনিবন্ধিত করুন'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
