import React, { useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Building2,
  CalendarCheck,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  KeyRound,
  Phone,
  PieChart,
  Plus,
  RefreshCw,
  School,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { apiFetch, copyTextToClipboard, readFileAsResizedDataUrl } from '../lib/api.ts';
import { dedupeFetch } from '../lib/cache.ts';
import type { DailyAttendancePdfInput, DailyPdfVariant } from '../lib/attendancePdf.ts';
import { NAV_SPRING, VIEW_TRANSITION, VIEW_VARIANTS } from '../lib/motionPresets.ts';
import { AdminTableSkeleton } from './SkeletonLoaders.tsx';

const BN_DIGIT_ARR = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
function toBengaliNum(val: number | string): string {
  return String(val).replace(/\d/g, (d) => BN_DIGIT_ARR[Number(d)] ?? d);
}
function formatBengaliFullDate(dateKey: string): { full: string } {
  const parts = dateKey.split('-');
  const year = Number(parts[0]) || new Date().getFullYear();
  const monthIdx = Math.max(0, Math.min(11, (Number(parts[1]) || 1) - 1));
  const day = Number(parts[2]) || 1;
  return {
    full: `${toBengaliNum(String(day).padStart(2, '0'))} ${BENGALI_MONTHS[monthIdx]} ${toBengaliNum(year)}`,
  };
}
import type {
  AdminAttendanceTeacherEntry,
  AttendanceStatus,
  AttendanceTeacher,
  SchoolStudent,
  StudentAttendanceRecord,
  TeacherApprovalStatus,
  UnionInfo,
  UnionSchool,
} from '../types/bagishik.ts';
import { SafeImage } from './CommonUI.tsx';

interface AdminAttendancePanelProps {
  mode: 'teachers' | 'directory' | 'attendance';
  appName: string;
  unions: UnionInfo[];
  searchQuery?: string;
  onRefreshOverview: () => Promise<void>;
  onToast: (type: 'success' | 'error', text: string) => void;
}

const BENGALI_MONTHS = [
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর',
];

const STATUS_META: Record<
  AttendanceStatus,
  {
    short: string;
    label: string;
    cellClass: string;
    canvasFill: string;
    canvasText: string;
  }
> = {
  present: {
    short: 'P',
    label: 'Present',
    cellClass: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
    canvasFill: '#DCFCE7',
    canvasText: '#166534',
  },
  absent: {
    short: 'A',
    label: 'Absent',
    cellClass: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
    canvasFill: '#FEE2E2',
    canvasText: '#991B1B',
  },
  late: {
    short: 'L',
    label: 'Late',
    cellClass: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
    canvasFill: '#FEF3C7',
    canvasText: '#92400E',
  },
  leave: {
    short: 'LV',
    label: 'Leave',
    cellClass: 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300',
    canvasFill: '#E0F2FE',
    canvasText: '#075985',
  },
};

function getCurrentMonthKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function getDaysInMonth(monthKey: string): number {
  const [yStr, mStr] = monthKey.split('-');
  const year = Number(yStr) || new Date().getFullYear();
  const month = Number(mStr) || 1;
  return new Date(year, month, 0).getDate();
}

function formatBengaliMonthTitle(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const idx = Math.max(0, Math.min(11, (Number(mStr) || 1) - 1));
  return `${BENGALI_MONTHS[idx]} ${yStr}`;
}

const ATT_TEACHERS_CACHE_KEY = 'bagishik_admin_att_teachers_v1';
const ATT_RECORDS_CACHE_PREFIX = 'bagishik_admin_att_records_v1_';

function readCachedTeachers(): { teachers: AdminAttendanceTeacherEntry[]; schools: UnionSchool[] } | null {
  try {
    const raw = localStorage.getItem(ATT_TEACHERS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.teachers) && Array.isArray(parsed?.schools)) return parsed;
  } catch {
    // ignore
  }
  return null;
}

function writeCachedTeachers(teachers: AdminAttendanceTeacherEntry[], schools: UnionSchool[]) {
  try {
    localStorage.setItem(ATT_TEACHERS_CACHE_KEY, JSON.stringify({ teachers, schools }));
  } catch {
    try {
      localStorage.setItem(
        ATT_TEACHERS_CACHE_KEY,
        JSON.stringify({ teachers: teachers.map((t) => ({ ...t, photoUrl: '' })), schools })
      );
    } catch {
      // ignore
    }
  }
}

interface AttRecordsCache {
  schools: UnionSchool[];
  students: SchoolStudent[];
  records: StudentAttendanceRecord[];
  teachers: AttendanceTeacher[];
}

function readCachedAttRecords(key: string): AttRecordsCache | null {
  try {
    const raw = localStorage.getItem(`${ATT_RECORDS_CACHE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.schools) && Array.isArray(parsed?.records)) return parsed;
  } catch {
    // ignore
  }
  return null;
}

function writeCachedAttRecords(key: string, payload: AttRecordsCache) {
  try {
    localStorage.setItem(`${ATT_RECORDS_CACHE_PREFIX}${key}`, JSON.stringify(payload));
  } catch {
    // ignore quota errors
  }
}

function clearAttendanceClientCache() {
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(ATT_RECORDS_CACHE_PREFIX)) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch {
    // ignore
  }
}

const ARCHIVE_TABLE_SQL = `create table if not exists public.admin_attendance_archive (
  id text primary key,
  session_id text,
  union_id text not null references public.unions(id) on delete cascade,
  school_id text not null references public.union_schools(id) on delete cascade,
  student_id text not null references public.school_students(id) on delete cascade,
  teacher_id text,
  teacher_name text not null default '',
  attendance_date text not null,
  status text not null check (status in ('present', 'absent', 'late', 'leave')),
  remarks text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_admin_att_archive_date on public.admin_attendance_archive(attendance_date);
create index if not exists idx_admin_att_archive_union on public.admin_attendance_archive(union_id);
create index if not exists idx_admin_att_archive_school on public.admin_attendance_archive(school_id);
create unique index if not exists idx_admin_att_archive_student_date on public.admin_attendance_archive(student_id, attendance_date);
alter table public.admin_attendance_archive enable row level security;`;

export const AdminAttendancePanel: React.FC<AdminAttendancePanelProps> = ({
  mode,
  appName,
  unions,
  searchQuery = '',
  onRefreshOverview,
  onToast,
}) => {
  // ============================================================================
  // STATE: TEACHERS APPROVAL & APPROVED TEACHERS DIRECTORY
  // ============================================================================
  const [cachedTeachersInit] = useState(() => readCachedTeachers());
  const [teachers, setTeachers] = useState<AdminAttendanceTeacherEntry[]>(
    () => cachedTeachersInit?.teachers || []
  );
  const [teacherSchools, setTeacherSchools] = useState<UnionSchool[]>(
    () => cachedTeachersInit?.schools || []
  );
  const [teachersLoading, setTeachersLoading] = useState(() => !cachedTeachersInit);
  const [teacherBusyId, setTeacherBusyId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | TeacherApprovalStatus>('pending');
  const [teacherUnionFilter, setTeacherUnionFilter] = useState<string>('all');
  const [teacherSearch, setTeacherSearch] = useState('');
  const [dirUnionFilter, setDirUnionFilter] = useState<string>('all');
  const [dirSchoolFilter, setDirSchoolFilter] = useState<string>('all');
  const [dirStatusFilter, setDirStatusFilter] = useState<'all' | 'active' | 'blocked'>('all');
  const [dirSearch, setDirSearch] = useState('');
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pwdEditId, setPwdEditId] = useState<string | null>(null);
  const [pwdInput, setPwdInput] = useState('');
  const [deleteTeacherConfirmId, setDeleteTeacherConfirmId] = useState<string | null>(null);

  const [showAddTeacher, setShowAddTeacher] = useState(false);
  const [newTeacher, setNewTeacher] = useState({
    unionId: unions[0]?.id || 'union-01',
    schoolId: '',
    name: '',
    designation: 'গীতা শিক্ষক',
    phone: '',
    password: '',
    photoUrl: '',
    approvalStatus: 'approved' as TeacherApprovalStatus,
  });

  // ============================================================================
  // STATE: ATTENDANCE REGISTER & EXPORT
  // ============================================================================
  const [monthKey, setMonthKey] = useState<string>(getCurrentMonthKey);
  const [attUnionFilter, setAttUnionFilter] = useState<string>('');
  const [attSchoolFilter, setAttSchoolFilter] = useState<string>('');
  const [attSearch, setAttSearch] = useState<string>('');
  const [attViewMode, setAttViewMode] = useState<'matrix' | 'logs'>('matrix');

  const initialAttKey = `${getCurrentMonthKey()}__`;
  const [cachedAttInit] = useState(() => readCachedAttRecords(initialAttKey));
  const [attLoading, setAttLoading] = useState(() => !cachedAttInit);
  const [attSchools, setAttSchools] = useState<UnionSchool[]>(() => cachedAttInit?.schools || []);
  const [attStudents, setAttStudents] = useState<SchoolStudent[]>(() => cachedAttInit?.students || []);
  const [attRecords, setAttRecords] = useState<StudentAttendanceRecord[]>(
    () => cachedAttInit?.records || []
  );
  const [attTeachers, setAttTeachers] = useState<AttendanceTeacher[]>(
    () => cachedAttInit?.teachers || []
  );
  const [archiveTableReady, setArchiveTableReady] = useState<boolean>(true);
  const [archiveSqlCopied, setArchiveSqlCopied] = useState<boolean>(false);
  const [showDeleteMonthConfirm, setShowDeleteMonthConfirm] = useState<boolean>(false);
  const [deletingMonth, setDeletingMonth] = useState<boolean>(false);
  const [exportingSheet, setExportingSheet] = useState(false);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [dailyDate, setDailyDate] = useState<string>(() => {
    const today = new Date();
    const y = today.getFullYear();
    const m = String(today.getMonth() + 1).padStart(2, '0');
    const d = String(today.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  });
  const [exportingDailyPdf, setExportingDailyPdf] = useState<DailyPdfVariant | null>(null);
  const [dailyPreviewVariant, setDailyPreviewVariant] = useState<DailyPdfVariant | null>(null);
  const [dailyPreviewPages, setDailyPreviewPages] = useState<string[]>([]);
  const [dailyPreviewLoading, setDailyPreviewLoading] = useState<boolean>(false);
  const [matrixPage, setMatrixPage] = useState<number>(1);
  const [logsPage, setLogsPage] = useState<number>(1);
  const ATT_PAGE_SIZE = 30;

  useEffect(() => {
    setMatrixPage(1);
    setLogsPage(1);
  }, [monthKey, attUnionFilter, attSchoolFilter, attSearch]);

  // ============================================================================
  // DATA LOADERS
  // ============================================================================
  const loadTeachers = async () => {
    const cached = readCachedTeachers();
    if (!cached && teachers.length === 0) setTeachersLoading(true);
    try {
      const res = await apiFetch<{
        teachers: AdminAttendanceTeacherEntry[];
        unions: UnionInfo[];
        schools: UnionSchool[];
      }>('/api/main-admin/attendance/teachers');
      setTeachers(res.teachers);
      setTeacherSchools(res.schools);
      writeCachedTeachers(res.teachers, res.schools);
    } catch (err: unknown) {
      if (teachers.length === 0) {
        onToast('error', err instanceof Error ? err.message : 'শিক্ষক তালিকা লোড হয়নি।');
      }
    } finally {
      setTeachersLoading(false);
    }
  };

  const loadAttendance = async (force = false) => {
    const cacheKey = `${monthKey}_${attUnionFilter}_${attSchoolFilter}`;
    const cached = readCachedAttRecords(cacheKey);
    if (cached) {
      setAttSchools(cached.schools);
      setAttStudents(cached.students);
      setAttRecords(cached.records);
      setAttTeachers(cached.teachers);
      setAttLoading(false);
    } else if (attStudents.length === 0 && attRecords.length === 0) {
      setAttLoading(true);
    }
    try {
      const params = new URLSearchParams();
      if (monthKey) params.set('month', monthKey);
      if (attUnionFilter) params.set('unionId', attUnionFilter);
      if (attSchoolFilter) params.set('schoolId', attSchoolFilter);
      if (force) params.set('refresh', '1');

      const res = await dedupeFetch(`att:${cacheKey}:${force ? '1' : '0'}`, () =>
        apiFetch<{
          schools: UnionSchool[];
          students: SchoolStudent[];
          records: StudentAttendanceRecord[];
          teachers: AttendanceTeacher[];
          archiveTableReady?: boolean;
        }>(`/api/main-admin/attendance/records?${params.toString()}`)
      );

      setAttSchools(res.schools);
      setAttStudents(res.students);
      setAttRecords(res.records);
      setAttTeachers(res.teachers);
      setArchiveTableReady(res.archiveTableReady !== false);
      writeCachedAttRecords(cacheKey, {
        schools: res.schools,
        students: res.students,
        records: res.records,
        teachers: res.teachers,
      });
    } catch (err: unknown) {
      if (!cached && attRecords.length === 0) {
        onToast('error', err instanceof Error ? err.message : 'উপস্থিতির তথ্য লোড হয়নি।');
      }
    } finally {
      setAttLoading(false);
    }
  };

  useEffect(() => {
    if (mode === 'teachers' || mode === 'directory') {
      void loadTeachers();
    } else {
      void loadAttendance();
    }
  }, [mode, monthKey, attUnionFilter, attSchoolFilter]);

  // ============================================================================
  // TEACHERS ACTIONS
  // ============================================================================
  const filteredTeacherSchools = useMemo(
    () => teacherSchools.filter((s) => s.unionId === newTeacher.unionId),
    [teacherSchools, newTeacher.unionId]
  );

  useEffect(() => {
    if (
      filteredTeacherSchools.length > 0 &&
      !filteredTeacherSchools.some((s) => s.id === newTeacher.schoolId)
    ) {
      setNewTeacher((prev) => ({ ...prev, schoolId: filteredTeacherSchools[0].id }));
    }
  }, [filteredTeacherSchools, newTeacher.schoolId]);

  const teacherCounts = useMemo(() => {
    return {
      pending: teachers.filter((t) => t.approvalStatus === 'pending').length,
      approved: teachers.filter((t) => t.approvalStatus === 'approved').length,
      rejected: teachers.filter((t) => t.approvalStatus === 'rejected').length,
      all: teachers.length,
    };
  }, [teachers]);

  const filteredTeachers = useMemo(() => {
    const q = (teacherSearch || searchQuery).trim().toLowerCase();
    return teachers.filter((t) => {
      if (statusFilter !== 'all' && t.approvalStatus !== statusFilter) return false;
      if (teacherUnionFilter !== 'all' && t.unionId !== teacherUnionFilter) return false;
      if (q) {
        const hay = `${t.name} ${t.phone} ${t.schoolName} ${t.unionName} ${t.designation}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [teachers, statusFilter, teacherUnionFilter, teacherSearch, searchQuery]);

  // Approved Teachers Directory derived state
  const approvedTeachersAll = useMemo(
    () => teachers.filter((t) => t.approvalStatus === 'approved'),
    [teachers]
  );

  const dirStats = useMemo(() => {
    const activeCount = approvedTeachersAll.filter((t) => !t.isBlocked).length;
    const distinctSchools = new Set(approvedTeachersAll.map((t) => t.schoolId).filter(Boolean)).size;
    const distinctUnions = new Set(approvedTeachersAll.map((t) => t.unionId).filter(Boolean)).size;
    return {
      total: approvedTeachersAll.length,
      activeCount,
      distinctSchools,
      distinctUnions,
    };
  }, [approvedTeachersAll]);

  const dirUnionBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of approvedTeachersAll) {
      counts.set(t.unionId, (counts.get(t.unionId) || 0) + 1);
    }
    return unions.map((u) => ({
      unionId: u.id,
      unionName: u.name,
      count: counts.get(u.id) || 0,
    }));
  }, [approvedTeachersAll, unions]);

  const dirAvailableSchools = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of approvedTeachersAll) {
      if (dirUnionFilter !== 'all' && t.unionId !== dirUnionFilter) continue;
      counts.set(t.schoolId, (counts.get(t.schoolId) || 0) + 1);
    }
    return teacherSchools
      .filter((sc) => dirUnionFilter === 'all' || sc.unionId === dirUnionFilter)
      .map((sc) => ({
        ...sc,
        teacherCount: counts.get(sc.id) || 0,
      }))
      .sort((a, b) => b.teacherCount - a.teacherCount || a.schoolName.localeCompare(b.schoolName));
  }, [approvedTeachersAll, teacherSchools, dirUnionFilter]);

  const filteredDirectoryTeachers = useMemo(() => {
    const q = (dirSearch || searchQuery).trim().toLowerCase();
    return approvedTeachersAll.filter((t) => {
      if (dirUnionFilter !== 'all' && t.unionId !== dirUnionFilter) return false;
      if (dirSchoolFilter !== 'all' && t.schoolId !== dirSchoolFilter) return false;
      if (dirStatusFilter === 'active' && t.isBlocked) return false;
      if (dirStatusFilter === 'blocked' && !t.isBlocked) return false;
      if (q) {
        const hay = `${t.name} ${t.phone} ${t.schoolName} ${t.unionName} ${t.designation} ${t.bloodGroup || ''} ${t.gender || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [approvedTeachersAll, dirUnionFilter, dirSchoolFilter, dirStatusFilter, dirSearch, searchQuery]);

  const exportApprovedTeachersCsv = () => {
    if (filteredDirectoryTeachers.length === 0) {
      onToast('error', 'ডাউনলোড করার জন্য কোনো অনুমোদিত শিক্ষক নেই।');
      return;
    }
    const headers = [
      'ক্রম',
      'শিক্ষকের নাম',
      'পদবী',
      'গীতা স্কুল',
      'ইউনিয়ন',
      'মোবাইল নাম্বার',
      'লিঙ্গ',
      'রক্তের গ্রুপ',
      'অবস্থা',
      'অনুমোদনের তারিখ',
    ];
    const rows = filteredDirectoryTeachers.map((t, idx) => [
      idx + 1,
      t.name,
      t.designation || 'গীতা শিক্ষক',
      t.schoolName,
      t.unionName,
      t.phone,
      t.gender || '-',
      t.bloodGroup || '-',
      t.isBlocked ? 'ব্লকড' : 'সক্রিয়',
      new Date(t.approvedAt || t.createdAt).toLocaleDateString('bn-BD'),
    ]);
    const csv =
      '\uFEFF' +
      [headers, ...rows]
        .map((line) => line.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
        .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bagishik-approved-teachers-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('success', 'অনুমোদিত শিক্ষক তালিকা CSV ডাউনলোড হয়েছে!');
  };

  const handleUpdateTeacherStatus = async (
    id: string,
    payload: { approvalStatus?: TeacherApprovalStatus; isBlocked?: boolean; newPassword?: string }
  ) => {
    setTeacherBusyId(id);
    try {
      await apiFetch(`/api/main-admin/attendance/teachers/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      if (payload.approvalStatus === 'approved') {
        onToast('success', 'শিক্ষক অ্যাকাউন্ট অনুমোদন করা হয়েছে! এখন শিক্ষক লগইন করতে পারবেন।');
      } else if (payload.approvalStatus === 'rejected') {
        onToast('success', 'শিক্ষক আবেদন বাতিল করা হয়েছে।');
      } else if (payload.newPassword) {
        onToast('success', 'শিক্ষকের পাসওয়ার্ড আপডেট হয়েছে।');
        setPwdEditId(null);
        setPwdInput('');
      } else {
        onToast('success', 'শিক্ষক তথ্য আপডেট হয়েছে।');
      }
      await Promise.all([loadTeachers(), onRefreshOverview()]);
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setTeacherBusyId(null);
    }
  };

  const handleDeleteTeacher = async (id: string) => {
    setTeacherBusyId(id);
    try {
      await apiFetch(`/api/main-admin/attendance/teachers/${id}`, { method: 'DELETE' });
      setDeleteTeacherConfirmId(null);
      onToast('success', 'শিক্ষক অ্যাকাউন্ট ডিলিট হয়েছে।');
      await Promise.all([loadTeachers(), onRefreshOverview()]);
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'ডিলিট ব্যর্থ হয়েছে।');
    } finally {
      setTeacherBusyId(null);
    }
  };

  const handleCreateTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    setTeacherBusyId('create');
    try {
      await apiFetch('/api/main-admin/attendance/teachers', {
        method: 'POST',
        body: JSON.stringify(newTeacher),
      });
      onToast('success', 'নতুন শিক্ষক অ্যাকাউন্ট তৈরি হয়েছে!');
      setShowAddTeacher(false);
      setNewTeacher((prev) => ({
        ...prev,
        name: '',
        phone: '',
        password: '',
        photoUrl: '',
      }));
      await Promise.all([loadTeachers(), onRefreshOverview()]);
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'শিক্ষক তৈরি ব্যর্থ হয়েছে।');
    } finally {
      setTeacherBusyId(null);
    }
  };

  // ============================================================================
  // ATTENDANCE COMPUTED MATRIX & EXPORTS
  // ============================================================================
  const daysInMonth = useMemo(() => getDaysInMonth(monthKey), [monthKey]);
  const dayNumbers = useMemo(
    () => Array.from({ length: daysInMonth }, (_, idx) => idx + 1),
    [daysInMonth]
  );

  const unionNameMap = useMemo(() => new Map(unions.map((u) => [u.id, u.name])), [unions]);
  const schoolMap = useMemo(() => new Map(attSchools.map((s) => [s.id, s])), [attSchools]);
  const studentMap = useMemo(() => new Map(attStudents.map((s) => [s.id, s])), [attStudents]);

  const filteredStudents = useMemo(() => {
    const q = (attSearch || searchQuery).trim().toLowerCase();
    return attStudents.filter((st) => {
      if (!q) return true;
      const sc = schoolMap.get(st.schoolId);
      const hay = `${st.name} ${st.className} ${st.guardianPhone} ${sc?.schoolName || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [attStudents, attSearch, searchQuery, schoolMap]);

  const attendanceLookup = useMemo(() => {
    const map = new Map<string, StudentAttendanceRecord>();
    for (const r of attRecords) {
      map.set(`${r.studentId}__${r.attendanceDate}`, r);
    }
    return map;
  }, [attRecords]);

  const studentRows = useMemo(() => {
    return filteredStudents.map((st, idx) => {
      const school = schoolMap.get(st.schoolId);
      const unionName = unionNameMap.get(st.unionId) || st.unionId;
      let present = 0;
      let absent = 0;
      let late = 0;
      let leave = 0;
      const dayCells: Record<number, StudentAttendanceRecord | undefined> = {};

      for (const day of dayNumbers) {
        const dateKey = `${monthKey}-${String(day).padStart(2, '0')}`;
        const rec = attendanceLookup.get(`${st.id}__${dateKey}`);
        dayCells[day] = rec;
        if (rec) {
          if (rec.status === 'present') present++;
          else if (rec.status === 'absent') absent++;
          else if (rec.status === 'late') late++;
          else if (rec.status === 'leave') leave++;
        }
      }
      const marked = present + absent + late + leave;
      const ratePct = marked > 0 ? Math.round(((present + late) / marked) * 100) : 0;

      return {
        serial: idx + 1,
        student: st,
        schoolName: school?.schoolName || 'অজানা স্কুল',
        unionName,
        dayCells,
        present,
        absent,
        late,
        leave,
        marked,
        ratePct,
      };
    });
  }, [filteredStudents, schoolMap, unionNameMap, dayNumbers, monthKey, attendanceLookup]);

  const filteredLogRecords = useMemo(() => {
    const allowedIds = new Set(filteredStudents.map((s) => s.id));
    return attRecords.filter((r) => allowedIds.has(r.studentId));
  }, [attRecords, filteredStudents]);

  const attStats = useMemo(() => {
    const totalPresent = studentRows.reduce((s, r) => s + r.present, 0);
    const totalAbsent = studentRows.reduce((s, r) => s + r.absent, 0);
    const totalMarked = studentRows.reduce((s, r) => s + r.marked, 0);
    const avgRate =
      totalMarked > 0
        ? Math.round(
            (studentRows.reduce((s, r) => s + r.present + r.late, 0) / totalMarked) * 100
          )
        : 0;
    return {
      studentCount: studentRows.length,
      totalPresent,
      totalAbsent,
      avgRate,
    };
  }, [studentRows]);

  const latestRecordedDateInMonth = useMemo(() => {
    let latest = '';
    for (const r of attRecords) {
      if (r.attendanceDate && r.attendanceDate.startsWith(monthKey) && r.attendanceDate > latest) {
        latest = r.attendanceDate;
      }
    }
    return latest;
  }, [attRecords, monthKey]);

  useEffect(() => {
    if (dailyDate.startsWith(monthKey)) return;
    if (latestRecordedDateInMonth) {
      setDailyDate(latestRecordedDateInMonth);
      return;
    }
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;
    if (todayStr.startsWith(monthKey)) {
      setDailyDate(todayStr);
    } else {
      setDailyDate(`${monthKey}-01`);
    }
  }, [monthKey, latestRecordedDateInMonth, dailyDate]);

  const dailyPdfPayload = useMemo<DailyAttendancePdfInput>(() => {
    let present = 0;
    let absent = 0;
    let late = 0;
    let leave = 0;
    let unmarked = 0;

    const rows = studentRows.map((row) => {
      const rec = attendanceLookup.get(`${row.student.id}__${dailyDate}`);
      const status: AttendanceStatus | 'unmarked' = rec ? rec.status : 'unmarked';
      if (status === 'present') present++;
      else if (status === 'absent') absent++;
      else if (status === 'late') late++;
      else if (status === 'leave') leave++;
      else unmarked++;

      return {
        serial: row.serial,
        studentName: row.student.name,
        className: row.student.className,
        schoolName: row.schoolName,
        unionName: row.unionName,
        guardianPhone: row.student.guardianPhone || '',
        status,
        teacherName: rec?.teacherName,
        remarks: rec?.remarks,
      };
    });

    const total = rows.length;
    const marked = present + absent + late + leave;
    const ratePct = marked > 0 ? Math.round(((present + late) / marked) * 100) : 0;

    const uniqueSchools = Array.from(
      new Set(rows.map((r) => r.schoolName).filter((n) => n && n.trim().length > 0))
    );
    const uniqueUnions = Array.from(
      new Set(rows.map((r) => r.unionName).filter((n) => n && n.trim().length > 0))
    );

    const resolvedUnionLabel = attUnionFilter
      ? unionNameMap.get(attUnionFilter) || 'নির্বাচিত ইউনিয়ন'
      : uniqueUnions.length === 1
        ? uniqueUnions[0]
        : 'সকল ১৩টি ইউনিয়ন';

    const resolvedSchoolLabel = attSchoolFilter
      ? schoolMap.get(attSchoolFilter)?.schoolName || 'নির্বাচিত গীতা স্কুল'
      : uniqueSchools.length === 1
        ? uniqueSchools[0]
        : 'সকল গীতা স্কুল';

    return {
      appName: appName || 'বাংলাদেশ গীতা শিক্ষা কমিটি (বাগীশিক)',
      unionLabel: resolvedUnionLabel,
      schoolLabel: resolvedSchoolLabel,
      dateKey: dailyDate,
      summary: { total, present, absent, late, leave, unmarked, marked, ratePct },
      rows,
    };
  }, [studentRows, attendanceLookup, dailyDate, appName, attUnionFilter, attSchoolFilter, unionNameMap, schoolMap]);

  const selectedDailyDayNumber = useMemo(() => {
    if (!dailyDate.startsWith(`${monthKey}-`)) return null;
    const dayNum = Number(dailyDate.slice(8, 10));
    return Number.isFinite(dayNum) && dayNum >= 1 ? dayNum : null;
  }, [dailyDate, monthKey]);

  const buildDailyPages = async (variant: DailyPdfVariant): Promise<string[]> => {
    const pdfMod = await import('../lib/attendancePdf.ts');
    if (variant === 'full') {
      return pdfMod.buildDailyFullAttendancePdfPages(dailyPdfPayload);
    }
    return pdfMod.buildDailySummaryAttendancePdfPages(dailyPdfPayload);
  };

  const handleDownloadDailyPdf = async (variant: DailyPdfVariant) => {
    if (dailyPdfPayload.rows.length === 0) {
      onToast('error', 'ডাউনলোড করার জন্য কোনো শিক্ষার্থী পাওয়া যায়নি।');
      return;
    }
    setExportingDailyPdf(variant);
    try {
      const [pages, pdfMod] = await Promise.all([
        buildDailyPages(variant),
        import('../lib/attendancePdf.ts'),
      ]);
      const filename =
        variant === 'full'
          ? `bagishik-daily-attendance-full-${dailyDate}.pdf`
          : `bagishik-daily-attendance-summary-${dailyDate}.pdf`;
      pdfMod.downloadDataUrlPagesAsPdf(pages, filename);
      onToast(
        'success',
        variant === 'full'
          ? `${formatBengaliFullDate(dailyDate).full} তারিখের সম্পূর্ণ উপস্থিতি PDF ডাউনলোড হয়েছে!`
          : `${formatBengaliFullDate(dailyDate).full} তারিখের সারসংক্ষেপ PDF ডাউনলোড হয়েছে!`
      );
    } catch (err: unknown) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'দৈনিক PDF তৈরি করতে সমস্যা হয়েছে।'
      );
    } finally {
      setExportingDailyPdf(null);
    }
  };

  const handleOpenDailyPdfPreview = async (variant: DailyPdfVariant) => {
    if (dailyPdfPayload.rows.length === 0) {
      onToast('error', 'প্রিভিউ দেখানোর জন্য কোনো শিক্ষার্থী পাওয়া যায়নি।');
      return;
    }
    setDailyPreviewVariant(variant);
    setDailyPreviewLoading(true);
    setDailyPreviewPages([]);
    try {
      const pages = await buildDailyPages(variant);
      setDailyPreviewPages(pages);
    } catch (err: unknown) {
      setDailyPreviewVariant(null);
      onToast(
        'error',
        err instanceof Error ? err.message : 'PDF প্রিভিউ তৈরি করতে সমস্যা হয়েছে।'
      );
    } finally {
      setDailyPreviewLoading(false);
    }
  };

  const handleSwitchDailyPreviewTab = async (variant: DailyPdfVariant) => {
    if (dailyPreviewVariant === variant && dailyPreviewPages.length > 0) return;
    setDailyPreviewVariant(variant);
    setDailyPreviewLoading(true);
    try {
      const pages = await buildDailyPages(variant);
      setDailyPreviewPages(pages);
    } catch (err: unknown) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'PDF প্রিভিউ পরিবর্তন করতে সমস্যা হয়েছে।'
      );
    } finally {
      setDailyPreviewLoading(false);
    }
  };

  const handleDeleteAttendanceRecord = async (recordId: string) => {
    try {
      await apiFetch(`/api/main-admin/attendance/records/${recordId}`, { method: 'DELETE' });
      clearAttendanceClientCache();
      onToast('success', 'উপস্থিতি এন্ট্রি চিরতরে মুছে ফেলা হয়েছে।');
      await Promise.all([loadAttendance(), onRefreshOverview()]);
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    }
  };

  const handleDeleteMonthAttendance = async () => {
    setDeletingMonth(true);
    try {
      const params = new URLSearchParams({ month: monthKey });
      if (attUnionFilter) params.set('unionId', attUnionFilter);
      if (attSchoolFilter) params.set('schoolId', attSchoolFilter);
      const res = await apiFetch<{ ok: boolean; deletedCount: number }>(
        `/api/main-admin/attendance/month?${params.toString()}`,
        { method: 'DELETE' }
      );
      clearAttendanceClientCache();
      setShowDeleteMonthConfirm(false);
      onToast(
        'success',
        `${formatBengaliMonthTitle(monthKey)} মাসের ${res.deletedCount}টি উপস্থিতি রেকর্ড চিরতরে ডিলিট হয়েছে।`
      );
      await Promise.all([loadAttendance(), onRefreshOverview()]);
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মাসের উপস্থিতি ডিলিট ব্যর্থ হয়েছে।');
    } finally {
      setDeletingMonth(false);
    }
  };

  // Export BOM UTF-8 Excel-ready CSV Sheet
  const exportCsvSheet = () => {
    if (studentRows.length === 0) {
      onToast('error', 'ডাউনলোড করার জন্য কোনো শিক্ষার্থী বা উপস্থিতি তথ্য নেই।');
      return;
    }
    const headers = [
      'ক্রম',
      'শিক্ষার্থীর নাম',
      'শ্রেণি',
      'অভিভাবকের মোবাইল',
      'স্কুল',
      'ইউনিয়ন',
      ...dayNumbers.map((d) => `${monthKey}-${String(d).padStart(2, '0')}`),
      'Present',
      'Absent',
      'Late',
      'Leave',
      'Attendance Rate (%)',
    ];
    const rows = studentRows.map((r) => [
      r.serial,
      r.student.name,
      r.student.className,
      r.student.guardianPhone,
      r.schoolName,
      r.unionName,
      ...dayNumbers.map((d) => {
        const rec = r.dayCells[d];
        return rec ? STATUS_META[rec.status].label : '-';
      }),
      r.present,
      r.absent,
      r.late,
      r.leave,
      `${r.ratePct}%`,
    ]);

    const csv =
      '\uFEFF' +
      [headers, ...rows]
        .map((line) => line.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
        .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bagishik-attendance-${monthKey}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast('success', 'মাসিক উপস্থিতি CSV/Excel শিট ডাউনলোড হয়েছে!');
  };

  // Generate Executive Landscape Canvas Monthly Attendance Sheet (PNG)
  const buildMonthlySheetCanvasDataUrl = async (): Promise<string> => {
    if (typeof document !== 'undefined' && 'fonts' in document) {
      await document.fonts.ready;
    }

    const rowHeight = 46;
    const rowsToRender = studentRows.length > 0 ? studentRows : [];
    const headerBlockH = 265;
    const tableHeaderH = 54;
    const footerBlockH = 195;
    const canvasW = 2280;
    const tableBodyH = Math.max(120, rowsToRender.length * rowHeight);
    const canvasH = headerBlockH + tableHeaderH + tableBodyH + footerBlockH;

    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');

    // Crisp off-white paper canvas
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvasW, canvasH);

    // Subtle outer border frame
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 3;
    ctx.strokeRect(24, 24, canvasW - 48, canvasH - 48);

    // Top Deep Indigo/Royal Header Banner
    const headGrad = ctx.createLinearGradient(24, 24, canvasW - 24, 200);
    headGrad.addColorStop(0, '#13152A');
    headGrad.addColorStop(0.55, '#1E2552');
    headGrad.addColorStop(1, '#4C1D95');
    ctx.fillStyle = headGrad;
    ctx.fillRect(24, 24, canvasW - 48, 168);

    // Gold Accent Strip beneath banner
    const goldGrad = ctx.createLinearGradient(24, 192, canvasW - 24, 192);
    goldGrad.addColorStop(0, '#D97706');
    goldGrad.addColorStop(0.5, '#F59E0B');
    goldGrad.addColorStop(1, '#D97706');
    ctx.fillStyle = goldGrad;
    ctx.fillRect(24, 192, canvasW - 48, 7);

    // Header Title & Organization Subtitle
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 38px "Noto Sans Bengali", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(appName || 'বাংলাদেশ গীতা শিক্ষা কমিটি (বাগীশিক)', 64, 86);

    ctx.fillStyle = '#E2E8F0';
    ctx.font = '600 24px "Noto Sans Bengali", sans-serif';
    const selectedUnionLabel = attUnionFilter
      ? unionNameMap.get(attUnionFilter) || 'নির্বাচিত ইউনিয়ন'
      : 'সকল ১৩টি ইউনিয়ন';
    const selectedSchoolLabel = attSchoolFilter
      ? schoolMap.get(attSchoolFilter)?.schoolName || 'নির্বাচিত গীতা স্কুল'
      : 'সকল গীতা স্কুল';
    ctx.fillText(
      `মাসিক শিক্ষার্থী উপস্থিতি রেজিস্টার  |  ${selectedUnionLabel}  ·  ${selectedSchoolLabel}`,
      64,
      134
    );

    ctx.fillStyle = '#FCD34D';
    ctx.font = '500 18px "Noto Sans Bengali", sans-serif';
    ctx.fillText(
      `তৈরির তারিখ: ${new Date().toLocaleDateString('bn-BD')}  ·  মোট শিক্ষার্থী: ${attStats.studentCount} জন  ·  গড় উপস্থিতি: ${attStats.avgRate}%`,
      64,
      168
    );

    // Right Month Badge Box inside Header
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.strokeStyle = 'rgba(252,211,77,0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(canvasW - 410, 52, 346, 108, 14);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#FDE68A';
    ctx.font = '600 17px "Noto Sans Bengali", sans-serif';
    ctx.fillText('মাস ও বছর', canvasW - 237, 86);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 32px "Noto Sans Bengali", sans-serif';
    ctx.fillText(formatBengaliMonthTitle(monthKey), canvasW - 237, 134);

    // Legend Row before Table
    const legendY = 236;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#334155';
    ctx.font = '600 18px "Noto Sans Bengali", sans-serif';
    ctx.fillText('সংকেত নির্দেশিকা:', 56, legendY);

    const legends: Array<{ code: string; label: string; bg: string; fg: string }> = [
      { code: 'P', label: 'Present', bg: '#DCFCE7', fg: '#166534' },
      { code: 'A', label: 'Absent', bg: '#FEE2E2', fg: '#991B1B' },
      { code: 'L', label: 'Late', bg: '#FEF3C7', fg: '#92400E' },
      { code: 'LV', label: 'Leave', bg: '#E0F2FE', fg: '#075985' },
    ];
    let lx = 215;
    for (const lg of legends) {
      ctx.fillStyle = lg.bg;
      ctx.beginPath();
      ctx.roundRect(lx, legendY - 22, 34, 30, 6);
      ctx.fill();
      ctx.fillStyle = lg.fg;
      ctx.textAlign = 'center';
      ctx.font = '700 15px "Noto Sans Bengali", sans-serif';
      ctx.fillText(lg.code, lx + 17, legendY - 1);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#1E293B';
      ctx.font = '600 16px "Noto Sans Bengali", sans-serif';
      ctx.fillText(lg.label, lx + 42, legendY - 1);
      lx += 155;
    }

    // Table Geometry
    const tableX = 48;
    const tableY = headerBlockH;
    const tableW = canvasW - 96;
    const colSerialW = 54;
    const colNameW = 285;
    const colSchoolW = 215;
    const colTotalsW = 260; // Present(68) + Absent(68) + Late(54) + Rate(70)
    const daysAreaW = tableW - colSerialW - colNameW - colSchoolW - colTotalsW;
    const dayColW = daysAreaW / daysInMonth;

    // Table Header Bar
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(tableX, tableY, tableW, tableHeaderH);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 17px "Noto Sans Bengali", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ক্রম', tableX + colSerialW / 2, tableY + 33);

    ctx.textAlign = 'left';
    ctx.fillText('শিক্ষার্থীর নাম ও শ্রেণি', tableX + colSerialW + 12, tableY + 33);
    ctx.fillText('গীতা স্কুল', tableX + colSerialW + colNameW + 12, tableY + 33);

    // Day Headers (1..31)
    let dx = tableX + colSerialW + colNameW + colSchoolW;
    ctx.textAlign = 'center';
    ctx.font = '700 15px "Noto Sans Bengali", sans-serif';
    for (const d of dayNumbers) {
      ctx.fillStyle = '#E2E8F0';
      ctx.fillText(String(d).padStart(2, '0'), dx + dayColW / 2, tableY + 33);
      dx += dayColW;
    }

    // Summary Column Headers
    const sumStartX = dx;
    ctx.font = '700 14px "Noto Sans Bengali", sans-serif';
    ctx.fillStyle = '#86EFAC';
    ctx.fillText('Present', sumStartX + 34, tableY + 33);
    ctx.fillStyle = '#FCA5A5';
    ctx.fillText('Absent', sumStartX + 102, tableY + 33);
    ctx.fillStyle = '#FDE68A';
    ctx.fillText('Late', sumStartX + 163, tableY + 33);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('Rate %', sumStartX + 225, tableY + 33);

    // Table Rows
    if (rowsToRender.length === 0) {
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(tableX, tableY + tableHeaderH, tableW, tableBodyH);
      ctx.fillStyle = '#64748B';
      ctx.textAlign = 'center';
      ctx.font = '600 22px "Noto Sans Bengali", sans-serif';
      ctx.fillText(
        'নির্বাচিত ফিল্টারে কোনো শিক্ষার্থী বা উপস্থিতির তথ্য পাওয়া যায়নি',
        canvasW / 2,
        tableY + tableHeaderH + 68
      );
    } else {
      rowsToRender.forEach((row, rIdx) => {
        const ry = tableY + tableHeaderH + rIdx * rowHeight;
        ctx.fillStyle = rIdx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
        ctx.fillRect(tableX, ry, tableW, rowHeight);

        // Horizontal divider
        ctx.strokeStyle = '#E2E8F0';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(tableX, ry + rowHeight);
        ctx.lineTo(tableX + tableW, ry + rowHeight);
        ctx.stroke();

        // Serial
        ctx.fillStyle = '#475569';
        ctx.textAlign = 'center';
        ctx.font = '700 16px "Noto Sans Bengali", sans-serif';
        ctx.fillText(String(row.serial), tableX + colSerialW / 2, ry + 29);

        // Name + Class
        ctx.textAlign = 'left';
        ctx.fillStyle = '#0F172A';
        ctx.font = '700 16px "Noto Sans Bengali", sans-serif';
        ctx.fillText(
          `${row.student.name} (${row.student.className})`,
          tableX + colSerialW + 12,
          ry + 29,
          colNameW - 22
        );

        // School
        ctx.fillStyle = '#334155';
        ctx.font = '500 15px "Noto Sans Bengali", sans-serif';
        ctx.fillText(
          row.schoolName,
          tableX + colSerialW + colNameW + 12,
          ry + 29,
          colSchoolW - 22
        );

        // Day Cells
        let cx = tableX + colSerialW + colNameW + colSchoolW;
        for (const d of dayNumbers) {
          const rec = row.dayCells[d];
          ctx.strokeStyle = '#E2E8F0';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(cx, ry);
          ctx.lineTo(cx, ry + rowHeight);
          ctx.stroke();

          if (rec) {
            const meta = STATUS_META[rec.status];
            ctx.fillStyle = meta.canvasFill;
            ctx.beginPath();
            ctx.roundRect(cx + 4, ry + 7, dayColW - 8, rowHeight - 14, 5);
            ctx.fill();

            ctx.fillStyle = meta.canvasText;
            ctx.textAlign = 'center';
            ctx.font = '700 15px "Noto Sans Bengali", sans-serif';
            ctx.fillText(meta.short, cx + dayColW / 2, ry + 29);
          } else {
            ctx.fillStyle = '#CBD5E1';
            ctx.textAlign = 'center';
            ctx.font = '500 15px "Noto Sans Bengali", sans-serif';
            ctx.fillText('·', cx + dayColW / 2, ry + 28);
          }
          cx += dayColW;
        }

        // Totals columns
        ctx.strokeStyle = '#CBD5E1';
        ctx.beginPath();
        ctx.moveTo(sumStartX, ry);
        ctx.lineTo(sumStartX, ry + rowHeight);
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.font = '700 16px "Noto Sans Bengali", sans-serif';
        ctx.fillStyle = '#15803D';
        ctx.fillText(String(row.present), sumStartX + 34, ry + 29);
        ctx.fillStyle = '#B91C1C';
        ctx.fillText(String(row.absent), sumStartX + 102, ry + 29);
        ctx.fillStyle = '#B45309';
        ctx.fillText(String(row.late), sumStartX + 163, ry + 29);
        ctx.fillStyle = '#1E293B';
        ctx.fillText(`${row.ratePct}%`, sumStartX + 225, ry + 29);
      });
    }

    // Outer table border
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(tableX, tableY, tableW, tableHeaderH + tableBodyH);

    // Signatures & Footer
    const sigY = canvasH - 84;
    const uniqueSheetSchools = new Set(
      studentRows.map((r) => r.schoolName).filter((n) => n && n.trim().length > 0)
    );
    const isSingleSchoolSheet = Boolean(attSchoolFilter) || uniqueSheetSchools.size === 1;
    const leftSigLabel = isSingleSchoolSheet
      ? 'গীতা প্রশিক্ষক'
      : 'গীতা বিদ্যাপীঠ পরিচালনা বিষয়ক সম্পাদক';

    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(90, sigY);
    ctx.lineTo(500, sigY);
    ctx.moveTo(canvasW / 2 - 170, sigY);
    ctx.lineTo(canvasW / 2 + 170, sigY);
    ctx.moveTo(canvasW - 430, sigY);
    ctx.lineTo(canvasW - 90, sigY);
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.textAlign = 'center';
    let leftSigFont = 20;
    ctx.font = `700 ${leftSigFont}px "Noto Sans Bengali", sans-serif`;
    while (leftSigFont > 15 && ctx.measureText(leftSigLabel).width > 420) {
      leftSigFont -= 1;
      ctx.font = `700 ${leftSigFont}px "Noto Sans Bengali", sans-serif`;
    }
    ctx.fillText(leftSigLabel, 295, sigY + 32);

    ctx.font = '700 20px "Noto Sans Bengali", sans-serif';
    ctx.fillText('সভাপতি', canvasW / 2, sigY + 32);
    ctx.fillText('সাধারণ সম্পাদক', canvasW - 260, sigY + 32);

    return canvas.toDataURL('image/png');
  };

  const handleDownloadMonthlySheet = async (previewOnly = false) => {
    setExportingSheet(true);
    try {
      const dataUrl = await buildMonthlySheetCanvasDataUrl();
      if (previewOnly) {
        setPreviewDataUrl(dataUrl);
      } else {
        const link = document.createElement('a');
        link.download = `bagishik-attendance-sheet-${monthKey}.png`;
        link.href = dataUrl;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        onToast('success', 'মাসিক ডিজাইনড উপস্থিতি শিট ডাউনলোড হয়েছে!');
      }
    } catch {
      onToast('error', 'মাসিক শিট তৈরি করা যায়নি।');
    } finally {
      setExportingSheet(false);
    }
  };

  const handleQuickMarkAttendance = async (
    studentId: string,
    day: number,
    currentStatus?: AttendanceStatus
  ) => {
    const order: AttendanceStatus[] = ['present', 'absent', 'late', 'leave'];
    const nextStatus = currentStatus
      ? order[(order.indexOf(currentStatus) + 1) % order.length]
      : 'present';
    const attendanceDate = `${monthKey}-${String(day).padStart(2, '0')}`;
    try {
      await apiFetch('/api/main-admin/attendance/records', {
        method: 'POST',
        body: JSON.stringify({ studentId, attendanceDate, status: nextStatus }),
      });
      await loadAttendance();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'হাজিরা আপডেট হয়নি।');
    }
  };

  // ============================================================================
  // RENDER MODE 1: TEACHER ACCOUNT APPROVALS
  // ============================================================================
  if (mode === 'teachers') {
    return (
      <div className="space-y-4">
        {/* Top Controls Card */}
        <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-5 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold">
                অ্যাটেনডেন্স অ্যাপ — শিক্ষক অ্যাকাউন্ট অনুমোদন ও নিয়ন্ত্রণ
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                অ্যাটেনডেন্স অ্যাপে কোনো শিক্ষক অ্যাকাউন্ট খুললে তা এখানে অপেক্ষমাণ তালিকায় আসবে। মেইন এডমিন অনুমোদন করার পরই শিক্ষক লগইন করতে পারবেন।
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void loadTeachers()}
                className="min-h-[38px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${teachersLoading ? 'animate-spin' : ''}`} />
                <span>রিফ্রেশ</span>
              </button>
              <button
                type="button"
                onClick={() => setShowAddTeacher((v) => !v)}
                className="min-h-[38px] px-4 py-2 rounded-xl bg-gradient-to-r from-[#6D4AFF] to-[#8B5CF6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                {showAddTeacher ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                <span>{showAddTeacher ? 'ফর্ম বন্ধ' : 'নতুন শিক্ষক যোগ'}</span>
              </button>
            </div>
          </div>

          {/* Segmented Approval Filter Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-[#0D101B] rounded-xl">
              {(
                [
                  { id: 'pending', label: `অপেক্ষমাণ (${teacherCounts.pending})` },
                  { id: 'approved', label: `অনুমোদিত (${teacherCounts.approved})` },
                  { id: 'rejected', label: `বাতিল (${teacherCounts.rejected})` },
                  { id: 'all', label: `সকল (${teacherCounts.all})` },
                ] as const
              ).map((tab) => {
                const isActive = statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStatusFilter(tab.id)}
                    className={`relative px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'text-[#6D4AFF] dark:text-violet-300'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="teacher-status-filter-pill"
                        transition={NAV_SPRING}
                        className="absolute inset-0 rounded-lg bg-white dark:bg-[#151828] shadow-xs"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2 flex-1 sm:max-w-md justify-end">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={teacherSearch}
                  onChange={(e) => setTeacherSearch(e.target.value)}
                  placeholder="শিক্ষকের নাম, মোবাইল বা স্কুল..."
                  className="w-full min-h-[38px] pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
                />
              </div>
              <select
                value={teacherUnionFilter}
                onChange={(e) => setTeacherUnionFilter(e.target.value)}
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
              >
                <option value="all">সকল ইউনিয়ন</option>
                {unions.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Add Teacher Form */}
          {showAddTeacher && (
            <form
              onSubmit={handleCreateTeacher}
              className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
            >
              <select
                value={newTeacher.unionId}
                onChange={(e) => setNewTeacher({ ...newTeacher, unionId: e.target.value })}
                className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
              >
                {unions.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>

              <select
                value={newTeacher.schoolId}
                onChange={(e) => setNewTeacher({ ...newTeacher, schoolId: e.target.value })}
                required
                className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
              >
                {filteredTeacherSchools.length === 0 ? (
                  <option value="">এই ইউনিয়নে কোনো স্কুল নেই</option>
                ) : (
                  filteredTeacherSchools.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.schoolName}
                    </option>
                  ))
                )}
              </select>

              <input
                type="text"
                value={newTeacher.name}
                onChange={(e) => setNewTeacher({ ...newTeacher, name: e.target.value })}
                required
                placeholder="শিক্ষকের পূর্ণ নাম"
                className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
              />

              <input
                type="text"
                value={newTeacher.designation}
                onChange={(e) => setNewTeacher({ ...newTeacher, designation: e.target.value })}
                placeholder="পদবী (যেমন: গীতা শিক্ষক)"
                className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
              />

              <input
                type="tel"
                value={newTeacher.phone}
                onChange={(e) => setNewTeacher({ ...newTeacher, phone: e.target.value })}
                required
                placeholder="মোবাইল নাম্বার"
                className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
              />

              <input
                type="text"
                value={newTeacher.password}
                onChange={(e) => setNewTeacher({ ...newTeacher, password: e.target.value })}
                placeholder="পাসওয়ার্ড (ঐচ্ছিক, ৬+ অক্ষর)"
                className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
              />

              <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-3">
                <label className="min-h-[40px] px-3.5 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 inline-flex items-center gap-2 text-xs cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#6D4AFF]" />
                  <span>{newTeacher.photoUrl ? 'ছবি নির্বাচিত' : 'শিক্ষকের ছবি (ঐচ্ছিক)'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        const url = await readFileAsResizedDataUrl(f, 400, 0.84);
                        setNewTeacher((prev) => ({ ...prev, photoUrl: url }));
                      }
                    }}
                    className="hidden"
                  />
                </label>
                <button
                  type="submit"
                  disabled={teacherBusyId === 'create' || filteredTeacherSchools.length === 0}
                  className="min-h-[40px] px-5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {teacherBusyId === 'create' ? 'সেভ হচ্ছে...' : 'অনুমোদিত শিক্ষক হিসেবে সেভ করুন'}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Teachers List */}
        {teachersLoading ? (
          <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-8 flex justify-center">
            <div className="w-7 h-7 rounded-full border-4 border-[#6D4AFF] border-t-transparent animate-spin" />
          </div>
        ) : filteredTeachers.length === 0 ? (
          <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-10 text-center space-y-2">
            <UserCheck className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm font-semibold">
              {statusFilter === 'pending'
                ? 'এই মুহূর্তে অনুমোদনের জন্য কোনো শিক্ষক আবেদন অপেক্ষমাণ নেই।'
                : 'কোনো শিক্ষক অ্যাকাউন্ট খুঁজে পাওয়া যায়নি।'}
            </p>
            <p className="text-xs text-slate-500">
              অ্যাটেনডেন্স ওয়েব অ্যাপ থেকে শিক্ষক রেজিস্ট্রেশন করলে বা উপরের "নতুন শিক্ষক যোগ" বাটনে যোগ করলে এখানে দেখা যাবে।
            </p>
          </div>
        ) : (
          <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0D101B] text-slate-500 font-semibold">
                    <th className="py-3 px-4">শিক্ষক</th>
                    <th className="py-3 px-4">স্কুল ও ইউনিয়ন</th>
                    <th className="py-3 px-4">মোবাইল ও পাসওয়ার্ড</th>
                    <th className="py-3 px-4">স্ট্যাটাস</th>
                    <th className="py-3 px-4 text-right">অনুমোদন ও অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {filteredTeachers.map((t) => {
                    const revealed = Boolean(revealedIds[t.id]);
                    const statusColor =
                      t.approvalStatus === 'approved'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : t.approvalStatus === 'rejected'
                        ? 'text-rose-700 dark:text-rose-400'
                        : 'text-amber-700 dark:text-amber-400';
                    const statusText =
                      t.approvalStatus === 'approved'
                        ? 'অনুমোদিত'
                        : t.approvalStatus === 'rejected'
                        ? 'বাতিল'
                        : 'অনুমোদনের অপেক্ষায়';

                    return (
                      <tr
                        key={t.id}
                        className="hover:bg-slate-50/60 dark:hover:bg-white/[0.02] transition-colors"
                      >
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3 min-w-[180px]">
                            <SafeImage
                              src={t.photoUrl}
                              alt={t.name}
                              className="w-10 h-10 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 dark:text-white truncate">
                                {t.name}
                              </p>
                              <p className="text-[11px] text-slate-500 truncate">
                                {t.designation}
                                {t.bloodGroup ? ` · ${t.bloodGroup}` : ''}
                                {t.gender ? ` · ${t.gender}` : ''}
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-4 min-w-[200px]">
                          <p className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                            {t.schoolName}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">{t.unionName}</p>
                        </td>

                        <td className="py-3 px-4 min-w-[210px]">
                          <p className="font-mono tabular-nums font-medium">{t.phone}</p>
                          <div className="flex items-center gap-1.5 mt-1">
                            <span className="font-mono text-[11px] text-slate-500">
                              {!t.hasPasswordSet && !t.passwordVisible
                                ? 'অ্যাটেনডেন্স অ্যাপ Auth'
                                : revealed
                                ? t.passwordVisible || 'গোপন হ্যাশ সংরক্ষিত'
                                : '••••••••'}
                            </span>
                            {t.passwordVisible && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRevealedIds((p) => ({ ...p, [t.id]: !p[t.id] }))
                                  }
                                  className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                                  title={revealed ? 'লুকান' : 'দেখুন'}
                                >
                                  {revealed ? (
                                    <EyeOff className="w-3.5 h-3.5" />
                                  ) : (
                                    <Eye className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (!t.passwordVisible) return;
                                    const ok = await copyTextToClipboard(t.passwordVisible);
                                    if (ok) {
                                      setCopiedId(t.id);
                                      setTimeout(() => setCopiedId(null), 1500);
                                      onToast('success', 'পাসওয়ার্ড কপি হয়েছে!');
                                    }
                                  }}
                                  className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                                  title="পাসওয়ার্ড কপি"
                                >
                                  {copiedId === t.id ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setPwdEditId(pwdEditId === t.id ? null : t.id);
                                setPwdInput('');
                              }}
                              className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer text-[#6D4AFF]"
                              title="নতুন পাসওয়ার্ড সেট করুন"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          {pwdEditId === t.id && (
                            <div className="flex items-center gap-1.5 mt-2">
                              <input
                                type="text"
                                value={pwdInput}
                                onChange={(e) => setPwdInput(e.target.value)}
                                placeholder="নতুন পাসওয়ার্ড"
                                className="w-32 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0D101B] text-[11px]"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateTeacherStatus(t.id, { newPassword: pwdInput })
                                }
                                className="px-2 py-1 rounded-lg bg-[#6D4AFF] text-white text-[11px] font-semibold cursor-pointer"
                              >
                                সেভ
                              </button>
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className={`font-semibold ${statusColor}`}>
                            {statusText}
                            {t.isBlocked ? ' · ব্লকড' : ''}
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                            {new Date(t.createdAt).toLocaleDateString('bn-BD')}
                          </div>
                        </td>

                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {t.approvalStatus !== 'approved' && (
                              <button
                                type="button"
                                disabled={teacherBusyId === t.id}
                                onClick={() =>
                                  handleUpdateTeacherStatus(t.id, { approvalStatus: 'approved' })
                                }
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>অনুমোদন করুন</span>
                              </button>
                            )}
                            {t.approvalStatus === 'pending' && (
                              <button
                                type="button"
                                disabled={teacherBusyId === t.id}
                                onClick={() =>
                                  handleUpdateTeacherStatus(t.id, { approvalStatus: 'rejected' })
                                }
                                className="px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <UserX className="w-3.5 h-3.5" />
                                <span>বাতিল</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={teacherBusyId === t.id}
                              onClick={() =>
                                handleUpdateTeacherStatus(t.id, { isBlocked: !t.isBlocked })
                              }
                              className={`px-2.5 py-1.5 rounded-lg border font-medium inline-flex items-center gap-1 cursor-pointer ${
                                t.isBlocked
                                  ? 'border-emerald-200 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300'
                                  : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                              }`}
                            >
                              <Ban className="w-3.5 h-3.5" />
                              <span>{t.isBlocked ? 'আনব্লক' : 'ব্লক'}</span>
                            </button>

                            {deleteTeacherConfirmId === t.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteTeacher(t.id)}
                                  className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white font-semibold cursor-pointer"
                                >
                                  নিশ্চিত?
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTeacherConfirmId(null)}
                                  className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                                >
                                  না
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setDeleteTeacherConfirmId(t.id)}
                                className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                title="ডিলিট"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // RENDER MODE 1B: APPROVED TEACHERS DIRECTORY ("শিক্ষক")
  // ============================================================================
  if (mode === 'directory') {
    return (
      <div className="space-y-4">
        {/* 4 KPI Summary Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-4 shadow-xs flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">মোট অনুমোদিত শিক্ষক</p>
              <p className="text-2xl font-bold mt-1 font-mono tabular-nums text-[#6D4AFF]">
                {dirStats.total} জন
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-[#6D4AFF]/10 text-[#6D4AFF] flex items-center justify-center shrink-0">
              <GraduationCap className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-4 shadow-xs flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">সক্রিয় শিক্ষক</p>
              <p className="text-2xl font-bold mt-1 font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                {dirStats.activeCount} জন
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <UserCheck className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-4 shadow-xs flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">যুক্ত গীতা স্কুল</p>
              <p className="text-2xl font-bold mt-1 font-mono tabular-nums text-sky-600 dark:text-sky-400">
                {dirStats.distinctSchools} টি
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
              <School className="w-5 h-5" />
            </div>
          </div>

          <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-4 shadow-xs flex items-center justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">যুক্ত ইউনিয়ন</p>
              <p className="text-2xl font-bold mt-1 font-mono tabular-nums text-amber-600 dark:text-amber-400">
                {dirStats.distinctUnions} / {unions.length} টি
              </p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5" />
            </div>
          </div>
        </div>

        {/* Union Breakdown Quick Filter Strip */}
        <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-4 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-[#6D4AFF]" />
              <span>ইউনিয়ন ভিত্তিক অনুমোদিত শিক্ষকের সংখ্যা</span>
            </p>
            {dirUnionFilter !== 'all' && (
              <button
                type="button"
                onClick={() => {
                  setDirUnionFilter('all');
                  setDirSchoolFilter('all');
                }}
                className="text-[11px] font-semibold text-[#6D4AFF] hover:underline cursor-pointer"
              >
                সকল ইউনিয়ন দেখুন
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setDirUnionFilter('all');
                setDirSchoolFilter('all');
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                dirUnionFilter === 'all'
                  ? 'bg-[#6D4AFF] text-white border-[#6D4AFF] shadow-xs'
                  : 'bg-slate-50 dark:bg-[#0D101B] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-[#6D4AFF]/50'
              }`}
            >
              সকল ({approvedTeachersAll.length} জন)
            </button>
            {dirUnionBreakdown.map((u) => {
              const selected = dirUnionFilter === u.unionId;
              return (
                <button
                  key={u.unionId}
                  type="button"
                  onClick={() => {
                    setDirUnionFilter(selected ? 'all' : u.unionId);
                    setDirSchoolFilter('all');
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                    selected
                      ? 'bg-[#6D4AFF] text-white border-[#6D4AFF] shadow-xs font-semibold'
                      : u.count > 0
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/30 text-slate-700 dark:text-slate-200 border-emerald-200 dark:border-emerald-800/70 hover:border-emerald-400'
                      : 'bg-slate-50 dark:bg-[#0D101B] text-slate-400 dark:text-slate-500 border-slate-200/70 dark:border-slate-800'
                  }`}
                >
                  <span className="truncate max-w-[180px]">{u.unionName}</span>
                  <span
                    className={`font-mono tabular-nums font-bold px-1.5 py-0.2 rounded-md text-[11px] ${
                      selected
                        ? 'bg-white/20 text-white'
                        : u.count > 0
                        ? 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300'
                        : 'bg-slate-200/60 dark:bg-slate-800 text-slate-400'
                    }`}
                  >
                    {u.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Filter & Export Controls */}
        <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-5 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold">অনুমোদিত গীতা শিক্ষক ডিরেক্টরি</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                অ্যাটেনডেন্স অ্যাপে নিবন্ধন ও অনুমোদনের পর সকল শিক্ষকের স্কুল, ইউনিয়ন ও বিস্তারিত প্রোফাইল এখানে সংরক্ষিত থাকে।
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void loadTeachers()}
                className="min-h-[38px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${teachersLoading ? 'animate-spin' : ''}`} />
                <span>রিফ্রেশ</span>
              </button>
              <button
                type="button"
                onClick={exportApprovedTeachersCsv}
                className="min-h-[38px] px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Excel / CSV</span>
              </button>
              <button
                type="button"
                onClick={() => setShowAddTeacher((v) => !v)}
                className="min-h-[38px] px-4 py-2 rounded-xl bg-gradient-to-r from-[#6D4AFF] to-[#8B5CF6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                {showAddTeacher ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                <span>{showAddTeacher ? 'ফর্ম বন্ধ' : 'নতুন শিক্ষক যোগ'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={dirSearch}
                onChange={(e) => setDirSearch(e.target.value)}
                placeholder="নাম, মোবাইল, স্কুল বা রক্তের গ্রুপ..."
                className="w-full min-h-[40px] pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
              />
            </div>

            <select
              value={dirUnionFilter}
              onChange={(e) => {
                setDirUnionFilter(e.target.value);
                setDirSchoolFilter('all');
              }}
              className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
            >
              <option value="all">সকল ১৩টি ইউনিয়ন ({approvedTeachersAll.length} জন)</option>
              {dirUnionBreakdown.map((u) => (
                <option key={u.unionId} value={u.unionId}>
                  {u.unionName} ({u.count} জন)
                </option>
              ))}
            </select>

            <select
              value={dirSchoolFilter}
              onChange={(e) => setDirSchoolFilter(e.target.value)}
              className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
            >
              <option value="all">সকল গীতা স্কুল ({dirAvailableSchools.length}টি)</option>
              {dirAvailableSchools.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {sc.schoolName} ({sc.teacherCount} জন)
                </option>
              ))}
            </select>

            <select
              value={dirStatusFilter}
              onChange={(e) => setDirStatusFilter(e.target.value as 'all' | 'active' | 'blocked')}
              className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
            >
              <option value="all">সকল অবস্থা ({approvedTeachersAll.length})</option>
              <option value="active">সক্রিয় ({dirStats.activeCount})</option>
              <option value="blocked">
                ব্লকড ({Math.max(0, approvedTeachersAll.length - dirStats.activeCount)})
              </option>
            </select>
          </div>

          {showAddTeacher && (
            <form
              onSubmit={handleCreateTeacher}
              className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
            >
              <select
                value={newTeacher.unionId}
                onChange={(e) => setNewTeacher({ ...newTeacher, unionId: e.target.value })}
                className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
              >
                {unions.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>

              <select
                value={newTeacher.schoolId}
                onChange={(e) => setNewTeacher({ ...newTeacher, schoolId: e.target.value })}
                required
                className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
              >
                {filteredTeacherSchools.length === 0 ? (
                  <option value="">এই ইউনিয়নে কোনো স্কুল নেই</option>
                ) : (
                  filteredTeacherSchools.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.schoolName}
                    </option>
                  ))
                )}
              </select>

              <input
                type="text"
                value={newTeacher.name}
                onChange={(e) => setNewTeacher({ ...newTeacher, name: e.target.value })}
                required
                placeholder="শিক্ষকের পূর্ণ নাম"
                className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
              />

              <input
                type="text"
                value={newTeacher.designation}
                onChange={(e) => setNewTeacher({ ...newTeacher, designation: e.target.value })}
                placeholder="পদবী (যেমন: গীতা শিক্ষক)"
                className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
              />

              <input
                type="tel"
                value={newTeacher.phone}
                onChange={(e) => setNewTeacher({ ...newTeacher, phone: e.target.value })}
                required
                placeholder="মোবাইল নাম্বার"
                className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
              />

              <input
                type="text"
                value={newTeacher.password}
                onChange={(e) => setNewTeacher({ ...newTeacher, password: e.target.value })}
                placeholder="পাসওয়ার্ড (ঐচ্ছিক, ৬+ অক্ষর)"
                className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
              />

              <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-3">
                <label className="min-h-[40px] px-3.5 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 inline-flex items-center gap-2 text-xs cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#6D4AFF]" />
                  <span>{newTeacher.photoUrl ? 'ছবি নির্বাচিত' : 'শিক্ষকের ছবি (ঐচ্ছিক)'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (f) {
                        const url = await readFileAsResizedDataUrl(f, 400, 0.84);
                        setNewTeacher((prev) => ({ ...prev, photoUrl: url }));
                      }
                    }}
                    className="hidden"
                  />
                </label>
                <button
                  type="submit"
                  disabled={teacherBusyId === 'create' || filteredTeacherSchools.length === 0}
                  className="min-h-[40px] px-5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {teacherBusyId === 'create' ? 'সেভ হচ্ছে...' : 'অনুমোদিত শিক্ষক হিসেবে সেভ করুন'}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Approved Teachers Table */}
        {teachersLoading ? (
          <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-8 flex justify-center">
            <div className="w-7 h-7 rounded-full border-4 border-[#6D4AFF] border-t-transparent animate-spin" />
          </div>
        ) : filteredDirectoryTeachers.length === 0 ? (
          <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-10 text-center space-y-2">
            <GraduationCap className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm font-semibold">
              {approvedTeachersAll.length === 0
                ? 'এখনো কোনো শিক্ষক অ্যাকাউন্ট অনুমোদিত হয়নি।'
                : 'নির্বাচিত ফিল্টারে কোনো অনুমোদিত শিক্ষক পাওয়া যায়নি।'}
            </p>
            <p className="text-xs text-slate-500">
              অ্যাটেনডেন্স অ্যাপ থেকে নিবন্ধিত শিক্ষককে "শিক্ষক অনুমোদন" থেকে অনুমোদন করলেই এখানে সম্পূর্ণ তথ্য প্রদর্শিত হবে।
            </p>
          </div>
        ) : (
          <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 overflow-hidden shadow-xs">
            <div className="px-5 py-3 border-b border-slate-200/70 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500">
              <span>
                প্রদর্শিত হচ্ছে <strong className="text-slate-800 dark:text-slate-100 font-mono">{filteredDirectoryTeachers.length}</strong> জন অনুমোদিত শিক্ষক
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0D101B] text-slate-500 font-semibold">
                    <th className="py-3 px-4">#</th>
                    <th className="py-3 px-4">শিক্ষকের তথ্য</th>
                    <th className="py-3 px-4">গীতা স্কুল ও ইউনিয়ন</th>
                    <th className="py-3 px-4">যোগাযোগ ও পাসওয়ার্ড</th>
                    <th className="py-3 px-4">অবস্থা ও তারিখ</th>
                    <th className="py-3 px-4 text-right">ব্যবস্থাপনা</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {filteredDirectoryTeachers.map((t, idx) => {
                    const revealed = Boolean(revealedIds[t.id]);
                    return (
                      <tr
                        key={t.id}
                        className="hover:bg-slate-50/60 dark:hover:bg-white/[0.02] transition-colors"
                      >
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-400">
                          {idx + 1}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-3 min-w-[200px]">
                            <SafeImage
                              src={t.photoUrl}
                              alt={t.name}
                              className="w-10 h-10 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 dark:text-white truncate">
                                {t.name}
                              </p>
                              <p className="text-[11px] text-slate-500 truncate">
                                {t.designation || 'গীতা শিক্ষক'}
                                {t.gender ? ` · ${t.gender}` : ''}
                                {t.bloodGroup ? ` · রক্ত: ${t.bloodGroup}` : ''}
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-4 min-w-[220px]">
                          <p className="font-semibold text-slate-800 dark:text-slate-200 truncate">
                            {t.schoolName}
                          </p>
                          <p className="text-[11px] text-slate-500 truncate">{t.unionName}</p>
                        </td>

                        <td className="py-3 px-4 min-w-[210px]">
                          <div className="flex items-center gap-1.5">
                            <a
                              href={`tel:${t.phone}`}
                              className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-100 hover:text-[#6D4AFF] inline-flex items-center gap-1"
                            >
                              <Phone className="w-3 h-3 text-slate-400" />
                              <span>{t.phone}</span>
                            </a>
                            <button
                              type="button"
                              onClick={async () => {
                                const ok = await copyTextToClipboard(t.phone);
                                if (ok) onToast('success', 'মোবাইল নাম্বার কপি হয়েছে!');
                              }}
                              className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer text-slate-400"
                              title="মোবাইল নাম্বার কপি"
                            >
                              <Copy className="w-3 h-3" />
                            </button>
                          </div>
                          <div className="flex items-center gap-1.5 mt-1">
                            <span className="font-mono text-[11px] text-slate-500">
                              {!t.hasPasswordSet && !t.passwordVisible
                                ? 'অ্যাটেনডেন্স অ্যাপ Auth'
                                : revealed
                                ? t.passwordVisible || 'গোপন হ্যাশ সংরক্ষিত'
                                : '••••••••'}
                            </span>
                            {t.passwordVisible && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRevealedIds((p) => ({ ...p, [t.id]: !p[t.id] }))
                                  }
                                  className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                                  title={revealed ? 'লুকান' : 'দেখুন'}
                                >
                                  {revealed ? (
                                    <EyeOff className="w-3.5 h-3.5" />
                                  ) : (
                                    <Eye className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    if (!t.passwordVisible) return;
                                    const ok = await copyTextToClipboard(t.passwordVisible);
                                    if (ok) {
                                      setCopiedId(t.id);
                                      setTimeout(() => setCopiedId(null), 1500);
                                      onToast('success', 'পাসওয়ার্ড কপি হয়েছে!');
                                    }
                                  }}
                                  className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                                  title="পাসওয়ার্ড কপি"
                                >
                                  {copiedId === t.id ? (
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setPwdEditId(pwdEditId === t.id ? null : t.id);
                                setPwdInput('');
                              }}
                              className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer text-[#6D4AFF]"
                              title="নতুন পাসওয়ার্ড সেট করুন"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          {pwdEditId === t.id && (
                            <div className="flex items-center gap-1.5 mt-2">
                              <input
                                type="text"
                                value={pwdInput}
                                onChange={(e) => setPwdInput(e.target.value)}
                                placeholder="নতুন পাসওয়ার্ড"
                                className="w-32 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0D101B] text-[11px]"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateTeacherStatus(t.id, { newPassword: pwdInput })
                                }
                                className="px-2 py-1 rounded-lg bg-[#6D4AFF] text-white text-[11px] font-semibold cursor-pointer"
                              >
                                সেভ
                              </button>
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-4 whitespace-nowrap">
                          <div
                            className={`font-semibold inline-flex items-center gap-1 ${
                              t.isBlocked
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                t.isBlocked ? 'bg-rose-500' : 'bg-emerald-500'
                              }`}
                            />
                            <span>{t.isBlocked ? 'ব্লকড' : 'সক্রিয় ও অনুমোদিত'}</span>
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                            {new Date(t.approvedAt || t.createdAt).toLocaleDateString('bn-BD')}
                          </div>
                        </td>

                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={teacherBusyId === t.id}
                              onClick={() =>
                                handleUpdateTeacherStatus(t.id, { isBlocked: !t.isBlocked })
                              }
                              className={`px-2.5 py-1.5 rounded-lg border font-medium inline-flex items-center gap-1 cursor-pointer ${
                                t.isBlocked
                                  ? 'border-emerald-200 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300'
                                  : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                              }`}
                            >
                              <Ban className="w-3.5 h-3.5" />
                              <span>{t.isBlocked ? 'আনব্লক' : 'ব্লক'}</span>
                            </button>

                            {deleteTeacherConfirmId === t.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteTeacher(t.id)}
                                  className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white font-semibold cursor-pointer"
                                >
                                  নিশ্চিত?
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTeacherConfirmId(null)}
                                  className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                                >
                                  না
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setDeleteTeacherConfirmId(t.id)}
                                className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                title="ডিলিট"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // RENDER MODE 2: ATTENDANCE MATRIX & MONTHLY SHEET DOWNLOAD
  // ============================================================================
  return (
    <div className="space-y-4">
      {/* 4 KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">মোট শিক্ষার্থী</p>
          <p className="text-2xl font-bold mt-1 font-mono tabular-nums text-[#6D4AFF]">
            {attStats.studentCount} জন
          </p>
        </div>
        <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">মাসিক উপস্থিতি (এন্ট্রি)</p>
          <p className="text-2xl font-bold mt-1 font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
            {attStats.totalPresent} বার
          </p>
        </div>
        <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">মাসিক অনুপস্থিতি</p>
          <p className="text-2xl font-bold mt-1 font-mono tabular-nums text-rose-600 dark:text-rose-400">
            {attStats.totalAbsent} বার
          </p>
        </div>
        <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-4 shadow-xs">
          <p className="text-xs font-medium text-slate-500">গড় উপস্থিতির হার</p>
          <p className="text-2xl font-bold mt-1 font-mono tabular-nums text-sky-600 dark:text-sky-400">
            {attStats.avgRate}%
          </p>
        </div>
      </div>

      {/* Filters & Export Toolbar */}
      <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-5 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold">
              মাসিক শিক্ষার্থী উপস্থিতি (কলাম শিট ও মাস শেষে ডাউনলোড)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              অ্যাটেনডেন্স অ্যাপ থেকে আসা প্রতিদিনের হাজিরা এখানে কলাম আকারে দেখুন এবং মাস শেষে প্রিন্ট-যোগ্য ডিজাইনড শিট বা CSV আকারে ডাউনলোড করুন।
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadAttendance(true)}
              className="min-h-[38px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${attLoading ? 'animate-spin' : ''}`} />
              <span>রিফ্রেশ</span>
            </button>
            <button
              type="button"
              disabled={exportingSheet}
              onClick={() => void handleDownloadMonthlySheet(true)}
              className="min-h-[38px] px-3.5 py-2 rounded-xl border border-indigo-200 dark:border-indigo-800 text-[#6D4AFF] dark:text-violet-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>শিট প্রিভিউ</span>
            </button>
            <button
              type="button"
              disabled={exportingSheet}
              onClick={() => void handleDownloadMonthlySheet(false)}
              className="min-h-[38px] px-4 py-2 rounded-xl bg-gradient-to-r from-[#6D4AFF] to-[#8B5CF6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <Download className="w-4 h-4" />
              <span>{exportingSheet ? 'তৈরি হচ্ছে...' : 'মাসিক শিট ডাউনলোড (PNG)'}</span>
            </button>
            <button
              type="button"
              onClick={exportCsvSheet}
              className="min-h-[38px] px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Excel / CSV</span>
            </button>
            <button
              type="button"
              onClick={() => setShowDeleteMonthConfirm(true)}
              className="min-h-[38px] px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              title="নির্বাচিত মাসের উপস্থিতি চিরতরে ডিলিট করুন"
            >
              <Trash2 className="w-4 h-4" />
              <span>মাসের উপস্থিতি ডিলিট</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">মাস নির্বাচন</label>
            <input
              type="month"
              value={monthKey}
              onChange={(e) => setMonthKey(e.target.value || getCurrentMonthKey())}
              className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">ইউনিয়ন</label>
            <select
              value={attUnionFilter}
              onChange={(e) => {
                setAttUnionFilter(e.target.value);
                setAttSchoolFilter('');
              }}
              className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
            >
              <option value="">সকল ১৩টি ইউনিয়ন</option>
              {unions.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">গীতা স্কুল</label>
            <select
              value={attSchoolFilter}
              onChange={(e) => setAttSchoolFilter(e.target.value)}
              className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
            >
              <option value="">সকল স্কুল</option>
              {attSchools.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.schoolName}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">শিক্ষার্থী খুঁজুন</label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={attSearch}
                onChange={(e) => setAttSearch(e.target.value)}
                placeholder="নাম, শ্রেণি বা ফোন..."
                className="w-full min-h-[40px] pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">ভিউ ধরন</label>
            <div className="flex items-center p-1 bg-slate-100 dark:bg-[#0D101B] rounded-xl h-[40px]">
              <button
                type="button"
                onClick={() => setAttViewMode('matrix')}
                className={`relative flex-1 h-full rounded-lg text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                  attViewMode === 'matrix'
                    ? 'text-[#6D4AFF] dark:text-violet-300'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {attViewMode === 'matrix' && (
                  <motion.span
                    layoutId="attendance-view-mode-pill"
                    transition={NAV_SPRING}
                    className="absolute inset-0 rounded-lg bg-white dark:bg-[#151828] shadow-xs"
                  />
                )}
                <CalendarCheck className="relative z-10 w-3.5 h-3.5" />
                <span className="relative z-10">কলাম শিট</span>
              </button>
              <button
                type="button"
                onClick={() => setAttViewMode('logs')}
                className={`relative flex-1 h-full rounded-lg text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                  attViewMode === 'logs'
                    ? 'text-[#6D4AFF] dark:text-violet-300'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {attViewMode === 'logs' && (
                  <motion.span
                    layoutId="attendance-view-mode-pill"
                    transition={NAV_SPRING}
                    className="absolute inset-0 rounded-lg bg-white dark:bg-[#151828] shadow-xs"
                  />
                )}
                <ClipboardList className="relative z-10 w-3.5 h-3.5" />
                <span className="relative z-10">দৈনিক লগ</span>
              </button>
            </div>
          </div>
        </div>

        {/* Status Legend */}
        <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500 pt-1">
          <span className="font-semibold text-slate-700 dark:text-slate-300">সংকেত:</span>
          {(['present', 'absent', 'late', 'leave'] as const).map((st) => (
            <span key={st} className="inline-flex items-center gap-1.5">
              <span
                className={`w-5 h-5 rounded-md font-bold inline-flex items-center justify-center ${STATUS_META[st].cellClass}`}
              >
                {STATUS_META[st].short}
              </span>
              <span>{STATUS_META[st].label}</span>
            </span>
          ))}
          <span className="text-slate-400">· (কলাম শিটের ঘরে ক্লিক করে সরাসরি হাজিরা সংশোধনও করা যাবে)</span>
        </div>

        {/* Daily Attendance PDF Export Bar */}
        <div className="pt-4 mt-1 border-t border-slate-200/80 dark:border-slate-800 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-white leading-tight">
                  দৈনিক উপস্থিতি PDF রিপোর্ট
                </p>
                <p className="text-[10.5px] text-slate-500 leading-tight">
                  তারিখ বেছে সম্পূর্ণ তালিকা অথবা শুধু হিসাবের সারসংক্ষেপ PDF নিন
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={dailyDate}
                onChange={(e) => {
                  const next = e.target.value;
                  if (!next) return;
                  setDailyDate(next);
                  const nextMonth = next.slice(0, 7);
                  if (nextMonth && nextMonth !== monthKey) {
                    setMonthKey(nextMonth);
                  }
                }}
                className="min-h-[36px] px-2.5 py-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs font-mono font-medium"
                aria-label="দৈনিক PDF তারিখ নির্বাচন"
              />
              {latestRecordedDateInMonth && latestRecordedDateInMonth !== dailyDate && (
                <button
                  type="button"
                  onClick={() => setDailyDate(latestRecordedDateInMonth)}
                  className="min-h-[36px] px-2.5 py-1 rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 text-[11px] font-semibold hover:bg-indigo-100 dark:hover:bg-indigo-950/70 cursor-pointer whitespace-nowrap"
                >
                  সর্বশেষ হাজিরা ({toBengaliNum(Number(latestRecordedDateInMonth.slice(8, 10)))}{' '}
                  {BENGALI_MONTHS[Math.max(0, Number(latestRecordedDateInMonth.slice(5, 7)) - 1)]})
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
              <span className="px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300 tabular-nums">
                মোট: {toBengaliNum(dailyPdfPayload.summary.total)}
              </span>
              <span className="px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 tabular-nums">
                উপস্থিত: {toBengaliNum(dailyPdfPayload.summary.present)}
              </span>
              <span className="px-2 py-1 rounded-lg bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 tabular-nums">
                অনুপস্থিত: {toBengaliNum(dailyPdfPayload.summary.absent)}
              </span>
              {dailyPdfPayload.summary.late > 0 && (
                <span className="px-2 py-1 rounded-lg bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 tabular-nums">
                  দেরি: {toBengaliNum(dailyPdfPayload.summary.late)}
                </span>
              )}
              <span className="px-2 py-1 rounded-lg bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300 tabular-nums">
                ছুটি: {toBengaliNum(dailyPdfPayload.summary.leave)}
              </span>
              {dailyPdfPayload.summary.unmarked > 0 && (
                <span className="px-2 py-1 rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 tabular-nums">
                  বাকি: {toBengaliNum(dailyPdfPayload.summary.unmarked)}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleOpenDailyPdfPreview('full')}
              disabled={attLoading || exportingDailyPdf !== null}
              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D101B] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>PDF প্রিভিউ</span>
            </button>

            <button
              type="button"
              onClick={() => void handleDownloadDailyPdf('full')}
              disabled={attLoading || exportingDailyPdf !== null}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-[#4F46E5] to-[#7C3AED] hover:brightness-105 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-60"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>
                {exportingDailyPdf === 'full' ? 'তৈরি হচ্ছে...' : 'সম্পূর্ণ PDF (নামসহ)'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleDownloadDailyPdf('summary')}
              disabled={attLoading || exportingDailyPdf !== null}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:brightness-105 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-60"
            >
              <PieChart className="w-3.5 h-3.5" />
              <span>
                {exportingDailyPdf === 'summary' ? 'তৈরি হচ্ছে...' : 'সারসংক্ষেপ PDF (হিসাব)'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Attendance Data Display */}
      <AnimatePresence mode="wait">
      {attLoading ? (
        <motion.div
          key="att-loading"
          variants={VIEW_VARIANTS}
          initial="initial"
          animate="animate"
          exit="exit"
          transition={VIEW_TRANSITION}
        >
          <AdminTableSkeleton rows={6} />
        </motion.div>
      ) : attViewMode === 'matrix' ? (
        studentRows.length === 0 ? (
          <motion.div
            key="att-matrix-empty"
            variants={VIEW_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            transition={VIEW_TRANSITION}
            className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-10 text-center space-y-2"
          >
            <CalendarCheck className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm font-semibold">নির্বাচিত ফিল্টারে কোনো শিক্ষার্থী পাওয়া যায়নি।</p>
            <p className="text-xs text-slate-500">
              সকল ইউনিয়নের স্কুল ও শিক্ষার্থীর তালিকা থেকে উপস্থিতির কলাম শিট এখানে স্বয়ংক্রিয়ভাবে প্রদর্শিত হবে।
            </p>
          </motion.div>
        ) : (
          <motion.div
            key="att-matrix-table"
            variants={VIEW_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            transition={VIEW_TRANSITION}
            className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 overflow-hidden shadow-xs"
          >
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D101B] text-slate-600 dark:text-slate-300 font-semibold">
                    <th className="sticky left-0 z-20 bg-slate-50 dark:bg-[#0D101B] py-3 px-3 text-center w-10 border-r border-slate-200 dark:border-slate-800">
                      #
                    </th>
                    <th className="sticky left-10 z-20 bg-slate-50 dark:bg-[#0D101B] py-3 px-3 text-left min-w-[175px] border-r border-slate-200 dark:border-slate-800">
                      শিক্ষার্থী
                    </th>
                    <th className="py-3 px-3 text-left min-w-[140px] border-r border-slate-200 dark:border-slate-800">
                      স্কুল
                    </th>
                    {dayNumbers.map((d) => {
                      const isSelectedDay = selectedDailyDayNumber === d;
                      const dateStr = `${monthKey}-${String(d).padStart(2, '0')}`;
                      return (
                        <th
                          key={d}
                          className={`py-2 px-0.5 text-center font-mono tabular-nums min-w-[32px] border-r border-slate-100 dark:border-slate-800/70 ${
                            isSelectedDay ? 'bg-indigo-50 dark:bg-indigo-950/50' : ''
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setDailyDate(dateStr)}
                            title={`${formatBengaliFullDate(dateStr).full} তারিখের দৈনিক PDF সিলেক্ট করুন`}
                            className={`w-7 h-7 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer ${
                              isSelectedDay
                                ? 'bg-[#6D4AFF] text-white font-bold shadow-xs'
                                : 'hover:bg-slate-200/80 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {String(d).padStart(2, '0')}
                          </button>
                        </th>
                      );
                    })}
                    <th className="py-3 px-2.5 text-center font-sans text-[11px] font-bold text-emerald-700 dark:text-emerald-400 border-l border-slate-200 dark:border-slate-800 whitespace-nowrap">
                      Present
                    </th>
                    <th className="py-3 px-2.5 text-center font-sans text-[11px] font-bold text-rose-600 dark:text-rose-400 whitespace-nowrap">
                      Absent
                    </th>
                    <th className="py-3 px-3 text-center font-sans text-[11px] font-bold whitespace-nowrap">
                      Rate %
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {studentRows
                    .slice((Math.min(matrixPage, Math.max(1, Math.ceil(studentRows.length / ATT_PAGE_SIZE))) - 1) * ATT_PAGE_SIZE, Math.min(matrixPage, Math.max(1, Math.ceil(studentRows.length / ATT_PAGE_SIZE))) * ATT_PAGE_SIZE)
                    .map((row) => (
                    <tr
                      key={row.student.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]"
                    >
                      <td className="sticky left-0 z-10 bg-white dark:bg-[#151828] py-2.5 px-3 text-center font-mono tabular-nums text-slate-500 border-r border-slate-200 dark:border-slate-800">
                        {row.serial}
                      </td>
                      <td className="sticky left-10 z-10 bg-white dark:bg-[#151828] py-2.5 px-3 border-r border-slate-200 dark:border-slate-800">
                        <p className="font-semibold text-slate-900 dark:text-white truncate max-w-[165px]">
                          {row.student.name}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate max-w-[165px]">
                          {row.student.className}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 border-r border-slate-200 dark:border-slate-800">
                        <p className="font-medium truncate max-w-[150px]">{row.schoolName}</p>
                        <p className="text-[10px] text-slate-400 truncate max-w-[150px]">
                          {row.unionName}
                        </p>
                      </td>
                      {dayNumbers.map((d) => {
                        const rec = row.dayCells[d];
                        const meta = rec ? STATUS_META[rec.status] : null;
                        return (
                          <td
                            key={d}
                            className="p-1 text-center border-r border-slate-100 dark:border-slate-800/70"
                          >
                            <button
                              type="button"
                              onClick={() => handleQuickMarkAttendance(row.student.id, d, rec?.status)}
                              title={
                                rec
                                  ? `${meta?.label}${rec.teacherName ? ` (${rec.teacherName})` : ''} — পরিবর্তন করতে ক্লিক করুন`
                                  : 'হাজিরা দিতে ক্লিক করুন'
                              }
                              className={`w-6 h-6 rounded-md font-bold text-[10px] font-mono inline-flex items-center justify-center transition-transform hover:scale-105 cursor-pointer ${
                                meta
                                  ? meta.cellClass
                                  : 'text-slate-300 dark:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              {meta ? meta.short : '·'}
                            </button>
                          </td>
                        );
                      })}
                      <td className="py-2.5 px-2.5 text-center font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400 border-l border-slate-200 dark:border-slate-800">
                        {row.present}
                      </td>
                      <td className="py-2.5 px-2.5 text-center font-mono font-bold tabular-nums text-rose-600 dark:text-rose-400">
                        {row.absent}
                      </td>
                      <td className="py-2.5 px-3 text-center font-mono font-bold tabular-nums">
                        {row.ratePct}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {studentRows.length > ATT_PAGE_SIZE && (
              <div className="px-4 py-3 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3 text-xs">
                <span className="text-slate-500 tabular-nums">
                  মোট {toBengaliNum(studentRows.length)} জন · পৃষ্ঠা{' '}
                  {toBengaliNum(Math.min(matrixPage, Math.ceil(studentRows.length / ATT_PAGE_SIZE)))} /{' '}
                  {toBengaliNum(Math.ceil(studentRows.length / ATT_PAGE_SIZE))}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={matrixPage <= 1}
                    onClick={() => setMatrixPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer disabled:opacity-40"
                  >
                    আগেরটি
                  </button>
                  <button
                    type="button"
                    disabled={matrixPage >= Math.ceil(studentRows.length / ATT_PAGE_SIZE)}
                    onClick={() =>
                      setMatrixPage((p) =>
                        Math.min(Math.ceil(studentRows.length / ATT_PAGE_SIZE), p + 1)
                      )
                    }
                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer disabled:opacity-40"
                  >
                    পরেরটি
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        )
      ) : filteredLogRecords.length === 0 ? (
        <motion.div
          key="att-logs-empty"
          variants={VIEW_VARIANTS}
          initial="initial"
          animate="animate"
          exit="exit"
          transition={VIEW_TRANSITION}
          className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-10 text-center space-y-2"
        >
          <ClipboardList className="w-8 h-8 text-slate-400 mx-auto" />
          <p className="text-sm font-semibold">এই মাসে কোনো উপস্থিতি রেকর্ড পাওয়া যায়নি।</p>
        </motion.div>
      ) : (
        <motion.div
          key="att-logs-table"
          variants={VIEW_VARIANTS}
          initial="initial"
          animate="animate"
          exit="exit"
          transition={VIEW_TRANSITION}
          className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 overflow-hidden shadow-xs"
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0D101B] text-slate-500 font-semibold">
                  <th className="py-3 px-4">তারিখ</th>
                  <th className="py-3 px-4">শিক্ষার্থী</th>
                  <th className="py-3 px-4">স্কুল ও ইউনিয়ন</th>
                  <th className="py-3 px-4">অবস্থা</th>
                  <th className="py-3 px-4">শিক্ষক</th>
                  <th className="py-3 px-4">মন্তব্য</th>
                  <th className="py-3 px-4 text-right">মুছুন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredLogRecords
                  .slice((Math.min(logsPage, Math.max(1, Math.ceil(filteredLogRecords.length / ATT_PAGE_SIZE))) - 1) * ATT_PAGE_SIZE, Math.min(logsPage, Math.max(1, Math.ceil(filteredLogRecords.length / ATT_PAGE_SIZE))) * ATT_PAGE_SIZE)
                  .map((rec) => {
                  const st = studentMap.get(rec.studentId);
                  const sc = schoolMap.get(rec.schoolId);
                  const meta = STATUS_META[rec.status];
                  return (
                    <tr key={rec.id} className="hover:bg-slate-50/60 dark:hover:bg-white/[0.02]">
                      <td className="py-3 px-4 font-mono tabular-nums font-medium whitespace-nowrap">
                        {rec.attendanceDate}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-semibold">{st?.name || 'অজানা শিক্ষার্থী'}</p>
                        <p className="text-[11px] text-slate-500">{st?.className || ''}</p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium">{sc?.schoolName || rec.schoolId}</p>
                        <p className="text-[11px] text-slate-500">
                          {unionNameMap.get(rec.unionId) || rec.unionId}
                        </p>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded-lg font-semibold ${meta.cellClass}`}
                        >
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-3 px-4">{rec.teacherName || '—'}</td>
                      <td className="py-3 px-4 text-slate-500">{rec.remarks || '—'}</td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteAttendanceRecord(rec.id)}
                          className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          title="এন্ট্রি মুছুন"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {filteredLogRecords.length > ATT_PAGE_SIZE && (
            <div className="px-4 py-3 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3 text-xs">
              <span className="text-slate-500 tabular-nums">
                মোট {toBengaliNum(filteredLogRecords.length)} টি · পৃষ্ঠা{' '}
                {toBengaliNum(Math.min(logsPage, Math.ceil(filteredLogRecords.length / ATT_PAGE_SIZE)))} /{' '}
                {toBengaliNum(Math.ceil(filteredLogRecords.length / ATT_PAGE_SIZE))}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={logsPage <= 1}
                  onClick={() => setLogsPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer disabled:opacity-40"
                >
                  আগেরটি
                </button>
                <button
                  type="button"
                  disabled={logsPage >= Math.ceil(filteredLogRecords.length / ATT_PAGE_SIZE)}
                  onClick={() =>
                    setLogsPage((p) =>
                      Math.min(Math.ceil(filteredLogRecords.length / ATT_PAGE_SIZE), p + 1)
                    )
                  }
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer disabled:opacity-40"
                >
                  পরেরটি
                </button>
              </div>
            </div>
          )}
        </motion.div>
      )}
      </AnimatePresence>

      {/* Archive Protection & Shared Attendance App Integration Card */}
      <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 p-5 shadow-xs space-y-3">
        <div className="flex items-start gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div className="space-y-1 flex-1 min-w-0">
            <h3 className="text-sm font-bold">স্থায়ী উপস্থিতি আর্কাইভ ও অ্যাটেনডেন্স অ্যাপ সংযোগ</h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              কোনো শিক্ষক অ্যাটেনডেন্স অ্যাপ থেকে যেকোনো মাসের উপস্থিতি ডিলিট করলেও তা এই মেইন এডমিন প্যানেলে সংরক্ষিত থাকবে। শুধুমাত্র মেইন এডমিন{' '}
              <strong className="text-rose-600 dark:text-rose-400">“মাসের উপস্থিতি ডিলিট”</strong> বা একক এন্ট্রি ডিলিট করলে তবেই তা চিরতরে মুছে যাবে। (অনুমোদিত শিক্ষক:{' '}
              {attTeachers.filter((t) => t.approvalStatus === 'approved').length} জন)
            </p>
          </div>
        </div>

        {!archiveTableReady && (
          <div className="rounded-xl border border-amber-300/80 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">
                সতর্কতা: Supabase-এ স্থায়ী আর্কাইভ টেবিল (<code className="font-mono">admin_attendance_archive</code>) এখনো তৈরি করা হয়নি। Supabase SQL Editor-এ নিচের SQL কোডটি রান করুন:
              </p>
              <button
                type="button"
                onClick={async () => {
                  const ok = await copyTextToClipboard(ARCHIVE_TABLE_SQL);
                  if (ok) {
                    setArchiveSqlCopied(true);
                    setTimeout(() => setArchiveSqlCopied(false), 1800);
                    onToast('success', 'Archive SQL কোড কপি হয়েছে!');
                  }
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                {archiveSqlCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{archiveSqlCopied ? 'কপি হয়েছে' : 'SQL কপি করুন'}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Permanent Monthly Attendance Delete Confirmation Modal */}
      {showDeleteMonthConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm p-4 flex items-center justify-center">
          <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200 dark:border-slate-800 max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-500/15 text-rose-600 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  মাসের উপস্থিতি চিরতরে ডিলিট করবেন?
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  এই কাজটি করলে নির্বাচিত মাসের সকল উপস্থিতি মেইন এডমিন প্যানেল ও মূল ডাটাবেজ থেকে চিরতরে ডিলিট হয়ে যাবে এবং আর ফিরে পাওয়া যাবে না।
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">মাস:</span>
                <span className="font-bold text-slate-800 dark:text-slate-100">
                  {formatBengaliMonthTitle(monthKey)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">ইউনিয়ন:</span>
                <span className="font-semibold text-slate-800 dark:text-slate-100">
                  {attUnionFilter ? unionNameMap.get(attUnionFilter) || attUnionFilter : 'সকল ১৩টি ইউনিয়ন'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">গীতা স্কুল:</span>
                <span className="font-semibold text-slate-800 dark:text-slate-100">
                  {attSchoolFilter
                    ? schoolMap.get(attSchoolFilter)?.schoolName || attSchoolFilter
                    : 'সকল গীতা স্কুল'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">উপস্থিতি এন্ট্রি:</span>
                <span className="font-mono font-bold text-rose-600">{attRecords.length} টি</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deletingMonth}
                onClick={() => setShowDeleteMonthConfirm(false)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={deletingMonth}
                onClick={() => void handleDeleteMonthAttendance()}
                className="min-h-[40px] px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingMonth ? 'ডিলিট হচ্ছে...' : 'চিরতরে ডিলিট করুন'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Monthly Sheet Preview Modal */}
      {previewDataUrl && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm p-4 flex items-center justify-center">
          <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200 dark:border-slate-800 max-w-6xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <p className="text-sm font-bold">
                মাসিক উপস্থিতি রেজিস্টার শিট প্রিভিউ — {formatBengaliMonthTitle(monthKey)}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownloadMonthlySheet(false)}
                  className="px-4 py-1.5 rounded-xl bg-gradient-to-r from-[#6D4AFF] to-[#8B5CF6] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>PNG ডাউনলোড</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDataUrl(null)}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 overflow-auto bg-slate-100 dark:bg-[#0B0E17]">
              <img
                src={previewDataUrl}
                alt="মাসিক উপস্থিতি শিট প্রিভিউ"
                className="w-full h-auto rounded-lg border border-slate-300 dark:border-slate-700 shadow-md"
              />
            </div>
          </div>
        </div>
      )}

      {/* Daily Attendance PDF Preview Modal */}
      {dailyPreviewVariant && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm p-3 sm:p-5 flex items-center justify-center">
          <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200 dark:border-slate-800 max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  দৈনিক উপস্থিতি PDF প্রিভিউ — {formatBengaliFullDate(dailyDate).full}
                </p>
                <p className="text-[11px] text-slate-500 truncate">
                  {dailyPdfPayload.unionLabel} · {dailyPdfPayload.schoolLabel}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center p-1 bg-slate-100 dark:bg-[#0D101B] rounded-xl">
                  <button
                    type="button"
                    onClick={() => void handleSwitchDailyPreviewTab('full')}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors inline-flex items-center gap-1 ${
                      dailyPreviewVariant === 'full'
                        ? 'bg-white dark:bg-[#151828] text-indigo-700 dark:text-indigo-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>সম্পূর্ণ তালিকা</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSwitchDailyPreviewTab('summary')}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors inline-flex items-center gap-1 ${
                      dailyPreviewVariant === 'summary'
                        ? 'bg-white dark:bg-[#151828] text-emerald-700 dark:text-emerald-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <PieChart className="w-3.5 h-3.5" />
                    <span>সারসংক্ষেপ হিসাব</span>
                  </button>
                </div>

                <button
                  type="button"
                  disabled={dailyPreviewLoading || exportingDailyPdf !== null}
                  onClick={() => void handleDownloadDailyPdf(dailyPreviewVariant)}
                  className={`px-4 py-1.5 rounded-xl text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                    dailyPreviewVariant === 'full'
                      ? 'bg-gradient-to-r from-[#4F46E5] to-[#7C3AED]'
                      : 'bg-gradient-to-r from-emerald-600 to-teal-600'
                  }`}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    {exportingDailyPdf === dailyPreviewVariant
                      ? 'ডাউনলোড হচ্ছে...'
                      : 'PDF ডাউনলোড'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setDailyPreviewVariant(null);
                    setDailyPreviewPages([]);
                  }}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                  aria-label="প্রিভিউ বন্ধ করুন"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-4 sm:p-6 overflow-auto bg-slate-100 dark:bg-[#0B0E17] space-y-5 flex-1">
              {dailyPreviewLoading ? (
                <div className="py-20 flex flex-col items-center justify-center gap-3 text-slate-500">
                  <div className="w-8 h-8 rounded-full border-4 border-[#6D4AFF] border-t-transparent animate-spin" />
                  <p className="text-xs font-semibold">দৈনিক PDF পেজ তৈরি হচ্ছে...</p>
                </div>
              ) : (
                dailyPreviewPages.map((src, idx) => (
                  <div key={idx} className="space-y-1.5">
                    {dailyPreviewPages.length > 1 && (
                      <p className="text-[11px] font-semibold text-slate-500 text-center">
                        পৃষ্ঠা {toBengaliNum(idx + 1)} / {toBengaliNum(dailyPreviewPages.length)}
                      </p>
                    )}
                    <img
                      src={src}
                      alt={`দৈনিক উপস্থিতি PDF পৃষ্ঠা ${idx + 1}`}
                      className="w-full max-w-[780px] mx-auto h-auto rounded-lg border border-slate-300 dark:border-slate-700 shadow-lg bg-white"
                    />
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
