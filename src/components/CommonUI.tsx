import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, ImageOff, X } from 'lucide-react';
import { DEFAULT_LOGO_URL } from '../types/bagishik.ts';

interface SafeImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}

export const SafeImage: React.FC<SafeImageProps> = ({
  src,
  alt,
  className = '',
  fallbackLabel,
}) => {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-teal-50 dark:bg-slate-800 text-teal-700/70 dark:text-teal-400/70 border border-teal-200/70 dark:border-slate-700 select-none ${className}`}
        aria-label={alt}
      >
        <ImageOff className="w-5 h-5 mb-0.5 opacity-75" />
        {fallbackLabel && (
          <span className="text-[11px] font-medium px-2 text-center truncate max-w-full">
            {fallbackLabel}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};

interface LogoBadgeProps {
  src?: string;
  alt?: string;
  sizeClass?: string;
}

export const LogoBadge: React.FC<LogoBadgeProps> = ({
  src = DEFAULT_LOGO_URL,
  alt = 'বাগীশিক লোগো',
  sizeClass = 'w-10 h-10',
}) => {
  const [err, setErr] = useState(false);

  if (err || !src) {
    return (
      <div
        className={`${sizeClass} rounded-full bg-gradient-to-br from-[#0A7D86] to-[#13B4BC] text-white font-bold flex items-center justify-center shadow-sm border border-teal-300/60 shrink-0`}
        aria-label={alt}
      >
        <span className="text-xs tracking-tight">বাগীশিক</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setErr(true)}
      className={`${sizeClass} rounded-full object-cover border border-teal-300/70 dark:border-teal-500/40 shadow-sm shrink-0 bg-white`}
    />
  );
};

export interface ToastMessage {
  type: 'success' | 'error';
  text: string;
}

export const ToastBanner: React.FC<{
  toast: ToastMessage | null;
  onDismiss: () => void;
}> = ({ toast, onDismiss }) => {
  if (!toast) return null;
  const isErr = toast.type === 'error';
  return (
    <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] max-w-md w-[92%] pointer-events-auto">
      <div
        className={`flex items-center gap-3 px-4 py-3 rounded-xl shadow-lg border backdrop-blur-md ${
          isErr
            ? 'bg-red-50/95 dark:bg-red-950/95 border-red-200 dark:border-red-800 text-red-900 dark:text-red-100'
            : 'bg-emerald-50/95 dark:bg-emerald-950/95 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-100'
        }`}
      >
        {isErr ? (
          <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0" />
        ) : (
          <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
        )}
        <p className="text-sm font-medium flex-1">{toast.text}</p>
        <button
          type="button"
          onClick={onDismiss}
          className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
          aria-label="বন্ধ করুন"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
