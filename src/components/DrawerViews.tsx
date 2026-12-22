import React, { Suspense, lazy, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Building2,
  Cake,
  Check,
  Edit3,
  Globe,
  Info,
  LogOut,
  MessageCircle,
  Pencil,
  Phone,
  PhoneCall,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, formatWhatsAppHref, readFileAsResizedDataUrl } from '../lib/api.ts';
import {
  type AppUser,
  type BirthdayCardItem,
  type CommitteeDirector,
  type GlobalSettings,
  type PolicyStep,
  SOCIAL_BUTTON_ICONS,
  type UnionInfo,
} from '../types/bagishik.ts';
const BirthdayCardStudio = lazy(() =>
  import('./BirthdayCardStudio.tsx').then((m) => ({ default: m.BirthdayCardStudio }))
);
import { LogoBadge, SafeImage } from './CommonUI.tsx';
import { PWAInstallDrawerCard } from './PWAInstallBanner.tsx';

export type DrawerPageType = 'contact' | 'policies' | 'birthday' | 'about' | null;

const CONTACT_LOGOS = {
  facebook: 'https://i.postimg.cc/vTz3y8Xv/image.png',
  whatsapp: 'https://i.postimg.cc/VkT4mVB8/image.png',
  number: 'https://i.postimg.cc/26NwBLKc/image.png',
};

const ContactButtonLogo: React.FC<{
  src: string;
  alt: string;
  fallback: React.ReactNode;
}> = ({ src, alt, fallback }) => {
  const [failed, setFailed] = useState(false);
  if (failed) return <>{fallback}</>;
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-4 h-4 rounded-sm object-contain shrink-0"
    />
  );
};

interface SideDrawerProps {
  open: boolean;
  onClose: () => void;
  user: AppUser;
  union: UnionInfo;
  canEdit: boolean;
  onSelectPage: (page: DrawerPageType) => void;
  onLogout: () => void;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error', text: string) => void;
}

export const SideDrawer: React.FC<SideDrawerProps> = ({
  open,
  onClose,
  user,
  union,
  canEdit,
  onSelectPage,
  onLogout,
  onRefresh,
  onToast,
}) => {
  const [editingProfile, setEditingProfile] = useState(false);
  const [unionName, setUnionName] = useState(union.name);
  const [unionLogo, setUnionLogo] = useState(union.logoUrl);
  const [saving, setSaving] = useState(false);

  const handleLogoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readFileAsResizedDataUrl(file, 400, 0.85);
      setUnionLogo(dataUrl);
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'লোগো আপলোড ব্যর্থ হয়েছে।');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/union/profile', {
        method: 'PATCH',
        body: JSON.stringify({ name: unionName, logoUrl: unionLogo }),
      });
      setEditingProfile(false);
      onToast('success', 'ইউনিয়ন প্রোফাইল আপডেট হয়েছে!');
      await onRefresh();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'আপডেট করা যায়নি।');
    } finally {
      setSaving(false);
    }
  };

  const drawerButtons: Array<{
    key: Exclude<DrawerPageType, null>;
    label: string;
    subtitle: string;
    icon: React.ReactNode;
  }> = [
    {
      key: 'contact',
      label: 'যোগাযোগ',
      subtitle: 'ফেসবুক, হোয়াটসঅ্যাপ ও জরুরি নাম্বার',
      icon: <PhoneCall className="w-5 h-5 text-[#0E9AA3] dark:text-teal-400" />,
    },
    {
      key: 'policies',
      label: 'বাগীশিক এর নীতিমালা',
      subtitle: 'সংগঠনের ধাপে ধাপে আদর্শ ও নিয়মাবলি',
      icon: <BookOpen className="w-5 h-5 text-cyan-700 dark:text-cyan-400" />,
    },
    {
      key: 'birthday',
      label: 'জন্মদিন কার্ড',
      subtitle: canEdit ? 'ইউনিয়ন থিমে শুভেচ্ছা কার্ড তৈরি করুন' : 'ইউনিয়নের সকল জন্মদিন কার্ড দেখুন',
      icon: <Cake className="w-5 h-5 text-pink-600 dark:text-pink-400" />,
    },
    {
      key: 'about',
      label: 'Apps সম্পর্কে জানুন',
      subtitle: 'পরিচালনা কমিটি ও ডেভেলপার পরিচিতি',
      icon: <Info className="w-5 h-5 text-teal-600 dark:text-teal-400" />,
    },
  ];

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/45 backdrop-blur-sm"
          />

          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 320, damping: 32 }}
            className="relative z-10 w-full max-w-sm bg-white dark:bg-[#121D22] h-full shadow-2xl border-l border-teal-100 dark:border-slate-800 flex flex-col overflow-y-auto"
          >
            {/* Top Profile Info */}
            <div className="p-5 bg-gradient-to-br from-[#087A82] via-[#0E9AA3] to-[#17BFC8] text-white">
              <div className="flex items-start justify-between gap-3 mb-4">
                <span className="text-xs font-medium text-cyan-100/90">ইউনিয়ন প্রোফাইল</span>
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[36px] min-w-[36px] rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
                  aria-label="মেনু বন্ধ করুন"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {!editingProfile ? (
                <div className="flex items-center gap-3.5">
                  <LogoBadge src={union.logoUrl} alt={union.name} sizeClass="w-14 h-14" />
                  <div className="flex-1 min-w-0">
                    <h3 className="text-base font-bold leading-snug">{union.name}</h3>
                    <p className="text-xs text-cyan-50/90 mt-0.5 truncate">
                      {user.name} ·{' '}
                      {user.role === 'union_admin'
                        ? 'ইউনিয়ন এডমিন'
                        : user.role === 'sub_admin'
                        ? 'সাব-এডমিন'
                        : 'সদস্য'}
                    </p>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => {
                        setUnionName(union.name);
                        setUnionLogo(union.logoUrl);
                        setEditingProfile(true);
                      }}
                      className="min-h-[38px] min-w-[38px] rounded-xl bg-white/20 hover:bg-white/30 flex items-center justify-center cursor-pointer shrink-0"
                      title="নাম ও লোগো এডিট করুন"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ) : (
                <form onSubmit={handleSaveProfile} className="space-y-3 bg-black/20 p-3 rounded-2xl">
                  <div className="flex items-center gap-3">
                    <LogoBadge src={unionLogo} alt={unionName} sizeClass="w-12 h-12" />
                    <label className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-white/20 hover:bg-white/30 cursor-pointer">
                      লোগো পরিবর্তন
                      <input type="file" accept="image/*" onChange={handleLogoFile} className="hidden" />
                    </label>
                  </div>
                  <input
                    type="text"
                    value={unionName}
                    onChange={(e) => setUnionName(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-xl bg-white text-slate-900 text-xs font-semibold"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      disabled={saving}
                      className="flex-1 py-2 rounded-lg bg-white text-[#0A7D86] font-bold text-xs cursor-pointer"
                    >
                      {saving ? 'সেভ হচ্ছে...' : 'সেভ করুন'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingProfile(false)}
                      className="px-3 py-2 rounded-lg bg-white/15 text-xs cursor-pointer"
                    >
                      বাতিল
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* 4 Drawer Navigation Buttons */}
            <div className="p-4 space-y-2.5 flex-1">
              {drawerButtons.map((btn, i) => (
                <motion.button
                  key={btn.key}
                  type="button"
                  initial={{ opacity: 0, x: 16 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.04 * i }}
                  onClick={() => {
                    onSelectPage(btn.key);
                    onClose();
                  }}
                  className="w-full min-h-[58px] p-3.5 rounded-2xl border border-teal-100/80 dark:border-slate-800 bg-[#F4FAFA] dark:bg-[#162329] hover:bg-teal-50 dark:hover:bg-slate-800 transition-colors flex items-center gap-3.5 text-left cursor-pointer"
                >
                  <div className="w-10 h-10 rounded-xl bg-white dark:bg-[#121D22] border border-teal-100 dark:border-slate-700 flex items-center justify-center shrink-0">
                    {btn.icon}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{btn.label}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{btn.subtitle}</p>
                  </div>
                </motion.button>
              ))}

              {/* Download App button right below "Apps সম্পর্কে জানুন" */}
              <PWAInstallDrawerCard onToast={onToast} />
            </div>

            {/* Footer Logout */}
            <div className="p-4 border-t border-teal-100/80 dark:border-slate-800">
              <button
                type="button"
                onClick={onLogout}
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl border border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-400 font-semibold text-sm flex items-center justify-center gap-2 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>লগআউট করুন</span>
              </button>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
};

interface DrawerSubpageModalProps {
  activePage: DrawerPageType;
  onClose: () => void;
  union: UnionInfo;
  canEdit: boolean;
  policies: PolicyStep[];
  birthdayCards: BirthdayCardItem[];
  globalSettings: GlobalSettings;
  committeeDirectors: CommitteeDirector[];
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error', text: string) => void;
}

export const DrawerSubpageModal: React.FC<DrawerSubpageModalProps> = ({
  activePage,
  onClose,
  union,
  canEdit,
  policies,
  birthdayCards,
  globalSettings,
  committeeDirectors,
  onRefresh,
  onToast,
}) => {
  // Contact Edit state
  const [editingField, setEditingField] = useState<'fb' | 'wa' | 'em' | null>(null);
  const [fieldVal, setFieldVal] = useState('');

  // Policy Add / Edit state
  const [policyTitle, setPolicyTitle] = useState('');
  const [policyDesc, setPolicyDesc] = useState('');
  const [editingPolicyId, setEditingPolicyId] = useState<string | null>(null);
  const [editPolicyTitle, setEditPolicyTitle] = useState('');
  const [editPolicyDesc, setEditPolicyDesc] = useState('');

  if (!activePage) return null;

  const saveContactField = async (field: 'fb' | 'wa' | 'em') => {
    try {
      const payload =
        field === 'fb'
          ? { contactFacebook: fieldVal }
          : field === 'wa'
          ? { contactWhatsapp: fieldVal }
          : { contactEmergency: fieldVal };
      await apiFetch('/api/union/contact', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setEditingField(null);
      onToast('success', 'যোগাযোগের তথ্য সংরক্ষিত হয়েছে।');
      await onRefresh();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'সংরক্ষণ ব্যর্থ হয়েছে।');
    }
  };

  const handleAddPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/union/policies', {
        method: 'POST',
        body: JSON.stringify({ title: policyTitle, description: policyDesc }),
      });
      setPolicyTitle('');
      setPolicyDesc('');
      onToast('success', 'নতুন নীতিমালা যুক্ত হয়েছে।');
      await onRefresh();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'যুক্ত করা যায়নি।');
    }
  };

  const handleUpdatePolicy = async (id: string) => {
    try {
      await apiFetch(`/api/union/policies/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: editPolicyTitle, description: editPolicyDesc }),
      });
      setEditingPolicyId(null);
      onToast('success', 'নীতিমালা আপডেট হয়েছে।');
      await onRefresh();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'আপডেট করা যায়নি।');
    }
  };

  const handleDeletePolicy = async (id: string) => {
    try {
      await apiFetch(`/api/union/policies/${id}`, { method: 'DELETE' });
      onToast('success', 'নীতিমালা মুছে ফেলা হয়েছে।');
      await onRefresh();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    }
  };

  const pageTitleMap: Record<Exclude<DrawerPageType, null>, string> = {
    contact: 'যোগাযোগ তথ্য',
    policies: 'বাগীশিক এর নীতিমালা',
    birthday: 'জন্মদিন কার্ড',
    about: 'Apps সম্পর্কে জানুন',
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 bg-[#DDF0F2] dark:bg-[#0B1316] overflow-y-auto overflow-x-hidden"
      >
        {/* Sticky Subpage Header */}
        <header className="sticky top-0 z-20 bg-gradient-to-r from-[#087A82] via-[#0E9AA3] to-[#13B4BC] dark:from-[#0E242B] dark:via-[#102E37] dark:to-[#133842] text-white border-b border-white/15 dark:border-slate-800 px-4 sm:px-6 h-14 flex items-center justify-between shadow-sm">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 flex items-center gap-2 text-sm font-semibold text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>ফিরে যান</span>
          </button>
          <h2 className="text-base font-bold text-white truncate px-2">
            {pageTitleMap[activePage]}
          </h2>
          <div className="w-20 shrink-0" />
        </header>

        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
          {/* 1. CONTACT GRADIENT CARD VIEW */}
          {activePage === 'contact' && (
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
              className="max-w-2xl mx-auto rounded-3xl p-4 sm:p-6 bg-gradient-to-br from-[#087A82] via-[#0E9AA3] to-[#17BFC8] text-white shadow-xl space-y-4"
            >
              <div className="flex flex-col sm:flex-row items-center justify-center text-center sm:text-left gap-3">
                <LogoBadge src={union.logoUrl} alt={union.name} sizeClass="w-12 h-12" />
                <div>
                  <p className="text-[11px] text-cyan-100/90">অফিশিয়াল যোগাযোগ মাধ্যম</p>
                  <h3 className="text-lg sm:text-xl font-bold leading-snug">{union.name}</h3>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 max-w-xs sm:max-w-none mx-auto">
                {/* Facebook Compact Card */}
                <div className="relative rounded-2xl bg-white/15 backdrop-blur-md border border-white/25 px-3.5 py-3 flex flex-col items-center text-center justify-between gap-2.5">
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingField('fb');
                        setFieldVal(union.contactFacebook || '');
                      }}
                      className="absolute top-2 right-2 w-7 h-7 rounded-full bg-white text-slate-900 flex items-center justify-center shadow hover:scale-105 transition-transform cursor-pointer"
                      title="ফেসবুক লিংক এডিট করুন"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  )}
                  <div className="w-full px-4">
                    <p className="text-sm font-bold">ফেসবুক পেজ</p>
                    <p className="text-[11px] text-cyan-50/85 truncate mt-0.5">
                      {union.contactFacebook || 'লিংক যুক্ত করা হয়নি'}
                    </p>
                  </div>
                  {editingField === 'fb' ? (
                    <div className="w-full space-y-1.5">
                      <input
                        type="url"
                        value={fieldVal}
                        onChange={(e) => setFieldVal(e.target.value)}
                        placeholder="https://facebook.com/..."
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white text-slate-900 text-xs"
                      />
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => saveContactField('fb')}
                          className="flex-1 py-1.5 rounded-lg bg-white text-[#087A82] font-bold text-xs cursor-pointer"
                        >
                          সেভ
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingField(null)}
                          className="px-2.5 py-1.5 rounded-lg bg-black/25 text-xs cursor-pointer"
                        >
                          বাতিল
                        </button>
                      </div>
                    </div>
                  ) : (
                    <a
                      href={union.contactFacebook || '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mx-auto min-h-[38px] px-5 py-1.5 rounded-full bg-white text-[#087A82] font-bold text-xs inline-flex items-center justify-center gap-2 shadow-sm hover:bg-cyan-50 transition-colors whitespace-nowrap"
                    >
                      <ContactButtonLogo
                        src={CONTACT_LOGOS.facebook}
                        alt="Facebook"
                        fallback={<Globe className="w-4 h-4 text-[#1877F2]" />}
                      />
                      <span>ভিজিট করুন</span>
                    </a>
                  )}
                </div>

                {/* WhatsApp Compact Card */}
                <div className="relative rounded-2xl bg-white/15 backdrop-blur-md border border-white/25 px-3.5 py-3 flex flex-col items-center text-center justify-between gap-2.5">
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingField('wa');
                        setFieldVal(union.contactWhatsapp || '');
                      }}
                      className="absolute top-2 right-2 w-7 h-7 rounded-full bg-white text-slate-900 flex items-center justify-center shadow hover:scale-105 transition-transform cursor-pointer"
                      title="হোয়াটসঅ্যাপ নাম্বার এডিট করুন"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  )}
                  <div className="w-full px-4">
                    <p className="text-sm font-bold">হোয়াটসঅ্যাপ</p>
                    <p className="text-[11px] font-mono tabular-nums text-cyan-50/85 truncate mt-0.5">
                      {union.contactWhatsapp || 'নাম্বার যুক্ত করা হয়নি'}
                    </p>
                  </div>
                  {editingField === 'wa' ? (
                    <div className="w-full space-y-1.5">
                      <input
                        type="text"
                        value={fieldVal}
                        onChange={(e) => setFieldVal(e.target.value)}
                        placeholder="+8801XXXXXXXXX"
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white text-slate-900 text-xs font-mono"
                      />
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => saveContactField('wa')}
                          className="flex-1 py-1.5 rounded-lg bg-white text-[#087A82] font-bold text-xs cursor-pointer"
                        >
                          সেভ
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingField(null)}
                          className="px-2.5 py-1.5 rounded-lg bg-black/25 text-xs cursor-pointer"
                        >
                          বাতিল
                        </button>
                      </div>
                    </div>
                  ) : (
                    <a
                      href={formatWhatsAppHref(union.contactWhatsapp)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mx-auto min-h-[38px] px-5 py-1.5 rounded-full bg-[#16A34A] text-white font-bold text-xs inline-flex items-center justify-center gap-2 shadow-sm hover:bg-[#15803D] transition-colors whitespace-nowrap"
                    >
                      <ContactButtonLogo
                        src={CONTACT_LOGOS.whatsapp}
                        alt="WhatsApp"
                        fallback={<MessageCircle className="w-4 h-4 text-white" />}
                      />
                      <span>মেসেজ পাঠান</span>
                    </a>
                  )}
                </div>

                {/* Emergency Number Compact Card */}
                <div className="relative rounded-2xl bg-white/15 backdrop-blur-md border border-white/25 px-3.5 py-3 flex flex-col items-center text-center justify-between gap-2.5">
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingField('em');
                        setFieldVal(union.contactEmergency || '');
                      }}
                      className="absolute top-2 right-2 w-7 h-7 rounded-full bg-white text-slate-900 flex items-center justify-center shadow hover:scale-105 transition-transform cursor-pointer"
                      title="জরুরি নাম্বার এডিট করুন"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  )}
                  <div className="w-full px-4">
                    <p className="text-sm font-bold">জরুরি নাম্বার</p>
                    <p className="text-[11px] font-mono tabular-nums text-cyan-50/85 truncate mt-0.5">
                      {union.contactEmergency || 'নাম্বার যুক্ত করা হয়নি'}
                    </p>
                  </div>
                  {editingField === 'em' ? (
                    <div className="w-full space-y-1.5">
                      <input
                        type="tel"
                        value={fieldVal}
                        onChange={(e) => setFieldVal(e.target.value)}
                        placeholder="+8801XXXXXXXXX"
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white text-slate-900 text-xs font-mono"
                      />
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => saveContactField('em')}
                          className="flex-1 py-1.5 rounded-lg bg-white text-[#087A82] font-bold text-xs cursor-pointer"
                        >
                          সেভ
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingField(null)}
                          className="px-2.5 py-1.5 rounded-lg bg-black/25 text-xs cursor-pointer"
                        >
                          বাতিল
                        </button>
                      </div>
                    </div>
                  ) : (
                    <a
                      href={`tel:${union.contactEmergency}`}
                      className="mx-auto min-h-[38px] px-5 py-1.5 rounded-full bg-white text-[#087A82] font-bold text-xs inline-flex items-center justify-center gap-2 shadow-sm hover:bg-cyan-50 transition-colors whitespace-nowrap"
                    >
                      <ContactButtonLogo
                        src={CONTACT_LOGOS.number}
                        alt="Number"
                        fallback={<Phone className="w-4 h-4 text-[#087A82]" />}
                      />
                      <span>কল করুন</span>
                    </a>
                  )}
                </div>
              </div>
            </motion.div>
          )}

          {/* 2. BAGISHIK POLICIES STEP BY STEP */}
          {activePage === 'policies' && (
            <div className="space-y-6">
              {canEdit && (
                <form
                  onSubmit={handleAddPolicy}
                  className="bg-white dark:bg-[#121D22] rounded-2xl border border-teal-100/80 dark:border-slate-800 p-5 space-y-3"
                >
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    নতুন নীতিমালা ধাপ যুক্ত করুন
                  </h3>
                  <input
                    type="text"
                    value={policyTitle}
                    onChange={(e) => setPolicyTitle(e.target.value)}
                    placeholder="নীতিমালার শিরোনাম"
                    required
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F3F6F7] dark:bg-[#19262C] text-sm"
                  />
                  <textarea
                    rows={3}
                    value={policyDesc}
                    onChange={(e) => setPolicyDesc(e.target.value)}
                    placeholder="বিস্তারিত নীতিমালা লিখুন..."
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-[#F3F6F7] dark:bg-[#19262C] text-sm"
                  />
                  <button
                    type="submit"
                    className="min-h-[44px] px-6 py-2 rounded-full bg-gradient-to-r from-[#0C8C96] to-[#17BFC8] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>নীতিমালা যুক্ত করুন</span>
                  </button>
                </form>
              )}

              <div className="space-y-4">
                {policies.map((p, idx) => (
                  <motion.div
                    key={p.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: idx * 0.04 }}
                    className="bg-white dark:bg-[#121D22] rounded-2xl border border-teal-100/80 dark:border-slate-800 p-5"
                  >
                    {editingPolicyId === p.id ? (
                      <div className="space-y-3">
                        <input
                          type="text"
                          value={editPolicyTitle}
                          onChange={(e) => setEditPolicyTitle(e.target.value)}
                          className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-[#F3F6F7] dark:bg-[#19262C] text-sm font-semibold"
                        />
                        <textarea
                          rows={3}
                          value={editPolicyDesc}
                          onChange={(e) => setEditPolicyDesc(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-[#F3F6F7] dark:bg-[#19262C] text-sm"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => handleUpdatePolicy(p.id)}
                            className="min-h-[40px] px-4 py-1.5 rounded-xl bg-[#0E9AA3] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="w-4 h-4" />
                            <span>সেভ করুন</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingPolicyId(null)}
                            className="min-h-[40px] px-4 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                          >
                            বাতিল
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex items-start gap-3.5">
                          <span className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-[#0B838B] dark:text-teal-400 font-bold text-sm flex items-center justify-center shrink-0 tabular-nums">
                            {idx + 1}
                          </span>
                          <div>
                            <h4 className="text-base font-bold text-slate-900 dark:text-white">
                              {p.title}
                            </h4>
                            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                              {p.description}
                            </p>
                          </div>
                        </div>

                        {canEdit && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPolicyId(p.id);
                                setEditPolicyTitle(p.title);
                                setEditPolicyDesc(p.description);
                              }}
                              className="min-h-[38px] min-w-[38px] rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-teal-50 dark:hover:bg-slate-800 cursor-pointer"
                              aria-label="এডিট"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeletePolicy(p.id)}
                              className="min-h-[38px] min-w-[38px] rounded-xl border border-red-200 dark:border-red-900/50 flex items-center justify-center text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                              aria-label="ডিলিট"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </motion.div>
                ))}
              </div>
            </div>
          )}

          {/* 3. BIRTHDAY CARD STUDIO */}
          {activePage === 'birthday' && (
            <Suspense
              fallback={
                <div className="p-8 flex justify-center">
                  <div className="w-7 h-7 rounded-full border-4 border-[#0E9AA3] border-t-transparent animate-spin" />
                </div>
              }
            >
              <BirthdayCardStudio
                union={union}
                cards={birthdayCards}
                canEdit={canEdit}
                onRefresh={onRefresh}
                onToast={onToast}
              />
            </Suspense>
          )}

          {/* 4. ABOUT APP (READ-ONLY GLOBAL COMMITTEE & DEVELOPER) */}
          {activePage === 'about' && (
            <div className="space-y-8">
              {/* Committee Directors — All Members in One Unified Card */}
              <section>
                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                  className="rounded-3xl bg-gradient-to-br from-[#CFEFF3] via-[#BDE5EB] to-[#AADCE4] dark:from-[#10242B] dark:via-[#122B33] dark:to-[#16343E] border border-[#72C8D4] dark:border-teal-800/70 shadow-lg overflow-hidden"
                >
                  {/* Card Header */}
                  <div className="bg-gradient-to-r from-[#087A82] via-[#0E9AA3] to-[#13B4BC] dark:from-[#0E242B] dark:to-[#153540] text-white px-5 py-4 border-b border-white/15 dark:border-teal-800/70 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-11 h-11 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
                        <Users className="w-5 h-5 text-white" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-base sm:text-lg font-bold leading-snug">
                          অ্যাপ পরিচালনা কমিটি
                        </h3>
                        <p className="text-xs text-cyan-50/90 mt-0.5">
                          যাদের তত্ত্বাবধান ও দিকনির্দেশনায় প্ল্যাটফর্মটি পরিচালিত হচ্ছে
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-[11px] text-cyan-100/90">মোট সদস্য</p>
                      <p className="text-base sm:text-lg font-extrabold tabular-nums">
                        {committeeDirectors.length} জন
                      </p>
                    </div>
                  </div>

                  {/* Unified Member Rows Inside Single Card */}
                  {committeeDirectors.length === 0 ? (
                    <div className="p-8 text-center">
                      <p className="text-sm font-semibold text-[#064A50] dark:text-teal-200">
                        পরিচালনা কমিটির কোনো সদস্যের তথ্য এখনো যুক্ত করা হয়নি।
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-[#7ECAD5]/75 dark:divide-teal-800/70">
                      {committeeDirectors.map((dir, idx) => (
                        <div
                          key={dir.id}
                          className="p-5 sm:p-6 transition-colors hover:bg-white/25 dark:hover:bg-white/5"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                            {/* Member Portrait + Primary Identity */}
                            <div className="flex items-start gap-4 min-w-0">
                              <div className="w-18 h-18 sm:w-20 sm:h-20 rounded-2xl p-1 bg-gradient-to-br from-[#087A82] to-[#17BFC8] shadow-md shrink-0">
                                <SafeImage
                                  src={dir.photoUrl}
                                  alt={dir.name}
                                  fallbackLabel={dir.name.slice(0, 2)}
                                  className="w-full h-full rounded-[12px] object-cover bg-white"
                                />
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className="text-[11px] font-semibold text-[#087A82] dark:text-teal-300 tabular-nums">
                                  সদস্য #{String(idx + 1).padStart(2, '0')} · পরিচালনা পর্ষদ
                                </p>
                                <h4 className="text-base sm:text-lg font-extrabold text-[#053539] dark:text-white leading-snug mt-0.5 break-words">
                                  {dir.name}
                                </h4>
                                <p className="text-xs sm:text-sm font-semibold text-[#0B5D63] dark:text-cyan-200 mt-1 break-words">
                                  {dir.role || 'কেন্দ্রীয় পরিচালক'}
                                </p>
                              </div>
                            </div>

                            {/* Direct Contact Buttons */}
                            {dir.whatsapp && (
                              <div className="flex items-center gap-2 sm:shrink-0">
                                <a
                                  href={formatWhatsAppHref(dir.whatsapp)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="flex-1 sm:flex-initial min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-r from-[#16A34A] to-[#15803D] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-sm hover:opacity-95 transition-opacity whitespace-nowrap"
                                >
                                  <MessageCircle className="w-4 h-4 shrink-0" />
                                  <span>হোয়াটসঅ্যাপ</span>
                                </a>
                                <a
                                  href={`tel:${dir.whatsapp}`}
                                  className="flex-1 sm:flex-initial min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-r from-[#087A82] to-[#13B4BC] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-sm hover:opacity-95 transition-opacity whitespace-nowrap"
                                >
                                  <PhoneCall className="w-4 h-4 shrink-0" />
                                  <span>কল করুন</span>
                                </a>
                              </div>
                            )}
                          </div>

                          {/* Complete Member Details Grid */}
                          <dl className="mt-4 pt-3.5 border-t border-[#8CD3DD]/60 dark:border-teal-800/50 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                            <div className="flex sm:flex-col items-center sm:items-start justify-between gap-2">
                              <dt className="text-[#0A5A61] dark:text-slate-400 font-medium flex items-center gap-1.5 shrink-0">
                                <UserCheck className="w-3.5 h-3.5 text-[#087A82] dark:text-teal-400" />
                                <span>পদবি ও দায়িত্ব</span>
                              </dt>
                              <dd className="text-[#053539] dark:text-slate-100 font-semibold text-right sm:text-left break-words">
                                {dir.role || 'নির্ধারিত নয়'}
                              </dd>
                            </div>
                            <div className="flex sm:flex-col items-center sm:items-start justify-between gap-2">
                              <dt className="text-[#0A5A61] dark:text-slate-400 font-medium flex items-center gap-1.5 shrink-0">
                                <Building2 className="w-3.5 h-3.5 text-[#087A82] dark:text-teal-400" />
                                <span>সংগঠন</span>
                              </dt>
                              <dd className="text-[#053539] dark:text-slate-100 font-semibold text-right sm:text-left break-words">
                                {globalSettings.appName}
                              </dd>
                            </div>
                            <div className="flex sm:flex-col items-center sm:items-start justify-between gap-2">
                              <dt className="text-[#0A5A61] dark:text-slate-400 font-medium flex items-center gap-1.5 shrink-0">
                                <Phone className="w-3.5 h-3.5 text-[#087A82] dark:text-teal-400" />
                                <span>মোবাইল / হোয়াটসঅ্যাপ</span>
                              </dt>
                              <dd className="text-[#053539] dark:text-slate-100 font-mono tabular-nums font-bold text-right sm:text-left">
                                {dir.whatsapp || 'যুক্ত করা হয়নি'}
                              </dd>
                            </div>
                          </dl>
                        </div>
                      ))}
                    </div>
                  )}
                </motion.div>
              </section>

              {/* Developer Info Card (Luxury Showcase + Continuous Slow Name Animation + Slow Left/Right Button Entrance) */}
              <section>
                <motion.div
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
                  className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#053C42] via-[#087A82] to-[#0D969E] dark:from-[#071C21] dark:via-[#0B2E35] dark:to-[#10424B] text-white border border-cyan-300/30 dark:border-teal-700/60 shadow-2xl p-6 sm:p-8"
                >
                  {/* Ambient soft lighting accents (pointer-events-none) */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-80 h-80 rounded-full bg-[#22D3EE]/20 blur-3xl"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -bottom-24 -right-16 w-64 h-64 rounded-full bg-[#04282C]/45 blur-2xl"
                  />

                  <div className="relative z-10 text-center">
                    <div className="inline-flex items-center justify-center gap-2 text-xs font-semibold text-cyan-100/95 pb-4 mb-5 border-b border-white/15 w-full max-w-sm mx-auto">
                      <ShieldCheck className="w-4 h-4 text-cyan-200 shrink-0" />
                      <span>অ্যাপ নির্মাতা ও ডেভেলপার পরিচিতি</span>
                    </div>

                    {/* Portrait with glowing frame */}
                    <motion.div
                      initial={{ scale: 0.85, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
                      whileHover={{ scale: 1.04 }}
                      className="mx-auto w-28 h-28 sm:w-32 sm:h-32 rounded-full p-1.5 bg-gradient-to-tr from-[#67E8F9] via-[#17BFC8] to-[#087A82] shadow-[0_12px_36px_rgba(0,0,0,0.35)] mb-4"
                    >
                      <div className="w-full h-full rounded-full p-0.5 bg-[#053C42]">
                        <SafeImage
                          src={globalSettings.developer.photoUrl}
                          alt={globalSettings.developer.name}
                          fallbackLabel="DEV"
                          className="w-full h-full rounded-full object-cover bg-white"
                        />
                      </div>
                    </motion.div>

                    {/* Continuously & Slowly Animated Developer Name */}
                    <motion.h4
                      initial={{ opacity: 0, y: 10 }}
                      animate={{
                        opacity: 1,
                        y: [0, -3.5, 0],
                        scale: [1, 1.03, 1],
                        backgroundPosition: ['0% 50%', '100% 50%', '0% 50%'],
                      }}
                      transition={{
                        opacity: { duration: 0.6 },
                        y: { duration: 4.8, repeat: Infinity, ease: 'easeInOut' },
                        scale: { duration: 4.8, repeat: Infinity, ease: 'easeInOut' },
                        backgroundPosition: { duration: 6.5, repeat: Infinity, ease: 'linear' },
                      }}
                      className="inline-block text-2xl sm:text-3xl font-extrabold tracking-tight bg-gradient-to-r from-white via-[#99F6E4] to-white bg-[length:220%_100%] bg-clip-text text-transparent drop-shadow-[0_4px_14px_rgba(34,211,238,0.35)]"
                    >
                      {globalSettings.developer.name}
                    </motion.h4>

                    <motion.p
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.2, duration: 0.5 }}
                      className="text-sm font-medium text-cyan-100/95 mt-1.5"
                    >
                      {globalSettings.developer.role}
                    </motion.p>

                    <p className="text-xs text-cyan-100/75 mt-1 mb-6">
                      {globalSettings.appName} · ডিজিটাল সিস্টেম আর্কিটেকচার
                    </p>

                    <div className="pt-5 border-t border-white/15">
                      <p className="text-xs font-semibold text-cyan-100/90 mb-4">
                        ডেভেলপারের সাথে সরাসরি যোগাযোগ করুন
                      </p>

                      {/* 6 Contact Buttons: Slow entrance from Left (-x) and Right (+x) */}
                      <div className="grid grid-cols-2 gap-3 max-w-md mx-auto">
                        {[
                          { label: 'Facebook', url: globalSettings.developer.facebook, icon: SOCIAL_BUTTON_ICONS.facebook },
                          { label: 'WhatsApp', url: globalSettings.developer.whatsapp, icon: SOCIAL_BUTTON_ICONS.whatsapp },
                          { label: 'Telegram', url: globalSettings.developer.telegram, icon: SOCIAL_BUTTON_ICONS.telegram },
                          { label: 'LinkedIn', url: globalSettings.developer.linkedin, icon: SOCIAL_BUTTON_ICONS.linkedin },
                          { label: 'Twitter', url: globalSettings.developer.twitter, icon: SOCIAL_BUTTON_ICONS.twitter },
                          { label: 'Portfolio', url: globalSettings.developer.portfolio, icon: SOCIAL_BUTTON_ICONS.portfolio },
                        ].map((soc, idx) => {
                          const fromLeft = idx % 2 === 0;
                          const rowIndex = Math.floor(idx / 2);
                          return (
                            <motion.a
                              key={soc.label}
                              initial={{ opacity: 0, x: fromLeft ? -160 : 160, scale: 0.94 }}
                              animate={{ opacity: 1, x: 0, scale: 1 }}
                              transition={{
                                duration: 1.5,
                                delay: 0.25 + rowIndex * 0.28,
                                ease: [0.22, 1, 0.36, 1],
                              }}
                              whileHover={{ y: -2, scale: 1.03 }}
                              whileTap={{ scale: 0.97 }}
                              href={soc.url || '#'}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="min-h-[48px] px-3.5 py-2.5 rounded-2xl bg-[#EBF9FA] hover:bg-white dark:bg-[#0D252C] dark:hover:bg-[#12323B] border border-cyan-100/80 dark:border-teal-700/70 flex items-center justify-between gap-2 text-xs sm:text-sm font-bold text-[#053539] dark:text-white shadow-md hover:shadow-lg transition-shadow"
                            >
                              <span className="flex items-center gap-2.5 min-w-0">
                                <SafeImage
                                  src={soc.icon}
                                  alt={soc.label}
                                  className="w-6 h-6 rounded-lg object-cover shrink-0 shadow-xs"
                                />
                                <span className="truncate">{soc.label}</span>
                              </span>
                              <ArrowUpRight className="w-4 h-4 text-[#087A82] dark:text-cyan-300 shrink-0" />
                            </motion.a>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </motion.div>
              </section>
            </div>
          )}
        </div>
      </motion.div>
    </AnimatePresence>
  );
};
