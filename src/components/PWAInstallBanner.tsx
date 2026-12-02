import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Download, Share, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall.ts';

interface PWAInstallGuideModalProps {
  open: boolean;
  isIOS: boolean;
  onClose: () => void;
}

const PWAInstallGuideModal: React.FC<PWAInstallGuideModalProps> = ({ open, isIOS, onClose }) => {
  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 12 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#121D22] border border-teal-100 dark:border-slate-800 p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/bageeshik-icon-192.png"
                  alt="বাগীশিক"
                  className="w-11 h-11 rounded-2xl shadow-sm shrink-0 bg-white border border-teal-100 dark:border-slate-700 object-contain"
                />
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {isIOS ? 'iPhone / iPad-এ অ্যাপ ইনস্টল' : 'বাগীশিক অ্যাপ ইনস্টল'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    ডিভাইসে সরাসরি অ্যাপ হিসেবে যুক্ত করুন
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 text-xs sm:text-sm text-slate-700 dark:text-slate-200 bg-[#F4FAFA] dark:bg-[#162329] p-4 rounded-2xl border border-teal-100/80 dark:border-slate-800">
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#13B4BC] text-white text-xs font-bold flex items-center justify-center shrink-0">
                    ১
                  </span>
                  <span>
                    Safari ব্রাউজারের নিচে{' '}
                    <strong className="inline-flex items-center gap-1 text-[#0B838B] dark:text-teal-300">
                      <Share className="w-3.5 h-3.5" /> Share
                    </strong>{' '}
                    বাটনে ট্যাপ করুন।
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#13B4BC] text-white text-xs font-bold flex items-center justify-center shrink-0">
                    ২
                  </span>
                  <span>
                    নিচে স্ক্রল করে <strong>Add to Home Screen</strong> সিলেক্ট করে{' '}
                    <strong>Add</strong> দিন।
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-2.5 text-xs sm:text-sm text-slate-700 dark:text-slate-200 bg-[#F4FAFA] dark:bg-[#162329] p-4 rounded-2xl border border-teal-100/80 dark:border-slate-800">
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#13B4BC] text-white text-xs font-bold flex items-center justify-center shrink-0">
                    ১
                  </span>
                  <span>
                    মোবাইলে Chrome ব্রাউজারের ডান কোণায় <strong>⋮ (মেনু)</strong> আইকনে ট্যাপ করুন অথবা কম্পিউটারে অ্যাড্রেস বারের{' '}
                    <strong>Install</strong> আইকনে ক্লিক করুন।
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#13B4BC] text-white text-xs font-bold flex items-center justify-center shrink-0">
                    ২
                  </span>
                  <span>
                    <strong>Install app</strong> অথবা <strong>Add to Home screen</strong> অপশনে ক্লিক করলেই বাগীশিকের নতুন লোগোসহ অ্যাপটি ইনস্টল হয়ে যাবে।
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[44px] py-2.5 rounded-xl bg-gradient-to-r from-[#0C8C96] to-[#17BFC8] text-white text-sm font-semibold cursor-pointer"
            >
              বুঝেছি
            </button>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};

export const PWAInstallActionButton: React.FC<{
  variant: 'welcome' | 'header';
  onToast: (type: 'success' | 'error', text: string) => void;
}> = ({ variant, onToast }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [installing, setInstalling] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      setInstalling(true);
      const result = await install();
      setInstalling(false);
      if (result === 'accepted') {
        onToast('success', 'বাগীশিক অ্যাপ সফলভাবে ডিভাইসে ইনস্টল হয়েছে!');
      } else if (result === 'unavailable') {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      {variant === 'welcome' ? (
        <button
          type="button"
          onClick={handleClick}
          disabled={installing}
          className="w-full min-h-[48px] px-5 py-2.5 rounded-full border border-[#13B4BC]/45 bg-[#EDF9FA] dark:bg-[#13262C] hover:bg-[#DFF4F6] dark:hover:bg-[#19323A] text-[#087A82] dark:text-teal-300 font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-65"
        >
          <img
            src="/bageeshik-icon-192.png"
            alt="বাগীশিক"
            className="w-5 h-5 rounded-md object-contain bg-white shrink-0"
          />
          <Download className="w-4 h-4 shrink-0" />
          <span>{installing ? 'ইনস্টল হচ্ছে...' : 'অ্যাপ ইনস্টল করুন (বাগীশিক)'}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          disabled={installing}
          className="min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-full border border-white/30 bg-white/15 hover:bg-white/25 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-65"
          aria-label="অ্যাপ ইনস্টল করুন"
          title="বাগীশিক অ্যাপ ইনস্টল করুন"
        >
          <Download className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden xs:inline sm:inline">
            {installing ? 'ইনস্টল হচ্ছে...' : 'অ্যাপ ইনস্টল'}
          </span>
        </button>
      )}

      <PWAInstallGuideModal open={showGuide} isIOS={isIOS} onClose={() => setShowGuide(false)} />
    </>
  );
};

export const PWAInstallDrawerCard: React.FC<{
  onToast: (type: 'success' | 'error', text: string) => void;
}> = ({ onToast }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [installing, setInstalling] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      setInstalling(true);
      const result = await install();
      setInstalling(false);
      if (result === 'accepted') {
        onToast('success', 'বাগীশিক অ্যাপ সফলভাবে ডিভাইসে ইনস্টল হয়েছে!');
      } else if (result === 'unavailable') {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <motion.button
        type="button"
        initial={{ opacity: 0, x: 16 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ delay: 0.16 }}
        onClick={handleClick}
        disabled={installing}
        className="w-full min-h-[58px] p-3.5 rounded-2xl border border-[#13B4BC]/40 dark:border-teal-800/70 bg-gradient-to-r from-[#EBF9FA] to-[#F4FAFA] dark:from-[#122930] dark:to-[#162329] hover:from-[#DFF4F6] hover:to-[#EBF9FA] dark:hover:bg-slate-800 transition-colors flex items-center gap-3.5 text-left cursor-pointer disabled:opacity-70"
      >
        <div className="w-10 h-10 rounded-xl bg-white border border-teal-200 dark:border-teal-800 flex items-center justify-center shrink-0 shadow-xs overflow-hidden p-0.5">
          <img
            src="/bageeshik-icon-192.png"
            alt="বাগীশিক"
            className="w-full h-full object-contain rounded-lg"
          />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-[#087A82] dark:text-teal-300 flex items-center gap-1.5">
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>{installing ? 'ইনস্টল হচ্ছে...' : 'অ্যাপ ইনস্টল করুন'}</span>
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-400 truncate">
            বাগীশিক মূল লোগোসহ সরাসরি ইনস্টল করুন
          </p>
        </div>
      </motion.button>

      <PWAInstallGuideModal open={showGuide} isIOS={isIOS} onClose={() => setShowGuide(false)} />
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 left-4 z-[80] flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg">
      <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
      <span>অফলাইন মোড — সংরক্ষিত তথ্য দেখানো হচ্ছে।</span>
    </div>
  );
};
