import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  GraduationCap,
  ImagePlus,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Search,
  Send,
  Share2,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import { apiFetch, copyTextToClipboard, formatBdt, formatWhatsAppHref, readFileAsResizedDataUrl } from '../lib/api.ts';
import type {
  GalleryItem,
  MeetingSchedule,
  MonthlyFeeItem,
  UnionInfo,
  UnionSchool,
  UnionTrainer,
} from '../types/bagishik.ts';
import { SafeImage } from './CommonUI.tsx';

export type HomeFeatureModalType = 'gallery' | 'fees' | 'meetings' | 'trainers' | null;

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

interface HomeFeatureModalProps {
  activeFeature: HomeFeatureModalType;
  onClose: () => void;
  union: UnionInfo;
  canEdit: boolean;
  gallery: GalleryItem[];
  monthlyFees: MonthlyFeeItem[];
  meetings: MeetingSchedule[];
  trainers?: UnionTrainer[];
  schools?: UnionSchool[];
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error', text: string) => void;
}

export const HomeFeatureModal: React.FC<HomeFeatureModalProps> = ({
  activeFeature,
  onClose,
  union,
  canEdit,
  gallery,
  monthlyFees,
  meetings,
  trainers = [],
  schools = [],
  onRefresh,
  onToast,
}) => {
  // Gallery state
  const [galImage, setGalImage] = useState('');
  const [galCaption, setGalCaption] = useState('');
  const [lightboxImg, setLightboxImg] = useState<GalleryItem | null>(null);

  // Monthly Fee state
  const [feeMemberName, setFeeMemberName] = useState('');
  const [feePhone, setFeePhone] = useState('');
  const [feeMonth, setFeeMonth] = useState(BENGALI_MONTHS[new Date().getMonth()]);
  const [feeYear, setFeeYear] = useState(new Date().getFullYear());
  const [feeAmount, setFeeAmount] = useState('100');
  const [feeStatus, setFeeStatus] = useState<'paid' | 'due'>('paid');
  const [editingFeeId, setEditingFeeId] = useState<string | null>(null);
  const [feeFilter, setFeeFilter] = useState<'all' | 'paid' | 'due'>('all');

  // Meeting Schedule state
  const [meetTitle, setMeetTitle] = useState('');
  const [meetType, setMeetType] = useState<'meeting' | 'event'>('meeting');
  const [meetDate, setMeetDate] = useState('');
  const [meetTime, setMeetTime] = useState('');
  const [meetVenue, setMeetVenue] = useState('');
  const [meetAgenda, setMeetAgenda] = useState('');
  const [meetCompleted, setMeetCompleted] = useState(false);

  // Trainers (প্রশিক্ষক) state
  const [trainerName, setTrainerName] = useState('');
  const [trainerPhoto, setTrainerPhoto] = useState('');
  const [trainerSchool, setTrainerSchool] = useState('');
  const [trainerStudy, setTrainerStudy] = useState('');
  const [trainerPhone, setTrainerPhone] = useState('');
  const [editingTrainerId, setEditingTrainerId] = useState<string | null>(null);
  const [trainerSearch, setTrainerSearch] = useState('');

  const [busy, setBusy] = useState(false);

  if (!activeFeature) return null;

  const titleMap: Record<Exclude<HomeFeatureModalType, null>, string> = {
    gallery: 'ইমেজ গ্যালারি',
    fees: 'মাসিক ফি হিসাব',
    meetings: 'দ্বিমাসিক সভা ও ইভেন্ট সিডিউল',
    trainers: 'প্রশিক্ষক তালিকা',
  };

  // Gallery handlers
  const handleGalleryUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readFileAsResizedDataUrl(file, 1080, 0.82);
      setGalImage(dataUrl);
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'ছবি আপলোড করা যায়নি।');
    }
  };

  const handleAddGallery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!galImage) {
      onToast('error', 'একটি ছবি নির্বাচন করুন।');
      return;
    }
    setBusy(true);
    try {
      await apiFetch('/api/union/gallery', {
        method: 'POST',
        body: JSON.stringify({ imageUrl: galImage, caption: galCaption }),
      });
      setGalImage('');
      setGalCaption('');
      onToast('success', 'গ্যালারিতে ছবি যুক্ত হয়েছে!');
      await onRefresh();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'যুক্ত করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteGallery = async (id: string) => {
    try {
      await apiFetch(`/api/union/gallery/${id}`, { method: 'DELETE' });
      onToast('success', 'ছবি মুছে ফেলা হয়েছে।');
      await onRefresh();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    }
  };

  // Monthly fee handlers
  const handleSaveFee = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = {
        memberName: feeMemberName,
        phone: feePhone,
        monthName: feeMonth,
        year: Number(feeYear),
        amount: Number(feeAmount),
        status: feeStatus,
      };
      if (editingFeeId) {
        await apiFetch(`/api/union/monthly-fees/${editingFeeId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        onToast('success', 'মাসিক ফি তথ্য আপডেট হয়েছে!');
      } else {
        await apiFetch('/api/union/monthly-fees', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onToast('success', 'মাসিক ফি যুক্ত হয়েছে!');
      }
      setEditingFeeId(null);
      setFeeMemberName('');
      setFeePhone('');
      setFeeAmount('100');
      setFeeStatus('paid');
      await onRefresh();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'সংরক্ষণ করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteFee = async (id: string) => {
    try {
      await apiFetch(`/api/union/monthly-fees/${id}`, { method: 'DELETE' });
      onToast('success', 'মাসিক ফি রেকর্ড মুছে ফেলা হয়েছে।');
      await onRefresh();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    }
  };

  // Meeting handlers
  const handleAddMeeting = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiFetch('/api/union/meetings', {
        method: 'POST',
        body: JSON.stringify({
          title: meetTitle,
          scheduleType: meetType,
          meetingDate: meetDate,
          meetingTime: meetTime,
          venue: meetVenue,
          agenda: meetAgenda,
          isCompleted: meetCompleted,
        }),
      });
      setMeetTitle('');
      setMeetDate('');
      setMeetTime('');
      setMeetVenue('');
      setMeetAgenda('');
      setMeetCompleted(false);
      onToast('success', 'নতুন সিডিউল যুক্ত হয়েছে!');
      await onRefresh();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'সিডিউল যুক্ত করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleMeetingCompleted = async (m: MeetingSchedule) => {
    try {
      await apiFetch(`/api/union/meetings/${m.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isCompleted: !m.isCompleted }),
      });
      await onRefresh();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'আপডেট করা যায়নি।');
    }
  };

  const handleDeleteMeeting = async (id: string) => {
    try {
      await apiFetch(`/api/union/meetings/${id}`, { method: 'DELETE' });
      onToast('success', 'সিডিউল মুছে ফেলা হয়েছে।');
      await onRefresh();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    }
  };

  // Trainers (প্রশিক্ষক) handlers
  const handleTrainerPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readFileAsResizedDataUrl(file, 450, 0.82);
      setTrainerPhoto(dataUrl);
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'ছবি আপলোড করা যায়নি।');
    }
  };

  const resetTrainerForm = () => {
    setEditingTrainerId(null);
    setTrainerName('');
    setTrainerPhoto('');
    setTrainerSchool('');
    setTrainerStudy('');
    setTrainerPhone('');
  };

  const handleSaveTrainer = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = {
        name: trainerName,
        photoUrl: trainerPhoto,
        schoolName: trainerSchool,
        studyingIn: trainerStudy,
        phone: trainerPhone,
      };
      if (editingTrainerId) {
        await apiFetch(`/api/union/trainers/${editingTrainerId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        onToast('success', 'প্রশিক্ষকের তথ্য আপডেট হয়েছে!');
      } else {
        await apiFetch('/api/union/trainers', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onToast('success', 'নতুন প্রশিক্ষক যুক্ত হয়েছে!');
      }
      resetTrainerForm();
      await onRefresh();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'প্রশিক্ষকের তথ্য সংরক্ষণ করা যায়নি।');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTrainer = async (id: string) => {
    try {
      await apiFetch(`/api/union/trainers/${id}`, { method: 'DELETE' });
      if (editingTrainerId === id) resetTrainerForm();
      onToast('success', 'প্রশিক্ষকের তথ্য মুছে ফেলা হয়েছে।');
      await onRefresh();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    }
  };

  const formatScheduleMessage = (m: MeetingSchedule) => {
    const typeLabel = m.scheduleType === 'event' ? 'বিশেষ ইভেন্ট সিডিউল' : 'দ্বিমাসিক সভা সিডিউল';
    const lines = [
      `নমস্কার🙏,`,
      `${union.name} এর পক্ষ থেকে ${typeLabel} বিজ্ঞপ্তি:`,
      `🔰 বিষয়: ${m.title}`,
      `📅 তারিখ: ${m.meetingDate}`,
      `⏲️ সময়: ${m.meetingTime || 'নির্ধারিত সময়'}`,
      `📍 স্থান: ${m.venue}`,
    ];
    if (m.agenda && m.agenda.trim()) {
      lines.push(`📝 আলোচ্য বিষয়: ${m.agenda.trim()}`);
    }
    lines.push(`সকলের উপস্থিতি একান্তভাবে কাম্য।`);
    lines.push(``);
    lines.push(`— ${union.name}`);
    return lines.join('\n');
  };

  const copyScheduleMessage = async (m: MeetingSchedule, viaSend = false) => {
    const ok = await copyTextToClipboard(formatScheduleMessage(m));
    if (ok) {
      onToast(
        'success',
        viaSend
          ? 'ইমোজি-সহ বার্তা কপি হয়েছে! WhatsApp-এ ইমোজি না এলে পেস্ট (Ctrl+V) করুন।'
          : 'ইমোজি-সহ বিজ্ঞপ্তি কপি করা হয়েছে!'
      );
    } else if (!viaSend) {
      onToast('error', 'কপি করা যায়নি, অনুগ্রহ করে সেন্ড বাটন ব্যবহার করুন।');
    }
  };

  const handleShareSchedule = async (m: MeetingSchedule) => {
    const text = formatScheduleMessage(m);
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: `${union.name} — ${m.title}`,
          text,
        });
        return;
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') return;
    }
    await copyScheduleMessage(m, false);
  };

  const filteredFees = monthlyFees.filter((f) =>
    feeFilter === 'all' ? true : f.status === feeFilter
  );

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 bg-[#F2FAFA] dark:bg-[#0B1316] overflow-y-auto"
      >
        <header className="sticky top-0 z-20 bg-white/90 dark:bg-[#121D22]/90 backdrop-blur-md border-b border-teal-100/80 dark:border-slate-800 px-4 sm:px-6 h-14 flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-3 py-1.5 rounded-xl hover:bg-teal-50 dark:hover:bg-slate-800 flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>ফিরে যান</span>
          </button>
          <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
            {titleMap[activeFeature]}
          </h2>
          <div className="w-16" />
        </header>

        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
          {/* 1. IMAGE GALLERY */}
          {activeFeature === 'gallery' && (
            <>
              {canEdit && (
                <form
                  onSubmit={handleAddGallery}
                  className="bg-white dark:bg-[#121D22] rounded-2xl border border-teal-100/80 dark:border-slate-800 p-5 space-y-4"
                >
                  <h3 className="text-base font-bold flex items-center gap-2">
                    <ImagePlus className="w-5 h-5 text-[#0E9AA3]" />
                    <span>গ্যালারিতে নতুন ছবি আপলোড করুন</span>
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                    <label className="min-h-[46px] px-4 py-2.5 rounded-xl border border-dashed border-teal-300 dark:border-slate-700 bg-[#F3F6F7] dark:bg-[#19262C] flex items-center gap-2.5 cursor-pointer text-sm">
                      <Upload className="w-4 h-4 text-[#0E9AA3]" />
                      <span>{galImage ? 'ছবি নির্বাচিত হয়েছে' : 'ছবি বাছাই করুন'}</span>
                      <input type="file" accept="image/*" onChange={handleGalleryUpload} className="hidden" />
                    </label>
                    <input
                      type="text"
                      value={galCaption}
                      onChange={(e) => setGalCaption(e.target.value)}
                      placeholder="ছবির ক্যাপশন (ঐচ্ছিক)"
                      className="w-full min-h-[46px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F3F6F7] dark:bg-[#19262C] text-sm"
                    />
                  </div>
                  {galImage && (
                    <img src={galImage} alt="Preview" className="w-40 h-28 object-cover rounded-xl border" />
                  )}
                  <button
                    type="submit"
                    disabled={busy}
                    className="min-h-[44px] px-6 py-2 rounded-full bg-gradient-to-r from-[#0C8C96] to-[#17BFC8] text-white font-semibold text-sm cursor-pointer disabled:opacity-60"
                  >
                    {busy ? 'আপলোড হচ্ছে...' : 'গ্যালারিতে যুক্ত করুন'}
                  </button>
                </form>
              )}

              {gallery.length === 0 ? (
                <div className="rounded-2xl border border-teal-100/80 dark:border-slate-800 bg-white dark:bg-[#121D22] p-10 text-center text-sm text-slate-500">
                  এখনো কোনো ছবি গ্যালারিতে আপলোড করা হয়নি।
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                  {gallery.map((item) => (
                    <div
                      key={item.id}
                      className="group relative rounded-2xl overflow-hidden border border-teal-100/80 dark:border-slate-800 bg-white dark:bg-[#121D22]"
                    >
                      <button
                        type="button"
                        onClick={() => setLightboxImg(item)}
                        className="w-full aspect-square block cursor-pointer"
                      >
                        <SafeImage
                          src={item.imageUrl}
                          alt={item.caption || 'গ্যালারি ছবি'}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      </button>
                      {item.caption && (
                        <p className="p-2.5 text-xs font-medium text-slate-700 dark:text-slate-300 truncate">
                          {item.caption}
                        </p>
                      )}
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => handleDeleteGallery(item.id)}
                          className="absolute top-2 right-2 w-8 h-8 rounded-full bg-red-600/90 text-white flex items-center justify-center shadow hover:bg-red-700 cursor-pointer"
                          aria-label="মুছে ফেলুন"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {lightboxImg && (
                <div
                  onClick={() => setLightboxImg(null)}
                  className="fixed inset-0 z-[60] bg-black/85 flex items-center justify-center p-4"
                >
                  <button
                    type="button"
                    onClick={() => setLightboxImg(null)}
                    className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 text-white flex items-center justify-center"
                  >
                    <X className="w-5 h-5" />
                  </button>
                  <div onClick={(e) => e.stopPropagation()} className="max-w-3xl w-full text-center">
                    <img
                      src={lightboxImg.imageUrl}
                      alt={lightboxImg.caption || 'ছবি'}
                      className="max-h-[80vh] mx-auto rounded-2xl object-contain"
                    />
                    {lightboxImg.caption && (
                      <p className="text-white text-sm mt-3">{lightboxImg.caption}</p>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {/* 2. MONTHLY FEES */}
          {activeFeature === 'fees' && (
            <>
              {canEdit && (
                <form
                  onSubmit={handleSaveFee}
                  className="bg-white dark:bg-[#121D22] rounded-2xl border border-teal-100/80 dark:border-slate-800 p-5 space-y-4"
                >
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {editingFeeId ? 'মাসিক ফি তথ্য এডিট করুন' : 'সদস্যের মাসিক ফি জমা করুন'}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    <input
                      type="text"
                      value={feeMemberName}
                      onChange={(e) => setFeeMemberName(e.target.value)}
                      placeholder="সদস্যের নাম"
                      required
                      className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F3F6F7] dark:bg-[#19262C] text-sm"
                    />
                    <input
                      type="tel"
                      value={feePhone}
                      onChange={(e) => setFeePhone(e.target.value)}
                      placeholder="মোবাইল নাম্বার (ঐচ্ছিক)"
                      className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F3F6F7] dark:bg-[#19262C] text-sm font-mono"
                    />
                    <input
                      type="number"
                      min={0}
                      value={feeAmount}
                      onChange={(e) => setFeeAmount(e.target.value)}
                      placeholder="টাকার পরিমাণ"
                      required
                      className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F3F6F7] dark:bg-[#19262C] text-sm font-mono"
                    />
                    <select
                      value={feeMonth}
                      onChange={(e) => setFeeMonth(e.target.value)}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F3F6F7] dark:bg-[#19262C] text-sm"
                    >
                      {BENGALI_MONTHS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      value={feeYear}
                      onChange={(e) => setFeeYear(Number(e.target.value))}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F3F6F7] dark:bg-[#19262C] text-sm font-mono"
                    />
                    <select
                      value={feeStatus}
                      onChange={(e) => setFeeStatus(e.target.value as 'paid' | 'due')}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F3F6F7] dark:bg-[#19262C] text-sm font-semibold"
                    >
                      <option value="paid">জমা হয়েছে</option>
                      <option value="due">বাকি রয়েছে</option>
                    </select>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={busy}
                      className="min-h-[44px] px-6 py-2 rounded-full bg-gradient-to-r from-[#0C8C96] to-[#17BFC8] text-white text-sm font-semibold cursor-pointer"
                    >
                      {editingFeeId ? 'আপডেট করুন' : 'সংরক্ষণ করুন'}
                    </button>
                    {editingFeeId && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingFeeId(null);
                          setFeeMemberName('');
                          setFeePhone('');
                        }}
                        className="min-h-[44px] px-4 py-2 rounded-full border border-slate-300 dark:border-slate-700 text-sm cursor-pointer"
                      >
                        বাতিল
                      </button>
                    )}
                  </div>
                </form>
              )}

              {/* Filter Tabs */}
              <div className="flex items-center justify-between flex-wrap gap-3">
                <div className="inline-flex p-1 rounded-xl bg-teal-100/60 dark:bg-slate-800 gap-1">
                  {[
                    { k: 'all', l: 'সকল' },
                    { k: 'paid', l: 'জমা হয়েছে' },
                    { k: 'due', l: 'বাকি রয়েছে' },
                  ].map((tab) => (
                    <button
                      key={tab.k}
                      type="button"
                      onClick={() => setFeeFilter(tab.k as 'all' | 'paid' | 'due')}
                      className={`min-h-[38px] px-4 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                        feeFilter === tab.k
                          ? 'bg-white dark:bg-[#121D22] text-[#087A82] dark:text-teal-300 shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {tab.l}
                    </button>
                  ))}
                </div>
                <p className="text-xs font-medium text-slate-600 dark:text-slate-400 tabular-nums">
                  মোট জমা:{' '}
                  <span className="font-bold text-emerald-700 dark:text-emerald-400">
                    {formatBdt(
                      monthlyFees
                        .filter((f) => f.status === 'paid')
                        .reduce((s, f) => s + Number(f.amount || 0), 0)
                    )}
                  </span>
                </p>
              </div>

              {filteredFees.length === 0 ? (
                <div className="rounded-2xl border border-teal-100/80 dark:border-slate-800 bg-white dark:bg-[#121D22] p-10 text-center text-sm text-slate-500">
                  কোনো মাসিক ফি তথ্য পাওয়া যায়নি।
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredFees.map((f) => (
                    <div
                      key={f.id}
                      className={`relative overflow-hidden rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm transition-all hover:shadow-md ${
                        f.status === 'paid'
                          ? 'bg-gradient-to-br from-white via-[#F6FCFC] to-emerald-50/55 dark:from-[#121D22] dark:via-[#132227] dark:to-emerald-950/20 border-teal-200/80 dark:border-teal-900/60'
                          : 'bg-gradient-to-br from-white via-[#FFF9FA] to-rose-50/60 dark:from-[#121D22] dark:via-[#1C1A22] dark:to-rose-950/20 border-rose-200/80 dark:border-rose-900/50'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`absolute left-0 top-0 bottom-0 w-1.5 ${
                          f.status === 'paid'
                            ? 'bg-gradient-to-b from-[#087A82] via-[#0E9AA3] to-emerald-500'
                            : 'bg-gradient-to-b from-rose-500 to-amber-500'
                        }`}
                      />
                      <div className="flex items-center gap-3 pl-2">
                        <div
                          className={`w-11 h-11 rounded-2xl flex items-center justify-center font-bold text-sm text-white shrink-0 shadow-sm ${
                            f.status === 'paid'
                              ? 'bg-gradient-to-br from-[#087A82] to-[#17BFC8]'
                              : 'bg-gradient-to-br from-rose-500 to-orange-500'
                          }`}
                        >
                          {f.memberName.slice(0, 1).toUpperCase()}
                        </div>
                        <div>
                          <h4 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                            {f.memberName}
                          </h4>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400 mt-0.5 tabular-nums">
                            <span className="font-medium text-[#0A7D86] dark:text-teal-300">
                              {f.monthName} {f.year}
                            </span>
                            {f.phone && (
                              <>
                                <span>·</span>
                                <span className="font-mono">{f.phone}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 pl-2 sm:pl-0">
                        <div
                          className={`px-3 py-1.5 rounded-xl border text-right ${
                            f.status === 'paid'
                              ? 'bg-emerald-500/10 border-emerald-200/80 dark:border-emerald-800/60'
                              : 'bg-rose-500/10 border-rose-200/80 dark:border-rose-800/60'
                          }`}
                        >
                          <p
                            className={`text-base font-bold font-mono tabular-nums ${
                              f.status === 'paid'
                                ? 'text-emerald-700 dark:text-emerald-300'
                                : 'text-rose-700 dark:text-rose-300'
                            }`}
                          >
                            {formatBdt(f.amount)}
                          </p>
                          <p
                            className={`text-[11px] font-bold ${
                              f.status === 'paid'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {f.status === 'paid' ? 'জমা হয়েছে' : 'বাকি আছে'}
                          </p>
                        </div>

                        {canEdit && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingFeeId(f.id);
                                setFeeMemberName(f.memberName);
                                setFeePhone(f.phone);
                                setFeeMonth(f.monthName);
                                setFeeYear(f.year);
                                setFeeAmount(String(f.amount));
                                setFeeStatus(f.status);
                              }}
                              className="min-h-[38px] min-w-[38px] rounded-xl border border-teal-200 dark:border-slate-700 bg-white dark:bg-[#19262C] text-[#0A7D86] dark:text-teal-300 hover:bg-teal-50 flex items-center justify-center cursor-pointer"
                              aria-label="এডিট"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteFee(f.id)}
                              className="min-h-[38px] min-w-[38px] rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/30 text-red-600 flex items-center justify-center cursor-pointer"
                              aria-label="ডিলিট"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* 3. BI-MONTHLY MEETING & EVENT SCHEDULE */}
          {activeFeature === 'meetings' && (
            <>
              {canEdit && (
                <form
                  onSubmit={handleAddMeeting}
                  className="bg-white dark:bg-[#121D22] rounded-2xl border border-teal-100/80 dark:border-slate-800 p-5 space-y-4"
                >
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    নতুন দ্বিমাসিক সভা বা ইভেন্ট সিডিউল যুক্ত করুন
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <input
                      type="text"
                      value={meetTitle}
                      onChange={(e) => setMeetTitle(e.target.value)}
                      placeholder="সভা বা ইভেন্টের শিরোনাম"
                      required
                      className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F3F6F7] dark:bg-[#19262C] text-sm"
                    />
                    <select
                      value={meetType}
                      onChange={(e) => setMeetType(e.target.value as 'meeting' | 'event')}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F3F6F7] dark:bg-[#19262C] text-sm"
                    >
                      <option value="meeting">দ্বিমাসিক সভা</option>
                      <option value="event">ইভেন্ট সিডিউল</option>
                    </select>
                    <input
                      type="date"
                      value={meetDate}
                      onChange={(e) => setMeetDate(e.target.value)}
                      required
                      className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F3F6F7] dark:bg-[#19262C] text-sm font-mono"
                    />
                    <input
                      type="text"
                      value={meetTime}
                      onChange={(e) => setMeetTime(e.target.value)}
                      placeholder="সময় (যেমন: বিকাল ৪:০০ ঘটিকা)"
                      required
                      className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F3F6F7] dark:bg-[#19262C] text-sm"
                    />
                  </div>
                  <input
                    type="text"
                    value={meetVenue}
                    onChange={(e) => setMeetVenue(e.target.value)}
                    placeholder="স্থান (যেমন: কেন্দ্রীয় মন্দির প্রাঙ্গণ)"
                    required
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F3F6F7] dark:bg-[#19262C] text-sm"
                  />
                  <textarea
                    rows={2}
                    value={meetAgenda}
                    onChange={(e) => setMeetAgenda(e.target.value)}
                    placeholder="আলোচ্য বিষয় বা বিস্তারিত (ঐচ্ছিক)"
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F3F6F7] dark:bg-[#19262C] text-sm"
                  />
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={meetCompleted}
                      onChange={(e) => setMeetCompleted(e.target.checked)}
                      className="w-4 h-4 accent-[#0E9AA3]"
                    />
                    <span>ইতিমধ্যে সম্পন্ন হয়েছে</span>
                  </label>
                  <div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="min-h-[44px] px-6 py-2 rounded-full bg-gradient-to-r from-[#0C8C96] to-[#17BFC8] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>সিডিউল যুক্ত করুন</span>
                    </button>
                  </div>
                </form>
              )}

              {meetings.length === 0 ? (
                <div className="rounded-2xl border border-teal-100/80 dark:border-slate-800 bg-white dark:bg-[#121D22] p-10 text-center text-sm text-slate-500">
                  এখনো কোনো সভা বা ইভেন্ট সিডিউল যুক্ত করা হয়নি।
                </div>
              ) : (
                <div className="space-y-4">
                  {meetings.map((m) => (
                    <div
                      key={m.id}
                      className="rounded-3xl overflow-hidden border border-teal-200/80 dark:border-teal-900/60 bg-gradient-to-br from-white via-[#F6FCFC] to-[#E9F8F9] dark:from-[#121D22] dark:via-[#142329] dark:to-[#162C33] shadow-sm hover:shadow-md transition-all"
                    >
                      {/* Vibrant Top Gradient Banner */}
                      <div
                        className={`px-5 py-3 flex items-center justify-between gap-3 text-white ${
                          m.scheduleType === 'event'
                            ? 'bg-gradient-to-r from-[#087A82] via-[#0E9AA3] to-[#17BFC8]'
                            : 'bg-gradient-to-r from-[#0A647B] via-[#0D899E] to-[#1ECAD3]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-2 h-2 rounded-full bg-cyan-200 shrink-0" />
                          <span className="text-xs font-bold tracking-wide truncate">
                            {m.scheduleType === 'event' ? 'বিশেষ ইভেন্ট সিডিউল' : 'দ্বিমাসিক সভা সিডিউল'}
                          </span>
                          <span className="text-white/60">·</span>
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                              m.isCompleted
                                ? 'bg-emerald-400/25 text-emerald-50'
                                : 'bg-white/20 text-white'
                            }`}
                          >
                            {m.isCompleted ? 'সম্পন্ন' : 'আসন্ন'}
                          </span>
                        </div>

                        {canEdit && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleToggleMeetingCompleted(m)}
                              title={m.isCompleted ? 'অসম্পন্ন হিসেবে চিহ্নিত করুন' : 'সম্পন্ন চিহ্নিত করুন'}
                              className={`min-h-[34px] min-w-[34px] rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                                m.isCompleted
                                  ? 'bg-emerald-500 text-white shadow-xs'
                                  : 'bg-white/20 hover:bg-white/30 text-white'
                              }`}
                            >
                              <CheckCircle2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteMeeting(m.id)}
                              className="min-h-[34px] min-w-[34px] rounded-xl bg-white/15 hover:bg-rose-500 text-white flex items-center justify-center transition-colors cursor-pointer"
                              aria-label="ডিলিট"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Card Body */}
                      <div className="p-5 space-y-3.5">
                        <h4 className="text-lg font-bold text-slate-900 dark:text-white leading-snug">
                          {m.title}
                        </h4>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs tabular-nums">
                          <div className="flex items-center gap-2.5 rounded-xl bg-white/85 dark:bg-[#19272E] border border-teal-100 dark:border-slate-700/70 px-3 py-2">
                            <span className="w-7 h-7 rounded-lg bg-teal-500/15 text-[#087A82] dark:text-teal-300 flex items-center justify-center shrink-0">
                              <Calendar className="w-3.5 h-3.5" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-[10px] text-slate-500 dark:text-slate-400">তারিখ</p>
                              <p className="font-bold font-mono text-slate-800 dark:text-slate-100 truncate">
                                {m.meetingDate}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2.5 rounded-xl bg-white/85 dark:bg-[#19272E] border border-teal-100 dark:border-slate-700/70 px-3 py-2">
                            <span className="w-7 h-7 rounded-lg bg-cyan-500/15 text-[#0E9AA3] dark:text-cyan-300 flex items-center justify-center shrink-0">
                              <Clock className="w-3.5 h-3.5" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-[10px] text-slate-500 dark:text-slate-400">সময়</p>
                              <p className="font-bold text-slate-800 dark:text-slate-100 truncate">
                                {m.meetingTime || 'নির্ধারিত সময়'}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2.5 rounded-xl bg-white/85 dark:bg-[#19272E] border border-teal-100 dark:border-slate-700/70 px-3 py-2">
                            <span className="w-7 h-7 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                              <MapPin className="w-3.5 h-3.5" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-[10px] text-slate-500 dark:text-slate-400">স্থান</p>
                              <p className="font-bold text-slate-800 dark:text-slate-100 truncate">
                                {m.venue}
                              </p>
                            </div>
                          </div>
                        </div>

                        {m.agenda && (
                          <p className="text-xs text-slate-700 dark:text-slate-300 bg-teal-50/70 dark:bg-[#18282F] border border-teal-100 dark:border-slate-800 rounded-xl px-3.5 py-2.5 leading-relaxed">
                            {m.agenda}
                          </p>
                        )}
                      </div>

                      {/* Clean Non-Wrapping Action Footer */}
                      <div className="px-5 py-3 bg-[#EBF7F8]/80 dark:bg-[#0E181D] border-t border-teal-100 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-[11px] font-medium text-[#0A7D86] dark:text-teal-400">
                          {union.name}
                        </span>
                        <div className="flex items-center gap-2">
                          <a
                            href={formatWhatsAppHref('', formatScheduleMessage(m))}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => void copyScheduleMessage(m, true)}
                            className="min-h-[38px] px-4 py-1.5 rounded-full bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>সেন্ড</span>
                          </a>
                          <button
                            type="button"
                            onClick={() => void copyScheduleMessage(m, false)}
                            className="min-h-[38px] px-3.5 py-1.5 rounded-full border border-teal-200 dark:border-slate-700 bg-white dark:bg-[#19262C] text-[#0B838B] dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>কপি</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleShareSchedule(m)}
                            className="min-h-[38px] px-4 py-1.5 rounded-full bg-gradient-to-r from-[#087A82] via-[#0E9AA3] to-[#17BFC8] hover:opacity-95 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                            <span>শেয়ার</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* 4. TRAINERS (প্রশিক্ষক) */}
          {activeFeature === 'trainers' && (
            <>
              <div className="rounded-2xl bg-gradient-to-r from-[#087A82] via-[#0E9AA3] to-[#17BFC8] text-white p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 shadow-sm">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-11 h-11 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
                    <Award className="w-6 h-6 text-white" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-base sm:text-lg font-bold leading-snug">
                      {union.name}-এর প্রশিক্ষকবৃন্দ
                    </h3>
                    <p className="text-xs text-cyan-100">
                      ইউনিয়নের হয়ে প্রশিক্ষণ নেওয়া সকল প্রশিক্ষকের পরিচিতি ও যোগাযোগ তথ্য
                    </p>
                  </div>
                </div>
                <span className="px-3.5 py-1.5 rounded-full bg-white/20 text-xs font-bold tabular-nums">
                  মোট: {trainers.length} জন
                </span>
              </div>

              {canEdit && (
                <form
                  onSubmit={handleSaveTrainer}
                  className="bg-white dark:bg-[#121D22] rounded-2xl border border-teal-100/80 dark:border-slate-800 p-5 space-y-4 shadow-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-bold flex items-center gap-2 text-slate-900 dark:text-white">
                      <Plus className="w-5 h-5 text-[#0E9AA3]" />
                      <span>{editingTrainerId ? 'প্রশিক্ষকের তথ্য সম্পাদনা' : 'নতুন প্রশিক্ষক যুক্ত করুন'}</span>
                    </h3>
                    {editingTrainerId && (
                      <button
                        type="button"
                        onClick={resetTrainerForm}
                        className="px-3 py-1 rounded-full border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        বাতিল
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={trainerName}
                      onChange={(e) => setTrainerName(e.target.value)}
                      placeholder="প্রশিক্ষকের নাম *"
                      required
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F3F6F7] dark:bg-[#19262C] text-sm outline-none focus:border-[#0E9AA3]"
                    />

                    <div>
                      <input
                        type="text"
                        list="union-trainer-school-options"
                        value={trainerSchool}
                        onChange={(e) => setTrainerSchool(e.target.value)}
                        placeholder="কোন স্কুলের শিক্ষার্থী *"
                        required
                        className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F3F6F7] dark:bg-[#19262C] text-sm outline-none focus:border-[#0E9AA3]"
                      />
                      {schools.length > 0 && (
                        <datalist id="union-trainer-school-options">
                          {schools.map((sc) => (
                            <option key={sc.id} value={sc.schoolName} />
                          ))}
                        </datalist>
                      )}
                    </div>

                    <input
                      type="text"
                      value={trainerStudy}
                      onChange={(e) => setTrainerStudy(e.target.value)}
                      placeholder="কিসে পড়ে (শ্রেণি / কলেজ / বিশ্ববিদ্যালয়) *"
                      required
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F3F6F7] dark:bg-[#19262C] text-sm outline-none focus:border-[#0E9AA3]"
                    />

                    <input
                      type="tel"
                      value={trainerPhone}
                      onChange={(e) => setTrainerPhone(e.target.value)}
                      placeholder="মোবাইল নাম্বার *"
                      required
                      className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F3F6F7] dark:bg-[#19262C] text-sm font-mono outline-none focus:border-[#0E9AA3]"
                    />

                    <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
                      <label className="flex-1 min-w-[200px] min-h-[46px] px-4 py-2 rounded-xl border border-dashed border-teal-300 dark:border-slate-700 bg-[#F3F6F7] dark:bg-[#19262C] flex items-center gap-2.5 cursor-pointer text-sm">
                        <Upload className="w-4 h-4 text-[#0E9AA3]" />
                        <span>{trainerPhoto ? 'ছবি নির্বাচিত হয়েছে (পরিবর্তন করুন)' : 'প্রশিক্ষকের ছবি আপলোড করুন'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleTrainerPhotoUpload}
                          className="hidden"
                        />
                      </label>

                      {trainerPhoto && (
                        <div className="flex items-center gap-2">
                          <img
                            src={trainerPhoto}
                            alt="Preview"
                            className="w-11 h-11 rounded-xl object-cover border border-teal-200"
                          />
                          <button
                            type="button"
                            onClick={() => setTrainerPhoto('')}
                            className="p-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 cursor-pointer"
                            title="ছবি সরান"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="min-h-[44px] px-6 py-2 rounded-full bg-gradient-to-r from-[#0C8C96] to-[#17BFC8] text-white font-semibold text-sm cursor-pointer disabled:opacity-60"
                  >
                    {busy ? 'সংরক্ষণ হচ্ছে...' : editingTrainerId ? 'তথ্য আপডেট করুন' : 'প্রশিক্ষক যুক্ত করুন'}
                  </button>
                </form>
              )}

              {trainers.length > 0 && (
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={trainerSearch}
                    onChange={(e) => setTrainerSearch(e.target.value)}
                    placeholder="নাম, স্কুল বা নাম্বার দিয়ে খুঁজুন..."
                    className="w-full min-h-[42px] pl-10 pr-4 py-2 rounded-xl border border-teal-100 dark:border-slate-700 bg-white dark:bg-[#121D22] text-sm outline-none focus:border-[#0E9AA3]"
                  />
                </div>
              )}

              {(() => {
                const q = trainerSearch.trim().toLowerCase();
                const filteredTrainers = !q
                  ? trainers
                  : trainers.filter(
                      (tr) =>
                        tr.name.toLowerCase().includes(q) ||
                        tr.schoolName.toLowerCase().includes(q) ||
                        tr.studyingIn.toLowerCase().includes(q) ||
                        tr.phone.toLowerCase().includes(q)
                    );

                if (filteredTrainers.length === 0) {
                  return (
                    <div className="rounded-2xl border border-teal-100/80 dark:border-slate-800 bg-white dark:bg-[#121D22] p-10 text-center text-sm text-slate-500">
                      {trainers.length === 0
                        ? 'এখনো কোনো প্রশিক্ষকের তথ্য যুক্ত করা হয়নি।'
                        : 'খুঁজে পাওয়া যায়নি। অন্য নাম বা স্কুল দিয়ে চেষ্টা করুন।'}
                    </div>
                  );
                }

                return (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {filteredTrainers.map((tr) => (
                      <div
                        key={tr.id}
                        className="rounded-2xl border border-teal-100/90 dark:border-slate-800 bg-white dark:bg-[#121D22] overflow-hidden shadow-xs hover:shadow-md transition-shadow flex flex-col justify-between"
                      >
                        <div className="p-4 space-y-3.5">
                          <div className="flex items-start justify-between gap-2.5">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-teal-50 to-cyan-100 dark:from-[#19262C] dark:to-[#132227] border border-teal-200/80 dark:border-teal-800/70 overflow-hidden flex items-center justify-center shrink-0">
                                {tr.photoUrl ? (
                                  <SafeImage
                                    src={tr.photoUrl}
                                    alt={tr.name}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <User className="w-7 h-7 text-[#0E9AA3]" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <h4 className="text-base font-bold text-slate-900 dark:text-white leading-snug break-words">
                                  {tr.name}
                                </h4>
                                <span className="mt-1 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-teal-50 dark:bg-teal-950/60 text-[#087A82] dark:text-teal-300 text-[11px] font-semibold">
                                  <BookOpen className="w-3 h-3 shrink-0" />
                                  <span className="truncate">{tr.studyingIn}</span>
                                </span>
                              </div>
                            </div>

                            {canEdit && (
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingTrainerId(tr.id);
                                    setTrainerName(tr.name);
                                    setTrainerPhoto(tr.photoUrl || '');
                                    setTrainerSchool(tr.schoolName);
                                    setTrainerStudy(tr.studyingIn);
                                    setTrainerPhone(tr.phone);
                                  }}
                                  className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-teal-50 dark:hover:bg-slate-700 cursor-pointer"
                                  title="সম্পাদনা"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteTrainer(tr.id)}
                                  className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-600 hover:bg-rose-100 cursor-pointer"
                                  title="মুছে ফেলুন"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            )}
                          </div>

                          <div className="space-y-2 text-xs">
                            <div className="flex items-start gap-2 rounded-xl bg-[#F3F9FA] dark:bg-[#18262C] border border-teal-100/70 dark:border-slate-800 px-3 py-2">
                              <GraduationCap className="w-4 h-4 text-[#0E9AA3] shrink-0 mt-0.5" />
                              <div className="min-w-0">
                                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                  কোন স্কুলের শিক্ষার্থী
                                </p>
                                <p className="font-semibold text-slate-800 dark:text-slate-100 break-words">
                                  {tr.schoolName}
                                </p>
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="px-4 py-2.5 bg-[#EBF7F8]/80 dark:bg-[#0E181D] border-t border-teal-100 dark:border-slate-800 flex items-center justify-between gap-2">
                          <span className="text-xs font-mono font-semibold text-slate-700 dark:text-slate-200 truncate">
                            {tr.phone}
                          </span>
                          <a
                            href={`tel:${tr.phone}`}
                            className="min-h-[32px] px-3 py-1 rounded-full bg-gradient-to-r from-[#087A82] to-[#14B5BE] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                          >
                            <Phone className="w-3 h-3" />
                            <span>কল করুন</span>
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </>
          )}
        </div>
      </motion.div>
    </AnimatePresence>
  );
};
