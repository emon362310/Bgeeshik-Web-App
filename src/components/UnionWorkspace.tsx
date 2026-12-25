import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Award,
  CalendarCheck,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  GraduationCap,
  Home,
  Images,
  Moon,
  MoreVertical,
  Pencil,
  Phone,
  Plus,
  School,
  Shield,
  Sun,
  Trash2,
  Upload,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { ApiError, apiFetch, formatBdt, readFileAsResizedDataUrl, toBengaliDigits } from '../lib/api.ts';
import {
  CACHE_KEYS,
  CACHE_TTL,
  clearAllPrivateUserCaches,
  dedupeFetch,
  readCache,
  writeCache,
} from '../lib/cache.ts';
import { NAV_SPRING } from '../lib/motionPresets.ts';
import {
  type AppUser,
  COMMITTEE_DESIGNATION_ORDER,
  DEFAULT_LOGO_URL,
  HOME_FEATURE_ICONS,
  sortCommitteeMembers,
  UNION_LIST,
  type SchoolStudent,
  type UnionDashboardPayload,
  type UnionMember,
  type UnionSchool,
  type UnionTransaction,
} from '../types/bagishik.ts';
import { LogoBadge, SafeImage } from './CommonUI.tsx';
import { UnionDashboardSkeleton } from './SkeletonLoaders.tsx';
import type { DrawerPageType } from './DrawerViews.tsx';
import type { HomeFeatureModalType } from './HomeFeatureModals.tsx';
import { PWAInstallActionButton } from './PWAInstallBanner.tsx';

// Lazy-load heavy modals & drawers so initial workspace bundle stays lean on mobile
const SideDrawer = lazy(() =>
  import('./DrawerViews.tsx').then((m) => ({ default: m.SideDrawer }))
);
const DrawerSubpageModal = lazy(() =>
  import('./DrawerViews.tsx').then((m) => ({ default: m.DrawerSubpageModal }))
);
const HomeFeatureModal = lazy(() =>
  import('./HomeFeatureModals.tsx').then((m) => ({ default: m.HomeFeatureModal }))
);
const FinanceInvoiceModal = lazy(() =>
  import('./FinanceInvoiceModal.tsx').then((m) => ({ default: m.FinanceInvoiceModal }))
);
const UnionAttendanceReportModal = lazy(() =>
  import('./UnionAttendanceReportModal.tsx').then((m) => ({
    default: m.UnionAttendanceReportModal,
  }))
);

type BottomTab = 'home' | 'members' | 'schools' | 'events' | 'finance' | 'admin';

function createEmptyDashboard(user: AppUser): UnionDashboardPayload {
  const matched = UNION_LIST.find((u) => u.id === user.unionId);
  return {
    union: {
      id: user.unionId,
      serialNo: matched?.serialNo || 1,
      name: matched?.name || 'বাগীশিক ইউনিয়ন',
      logoUrl: DEFAULT_LOGO_URL,
      contactFacebook: '',
      contactWhatsapp: '',
      contactEmergency: '',
      isClaimed: true,
      isBlocked: false,
    },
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
    sliderImages: [],
    committeeDirectors: [],
    policies: [],
    birthdayCards: [],
    gallery: [],
    monthlyFees: [],
    meetings: [],
    members: [],
    trainers: [],
    schools: [],
    students: [],
    events: [],
    transactions: [],
    unionUsers: [],
  };
}

function readDashboardCache(userId: string, unionId: string): UnionDashboardPayload | null {
  const unified = readCache<UnionDashboardPayload>(CACHE_KEYS.userDashboard(userId, unionId));
  if (unified?.data?.union?.id && Array.isArray(unified.data.schools)) {
    return unified.data;
  }
  return null;
}

function saveDashboardCache(userId: string, unionId: string, payload: UnionDashboardPayload) {
  writeCache(
    CACHE_KEYS.userDashboard(userId, unionId),
    payload,
    CACHE_TTL.dashboard,
    (p) => ({
      ...p,
      gallery: [],
      events: p.events.map((e) => ({ ...e, photos: e.photos.slice(0, 1) })),
    })
  );
}

interface UnionWorkspaceProps {
  user: AppUser;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onLogout: () => Promise<void>;
  onToast: (type: 'success' | 'error', text: string) => void;
}

export const UnionWorkspace: React.FC<UnionWorkspaceProps> = ({
  user,
  theme,
  onToggleTheme,
  onLogout,
  onToast,
}) => {
  const [initialCache] = useState(() => readDashboardCache(user.id, user.unionId));
  const [data, setData] = useState<UnionDashboardPayload>(
    () => initialCache || createEmptyDashboard(user)
  );
  const [hasLoadedOnce, setHasLoadedOnce] = useState<boolean>(() => Boolean(initialCache));
  const [activeTab, setActiveTab] = useState<BottomTab>('home');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerPage, setDrawerPage] = useState<DrawerPageType>(null);
  const [homeFeatureModal, setHomeFeatureModal] = useState<HomeFeatureModalType>(null);
  const [showAttendanceReport, setShowAttendanceReport] = useState(false);

  // 2-second image slider index
  const [slideIdx, setSlideIdx] = useState(0);

  // Members form state
  const [showMemberForm, setShowMemberForm] = useState(false);
  const [memName, setMemName] = useState('');
  const [memDesignation, setMemDesignation] = useState('');
  const [memCustomDesignation, setMemCustomDesignation] = useState(false);
  const [memBlood, setMemBlood] = useState('O+');
  const [memPhone, setMemPhone] = useState('');
  const [memPhoto, setMemPhoto] = useState('');
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [editMemberForm, setEditMemberForm] = useState<{
    name: string;
    designation: string;
    bloodGroup: string;
    phone: string;
    photoUrl: string;
    customDesignation: boolean;
  }>({
    name: '',
    designation: '',
    bloodGroup: 'O+',
    phone: '',
    photoUrl: '',
    customDesignation: false,
  });

  // Schools & Students state
  const [selectedSchool, setSelectedSchool] = useState<UnionSchool | null>(null);
  const [showSchoolForm, setShowSchoolForm] = useState(false);
  const [schoolName, setSchoolName] = useState('');
  const [teacherOne, setTeacherOne] = useState('');
  const [teacherTwo, setTeacherTwo] = useState('');
  const [schoolAddress, setSchoolAddress] = useState('');

  const [showStudentForm, setShowStudentForm] = useState(false);
  const [stuName, setStuName] = useState('');
  const [stuClass, setStuClass] = useState('');
  const [stuPhone, setStuPhone] = useState('');
  const [stuPhoto, setStuPhoto] = useState('');
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [editStudentForm, setEditStudentForm] = useState({
    schoolId: '',
    name: '',
    className: '',
    guardianPhone: '',
    photoUrl: '',
  });

  // Events state
  const [showEventForm, setShowEventForm] = useState(false);
  const [evTitle, setEvTitle] = useState('');
  const [evDesc, setEvDesc] = useState('');
  const [evDate, setEvDate] = useState(new Date().toISOString().slice(0, 10));
  const [evPhotos, setEvPhotos] = useState<string[]>([]);
  const [eventGallery, setEventGallery] = useState<{
    title: string;
    subtitle: string;
    photos: string[];
    index: number;
    viewMode: 'single' | 'grid';
  } | null>(null);

  // Finance state (combined Income + Expense batch form & single-row edit)
  const [txType, setTxType] = useState<'income' | 'expense'>('income');
  const [txCategory, setTxCategory] = useState<'event' | 'donation' | 'monthly_fee' | 'other'>('event');
  const [txEventId, setTxEventId] = useState('');
  const [txSource, setTxSource] = useState('');
  const [txRemarks, setTxRemarks] = useState('');
  const [txAmount, setTxAmount] = useState('');
  const [txDate, setTxDate] = useState(new Date().toISOString().slice(0, 10));
  const [editingTx, setEditingTx] = useState<UnionTransaction | null>(null);
  const [incomeRows, setIncomeRows] = useState<Array<{ key: string; sourceOrPurpose: string; amount: string; remarks: string }>>([
    { key: 'inc-initial', sourceOrPurpose: '', amount: '', remarks: '' },
  ]);
  const [expenseRows, setExpenseRows] = useState<Array<{ key: string; sourceOrPurpose: string; amount: string; remarks: string }>>([
    { key: 'exp-initial', sourceOrPurpose: '', amount: '', remarks: '' },
  ]);
  const [invoiceTarget, setInvoiceTarget] = useState<{
    scopeTitle: string;
    transactions: UnionTransaction[];
  } | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [deletingSchoolId, setDeletingSchoolId] = useState<string | null>(null);

  const canEdit = user.role === 'union_admin' || user.role === 'sub_admin';

  const fetchDashboard = useCallback(async () => {
    const key = CACHE_KEYS.userDashboard(user.id, user.unionId);
    try {
      const res = await dedupeFetch(key, () =>
        apiFetch<UnionDashboardPayload>('/api/union/dashboard')
      );
      setData(res);
      setHasLoadedOnce(true);
      saveDashboardCache(user.id, user.unionId, res);
      setSelectedSchool((prev) =>
        prev ? res.schools.find((s) => s.id === prev.id) || null : null
      );
    } catch (err: unknown) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        clearAllPrivateUserCaches();
        onToast('error', err.message || 'আপনার অ্যাকাউন্টটি আর সক্রিয় নেই।');
        await onLogout();
        return;
      }
      if (!hasLoadedOnce) {
        setHasLoadedOnce(true);
      }
      onToast('error', err instanceof Error ? err.message : 'ড্যাশবোর্ড লোড করা যায়নি।');
    }
  }, [user.id, user.unionId, onLogout, onToast, hasLoadedOnce]);

  useEffect(() => {
    const cached = readDashboardCache(user.id, user.unionId);
    if (cached) {
      setData(cached);
      setHasLoadedOnce(true);
    } else {
      setData(createEmptyDashboard(user));
      setHasLoadedOnce(false);
    }
    void fetchDashboard();
  }, [user.id, user.unionId]);

  // 3.5-second auto image slider
  useEffect(() => {
    const count = data?.sliderImages?.length || 0;
    if (count <= 1) return;
    const timer = setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % count);
    }, 3500);
    return () => clearInterval(timer);
  }, [data?.sliderImages?.length]);

  // Keyboard navigation for Facebook-style Event Photo Lightbox
  useEffect(() => {
    if (!eventGallery) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEventGallery(null);
      } else if (e.key === 'ArrowRight' && eventGallery.photos.length > 1) {
        setEventGallery((prev) =>
          prev ? { ...prev, index: (prev.index + 1) % prev.photos.length } : null
        );
      } else if (e.key === 'ArrowLeft' && eventGallery.photos.length > 1) {
        setEventGallery((prev) =>
          prev
            ? {
                ...prev,
                index: (prev.index - 1 + prev.photos.length) % prev.photos.length,
              }
            : null
        );
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [eventGallery]);

  const { union, sliderImages, members, schools, students, events, transactions, meetings, monthlyFees, unionUsers } =
    data;

  const sortedMembers = useMemo(() => sortCommitteeMembers(members), [members]);

  // Financial aggregations
  const monthlyFeeIncome =
    transactions
      .filter((t) => t.txType === 'income' && t.category === 'monthly_fee')
      .reduce((s, t) => s + Number(t.amount || 0), 0) +
    monthlyFees
      .filter((f) => f.status === 'paid')
      .reduce((s, f) => s + Number(f.amount || 0), 0);

  const eventIncome = transactions
    .filter((t) => t.txType === 'income' && t.category === 'event')
    .reduce((s, t) => s + Number(t.amount || 0), 0);

  const eventExpense = transactions
    .filter((t) => t.txType === 'expense' && t.category === 'event')
    .reduce((s, t) => s + Number(t.amount || 0), 0);

  const donationIncome = transactions
    .filter((t) => t.txType === 'income' && t.category === 'donation')
    .reduce((s, t) => s + Number(t.amount || 0), 0);

  const otherIncome = transactions
    .filter((t) => t.txType === 'income' && t.category === 'other')
    .reduce((s, t) => s + Number(t.amount || 0), 0);

  const otherExpense = transactions
    .filter((t) => t.txType === 'expense' && t.category !== 'event')
    .reduce((s, t) => s + Number(t.amount || 0), 0);

  const totalIncome = monthlyFeeIncome + eventIncome + donationIncome + otherIncome;
  const totalExpense = eventExpense + otherExpense;
  const netBalance = totalIncome - totalExpense;

  const completedMeetingsCount = meetings.filter((m) => m.isCompleted).length;
  const completedEventsCount = events.filter((e) => e.isCompleted).length;

  const chartBars = [
    { label: 'মোট স্কুল', value: schools.length, color: '#0E9AA3' },
    { label: 'মোট শিক্ষার্থী', value: students.length, color: '#087A82' },
    { label: 'সম্পন্ন মিটিং', value: completedMeetingsCount, color: '#0284C7' },
    { label: 'সম্পন্ন ইভেন্ট', value: completedEventsCount, color: '#14B8A6' },
  ];
  const maxChartVal = Math.max(1, ...chartBars.map((b) => b.value));

  // Member Handlers
  const handleMemberPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setMemPhoto(await readFileAsResizedDataUrl(file, 500, 0.82));
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'ছবি নেওয়া যায়নি।');
    }
  };

  const handleCreateMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memDesignation.trim()) {
      onToast('error', 'অনুগ্রহ করে সদস্যের পদবী নির্বাচন করুন।');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch('/api/union/members', {
        method: 'POST',
        body: JSON.stringify({
          name: memName,
          designation: memDesignation.trim(),
          bloodGroup: memBlood,
          phone: memPhone,
          photoUrl: memPhoto,
        }),
      });
      setMemName('');
      setMemDesignation('');
      setMemCustomDesignation(false);
      setMemPhone('');
      setMemPhoto('');
      setShowMemberForm(false);
      onToast('success', 'নতুন সদস্য যুক্ত করা হয়েছে!');
      await fetchDashboard();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'সদস্য যুক্ত করা যায়নি।');
    } finally {
      setSubmitting(false);
    }
  };

  const startEditMember = (m: UnionMember) => {
    const isStandard = (COMMITTEE_DESIGNATION_ORDER as readonly string[]).includes(m.designation);
    setEditingMemberId(m.id);
    setEditMemberForm({
      name: m.name,
      designation: m.designation,
      bloodGroup: m.bloodGroup || 'O+',
      phone: m.phone,
      photoUrl: m.photoUrl || '',
      customDesignation: !isStandard,
    });
  };

  const handleSaveMemberEdit = async (e: React.FormEvent, id: string) => {
    e.preventDefault();
    if (!editMemberForm.name.trim() || !editMemberForm.designation.trim() || !editMemberForm.phone.trim()) {
      onToast('error', 'সদস্যের নাম, পদবী এবং মোবাইল নাম্বার দিন।');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch(`/api/union/members/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editMemberForm.name.trim(),
          designation: editMemberForm.designation.trim(),
          bloodGroup: editMemberForm.bloodGroup,
          phone: editMemberForm.phone.trim(),
          photoUrl: editMemberForm.photoUrl,
        }),
      });
      setEditingMemberId(null);
      onToast('success', 'সদস্যের তথ্য আপডেট হয়েছে!');
      await fetchDashboard();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'আপডেট করা যায়নি।');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteMember = async (id: string) => {
    try {
      await apiFetch(`/api/union/members/${id}`, { method: 'DELETE' });
      if (editingMemberId === id) {
        setEditingMemberId(null);
      }
      onToast('success', 'সদস্য মুছে ফেলা হয়েছে।');
      await fetchDashboard();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    }
  };

  // School & Student Handlers
  const handleCreateSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/api/union/schools', {
        method: 'POST',
        body: JSON.stringify({ schoolName, teacherOne, teacherTwo, address: schoolAddress }),
      });
      setSchoolName('');
      setTeacherOne('');
      setTeacherTwo('');
      setSchoolAddress('');
      setShowSchoolForm(false);
      onToast('success', 'নতুন স্কুল যুক্ত করা হয়েছে!');
      await fetchDashboard();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'স্কুল যুক্ত করা যায়নি।');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteSchool = async (id: string) => {
    if (deletingSchoolId) return;
    setDeletingSchoolId(id);
    try {
      await apiFetch(`/api/union/schools/${id}`, { method: 'DELETE' });
      if (selectedSchool?.id === id) setSelectedSchool(null);
      setData((prev) => {
        const next: UnionDashboardPayload = {
          ...prev,
          schools: prev.schools.filter((s) => s.id !== id),
          students: prev.students.filter((st) => st.schoolId !== id),
        };
        saveDashboardCache(user.id, user.unionId, next);
        return next;
      });
      onToast('success', 'স্কুল ও তার শিক্ষার্থী তালিকা মুছে ফেলা হয়েছে।');
      await fetchDashboard();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    } finally {
      setDeletingSchoolId(null);
    }
  };

  const handleStudentPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setStuPhoto(await readFileAsResizedDataUrl(file, 500, 0.82));
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'ছবি নেওয়া যায়নি।');
    }
    e.target.value = '';
  };

  const handleEditStudentPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const url = await readFileAsResizedDataUrl(file, 500, 0.82);
      setEditStudentForm((prev) => ({ ...prev, photoUrl: url }));
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'ছবি নেওয়া যায়নি।');
    }
    e.target.value = '';
  };

  const startEditStudent = (st: SchoolStudent) => {
    setShowStudentForm(false);
    setEditingStudentId(st.id);
    setEditStudentForm({
      schoolId: st.schoolId,
      name: st.name,
      className: st.className,
      guardianPhone: st.guardianPhone,
      photoUrl: st.photoUrl || '',
    });
  };

  const handleCreateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSchool) return;
    setSubmitting(true);
    try {
      await apiFetch('/api/union/students', {
        method: 'POST',
        body: JSON.stringify({
          schoolId: selectedSchool.id,
          name: stuName,
          className: stuClass,
          guardianPhone: stuPhone,
          photoUrl: stuPhoto,
        }),
      });
      setStuName('');
      setStuClass('');
      setStuPhone('');
      setStuPhoto('');
      setShowStudentForm(false);
      onToast('success', 'নতুন শিক্ষার্থী যুক্ত করা হয়েছে!');
      await fetchDashboard();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'শিক্ষার্থী যুক্ত করা যায়নি।');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveStudentEdit = async (e: React.FormEvent, id: string) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch(`/api/union/students/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          schoolId: editStudentForm.schoolId,
          name: editStudentForm.name,
          className: editStudentForm.className,
          guardianPhone: editStudentForm.guardianPhone,
          photoUrl: editStudentForm.photoUrl,
        }),
      });
      setEditingStudentId(null);
      onToast('success', 'শিক্ষার্থীর তথ্য ও ছবি আপডেট হয়েছে!');
      await fetchDashboard();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'আপডেট করা যায়নি।');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteStudent = async (id: string) => {
    try {
      await apiFetch(`/api/union/students/${id}`, { method: 'DELETE' });
      if (editingStudentId === id) {
        setEditingStudentId(null);
      }
      onToast('success', 'শিক্ষার্থী মুছে ফেলা হয়েছে।');
      await fetchDashboard();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    }
  };

  // Event Handlers
  const handleEventPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, 6);
    if (files.length === 0) return;
    try {
      const converted = await Promise.all(files.map((f) => readFileAsResizedDataUrl(f, 960, 0.8)));
      setEvPhotos((prev) => [...prev, ...converted].slice(0, 8));
    } catch {
      onToast('error', 'ছবি প্রসেস করা যায়নি।');
    }
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/api/union/events', {
        method: 'POST',
        body: JSON.stringify({
          title: evTitle,
          description: evDesc,
          eventDate: evDate,
          photos: evPhotos,
          isCompleted: true,
        }),
      });
      setEvTitle('');
      setEvDesc('');
      setEvPhotos([]);
      setShowEventForm(false);
      onToast('success', 'ইভেন্ট যুক্ত করা হয়েছে!');
      await fetchDashboard();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'ইভেন্ট যুক্ত করা যায়নি।');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteEvent = async (id: string) => {
    try {
      await apiFetch(`/api/union/events/${id}`, { method: 'DELETE' });
      onToast('success', 'ইভেন্ট মুছে ফেলা হয়েছে।');
      await fetchDashboard();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    }
  };

  // Transaction Handlers
  const handleSaveTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (editingTx) {
        const payload = {
          txType,
          category: txCategory,
          eventId: txCategory === 'event' ? txEventId || null : null,
          sourceOrPurpose: txSource,
          remarks: txRemarks,
          amount: Number(txAmount),
          txDate,
        };
        await apiFetch(`/api/union/transactions/${editingTx.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        onToast('success', 'হিসাব আপডেট হয়েছে!');
        setEditingTx(null);
        setTxSource('');
        setTxRemarks('');
        setTxAmount('');
      } else {
        const entries = [
          ...incomeRows
            .filter((r) => r.sourceOrPurpose.trim() && Number(r.amount) > 0)
            .map((r) => ({
              txType: 'income' as const,
              sourceOrPurpose: r.sourceOrPurpose.trim(),
              amount: Number(r.amount),
              remarks: r.remarks.trim(),
            })),
          ...expenseRows
            .filter((r) => r.sourceOrPurpose.trim() && Number(r.amount) > 0)
            .map((r) => ({
              txType: 'expense' as const,
              sourceOrPurpose: r.sourceOrPurpose.trim(),
              amount: Number(r.amount),
              remarks: r.remarks.trim(),
            })),
        ];

        if (entries.length === 0) {
          onToast('error', 'কমপক্ষে একটি আয় অথবা ব্যয়ের বিবরণ ও টাকার পরিমাণ লিখুন।');
          setSubmitting(false);
          return;
        }

        await apiFetch('/api/union/transactions/batch', {
          method: 'POST',
          body: JSON.stringify({
            category: txCategory,
            eventId: txCategory === 'event' ? txEventId || null : null,
            txDate,
            entries,
          }),
        });
        onToast('success', 'সমন্বিত আয়-ব্যয় হিসাব সফলভাবে সংরক্ষিত হয়েছে!');
        setIncomeRows([{ key: `inc-${Date.now()}`, sourceOrPurpose: '', amount: '', remarks: '' }]);
        setExpenseRows([{ key: `exp-${Date.now()}`, sourceOrPurpose: '', amount: '', remarks: '' }]);
      }
      await fetchDashboard();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'হিসাব সংরক্ষণ করা যায়নি।');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteTransaction = async (id: string) => {
    try {
      await apiFetch(`/api/union/transactions/${id}`, { method: 'DELETE' });
      onToast('success', 'হিসাব মুছে ফেলা হয়েছে।');
      await fetchDashboard();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    }
  };

  // Sub-admin toggle handler
  const handleToggleSubAdmin = async (targetUser: AppUser) => {
    const makeSubAdmin = targetUser.role !== 'sub_admin';
    try {
      await apiFetch(`/api/union/users/${targetUser.id}/sub-admin`, {
        method: 'PATCH',
        body: JSON.stringify({ makeSubAdmin }),
      });
      onToast(
        'success',
        makeSubAdmin
          ? `${targetUser.name}-কে সাব-এডমিন এক্সেস দেওয়া হয়েছে।`
          : `${targetUser.name}-এর সাব-এডমিন এক্সেস সরানো হয়েছে।`
      );
      await fetchDashboard();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'রোল পরিবর্তন করা যায়নি।');
    }
  };

  const navItems: Array<{ id: BottomTab; label: string; icon: React.ReactNode }> = [
    { id: 'home', label: 'হোম', icon: <Home className="w-5 h-5" /> },
    { id: 'members', label: 'সদস্য', icon: <Users className="w-5 h-5" /> },
    { id: 'schools', label: 'স্কুল', icon: <School className="w-5 h-5" /> },
    { id: 'events', label: 'ইভেন্ট', icon: <CalendarDays className="w-5 h-5" /> },
    { id: 'finance', label: 'অর্থনৈতিক', icon: <Wallet className="w-5 h-5" /> },
    ...(canEdit ? [{ id: 'admin' as BottomTab, label: 'এডমিন', icon: <Shield className="w-5 h-5" /> }] : []),
  ];

  const currentSlide = sliderImages[slideIdx % Math.max(1, sliderImages.length)];

  return (
    <div className="min-h-screen bg-[#DDF0F2] dark:bg-[#081215] text-[#0D2329] dark:text-[#EDF7F7] pb-24">
      {/* Sticky Compact Top Header */}
      <header className="sticky top-0 z-30 h-14 bg-gradient-to-r from-[#087A82] via-[#0D919A] to-[#13B4BC] text-white border-b border-white/15 px-3 sm:px-6 shadow-md shadow-teal-900/15">
        <div className="max-w-6xl mx-auto h-full flex items-center justify-between gap-4">
          {/* Left: Union Logo + Union Name */}
          <div className="flex items-center gap-2.5 min-w-0">
            <LogoBadge src={union.logoUrl} alt={union.name} sizeClass="w-9 h-9" />
            <h1 className="text-sm sm:text-base font-bold truncate text-white drop-shadow-xs">
              {union.name}
            </h1>
          </div>

          {/* Right: Install App (when not installed) + Theme Toggle + 3-Dot Menu */}
          <div className="flex items-center gap-1.5 shrink-0">
            <PWAInstallActionButton variant="header" onToast={onToast} />

            <button
              type="button"
              onClick={onToggleTheme}
              className="min-h-[40px] min-w-[40px] rounded-full border border-white/25 bg-white/15 flex items-center justify-center text-white hover:bg-white/25 transition-colors cursor-pointer"
              aria-label="থিম পরিবর্তন করুন"
              title={theme === 'light' ? 'ডার্ক মোড' : 'লাইট মোড'}
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="min-h-[40px] min-w-[40px] rounded-full border border-white/25 bg-white/15 flex items-center justify-center text-white hover:bg-white/25 transition-colors cursor-pointer"
              aria-label="অতিরিক্ত মেনু"
            >
              <MoreVertical className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="max-w-6xl mx-auto px-3.5 sm:px-6 pt-4 sm:pt-6">
          {/* ==============================================================
              1. HOME TAB
             ============================================================== */}
          {activeTab === 'home' && !hasLoadedOnce && (
            <UnionDashboardSkeleton />
          )}
          {activeTab === 'home' && hasLoadedOnce && (
            <motion.div
              key="tab-home"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-6"
            >
              {/* Global 2-Second Auto-Advancing Thumbnail Image Slider */}
              {sliderImages.length > 0 && currentSlide && (
                <div className="relative w-full h-44 sm:h-64 lg:h-72 rounded-3xl overflow-hidden border border-teal-100/80 dark:border-slate-800 shadow-sm bg-teal-950/20 dark:bg-[#121D22]">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={currentSlide.id}
                      initial={{ opacity: 0, scale: 1.03 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.45, ease: 'easeOut' }}
                      className="absolute inset-0"
                    >
                      <SafeImage
                        src={currentSlide.imageUrl}
                        alt={currentSlide.caption || 'বাগীশিক কার্যক্রম'}
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#053D42]/85 via-black/20 to-transparent" />
                      {currentSlide.caption && (
                        <div className="absolute bottom-3 left-4 right-4 flex items-end justify-between gap-4">
                          <p className="text-white text-xs sm:text-base font-semibold line-clamp-2">
                            {currentSlide.caption}
                          </p>
                          <div className="flex items-center gap-1.5 shrink-0 pb-1">
                            {sliderImages.map((s, idx) => (
                              <span
                                key={s.id}
                                className={`h-1.5 rounded-full transition-all ${
                                  idx === slideIdx % sliderImages.length
                                    ? 'w-5 bg-[#29DDE6]'
                                    : 'w-1.5 bg-white/50'
                                }`}
                              />
                            ))}
                          </div>
                        </div>
                      )}
                    </motion.div>
                  </AnimatePresence>
                </div>
              )}

              {/* Four Side-by-Side Logo Action Buttons (Logo + Name below only) */}
              <div className="grid grid-cols-4 gap-1.5 sm:gap-4 py-1">
                {[
                  {
                    key: 'attendanceReport' as const,
                    title: 'অ্যাটেনডেন্স রিপোর্ট',
                    icon: null as string | null,
                    badgeVariant: 'attendance' as const,
                  },
                  {
                    key: 'fees' as const,
                    title: 'মাসিক ফি',
                    icon: HOME_FEATURE_ICONS.monthlyFee,
                    badgeVariant: 'image' as const,
                  },
                  {
                    key: 'meetings' as const,
                    title: 'দ্বিমাসিক সভা সিডিউল',
                    icon: HOME_FEATURE_ICONS.schedule,
                    badgeVariant: 'image' as const,
                  },
                  {
                    key: 'trainers' as const,
                    title: 'প্রশিক্ষক',
                    icon: null as string | null,
                    badgeVariant: 'trainers' as const,
                  },
                ].map((btn) => (
                  <motion.button
                    key={btn.key}
                    type="button"
                    whileHover={{ y: -2 }}
                    whileTap={{ scale: 0.94 }}
                    onClick={() => {
                      if (btn.key === 'attendanceReport') {
                        setShowAttendanceReport(true);
                      } else {
                        setHomeFeatureModal(btn.key);
                      }
                    }}
                    className="group flex flex-col items-center justify-start gap-2 py-1 px-0.5 sm:px-1 text-center cursor-pointer focus:outline-none"
                  >
                    <span className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl p-1 bg-white dark:bg-[#132227] border border-teal-200/80 dark:border-teal-800/70 shadow-[0_8px_20px_rgba(8,122,130,0.15)] group-hover:shadow-[0_12px_24px_rgba(14,154,163,0.26)] group-hover:border-[#13B4BC] transition-all flex items-center justify-center shrink-0">
                      {btn.icon ? (
                        <SafeImage
                          src={btn.icon}
                          alt={btn.title}
                          className="w-full h-full rounded-xl object-cover"
                        />
                      ) : btn.badgeVariant === 'attendance' ? (
                        <span className="w-full h-full rounded-xl bg-gradient-to-br from-indigo-600 via-[#4F46E5] to-[#0E9AA3] text-white flex items-center justify-center shadow-inner">
                          <CalendarCheck className="w-7 h-7 sm:w-8 sm:h-8" />
                        </span>
                      ) : (
                        <span className="w-full h-full rounded-xl bg-gradient-to-br from-[#087A82] via-[#0E9AA3] to-[#17BFC8] text-white flex items-center justify-center shadow-inner">
                          <Award className="w-7 h-7 sm:w-8 sm:h-8" />
                        </span>
                      )}
                    </span>
                    <span className="text-[11px] sm:text-xs font-bold text-[#085E65] dark:text-teal-100 leading-tight group-hover:text-[#0E9AA3] dark:group-hover:text-teal-300 transition-colors">
                      {btn.title}
                    </span>
                  </motion.button>
                ))}
              </div>

              {/* Union Summary Chart + Financial Card Desktop Split */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                {/* Summary Chart Card */}
                <section className="lg:col-span-6 rounded-3xl bg-gradient-to-br from-[#CBEBF0] via-[#BCE4EA] to-[#ACE0E7] dark:from-[#10242B] dark:via-[#122B33] dark:to-[#15343E] border border-[#72C8D4] dark:border-teal-700/70 overflow-hidden flex flex-col justify-between shadow-[0_12px_32px_rgba(8,122,130,0.14)]">
                  <div className="bg-gradient-to-r from-[#087A82] via-[#0E9AA3] to-[#14B5BE] text-white px-5 py-3.5">
                    <h2 className="text-base font-bold text-white">
                      ইউনিয়ন কার্যক্রম পরিসংখ্যান
                    </h2>
                    <p className="text-xs text-cyan-100/90">
                      স্কুল, শিক্ষার্থী, সম্পন্ন মিটিং ও ইভেন্ট সংখ্যা
                    </p>
                  </div>

                  <div className="p-5 flex-1 flex flex-col justify-between">
                    {/* Visual Column Chart */}
                    <div className="grid grid-cols-4 gap-3 items-end h-44 pt-4 pb-2 border-b border-[#79CBD6] dark:border-teal-800/70">
                      {chartBars.map((bar) => {
                        const heightPct = Math.max(12, Math.round((bar.value / maxChartVal) * 100));
                        return (
                          <div key={bar.label} className="flex flex-col items-center justify-end h-full gap-2">
                            <span className="text-sm sm:text-base font-bold font-mono tabular-nums text-[#063237] dark:text-slate-100">
                              {bar.value}
                            </span>
                            <div className="w-full max-w-[46px] h-28 bg-[#9CD3DC]/75 dark:bg-[#0D1E24] rounded-xl flex items-end overflow-hidden p-1 shadow-inner">
                              <motion.div
                                initial={{ scaleY: 0 }}
                                animate={{ scaleY: 1 }}
                                transition={{ duration: 0.45, ease: 'easeOut' }}
                                style={{
                                  height: `${heightPct}%`,
                                  backgroundColor: bar.color,
                                  transformOrigin: 'bottom',
                                }}
                                className="w-full rounded-lg"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <div className="grid grid-cols-4 gap-2 pt-3 text-center">
                      {chartBars.map((bar) => (
                        <span
                          key={bar.label}
                          className="text-[11px] sm:text-xs font-semibold text-[#0B464D] dark:text-teal-200 leading-tight"
                        >
                          {bar.label}
                        </span>
                      ))}
                    </div>
                  </div>
                </section>

                {/* Financial Summary Card (হিসাব কার্ড) */}
                <section className="lg:col-span-6 rounded-3xl bg-gradient-to-br from-[#CBEBF0] via-[#BCE4EA] to-[#ACE0E7] dark:from-[#10242B] dark:via-[#122B33] dark:to-[#15343E] border border-[#72C8D4] dark:border-teal-700/70 overflow-hidden flex flex-col justify-between shadow-[0_12px_32px_rgba(8,122,130,0.14)]">
                  <div className="bg-gradient-to-r from-[#087A82] via-[#0E9AA3] to-[#14B5BE] text-white px-5 py-3.5">
                    <h2 className="text-base font-bold text-white">
                      ইউনিয়ন হিসাব কার্ড
                    </h2>
                    <p className="text-xs text-cyan-100/90">
                      মাসিক ফি, ইভেন্ট ও অনুদান ভিত্তিক সংক্ষিপ্ত হিসাব
                    </p>
                  </div>

                  <div className="p-5 space-y-4 flex-1 flex flex-col justify-between">
                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-2xl bg-[#EBF9FA]/85 dark:bg-[#0D1E24]/85 border border-[#7ACCD7] dark:border-teal-800/60 p-3.5 min-w-0 overflow-hidden shadow-xs">
                        <p className="text-xs font-semibold text-[#0B464D] dark:text-teal-200 truncate">সদস্যদের মাসিক ফি</p>
                        <p className="text-[clamp(0.95rem,3.6vw,1.125rem)] font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1 break-all leading-tight">
                          {formatBdt(monthlyFeeIncome)}
                        </p>
                      </div>
                      <div className="rounded-2xl bg-[#EBF9FA]/85 dark:bg-[#0D1E24]/85 border border-[#7ACCD7] dark:border-teal-800/60 p-3.5 min-w-0 overflow-hidden shadow-xs">
                        <p className="text-xs font-semibold text-[#0B464D] dark:text-teal-200 truncate">ইভেন্ট থেকে আয়</p>
                        <p className="text-[clamp(0.95rem,3.6vw,1.125rem)] font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1 break-all leading-tight">
                          {formatBdt(eventIncome)}
                        </p>
                      </div>
                      <div className="rounded-2xl bg-[#EBF9FA]/85 dark:bg-[#0D1E24]/85 border border-[#7ACCD7] dark:border-teal-800/60 p-3.5 min-w-0 overflow-hidden shadow-xs">
                        <p className="text-xs font-semibold text-[#0B464D] dark:text-teal-200 truncate">ইভেন্ট থেকে ব্যয়</p>
                        <p className="text-[clamp(0.95rem,3.6vw,1.125rem)] font-bold font-mono tabular-nums text-red-700 dark:text-red-400 mt-1 break-all leading-tight">
                          {formatBdt(eventExpense)}
                        </p>
                      </div>
                      <div className="rounded-2xl bg-[#EBF9FA]/85 dark:bg-[#0D1E24]/85 border border-[#7ACCD7] dark:border-teal-800/60 p-3.5 min-w-0 overflow-hidden shadow-xs">
                        <p className="text-xs font-semibold text-[#0B464D] dark:text-teal-200 truncate">অনুদান থেকে আয়</p>
                        <p className="text-[clamp(0.95rem,3.6vw,1.125rem)] font-bold font-mono tabular-nums text-[#087A82] dark:text-teal-400 mt-1 break-all leading-tight">
                          {formatBdt(donationIncome)}
                        </p>
                      </div>
                    </div>

                    {/* Total Income / Expense / Balance Strip */}
                    <div className="rounded-2xl bg-gradient-to-r from-[#087A82] via-[#0E9AA3] to-[#17BFC8] text-white p-3.5 sm:p-4 grid grid-cols-3 gap-1.5 sm:gap-2 text-center shadow-md shadow-teal-800/20">
                      <div className="min-w-0 overflow-hidden px-0.5">
                        <p className="text-[11px] text-cyan-50/90 truncate">মোট আয়</p>
                        <p className="text-[clamp(0.78rem,3.1vw,1rem)] font-bold font-mono tabular-nums mt-0.5 break-all leading-tight">
                          {formatBdt(totalIncome)}
                        </p>
                      </div>
                      <div className="border-x border-white/20 min-w-0 overflow-hidden px-1">
                        <p className="text-[11px] text-cyan-50/90 truncate">মোট ব্যয়</p>
                        <p className="text-[clamp(0.78rem,3.1vw,1rem)] font-bold font-mono tabular-nums mt-0.5 break-all leading-tight">
                          {formatBdt(totalExpense)}
                        </p>
                      </div>
                      <div className="min-w-0 overflow-hidden px-0.5">
                        <p className="text-[11px] text-cyan-50/90 truncate">মোট উদ্বৃত্ত</p>
                        <p className="text-[clamp(0.78rem,3.1vw,1rem)] font-bold font-mono tabular-nums mt-0.5 break-all leading-tight">
                          {formatBdt(netBalance)}
                        </p>
                      </div>
                    </div>
                  </div>
                </section>
              </div>
            </motion.div>
          )}

          {/* ==============================================================
              2. MEMBERS TAB (সদস্য)
             ============================================================== */}
          {activeTab === 'members' && (
            <motion.div
              key="tab-members"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-5"
            >
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                    ইউনিয়ন কমিটির সদস্য তালিকা
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    মোট সদস্য: {members.length} জন
                  </p>
                </div>

                {canEdit && (
                  <button
                    type="button"
                    onClick={() => setShowMemberForm((v) => !v)}
                    className="min-h-[44px] px-5 py-2 rounded-full bg-gradient-to-r from-[#087A82] via-[#0E9AA3] to-[#17BFC8] text-white text-sm font-semibold inline-flex items-center gap-2 shadow-md shadow-teal-600/20 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>{members.length === 0 ? 'সদস্য যুক্ত করুন' : 'নতুন সদস্য যুক্ত করুন'}</span>
                  </button>
                )}
              </div>

              {canEdit && showMemberForm && (
                <form
                  onSubmit={handleCreateMember}
                  className="bg-gradient-to-br from-[#CFEFF3] via-[#C0E7ED] to-[#B0DFE6] dark:from-[#10242B] dark:via-[#132B33] dark:to-[#16343E] rounded-3xl border border-[#72C8D4] dark:border-teal-800/70 p-5 space-y-4 shadow-[0_10px_28px_rgba(8,122,130,0.12)]"
                >
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">নতুন সদস্যের তথ্য দিন</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <input
                      type="text"
                      value={memName}
                      onChange={(e) => setMemName(e.target.value)}
                      placeholder="সদস্যের নাম"
                      required
                      className="min-h-[44px] px-4 py-2 rounded-2xl border border-teal-100/80 dark:border-slate-700/80 bg-[#F3F6F7] dark:bg-[#19262C] text-sm focus:outline-none focus:ring-2 focus:ring-[#13B4BC]/40"
                    />
                    <div className="space-y-2">
                      <select
                        value={memCustomDesignation ? '__custom__' : memDesignation}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === '__custom__') {
                            setMemCustomDesignation(true);
                            setMemDesignation('');
                          } else {
                            setMemCustomDesignation(false);
                            setMemDesignation(val);
                          }
                        }}
                        required={!memCustomDesignation}
                        className="w-full min-h-[44px] px-4 py-2 rounded-2xl border border-teal-100/80 dark:border-slate-700/80 bg-[#F3F6F7] dark:bg-[#19262C] text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#13B4BC]/40"
                      >
                        <option value="">পদবী নির্বাচন করুন (সিরিয়াল অনুযায়ী)</option>
                        {COMMITTEE_DESIGNATION_ORDER.map((title, idx) => (
                          <option key={title} value={title}>
                            {toBengaliDigits(idx + 1)}. {title}
                          </option>
                        ))}
                        <option value="__custom__">+ অন্যান্য পদবী (নিজে লিখুন)</option>
                      </select>
                      {memCustomDesignation && (
                        <input
                          type="text"
                          value={memDesignation}
                          onChange={(e) => setMemDesignation(e.target.value)}
                          placeholder="অন্যান্য পদবী লিখুন"
                          required
                          className="w-full min-h-[44px] px-4 py-2 rounded-2xl border border-teal-100/80 dark:border-slate-700/80 bg-[#F3F6F7] dark:bg-[#19262C] text-sm focus:outline-none focus:ring-2 focus:ring-[#13B4BC]/40"
                        />
                      )}
                    </div>
                    <input
                      type="tel"
                      value={memPhone}
                      onChange={(e) => setMemPhone(e.target.value)}
                      placeholder="মোবাইল নাম্বার"
                      required
                      className="min-h-[44px] px-4 py-2 rounded-2xl border border-teal-100/80 dark:border-slate-700/80 bg-[#F3F6F7] dark:bg-[#19262C] text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#13B4BC]/40"
                    />
                    <select
                      value={memBlood}
                      onChange={(e) => setMemBlood(e.target.value)}
                      className="min-h-[44px] px-4 py-2 rounded-2xl border border-teal-100/80 dark:border-slate-700/80 bg-[#F3F6F7] dark:bg-[#19262C] text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-[#13B4BC]/40"
                    >
                      {['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'].map((bg) => (
                        <option key={bg} value={bg}>
                          রক্তের গ্রুপ: {bg}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-4 flex-wrap">
                    <label className="min-h-[44px] px-4 py-2 rounded-2xl border border-dashed border-teal-300 dark:border-slate-700 bg-[#F4FAFA] dark:bg-[#19262C] flex items-center gap-2 cursor-pointer text-sm">
                      <Upload className="w-4 h-4 text-[#0E9AA3] dark:text-teal-400" />
                      <span>{memPhoto ? 'ছবি নির্বাচিত হয়েছে' : 'সদস্যের ছবি আপলোড'}</span>
                      <input type="file" accept="image/*" onChange={handleMemberPhoto} className="hidden" />
                    </label>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="min-h-[44px] px-6 py-2 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
                    >
                      {submitting ? 'সাবমিট হচ্ছে...' : 'সদস্য সংরক্ষণ করুন'}
                    </button>
                  </div>
                </form>
              )}

              {sortedMembers.length === 0 ? (
                <div className="rounded-3xl border border-[#72C8D4] dark:border-teal-800/70 bg-gradient-to-br from-[#CBEBF0] to-[#B5E2E9] dark:from-[#10242B] dark:to-[#15343E] p-10 text-center text-sm font-medium text-[#0B464D] dark:text-teal-200">
                  এখনো কোনো কমিটির সদস্য যুক্ত করা হয়নি।
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {sortedMembers.map((m) => (
                    <div
                      key={m.id}
                      className={`relative overflow-hidden bg-gradient-to-br from-[#CFEFF3] via-[#BDE5EB] to-[#AADCE4] dark:from-[#10242B] dark:via-[#132B33] dark:to-[#16343E] rounded-3xl border border-[#72C8D4] dark:border-teal-800/70 p-4 pl-5 shadow-[0_8px_22px_rgba(8,122,130,0.12)] hover:shadow-[0_12px_28px_rgba(8,122,130,0.18)] transition-all ${
                        editingMemberId === m.id ? 'md:col-span-2' : 'flex items-center justify-between gap-3.5'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-0 bottom-0 w-1.5 bg-gradient-to-b from-[#087A82] via-[#0E9AA3] to-[#17BFC8]"
                      />
                      {editingMemberId === m.id ? (
                        <form onSubmit={(e) => handleSaveMemberEdit(e, m.id)} className="space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-bold text-[#087A82] dark:text-teal-300">
                              সদস্যের তথ্য এডিট করুন
                            </p>
                            <button
                              type="button"
                              onClick={() => setEditingMemberId(null)}
                              className="text-xs text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                              <span>বাতিল</span>
                            </button>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <input
                              type="text"
                              value={editMemberForm.name}
                              onChange={(e) =>
                                setEditMemberForm((prev) => ({ ...prev, name: e.target.value }))
                              }
                              placeholder="সদস্যের নাম"
                              required
                              className="min-h-[42px] px-3.5 py-2 rounded-2xl border border-teal-100/80 dark:border-slate-700/80 bg-[#F3F6F7] dark:bg-[#19262C] text-sm"
                            />
                            <div className="space-y-2">
                              <select
                                value={
                                  editMemberForm.customDesignation
                                    ? '__custom__'
                                    : editMemberForm.designation
                                }
                                onChange={(e) => {
                                  const val = e.target.value;
                                  if (val === '__custom__') {
                                    setEditMemberForm((prev) => ({
                                      ...prev,
                                      customDesignation: true,
                                      designation: '',
                                    }));
                                  } else {
                                    setEditMemberForm((prev) => ({
                                      ...prev,
                                      customDesignation: false,
                                      designation: val,
                                    }));
                                  }
                                }}
                                required={!editMemberForm.customDesignation}
                                className="w-full min-h-[42px] px-3.5 py-2 rounded-2xl border border-teal-100/80 dark:border-slate-700/80 bg-[#F3F6F7] dark:bg-[#19262C] text-sm"
                              >
                                <option value="">পদবী নির্বাচন করুন</option>
                                {COMMITTEE_DESIGNATION_ORDER.map((title, rankIdx) => (
                                  <option key={title} value={title}>
                                    {toBengaliDigits(rankIdx + 1)}. {title}
                                  </option>
                                ))}
                                <option value="__custom__">+ অন্যান্য পদবী (নিজে লিখুন)</option>
                              </select>
                              {editMemberForm.customDesignation && (
                                <input
                                  type="text"
                                  value={editMemberForm.designation}
                                  onChange={(e) =>
                                    setEditMemberForm((prev) => ({
                                      ...prev,
                                      designation: e.target.value,
                                    }))
                                  }
                                  placeholder="অন্যান্য পদবী লিখুন"
                                  required
                                  className="w-full min-h-[42px] px-3.5 py-2 rounded-2xl border border-teal-100/80 dark:border-slate-700/80 bg-[#F3F6F7] dark:bg-[#19262C] text-sm"
                                />
                              )}
                            </div>
                            <input
                              type="tel"
                              value={editMemberForm.phone}
                              onChange={(e) =>
                                setEditMemberForm((prev) => ({ ...prev, phone: e.target.value }))
                              }
                              placeholder="মোবাইল নাম্বার"
                              required
                              className="min-h-[42px] px-3.5 py-2 rounded-2xl border border-teal-100/80 dark:border-slate-700/80 bg-[#F3F6F7] dark:bg-[#19262C] text-sm font-mono"
                            />
                            <select
                              value={editMemberForm.bloodGroup}
                              onChange={(e) =>
                                setEditMemberForm((prev) => ({
                                  ...prev,
                                  bloodGroup: e.target.value,
                                }))
                              }
                              className="min-h-[42px] px-3.5 py-2 rounded-2xl border border-teal-100/80 dark:border-slate-700/80 bg-[#F3F6F7] dark:bg-[#19262C] text-sm font-semibold"
                            >
                              {['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'].map((bg) => (
                                <option key={bg} value={bg}>
                                  রক্তের গ্রুপ: {bg}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="flex items-center justify-between gap-3 flex-wrap">
                            <div className="flex items-center gap-2">
                              <label className="min-h-[40px] px-3.5 py-1.5 rounded-2xl border border-dashed border-teal-400 dark:border-slate-700 bg-[#F4FAFA] dark:bg-[#19262C] flex items-center gap-2 cursor-pointer text-xs font-semibold">
                                <Upload className="w-3.5 h-3.5 text-[#0E9AA3]" />
                                <span>{editMemberForm.photoUrl ? 'ছবি পরিবর্তন' : 'ছবি আপলোড'}</span>
                                <input
                                  type="file"
                                  accept="image/*"
                                  className="hidden"
                                  onChange={async (e) => {
                                    const file = e.target.files?.[0];
                                    if (!file) return;
                                    try {
                                      const url = await readFileAsResizedDataUrl(file, 500, 0.82);
                                      setEditMemberForm((prev) => ({ ...prev, photoUrl: url }));
                                    } catch (err: unknown) {
                                      onToast(
                                        'error',
                                        err instanceof Error ? err.message : 'ছবি নেওয়া যায়নি।'
                                      );
                                    }
                                    e.target.value = '';
                                  }}
                                />
                              </label>
                              {editMemberForm.photoUrl && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditMemberForm((prev) => ({ ...prev, photoUrl: '' }))
                                  }
                                  className="min-h-[40px] px-3 rounded-2xl border border-rose-200 bg-white/80 text-xs font-semibold text-rose-600 cursor-pointer"
                                >
                                  ছবি সরান
                                </button>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingMemberId(null)}
                                className="min-h-[40px] px-4 rounded-full border border-teal-200 dark:border-slate-700 bg-white/80 dark:bg-[#19262C] text-xs font-semibold cursor-pointer"
                              >
                                বাতিল
                              </button>
                              <button
                                type="submit"
                                disabled={submitting}
                                className="min-h-[40px] px-5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                              >
                                {submitting ? 'আপডেট হচ্ছে...' : 'তথ্য আপডেট করুন'}
                              </button>
                            </div>
                          </div>
                        </form>
                      ) : (
                        <>
                          {/* Left: Photo + Middle Info */}
                          <div className="flex items-center gap-3.5 min-w-0 flex-1">
                            <div className="p-[2.5px] rounded-2xl bg-gradient-to-br from-[#087A82] via-[#0E9AA3] to-[#17BFC8] shadow-md shadow-teal-600/15 shrink-0">
                              <SafeImage
                                src={m.photoUrl}
                                alt={m.name}
                                fallbackLabel={m.name.slice(0, 2)}
                                className="w-16 h-16 sm:w-20 sm:h-20 rounded-[14px] object-cover bg-white dark:bg-[#121D22]"
                              />
                            </div>
                            <div className="min-w-0 space-y-1">
                              <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
                                {m.name}
                              </h3>
                              <p className="inline-block px-2.5 py-0.5 rounded-lg bg-teal-500/12 dark:bg-teal-400/15 text-xs font-bold text-[#087A82] dark:text-teal-300 truncate max-w-full">
                                {m.designation}
                              </p>
                              <div>
                                <a
                                  href={`tel:${m.phone}`}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/90 dark:bg-[#19262C] border border-teal-100 dark:border-slate-700/80 text-xs font-mono font-semibold tabular-nums text-[#0A7D86] dark:text-teal-300 hover:bg-teal-50 transition-colors"
                                >
                                  <Phone className="w-3 h-3" />
                                  <span>{m.phone}</span>
                                </a>
                              </div>
                            </div>
                          </div>

                          {/* Far Right: Blood Group + Admin Edit & Delete */}
                          <div className="flex flex-col items-end gap-2 shrink-0">
                            <div className="px-3 py-1.5 rounded-xl bg-gradient-to-br from-rose-500 to-red-600 text-white font-bold text-sm font-mono shadow-sm shadow-rose-500/25">
                              {m.bloodGroup}
                            </div>
                            {canEdit && (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => startEditMember(m)}
                                  className="min-h-[34px] min-w-[34px] rounded-xl bg-white/85 dark:bg-[#19262C] border border-teal-200/80 dark:border-slate-700 text-[#087A82] dark:text-teal-300 hover:bg-teal-50 flex items-center justify-center cursor-pointer"
                                  aria-label="সদস্য এডিট করুন"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteMember(m.id)}
                                  className="min-h-[34px] min-w-[34px] rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200/70 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 hover:bg-rose-100 flex items-center justify-center cursor-pointer"
                                  aria-label="সদস্য ডিলিট করুন"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          )}

          {/* ==============================================================
              3. SCHOOLS & STUDENTS TAB (স্কুল)
             ============================================================== */}
          {activeTab === 'schools' && (
            <motion.div
              key="tab-schools"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-5"
            >
              {!selectedSchool ? (
                <motion.div
                  key="school-list-view"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                  className="space-y-5"
                >
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div>
                      <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                        ইউনিয়নের গীতা শিক্ষা স্কুলসমূহ
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        মোট স্কুল: {schools.length}টি · মোট শিক্ষার্থী: {students.length} জন
                      </p>
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => setShowSchoolForm((v) => !v)}
                        className="min-h-[44px] px-5 py-2 rounded-full bg-gradient-to-r from-[#087A82] via-[#0E9AA3] to-[#17BFC8] text-white text-sm font-semibold inline-flex items-center gap-2 shadow-md shadow-teal-600/20 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>নতুন স্কুল যুক্ত করুন</span>
                      </button>
                    )}
                  </div>

                  {canEdit && showSchoolForm && (
                    <form
                      onSubmit={handleCreateSchool}
                      className="bg-gradient-to-br from-[#CFEFF3] via-[#C0E7ED] to-[#B0DFE6] dark:from-[#10242B] dark:via-[#132B33] dark:to-[#16343E] rounded-3xl border border-[#72C8D4] dark:border-teal-800/70 p-5 space-y-3.5 shadow-[0_10px_28px_rgba(8,122,130,0.12)]"
                    >
                      <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">নতুন স্কুল এন্ট্রি করুন</h3>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <input
                          type="text"
                          value={schoolName}
                          onChange={(e) => setSchoolName(e.target.value)}
                          placeholder="স্কুলের নাম"
                          required
                          className="min-h-[44px] px-4 py-2 rounded-2xl border border-teal-100/80 dark:border-slate-700/80 bg-[#F3F6F7] dark:bg-[#19262C] text-sm focus:outline-none focus:ring-2 focus:ring-[#13B4BC]/40"
                        />
                        <input
                          type="text"
                          value={schoolAddress}
                          onChange={(e) => setSchoolAddress(e.target.value)}
                          placeholder="ঠিকানা (ঐচ্ছিক)"
                          className="min-h-[44px] px-4 py-2 rounded-2xl border border-teal-100/80 dark:border-slate-700/80 bg-[#F3F6F7] dark:bg-[#19262C] text-sm focus:outline-none focus:ring-2 focus:ring-[#13B4BC]/40"
                        />
                        <input
                          type="text"
                          value={teacherOne}
                          onChange={(e) => setTeacherOne(e.target.value)}
                          placeholder="শিক্ষক ১-এর নাম"
                          required
                          className="min-h-[44px] px-4 py-2 rounded-2xl border border-teal-100/80 dark:border-slate-700/80 bg-[#F3F6F7] dark:bg-[#19262C] text-sm focus:outline-none focus:ring-2 focus:ring-[#13B4BC]/40"
                        />
                        <input
                          type="text"
                          value={teacherTwo}
                          onChange={(e) => setTeacherTwo(e.target.value)}
                          placeholder="শিক্ষক ২-এর নাম (ঐচ্ছিক)"
                          className="min-h-[44px] px-4 py-2 rounded-2xl border border-teal-100/80 dark:border-slate-700/80 bg-[#F3F6F7] dark:bg-[#19262C] text-sm focus:outline-none focus:ring-2 focus:ring-[#13B4BC]/40"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={submitting}
                        className="min-h-[44px] px-6 py-2 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
                      >
                        {submitting ? 'যুক্ত হচ্ছে...' : 'স্কুল সংরক্ষণ করুন'}
                      </button>
                    </form>
                  )}

                  {schools.length === 0 ? (
                    <div className="rounded-3xl border border-[#72C8D4] dark:border-teal-800/70 bg-gradient-to-br from-[#CBEBF0] to-[#B5E2E9] dark:from-[#10242B] dark:to-[#15343E] p-10 text-center text-sm font-medium text-[#0B464D] dark:text-teal-200">
                      এখনো কোনো স্কুল যুক্ত করা হয়নি।
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {schools.map((sc) => {
                        const count = students.filter((st) => st.schoolId === sc.id).length;
                        return (
                          <div
                            key={sc.id}
                            className="relative overflow-hidden bg-gradient-to-br from-[#CFEFF3] via-[#BDE5EB] to-[#AADCE4] dark:from-[#10242B] dark:via-[#132B33] dark:to-[#16343E] rounded-3xl border border-[#72C8D4] dark:border-teal-800/70 p-5 pt-6 flex items-center justify-between gap-3 hover:border-[#087A82] shadow-[0_8px_22px_rgba(8,122,130,0.12)] hover:shadow-[0_12px_28px_rgba(8,122,130,0.18)] transition-all"
                          >
                            <span
                              aria-hidden="true"
                              className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-[#087A82] via-[#0E9AA3] to-[#17BFC8]"
                            />
                            <button
                              type="button"
                              onClick={() => setSelectedSchool(sc)}
                              className="flex items-start gap-3.5 text-left flex-1 min-w-0 cursor-pointer"
                            >
                              <div className="w-13 h-13 rounded-2xl bg-gradient-to-br from-[#087A82] via-[#0E9AA3] to-[#17BFC8] text-white flex items-center justify-center shrink-0 shadow-md shadow-teal-600/20">
                                <GraduationCap className="w-6 h-6" />
                              </div>
                              <div className="min-w-0 space-y-1.5">
                                <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
                                  {sc.schoolName}
                                </h3>
                                <p className="text-xs text-slate-600 dark:text-slate-300">
                                  শিক্ষক: <span className="font-semibold text-slate-800 dark:text-slate-100">{sc.teacherOne}{sc.teacherTwo ? `, ${sc.teacherTwo}` : ''}</span>
                                </p>
                                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-500/12 dark:bg-teal-400/15 border border-teal-200/70 dark:border-teal-800/60 text-xs font-bold text-[#087A82] dark:text-teal-300 tabular-nums">
                                  <Users className="w-3.5 h-3.5" />
                                  <span>শিক্ষার্থী সংখ্যা: {count} জন</span>
                                </div>
                              </div>
                            </button>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {canEdit && (
                                <button
                                  type="button"
                                  disabled={deletingSchoolId === sc.id}
                                  onClick={() => handleDeleteSchool(sc.id)}
                                  className="min-h-[38px] min-w-[38px] rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200/70 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 hover:bg-rose-100 disabled:opacity-50 flex items-center justify-center cursor-pointer"
                                  aria-label="স্কুল ডিলিট"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setSelectedSchool(sc)}
                                className="min-h-[38px] min-w-[38px] rounded-xl bg-gradient-to-br from-[#087A82] to-[#17BFC8] text-white flex items-center justify-center shadow-sm cursor-pointer"
                                aria-label="শিক্ষার্থী দেখুন"
                              >
                                <ChevronRight className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </motion.div>
              ) : (
                /* STUDENT INFORMATION PAGE FOR SELECTED SCHOOL */
                <motion.div
                  key={`school-detail-${selectedSchool.id}`}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                  className="space-y-5"
                >
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedSchool(null);
                          setShowStudentForm(false);
                          setEditingStudentId(null);
                        }}
                        className="min-h-[42px] px-4 py-2 rounded-full border border-teal-100 dark:border-slate-700 bg-white dark:bg-[#121D22] flex items-center gap-1.5 text-xs font-semibold text-[#0A7D86] dark:text-teal-300 cursor-pointer"
                      >
                        <ArrowLeft className="w-4 h-4" />
                        <span>স্কুল তালিকা</span>
                      </button>
                      <div>
                        <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-slate-100">
                          {selectedSchool.schoolName} — শিক্ষার্থী তথ্য
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          শিক্ষক: {selectedSchool.teacherOne}
                          {selectedSchool.teacherTwo ? ` ও ${selectedSchool.teacherTwo}` : ''}
                        </p>
                      </div>
                    </div>

                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => setShowStudentForm((v) => !v)}
                        className="min-h-[44px] px-5 py-2 rounded-full bg-gradient-to-r from-[#087A82] via-[#0E9AA3] to-[#17BFC8] text-white text-sm font-semibold inline-flex items-center gap-2 shadow-md shadow-teal-600/20 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>শিক্ষার্থী যুক্ত করুন</span>
                      </button>
                    )}
                  </div>

                  {canEdit && showStudentForm && (
                    <form
                      onSubmit={handleCreateStudent}
                      className="bg-gradient-to-br from-[#CFEFF3] via-[#C0E7ED] to-[#B0DFE6] dark:from-[#10242B] dark:via-[#132B33] dark:to-[#16343E] rounded-3xl border border-[#72C8D4] dark:border-teal-800/70 p-5 space-y-3.5 shadow-[0_10px_28px_rgba(8,122,130,0.12)]"
                    >
                      <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">নতুন শিক্ষার্থীর তথ্য দিন</h3>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                        <input
                          type="text"
                          value={stuName}
                          onChange={(e) => setStuName(e.target.value)}
                          placeholder="শিক্ষার্থীর নাম"
                          required
                          className="min-h-[44px] px-4 py-2 rounded-2xl border border-teal-100/80 dark:border-slate-700/80 bg-[#F3F6F7] dark:bg-[#19262C] text-sm focus:outline-none focus:ring-2 focus:ring-[#13B4BC]/40"
                        />
                        <input
                          type="text"
                          value={stuClass}
                          onChange={(e) => setStuClass(e.target.value)}
                          placeholder="শ্রেণি (যেমন: ৫ম শ্রেণি)"
                          required
                          className="min-h-[44px] px-4 py-2 rounded-2xl border border-teal-100/80 dark:border-slate-700/80 bg-[#F3F6F7] dark:bg-[#19262C] text-sm focus:outline-none focus:ring-2 focus:ring-[#13B4BC]/40"
                        />
                        <input
                          type="tel"
                          value={stuPhone}
                          onChange={(e) => setStuPhone(e.target.value)}
                          placeholder="অভিভাবকের মোবাইল নাম্বার"
                          required
                          className="min-h-[44px] px-4 py-2 rounded-2xl border border-teal-100/80 dark:border-slate-700/80 bg-[#F3F6F7] dark:bg-[#19262C] text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#13B4BC]/40"
                        />
                      </div>
                      <div className="flex items-center gap-3 flex-wrap">
                        {stuPhoto && (
                          <img
                            src={stuPhoto}
                            alt="শিক্ষার্থীর ছবি"
                            className="w-11 h-11 rounded-xl object-cover border border-teal-300 dark:border-teal-700 bg-white"
                          />
                        )}
                        <label className="min-h-[44px] px-4 py-2 rounded-2xl border border-dashed border-teal-300 dark:border-slate-700 bg-[#F4FAFA] dark:bg-[#19262C] flex items-center gap-2 cursor-pointer text-sm">
                          <Upload className="w-4 h-4 text-[#0E9AA3] dark:text-teal-400" />
                          <span>{stuPhoto ? 'ছবি পরিবর্তন করুন' : 'শিক্ষার্থীর ছবি আপলোড'}</span>
                          <input type="file" accept="image/*" onChange={handleStudentPhoto} className="hidden" />
                        </label>
                        {stuPhoto && (
                          <button
                            type="button"
                            onClick={() => setStuPhoto('')}
                            className="min-h-[44px] px-3.5 py-2 rounded-2xl border border-rose-200 bg-white/85 dark:bg-[#19262C] text-xs font-semibold text-rose-600 dark:text-rose-400 cursor-pointer"
                          >
                            ছবি সরান
                          </button>
                        )}
                        <button
                          type="submit"
                          disabled={submitting}
                          className="min-h-[44px] px-6 py-2 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                        >
                          {submitting ? 'যুক্ত হচ্ছে...' : 'শিক্ষার্থী সংরক্ষণ করুন'}
                        </button>
                      </div>
                    </form>
                  )}

                  {(() => {
                    const schoolStudents = students.filter((st) => st.schoolId === selectedSchool.id);
                    if (schoolStudents.length === 0) {
                      return (
                        <div className="rounded-3xl border border-[#72C8D4] dark:border-teal-800/70 bg-gradient-to-br from-[#CBEBF0] to-[#B5E2E9] dark:from-[#10242B] dark:to-[#15343E] p-10 text-center text-sm font-medium text-[#0B464D] dark:text-teal-200">
                          এই স্কুলে এখনো কোনো শিক্ষার্থী যুক্ত করা হয়নি।
                        </div>
                      );
                    }
                    return (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {schoolStudents.map((st) => (
                          <div
                            key={st.id}
                            className={`relative overflow-hidden bg-gradient-to-br from-[#CFEFF3] via-[#BDE5EB] to-[#AADCE4] dark:from-[#10242B] dark:via-[#132B33] dark:to-[#16343E] rounded-3xl border border-[#72C8D4] dark:border-teal-800/70 p-4 pl-5 shadow-[0_8px_22px_rgba(8,122,130,0.12)] hover:shadow-[0_12px_28px_rgba(8,122,130,0.18)] transition-all ${
                              editingStudentId === st.id
                                ? 'md:col-span-2'
                                : 'flex items-center justify-between gap-3.5'
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className="absolute left-0 top-0 bottom-0 w-1.5 bg-gradient-to-b from-[#0E9AA3] to-[#29DDE6]"
                            />
                            {editingStudentId === st.id ? (
                              <form
                                onSubmit={(e) => handleSaveStudentEdit(e, st.id)}
                                className="space-y-3"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <p className="text-xs font-bold text-[#087A82] dark:text-teal-300">
                                    শিক্ষার্থীর তথ্য ও ছবি এডিট করুন
                                  </p>
                                  <button
                                    type="button"
                                    onClick={() => setEditingStudentId(null)}
                                    className="text-xs text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                    <span>বাতিল</span>
                                  </button>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                  <input
                                    type="text"
                                    value={editStudentForm.name}
                                    onChange={(e) =>
                                      setEditStudentForm((prev) => ({
                                        ...prev,
                                        name: e.target.value,
                                      }))
                                    }
                                    placeholder="শিক্ষার্থীর নাম"
                                    required
                                    className="min-h-[42px] px-3.5 py-2 rounded-2xl border border-teal-100/80 dark:border-slate-700/80 bg-[#F3F6F7] dark:bg-[#19262C] text-sm focus:outline-none focus:ring-2 focus:ring-[#13B4BC]/40"
                                  />
                                  <input
                                    type="text"
                                    value={editStudentForm.className}
                                    onChange={(e) =>
                                      setEditStudentForm((prev) => ({
                                        ...prev,
                                        className: e.target.value,
                                      }))
                                    }
                                    placeholder="শ্রেণি (যেমন: ৫ম শ্রেণি)"
                                    required
                                    className="min-h-[42px] px-3.5 py-2 rounded-2xl border border-teal-100/80 dark:border-slate-700/80 bg-[#F3F6F7] dark:bg-[#19262C] text-sm focus:outline-none focus:ring-2 focus:ring-[#13B4BC]/40"
                                  />
                                  <input
                                    type="tel"
                                    value={editStudentForm.guardianPhone}
                                    onChange={(e) =>
                                      setEditStudentForm((prev) => ({
                                        ...prev,
                                        guardianPhone: e.target.value,
                                      }))
                                    }
                                    placeholder="অভিভাবকের মোবাইল নাম্বার"
                                    required
                                    className="min-h-[42px] px-3.5 py-2 rounded-2xl border border-teal-100/80 dark:border-slate-700/80 bg-[#F3F6F7] dark:bg-[#19262C] text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#13B4BC]/40"
                                  />
                                  {schools.length > 1 && (
                                    <select
                                      value={editStudentForm.schoolId}
                                      onChange={(e) =>
                                        setEditStudentForm((prev) => ({
                                          ...prev,
                                          schoolId: e.target.value,
                                        }))
                                      }
                                      className="sm:col-span-2 lg:col-span-3 min-h-[42px] px-3.5 py-2 rounded-2xl border border-teal-100/80 dark:border-slate-700/80 bg-[#F3F6F7] dark:bg-[#19262C] text-sm focus:outline-none focus:ring-2 focus:ring-[#13B4BC]/40"
                                    >
                                      {schools.map((sc) => (
                                        <option key={sc.id} value={sc.id}>
                                          স্কুল: {sc.schoolName}
                                        </option>
                                      ))}
                                    </select>
                                  )}
                                </div>
                                <div className="flex items-center justify-between gap-3 flex-wrap">
                                  <div className="flex items-center gap-2.5 flex-wrap">
                                    <div className="p-[2px] rounded-xl bg-gradient-to-br from-[#0E9AA3] to-[#29DDE6] shrink-0">
                                      <SafeImage
                                        src={editStudentForm.photoUrl}
                                        alt={editStudentForm.name || st.name}
                                        fallbackLabel={(editStudentForm.name || st.name).slice(0, 2)}
                                        className="w-11 h-11 rounded-[10px] object-cover bg-white dark:bg-[#121D22]"
                                      />
                                    </div>
                                    <label className="min-h-[40px] px-3.5 py-1.5 rounded-2xl border border-dashed border-teal-400 dark:border-slate-700 bg-[#F4FAFA] dark:bg-[#19262C] flex items-center gap-2 cursor-pointer text-xs font-semibold">
                                      <Upload className="w-3.5 h-3.5 text-[#0E9AA3]" />
                                      <span>
                                        {editStudentForm.photoUrl ? 'ছবি পরিবর্তন' : 'ছবি আপলোড'}
                                      </span>
                                      <input
                                        type="file"
                                        accept="image/*"
                                        className="hidden"
                                        onChange={handleEditStudentPhoto}
                                      />
                                    </label>
                                    {editStudentForm.photoUrl && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setEditStudentForm((prev) => ({
                                            ...prev,
                                            photoUrl: '',
                                          }))
                                        }
                                        className="min-h-[40px] px-3 rounded-2xl border border-rose-200 bg-white/85 dark:bg-[#19262C] text-xs font-semibold text-rose-600 dark:text-rose-400 cursor-pointer"
                                      >
                                        ছবি সরান
                                      </button>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setEditingStudentId(null)}
                                      disabled={submitting}
                                      className="min-h-[40px] px-4 rounded-full border border-teal-200 dark:border-slate-700 bg-white/80 dark:bg-[#19262C] text-xs font-semibold cursor-pointer disabled:opacity-60"
                                    >
                                      বাতিল
                                    </button>
                                    <button
                                      type="submit"
                                      disabled={submitting}
                                      className="min-h-[40px] px-5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                                    >
                                      {submitting ? 'আপডেট হচ্ছে...' : 'তথ্য আপডেট করুন'}
                                    </button>
                                  </div>
                                </div>
                              </form>
                            ) : (
                              <>
                                <div className="flex items-center gap-3.5 min-w-0">
                                  <div className="p-[2px] rounded-2xl bg-gradient-to-br from-[#0E9AA3] to-[#29DDE6] shadow-sm shrink-0">
                                    <SafeImage
                                      src={st.photoUrl}
                                      alt={st.name}
                                      fallbackLabel={st.name.slice(0, 2)}
                                      className="w-15 h-15 rounded-[14px] object-cover bg-white dark:bg-[#121D22]"
                                    />
                                  </div>
                                  <div className="min-w-0 space-y-1">
                                    <h4 className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                                      {st.name}
                                    </h4>
                                    <p className="inline-block px-2.5 py-0.5 rounded-lg bg-teal-500/12 dark:bg-teal-400/15 text-xs font-bold text-[#087A82] dark:text-teal-300">
                                      শ্রেণি: {st.className}
                                    </p>
                                    <div>
                                      <a
                                        href={`tel:${st.guardianPhone}`}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-white/90 dark:bg-[#19262C] border border-teal-100 dark:border-slate-700/80 text-xs font-mono font-semibold tabular-nums text-[#0A7D86] dark:text-teal-300 hover:bg-teal-50 transition-colors"
                                      >
                                        <Phone className="w-3 h-3" />
                                        <span>অভিভাবক: {st.guardianPhone}</span>
                                      </a>
                                    </div>
                                  </div>
                                </div>
                                {canEdit && (
                                  <div className="flex flex-col sm:flex-row items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => startEditStudent(st)}
                                      className="min-h-[36px] min-w-[36px] rounded-xl bg-white/85 dark:bg-[#19262C] border border-teal-200/80 dark:border-slate-700 text-[#087A82] dark:text-teal-300 hover:bg-teal-50 flex items-center justify-center cursor-pointer"
                                      aria-label="শিক্ষার্থী এডিট করুন"
                                      title="শিক্ষার্থীর তথ্য ও ছবি এডিট করুন"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteStudent(st.id)}
                                      className="min-h-[36px] min-w-[36px] rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200/70 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 hover:bg-rose-100 flex items-center justify-center cursor-pointer"
                                      aria-label="শিক্ষার্থী ডিলিট"
                                      title="শিক্ষার্থী ডিলিট করুন"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </motion.div>
              )}
            </motion.div>
          )}

          {/* ==============================================================
              4. EVENTS TAB (ইভেন্ট — Multi-Photo Feed + Synced Accounts)
             ============================================================== */}
          {activeTab === 'events' && (
            <motion.div
              key="tab-events"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-5"
            >
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                    ইউনিয়নের ইভেন্টসমূহ
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    ইভেন্টের ছবি, বিবরণ এবং অর্থনৈতিক পেজ থেকে স্বয়ংক্রিয়ভাবে যুক্ত আয়-ব্যয় হিসাব
                  </p>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => setShowEventForm((v) => !v)}
                    className="min-h-[44px] px-5 py-2 rounded-full bg-gradient-to-r from-[#087A82] via-[#0E9AA3] to-[#17BFC8] text-white text-sm font-semibold inline-flex items-center gap-2 shadow-md shadow-teal-600/20 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>নতুন ইভেন্ট যুক্ত করুন</span>
                  </button>
                )}
              </div>

              {canEdit && showEventForm && (
                <form
                  onSubmit={handleCreateEvent}
                  className="bg-gradient-to-br from-[#CFEFF3] via-[#C0E7ED] to-[#B0DFE6] dark:from-[#10242B] dark:via-[#132B33] dark:to-[#16343E] rounded-3xl border border-[#72C8D4] dark:border-teal-800/70 p-5 space-y-4 shadow-[0_10px_28px_rgba(8,122,130,0.12)]"
                >
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">নতুন ইভেন্ট প্রকাশ করুন</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <input
                      type="text"
                      value={evTitle}
                      onChange={(e) => setEvTitle(e.target.value)}
                      placeholder="ইভেন্টের টাইটেল"
                      required
                      className="min-h-[44px] px-4 py-2 rounded-2xl border border-teal-100/80 dark:border-slate-700/80 bg-[#F3F6F7] dark:bg-[#19262C] text-sm focus:outline-none focus:ring-2 focus:ring-[#13B4BC]/40"
                    />
                    <input
                      type="date"
                      value={evDate}
                      onChange={(e) => setEvDate(e.target.value)}
                      className="min-h-[44px] px-4 py-2 rounded-2xl border border-teal-100/80 dark:border-slate-700/80 bg-[#F3F6F7] dark:bg-[#19262C] text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#13B4BC]/40"
                    />
                  </div>
                  <textarea
                    rows={3}
                    value={evDesc}
                    onChange={(e) => setEvDesc(e.target.value)}
                    placeholder="ইভেন্টের বিস্তারিত বিবরণ..."
                    required
                    className="w-full px-4 py-2.5 rounded-2xl border border-teal-100/80 dark:border-slate-700/80 bg-[#F3F6F7] dark:bg-[#19262C] text-sm focus:outline-none focus:ring-2 focus:ring-[#13B4BC]/40"
                  />
                  <div>
                    <label className="min-h-[44px] px-4 py-2.5 rounded-2xl border border-dashed border-teal-300 dark:border-slate-700 bg-[#F4FAFA] dark:bg-[#19262C] inline-flex items-center gap-2 cursor-pointer text-sm">
                      <Upload className="w-4 h-4 text-[#0E9AA3] dark:text-teal-400" />
                      <span>একাধিক ছবি আপলোড করুন ({evPhotos.length}টি নির্বাচিত)</span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={handleEventPhotos}
                        className="hidden"
                      />
                    </label>
                    {evPhotos.length > 0 && (
                      <div className="flex flex-wrap gap-2 mt-3">
                        {evPhotos.map((p, idx) => (
                          <img
                            key={idx}
                            src={p}
                            alt=""
                            className="w-20 h-20 rounded-xl object-cover border border-teal-100 dark:border-slate-700"
                          />
                        ))}
                      </div>
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="min-h-[44px] px-6 py-2 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
                  >
                    {submitting ? 'পোস্ট হচ্ছে...' : 'ইভেন্ট পোস্ট করুন'}
                  </button>
                </form>
              )}

              {events.length === 0 ? (
                <div className="rounded-3xl border border-[#72C8D4] dark:border-teal-800/70 bg-gradient-to-br from-[#CBEBF0] to-[#B5E2E9] dark:from-[#10242B] dark:to-[#15343E] p-10 text-center text-sm font-medium text-[#0B464D] dark:text-teal-200">
                  এখনো কোনো ইভেন্ট যুক্ত করা হয়নি।
                </div>
              ) : (
                <div className="space-y-6">
                  {events.map((ev) => {
                    const evTxs = transactions.filter((t) => t.eventId === ev.id);
                    const evIncome = evTxs
                      .filter((t) => t.txType === 'income')
                      .reduce((s, t) => s + Number(t.amount || 0), 0);
                    const evExpense = evTxs
                      .filter((t) => t.txType === 'expense')
                      .reduce((s, t) => s + Number(t.amount || 0), 0);
                    const evBalance = evIncome - evExpense;

                    const visiblePhotos = ev.photos.slice(0, 4);
                    const remainingPhotos = Math.max(0, ev.photos.length - 4);
                    const openGalleryAt = (index: number, viewMode: 'single' | 'grid' = 'single') => {
                      setEventGallery({
                        title: ev.title,
                        subtitle: `${union.name} · ${ev.eventDate}`,
                        photos: ev.photos,
                        index,
                        viewMode,
                      });
                    };

                    return (
                      <article
                        key={ev.id}
                        className="relative bg-gradient-to-br from-[#D0EFF3] via-[#C1E7ED] to-[#B0DFE6] dark:from-[#10242B] dark:via-[#132B33] dark:to-[#16343E] rounded-3xl border border-[#72C8D4] dark:border-teal-800/70 overflow-hidden shadow-[0_12px_32px_rgba(8,122,130,0.14)] transition-shadow hover:shadow-[0_16px_38px_rgba(8,122,130,0.2)]"
                      >
                        {/* Professional Deep Teal Event Header */}
                        <div className="px-5 py-4 bg-gradient-to-r from-[#087A82] via-[#0E9AA3] to-[#13B4BC] text-white flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3.5 min-w-0">
                            <div className="p-0.5 rounded-full ring-2 ring-white/45 bg-white shrink-0">
                              <LogoBadge src={union.logoUrl} alt={union.name} sizeClass="w-11 h-11" />
                            </div>
                            <div className="min-w-0">
                              <h3 className="text-base sm:text-lg font-bold text-white leading-snug truncate">
                                {ev.title}
                              </h3>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-cyan-100/95 mt-0.5">
                                <span className="font-semibold text-white">
                                  {union.name}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums inline-flex items-center gap-1">
                                  <CalendarDays className="w-3.5 h-3.5 text-cyan-100" />
                                  {ev.eventDate}
                                </span>
                                {ev.photos.length > 0 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="inline-flex items-center gap-1">
                                      <Images className="w-3.5 h-3.5 text-cyan-100" />
                                      {ev.photos.length}টি ছবি
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {ev.photos.length > 4 && (
                              <button
                                type="button"
                                onClick={() => openGalleryAt(0, 'grid')}
                                className="min-h-[36px] px-3 py-1.5 rounded-full bg-white/18 border border-white/30 text-[11px] font-semibold text-white hover:bg-white/28 transition-colors inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                              >
                                <Images className="w-3.5 h-3.5" />
                                <span>সব ছবি</span>
                              </button>
                            )}
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => handleDeleteEvent(ev.id)}
                                className="min-h-[38px] min-w-[38px] rounded-xl bg-white/15 border border-white/25 text-white hover:bg-rose-500/80 flex items-center justify-center cursor-pointer transition-colors"
                                aria-label="ইভেন্ট ডিলিট"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Event Description */}
                        <div className="px-5 pt-4 pb-4">
                          <p className="text-[14px] sm:text-[15px] text-[#243B40] dark:text-[#D5EAEB] whitespace-pre-line leading-relaxed">
                            {ev.description}
                          </p>
                        </div>

                        {/* Facebook-Style Multi-Photo Collage (Max 4 visible + "+N" on 4th image opens all) */}
                        {visiblePhotos.length > 0 && (
                          <div className="px-4 sm:px-5 pb-4">
                            {visiblePhotos.length === 1 && (
                              <button
                                type="button"
                                onClick={() => openGalleryAt(0, 'single')}
                                className="group relative block w-full overflow-hidden rounded-2xl border border-teal-100/80 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 cursor-pointer"
                              >
                                <SafeImage
                                  src={visiblePhotos[0]}
                                  alt={`${ev.title} ছবি ১`}
                                  className="w-full h-64 sm:h-80 object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                                />
                              </button>
                            )}

                            {visiblePhotos.length === 2 && (
                              <div className="grid grid-cols-2 gap-1.5 rounded-2xl overflow-hidden border border-teal-100/80 dark:border-slate-800 bg-slate-100 dark:bg-slate-900">
                                {visiblePhotos.map((photo, pIdx) => (
                                  <button
                                    key={pIdx}
                                    type="button"
                                    onClick={() => openGalleryAt(pIdx, 'single')}
                                    className="group relative block w-full overflow-hidden cursor-pointer"
                                  >
                                    <SafeImage
                                      src={photo}
                                      alt={`${ev.title} ছবি ${pIdx + 1}`}
                                      className="w-full h-56 sm:h-72 object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                                    />
                                  </button>
                                ))}
                              </div>
                            )}

                            {visiblePhotos.length === 3 && (
                              <div className="grid grid-cols-2 gap-1.5 rounded-2xl overflow-hidden border border-teal-100/80 dark:border-slate-800 bg-slate-100 dark:bg-slate-900">
                                <button
                                  type="button"
                                  onClick={() => openGalleryAt(0, 'single')}
                                  className="group relative col-span-2 block w-full overflow-hidden cursor-pointer"
                                >
                                  <SafeImage
                                    src={visiblePhotos[0]}
                                    alt={`${ev.title} ছবি ১`}
                                    className="w-full h-56 sm:h-72 object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                                  />
                                </button>
                                {visiblePhotos.slice(1).map((photo, offset) => {
                                  const pIdx = offset + 1;
                                  return (
                                    <button
                                      key={pIdx}
                                      type="button"
                                      onClick={() => openGalleryAt(pIdx, 'single')}
                                      className="group relative block w-full overflow-hidden cursor-pointer"
                                    >
                                      <SafeImage
                                        src={photo}
                                        alt={`${ev.title} ছবি ${pIdx + 1}`}
                                        className="w-full h-44 sm:h-52 object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                                      />
                                    </button>
                                  );
                                })}
                              </div>
                            )}

                            {visiblePhotos.length === 4 && (
                              <div className="grid grid-cols-2 gap-1.5 rounded-2xl overflow-hidden border border-teal-100/80 dark:border-slate-800 bg-slate-100 dark:bg-slate-900">
                                {visiblePhotos.map((photo, pIdx) => {
                                  const isFourthWithMore = pIdx === 3 && remainingPhotos > 0;
                                  const isTopRow = pIdx < 2;
                                  return (
                                    <button
                                      key={pIdx}
                                      type="button"
                                      onClick={() =>
                                        openGalleryAt(
                                          pIdx,
                                          isFourthWithMore ? 'grid' : 'single'
                                        )
                                      }
                                      className="group relative block w-full overflow-hidden cursor-pointer"
                                    >
                                      <SafeImage
                                        src={photo}
                                        alt={`${ev.title} ছবি ${pIdx + 1}`}
                                        className={`w-full object-cover transition-transform duration-300 group-hover:scale-[1.03] ${
                                          isTopRow ? 'h-48 sm:h-64' : 'h-40 sm:h-52'
                                        }`}
                                      />
                                      {isFourthWithMore && (
                                        <div className="absolute inset-0 bg-slate-950/60 hover:bg-slate-950/70 transition-colors flex flex-col items-center justify-center text-white">
                                          <span className="text-3xl sm:text-4xl font-bold tracking-tight drop-shadow-md">
                                            +{remainingPhotos}
                                          </span>
                                          <span className="text-[11px] sm:text-xs font-semibold opacity-95 mt-0.5">
                                            সব ছবি দেখুন
                                          </span>
                                        </div>
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}

                        {/* Auto-Synced Event Financial Summary Cards */}
                        <div className="bg-gradient-to-r from-[#EEF9FA] via-[#F6FCFC] to-[#EEF9FA] dark:from-[#132228] dark:via-[#15252B] dark:to-[#132228] border-t border-teal-100/80 dark:border-teal-900/50 px-3 sm:px-5 py-3.5 grid grid-cols-3 gap-2 sm:gap-2.5 text-center">
                          <div className="rounded-2xl bg-emerald-50/90 dark:bg-emerald-950/35 border border-emerald-200/70 dark:border-emerald-900/40 px-1.5 sm:px-2 py-2.5 min-w-0 overflow-hidden">
                            <p className="text-[10.5px] sm:text-[11px] font-medium text-emerald-700/85 dark:text-emerald-300/80 inline-flex items-center justify-center gap-0.5 sm:gap-1 max-w-full">
                              <ArrowDownLeft className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                              <span className="truncate">ইভেন্ট আয়</span>
                            </p>
                            <p className="text-[clamp(0.75rem,3.1vw,1rem)] font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5 break-all leading-tight">
                              {formatBdt(evIncome)}
                            </p>
                          </div>
                          <div className="rounded-2xl bg-rose-50/90 dark:bg-rose-950/35 border border-rose-200/70 dark:border-rose-900/40 px-1.5 sm:px-2 py-2.5 min-w-0 overflow-hidden">
                            <p className="text-[10.5px] sm:text-[11px] font-medium text-rose-700/85 dark:text-rose-300/80 inline-flex items-center justify-center gap-0.5 sm:gap-1 max-w-full">
                              <ArrowUpRight className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                              <span className="truncate">ইভেন্ট ব্যয়</span>
                            </p>
                            <p className="text-[clamp(0.75rem,3.1vw,1rem)] font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400 mt-0.5 break-all leading-tight">
                              {formatBdt(evExpense)}
                            </p>
                          </div>
                          <div className="rounded-2xl bg-teal-50/95 dark:bg-teal-950/45 border border-teal-200/80 dark:border-teal-800/50 px-1.5 sm:px-2 py-2.5 min-w-0 overflow-hidden">
                            <p className="text-[10.5px] sm:text-[11px] font-medium text-[#087A82] dark:text-[#7ADCE1] inline-flex items-center justify-center gap-0.5 sm:gap-1 max-w-full">
                              <Wallet className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                              <span className="truncate">উদ্বৃত্ত</span>
                            </p>
                            <p className="text-[clamp(0.75rem,3.1vw,1rem)] font-bold font-mono tabular-nums text-[#087A82] dark:text-teal-300 mt-0.5 break-all leading-tight">
                              {formatBdt(evBalance)}
                            </p>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </motion.div>
          )}

          {/* ==============================================================
              5. FINANCE TAB (অর্থনৈতিক — Unified Income+Expense & Bill Download)
             ============================================================== */}
          {activeTab === 'finance' && (() => {
            const draftIncomeSum = incomeRows.reduce((s, r) => s + Math.max(0, Number(r.amount) || 0), 0);
            const draftExpenseSum = expenseRows.reduce((s, r) => s + Math.max(0, Number(r.amount) || 0), 0);
            const draftBalance = draftIncomeSum - draftExpenseSum;

            // Group transactions into unified Account/Event cards
            const categoryLabelMap: Record<string, string> = {
              event: 'ইভেন্ট হিসাব',
              donation: 'অনুদান হিসাব',
              monthly_fee: 'মাসিক ফি হিসাব',
              other: 'সাধারণ ও অন্যান্য হিসাব',
            };

            const groupMap = new Map<
              string,
              {
                key: string;
                title: string;
                subtitle: string;
                category: 'event' | 'donation' | 'monthly_fee' | 'other';
                eventId: string | null;
                items: UnionTransaction[];
              }
            >();

            for (const tx of transactions) {
              const linkedEvent = tx.eventId ? events.find((e) => e.id === tx.eventId) : null;
              let groupKey = 'general:legacy';
              let title = 'সাধারণ ও বিবিধ হিসাব';
              let subtitle = 'ইউনিয়ন সাধারণ খাত';
              let eventId: string | null = null;

              if (linkedEvent) {
                groupKey = `event:${linkedEvent.id}`;
                title = `ইভেন্ট: ${linkedEvent.title}`;
                subtitle = `তারিখ: ${linkedEvent.eventDate}`;
                eventId = linkedEvent.id;
              } else if (tx.batchId) {
                groupKey = `batch:${tx.batchId}`;
                title = categoryLabelMap[tx.category] || 'সমন্বিত হিসাব ভাউচার';
                subtitle = `তারিখ: ${tx.txDate}`;
              }

              const existing = groupMap.get(groupKey);
              if (existing) {
                existing.items.push(tx);
              } else {
                groupMap.set(groupKey, {
                  key: groupKey,
                  title,
                  subtitle,
                  category: tx.category,
                  eventId,
                  items: [tx],
                });
              }
            }

            const groupedAccounts = Array.from(groupMap.values());

            return (
              <motion.div
                key="tab-finance"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                className="space-y-6"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                      ইউনিয়ন অর্থনৈতিক হিসাব ও ইভেন্ট বিল
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      একই ফরমে ইভেন্টের আয়-ব্যয় একসাথে সেট করুন, একটি কার্ডে দেখুন ও ইনভয়েস বিল ডাউনলোড করুন
                    </p>
                  </div>

                  {transactions.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setInvoiceTarget({
                          scopeTitle: 'সর্বমোট চূড়ান্ত হিসাব',
                          transactions,
                        })
                      }
                      className="min-h-[44px] px-5 py-2 rounded-full bg-gradient-to-r from-[#092F66] via-[#0B4392] to-[#1360C6] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-md hover:brightness-110 transition-all cursor-pointer shrink-0"
                    >
                      <FileText className="w-4 h-4 text-[#F7D249]" />
                      <span>চূড়ান্ত বিল ডাউনলোড</span>
                    </button>
                  )}
                </div>

                {/* Overall Totals Banner (2+1 on mobile, 3 equal columns on sm+ — zero text overflow) */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#C8F2E4] via-[#B4EAD9] to-[#9BE0CA] dark:from-[#102924] dark:via-[#12332D] dark:to-[#153D36] border border-emerald-400/70 dark:border-emerald-800/70 p-4 shadow-[0_8px_24px_rgba(16,185,129,0.14)] min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200 truncate">
                        মোট আয়
                      </p>
                      <span className="w-8 h-8 rounded-xl bg-emerald-600/15 text-emerald-800 dark:text-emerald-300 flex items-center justify-center shrink-0">
                        <ArrowDownLeft className="w-4 h-4" />
                      </span>
                    </div>
                    <p className="text-[clamp(1.05rem,4.3vw,1.45rem)] font-bold font-mono tabular-nums text-emerald-800 dark:text-emerald-300 mt-2 break-all leading-tight">
                      {formatBdt(totalIncome)}
                    </p>
                  </div>

                  <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#FADCE3] via-[#F7CBD5] to-[#F2B8C6] dark:from-[#29141C] dark:via-[#331822] dark:to-[#3E1C28] border border-rose-400/70 dark:border-rose-800/70 p-4 shadow-[0_8px_24px_rgba(244,63,94,0.14)] min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-rose-900 dark:text-rose-200 truncate">
                        মোট ব্যয়
                      </p>
                      <span className="w-8 h-8 rounded-xl bg-rose-600/15 text-rose-800 dark:text-rose-300 flex items-center justify-center shrink-0">
                        <ArrowUpRight className="w-4 h-4" />
                      </span>
                    </div>
                    <p className="text-[clamp(1.05rem,4.3vw,1.45rem)] font-bold font-mono tabular-nums text-rose-800 dark:text-rose-300 mt-2 break-all leading-tight">
                      {formatBdt(totalExpense)}
                    </p>
                  </div>

                  <div className="col-span-2 sm:col-span-1 relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#087A82] via-[#0E9AA3] to-[#17BFC8] text-white border border-white/25 p-4 shadow-[0_10px_28px_rgba(8,122,130,0.24)] min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-cyan-50 truncate">
                        মোট উদ্বৃত্ত
                      </p>
                      <span className="w-8 h-8 rounded-xl bg-white/18 text-white flex items-center justify-center shrink-0">
                        <Wallet className="w-4 h-4" />
                      </span>
                    </div>
                    <p className="text-[clamp(1.15rem,4.6vw,1.5rem)] font-bold font-mono tabular-nums text-white mt-2 break-all leading-tight">
                      {formatBdt(netBalance)}
                    </p>
                  </div>
                </div>

                {canEdit && (
                  <form
                    id="finance-entry-form"
                    onSubmit={handleSaveTransaction}
                    className="bg-gradient-to-br from-[#CFEFF3] via-[#C0E7ED] to-[#B0DFE6] dark:from-[#10242B] dark:via-[#132B33] dark:to-[#16343E] rounded-3xl border border-[#72C8D4] dark:border-teal-800/70 overflow-hidden shadow-[0_12px_32px_rgba(8,122,130,0.14)]"
                  >
                    {/* Form Header */}
                    <div className="px-5 py-4 bg-gradient-to-r from-[#087A82] via-[#0E9AA3] to-[#14B5BE] text-white flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-2xl bg-white/18 border border-white/25 text-white flex items-center justify-center shadow-sm shrink-0">
                          {editingTx ? <Pencil className="w-4 h-4" /> : <Wallet className="w-5 h-5" />}
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-base font-bold text-white truncate">
                            {editingTx
                              ? 'লেনদেনের তথ্য এডিট করুন'
                              : 'সমন্বিত আয় ও ব্যয় হিসাব ফরম'}
                          </h3>
                          <p className="text-xs text-cyan-100/90 truncate">
                            {editingTx
                              ? 'বিবরণ, টাকার পরিমাণ ও মন্তব্য পরিবর্তন করে আপডেট করুন'
                              : 'একই ফরমে ইভেন্ট বা খাতের সকল আয় ও ব্যয় একসাথে যুক্ত করুন'}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="p-4 sm:p-5 space-y-5">
                      {/* Shared Category, Event & Date Row */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                        <div>
                          <label className="block text-xs font-semibold text-[#163F45] dark:text-[#CBE5E7] mb-1.5">
                            হিসাবের খাত
                          </label>
                          <select
                            value={txCategory}
                            onChange={(e) =>
                              setTxCategory(
                                e.target.value as 'event' | 'donation' | 'monthly_fee' | 'other'
                              )
                            }
                            className="w-full min-h-[44px] px-3.5 py-2 rounded-2xl border border-teal-200/90 dark:border-slate-700/80 bg-[#F4FAFA] dark:bg-[#19262C] text-sm text-[#111C1E] dark:text-[#EDF7F7] focus:outline-none focus:ring-2 focus:ring-[#13B4BC]/40"
                          >
                            <option value="event">ইভেন্ট খাত</option>
                            <option value="donation">অনুদান</option>
                            <option value="monthly_fee">মাসিক ফি</option>
                            <option value="other">অন্যান্য</option>
                          </select>
                        </div>

                        {txCategory === 'event' ? (
                          <div>
                            <label className="block text-xs font-semibold text-[#163F45] dark:text-[#CBE5E7] mb-1.5">
                              সংশ্লিষ্ট ইভেন্ট নির্বাচন করুন
                            </label>
                            <select
                              value={txEventId}
                              onChange={(e) => setTxEventId(e.target.value)}
                              className="w-full min-h-[44px] px-3.5 py-2 rounded-2xl border border-teal-200/90 dark:border-slate-700/80 bg-[#F4FAFA] dark:bg-[#19262C] text-sm text-[#111C1E] dark:text-[#EDF7F7] focus:outline-none focus:ring-2 focus:ring-[#13B4BC]/40"
                            >
                              <option value="">ইভেন্ট নির্বাচন করুন</option>
                              {events.map((ev) => (
                                <option key={ev.id} value={ev.id}>
                                  {ev.title}
                                </option>
                              ))}
                            </select>
                          </div>
                        ) : (
                          <div className="hidden sm:block" />
                        )}

                        <div>
                          <label className="block text-xs font-semibold text-[#163F45] dark:text-[#CBE5E7] mb-1.5">
                            তারিখ
                          </label>
                          <input
                            type="date"
                            value={txDate}
                            onChange={(e) => setTxDate(e.target.value)}
                            className="w-full min-h-[44px] px-3.5 py-2 rounded-2xl border border-teal-200/90 dark:border-slate-700/80 bg-[#F4FAFA] dark:bg-[#19262C] text-sm font-mono text-[#111C1E] dark:text-[#EDF7F7] focus:outline-none focus:ring-2 focus:ring-[#13B4BC]/40"
                          />
                        </div>
                      </div>

                      {editingTx ? (
                        /* Single-Row Edit Form */
                        <div className="space-y-4">
                          <div>
                            <span className="block text-xs font-semibold text-[#163F45] dark:text-[#CBE5E7] mb-2">
                              লেনদেনের ধরন
                            </span>
                            <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-[#F3F6F7] dark:bg-[#19262C] border border-teal-100/80 dark:border-teal-900/40">
                              <button
                                type="button"
                                onClick={() => setTxType('income')}
                                className={`min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                                  txType === 'income'
                                    ? 'bg-gradient-to-r from-[#087A82] to-emerald-600 text-white shadow-sm'
                                    : 'text-[#547076] dark:text-[#96B5BA]'
                                }`}
                              >
                                <ArrowDownLeft className="w-4 h-4 shrink-0" />
                                <span>আয় (ডেবিট)</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setTxType('expense')}
                                className={`min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                                  txType === 'expense'
                                    ? 'bg-gradient-to-r from-rose-500 to-red-600 text-white shadow-sm'
                                    : 'text-[#547076] dark:text-[#96B5BA]'
                                }`}
                              >
                                <ArrowUpRight className="w-4 h-4 shrink-0" />
                                <span>ব্যয় (ক্রেডিট)</span>
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                            <div className="sm:col-span-2">
                              <label className="block text-xs font-semibold text-[#163F45] dark:text-[#CBE5E7] mb-1.5">
                                বিবরণ / উৎস
                              </label>
                              <input
                                type="text"
                                value={txSource}
                                onChange={(e) => setTxSource(e.target.value)}
                                required
                                className="w-full min-h-[44px] px-3.5 py-2 rounded-2xl border border-teal-200/90 dark:border-slate-700/80 bg-[#F4FAFA] dark:bg-[#19262C] text-sm"
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-[#163F45] dark:text-[#CBE5E7] mb-1.5">
                                টাকার পরিমাণ (৳)
                              </label>
                              <input
                                type="number"
                                min={1}
                                value={txAmount}
                                onChange={(e) => setTxAmount(e.target.value)}
                                required
                                className="w-full min-h-[44px] px-3.5 py-2 rounded-2xl border border-teal-200/90 dark:border-slate-700/80 bg-[#F4FAFA] dark:bg-[#19262C] text-sm font-mono font-semibold"
                              />
                            </div>
                            <div className="sm:col-span-3">
                              <label className="block text-xs font-semibold text-[#163F45] dark:text-[#CBE5E7] mb-1.5">
                                মন্তব্য (ঐচ্ছিক)
                              </label>
                              <input
                                type="text"
                                value={txRemarks}
                                onChange={(e) => setTxRemarks(e.target.value)}
                                placeholder="বিলে দেখানোর জন্য সংক্ষিপ্ত মন্তব্য"
                                className="w-full min-h-[44px] px-3.5 py-2 rounded-2xl border border-teal-200/90 dark:border-slate-700/80 bg-[#F4FAFA] dark:bg-[#19262C] text-sm"
                              />
                            </div>
                          </div>
                        </div>
                      ) : (
                        /* Unified Multi-Row Income + Expense Sections Together */
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                          {/* INCOME ROWS SECTION */}
                          <div className="rounded-2xl bg-[#DDF5EE] dark:bg-[#0F2A26] border border-emerald-400/70 dark:border-emerald-800/70 p-4 space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-xs">
                                  <ArrowDownLeft className="w-4 h-4" />
                                </span>
                                <div>
                                  <h4 className="text-sm font-bold text-emerald-950 dark:text-emerald-200">
                                    আয়ের হিসাবসমূহ (ডেবিট)
                                  </h4>
                                  <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/75">
                                    যে খাত থেকে টাকা এসেছে
                                  </p>
                                </div>
                              </div>
                              <span className="text-xs font-mono font-bold text-emerald-800 dark:text-emerald-300 tabular-nums">
                                {formatBdt(draftIncomeSum)}
                              </span>
                            </div>

                            <div className="space-y-2.5">
                              {incomeRows.map((row, idx) => (
                                <div
                                  key={row.key}
                                  className="rounded-xl bg-white/85 dark:bg-[#153530] border border-emerald-200/90 dark:border-emerald-800/60 p-2.5 space-y-2"
                                >
                                  <div className="flex items-center gap-2">
                                    <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 w-5 text-center shrink-0">
                                      {toBengaliDigits(idx + 1)}.
                                    </span>
                                    <input
                                      type="text"
                                      value={row.sourceOrPurpose}
                                      onChange={(e) =>
                                        setIncomeRows((prev) =>
                                          prev.map((item) =>
                                            item.key === row.key
                                              ? { ...item, sourceOrPurpose: e.target.value }
                                              : item
                                          )
                                        )
                                      }
                                      placeholder="আয়ের বিবরণ (যেমন: সদস্য চাঁদা)"
                                      className="flex-1 min-w-0 min-h-[38px] px-3 py-1.5 rounded-xl border border-emerald-200 dark:border-emerald-700 bg-white dark:bg-[#0E2421] text-xs sm:text-sm"
                                    />
                                    {incomeRows.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setIncomeRows((prev) =>
                                            prev.filter((item) => item.key !== row.key)
                                          )
                                        }
                                        className="w-8 h-8 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-600 flex items-center justify-center shrink-0 cursor-pointer"
                                        aria-label="সারি মুছুন"
                                      >
                                        <X className="w-4 h-4" />
                                      </button>
                                    )}
                                  </div>
                                  <div className="grid grid-cols-2 gap-2 pl-7">
                                    <div className="relative flex items-center">
                                      <span className="absolute left-2.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 pointer-events-none">
                                        ৳
                                      </span>
                                      <input
                                        type="number"
                                        min={0}
                                        value={row.amount}
                                        onChange={(e) =>
                                          setIncomeRows((prev) =>
                                            prev.map((item) =>
                                              item.key === row.key
                                                ? { ...item, amount: e.target.value }
                                                : item
                                            )
                                          )
                                        }
                                        placeholder="টাকার পরিমাণ"
                                        className="w-full min-h-[36px] pl-6 pr-2.5 py-1 rounded-xl border border-emerald-200 dark:border-emerald-700 bg-white dark:bg-[#0E2421] text-xs font-mono font-semibold"
                                      />
                                    </div>
                                    <input
                                      type="text"
                                      value={row.remarks}
                                      onChange={(e) =>
                                        setIncomeRows((prev) =>
                                          prev.map((item) =>
                                            item.key === row.key
                                              ? { ...item, remarks: e.target.value }
                                              : item
                                          )
                                        )
                                      }
                                      placeholder="মন্তব্য (ঐচ্ছিক)"
                                      className="w-full min-h-[36px] px-2.5 py-1 rounded-xl border border-emerald-200 dark:border-emerald-700 bg-white dark:bg-[#0E2421] text-xs"
                                    />
                                  </div>
                                </div>
                              ))}
                            </div>

                            <button
                              type="button"
                              onClick={() =>
                                setIncomeRows((prev) => [
                                  ...prev,
                                  {
                                    key: `inc-${Date.now()}-${prev.length}`,
                                    sourceOrPurpose: '',
                                    amount: '',
                                    remarks: '',
                                  },
                                ])
                              }
                              className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-dashed border-emerald-500/70 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-500/10 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>আরও আয় যোগ করুন</span>
                            </button>
                          </div>

                          {/* EXPENSE ROWS SECTION */}
                          <div className="rounded-2xl bg-[#FCE7EC] dark:bg-[#2B141D] border border-rose-400/70 dark:border-rose-800/70 p-4 space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="w-8 h-8 rounded-xl bg-rose-600 text-white flex items-center justify-center shadow-xs">
                                  <ArrowUpRight className="w-4 h-4" />
                                </span>
                                <div>
                                  <h4 className="text-sm font-bold text-rose-950 dark:text-rose-200">
                                    ব্যয়ের হিসাবসমূহ (ক্রেডিট)
                                  </h4>
                                  <p className="text-[11px] text-rose-800/80 dark:text-rose-300/75">
                                    যে খাতে টাকা খরচ হয়েছে
                                  </p>
                                </div>
                              </div>
                              <span className="text-xs font-mono font-bold text-rose-800 dark:text-rose-300 tabular-nums">
                                {formatBdt(draftExpenseSum)}
                              </span>
                            </div>

                            <div className="space-y-2.5">
                              {expenseRows.map((row, idx) => (
                                <div
                                  key={row.key}
                                  className="rounded-xl bg-white/85 dark:bg-[#381B26] border border-rose-200/90 dark:border-rose-800/60 p-2.5 space-y-2"
                                >
                                  <div className="flex items-center gap-2">
                                    <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300 w-5 text-center shrink-0">
                                      {toBengaliDigits(idx + 1)}.
                                    </span>
                                    <input
                                      type="text"
                                      value={row.sourceOrPurpose}
                                      onChange={(e) =>
                                        setExpenseRows((prev) =>
                                          prev.map((item) =>
                                            item.key === row.key
                                              ? { ...item, sourceOrPurpose: e.target.value }
                                              : item
                                          )
                                        )
                                      }
                                      placeholder="খরচের বিবরণ (যেমন: প্রসাদ ও পূজা সামগ্রী)"
                                      className="flex-1 min-w-0 min-h-[38px] px-3 py-1.5 rounded-xl border border-rose-200 dark:border-rose-700 bg-white dark:bg-[#261119] text-xs sm:text-sm"
                                    />
                                    {expenseRows.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpenseRows((prev) =>
                                            prev.filter((item) => item.key !== row.key)
                                          )
                                        }
                                        className="w-8 h-8 rounded-lg bg-rose-100 dark:bg-rose-950/60 text-rose-600 flex items-center justify-center shrink-0 cursor-pointer"
                                        aria-label="সারি মুছুন"
                                      >
                                        <X className="w-4 h-4" />
                                      </button>
                                    )}
                                  </div>
                                  <div className="grid grid-cols-2 gap-2 pl-7">
                                    <div className="relative flex items-center">
                                      <span className="absolute left-2.5 text-xs font-bold text-rose-700 dark:text-rose-300 pointer-events-none">
                                        ৳
                                      </span>
                                      <input
                                        type="number"
                                        min={0}
                                        value={row.amount}
                                        onChange={(e) =>
                                          setExpenseRows((prev) =>
                                            prev.map((item) =>
                                              item.key === row.key
                                                ? { ...item, amount: e.target.value }
                                                : item
                                            )
                                          )
                                        }
                                        placeholder="টাকার পরিমাণ"
                                        className="w-full min-h-[36px] pl-6 pr-2.5 py-1 rounded-xl border border-rose-200 dark:border-rose-700 bg-white dark:bg-[#261119] text-xs font-mono font-semibold"
                                      />
                                    </div>
                                    <input
                                      type="text"
                                      value={row.remarks}
                                      onChange={(e) =>
                                        setExpenseRows((prev) =>
                                          prev.map((item) =>
                                            item.key === row.key
                                              ? { ...item, remarks: e.target.value }
                                              : item
                                          )
                                        )
                                      }
                                      placeholder="মন্তব্য (ঐচ্ছিক)"
                                      className="w-full min-h-[36px] px-2.5 py-1 rounded-xl border border-rose-200 dark:border-rose-700 bg-white dark:bg-[#261119] text-xs"
                                    />
                                  </div>
                                </div>
                              ))}
                            </div>

                            <button
                              type="button"
                              onClick={() =>
                                setExpenseRows((prev) => [
                                  ...prev,
                                  {
                                    key: `exp-${Date.now()}-${prev.length}`,
                                    sourceOrPurpose: '',
                                    amount: '',
                                    remarks: '',
                                  },
                                ])
                              }
                              className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-dashed border-rose-500/70 text-rose-800 dark:text-rose-200 hover:bg-rose-500/10 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>আরও ব্যয় যোগ করুন</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Live Draft Summary + Submit */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#7ECAD5]/60 dark:border-teal-800/60">
                        {!editingTx && (
                          <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
                            <span className="text-emerald-800 dark:text-emerald-300">
                              আয়: <strong className="font-mono">{formatBdt(draftIncomeSum)}</strong>
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className="text-rose-800 dark:text-rose-300">
                              ব্যয়: <strong className="font-mono">{formatBdt(draftExpenseSum)}</strong>
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className="text-[#064A50] dark:text-cyan-200">
                              নিট: <strong className="font-mono">{formatBdt(draftBalance)}</strong>
                            </span>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-2.5">
                          <button
                            type="submit"
                            disabled={submitting}
                            className="w-full sm:w-auto min-h-[46px] px-7 py-2.5 rounded-full bg-gradient-to-r from-[#087A82] via-[#0E9AA3] to-[#17BFC8] text-white text-sm font-semibold shadow-md shadow-teal-600/20 hover:brightness-105 transition-all cursor-pointer disabled:opacity-60"
                          >
                            {submitting
                              ? 'সংরক্ষণ হচ্ছে...'
                              : editingTx
                              ? 'হিসাব আপডেট করুন'
                              : 'একসাথে হিসাব সংরক্ষণ করুন'}
                          </button>
                          {editingTx && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTx(null);
                                setTxSource('');
                                setTxRemarks('');
                                setTxAmount('');
                              }}
                              className="min-h-[46px] px-5 py-2 rounded-full border border-teal-200 dark:border-slate-700 text-sm font-medium hover:bg-teal-50 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              বাতিল
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </form>
                )}

                {/* Unified Account / Event Ledger Cards */}
                {groupedAccounts.length === 0 ? (
                  <div className="rounded-3xl border border-[#72C8D4] dark:border-teal-800/70 bg-gradient-to-br from-[#CBEBF0] to-[#B5E2E9] dark:from-[#10242B] dark:to-[#15343E] p-10 text-center text-sm font-medium text-[#0B464D] dark:text-teal-200">
                    এখনো কোনো আর্থিক লেনদেন যুক্ত করা হয়নি।
                  </div>
                ) : (
                  <div className="space-y-5">
                    {groupedAccounts.map((group) => {
                      const grpIncome = group.items
                        .filter((t) => t.txType === 'income')
                        .reduce((s, t) => s + Number(t.amount || 0), 0);
                      const grpExpense = group.items
                        .filter((t) => t.txType === 'expense')
                        .reduce((s, t) => s + Number(t.amount || 0), 0);
                      const grpBalance = grpIncome - grpExpense;

                      return (
                        <article
                          key={group.key}
                          className="rounded-3xl bg-gradient-to-br from-[#CFEFF3] via-[#BDE5EB] to-[#AADCE4] dark:from-[#10242B] dark:via-[#122B33] dark:to-[#16343E] border border-[#72C8D4] dark:border-teal-800/70 shadow-[0_12px_32px_rgba(8,122,130,0.14)] overflow-hidden"
                        >
                          {/* Unified Card Header with Bill Download Action */}
                          <div className="px-4 sm:px-6 py-4 bg-gradient-to-r from-[#087A82] via-[#0E9AA3] to-[#13B4BC] text-white flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0">
                              <h3 className="text-base sm:text-lg font-extrabold leading-snug truncate">
                                {group.title}
                              </h3>
                              <p className="text-xs text-cyan-100/90 mt-0.5">
                                {group.subtitle} · মোট {toBengaliDigits(group.items.length)}টি হিসাব
                              </p>
                            </div>

                            <button
                              type="button"
                              onClick={() =>
                                setInvoiceTarget({
                                  scopeTitle: group.title,
                                  transactions: group.items,
                                })
                              }
                              className="min-h-[40px] px-4 py-1.5 rounded-full bg-[#F7D249] hover:bg-[#F5C826] text-[#0A2F66] text-xs font-extrabold inline-flex items-center gap-1.5 shadow-md transition-colors cursor-pointer shrink-0"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>বিল ডাউনলোড</span>
                            </button>
                          </div>

                          {/* 3-Column Card Financial Totals */}
                          <div className="p-3.5 sm:p-4 grid grid-cols-3 gap-2 sm:gap-3 text-center border-b border-[#7ECAD5]/70 dark:border-teal-800/60 bg-white/35 dark:bg-black/15">
                            <div className="rounded-2xl bg-emerald-50/95 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-900/50 px-2 py-2 min-w-0 overflow-hidden">
                              <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 truncate">
                                মোট আয়
                              </p>
                              <p className="text-[clamp(0.8rem,3.2vw,1.05rem)] font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5 break-all">
                                {formatBdt(grpIncome)}
                              </p>
                            </div>
                            <div className="rounded-2xl bg-rose-50/95 dark:bg-rose-950/40 border border-rose-200/80 dark:border-rose-900/50 px-2 py-2 min-w-0 overflow-hidden">
                              <p className="text-[11px] font-semibold text-rose-800 dark:text-rose-300 truncate">
                                মোট ব্যয়
                              </p>
                              <p className="text-[clamp(0.8rem,3.2vw,1.05rem)] font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400 mt-0.5 break-all">
                                {formatBdt(grpExpense)}
                              </p>
                            </div>
                            <div className="rounded-2xl bg-teal-50/95 dark:bg-teal-950/50 border border-teal-200/80 dark:border-teal-800/60 px-2 py-2 min-w-0 overflow-hidden">
                              <p className="text-[11px] font-semibold text-[#087A82] dark:text-teal-300 truncate">
                                {grpBalance >= 0 ? 'নিট উদ্বৃত্ত' : 'নিট ঘাটতি'}
                              </p>
                              <p className="text-[clamp(0.8rem,3.2vw,1.05rem)] font-bold font-mono tabular-nums text-[#087A82] dark:text-teal-300 mt-0.5 break-all">
                                {formatBdt(grpBalance)}
                              </p>
                            </div>
                          </div>

                          {/* Combined Income & Expense Items Table Inside the Card */}
                          <div className="divide-y divide-[#8CD3DD]/70 dark:divide-teal-800/50">
                            {group.items.map((tx, idx) => {
                              const isIncome = tx.txType === 'income';
                              return (
                                <div
                                  key={tx.id}
                                  className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3 hover:bg-white/30 dark:hover:bg-white/5 transition-colors"
                                >
                                  <div className="flex items-start gap-3 min-w-0">
                                    <span
                                      className={`w-8 h-8 rounded-xl flex items-center justify-center text-white shrink-0 mt-0.5 ${
                                        isIncome
                                          ? 'bg-gradient-to-br from-[#087A82] to-emerald-600'
                                          : 'bg-gradient-to-br from-rose-500 to-red-600'
                                      }`}
                                    >
                                      {isIncome ? (
                                        <ArrowDownLeft className="w-4 h-4" />
                                      ) : (
                                        <ArrowUpRight className="w-4 h-4" />
                                      )}
                                    </span>
                                    <div className="min-w-0">
                                      <p className="text-sm font-bold text-[#053539] dark:text-white break-words">
                                        {toBengaliDigits(idx + 1)}. {tx.sourceOrPurpose}
                                      </p>
                                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#0A5A61] dark:text-slate-400 mt-0.5">
                                        <span
                                          className={`font-bold ${
                                            isIncome
                                              ? 'text-emerald-700 dark:text-emerald-300'
                                              : 'text-rose-700 dark:text-rose-300'
                                          }`}
                                        >
                                          {isIncome ? 'আয়' : 'ব্যয়'}
                                        </span>
                                        <span aria-hidden="true">·</span>
                                        <span className="font-mono tabular-nums">{tx.txDate}</span>
                                        {tx.remarks && (
                                          <>
                                            <span aria-hidden="true">·</span>
                                            <span>{tx.remarks}</span>
                                          </>
                                        )}
                                      </div>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2 shrink-0">
                                    <span
                                      className={`text-sm sm:text-base font-bold font-mono tabular-nums ${
                                        isIncome
                                          ? 'text-emerald-800 dark:text-emerald-300'
                                          : 'text-rose-800 dark:text-rose-300'
                                      }`}
                                    >
                                      {isIncome ? '+' : '-'}
                                      {formatBdt(tx.amount)}
                                    </span>

                                    {canEdit && (
                                      <div className="flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingTx(tx);
                                            setTxType(tx.txType);
                                            setTxCategory(tx.category);
                                            setTxEventId(tx.eventId || '');
                                            setTxSource(tx.sourceOrPurpose);
                                            setTxRemarks(tx.remarks || '');
                                            setTxAmount(String(tx.amount));
                                            setTxDate(tx.txDate);
                                            document
                                              .getElementById('finance-entry-form')
                                              ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                                          }}
                                          className="min-h-[34px] min-w-[34px] rounded-xl border border-teal-200 dark:border-slate-700 bg-white dark:bg-[#19262C] text-[#0A7D86] dark:text-teal-300 hover:bg-teal-50 flex items-center justify-center cursor-pointer"
                                          aria-label="এডিট"
                                        >
                                          <Pencil className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleDeleteTransaction(tx.id)}
                                          className="min-h-[34px] min-w-[34px] rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50/80 dark:bg-red-950/30 text-red-600 flex items-center justify-center cursor-pointer"
                                          aria-label="ডিলিট"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {/* Card Footer: Quick Add More to This Event/Category */}
                          {canEdit && (
                            <div className="px-4 sm:px-5 py-2.5 bg-[#B2E1E8]/70 dark:bg-[#0B1C22]/70 border-t border-[#7ECAD5]/70 dark:border-teal-800/60 flex items-center justify-between gap-2">
                              <span className="text-[11px] font-medium text-[#08535A] dark:text-teal-200">
                                এই খাতে আরও আয় বা ব্যয় যুক্ত করতে চান?
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingTx(null);
                                  setTxCategory(group.eventId ? 'event' : group.category);
                                  setTxEventId(group.eventId || '');
                                  document
                                    .getElementById('finance-entry-form')
                                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                                }}
                                className="text-xs font-bold text-[#064A50] dark:text-cyan-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>নতুন যুক্ত করুন</span>
                              </button>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </motion.div>
            );
          })()}

          {/* ==============================================================
              6. UNION ADMIN TAB (এডমিন — Sub-Admin Access Control)
             ============================================================== */}
          {activeTab === 'admin' && canEdit && (
            <motion.div
              key="tab-admin"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-5"
            >
              <div>
                <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                  ইউনিয়ন এডমিন ও ইউজার নিয়ন্ত্রণ
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  আপনার ইউনিয়নে নিবন্ধিত সকল ইউজারের তালিকা। এখান থেকে যেকোনো ইউজারকে সাব-এডমিন এক্সেস দিতে বা সরিয়ে নিতে পারবেন।
                </p>
              </div>

              <div className="space-y-3">
                {unionUsers
                  .filter((u) => (u.approvalStatus || 'approved') === 'approved')
                  .map((u) => (
                  <div
                    key={u.id}
                    className="relative overflow-hidden bg-gradient-to-br from-[#CFEFF3] via-[#BDE5EB] to-[#AADCE4] dark:from-[#10242B] dark:via-[#132B33] dark:to-[#16343E] rounded-3xl border border-[#72C8D4] dark:border-teal-800/70 p-4 pl-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 shadow-[0_8px_22px_rgba(8,122,130,0.12)] hover:shadow-[0_12px_28px_rgba(8,122,130,0.18)] transition-all"
                  >
                    <span
                      aria-hidden="true"
                      className={`absolute left-0 top-0 bottom-0 w-1.5 ${
                        u.role === 'union_admin'
                          ? 'bg-gradient-to-b from-[#087A82] via-[#0E9AA3] to-[#17BFC8]'
                          : u.role === 'sub_admin'
                          ? 'bg-gradient-to-b from-cyan-500 to-sky-600'
                          : 'bg-gradient-to-b from-teal-400 to-slate-400'
                      }`}
                    />
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div
                        className={`w-12 h-12 rounded-2xl flex items-center justify-center font-bold text-base text-white shrink-0 shadow-sm ${
                          u.role === 'union_admin'
                            ? 'bg-gradient-to-br from-[#087A82] via-[#0E9AA3] to-[#17BFC8]'
                            : u.role === 'sub_admin'
                            ? 'bg-gradient-to-br from-cyan-500 to-sky-600'
                            : 'bg-gradient-to-br from-slate-500 to-teal-600'
                        }`}
                      >
                        {u.name.slice(0, 1).toUpperCase()}
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                            {u.name}
                          </h3>
                          <span
                            className={`text-[11px] font-bold px-2.5 py-0.5 rounded-lg ${
                              u.role === 'union_admin'
                                ? 'bg-gradient-to-r from-[#087A82] to-[#13B4BC] text-white shadow-xs'
                                : u.role === 'sub_admin'
                                ? 'bg-cyan-500/15 text-[#087A82] dark:text-cyan-300 border border-cyan-300/60 dark:border-cyan-800/60'
                                : 'bg-teal-500/10 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {u.role === 'union_admin'
                              ? 'প্রধান ইউনিয়ন এডমিন'
                              : u.role === 'sub_admin'
                              ? 'সাব-এডমিন'
                              : 'সাধারণ ইউজার'}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                          <span className="font-sans font-medium text-[#0A7D86] dark:text-teal-300">
                            {u.designation}
                          </span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1">
                            <Phone className="w-3 h-3 text-[#0E9AA3]" />
                            {u.phone}
                          </span>
                        </div>
                      </div>
                    </div>

                    {u.role !== 'union_admin' && (
                      <button
                        type="button"
                        onClick={() => handleToggleSubAdmin(u)}
                        className={`min-h-[42px] px-4 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer shrink-0 ${
                          u.role === 'sub_admin'
                            ? 'border border-rose-200 dark:border-rose-900/50 bg-rose-50/70 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400 hover:bg-rose-100'
                            : 'bg-gradient-to-r from-[#087A82] via-[#0E9AA3] to-[#17BFC8] hover:opacity-95 text-white shadow-sm'
                        }`}
                      >
                        <UserCheck className="w-4 h-4" />
                        <span>
                          {u.role === 'sub_admin'
                            ? 'সাব-এডমিন এক্সেস বাতিল করুন'
                            : 'সাব-এডমিন যুক্ত করুন'}
                        </span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </motion.div>
          )}
      </main>

      {/* Elevated Animated Floating Bottom Navigation Bar */}
      <nav
        aria-label="প্রধান নেভিগেশন"
        className="fixed bottom-3 left-1/2 -translate-x-1/2 z-40 w-[95%] max-w-2xl"
      >
        <div
          className={`grid ${
            navItems.length === 6 ? 'grid-cols-6' : 'grid-cols-5'
          } items-center bg-[#D6EFF2]/[0.98] dark:bg-[#102329]/[0.98] border border-[#7ACCD7] dark:border-teal-800/70 rounded-2xl shadow-xl shadow-teal-950/15 dark:shadow-black/50 p-1.5`}
        >
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  if (item.id !== 'schools') setSelectedSchool(null);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="relative min-h-[48px] flex flex-col items-center justify-center rounded-xl py-1 px-1 cursor-pointer select-none"
              >
                {isActive && (
                  <motion.span
                    layoutId="bottom-nav-pill"
                    transition={NAV_SPRING}
                    className="absolute inset-0 rounded-xl bg-gradient-to-br from-[#087A82] via-[#0E9AA3] to-[#17BFC8] shadow-md shadow-teal-900/20"
                  />
                )}
                <motion.span
                  animate={{ scale: isActive ? 1.08 : 1, y: isActive ? -0.5 : 0 }}
                  transition={NAV_SPRING}
                  className={`relative z-10 transition-colors ${
                    isActive ? 'text-white' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {item.icon}
                </motion.span>
                <span
                  className={`relative z-10 text-[10px] sm:text-[11px] font-semibold mt-0.5 truncate max-w-full transition-colors ${
                    isActive ? 'text-white' : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* 3-Dot Slide-Out Drawer & Modal Pages (lazy-loaded on demand) */}
      <Suspense fallback={null}>
        {drawerOpen && (
          <SideDrawer
            open={drawerOpen}
            onClose={() => setDrawerOpen(false)}
            user={user}
            union={union}
            canEdit={canEdit}
            onSelectPage={(page) => setDrawerPage(page)}
            onLogout={onLogout}
            onRefresh={fetchDashboard}
            onToast={onToast}
          />
        )}

        {drawerPage && (
          <DrawerSubpageModal
            activePage={drawerPage}
            onClose={() => setDrawerPage(null)}
            union={union}
            canEdit={canEdit}
            policies={data.policies}
            birthdayCards={data.birthdayCards}
            globalSettings={data.globalSettings}
            committeeDirectors={data.committeeDirectors}
            onRefresh={fetchDashboard}
            onToast={onToast}
          />
        )}

        {homeFeatureModal && (
          <HomeFeatureModal
            activeFeature={homeFeatureModal}
            onClose={() => setHomeFeatureModal(null)}
            union={union}
            canEdit={canEdit}
            gallery={data.gallery}
            monthlyFees={data.monthlyFees}
            meetings={data.meetings}
            trainers={data.trainers || []}
            schools={data.schools || []}
            onRefresh={fetchDashboard}
            onToast={onToast}
          />
        )}

        {showAttendanceReport && (
          <UnionAttendanceReportModal
            open={showAttendanceReport}
            onClose={() => setShowAttendanceReport(false)}
            userId={user.id}
            appName={data.globalSettings?.appName}
            union={union}
            schools={data.schools || []}
            onToast={onToast}
          />
        )}
      </Suspense>

      {/* Facebook-Style Event Full-Photo Lightbox & Album Viewer */}
      <AnimatePresence>
        {eventGallery && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[90] bg-slate-950/95 flex flex-col"
            onClick={() => setEventGallery(null)}
          >
            {/* Top Bar */}
            <div
              className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-white/10 bg-slate-950/60"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-white truncate">
                  {eventGallery.title}
                </h3>
                <p className="text-xs text-slate-300 font-mono tabular-nums">
                  {eventGallery.subtitle} · {eventGallery.index + 1} / {eventGallery.photos.length}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {eventGallery.photos.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setEventGallery((prev) =>
                        prev
                          ? {
                              ...prev,
                              viewMode: prev.viewMode === 'single' ? 'grid' : 'single',
                            }
                          : null
                      )
                    }
                    className="min-h-[40px] px-3.5 py-1.5 rounded-full bg-white/12 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
                  >
                    <Images className="w-4 h-4 text-[#17BFC8]" />
                    <span>
                      {eventGallery.viewMode === 'grid'
                        ? 'বড় ভিউ'
                        : `সব ছবি (${eventGallery.photos.length})`}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEventGallery(null)}
                  className="min-h-[42px] min-w-[42px] rounded-full bg-white/12 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer transition-colors"
                  aria-label="বন্ধ করুন"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Body: Grid of All Images OR Single Carousel View */}
            {eventGallery.viewMode === 'grid' ? (
              <div
                className="flex-1 overflow-y-auto p-4 sm:p-6"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="max-w-5xl mx-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {eventGallery.photos.map((photo, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() =>
                        setEventGallery((prev) =>
                          prev ? { ...prev, index: idx, viewMode: 'single' } : null
                        )
                      }
                      className="group relative rounded-2xl overflow-hidden border border-white/15 bg-slate-900 cursor-pointer"
                    >
                      <SafeImage
                        src={photo}
                        alt={`${eventGallery.title} ছবি ${idx + 1}`}
                        className="w-full h-64 sm:h-72 object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      />
                      <span className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-full bg-slate-950/75 text-white text-[11px] font-mono tabular-nums">
                        {idx + 1} / {eventGallery.photos.length}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                <div
                  className="relative flex-1 flex items-center justify-center px-3 sm:px-14 py-4 overflow-hidden"
                  onClick={(e) => e.stopPropagation()}
                >
                  {eventGallery.photos.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setEventGallery((prev) =>
                          prev
                            ? {
                                ...prev,
                                index:
                                  (prev.index - 1 + prev.photos.length) %
                                  prev.photos.length,
                              }
                            : null
                        )
                      }
                      className="absolute left-2 sm:left-5 z-10 w-11 h-11 rounded-full bg-slate-900/75 hover:bg-slate-800 border border-white/15 text-white flex items-center justify-center cursor-pointer transition-colors"
                      aria-label="আগের ছবি"
                    >
                      <ChevronLeft className="w-6 h-6" />
                    </button>
                  )}

                  <SafeImage
                    src={eventGallery.photos[eventGallery.index]}
                    alt={`${eventGallery.title} ছবি ${eventGallery.index + 1}`}
                    className="max-h-full max-w-full rounded-2xl object-contain shadow-2xl select-none"
                  />

                  {eventGallery.photos.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setEventGallery((prev) =>
                          prev
                            ? {
                                ...prev,
                                index: (prev.index + 1) % prev.photos.length,
                              }
                            : null
                        )
                      }
                      className="absolute right-2 sm:right-5 z-10 w-11 h-11 rounded-full bg-slate-900/75 hover:bg-slate-800 border border-white/15 text-white flex items-center justify-center cursor-pointer transition-colors"
                      aria-label="পরের ছবি"
                    >
                      <ChevronRight className="w-6 h-6" />
                    </button>
                  )}
                </div>

                {/* Bottom Thumbnails Strip for All Photos */}
                {eventGallery.photos.length > 1 && (
                  <div
                    className="px-4 py-3 border-t border-white/10 bg-slate-950/75 overflow-x-auto"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-center gap-2 min-w-max mx-auto">
                      {eventGallery.photos.map((photo, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() =>
                            setEventGallery((prev) =>
                              prev ? { ...prev, index: idx } : null
                            )
                          }
                          className={`w-14 h-14 rounded-xl overflow-hidden border-2 transition-all cursor-pointer shrink-0 ${
                            eventGallery.index === idx
                              ? 'border-[#17BFC8] scale-105 shadow-md shadow-cyan-500/30'
                              : 'border-white/20 opacity-60 hover:opacity-100'
                          }`}
                        >
                          <SafeImage
                            src={photo}
                            alt={`${eventGallery.title} থাম্বনেইল ${idx + 1}`}
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Formal Bengali Invoice / Bill Preview & PNG Download Modal */}
      {invoiceTarget && (
        <Suspense fallback={null}>
          <FinanceInvoiceModal
            open={true}
            onClose={() => setInvoiceTarget(null)}
            union={union}
            scopeTitle={invoiceTarget.scopeTitle}
            transactions={invoiceTarget.transactions}
            onToast={onToast}
          />
        </Suspense>
      )}
    </div>
  );
};
