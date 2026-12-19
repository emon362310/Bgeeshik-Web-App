import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  MessageCircle,
  Phone,
  ShieldCheck,
  Upload,
  User,
  UserPlus,
} from 'lucide-react';
import {
  apiFetch,
  copyTextToClipboard,
  formatWhatsAppHref,
  readFileAsResizedDataUrl,
  toAsciiPhoneDigits,
} from '../lib/api.ts';
import { NAV_SPRING, SHEET_TRANSITION } from '../lib/motionPresets.ts';
import type { AppUser, GlobalSettings, PasswordResetRequest } from '../types/bagishik.ts';
import { LogoBadge, SafeImage } from './CommonUI.tsx';
import { PWAInstallActionButton } from './PWAInstallBanner.tsx';

type AuthStep = 'welcome' | 'register' | 'login' | 'forgot';

interface PublicUnionOption {
  id: string;
  serialNo: number;
  name: string;
  logoUrl: string;
  isClaimed: boolean;
}

interface AuthPortalProps {
  globalSettings: GlobalSettings;
  unions: PublicUnionOption[];
  blockedNotice?: string | null;
  onRefreshBootstrap?: () => Promise<void> | void;
  onAuthenticated: (user: AppUser) => void;
  onToast: (type: 'success' | 'error', text: string) => void;
}

const TealBackdropDecor: React.FC = () => (
  <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
    {/* Animated floating translucent geometric elements matching reference */}
    <motion.div
      animate={{ y: [0, -10, 0], rotate: [0, 8, 0] }}
      transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}
      className="absolute -top-10 -right-10 w-44 h-44 rounded-full border-[18px] border-white/10"
    />
    <motion.div
      animate={{ y: [0, 10, 0], rotate: [0, -12, 0] }}
      transition={{ duration: 7.5, repeat: Infinity, ease: 'easeInOut' }}
      className="absolute top-12 left-6 w-20 h-20 rounded-2xl bg-white/10 backdrop-blur-xs border border-white/15 rotate-12"
    />
    <motion.div
      animate={{ scale: [1, 1.08, 1] }}
      transition={{ duration: 5, repeat: Infinity, ease: 'easeInOut' }}
      className="absolute bottom-6 right-10 w-24 h-24 rounded-full bg-cyan-200/15 blur-sm"
    />
    <svg
      className="absolute bottom-4 left-8 w-20 h-20 text-white/15"
      viewBox="0 0 100 100"
      fill="none"
    >
      <circle cx="50" cy="50" r="24" stroke="currentColor" strokeWidth="8" strokeDasharray="10 8" />
      <circle cx="50" cy="50" r="10" stroke="currentColor" strokeWidth="5" />
    </svg>
  </div>
);

export const AuthPortal: React.FC<AuthPortalProps> = ({
  globalSettings,
  unions,
  blockedNotice,
  onRefreshBootstrap,
  onAuthenticated,
  onToast,
}) => {
  const [step, setStep] = useState<AuthStep>('welcome');
  const [registerMode, setRegisterMode] = useState<'union' | 'user'>('union');
  const [loginMode, setLoginMode] = useState<'union' | 'user'>('union');

  React.useEffect(() => {
    if (step === 'register') {
      void onRefreshBootstrap?.();
    }
  }, [step, onRefreshBootstrap]);
  const [loading, setLoading] = useState(false);
  const [showPass, setShowPass] = useState(false);

  // Union Register Form (6 fields)
  const [unionId, setUnionId] = useState(unions[0]?.id || 'union-01');
  const [name, setName] = useState('');
  const [designation, setDesignation] = useState('');
  const [phone, setPhone] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Login Form
  const [loginUnionId, setLoginUnionId] = useState(unions[0]?.id || 'union-01');
  const [loginPhone, setLoginPhone] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Forgot Password State
  const [forgotPhone, setForgotPhone] = useState('');
  const [resetResult, setResetResult] = useState<{
    request: PasswordResetRequest;
    adminWhatsapp: string;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [pendingRegistrationNotice, setPendingRegistrationNotice] = useState<string | null>(null);

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const pickedUnion = unions.find((u) => u.id === unionId);
    if (registerMode === 'union' && pickedUnion?.isClaimed) {
      onToast(
        'error',
        'এই ইউনিয়নটি ইতিমধ্যে নিবন্ধিত। অনুগ্রহ করে "ইউজার রেজিস্ট্রার" বাটনে ক্লিক করে ইউজার হিসেবে রেজিস্ট্রার করুন।'
      );
      return;
    }
    const cleanPhone = toAsciiPhoneDigits(phone).replace(/[^\d+]/g, '').trim();
    if (!cleanPhone || cleanPhone.replace(/[^\d]/g, '').length < 6) {
      onToast('error', 'অনুগ্রহ করে সঠিক মোবাইল নাম্বার দিন।');
      return;
    }
    setLoading(true);
    try {
      const endpoint =
        registerMode === 'union' ? '/api/auth/register-union' : '/api/auth/register-user';
      const payload = {
        unionId,
        name,
        designation,
        phone: cleanPhone,
        photoUrl,
        password,
        confirmPassword,
      };
      const res = await apiFetch<{
        user: AppUser;
        pendingApproval?: boolean;
        message?: string;
      }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (res.pendingApproval) {
        const notice =
          res.message ||
          'আপনার ইউজার রেজিস্ট্রেশন আবেদনটি মেইন এডমিন প্যানেলে পাঠানো হয়েছে। মেইন এডমিন অনুমোদন করলে লগইন করতে পারবেন।';
        setPendingRegistrationNotice(notice);
        setLoginMode('user');
        setLoginUnionId(unionId);
        setLoginPhone(cleanPhone);
        setLoginPassword('');
        setName('');
        setDesignation('');
        setPhone('');
        setPhotoUrl('');
        setPassword('');
        setConfirmPassword('');
        setStep('login');
        onToast('success', notice);
        return;
      }
      setPendingRegistrationNotice(null);
      onToast('success', 'অ্যাকাউন্ট সফলভাবে তৈরি হয়েছে!');
      onAuthenticated(res.user);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'রেজিস্ট্রেশন ব্যর্থ হয়েছে।';
      onToast('error', msg);
    } finally {
      setLoading(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPhone = toAsciiPhoneDigits(loginPhone).replace(/[^\d+]/g, '').trim();
    setLoading(true);
    try {
      const res = await apiFetch<{ user: AppUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          loginType: loginMode,
          unionId: loginUnionId,
          phone: cleanPhone,
          password: loginPassword,
        }),
      });
      setPendingRegistrationNotice(null);
      onToast('success', 'সফলভাবে লগইন হয়েছে!');
      onAuthenticated(res.user);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'লগইন ব্যর্থ হয়েছে।';
      onToast('error', msg);
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPhone = toAsciiPhoneDigits(forgotPhone).replace(/[^\d+]/g, '').trim();
    setLoading(true);
    try {
      const res = await apiFetch<{
        request: PasswordResetRequest;
        adminWhatsapp: string;
      }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ phone: cleanPhone }),
      });
      setResetResult(res);
      onToast('success', 'পাসওয়ার্ড রিসেট রিকোয়েস্ট সফলভাবে তৈরি হয়েছে!');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'রিকোয়েস্ট পাঠানো যায়নি।';
      onToast('error', msg);
    } finally {
      setLoading(false);
    }
  };

  const copyCode = async (code: string) => {
    const ok = await copyTextToClipboard(code);
    if (ok) {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } else {
      onToast('error', 'কোড কপি করা যায়নি।');
    }
  };

  const buildAdminWhatsAppMessage = (req: PasswordResetRequest) => {
    return [
      `নমস্কার🙏,`,
      ``,
      `আমি আমার বাগীশিক/ইউজার একাউন্টের পাসওয়ার্ড রিসেট করতে চাই।`,
      ``,
      `🔰 নাম: ${req.userName}`,
      `☎️ মোবাইল নাম্বার: ${req.phone}`,
      `☸️ ইউনিয়ন: ${req.unionName}`,
      `♾️ ইউনিক কোড: ${req.uniqueCode}`,
      ``,
      `অনুগ্রহ করে আমার নতুন পাসওয়ার্ড সেট করে দিন।`,
    ].join('\n');
  };

  const copyAdminResetMessage = async (req: PasswordResetRequest, viaSend = false) => {
    const ok = await copyTextToClipboard(buildAdminWhatsAppMessage(req));
    if (ok) {
      onToast(
        'success',
        viaSend
          ? 'ইমোজি-সহ মেসেজ কপি হয়েছে! WhatsApp-এ ইমোজি না এলে পেস্ট (Ctrl+V) করুন।'
          : 'ইমোজি-সহ সম্পূর্ণ মেসেজ কপি করা হয়েছে!'
      );
    } else if (!viaSend) {
      onToast('error', 'মেসেজ কপি করা যায়নি।');
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-3 sm:px-6 py-6 sm:py-10 bg-gradient-to-br from-[#E2F5F6] via-[#F2FAFA] to-[#DDF2F4] dark:from-[#071014] dark:via-[#0B1316] dark:to-[#0E1B20] relative overflow-hidden">
      {/* Subtle geometric background grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-30 dark:opacity-15"
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, rgba(13, 148, 136, 0.25) 1px, transparent 0)',
          backgroundSize: '28px 28px',
        }}
      />

      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-10 w-full max-w-[460px] sm:max-w-[500px] bg-white dark:bg-[#121D22] rounded-[34px] shadow-2xl shadow-teal-900/15 dark:shadow-black/60 overflow-hidden border border-white/80 dark:border-teal-900/40"
      >
        {/* TOP TEAL GRADIENT HERO HEADER (Matches attached image) */}
        <div className="relative bg-gradient-to-br from-[#087A82] via-[#11A7B0] to-[#1ECAD3] text-white px-6 pt-8 pb-14 overflow-hidden">
          <TealBackdropDecor />

          <AnimatePresence mode="wait">
            {step === 'welcome' && (
              <motion.div
                key="hero-welcome"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.3 }}
                className="relative z-10 flex flex-col items-center text-center pt-2 pb-2"
              >
                <motion.div
                  animate={{ y: [0, -6, 0] }}
                  transition={{ duration: 3.5, repeat: Infinity, ease: 'easeInOut' }}
                  className="p-2 rounded-full bg-white/20 backdrop-blur-md border border-white/35 shadow-xl mb-4"
                >
                  <LogoBadge
                    src={globalSettings.appLogoUrl}
                    alt={globalSettings.appName}
                    sizeClass="w-24 h-24 sm:w-28 sm:h-28"
                  />
                </motion.div>
                <p className="text-xs sm:text-sm font-semibold tracking-wide text-cyan-50/95">
                  বাংলাদেশ গীতা শিক্ষা কমিটি (বাগীশিক)
                </p>

                <div className="mt-4 pt-3 border-t border-white/20 w-full max-w-[390px] grid grid-cols-3 items-center divide-x divide-white/25">
                  {['গীতানুগত্য', 'বিশ্বমানবতা', 'সংঘশক্তি'].map((motto) => (
                    <span
                      key={motto}
                      className="font-bengali-editorial px-2 text-center text-[13px] sm:text-[15px] font-bold tracking-[0.04em] text-[#FEF3C7] drop-shadow-sm select-none"
                    >
                      {motto}
                    </span>
                  ))}
                </div>
              </motion.div>
            )}

            {step !== 'welcome' && (
              <motion.div
                key={`hero-${step}`}
                initial={{ opacity: 0, x: 14 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -14 }}
                transition={{ duration: 0.25 }}
                className="relative z-10 flex items-center justify-between gap-4"
              >
                <div className="space-y-1.5 flex-1">
                  <div className="flex items-center gap-2.5 mb-2">
                    <LogoBadge
                      src={globalSettings.appLogoUrl}
                      alt={globalSettings.appName}
                      sizeClass="w-10 h-10"
                    />
                    <span className="text-xs font-semibold text-cyan-50/90 truncate">
                      বাগীশিক পোর্টাল
                    </span>
                  </div>
                  <h2 className="text-xl sm:text-2xl font-bold leading-snug [text-wrap:balance]">
                    {step === 'register' && 'নতুন অ্যাকাউন্ট তৈরি করুন'}
                    {step === 'login' && 'লগইন করে আপনার ইউনিয়নের সাথে যুক্ত থাকুন'}
                    {step === 'forgot' && 'পাসওয়ার্ড পুনরুদ্ধার করুন'}
                  </h2>
                </div>

                {/* Decorative floating mini card illustration matching reference */}
                <motion.div
                  animate={{ y: [0, -5, 0] }}
                  transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
                  className="hidden sm:flex flex-col gap-1.5 w-24 p-2.5 rounded-2xl bg-white/15 backdrop-blur-md border border-white/25 shrink-0"
                >
                  <div className="h-2 w-12 rounded-full bg-white/60" />
                  <div className="h-2 w-16 rounded-full bg-white/35" />
                  <div className="mt-1 h-8 rounded-lg bg-white/20 flex items-center justify-center">
                    <ShieldCheck className="w-4 h-4 text-white" />
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* OVERLAPPING ROUNDED WHITE BOTTOM SHEET */}
        <div className="-mt-8 relative z-20 bg-white dark:bg-[#121D22] rounded-t-[32px] px-6 sm:px-8 pt-7 pb-8">
          <AnimatePresence mode="wait">
            {/* 1. WELCOME SHEET */}
            {step === 'welcome' && (
              <motion.div
                key="sheet-welcome"
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -16 }}
                transition={SHEET_TRANSITION}
                className="text-center space-y-5"
              >
                <div className="flex justify-center">
                  <img
                    src="/bagishik-wordmark.png"
                    alt="বাগীশিক"
                    className="h-14 sm:h-16 w-auto max-w-[230px] sm:max-w-[260px] object-contain dark:bg-white/95 dark:px-4 dark:py-2 dark:rounded-2xl"
                  />
                </div>

                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white leading-snug [text-wrap:balance]">
                  বাংলাদেশ গীতা শিক্ষা কমিটি (বাগীশিক) এর অফিসিয়াল পেইজে আপনাকে স্বাগতম
                </h1>

                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                  ১৩টি ইউনিয়নের সাংগঠনিক কার্যক্রম, গীতা শিক্ষা স্কুল, শিক্ষার্থী, ইভেন্ট ও স্বচ্ছ অর্থনৈতিক হিসাব এখন এক প্ল্যাটফর্মে।
                </p>

                {blockedNotice && (
                  <div className="rounded-2xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/60 px-4 py-3 text-xs text-red-700 dark:text-red-200">
                    {blockedNotice}
                  </div>
                )}

                <div className="pt-2 space-y-2.5">
                  <motion.button
                    type="button"
                    whileHover={{ scale: 1.02, y: -1 }}
                    whileTap={{ scale: 0.97 }}
                    onClick={() => setStep('register')}
                    className="w-full min-h-[54px] px-8 py-3.5 rounded-full bg-gradient-to-r from-[#0C8C96] to-[#17BFC8] text-white font-semibold text-base shadow-lg shadow-teal-500/30 flex items-center justify-center gap-2.5 cursor-pointer"
                  >
                    <span>Get Start</span>
                    <motion.span
                      animate={{ x: [0, 5, 0] }}
                      transition={{ repeat: Infinity, duration: 1.5, ease: 'easeInOut' }}
                    >
                      <ArrowRight className="w-5 h-5" />
                    </motion.span>
                  </motion.button>

                  <PWAInstallActionButton variant="welcome" onToast={onToast} />
                </div>
              </motion.div>
            )}

            {/* 2. REGISTER SHEET (NO GOOGLE / NO APPLE BUTTONS, 100% BANGLA) */}
            {step === 'register' && (
              <motion.div
                key="sheet-register"
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -18 }}
                transition={SHEET_TRANSITION}
              >
                <div className="text-center mb-5">
                  <h3 className="text-2xl font-bold text-slate-900 dark:text-white">
                    রেজিস্টার করুন
                  </h3>
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                    ইতিমধ্যে অ্যাকাউন্ট আছে?{' '}
                    <button
                      type="button"
                      onClick={() => setStep('login')}
                      className="font-semibold text-[#0E9AA3] dark:text-teal-400 hover:underline cursor-pointer"
                    >
                      লগইন করুন
                    </button>
                  </p>
                </div>

                {/* Segmented Toggle: Union Register vs User Register */}
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#EEF6F7] dark:bg-[#19262C] mb-5">
                  <button
                    type="button"
                    onClick={() => setRegisterMode('union')}
                    className={`relative min-h-[42px] px-2.5 py-2 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                      registerMode === 'union'
                        ? 'text-[#0B838B] dark:text-teal-300'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {registerMode === 'union' && (
                      <motion.span
                        layoutId="auth-register-mode-pill"
                        transition={NAV_SPRING}
                        className="absolute inset-0 rounded-xl bg-white dark:bg-[#121D22] shadow-sm"
                      />
                    )}
                    <Building2 className="relative z-10 w-3.5 h-3.5 shrink-0" />
                    <span className="relative z-10 truncate">ইউনিয়ন রেজিস্ট্রার</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRegisterMode('user')}
                    className={`relative min-h-[42px] px-2.5 py-2 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                      registerMode === 'user'
                        ? 'text-[#0B838B] dark:text-teal-300'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {registerMode === 'user' && (
                      <motion.span
                        layoutId="auth-register-mode-pill"
                        transition={NAV_SPRING}
                        className="absolute inset-0 rounded-xl bg-white dark:bg-[#121D22] shadow-sm"
                      />
                    )}
                    <UserPlus className="relative z-10 w-3.5 h-3.5 shrink-0" />
                    <span className="relative z-10 truncate">ইউজার রেজিস্ট্রার</span>
                  </button>
                </div>

                <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
                  {/* ১ - ইউনিয়ন নির্বাচন করুন */}
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      ১. ইউনিয়ন নির্বাচন করুন
                    </label>
                    <select
                      value={unionId}
                      onChange={(e) => setUnionId(e.target.value)}
                      required
                      className="w-full min-h-[46px] px-4 py-2.5 rounded-2xl bg-[#F3F6F7] dark:bg-[#19262C] border border-transparent focus:border-[#13B4BC] text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
                    >
                      {unions.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}{' '}
                          {registerMode === 'union'
                            ? u.isClaimed
                              ? '(নিবন্ধিত)'
                              : '(অনিবন্ধিত)'
                            : ''}
                        </option>
                      ))}
                    </select>
                    {registerMode === 'union' && (() => {
                      const picked = unions.find((u) => u.id === unionId);
                      if (!picked) return null;
                      return picked.isClaimed ? (
                        <div className="mt-1.5 p-2.5 rounded-xl bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-medium">
                            এই ইউনিয়নটি ইতিমধ্যে নিবন্ধিত — নতুন ইউজার হিসেবে রেজিস্ট্রার করুন।
                          </span>
                          <button
                            type="button"
                            onClick={() => setRegisterMode('user')}
                            className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                          >
                            <span>ইউজার রেজিস্ট্রারে যান</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <p className="mt-1.5 text-[11px] font-medium px-2.5 py-1 rounded-lg inline-block bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                          এই ইউনিয়নটি অনিবন্ধিত — নতুন ইউনিয়ন এডমিন হিসেবে রেজিস্ট্রেশন করা যাবে।
                        </p>
                      );
                    })()}
                    {registerMode === 'user' && (
                      <p className="mt-1.5 text-[11px] font-medium px-2.5 py-1.5 rounded-lg bg-teal-50 text-[#0A7D86] dark:bg-teal-950/40 dark:text-teal-300 inline-flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          ইউজার হিসেবে রেজিস্ট্রেশনের পর মেইন এডমিন অনুমোদন করলে লগইন করতে পারবেন।
                        </span>
                      </p>
                    )}
                  </div>

                  {/* ২ - আপনার নাম */}
                  <div className="relative">
                    <User className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="২. আপনার নাম লিখুন"
                      required
                      className="w-full min-h-[46px] pl-11 pr-4 py-2.5 rounded-2xl bg-[#F3F6F7] dark:bg-[#19262C] border border-transparent focus:border-[#13B4BC] text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
                    />
                  </div>

                  {/* ৩ - আপনার পদবী (ইউনিয়ন ও ইউজার উভয়ের জন্য) */}
                  <div className="relative">
                    <ShieldCheck className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={designation}
                      onChange={(e) => setDesignation(e.target.value)}
                      placeholder={
                        registerMode === 'union'
                          ? '৩. ইউনিয়নের কোন পদে রয়েছেন?'
                          : '৩. আপনার পদবী লিখুন (যেমন: সাধারণ সদস্য / প্রচার সম্পাদক)'
                      }
                      required
                      className="w-full min-h-[46px] pl-11 pr-4 py-2.5 rounded-2xl bg-[#F3F6F7] dark:bg-[#19262C] border border-transparent focus:border-[#13B4BC] text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
                    />
                  </div>

                  {/* ৪ - আপনার নাম্বার */}
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="৪. আপনার মোবাইল নাম্বার"
                      required
                      className="w-full min-h-[46px] pl-11 pr-4 py-2.5 rounded-2xl bg-[#F3F6F7] dark:bg-[#19262C] border border-transparent focus:border-[#13B4BC] text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none"
                    />
                  </div>

                  {/* ৫ & ৬ - পাসওয়ার্ড ও কনফার্ম পাসওয়ার্ড */}
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPass ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="৫. নতুন পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)"
                      required
                      minLength={6}
                      className="w-full min-h-[46px] pl-11 pr-11 py-2.5 rounded-2xl bg-[#F3F6F7] dark:bg-[#19262C] border border-transparent focus:border-[#13B4BC] text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      aria-label="পাসওয়ার্ড দেখুন"
                    >
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPass ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="৬. কনফার্ম পাসওয়ার্ড"
                      required
                      minLength={6}
                      className="w-full min-h-[46px] pl-11 pr-4 py-2.5 rounded-2xl bg-[#F3F6F7] dark:bg-[#19262C] border border-transparent focus:border-[#13B4BC] text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
                    />
                  </div>

                  {/* Optional Profile Photo */}
                  <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-[#F3F6F7] dark:bg-[#19262C]">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <SafeImage
                        src={photoUrl}
                        alt={name || 'প্রোফাইল'}
                        className="w-9 h-9 rounded-full object-cover shrink-0 border border-teal-200 dark:border-teal-800"
                      />
                      <span className="text-xs text-slate-600 dark:text-slate-300 truncate">
                        {photoUrl ? 'প্রোফাইল ছবি সংযুক্ত হয়েছে' : 'প্রোফাইল ছবি আপলোড (ঐচ্ছিক)'}
                      </span>
                    </div>
                    <label className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#121D22] text-[#0B838B] dark:text-teal-300 text-xs font-semibold border border-teal-200 dark:border-teal-800 inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                      <Upload className="w-3.5 h-3.5" />
                      <span>ছবি দিন</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          try {
                            const dataUrl = await readFileAsResizedDataUrl(file, 420);
                            setPhotoUrl(dataUrl);
                          } catch (err: unknown) {
                            onToast('error', err instanceof Error ? err.message : 'ছবি আপলোড ব্যর্থ');
                          }
                        }}
                      />
                    </label>
                  </div>

                  <motion.button
                    type="submit"
                    whileTap={{ scale: 0.98 }}
                    disabled={loading}
                    className="w-full min-h-[50px] py-3 px-6 rounded-full bg-gradient-to-r from-[#0C8C96] to-[#17BFC8] text-white font-semibold text-sm shadow-lg shadow-teal-500/25 transition-opacity hover:opacity-95 disabled:opacity-60 cursor-pointer"
                  >
                    {loading
                      ? 'প্রক্রিয়াকরণ হচ্ছে...'
                      : registerMode === 'union'
                      ? 'ইউনিয়ন রেজিস্ট্রার করুন'
                      : 'ইউজার রেজিস্ট্রার করুন'}
                  </motion.button>
                </form>

                {/* Clean Login button at bottom */}
                <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setStep('welcome')}
                    className="text-xs font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                  >
                    স্বাগতম পেজ
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep('login')}
                    className="min-h-[40px] px-5 py-1.5 rounded-full border border-[#13B4BC]/40 text-[#0B838B] dark:text-teal-400 font-semibold text-xs hover:bg-teal-50 dark:hover:bg-teal-950/30 transition-colors cursor-pointer"
                  >
                    লগইন করুন
                  </button>
                </div>
              </motion.div>
            )}

            {/* 3. LOGIN SHEET */}
            {step === 'login' && (
              <motion.div
                key="sheet-login"
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -18 }}
                transition={SHEET_TRANSITION}
              >
                <div className="text-center mb-5">
                  <h3 className="text-2xl font-bold text-slate-900 dark:text-white">লগইন</h3>
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
                    নতুন অ্যাকাউন্ট খুলতে চান?{' '}
                    <button
                      type="button"
                      onClick={() => setStep('register')}
                      className="font-semibold text-[#0E9AA3] dark:text-teal-400 hover:underline cursor-pointer"
                    >
                      রেজিস্টার করুন
                    </button>
                  </p>
                </div>

                {pendingRegistrationNotice && (
                  <div className="mb-4 p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-bold">আবেদন অনুমোদনের অপেক্ষায় রয়েছে</p>
                      <p className="leading-relaxed">{pendingRegistrationNotice}</p>
                    </div>
                  </div>
                )}

                {/* Union Login vs User Login */}
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#EEF6F7] dark:bg-[#19262C] mb-5">
                  <button
                    type="button"
                    onClick={() => setLoginMode('union')}
                    className={`relative min-h-[42px] px-3 py-2 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                      loginMode === 'union'
                        ? 'text-[#0B838B] dark:text-teal-300'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {loginMode === 'union' && (
                      <motion.span
                        layoutId="auth-login-mode-pill"
                        transition={NAV_SPRING}
                        className="absolute inset-0 rounded-xl bg-white dark:bg-[#121D22] shadow-sm"
                      />
                    )}
                    <Building2 className="relative z-10 w-3.5 h-3.5 shrink-0" />
                    <span className="relative z-10">ইউনিয়ন লগইন</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLoginMode('user')}
                    className={`relative min-h-[42px] px-3 py-2 rounded-xl text-xs font-semibold transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                      loginMode === 'user'
                        ? 'text-[#0B838B] dark:text-teal-300'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {loginMode === 'user' && (
                      <motion.span
                        layoutId="auth-login-mode-pill"
                        transition={NAV_SPRING}
                        className="absolute inset-0 rounded-xl bg-white dark:bg-[#121D22] shadow-sm"
                      />
                    )}
                    <User className="relative z-10 w-3.5 h-3.5 shrink-0" />
                    <span className="relative z-10">ইউজার লগইন</span>
                  </button>
                </div>

                <form onSubmit={handleLoginSubmit} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      ইউনিয়ন নির্বাচন করুন
                    </label>
                    <select
                      value={loginUnionId}
                      onChange={(e) => setLoginUnionId(e.target.value)}
                      required
                      className="w-full min-h-[46px] px-4 py-2.5 rounded-2xl bg-[#F3F6F7] dark:bg-[#19262C] border border-transparent focus:border-[#13B4BC] text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
                    >
                      {unions.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      value={loginPhone}
                      onChange={(e) => setLoginPhone(e.target.value)}
                      placeholder="আপনার মোবাইল নাম্বার"
                      required
                      className="w-full min-h-[46px] pl-11 pr-4 py-2.5 rounded-2xl bg-[#F3F6F7] dark:bg-[#19262C] border border-transparent focus:border-[#13B4BC] text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none"
                    />
                  </div>

                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPass ? 'text' : 'password'}
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="আপনার পাসওয়ার্ড লিখুন"
                      required
                      className="w-full min-h-[46px] pl-11 pr-11 py-2.5 rounded-2xl bg-[#F3F6F7] dark:bg-[#19262C] border border-transparent focus:border-[#13B4BC] text-sm text-slate-900 dark:text-slate-100 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      aria-label="পাসওয়ার্ড দেখুন"
                    >
                      {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  <div className="flex items-center justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setResetResult(null);
                        setStep('forgot');
                      }}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#0E9AA3] dark:text-teal-400 hover:underline cursor-pointer"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>পাসওয়ার্ড ভুলে গেছেন?</span>
                    </button>
                  </div>

                  <motion.button
                    type="submit"
                    whileTap={{ scale: 0.98 }}
                    disabled={loading}
                    className="w-full min-h-[50px] py-3 px-6 rounded-full bg-gradient-to-r from-[#0C8C96] to-[#17BFC8] text-white font-semibold text-sm shadow-lg shadow-teal-500/25 transition-opacity hover:opacity-95 disabled:opacity-60 cursor-pointer"
                  >
                    {loading
                      ? 'লগইন হচ্ছে...'
                      : loginMode === 'union'
                      ? 'ইউনিয়ন লগইন করুন'
                      : 'ইউজার লগইন করুন'}
                  </motion.button>
                </form>
              </motion.div>
            )}

            {/* 4. FORGOT PASSWORD SHEET */}
            {step === 'forgot' && (
              <motion.div
                key="sheet-forgot"
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -18 }}
                transition={SHEET_TRANSITION}
                className="space-y-5"
              >
                <div className="text-center">
                  <h3 className="text-xl font-bold text-slate-900 dark:text-white">
                    পাসওয়ার্ড রিসেট রিকোয়েস্ট
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    আপনার অ্যাকাউন্ট খোলার সময় ব্যবহৃত মোবাইল নাম্বারটি বসান।
                  </p>
                </div>

                {!resetResult ? (
                  <form onSubmit={handleForgotSubmit} className="space-y-4">
                    <div className="relative">
                      <Phone className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        value={forgotPhone}
                        onChange={(e) => setForgotPhone(e.target.value)}
                        placeholder="01XXXXXXXXX"
                        required
                        className="w-full min-h-[46px] pl-11 pr-4 py-2.5 rounded-2xl bg-[#F3F6F7] dark:bg-[#19262C] border border-transparent focus:border-[#13B4BC] text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full min-h-[50px] py-3 px-6 rounded-full bg-gradient-to-r from-[#0C8C96] to-[#17BFC8] text-white font-semibold text-sm shadow-lg shadow-teal-500/25 cursor-pointer disabled:opacity-60"
                    >
                      {loading ? 'রিকোয়েস্ট পাঠানো হচ্ছে...' : 'ফরগট রিকোয়েস্ট পাঠান'}
                    </button>
                  </form>
                ) : (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.96 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="rounded-2xl border border-teal-200 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/30 p-5 space-y-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-medium text-teal-800 dark:text-teal-300">
                          আপনার ইউনিক রিসেট কোড
                        </p>
                        <p className="text-2xl font-bold font-mono tabular-nums text-[#0B838B] dark:text-teal-300 tracking-wider mt-0.5">
                          {resetResult.request.uniqueCode}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyCode(resetResult.request.uniqueCode)}
                        className="min-h-[40px] px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-teal-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        {copiedCode ? (
                          <>
                            <Check className="w-4 h-4 text-emerald-600" />
                            <span>কপি হয়েছে</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-4 h-4" />
                            <span>কোড কপি</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div className="rounded-xl bg-white dark:bg-[#121D22] border border-slate-200 dark:border-slate-800 p-4 space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                      <p className="font-semibold text-slate-900 dark:text-white">
                        পাসওয়ার্ড রিসেট করার জন্য ইউনিক কোডটি এডমিনের হোয়াটসঅ্যাপে পাঠান।
                      </p>
                      <p className="text-slate-500 dark:text-slate-400">
                        নাম: {resetResult.request.userName} · নাম্বার: {resetResult.request.phone} · ইউনিয়ন:{' '}
                        {resetResult.request.unionName}
                      </p>
                      <p className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        এডমিন হোয়াটসঅ্যাপ নাম্বার: {resetResult.adminWhatsapp}
                      </p>
                    </div>

                    <a
                      href={formatWhatsAppHref(
                        resetResult.adminWhatsapp,
                        buildAdminWhatsAppMessage(resetResult.request)
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => void copyAdminResetMessage(resetResult.request, true)}
                      className="w-full min-h-[48px] px-5 py-3 rounded-full bg-[#16A34A] hover:bg-[#15803D] text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-md transition-colors"
                    >
                      <MessageCircle className="w-5 h-5" />
                      <span>হোয়াটসঅ্যাপে এডমিনকে পাঠান ({resetResult.adminWhatsapp})</span>
                    </a>

                    <button
                      type="button"
                      onClick={() => void copyAdminResetMessage(resetResult.request, false)}
                      className="w-full min-h-[42px] px-4 py-2 rounded-full border border-teal-200 dark:border-slate-700 bg-white dark:bg-[#121D22] text-[#0B838B] dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-slate-800 font-semibold text-xs flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Copy className="w-4 h-4" />
                      <span>ইমোজি-সহ সম্পূর্ণ মেসেজ কপি করুন</span>
                    </button>
                  </motion.div>
                )}

                <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setStep('login')}
                    className="min-h-[40px] text-xs font-semibold text-[#0E9AA3] dark:text-teal-400 hover:underline cursor-pointer"
                  >
                    লগইন পেজে ফিরে যান
                  </button>
                  {resetResult && (
                    <button
                      type="button"
                      onClick={() => {
                        setResetResult(null);
                        setForgotPhone('');
                      }}
                      className="min-h-[40px] text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      নতুন রিকোয়েস্ট
                    </button>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </div>
  );
};
