import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Award,
  Ban,
  BarChart3,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Download,
  Edit3,
  FileText,
  GraduationCap,
  ImagePlus,
  LayoutGrid,
  ListChecks,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Upload,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { apiFetch, formatBdt, readFileAsResizedDataUrl, toBengaliDigits } from '../lib/api.ts';
import { NAV_SPRING, VIEW_TRANSITION, VIEW_VARIANTS } from '../lib/motionPresets.ts';
import {
  type AppUser,
  COMMITTEE_DESIGNATION_ORDER,
  type GalleryItem,
  type MeetingSchedule,
  type MonthlyFeeItem,
  type PolicyStep,
  type SchoolStudent,
  sortCommitteeMembers,
  type UnionDashboardPayload,
  type UnionEvent,
  type UnionInfo,
  type UnionMember,
  type UnionRankingEntry,
  type UnionSchool,
  type UnionTrainer,
  type UnionTransaction,
  type UserApprovalStatus,
  type UserRole,
} from '../types/bagishik.ts';
import { LogoBadge, SafeImage } from './CommonUI.tsx';

const FinanceInvoiceModal = lazy(() =>
  import('./FinanceInvoiceModal.tsx').then((m) => ({ default: m.FinanceInvoiceModal }))
);

export type AdminUnionTab =
  | 'info'
  | 'members'
  | 'trainers'
  | 'schools'
  | 'events'
  | 'finance'
  | 'meetings'
  | 'gallery'
  | 'policies'
  | 'users';

interface AdminUnionInspectorProps {
  unions: UnionInfo[];
  rankings: UnionRankingEntry[];
  selectedUnionId: string;
  onSelectUnion: (unionId: string) => void;
  unionDetail: UnionDashboardPayload | null;
  onRefreshUnion: (unionId: string) => Promise<void>;
  onRefreshOverview: () => Promise<void>;
  onToggleUnionBlock: (unionId: string) => Promise<void>;
  onToggleUserBlock: (userId: string) => Promise<void>;
  onToast: (type: 'success' | 'error', text: string) => void;
}

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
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

function MiniUnionBarSpark({
  ranking,
  isActive,
}: {
  ranking?: UnionRankingEntry;
  isActive: boolean;
}) {
  const vals = [
    { label: 'স্কুল', value: ranking?.schoolCount ?? 0, color: isActive ? '#FFFFFF' : '#6D4AFF' },
    { label: 'শিক্ষার্থী', value: ranking?.studentCount ?? 0, color: isActive ? '#E0E7FF' : '#0891B2' },
    { label: 'সদস্য', value: ranking?.memberCount ?? 0, color: isActive ? '#FDE68A' : '#059669' },
    { label: 'ইভেন্ট', value: ranking?.eventCount ?? 0, color: isActive ? '#FBCFE8' : '#E11D48' },
    { label: 'মিটিং', value: ranking?.meetingCount ?? 0, color: isActive ? '#A7F3D0' : '#D97706' },
  ];
  const maxVal = Math.max(1, ...vals.map((v) => v.value));

  return (
    <div
      className={`flex items-end gap-1 h-7 px-1.5 py-1 rounded-lg shrink-0 ${
        isActive ? 'bg-white/15' : 'bg-slate-100/90 dark:bg-[#0D101B]'
      }`}
      title={vals.map((v) => `${v.label}: ${v.value}`).join(' | ')}
    >
      {vals.map((v) => {
        const pct = v.value === 0 ? 14 : Math.max(20, Math.round((v.value / maxVal) * 100));
        return (
          <div
            key={v.label}
            style={{ height: `${pct}%`, backgroundColor: v.color }}
            className="w-1.5 rounded-t-sm transition-all duration-300"
          />
        );
      })}
    </div>
  );
}

export const AdminUnionInspector: React.FC<AdminUnionInspectorProps> = ({
  unions,
  rankings,
  selectedUnionId,
  onSelectUnion,
  unionDetail,
  onRefreshUnion,
  onRefreshOverview,
  onToggleUnionBlock,
  onToggleUserBlock,
  onToast,
}) => {
  const [viewMode, setViewMode] = useState<'inspector' | 'all_graphs'>('inspector');
  const [activeTab, setActiveTab] = useState<AdminUnionTab>('info');
  const [hoveredBarIdx, setHoveredBarIdx] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [deletingSchoolId, setDeletingSchoolId] = useState<string | null>(null);
  const [hiddenSchoolIds, setHiddenSchoolIds] = useState<Record<string, true>>({});
  const [invoiceOpen, setInvoiceOpen] = useState(false);

  useEffect(() => {
    setHiddenSchoolIds({});
  }, [selectedUnionId]);

  const rankingByUnion = useMemo(() => {
    const map = new Map<string, UnionRankingEntry>();
    for (const r of rankings) map.set(r.unionId, r);
    return map;
  }, [rankings]);

  const selectedRanking = rankingByUnion.get(selectedUnionId);

  const sortedMembers = useMemo(
    () => sortCommitteeMembers(unionDetail?.members || []),
    [unionDetail?.members]
  );

  const reloadBoth = async (targetId = selectedUnionId) => {
    await Promise.all([onRefreshUnion(targetId), onRefreshOverview()]);
  };

  // =========================================================================
  // 1. UNION INFO FORM STATE
  // =========================================================================
  const [unionForm, setUnionForm] = useState({
    name: '',
    logoUrl: '',
    contactFacebook: '',
    contactWhatsapp: '',
    contactEmergency: '',
  });

  useEffect(() => {
    if (unionDetail?.union) {
      setUnionForm({
        name: unionDetail.union.name,
        logoUrl: unionDetail.union.logoUrl,
        contactFacebook: unionDetail.union.contactFacebook,
        contactWhatsapp: unionDetail.union.contactWhatsapp,
        contactEmergency: unionDetail.union.contactEmergency,
      });
    }
  }, [unionDetail?.union]);

  const handleSaveUnionInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unionDetail) return;
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${unionDetail.union.id}`, {
        method: 'PATCH',
        body: JSON.stringify(unionForm),
      });
      onToast('success', 'ইউনিয়নের তথ্য ও যোগাযোগ মাধ্যম আপডেট হয়েছে!');
      await reloadBoth(unionDetail.union.id);
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'আপডেট করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  // =========================================================================
  // 2. MEMBERS CRUD STATE
  // =========================================================================
  const [showAddMember, setShowAddMember] = useState(false);
  const [newMemberCustomDes, setNewMemberCustomDes] = useState(false);
  const [newMember, setNewMember] = useState({
    name: '',
    designation: '',
    bloodGroup: 'O+',
    phone: '',
    photoUrl: '',
  });
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [editMemberCustomDes, setEditMemberCustomDes] = useState(false);
  const [editMemberForm, setEditMemberForm] = useState({
    name: '',
    designation: '',
    bloodGroup: 'O+',
    phone: '',
    photoUrl: '',
  });

  const handleCreateMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/members`, {
        method: 'POST',
        body: JSON.stringify(newMember),
      });
      setNewMember({ name: '', designation: '', bloodGroup: 'O+', phone: '', photoUrl: '' });
      setNewMemberCustomDes(false);
      setShowAddMember(false);
      onToast('success', 'নতুন সদস্য যুক্ত হয়েছে!');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'সদস্য যুক্ত করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMemberEdit = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/members/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(editMemberForm),
      });
      setEditingMemberId(null);
      onToast('success', 'সদস্যের তথ্য আপডেট হয়েছে!');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteMember = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/members/${id}`, { method: 'DELETE' });
      onToast('success', 'সদস্য মুছে ফেলা হয়েছে।');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  // =========================================================================
  // 2B. TRAINERS (প্রশিক্ষক) CRUD STATE
  // =========================================================================
  const [showAddTrainer, setShowAddTrainer] = useState(false);
  const [newTrainer, setNewTrainer] = useState({
    name: '',
    photoUrl: '',
    schoolName: '',
    studyingIn: '',
    phone: '',
  });
  const [editingTrainerId, setEditingTrainerId] = useState<string | null>(null);
  const [editTrainerForm, setEditTrainerForm] = useState({
    name: '',
    photoUrl: '',
    schoolName: '',
    studyingIn: '',
    phone: '',
  });

  const handleCreateTrainer = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/trainers`, {
        method: 'POST',
        body: JSON.stringify(newTrainer),
      });
      setNewTrainer({ name: '', photoUrl: '', schoolName: '', studyingIn: '', phone: '' });
      setShowAddTrainer(false);
      onToast('success', 'নতুন প্রশিক্ষক যুক্ত হয়েছে!');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'প্রশিক্ষক যুক্ত করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveTrainerEdit = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/trainers/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(editTrainerForm),
      });
      setEditingTrainerId(null);
      onToast('success', 'প্রশিক্ষকের তথ্য আপডেট হয়েছে!');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTrainer = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/trainers/${id}`, {
        method: 'DELETE',
      });
      if (editingTrainerId === id) setEditingTrainerId(null);
      onToast('success', 'প্রশিক্ষক মুছে ফেলা হয়েছে।');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  // =========================================================================
  // 3. SCHOOLS & STUDENTS CRUD STATE
  // =========================================================================
  const [showAddSchool, setShowAddSchool] = useState(false);
  const [newSchool, setNewSchool] = useState({
    schoolName: '',
    teacherOne: '',
    teacherTwo: '',
    address: '',
  });
  const [editingSchoolId, setEditingSchoolId] = useState<string | null>(null);
  const [editSchoolForm, setEditSchoolForm] = useState({
    schoolName: '',
    teacherOne: '',
    teacherTwo: '',
    address: '',
  });

  const [addingStudentForSchoolId, setAddingStudentForSchoolId] = useState<string | null>(null);
  const [newStudent, setNewStudent] = useState({
    name: '',
    className: '',
    guardianPhone: '',
    photoUrl: '',
  });
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [editStudentForm, setEditStudentForm] = useState({
    schoolId: '',
    name: '',
    className: '',
    guardianPhone: '',
    photoUrl: '',
  });

  const handleCreateSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/schools`, {
        method: 'POST',
        body: JSON.stringify(newSchool),
      });
      setNewSchool({ schoolName: '', teacherOne: '', teacherTwo: '', address: '' });
      setShowAddSchool(false);
      onToast('success', 'নতুন গীতা স্কুল যুক্ত হয়েছে!');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'স্কুল যুক্ত করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSchoolEdit = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/schools/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(editSchoolForm),
      });
      setEditingSchoolId(null);
      onToast('success', 'স্কুলের তথ্য আপডেট হয়েছে!');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSchool = async (id: string) => {
    if (deletingSchoolId) return;
    setDeletingSchoolId(id);
    setBusy(true);
    setHiddenSchoolIds((prev) => ({ ...prev, [id]: true }));
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/schools/${id}`, { method: 'DELETE' });
      onToast('success', 'স্কুল ও সংশ্লিষ্ট শিক্ষার্থী তালিকা মুছে ফেলা হয়েছে।');
      await reloadBoth();
    } catch (err: unknown) {
      setHiddenSchoolIds((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    } finally {
      setDeletingSchoolId(null);
      setBusy(false);
    }
  };

  const handleCreateStudent = async (e: React.FormEvent, schoolId: string) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/students`, {
        method: 'POST',
        body: JSON.stringify({ ...newStudent, schoolId }),
      });
      setNewStudent({ name: '', className: '', guardianPhone: '', photoUrl: '' });
      setAddingStudentForSchoolId(null);
      onToast('success', 'শিক্ষার্থী যুক্ত হয়েছে!');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'শিক্ষার্থী যুক্ত করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveStudentEdit = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/students/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(editStudentForm),
      });
      setEditingStudentId(null);
      onToast('success', 'শিক্ষার্থীর তথ্য আপডেট হয়েছে!');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteStudent = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/students/${id}`, { method: 'DELETE' });
      onToast('success', 'শিক্ষার্থী মুছে ফেলা হয়েছে।');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  // =========================================================================
  // 4. EVENTS CRUD STATE
  // =========================================================================
  const [showAddEvent, setShowAddEvent] = useState(false);
  const [newEvent, setNewEvent] = useState({
    title: '',
    description: '',
    eventDate: new Date().toISOString().slice(0, 10),
    photos: [] as string[],
  });
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [editEventForm, setEditEventForm] = useState({
    title: '',
    description: '',
    eventDate: '',
    isCompleted: true,
    photos: [] as string[],
  });

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/events`, {
        method: 'POST',
        body: JSON.stringify({ ...newEvent, isCompleted: true }),
      });
      setNewEvent({
        title: '',
        description: '',
        eventDate: new Date().toISOString().slice(0, 10),
        photos: [],
      });
      setShowAddEvent(false);
      onToast('success', 'নতুন ইভেন্ট যুক্ত হয়েছে!');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'ইভেন্ট যুক্ত করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEventEdit = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/events/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(editEventForm),
      });
      setEditingEventId(null);
      onToast('success', 'ইভেন্ট আপডেট হয়েছে!');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteEvent = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/events/${id}`, { method: 'DELETE' });
      onToast('success', 'ইভেন্ট মুছে ফেলা হয়েছে।');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  // =========================================================================
  // 5. FINANCE TRANSACTIONS CRUD STATE
  // =========================================================================
  const [showAddTx, setShowAddTx] = useState(false);
  const [newTx, setNewTx] = useState({
    txType: 'income' as 'income' | 'expense',
    category: 'event' as 'event' | 'donation' | 'monthly_fee' | 'other',
    eventId: '',
    sourceOrPurpose: '',
    remarks: '',
    amount: '',
    txDate: new Date().toISOString().slice(0, 10),
  });
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [editTxForm, setEditTxForm] = useState({
    txType: 'income' as 'income' | 'expense',
    sourceOrPurpose: '',
    remarks: '',
    amount: '',
    txDate: '',
  });

  const handleCreateTx = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/transactions`, {
        method: 'POST',
        body: JSON.stringify({
          ...newTx,
          eventId: newTx.eventId || null,
          amount: Number(newTx.amount) || 0,
        }),
      });
      setNewTx({
        txType: 'income',
        category: 'event',
        eventId: '',
        sourceOrPurpose: '',
        remarks: '',
        amount: '',
        txDate: new Date().toISOString().slice(0, 10),
      });
      setShowAddTx(false);
      onToast('success', 'নতুন আর্থিক হিসাব যুক্ত হয়েছে!');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'হিসাব যুক্ত করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveTxEdit = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/transactions/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...editTxForm,
          amount: Number(editTxForm.amount) || 0,
        }),
      });
      setEditingTxId(null);
      onToast('success', 'লেনদেন আপডেট হয়েছে!');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTx = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/transactions/${id}`, { method: 'DELETE' });
      onToast('success', 'লেনদেন মুছে ফেলা হয়েছে।');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  // =========================================================================
  // 6. MEETINGS CRUD STATE
  // =========================================================================
  const [showAddMeeting, setShowAddMeeting] = useState(false);
  const [newMeeting, setNewMeeting] = useState({
    title: '',
    scheduleType: 'meeting' as 'meeting' | 'event',
    meetingDate: new Date().toISOString().slice(0, 10),
    meetingTime: 'বিকাল ৪:০০ টা',
    venue: '',
    agenda: '',
  });
  const [editingMeetingId, setEditingMeetingId] = useState<string | null>(null);
  const [editMeetingForm, setEditMeetingForm] = useState({
    title: '',
    scheduleType: 'meeting' as 'meeting' | 'event',
    meetingDate: '',
    meetingTime: '',
    venue: '',
    agenda: '',
    isCompleted: false,
  });

  const handleCreateMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/meetings`, {
        method: 'POST',
        body: JSON.stringify(newMeeting),
      });
      setNewMeeting({
        title: '',
        scheduleType: 'meeting',
        meetingDate: new Date().toISOString().slice(0, 10),
        meetingTime: 'বিকাল ৪:০০ টা',
        venue: '',
        agenda: '',
      });
      setShowAddMeeting(false);
      onToast('success', 'মিটিং সিডিউল যুক্ত হয়েছে!');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'সিডিউল যুক্ত করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMeetingEdit = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/meetings/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(editMeetingForm),
      });
      setEditingMeetingId(null);
      onToast('success', 'মিটিং সিডিউল আপডেট হয়েছে!');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleMeetingCompleted = async (m: MeetingSchedule) => {
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/meetings/${m.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isCompleted: !m.isCompleted }),
      });
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'আপডেট করা যায়নি।');
    }
  };

  const handleDeleteMeeting = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/meetings/${id}`, { method: 'DELETE' });
      onToast('success', 'মিটিং সিডিউল মুছে ফেলা হয়েছে।');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  // =========================================================================
  // 7. GALLERY CRUD STATE
  // =========================================================================
  const [newGallery, setNewGallery] = useState({ imageUrl: '', caption: '' });
  const [editingGalleryId, setEditingGalleryId] = useState<string | null>(null);
  const [editGalleryCaption, setEditGalleryCaption] = useState('');

  const handleCreateGallery = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/gallery`, {
        method: 'POST',
        body: JSON.stringify(newGallery),
      });
      setNewGallery({ imageUrl: '', caption: '' });
      onToast('success', 'গ্যালারিতে ছবি যুক্ত হয়েছে!');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'ছবি যুক্ত করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveGalleryEdit = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/gallery/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ caption: editGalleryCaption }),
      });
      setEditingGalleryId(null);
      onToast('success', 'ছবির ক্যাপশন আপডেট হয়েছে!');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteGallery = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/gallery/${id}`, { method: 'DELETE' });
      onToast('success', 'ছবি মুছে ফেলা হয়েছে।');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  // =========================================================================
  // 8. POLICIES & MONTHLY FEES CRUD STATE
  // =========================================================================
  const [newPolicy, setNewPolicy] = useState({ title: '', description: '' });
  const [editingPolicyId, setEditingPolicyId] = useState<string | null>(null);
  const [editPolicyForm, setEditPolicyForm] = useState({ stepNumber: 1, title: '', description: '' });

  const [newFee, setNewFee] = useState({
    memberName: '',
    phone: '',
    monthName: BENGALI_MONTHS[new Date().getMonth()] || 'জানুয়ারি',
    year: new Date().getFullYear(),
    amount: '100',
    status: 'paid' as 'paid' | 'due',
  });
  const [editingFeeId, setEditingFeeId] = useState<string | null>(null);
  const [editFeeForm, setEditFeeForm] = useState({
    memberName: '',
    phone: '',
    monthName: '',
    year: new Date().getFullYear(),
    amount: '100',
    status: 'paid' as 'paid' | 'due',
  });

  const handleCreatePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/policies`, {
        method: 'POST',
        body: JSON.stringify(newPolicy),
      });
      setNewPolicy({ title: '', description: '' });
      onToast('success', 'নীতিমালা ধাপ যুক্ত হয়েছে!');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'যুক্ত করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleSavePolicyEdit = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/policies/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(editPolicyForm),
      });
      setEditingPolicyId(null);
      onToast('success', 'নীতিমালা আপডেট হয়েছে!');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePolicy = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/policies/${id}`, { method: 'DELETE' });
      onToast('success', 'নীতিমালা মুছে ফেলা হয়েছে।');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateFee = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/monthly-fees`, {
        method: 'POST',
        body: JSON.stringify({ ...newFee, amount: Number(newFee.amount) || 0 }),
      });
      setNewFee({
        memberName: '',
        phone: '',
        monthName: BENGALI_MONTHS[new Date().getMonth()] || 'জানুয়ারি',
        year: new Date().getFullYear(),
        amount: '100',
        status: 'paid',
      });
      onToast('success', 'মাসিক ফি যুক্ত হয়েছে!');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'যুক্ত করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleFeeStatus = async (fee: MonthlyFeeItem) => {
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/monthly-fees/${fee.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: fee.status === 'paid' ? 'due' : 'paid' }),
      });
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'আপডেট ব্যর্থ হয়েছে।');
    }
  };

  const handleSaveFeeEdit = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/monthly-fees/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ ...editFeeForm, amount: Number(editFeeForm.amount) || 0 }),
      });
      setEditingFeeId(null);
      onToast('success', 'মাসিক ফি আপডেট হয়েছে!');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteFee = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/monthly-fees/${id}`, { method: 'DELETE' });
      onToast('success', 'ফি রেকর্ড মুছে ফেলা হয়েছে।');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  // =========================================================================
  // 9. USERS EDIT & DELETE STATE
  // =========================================================================
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editUserForm, setEditUserForm] = useState<{
    name: string;
    designation: string;
    phone: string;
    role: UserRole;
  }>({ name: '', designation: '', phone: '', role: 'user' });

  const handleSaveUserEdit = async (id: string) => {
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(editUserForm),
      });
      setEditingUserId(null);
      onToast('success', 'অ্যাকাউন্ট তথ্য ও রোল আপডেট হয়েছে!');
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'আপডেট ব্যর্থ হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const handleUserApproval = async (id: string, approvalStatus: UserApprovalStatus) => {
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/users/${id}/approval`, {
        method: 'PATCH',
        body: JSON.stringify({ approvalStatus }),
      });
      onToast(
        'success',
        approvalStatus === 'approved'
          ? 'ইউজার অ্যাকাউন্ট অনুমোদিত হয়েছে!'
          : 'ইউজার আবেদন বাতিল করা হয়েছে।'
      );
      await reloadBoth();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'অনুমোদন পরিবর্তন ব্যর্থ হয়েছে।');
    } finally {
      setBusy(false);
    }
  };

  const [confirmAction, setConfirmAction] = useState<
    | { type: 'reset_union' }
    | { type: 'delete_user'; user: AppUser }
    | null
  >(null);

  const clearUnionClientCaches = (unionId: string) => {
    try {
      localStorage.removeItem(`bagishik_admin_union_v1_${unionId}`);
      localStorage.removeItem(`bagishik_union_dashboard_v1_${unionId}`);
      localStorage.removeItem('bagishik_admin_overview_v1');
      localStorage.removeItem('bagishik_admin_users_v1');
      localStorage.removeItem('bagishik_bootstrap_cache_v1');
    } catch {
      // ignore storage errors
    }
  };

  const executeResetUnion = async () => {
    setBusy(true);
    try {
      await apiFetch(`/api/main-admin/unions/${selectedUnionId}/reset`, { method: 'POST' });
      clearUnionClientCaches(selectedUnionId);
      setConfirmAction(null);
      onToast(
        'success',
        'ইউনিয়নের সকল ডেটা মুছে ফেলা হয়েছে এবং রেজিস্টার পেজে এটি অনিবন্ধিত হিসেবে সেট হয়েছে।'
      );
      await reloadBoth(selectedUnionId);
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'ইউনিয়ন রিসেট করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const executeDeleteUser = async (target: AppUser) => {
    setBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; unionReset?: boolean }>(
        `/api/main-admin/unions/${selectedUnionId}/users/${target.id}`,
        { method: 'DELETE' }
      );
      clearUnionClientCaches(selectedUnionId);
      setConfirmAction(null);
      if (res.unionReset) {
        onToast(
          'success',
          'ইউনিয়ন এডমিন ও উক্ত ইউনিয়নের সকল ডেটা মুছে ফেলা হয়েছে। ইউনিয়নটি এখন অনিবন্ধিত।'
        );
      } else {
        onToast('success', 'অ্যাকাউন্ট মুছে ফেলা হয়েছে।');
      }
      await reloadBoth(selectedUnionId);
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteUser = (target: AppUser) => {
    if (target.role === 'union_admin') {
      setConfirmAction({ type: 'delete_user', user: target });
      return;
    }
    void executeDeleteUser(target);
  };

  // =========================================================================
  // COMPUTED ANALYTICS & CHARTS FOR SELECTED UNION
  // =========================================================================
  const unionAnalytics = useMemo(() => {
    if (!unionDetail) return null;
    const totalIncome = unionDetail.transactions
      .filter((t) => t.txType === 'income')
      .reduce((s, t) => s + Number(t.amount || 0), 0);
    const totalExpense = unionDetail.transactions
      .filter((t) => t.txType === 'expense')
      .reduce((s, t) => s + Number(t.amount || 0), 0);
    const balance = totalIncome - totalExpense;
    const paidFees = unionDetail.monthlyFees.filter((f) => f.status === 'paid').length;
    const dueFees = unionDetail.monthlyFees.filter((f) => f.status === 'due').length;

    const activityBars: Array<{
      label: string;
      value: number;
      color: string;
      tab: AdminUnionTab;
    }> = [
      { label: 'সদস্য', value: unionDetail.members.length, color: '#6D4AFF', tab: 'members' },
      { label: 'প্রশিক্ষক', value: (unionDetail.trainers || []).length, color: '#0D9488', tab: 'trainers' },
      { label: 'স্কুল', value: unionDetail.schools.length, color: '#0891B2', tab: 'schools' },
      { label: 'শিক্ষার্থী', value: unionDetail.students.length, color: '#059669', tab: 'schools' },
      { label: 'ইভেন্ট', value: unionDetail.events.length, color: '#E11D48', tab: 'events' },
      { label: 'মিটিং', value: unionDetail.meetings.length, color: '#D97706', tab: 'meetings' },
      { label: 'গ্যালারি', value: unionDetail.gallery.length, color: '#8B5CF6', tab: 'gallery' },
      { label: 'অ্যাকাউন্ট', value: unionDetail.unionUsers.length, color: '#2563EB', tab: 'users' },
    ];

    const maxActivity = Math.max(1, ...activityBars.map((b) => b.value));
    const maxFinance = Math.max(1, totalIncome, totalExpense, Math.abs(balance));

    return {
      totalIncome,
      totalExpense,
      balance,
      paidFees,
      dueFees,
      activityBars,
      maxActivity,
      maxFinance,
    };
  }, [unionDetail]);

  const inputCls =
    'w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D101B] text-xs outline-none focus:border-[#6D4AFF]';

  // Reset inline editing states cleanly on union change
  useEffect(() => {
    setEditingMemberId(null);
    setEditingTrainerId(null);
    setShowAddTrainer(false);
    setEditingSchoolId(null);
    setEditingStudentId(null);
    setAddingStudentForSchoolId(null);
    setEditingEventId(null);
    setEditingTxId(null);
    setEditingMeetingId(null);
    setEditingGalleryId(null);
    setEditingPolicyId(null);
    setEditingFeeId(null);
    setEditingUserId(null);
  }, [selectedUnionId]);

  return (
    <div className="space-y-4">
      {/* Top Mode Bar */}
      <div className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#6D4AFF] to-[#8B5CF6] text-white flex items-center justify-center shrink-0">
            <BarChart3 className="w-4 h-4" />
          </div>
          <div>
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">
              প্রতিটি ইউনিয়নের আলাদা গ্রাফ চার্ট ও পূর্ণাঙ্গ এডিট কন্ট্রোল
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              যেকোনো ইউনিয়নে ক্লিক করে আলাদা গ্রাফ, তথ্য দেখা এবং সরাসরি মেইন এডমিন থেকে এডিট করুন
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-[#0D101B] p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setViewMode('inspector')}
            className={`relative px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              viewMode === 'inspector'
                ? 'text-white'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {viewMode === 'inspector' && (
              <motion.span
                layoutId="inspector-view-mode-pill"
                transition={NAV_SPRING}
                className="absolute inset-0 rounded-lg bg-[#6D4AFF] shadow-xs"
              />
            )}
            <Edit3 className="relative z-10 w-3.5 h-3.5" />
            <span className="relative z-10">বিস্তারিত ও এডিট</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('all_graphs')}
            className={`relative px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              viewMode === 'all_graphs'
                ? 'text-white'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {viewMode === 'all_graphs' && (
              <motion.span
                layoutId="inspector-view-mode-pill"
                transition={NAV_SPRING}
                className="absolute inset-0 rounded-lg bg-[#6D4AFF] shadow-xs"
              />
            )}
            <LayoutGrid className="relative z-10 w-3.5 h-3.5" />
            <span className="relative z-10">সব ১৩টি ইউনিয়ন গ্রাফ ({toBengaliDigits(unions.length)})</span>
          </button>
        </div>
      </div>

      <AnimatePresence mode="wait">
      {/* MODE A: ALL 13 UNIONS INDIVIDUAL GRAPH GRID */}
      {viewMode === 'all_graphs' ? (
        <motion.div
          key="inspector-all-graphs"
          variants={VIEW_VARIANTS}
          initial="initial"
          animate="animate"
          exit="exit"
          transition={VIEW_TRANSITION}
          className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4"
        >
          {unions.map((u) => {
            const r = rankingByUnion.get(u.id);
            const bars = [
              { label: 'সদস্য', val: r?.memberCount ?? 0, color: '#6D4AFF' },
              { label: 'স্কুল', val: r?.schoolCount ?? 0, color: '#0891B2' },
              { label: 'শিক্ষার্থী', val: r?.studentCount ?? 0, color: '#059669' },
              { label: 'ইভেন্ট', val: r?.eventCount ?? 0, color: '#E11D48' },
              { label: 'মিটিং', val: r?.meetingCount ?? 0, color: '#D97706' },
            ];
            const maxBar = Math.max(1, ...bars.map((b) => b.val));
            const inc = r?.totalIncome ?? 0;
            const exp = r?.totalExpense ?? 0;
            const maxFin = Math.max(1, inc, exp);
            const isSelected = selectedUnionId === u.id;

            return (
              <div
                key={u.id}
                className={`rounded-2xl border p-4 bg-white dark:bg-[#151828] space-y-3 transition-all ${
                  isSelected
                    ? 'border-[#6D4AFF] ring-2 ring-[#6D4AFF]/20'
                    : 'border-slate-200/80 dark:border-slate-800 hover:border-[#6D4AFF]/50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <LogoBadge src={u.logoUrl} alt={u.name} sizeClass="w-9 h-9" />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {u.name}
                      </p>
                      <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                        র‍্যাংক #{r?.rank ?? u.serialNo} · স্কোর {r?.score ?? 0} ·{' '}
                        {u.isBlocked ? 'ব্লক করা' : u.isClaimed ? 'সক্রিয়' : 'অনিবন্ধিত'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleUnionBlock(u.id)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-semibold shrink-0 cursor-pointer ${
                      u.isBlocked
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                        : 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400'
                    }`}
                  >
                    {u.isBlocked ? 'আনব্লক' : 'ব্লক'}
                  </button>
                </div>

                {/* Individual Union 5-Column Graph */}
                <div className="rounded-xl bg-slate-50 dark:bg-[#0D101B] p-3 border border-slate-100 dark:border-slate-800/80">
                  <div className="flex items-end justify-between gap-2 h-24 pt-3">
                    {bars.map((b) => {
                      const pct = b.val === 0 ? 6 : Math.max(14, Math.round((b.val / maxBar) * 100));
                      return (
                        <div key={b.label} className="flex-1 flex flex-col items-center justify-end h-full">
                          <span className="text-[10px] font-mono font-bold tabular-nums text-slate-700 dark:text-slate-300 mb-1">
                            {b.val}
                          </span>
                          <div className="w-full flex-1 flex items-end justify-center">
                            <div
                              style={{ height: `${pct}%`, backgroundColor: b.color }}
                              className="w-4/5 max-w-[26px] rounded-t-md transition-all duration-300"
                            />
                          </div>
                          <span className="text-[10px] text-slate-500 mt-1 truncate max-w-full">
                            {b.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Financial Mini Graph */}
                <div className="space-y-1.5 text-[11px] font-mono tabular-nums">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-emerald-600 font-semibold">আয়: {formatBdt(inc)}</span>
                    <span className="text-rose-600 font-semibold">ব্যয়: {formatBdt(exp)}</span>
                  </div>
                  <div className="space-y-1">
                    <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full"
                        style={{ width: `${inc === 0 ? 2 : Math.max(8, Math.round((inc / maxFin) * 100))}%` }}
                      />
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-rose-500 rounded-full"
                        style={{ width: `${exp === 0 ? 2 : Math.max(8, Math.round((exp / maxFin) * 100))}%` }}
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onSelectUnion(u.id);
                    setViewMode('inspector');
                  }}
                  className="w-full min-h-[36px] rounded-xl bg-gradient-to-r from-[#6D4AFF] to-[#8B5CF6] text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer hover:opacity-95"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>তথ্য দেখুন ও এডিট করুন</span>
                </button>
              </div>
            );
          })}
        </motion.div>
      ) : (
        /* MODE B: MASTER-DETAIL UNION INSPECTOR & FULL EDITOR */
        <motion.div
          key="inspector-detail"
          variants={VIEW_VARIANTS}
          initial="initial"
          animate="animate"
          exit="exit"
          transition={VIEW_TRANSITION}
          className="grid grid-cols-1 lg:grid-cols-12 gap-5"
        >
          {/* Left Column: 13 Unions with Individual Mini Bar Graphs */}
          <div className="lg:col-span-4 space-y-2">
            {unions.map((u) => {
              const r = rankingByUnion.get(u.id);
              const isSelected = selectedUnionId === u.id;
              return (
                <div
                  key={u.id}
                  className={`rounded-2xl border p-3 flex items-center justify-between gap-2 transition-all ${
                    isSelected
                      ? 'bg-gradient-to-r from-[#6D4AFF] to-[#8B5CF6] text-white border-transparent shadow-md shadow-indigo-500/20'
                      : 'bg-white dark:bg-[#151828] border-slate-200/80 dark:border-slate-800 hover:border-[#6D4AFF]/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectUnion(u.id)}
                    className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                  >
                    <LogoBadge src={u.logoUrl} alt={u.name} sizeClass="w-8 h-8" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold truncate">{u.name}</p>
                      <p className="text-[11px] opacity-85 font-mono tabular-nums truncate">
                        {u.isBlocked ? 'ব্লক করা' : u.isClaimed ? 'সক্রিয়' : 'অনিবন্ধিত'} · স্কোর {r?.score ?? 0}
                      </p>
                    </div>
                  </button>

                  <MiniUnionBarSpark ranking={r} isActive={isSelected} />

                  <button
                    type="button"
                    onClick={() => onToggleUnionBlock(u.id)}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold shrink-0 cursor-pointer ${
                      u.isBlocked
                        ? 'bg-emerald-500 text-white'
                        : isSelected
                        ? 'bg-white/20 text-white hover:bg-white/30'
                        : 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400'
                    }`}
                  >
                    {u.isBlocked ? 'আনব্লক' : 'ব্লক'}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Right Column: Selected Union Graphs + 9 Separate View & Edit Tabs */}
          <div className="lg:col-span-8 bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 space-y-5 shadow-xs">
            {!unionDetail || !unionAnalytics ? (
              <p className="text-sm text-slate-500">ইউনিয়ন তথ্য লোড হচ্ছে...</p>
            ) : (
              <>
                {/* Selected Union Header */}
                <div className="flex items-center justify-between flex-wrap gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-3">
                    <LogoBadge
                      src={unionDetail.union.logoUrl}
                      alt={unionDetail.union.name}
                      sizeClass="w-12 h-12"
                    />
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                          {unionDetail.union.name}
                        </h3>
                        <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-md bg-indigo-50 text-[#6D4AFF] dark:bg-indigo-950/60 dark:text-indigo-300">
                          র‍্যাংক #{selectedRanking?.rank ?? unionDetail.union.serialNo}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                        সদস্য: {unionDetail.members.length} · স্কুল: {unionDetail.schools.length} · শিক্ষার্থী:{' '}
                        {unionDetail.students.length} · ইভেন্ট: {unionDetail.events.length} · স্কোর:{' '}
                        {selectedRanking?.score ?? 0}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setConfirmAction({ type: 'reset_union' })}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 hover:bg-amber-100 cursor-pointer"
                      title="ইউনিয়নের সব ডেটা মুছে পুনরায় অনিবন্ধিত করুন"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>ইউনিয়ন রিসেট</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleUnionBlock(unionDetail.union.id)}
                      className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                        unionDetail.union.isBlocked
                          ? 'bg-emerald-600 text-white'
                          : 'bg-rose-600 text-white'
                      }`}
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>
                        {unionDetail.union.isBlocked
                          ? 'ইউনিয়ন আনব্লক করুন'
                          : 'ইউনিয়ন ব্লক করুন'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* DEDICATED INDIVIDUAL GRAPHS FOR CLICKED UNION */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
                  {/* Chart 1: Interactive Activity Column Graph */}
                  <div className="xl:col-span-7 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0D101B] p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                          একক ইউনিয়ন কার্যক্রম গ্রাফ চার্ট
                        </p>
                        <p className="text-[11px] text-slate-500">
                          যেকোনো বারে ক্লিক করলে সংশ্লিষ্ট সেকশন ওপেন হবে
                        </p>
                      </div>
                      {hoveredBarIdx !== null && unionAnalytics.activityBars[hoveredBarIdx] && (
                        <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-md bg-white dark:bg-[#151828] border border-slate-200 dark:border-slate-700 text-[#6D4AFF]">
                          {unionAnalytics.activityBars[hoveredBarIdx].label}:{' '}
                          {unionAnalytics.activityBars[hoveredBarIdx].value}
                        </span>
                      )}
                    </div>

                    <div className="relative h-40 pt-4 pb-1 flex items-end gap-2.5 border-b border-slate-200 dark:border-slate-800">
                      {/* Horizontal Guide Lines */}
                      <div className="pointer-events-none absolute inset-x-0 top-4 bottom-6 flex flex-col justify-between">
                        <div className="border-t border-dashed border-slate-200/80 dark:border-slate-800" />
                        <div className="border-t border-dashed border-slate-200/80 dark:border-slate-800" />
                        <div className="border-t border-dashed border-slate-200/80 dark:border-slate-800" />
                      </div>

                      {unionAnalytics.activityBars.map((bar, idx) => {
                        const pct =
                          bar.value === 0
                            ? 6
                            : Math.max(12, Math.round((bar.value / unionAnalytics.maxActivity) * 100));
                        const isHovered = hoveredBarIdx === idx;
                        return (
                          <button
                            key={bar.label}
                            type="button"
                            onMouseEnter={() => setHoveredBarIdx(idx)}
                            onMouseLeave={() => setHoveredBarIdx(null)}
                            onClick={() => setActiveTab(bar.tab)}
                            className="relative z-10 flex-1 h-full flex flex-col items-center justify-end group cursor-pointer"
                          >
                            <span className="text-[11px] font-mono font-bold tabular-nums text-slate-700 dark:text-slate-200 mb-1">
                              {bar.value}
                            </span>
                            <div className="w-full flex-1 flex items-end justify-center">
                              <div
                                style={{
                                  height: `${pct}%`,
                                  backgroundColor: bar.color,
                                }}
                                className={`w-full max-w-[30px] rounded-t-lg transition-all duration-300 ${
                                  isHovered ? 'opacity-100 scale-x-105 shadow-md' : 'opacity-90'
                                }`}
                              />
                            </div>
                            <span className="text-[10px] font-medium text-slate-600 dark:text-slate-400 mt-1.5 truncate max-w-full">
                              {bar.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Chart 2: Financial Flow Graph for Clicked Union */}
                  <div className="xl:col-span-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0D101B] p-4 flex flex-col justify-between space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                          আর্থিক ও ফি প্রবাহ গ্রাফ
                        </p>
                        <p className="text-[11px] text-slate-500">আয়, ব্যয় ও মাসিক ফি অনুপাত</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveTab('finance')}
                        className="text-[11px] font-semibold text-[#6D4AFF] hover:underline cursor-pointer"
                      >
                        বিস্তারিত →
                      </button>
                    </div>

                    <div className="space-y-2.5 text-xs font-mono tabular-nums">
                      <div>
                        <div className="flex justify-between mb-1">
                          <span className="text-slate-600 dark:text-slate-300">মোট আয়</span>
                          <span className="font-bold text-emerald-600">
                            {formatBdt(unionAnalytics.totalIncome)}
                          </span>
                        </div>
                        <div className="h-2.5 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                            style={{
                              width: `${
                                unionAnalytics.totalIncome === 0
                                  ? 3
                                  : Math.max(8, Math.round((unionAnalytics.totalIncome / unionAnalytics.maxFinance) * 100))
                              }%`,
                            }}
                          />
                        </div>
                      </div>

                      <div>
                        <div className="flex justify-between mb-1">
                          <span className="text-slate-600 dark:text-slate-300">মোট ব্যয়</span>
                          <span className="font-bold text-rose-600">
                            {formatBdt(unionAnalytics.totalExpense)}
                          </span>
                        </div>
                        <div className="h-2.5 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-rose-500 transition-all duration-300"
                            style={{
                              width: `${
                                unionAnalytics.totalExpense === 0
                                  ? 3
                                  : Math.max(8, Math.round((unionAnalytics.totalExpense / unionAnalytics.maxFinance) * 100))
                              }%`,
                            }}
                          />
                        </div>
                      </div>

                      <div>
                        <div className="flex justify-between mb-1">
                          <span className="text-slate-600 dark:text-slate-300">নিট ব্যালেন্স</span>
                          <span className="font-bold text-indigo-600 dark:text-indigo-400">
                            {formatBdt(unionAnalytics.balance)}
                          </span>
                        </div>
                        <div className="h-2.5 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#6D4AFF] transition-all duration-300"
                            style={{
                              width: `${
                                unionAnalytics.balance === 0
                                  ? 3
                                  : Math.max(8, Math.round((Math.abs(unionAnalytics.balance) / unionAnalytics.maxFinance) * 100))
                              }%`,
                            }}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between text-[11px]">
                      <span className="text-slate-500">
                        মাসিক ফি: <strong className="text-emerald-600">{unionAnalytics.paidFees} পরিশোধ</strong> /{' '}
                        <strong className="text-amber-600">{unionAnalytics.dueFees} বকেয়া</strong>
                      </span>
                      <span className="font-mono text-slate-500">
                        নীতি: {unionDetail.policies.length}
                      </span>
                    </div>
                  </div>
                </div>

                {/* 10 SEPARATE TABS FOR FULL VIEW & EDIT */}
                <div className="flex flex-wrap gap-1.5 border-b border-slate-100 dark:border-slate-800 pb-3">
                  {[
                    { k: 'info', l: 'তথ্য ও যোগাযোগ', icon: Building2 },
                    { k: 'members', l: `সদস্য (${unionDetail.members.length})`, icon: Users },
                    {
                      k: 'trainers',
                      l: `প্রশিক্ষক (${(unionDetail.trainers || []).length})`,
                      icon: Award,
                    },
                    {
                      k: 'schools',
                      l: `স্কুল (${unionDetail.schools.length}) / শিক্ষার্থী (${unionDetail.students.length})`,
                      icon: GraduationCap,
                    },
                    { k: 'events', l: `ইভেন্ট (${unionDetail.events.length})`, icon: Calendar },
                    { k: 'finance', l: `হিসাব (${unionDetail.transactions.length})`, icon: Wallet },
                    { k: 'meetings', l: `মিটিং (${unionDetail.meetings.length})`, icon: ListChecks },
                    { k: 'gallery', l: `গ্যালারি (${unionDetail.gallery.length})`, icon: ImagePlus },
                    {
                      k: 'policies',
                      l: `নীতিমালা ও ফি (${unionDetail.policies.length + unionDetail.monthlyFees.length})`,
                      icon: FileText,
                    },
                    { k: 'users', l: `অ্যাকাউন্ট (${unionDetail.unionUsers.length})`, icon: Users },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    const isTabActive = activeTab === tab.k;
                    return (
                      <button
                        key={tab.k}
                        type="button"
                        onClick={() => setActiveTab(tab.k as AdminUnionTab)}
                        className={`relative px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                          isTabActive
                            ? 'text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-700'
                        }`}
                      >
                        {isTabActive && (
                          <motion.span
                            layoutId="admin-union-inner-tab-pill"
                            transition={NAV_SPRING}
                            className="absolute inset-0 rounded-xl bg-[#6D4AFF] shadow-xs"
                          />
                        )}
                        <Icon className="relative z-10 w-3.5 h-3.5" />
                        <span className="relative z-10">{tab.l}</span>
                      </button>
                    );
                  })}
                </div>

                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeTab}
                    variants={VIEW_VARIANTS}
                    initial="initial"
                    animate="animate"
                    exit="exit"
                    transition={VIEW_TRANSITION}
                  >
                {/* =========================================================
                    TAB 1: UNION INFO & CONTACTS (VIEW + EDIT)
                   ========================================================= */}
                {activeTab === 'info' && (
                  <form onSubmit={handleSaveUnionInfo} className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          ইউনিয়নের নাম
                        </label>
                        <input
                          value={unionForm.name}
                          onChange={(e) => setUnionForm({ ...unionForm, name: e.target.value })}
                          className={inputCls}
                          required
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          লোগো ইউআরএল বা আপলোড
                        </label>
                        <div className="flex gap-2">
                          <input
                            value={unionForm.logoUrl}
                            onChange={(e) => setUnionForm({ ...unionForm, logoUrl: e.target.value })}
                            className={inputCls}
                            placeholder="https://..."
                          />
                          <label className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-xs font-semibold cursor-pointer inline-flex items-center gap-1 shrink-0">
                            <Upload className="w-3.5 h-3.5" />
                            <span>আপলোড</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                try {
                                  const dataUrl = await readFileAsResizedDataUrl(file, 420);
                                  setUnionForm((prev) => ({ ...prev, logoUrl: dataUrl }));
                                } catch (err: unknown) {
                                  onToast('error', err instanceof Error ? err.message : 'ছবি প্রসেস ব্যর্থ');
                                }
                              }}
                            />
                          </label>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          ফেসবুক পেজ লিংক
                        </label>
                        <input
                          value={unionForm.contactFacebook}
                          onChange={(e) =>
                            setUnionForm({ ...unionForm, contactFacebook: e.target.value })
                          }
                          className={inputCls}
                          placeholder="https://facebook.com/..."
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          হোয়াটসঅ্যাপ নাম্বার
                        </label>
                        <input
                          value={unionForm.contactWhatsapp}
                          onChange={(e) =>
                            setUnionForm({ ...unionForm, contactWhatsapp: e.target.value })
                          }
                          className={`${inputCls} font-mono`}
                          placeholder="+8801..."
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                          জরুরি মোবাইল নাম্বার
                        </label>
                        <input
                          value={unionForm.contactEmergency}
                          onChange={(e) =>
                            setUnionForm({ ...unionForm, contactEmergency: e.target.value })
                          }
                          className={`${inputCls} font-mono`}
                          placeholder="01..."
                        />
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={busy}
                        className="min-h-[38px] px-4 py-2 rounded-xl bg-[#6D4AFF] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>ইউনিয়ন তথ্য সংরক্ষণ করুন</span>
                      </button>
                    </div>
                  </form>
                )}

                {/* =========================================================
                    TAB 2: MEMBERS (VIEW + ADD + EDIT + DELETE)
                   ========================================================= */}
                {activeTab === 'members' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                        মোট সদস্য: {unionDetail.members.length} জন
                      </p>
                      <button
                        type="button"
                        onClick={() => setShowAddMember((v) => !v)}
                        className="px-3 py-1.5 rounded-xl bg-[#6D4AFF] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{showAddMember ? 'বন্ধ করুন' : 'নতুন সদস্য যুক্ত'}</span>
                      </button>
                    </div>

                    {showAddMember && (
                      <form
                        onSubmit={handleCreateMember}
                        className="p-3.5 rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/40 dark:bg-[#0D101B] grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                      >
                        <input
                          placeholder="সদস্যের নাম *"
                          value={newMember.name}
                          onChange={(e) => setNewMember({ ...newMember, name: e.target.value })}
                          className={inputCls}
                          required
                        />
                        <div className="space-y-1.5">
                          <select
                            value={newMemberCustomDes ? '__custom__' : newMember.designation}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === '__custom__') {
                                setNewMemberCustomDes(true);
                                setNewMember({ ...newMember, designation: '' });
                              } else {
                                setNewMemberCustomDes(false);
                                setNewMember({ ...newMember, designation: val });
                              }
                            }}
                            className={inputCls}
                            required={!newMemberCustomDes}
                          >
                            <option value="">পদবী নির্বাচন করুন *</option>
                            {COMMITTEE_DESIGNATION_ORDER.map((title, idx) => (
                              <option key={title} value={title}>
                                {toBengaliDigits(idx + 1)}. {title}
                              </option>
                            ))}
                            <option value="__custom__">+ অন্যান্য পদবী (নিজে লিখুন)</option>
                          </select>
                          {newMemberCustomDes && (
                            <input
                              placeholder="অন্যান্য পদবী লিখুন *"
                              value={newMember.designation}
                              onChange={(e) =>
                                setNewMember({ ...newMember, designation: e.target.value })
                              }
                              className={inputCls}
                              required
                            />
                          )}
                        </div>
                        <input
                          placeholder="মোবাইল নাম্বার *"
                          value={newMember.phone}
                          onChange={(e) => setNewMember({ ...newMember, phone: e.target.value })}
                          className={`${inputCls} font-mono`}
                          required
                        />
                        <select
                          value={newMember.bloodGroup}
                          onChange={(e) =>
                            setNewMember({ ...newMember, bloodGroup: e.target.value })
                          }
                          className={inputCls}
                        >
                          {BLOOD_GROUPS.map((bg) => (
                            <option key={bg} value={bg}>
                              রক্তের গ্রুপ: {bg}
                            </option>
                          ))}
                        </select>
                        <div className="sm:col-span-2 flex flex-wrap items-center gap-2">
                          <input
                            placeholder="ছবির লিংক (ঐচ্ছিক)"
                            value={newMember.photoUrl}
                            onChange={(e) =>
                              setNewMember({ ...newMember, photoUrl: e.target.value })
                            }
                            className={`${inputCls} flex-1`}
                          />
                          <label className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold cursor-pointer inline-flex items-center gap-1">
                            <Upload className="w-3.5 h-3.5" />
                            <span>ছবি</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={async (e) => {
                                const f = e.target.files?.[0];
                                if (!f) return;
                                const dataUrl = await readFileAsResizedDataUrl(f, 400);
                                setNewMember((prev) => ({ ...prev, photoUrl: dataUrl }));
                              }}
                            />
                          </label>
                          <button
                            type="submit"
                            disabled={busy}
                            className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                          >
                            সংরক্ষণ
                          </button>
                        </div>
                      </form>
                    )}

                    <div className="space-y-2.5 max-h-[500px] overflow-y-auto pr-1">
                      {sortedMembers.length === 0 ? (
                        <p className="text-xs text-slate-500 py-4 text-center">কোনো সদস্য নেই।</p>
                      ) : (
                        sortedMembers.map((m: UnionMember) => (
                          <div
                            key={m.id}
                            className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-2"
                          >
                            {editingMemberId === m.id ? (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <input
                                  value={editMemberForm.name}
                                  onChange={(e) =>
                                    setEditMemberForm({ ...editMemberForm, name: e.target.value })
                                  }
                                  className={inputCls}
                                  placeholder="নাম"
                                />
                                <div className="space-y-1.5">
                                  <select
                                    value={
                                      editMemberCustomDes ? '__custom__' : editMemberForm.designation
                                    }
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      if (val === '__custom__') {
                                        setEditMemberCustomDes(true);
                                        setEditMemberForm({ ...editMemberForm, designation: '' });
                                      } else {
                                        setEditMemberCustomDes(false);
                                        setEditMemberForm({ ...editMemberForm, designation: val });
                                      }
                                    }}
                                    className={inputCls}
                                  >
                                    <option value="">পদবী নির্বাচন করুন</option>
                                    {COMMITTEE_DESIGNATION_ORDER.map((title, rankIdx) => (
                                      <option key={title} value={title}>
                                        {toBengaliDigits(rankIdx + 1)}. {title}
                                      </option>
                                    ))}
                                    <option value="__custom__">+ অন্যান্য পদবী (নিজে লিখুন)</option>
                                  </select>
                                  {editMemberCustomDes && (
                                    <input
                                      value={editMemberForm.designation}
                                      onChange={(e) =>
                                        setEditMemberForm({
                                          ...editMemberForm,
                                          designation: e.target.value,
                                        })
                                      }
                                      className={inputCls}
                                      placeholder="অন্যান্য পদবী"
                                    />
                                  )}
                                </div>
                                <input
                                  value={editMemberForm.phone}
                                  onChange={(e) =>
                                    setEditMemberForm({ ...editMemberForm, phone: e.target.value })
                                  }
                                  className={`${inputCls} font-mono`}
                                  placeholder="ফোন"
                                />
                                <select
                                  value={editMemberForm.bloodGroup}
                                  onChange={(e) =>
                                    setEditMemberForm({
                                      ...editMemberForm,
                                      bloodGroup: e.target.value,
                                    })
                                  }
                                  className={inputCls}
                                >
                                  {BLOOD_GROUPS.map((bg) => (
                                    <option key={bg} value={bg}>
                                      {bg}
                                    </option>
                                  ))}
                                </select>
                                <div className="sm:col-span-2 flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setEditingMemberId(null)}
                                    className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                                  >
                                    বাতিল
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleSaveMemberEdit(m.id)}
                                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                    <span>আপডেট</span>
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-center justify-between gap-3">
                                <div className="flex items-center gap-3 min-w-0">
                                  <SafeImage
                                    src={m.photoUrl}
                                    alt={m.name}
                                    className="w-11 h-11 rounded-xl object-cover shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <p className="text-sm font-bold truncate">{m.name}</p>
                                    <p className="text-xs text-slate-500 truncate">
                                      {m.designation} · {m.phone} ·{' '}
                                      <span className="font-mono font-bold text-rose-600">
                                        {m.bloodGroup}
                                      </span>
                                    </p>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const isStandard = (
                                        COMMITTEE_DESIGNATION_ORDER as readonly string[]
                                      ).includes(m.designation);
                                      setEditingMemberId(m.id);
                                      setEditMemberCustomDes(!isStandard);
                                      setEditMemberForm({
                                        name: m.name,
                                        designation: m.designation,
                                        bloodGroup: m.bloodGroup,
                                        phone: m.phone,
                                        photoUrl: m.photoUrl,
                                      });
                                    }}
                                    className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-indigo-50 hover:text-[#6D4AFF] cursor-pointer"
                                    title="এডিট"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteMember(m.id)}
                                    className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 cursor-pointer"
                                    title="মুছুন"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {/* =========================================================
                    TAB 2B: TRAINERS / প্রশিক্ষক (VIEW + ADD + EDIT + DELETE)
                   ========================================================= */}
                {activeTab === 'trainers' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                        মোট প্রশিক্ষক: {(unionDetail.trainers || []).length} জন
                      </p>
                      <button
                        type="button"
                        onClick={() => setShowAddTrainer((v) => !v)}
                        className="px-3 py-1.5 rounded-xl bg-[#6D4AFF] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{showAddTrainer ? 'বন্ধ করুন' : 'নতুন প্রশিক্ষক যুক্ত'}</span>
                      </button>
                    </div>

                    {showAddTrainer && (
                      <form
                        onSubmit={handleCreateTrainer}
                        className="p-3.5 rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/40 dark:bg-[#0D101B] grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                      >
                        <input
                          placeholder="প্রশিক্ষকের নাম *"
                          value={newTrainer.name}
                          onChange={(e) => setNewTrainer({ ...newTrainer, name: e.target.value })}
                          className={inputCls}
                          required
                        />
                        <div>
                          <input
                            list="admin-trainer-school-options"
                            placeholder="কোন স্কুলের শিক্ষার্থী *"
                            value={newTrainer.schoolName}
                            onChange={(e) =>
                              setNewTrainer({ ...newTrainer, schoolName: e.target.value })
                            }
                            className={inputCls}
                            required
                          />
                          {unionDetail.schools.length > 0 && (
                            <datalist id="admin-trainer-school-options">
                              {unionDetail.schools.map((sc) => (
                                <option key={sc.id} value={sc.schoolName} />
                              ))}
                            </datalist>
                          )}
                        </div>
                        <input
                          placeholder="কিসে পড়ে (শ্রেণি / কলেজ / বিশ্ববিদ্যালয়) *"
                          value={newTrainer.studyingIn}
                          onChange={(e) =>
                            setNewTrainer({ ...newTrainer, studyingIn: e.target.value })
                          }
                          className={inputCls}
                          required
                        />
                        <input
                          placeholder="মোবাইল নাম্বার *"
                          value={newTrainer.phone}
                          onChange={(e) => setNewTrainer({ ...newTrainer, phone: e.target.value })}
                          className={`${inputCls} font-mono`}
                          required
                        />
                        <div className="sm:col-span-2 flex flex-wrap items-center gap-2">
                          <input
                            placeholder="ছবির লিংক (ঐচ্ছিক)"
                            value={newTrainer.photoUrl}
                            onChange={(e) =>
                              setNewTrainer({ ...newTrainer, photoUrl: e.target.value })
                            }
                            className={`${inputCls} flex-1`}
                          />
                          <label className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold cursor-pointer inline-flex items-center gap-1">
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
                                setNewTrainer((prev) => ({ ...prev, photoUrl: dataUrl }));
                              }}
                            />
                          </label>
                          <button
                            type="submit"
                            disabled={busy}
                            className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                          >
                            সংরক্ষণ
                          </button>
                        </div>
                      </form>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[540px] overflow-y-auto pr-1">
                      {(unionDetail.trainers || []).length === 0 ? (
                        <p className="md:col-span-2 text-xs text-slate-500 py-6 text-center">
                          এই ইউনিয়নে এখনো কোনো প্রশিক্ষক যুক্ত করা হয়নি।
                        </p>
                      ) : (
                        (unionDetail.trainers || []).map((tr: UnionTrainer) => (
                          <div
                            key={tr.id}
                            className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-[#0D101B]/60 space-y-2.5"
                          >
                            {editingTrainerId === tr.id ? (
                              <div className="space-y-2">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  <input
                                    value={editTrainerForm.name}
                                    onChange={(e) =>
                                      setEditTrainerForm({ ...editTrainerForm, name: e.target.value })
                                    }
                                    className={inputCls}
                                    placeholder="নাম *"
                                  />
                                  <input
                                    value={editTrainerForm.schoolName}
                                    onChange={(e) =>
                                      setEditTrainerForm({
                                        ...editTrainerForm,
                                        schoolName: e.target.value,
                                      })
                                    }
                                    className={inputCls}
                                    placeholder="কোন স্কুলের শিক্ষার্থী *"
                                  />
                                  <input
                                    value={editTrainerForm.studyingIn}
                                    onChange={(e) =>
                                      setEditTrainerForm({
                                        ...editTrainerForm,
                                        studyingIn: e.target.value,
                                      })
                                    }
                                    className={inputCls}
                                    placeholder="কিসে পড়ে *"
                                  />
                                  <input
                                    value={editTrainerForm.phone}
                                    onChange={(e) =>
                                      setEditTrainerForm({ ...editTrainerForm, phone: e.target.value })
                                    }
                                    className={`${inputCls} font-mono`}
                                    placeholder="মোবাইল নাম্বার *"
                                  />
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <input
                                    value={editTrainerForm.photoUrl}
                                    onChange={(e) =>
                                      setEditTrainerForm({
                                        ...editTrainerForm,
                                        photoUrl: e.target.value,
                                      })
                                    }
                                    className={`${inputCls} flex-1`}
                                    placeholder="ছবির লিংক"
                                  />
                                  <label className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold cursor-pointer inline-flex items-center gap-1">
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
                                        setEditTrainerForm((prev) => ({
                                          ...prev,
                                          photoUrl: dataUrl,
                                        }));
                                      }}
                                    />
                                  </label>
                                  {editTrainerForm.photoUrl && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setEditTrainerForm((prev) => ({ ...prev, photoUrl: '' }))
                                      }
                                      className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 cursor-pointer"
                                      title="ছবি সরান"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                                <div className="flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setEditingTrainerId(null)}
                                    className="px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs cursor-pointer"
                                  >
                                    বাতিল
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleSaveTrainerEdit(tr.id)}
                                    className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                    <span>আপডেট</span>
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-start justify-between gap-2.5">
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className="w-12 h-12 rounded-xl overflow-hidden bg-slate-200 dark:bg-slate-800 shrink-0">
                                    {tr.photoUrl ? (
                                      <SafeImage
                                        src={tr.photoUrl}
                                        alt={tr.name}
                                        className="w-full h-full object-cover"
                                      />
                                    ) : (
                                      <div className="w-full h-full flex items-center justify-center text-teal-600">
                                        <Award className="w-5 h-5" />
                                      </div>
                                    )}
                                  </div>
                                  <div className="min-w-0 text-xs">
                                    <p className="font-bold text-slate-900 dark:text-slate-100 truncate">
                                      {tr.name}
                                    </p>
                                    <p className="text-slate-600 dark:text-slate-300 truncate">
                                      স্কুল: {tr.schoolName}
                                    </p>
                                    <p className="text-slate-500 dark:text-slate-400 truncate">
                                      শ্রেণি/অধ্যয়ন: {tr.studyingIn} ·{' '}
                                      <span className="font-mono">{tr.phone}</span>
                                    </p>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingTrainerId(tr.id);
                                      setEditTrainerForm({
                                        name: tr.name,
                                        photoUrl: tr.photoUrl || '',
                                        schoolName: tr.schoolName,
                                        studyingIn: tr.studyingIn,
                                        phone: tr.phone,
                                      });
                                    }}
                                    className="p-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
                                    title="এডিট"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteTrainer(tr.id)}
                                    className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 cursor-pointer"
                                    title="মুছুন"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {/* =========================================================
                    TAB 3: SCHOOLS & STUDENTS (VIEW + ADD + EDIT + DELETE)
                   ========================================================= */}
                {activeTab === 'schools' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                        মোট স্কুল: {unionDetail.schools.length}টি · শিক্ষার্থী: {unionDetail.students.length} জন
                      </p>
                      <button
                        type="button"
                        onClick={() => setShowAddSchool((v) => !v)}
                        className="px-3 py-1.5 rounded-xl bg-[#6D4AFF] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{showAddSchool ? 'বন্ধ করুন' : 'নতুন স্কুল যুক্ত'}</span>
                      </button>
                    </div>

                    {showAddSchool && (
                      <form
                        onSubmit={handleCreateSchool}
                        className="p-3.5 rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/40 dark:bg-[#0D101B] grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                      >
                        <input
                          placeholder="গীতা স্কুলের নাম *"
                          value={newSchool.schoolName}
                          onChange={(e) => setNewSchool({ ...newSchool, schoolName: e.target.value })}
                          className={inputCls}
                          required
                        />
                        <input
                          placeholder="১ম শিক্ষকের নাম *"
                          value={newSchool.teacherOne}
                          onChange={(e) => setNewSchool({ ...newSchool, teacherOne: e.target.value })}
                          className={inputCls}
                          required
                        />
                        <input
                          placeholder="২য় শিক্ষকের নাম (ঐচ্ছিক)"
                          value={newSchool.teacherTwo}
                          onChange={(e) => setNewSchool({ ...newSchool, teacherTwo: e.target.value })}
                          className={inputCls}
                        />
                        <input
                          placeholder="ঠিকানা"
                          value={newSchool.address}
                          onChange={(e) => setNewSchool({ ...newSchool, address: e.target.value })}
                          className={inputCls}
                        />
                        <div className="sm:col-span-2 flex justify-end">
                          <button
                            type="submit"
                            disabled={busy}
                            className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                          >
                            স্কুল সংরক্ষণ
                          </button>
                        </div>
                      </form>
                    )}

                    <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
                      {(() => {
                        const visibleSchools = unionDetail.schools.filter(
                          (sc: UnionSchool) => !hiddenSchoolIds[sc.id]
                        );
                        if (visibleSchools.length === 0) {
                          return <p className="text-xs text-slate-500 py-4 text-center">কোনো স্কুল নেই।</p>;
                        }
                        return visibleSchools.map((sc: UnionSchool) => {
                          const scStudents = unionDetail.students.filter(
                            (st) => st.schoolId === sc.id
                          );
                          return (
                            <div
                              key={sc.id}
                              className="p-4 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-3"
                            >
                              {editingSchoolId === sc.id ? (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  <input
                                    value={editSchoolForm.schoolName}
                                    onChange={(e) =>
                                      setEditSchoolForm({ ...editSchoolForm, schoolName: e.target.value })
                                    }
                                    className={inputCls}
                                    placeholder="স্কুলের নাম"
                                  />
                                  <input
                                    value={editSchoolForm.teacherOne}
                                    onChange={(e) =>
                                      setEditSchoolForm({ ...editSchoolForm, teacherOne: e.target.value })
                                    }
                                    className={inputCls}
                                    placeholder="শিক্ষক ১"
                                  />
                                  <input
                                    value={editSchoolForm.teacherTwo}
                                    onChange={(e) =>
                                      setEditSchoolForm({ ...editSchoolForm, teacherTwo: e.target.value })
                                    }
                                    className={inputCls}
                                    placeholder="শিক্ষক ২"
                                  />
                                  <input
                                    value={editSchoolForm.address}
                                    onChange={(e) =>
                                      setEditSchoolForm({ ...editSchoolForm, address: e.target.value })
                                    }
                                    className={inputCls}
                                    placeholder="ঠিকানা"
                                  />
                                  <div className="sm:col-span-2 flex justify-end gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setEditingSchoolId(null)}
                                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                                    >
                                      বাতিল
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleSaveSchoolEdit(sc.id)}
                                      className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                                    >
                                      আপডেট
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="flex items-start justify-between gap-2">
                                  <div>
                                    <p className="text-sm font-bold">{sc.schoolName}</p>
                                    <p className="text-xs text-slate-500">
                                      শিক্ষক: {sc.teacherOne}
                                      {sc.teacherTwo ? `, ${sc.teacherTwo}` : ''} · ঠিকানা:{' '}
                                      {sc.address || 'উল্লেখ নেই'} · শিক্ষার্থী: {scStudents.length} জন
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setAddingStudentForSchoolId((prev) =>
                                          prev === sc.id ? null : sc.id
                                        )
                                      }
                                      className="px-2.5 py-1.5 rounded-lg bg-indigo-50 text-[#6D4AFF] dark:bg-indigo-950/60 dark:text-indigo-300 text-[11px] font-semibold cursor-pointer"
                                    >
                                      + শিক্ষার্থী
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingSchoolId(sc.id);
                                        setEditSchoolForm({
                                          schoolName: sc.schoolName,
                                          teacherOne: sc.teacherOne,
                                          teacherTwo: sc.teacherTwo,
                                          address: sc.address,
                                        });
                                      }}
                                      className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 cursor-pointer"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={deletingSchoolId === sc.id}
                                      onClick={() => handleDeleteSchool(sc.id)}
                                      className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 disabled:opacity-50 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              )}

                              {addingStudentForSchoolId === sc.id && (
                                <form
                                  onSubmit={(e) => handleCreateStudent(e, sc.id)}
                                  className="p-3 rounded-xl bg-slate-50 dark:bg-[#0D101B] grid grid-cols-1 sm:grid-cols-3 gap-2"
                                >
                                  <input
                                    placeholder="শিক্ষার্থীর নাম *"
                                    value={newStudent.name}
                                    onChange={(e) =>
                                      setNewStudent({ ...newStudent, name: e.target.value })
                                    }
                                    className={inputCls}
                                    required
                                  />
                                  <input
                                    placeholder="শ্রেণি *"
                                    value={newStudent.className}
                                    onChange={(e) =>
                                      setNewStudent({ ...newStudent, className: e.target.value })
                                    }
                                    className={inputCls}
                                    required
                                  />
                                  <input
                                    placeholder="অভিভাবকের নাম্বার *"
                                    value={newStudent.guardianPhone}
                                    onChange={(e) =>
                                      setNewStudent({
                                        ...newStudent,
                                        guardianPhone: e.target.value,
                                      })
                                    }
                                    className={`${inputCls} font-mono`}
                                    required
                                  />
                                  <div className="sm:col-span-3 flex items-center justify-between gap-2 flex-wrap">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      {newStudent.photoUrl && (
                                        <img
                                          src={newStudent.photoUrl}
                                          alt="শিক্ষার্থীর ছবি"
                                          className="w-8 h-8 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                                        />
                                      )}
                                      <label className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold cursor-pointer inline-flex items-center gap-1">
                                        <Upload className="w-3.5 h-3.5" />
                                        <span>{newStudent.photoUrl ? 'ছবি পরিবর্তন' : 'ছবি আপলোড'}</span>
                                        <input
                                          type="file"
                                          accept="image/*"
                                          className="hidden"
                                          onChange={async (e) => {
                                            const f = e.target.files?.[0];
                                            if (!f) return;
                                            try {
                                              const dataUrl = await readFileAsResizedDataUrl(f, 500, 0.82);
                                              setNewStudent((prev) => ({
                                                ...prev,
                                                photoUrl: dataUrl,
                                              }));
                                            } catch (err: unknown) {
                                              onToast(
                                                'error',
                                                err instanceof Error
                                                  ? err.message
                                                  : 'ছবি নেওয়া যায়নি।'
                                              );
                                            }
                                            e.target.value = '';
                                          }}
                                        />
                                      </label>
                                      {newStudent.photoUrl && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setNewStudent((prev) => ({ ...prev, photoUrl: '' }))
                                          }
                                          className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 cursor-pointer"
                                          title="ছবি সরান"
                                        >
                                          <X className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => setAddingStudentForSchoolId(null)}
                                        className="px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs cursor-pointer"
                                      >
                                        বাতিল
                                      </button>
                                      <button
                                        type="submit"
                                        disabled={busy}
                                        className="px-3 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                                      >
                                        শিক্ষার্থী যুক্ত করুন
                                      </button>
                                    </div>
                                  </div>
                                </form>
                              )}

                              {scStudents.length > 0 && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  {scStudents.map((st: SchoolStudent) => (
                                    <div
                                      key={st.id}
                                      className="p-2.5 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-100 dark:border-slate-800/80 text-xs"
                                    >
                                      {editingStudentId === st.id ? (
                                        <div className="space-y-2">
                                          <input
                                            value={editStudentForm.name}
                                            onChange={(e) =>
                                              setEditStudentForm({
                                                ...editStudentForm,
                                                name: e.target.value,
                                              })
                                            }
                                            placeholder="শিক্ষার্থীর নাম *"
                                            className={inputCls}
                                          />
                                          <div className="grid grid-cols-2 gap-1.5">
                                            <input
                                              value={editStudentForm.className}
                                              onChange={(e) =>
                                                setEditStudentForm({
                                                  ...editStudentForm,
                                                  className: e.target.value,
                                                })
                                              }
                                              placeholder="শ্রেণি *"
                                              className={inputCls}
                                            />
                                            <input
                                              value={editStudentForm.guardianPhone}
                                              onChange={(e) =>
                                                setEditStudentForm({
                                                  ...editStudentForm,
                                                  guardianPhone: e.target.value,
                                                })
                                              }
                                              placeholder="অভিভাবকের নাম্বার *"
                                              className={`${inputCls} font-mono`}
                                            />
                                          </div>
                                          {unionDetail.schools.length > 1 && (
                                            <select
                                              value={editStudentForm.schoolId}
                                              onChange={(e) =>
                                                setEditStudentForm({
                                                  ...editStudentForm,
                                                  schoolId: e.target.value,
                                                })
                                              }
                                              className={inputCls}
                                            >
                                              {unionDetail.schools.map((optSc) => (
                                                <option key={optSc.id} value={optSc.id}>
                                                  স্কুল: {optSc.schoolName}
                                                </option>
                                              ))}
                                            </select>
                                          )}
                                          <div className="flex flex-wrap items-center gap-1.5">
                                            <SafeImage
                                              src={editStudentForm.photoUrl}
                                              alt={editStudentForm.name || st.name}
                                              fallbackLabel={(editStudentForm.name || st.name).slice(0, 2)}
                                              className="w-8 h-8 rounded-lg object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                                            />
                                            <input
                                              value={editStudentForm.photoUrl}
                                              onChange={(e) =>
                                                setEditStudentForm({
                                                  ...editStudentForm,
                                                  photoUrl: e.target.value,
                                                })
                                              }
                                              className={`${inputCls} flex-1 min-w-[110px]`}
                                              placeholder="ছবির লিংক বা আপলোড করুন"
                                            />
                                            <label className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold cursor-pointer inline-flex items-center gap-1 shrink-0">
                                              <Upload className="w-3.5 h-3.5" />
                                              <span>ছবি</span>
                                              <input
                                                type="file"
                                                accept="image/*"
                                                className="hidden"
                                                onChange={async (e) => {
                                                  const f = e.target.files?.[0];
                                                  if (!f) return;
                                                  try {
                                                    const dataUrl = await readFileAsResizedDataUrl(
                                                      f,
                                                      500,
                                                      0.82
                                                    );
                                                    setEditStudentForm((prev) => ({
                                                      ...prev,
                                                      photoUrl: dataUrl,
                                                    }));
                                                  } catch (err: unknown) {
                                                    onToast(
                                                      'error',
                                                      err instanceof Error
                                                        ? err.message
                                                        : 'ছবি নেওয়া যায়নি।'
                                                    );
                                                  }
                                                  e.target.value = '';
                                                }}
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
                                                className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 cursor-pointer shrink-0"
                                                title="ছবি সরান"
                                              >
                                                <X className="w-3.5 h-3.5" />
                                              </button>
                                            )}
                                          </div>
                                          <div className="flex justify-end gap-1.5">
                                            <button
                                              type="button"
                                              disabled={busy}
                                              onClick={() => setEditingStudentId(null)}
                                              className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 cursor-pointer disabled:opacity-60"
                                            >
                                              বাতিল
                                            </button>
                                            <button
                                              type="button"
                                              disabled={busy}
                                              onClick={() => handleSaveStudentEdit(st.id)}
                                              className="px-2.5 py-1 rounded-md bg-emerald-600 text-white font-semibold cursor-pointer disabled:opacity-60"
                                            >
                                              {busy ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ'}
                                            </button>
                                          </div>
                                        </div>
                                      ) : (
                                        <div className="flex items-center justify-between gap-2">
                                          <div className="flex items-center gap-2 min-w-0">
                                            <SafeImage
                                              src={st.photoUrl}
                                              alt={st.name}
                                              fallbackLabel={st.name.slice(0, 2)}
                                              className="w-8 h-8 rounded-lg object-cover shrink-0"
                                            />
                                            <div className="min-w-0">
                                              <p className="font-semibold truncate">{st.name}</p>
                                              <p className="text-slate-500 font-mono truncate">
                                                {st.className} · {st.guardianPhone}
                                              </p>
                                            </div>
                                          </div>
                                          <div className="flex items-center gap-1 shrink-0">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setEditingStudentId(st.id);
                                                setEditStudentForm({
                                                  schoolId: st.schoolId,
                                                  name: st.name,
                                                  className: st.className,
                                                  guardianPhone: st.guardianPhone,
                                                  photoUrl: st.photoUrl || '',
                                                });
                                              }}
                                              className="p-1 rounded-md hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                                              title="শিক্ষার্থীর তথ্য ও ছবি এডিট করুন"
                                            >
                                              <Pencil className="w-3 h-3" />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => handleDeleteStudent(st.id)}
                                              className="p-1 rounded-md text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/60 cursor-pointer"
                                              title="শিক্ষার্থী ডিলিট করুন"
                                            >
                                              <Trash2 className="w-3 h-3" />
                                            </button>
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        });
                      })()}
                    </div>
                  </div>
                )}

                {/* =========================================================
                    TAB 4: EVENTS (VIEW + ADD + EDIT + DELETE)
                   ========================================================= */}
                {activeTab === 'events' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                        মোট ইভেন্ট: {unionDetail.events.length}টি
                      </p>
                      <button
                        type="button"
                        onClick={() => setShowAddEvent((v) => !v)}
                        className="px-3 py-1.5 rounded-xl bg-[#6D4AFF] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{showAddEvent ? 'বন্ধ করুন' : 'নতুন ইভেন্ট'}</span>
                      </button>
                    </div>

                    {showAddEvent && (
                      <form
                        onSubmit={handleCreateEvent}
                        className="p-3.5 rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/40 dark:bg-[#0D101B] space-y-2.5"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <input
                            placeholder="ইভেন্টের শিরোনাম *"
                            value={newEvent.title}
                            onChange={(e) => setNewEvent({ ...newEvent, title: e.target.value })}
                            className={inputCls}
                            required
                          />
                          <input
                            type="date"
                            value={newEvent.eventDate}
                            onChange={(e) =>
                              setNewEvent({ ...newEvent, eventDate: e.target.value })
                            }
                            className={`${inputCls} font-mono`}
                          />
                        </div>
                        <textarea
                          rows={2}
                          placeholder="বিস্তারিত বিবরণ *"
                          value={newEvent.description}
                          onChange={(e) =>
                            setNewEvent({ ...newEvent, description: e.target.value })
                          }
                          className={inputCls}
                          required
                        />
                        <div className="flex items-center justify-between gap-2">
                          <label className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold cursor-pointer inline-flex items-center gap-1">
                            <Upload className="w-3.5 h-3.5" />
                            <span>ছবি যোগ ({newEvent.photos.length})</span>
                            <input
                              type="file"
                              accept="image/*"
                              multiple
                              className="hidden"
                              onChange={async (e) => {
                                const files = Array.from(e.target.files || []).slice(0, 6);
                                const urls = await Promise.all(
                                  files.map((f) => readFileAsResizedDataUrl(f, 900))
                                );
                                setNewEvent((prev) => ({
                                  ...prev,
                                  photos: [...prev.photos, ...urls].slice(0, 8),
                                }));
                              }}
                            />
                          </label>
                          <button
                            type="submit"
                            disabled={busy}
                            className="px-4 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                          >
                            ইভেন্ট সংরক্ষণ
                          </button>
                        </div>
                      </form>
                    )}

                    <div className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
                      {unionDetail.events.length === 0 ? (
                        <p className="text-xs text-slate-500 py-4 text-center">কোনো ইভেন্ট নেই।</p>
                      ) : (
                        unionDetail.events.map((ev: UnionEvent) => {
                          const evTxs = unionDetail.transactions.filter((t) => t.eventId === ev.id);
                          const inc = evTxs
                            .filter((t) => t.txType === 'income')
                            .reduce((s, t) => s + Number(t.amount), 0);
                          const exp = evTxs
                            .filter((t) => t.txType === 'expense')
                            .reduce((s, t) => s + Number(t.amount), 0);
                          return (
                            <div
                              key={ev.id}
                              className="p-4 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-2"
                            >
                              {editingEventId === ev.id ? (
                                <div className="space-y-2">
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    <input
                                      value={editEventForm.title}
                                      onChange={(e) =>
                                        setEditEventForm({ ...editEventForm, title: e.target.value })
                                      }
                                      className={inputCls}
                                    />
                                    <input
                                      type="date"
                                      value={editEventForm.eventDate}
                                      onChange={(e) =>
                                        setEditEventForm({
                                          ...editEventForm,
                                          eventDate: e.target.value,
                                        })
                                      }
                                      className={`${inputCls} font-mono`}
                                    />
                                  </div>
                                  <textarea
                                    rows={3}
                                    value={editEventForm.description}
                                    onChange={(e) =>
                                      setEditEventForm({
                                        ...editEventForm,
                                        description: e.target.value,
                                      })
                                    }
                                    className={inputCls}
                                  />
                                  {editEventForm.photos.length > 0 && (
                                    <div className="flex flex-wrap gap-2">
                                      {editEventForm.photos.map((p, idx) => (
                                        <div key={idx} className="relative w-14 h-14">
                                          <SafeImage
                                            src={p}
                                            alt=""
                                            className="w-14 h-14 rounded-lg object-cover"
                                          />
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setEditEventForm((prev) => ({
                                                ...prev,
                                                photos: prev.photos.filter((_, i) => i !== idx),
                                              }))
                                            }
                                            className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-600 text-white flex items-center justify-center cursor-pointer"
                                          >
                                            <X className="w-2.5 h-2.5" />
                                          </button>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                  <div className="flex justify-end gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setEditingEventId(null)}
                                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                                    >
                                      বাতিল
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleSaveEventEdit(ev.id)}
                                      className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                                    >
                                      আপডেট
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <>
                                  <div className="flex items-start justify-between gap-2">
                                    <div>
                                      <p className="text-sm font-bold">{ev.title}</p>
                                      <p className="text-[11px] font-mono text-slate-500">
                                        তারিখ: {ev.eventDate}
                                      </p>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingEventId(ev.id);
                                          setEditEventForm({
                                            title: ev.title,
                                            description: ev.description,
                                            eventDate: ev.eventDate,
                                            isCompleted: ev.isCompleted,
                                            photos: [...ev.photos],
                                          });
                                        }}
                                        className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 cursor-pointer"
                                      >
                                        <Pencil className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteEvent(ev.id)}
                                        className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </div>
                                  <p className="text-xs text-slate-600 dark:text-slate-400 whitespace-pre-line">
                                    {ev.description}
                                  </p>
                                  {ev.photos.length > 0 && (
                                    <div className="flex flex-wrap gap-2">
                                      {ev.photos.slice(0, 4).map((p, idx) => (
                                        <SafeImage
                                          key={idx}
                                          src={p}
                                          alt={ev.title}
                                          className="w-16 h-16 rounded-xl object-cover"
                                        />
                                      ))}
                                      {ev.photos.length > 4 && (
                                        <span className="text-[11px] font-mono self-center text-slate-500">
                                          +{ev.photos.length - 4}টি ছবি
                                        </span>
                                      )}
                                    </div>
                                  )}
                                  <p className="text-xs font-mono tabular-nums pt-1 text-slate-700 dark:text-slate-300">
                                    আয়: <span className="text-emerald-600">{formatBdt(inc)}</span> · ব্যয়:{' '}
                                    <span className="text-rose-600">{formatBdt(exp)}</span> · উদ্বৃত্ত:{' '}
                                    <span className="text-[#6D4AFF]">{formatBdt(inc - exp)}</span>
                                  </p>
                                </>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                {/* =========================================================
                    TAB 5: FINANCE (VIEW + ADD + EDIT + DELETE + BILL EXPORT)
                   ========================================================= */}
                {activeTab === 'finance' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-mono tabular-nums text-slate-700 dark:text-slate-200">
                        মোট আয়: <strong className="text-emerald-600">{formatBdt(unionAnalytics.totalIncome)}</strong> · ব্যয়:{' '}
                        <strong className="text-rose-600">{formatBdt(unionAnalytics.totalExpense)}</strong> · ব্যালেন্স:{' '}
                        <strong className="text-[#6D4AFF]">{formatBdt(unionAnalytics.balance)}</strong>
                      </p>
                      <div className="flex items-center gap-2">
                        {unionDetail.transactions.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setInvoiceOpen(true)}
                            className="px-3 py-1.5 rounded-xl bg-amber-600 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>চূড়ান্ত বিল ডাউনলোড</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setShowAddTx((v) => !v)}
                          className="px-3 py-1.5 rounded-xl bg-[#6D4AFF] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{showAddTx ? 'বন্ধ করুন' : 'নতুন লেনদেন'}</span>
                        </button>
                      </div>
                    </div>

                    {showAddTx && (
                      <form
                        onSubmit={handleCreateTx}
                        className="p-3.5 rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/40 dark:bg-[#0D101B] grid grid-cols-1 sm:grid-cols-3 gap-2.5"
                      >
                        <select
                          value={newTx.txType}
                          onChange={(e) =>
                            setNewTx({
                              ...newTx,
                              txType: e.target.value as 'income' | 'expense',
                            })
                          }
                          className={inputCls}
                        >
                          <option value="income">আয়</option>
                          <option value="expense">ব্যয়</option>
                        </select>
                        <select
                          value={newTx.eventId}
                          onChange={(e) => setNewTx({ ...newTx, eventId: e.target.value })}
                          className={inputCls}
                        >
                          <option value="">সাধারণ হিসাব</option>
                          {unionDetail.events.map((ev) => (
                            <option key={ev.id} value={ev.id}>
                              ইভেন্ট: {ev.title}
                            </option>
                          ))}
                        </select>
                        <input
                          type="date"
                          value={newTx.txDate}
                          onChange={(e) => setNewTx({ ...newTx, txDate: e.target.value })}
                          className={`${inputCls} font-mono`}
                        />
                        <input
                          placeholder="উৎস / খাত *"
                          value={newTx.sourceOrPurpose}
                          onChange={(e) =>
                            setNewTx({ ...newTx, sourceOrPurpose: e.target.value })
                          }
                          className={inputCls}
                          required
                        />
                        <input
                          type="number"
                          placeholder="টাকার পরিমাণ *"
                          value={newTx.amount}
                          onChange={(e) => setNewTx({ ...newTx, amount: e.target.value })}
                          className={`${inputCls} font-mono`}
                          required
                        />
                        <input
                          placeholder="মন্তব্য (ঐচ্ছিক)"
                          value={newTx.remarks}
                          onChange={(e) => setNewTx({ ...newTx, remarks: e.target.value })}
                          className={inputCls}
                        />
                        <div className="sm:col-span-3 flex justify-end">
                          <button
                            type="submit"
                            disabled={busy}
                            className="px-4 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                          >
                            লেনদেন সংরক্ষণ
                          </button>
                        </div>
                      </form>
                    )}

                    <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
                      {unionDetail.transactions.length === 0 ? (
                        <p className="text-xs text-slate-500 py-4 text-center">কোনো লেনদেন নেই।</p>
                      ) : (
                        unionDetail.transactions.map((t: UnionTransaction) => (
                          <div
                            key={t.id}
                            className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 text-xs"
                          >
                            {editingTxId === t.id ? (
                              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                                <select
                                  value={editTxForm.txType}
                                  onChange={(e) =>
                                    setEditTxForm({
                                      ...editTxForm,
                                      txType: e.target.value as 'income' | 'expense',
                                    })
                                  }
                                  className={inputCls}
                                >
                                  <option value="income">আয়</option>
                                  <option value="expense">ব্যয়</option>
                                </select>
                                <input
                                  value={editTxForm.sourceOrPurpose}
                                  onChange={(e) =>
                                    setEditTxForm({
                                      ...editTxForm,
                                      sourceOrPurpose: e.target.value,
                                    })
                                  }
                                  className={inputCls}
                                  placeholder="বিবরণ"
                                />
                                <input
                                  type="number"
                                  value={editTxForm.amount}
                                  onChange={(e) =>
                                    setEditTxForm({ ...editTxForm, amount: e.target.value })
                                  }
                                  className={`${inputCls} font-mono`}
                                  placeholder="টাকা"
                                />
                                <input
                                  type="date"
                                  value={editTxForm.txDate}
                                  onChange={(e) =>
                                    setEditTxForm({ ...editTxForm, txDate: e.target.value })
                                  }
                                  className={`${inputCls} font-mono`}
                                />
                                <div className="sm:col-span-4 flex justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setEditingTxId(null)}
                                    className="px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                                  >
                                    বাতিল
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSaveTxEdit(t.id)}
                                    className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer"
                                  >
                                    আপডেট
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="font-bold truncate">{t.sourceOrPurpose}</p>
                                  <p className="text-slate-500 font-mono truncate">
                                    {t.txType === 'income' ? 'আয়' : 'ব্যয়'} · {t.txDate}
                                    {t.remarks ? ` · ${t.remarks}` : ''}
                                  </p>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span
                                    className={`font-bold font-mono text-sm tabular-nums ${
                                      t.txType === 'income' ? 'text-emerald-600' : 'text-rose-600'
                                    }`}
                                  >
                                    {t.txType === 'income' ? '+' : '-'}
                                    {formatBdt(t.amount)}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingTxId(t.id);
                                      setEditTxForm({
                                        txType: t.txType,
                                        sourceOrPurpose: t.sourceOrPurpose,
                                        remarks: t.remarks || '',
                                        amount: String(t.amount),
                                        txDate: t.txDate,
                                      });
                                    }}
                                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 cursor-pointer"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteTx(t.id)}
                                    className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {/* =========================================================
                    TAB 6: MEETINGS (VIEW + ADD + EDIT + DELETE)
                   ========================================================= */}
                {activeTab === 'meetings' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                        মোট মিটিং/সিডিউল: {unionDetail.meetings.length}টি
                      </p>
                      <button
                        type="button"
                        onClick={() => setShowAddMeeting((v) => !v)}
                        className="px-3 py-1.5 rounded-xl bg-[#6D4AFF] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{showAddMeeting ? 'বন্ধ করুন' : 'নতুন সিডিউল'}</span>
                      </button>
                    </div>

                    {showAddMeeting && (
                      <form
                        onSubmit={handleCreateMeeting}
                        className="p-3.5 rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/40 dark:bg-[#0D101B] grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                      >
                        <input
                          placeholder="শিরোনাম *"
                          value={newMeeting.title}
                          onChange={(e) => setNewMeeting({ ...newMeeting, title: e.target.value })}
                          className={inputCls}
                          required
                        />
                        <input
                          placeholder="স্থান *"
                          value={newMeeting.venue}
                          onChange={(e) => setNewMeeting({ ...newMeeting, venue: e.target.value })}
                          className={inputCls}
                          required
                        />
                        <input
                          type="date"
                          value={newMeeting.meetingDate}
                          onChange={(e) =>
                            setNewMeeting({ ...newMeeting, meetingDate: e.target.value })
                          }
                          className={`${inputCls} font-mono`}
                          required
                        />
                        <input
                          placeholder="সময় (যেমন: বিকাল ৪:০০ টা)"
                          value={newMeeting.meetingTime}
                          onChange={(e) =>
                            setNewMeeting({ ...newMeeting, meetingTime: e.target.value })
                          }
                          className={inputCls}
                        />
                        <input
                          placeholder="আলোচ্য বিষয় (ঐচ্ছিক)"
                          value={newMeeting.agenda}
                          onChange={(e) => setNewMeeting({ ...newMeeting, agenda: e.target.value })}
                          className={`${inputCls} sm:col-span-2`}
                        />
                        <div className="sm:col-span-2 flex justify-end">
                          <button
                            type="submit"
                            disabled={busy}
                            className="px-4 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                          >
                            সংরক্ষণ করুন
                          </button>
                        </div>
                      </form>
                    )}

                    <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
                      {unionDetail.meetings.length === 0 ? (
                        <p className="text-xs text-slate-500 py-4 text-center">কোনো মিটিং সিডিউল নেই।</p>
                      ) : (
                        unionDetail.meetings.map((m: MeetingSchedule) => (
                          <div
                            key={m.id}
                            className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 text-xs space-y-2"
                          >
                            {editingMeetingId === m.id ? (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <input
                                  value={editMeetingForm.title}
                                  onChange={(e) =>
                                    setEditMeetingForm({ ...editMeetingForm, title: e.target.value })
                                  }
                                  className={inputCls}
                                />
                                <input
                                  value={editMeetingForm.venue}
                                  onChange={(e) =>
                                    setEditMeetingForm({ ...editMeetingForm, venue: e.target.value })
                                  }
                                  className={inputCls}
                                />
                                <input
                                  type="date"
                                  value={editMeetingForm.meetingDate}
                                  onChange={(e) =>
                                    setEditMeetingForm({
                                      ...editMeetingForm,
                                      meetingDate: e.target.value,
                                    })
                                  }
                                  className={`${inputCls} font-mono`}
                                />
                                <input
                                  value={editMeetingForm.meetingTime}
                                  onChange={(e) =>
                                    setEditMeetingForm({
                                      ...editMeetingForm,
                                      meetingTime: e.target.value,
                                    })
                                  }
                                  className={inputCls}
                                />
                                <div className="sm:col-span-2 flex justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setEditingMeetingId(null)}
                                    className="px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                                  >
                                    বাতিল
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSaveMeetingEdit(m.id)}
                                    className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer"
                                  >
                                    আপডেট
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <p className="font-bold">{m.title}</p>
                                  <p className="text-slate-500 mt-0.5 font-mono">
                                    {m.meetingDate} · {m.meetingTime} · {m.venue}
                                  </p>
                                  {m.agenda && <p className="text-slate-600 dark:text-slate-400 mt-1">{m.agenda}</p>}
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleToggleMeetingCompleted(m)}
                                    className={`px-2 py-1 rounded-lg font-semibold cursor-pointer ${
                                      m.isCompleted
                                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                        : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                    }`}
                                  >
                                    {m.isCompleted ? 'সম্পন্ন' : 'আসন্ন'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingMeetingId(m.id);
                                      setEditMeetingForm({
                                        title: m.title,
                                        scheduleType: m.scheduleType,
                                        meetingDate: m.meetingDate,
                                        meetingTime: m.meetingTime,
                                        venue: m.venue,
                                        agenda: m.agenda,
                                        isCompleted: m.isCompleted,
                                      });
                                    }}
                                    className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 cursor-pointer"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteMeeting(m.id)}
                                    className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {/* =========================================================
                    TAB 7: GALLERY (VIEW + ADD + EDIT CAPTION + DELETE)
                   ========================================================= */}
                {activeTab === 'gallery' && (
                  <div className="space-y-3">
                    <form
                      onSubmit={handleCreateGallery}
                      className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D101B] flex flex-wrap items-center gap-2"
                    >
                      <input
                        placeholder="ছবির লিংক বা ডানপাশ থেকে আপলোড করুন *"
                        value={newGallery.imageUrl}
                        onChange={(e) => setNewGallery({ ...newGallery, imageUrl: e.target.value })}
                        className={`${inputCls} flex-1 min-w-[180px]`}
                        required
                      />
                      <input
                        placeholder="ছবির ক্যাপশন"
                        value={newGallery.caption}
                        onChange={(e) => setNewGallery({ ...newGallery, caption: e.target.value })}
                        className={`${inputCls} sm:w-44`}
                      />
                      <label className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold cursor-pointer inline-flex items-center gap-1">
                        <Upload className="w-3.5 h-3.5" />
                        <span>আপলোড</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            const dataUrl = await readFileAsResizedDataUrl(f, 900);
                            setNewGallery((prev) => ({ ...prev, imageUrl: dataUrl }));
                          }}
                        />
                      </label>
                      <button
                        type="submit"
                        disabled={busy}
                        className="px-3.5 py-2 rounded-xl bg-[#6D4AFF] text-white text-xs font-semibold cursor-pointer"
                      >
                        যুক্ত করুন
                      </button>
                    </form>

                    {unionDetail.gallery.length === 0 ? (
                      <p className="text-xs text-slate-500 py-4 text-center">গ্যালারিতে কোনো ছবি নেই।</p>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-[460px] overflow-y-auto pr-1">
                        {unionDetail.gallery.map((g: GalleryItem) => (
                          <div
                            key={g.id}
                            className="rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-hidden bg-slate-50 dark:bg-[#0D101B]"
                          >
                            <SafeImage
                              src={g.imageUrl}
                              alt={g.caption || 'ছবি'}
                              className="w-full aspect-square object-cover"
                            />
                            <div className="p-2 space-y-1.5">
                              {editingGalleryId === g.id ? (
                                <div className="flex gap-1">
                                  <input
                                    value={editGalleryCaption}
                                    onChange={(e) => setEditGalleryCaption(e.target.value)}
                                    className={inputCls}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleSaveGalleryEdit(g.id)}
                                    className="px-2 rounded-lg bg-emerald-600 text-white text-[11px] cursor-pointer"
                                  >
                                    সেভ
                                  </button>
                                </div>
                              ) : (
                                <div className="flex items-center justify-between gap-1 text-[11px]">
                                  <span className="truncate text-slate-600 dark:text-slate-300">
                                    {g.caption || 'ক্যাপশন নেই'}
                                  </span>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingGalleryId(g.id);
                                        setEditGalleryCaption(g.caption);
                                      }}
                                      className="p-1 rounded-md hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                                    >
                                      <Pencil className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteGallery(g.id)}
                                      className="p-1 rounded-md text-rose-600 hover:bg-rose-50 cursor-pointer"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* =========================================================
                    TAB 8: POLICIES & MONTHLY FEES (VIEW + ADD + EDIT + DELETE)
                   ========================================================= */}
                {activeTab === 'policies' && (
                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 max-h-[540px] overflow-y-auto pr-1">
                    {/* Policies Column */}
                    <div className="space-y-3">
                      <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                        ইউনিয়ন নীতিমালা ({unionDetail.policies.length})
                      </p>
                      <form onSubmit={handleCreatePolicy} className="space-y-2 p-3 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200/80 dark:border-slate-800">
                        <input
                          placeholder="ধাপ শিরোনাম *"
                          value={newPolicy.title}
                          onChange={(e) => setNewPolicy({ ...newPolicy, title: e.target.value })}
                          className={inputCls}
                          required
                        />
                        <textarea
                          rows={2}
                          placeholder="বিবরণ *"
                          value={newPolicy.description}
                          onChange={(e) =>
                            setNewPolicy({ ...newPolicy, description: e.target.value })
                          }
                          className={inputCls}
                          required
                        />
                        <button
                          type="submit"
                          disabled={busy}
                          className="w-full py-1.5 rounded-xl bg-[#6D4AFF] text-white text-xs font-semibold cursor-pointer"
                        >
                          + নীতিমালা ধাপ যুক্ত
                        </button>
                      </form>

                      <div className="space-y-2">
                        {unionDetail.policies.map((p: PolicyStep) => (
                          <div
                            key={p.id}
                            className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 text-xs space-y-1.5"
                          >
                            {editingPolicyId === p.id ? (
                              <div className="space-y-1.5">
                                <input
                                  value={editPolicyForm.title}
                                  onChange={(e) =>
                                    setEditPolicyForm({ ...editPolicyForm, title: e.target.value })
                                  }
                                  className={inputCls}
                                />
                                <textarea
                                  rows={2}
                                  value={editPolicyForm.description}
                                  onChange={(e) =>
                                    setEditPolicyForm({
                                      ...editPolicyForm,
                                      description: e.target.value,
                                    })
                                  }
                                  className={inputCls}
                                />
                                <div className="flex justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setEditingPolicyId(null)}
                                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                                  >
                                    বাতিল
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSavePolicyEdit(p.id)}
                                    className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer"
                                  >
                                    আপডেট
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <p className="font-bold">
                                    ধাপ {p.stepNumber}: {p.title}
                                  </p>
                                  <p className="text-slate-500 mt-0.5">{p.description}</p>
                                </div>
                                <div className="flex gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingPolicyId(p.id);
                                      setEditPolicyForm({
                                        stepNumber: p.stepNumber,
                                        title: p.title,
                                        description: p.description,
                                      });
                                    }}
                                    className="p-1 rounded-md hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeletePolicy(p.id)}
                                    className="p-1 rounded-md text-rose-600 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Monthly Fees Column */}
                    <div className="space-y-3">
                      <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                        মাসিক ফি ({unionDetail.monthlyFees.length})
                      </p>
                      <form onSubmit={handleCreateFee} className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200/80 dark:border-slate-800">
                        <input
                          placeholder="সদস্যের নাম *"
                          value={newFee.memberName}
                          onChange={(e) => setNewFee({ ...newFee, memberName: e.target.value })}
                          className={inputCls}
                          required
                        />
                        <input
                          placeholder="মোবাইল"
                          value={newFee.phone}
                          onChange={(e) => setNewFee({ ...newFee, phone: e.target.value })}
                          className={`${inputCls} font-mono`}
                        />
                        <select
                          value={newFee.monthName}
                          onChange={(e) => setNewFee({ ...newFee, monthName: e.target.value })}
                          className={inputCls}
                        >
                          {BENGALI_MONTHS.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          placeholder="টাকা"
                          value={newFee.amount}
                          onChange={(e) => setNewFee({ ...newFee, amount: e.target.value })}
                          className={`${inputCls} font-mono`}
                        />
                        <button
                          type="submit"
                          disabled={busy}
                          className="col-span-2 py-1.5 rounded-xl bg-[#6D4AFF] text-white text-xs font-semibold cursor-pointer"
                        >
                          + মাসিক ফি যুক্ত
                        </button>
                      </form>

                      <div className="space-y-2">
                        {unionDetail.monthlyFees.map((f: MonthlyFeeItem) => (
                          <div
                            key={f.id}
                            className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 text-xs space-y-1.5"
                          >
                            {editingFeeId === f.id ? (
                              <div className="grid grid-cols-2 gap-1.5">
                                <input
                                  value={editFeeForm.memberName}
                                  onChange={(e) =>
                                    setEditFeeForm({ ...editFeeForm, memberName: e.target.value })
                                  }
                                  className={inputCls}
                                />
                                <input
                                  type="number"
                                  value={editFeeForm.amount}
                                  onChange={(e) =>
                                    setEditFeeForm({ ...editFeeForm, amount: e.target.value })
                                  }
                                  className={`${inputCls} font-mono`}
                                />
                                <div className="col-span-2 flex justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setEditingFeeId(null)}
                                    className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                                  >
                                    বাতিল
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSaveFeeEdit(f.id)}
                                    className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer"
                                  >
                                    আপডেট
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-center justify-between gap-2">
                                <div>
                                  <p className="font-bold">{f.memberName}</p>
                                  <p className="text-slate-500 font-mono">
                                    {f.monthName} {f.year} · {formatBdt(f.amount)}
                                  </p>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleToggleFeeStatus(f)}
                                    className={`px-2 py-1 rounded-lg font-semibold cursor-pointer ${
                                      f.status === 'paid'
                                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                        : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                    }`}
                                  >
                                    {f.status === 'paid' ? 'পরিশোধিত' : 'বকেয়া'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingFeeId(f.id);
                                      setEditFeeForm({
                                        memberName: f.memberName,
                                        phone: f.phone,
                                        monthName: f.monthName,
                                        year: f.year,
                                        amount: String(f.amount),
                                        status: f.status,
                                      });
                                    }}
                                    className="p-1 rounded-md hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteFee(f.id)}
                                    className="p-1 rounded-md text-rose-600 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* =========================================================
                    TAB 9: UNION ACCOUNTS & ROLES (VIEW + EDIT + BLOCK + DELETE)
                   ========================================================= */}
                {activeTab === 'users' && (
                  <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
                    {unionDetail.unionUsers.length === 0 ? (
                      <p className="text-xs text-slate-500 py-4 text-center">
                        কোনো নিবন্ধিত অ্যাকাউন্ট নেই।
                      </p>
                    ) : (
                      unionDetail.unionUsers.map((u: AppUser) => (
                        <div
                          key={u.id}
                          className="p-3 rounded-xl border border-slate-200/80 dark:border-slate-800 text-xs space-y-2"
                        >
                          {editingUserId === u.id ? (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <input
                                value={editUserForm.name}
                                onChange={(e) =>
                                  setEditUserForm({ ...editUserForm, name: e.target.value })
                                }
                                className={inputCls}
                                placeholder="নাম"
                              />
                              <input
                                value={editUserForm.designation}
                                onChange={(e) =>
                                  setEditUserForm({
                                    ...editUserForm,
                                    designation: e.target.value,
                                  })
                                }
                                className={inputCls}
                                placeholder="পদবী"
                              />
                              <input
                                value={editUserForm.phone}
                                onChange={(e) =>
                                  setEditUserForm({ ...editUserForm, phone: e.target.value })
                                }
                                className={`${inputCls} font-mono`}
                                placeholder="মোবাইল"
                              />
                              <select
                                value={editUserForm.role}
                                onChange={(e) =>
                                  setEditUserForm({
                                    ...editUserForm,
                                    role: e.target.value as UserRole,
                                  })
                                }
                                className={inputCls}
                              >
                                <option value="union_admin">ইউনিয়ন এডমিন</option>
                                <option value="sub_admin">সাব-এডমিন</option>
                                <option value="user">সাধারণ সদস্য</option>
                              </select>
                              <div className="sm:col-span-2 flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingUserId(null)}
                                  className="px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                                >
                                  বাতিল
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleSaveUserEdit(u.id)}
                                  className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer"
                                >
                                  আপডেট করুন
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <p className="font-bold">{u.name}</p>
                                  <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-[#6D4AFF] dark:bg-indigo-950/60 dark:text-indigo-300 text-[10px] font-semibold">
                                    {u.role === 'union_admin'
                                      ? 'ইউনিয়ন এডমিন'
                                      : u.role === 'sub_admin'
                                      ? 'সাব-এডমিন'
                                      : 'সদস্য'}
                                  </span>
                                  {(u.approvalStatus || 'approved') === 'pending' && (
                                    <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 text-[10px] font-bold">
                                      অনুমোদনের অপেক্ষায়
                                    </span>
                                  )}
                                  {(u.approvalStatus || 'approved') === 'rejected' && (
                                    <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300 text-[10px] font-bold">
                                      বাতিলকৃত
                                    </span>
                                  )}
                                </div>
                                <p className="text-slate-500 font-mono mt-0.5">
                                  {u.phone} · {u.designation || 'পদবী নেই'}
                                </p>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {u.role !== 'union_admin' &&
                                  (u.approvalStatus || 'approved') !== 'approved' && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => void handleUserApproval(u.id, 'approved')}
                                        className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                                        title="অনুমোদন করুন"
                                      >
                                        <Check className="w-3.5 h-3.5" />
                                        <span>অনুমোদন</span>
                                      </button>
                                      {(u.approvalStatus || 'approved') === 'pending' && (
                                        <button
                                          type="button"
                                          disabled={busy}
                                          onClick={() => void handleUserApproval(u.id, 'rejected')}
                                          className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 cursor-pointer disabled:opacity-60"
                                          title="বাতিল করুন"
                                        >
                                          <X className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </>
                                  )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingUserId(u.id);
                                    setEditUserForm({
                                      name: u.name,
                                      designation: u.designation,
                                      phone: u.phone,
                                      role: u.role,
                                    });
                                  }}
                                  className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 cursor-pointer"
                                  title="এডিট"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onToggleUserBlock(u.id)}
                                  className={`px-2.5 py-1.5 rounded-lg font-semibold cursor-pointer ${
                                    u.isBlocked
                                      ? 'bg-emerald-600 text-white'
                                      : 'bg-amber-500 text-white'
                                  }`}
                                >
                                  {u.isBlocked ? 'আনব্লক' : 'ব্লক'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteUser(u)}
                                  className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-600 cursor-pointer"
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
                          )}
                        </div>
                      ))
                    )}
                  </div>
                )}
                  </motion.div>
                </AnimatePresence>
              </>
            )}
          </div>
        </motion.div>
      )}
      </AnimatePresence>

      {unionDetail && invoiceOpen && (
        <Suspense fallback={null}>
          <FinanceInvoiceModal
            open={invoiceOpen}
            onClose={() => setInvoiceOpen(false)}
            union={unionDetail.union}
            scopeTitle={`${unionDetail.union.name} — চূড়ান্ত আর্থিক হিসাব`}
            transactions={unionDetail.transactions}
            onToast={onToast}
          />
        </Suspense>
      )}

      {confirmAction && unionDetail && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#151828] border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  {confirmAction.type === 'reset_union'
                    ? 'ইউনিয়নের সব ডেটা রিসেট করবেন?'
                    : 'ইউনিয়ন এডমিন রিমুভ ও ডেটা মুছবেন?'}
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {confirmAction.type === 'delete_user'
                    ? `এডমিন "${confirmAction.user.name}"-কে রিমুভ করলে "${unionDetail.union.name}"-এর সকল ডেটা (সদস্য, স্কুল, শিক্ষার্থী, ইভেন্ট, হিসাব, মিটিং, গ্যালারি, নীতিমালা ও সকল অ্যাকাউন্ট) স্থায়ীভাবে মুছে যাবে এবং রেজিস্টার পেজে এটি "অনিবন্ধিত" দেখাবে।`
                    : `"${unionDetail.union.name}"-কে রিসেট করলে এই ইউনিয়নের সকল ডেটা (সদস্য, স্কুল, শিক্ষার্থী, ইভেন্ট, হিসাব, মিটিং, গ্যালারি, নীতিমালা ও সকল অ্যাকাউন্ট) স্থায়ীভাবে মুছে যাবে এবং রেজিস্টার পেজে নতুন করে নিবন্ধন করা যাবে।`}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmAction(null)}
                className="min-h-[38px] px-4 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  confirmAction.type === 'reset_union'
                    ? void executeResetUnion()
                    : void executeDeleteUser(confirmAction.user)
                }
                className="min-h-[38px] px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                {busy ? 'মুছে ফেলা হচ্ছে...' : 'হ্যাঁ, সব মুছে অনিবন্ধিত করুন'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
