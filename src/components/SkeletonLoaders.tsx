import React from 'react';

export const RouteFallbackSkeleton: React.FC<{ isAdmin?: boolean }> = ({ isAdmin = false }) => {
  if (isAdmin) {
    return (
      <div className="min-h-screen bg-[#F4F5FA] dark:bg-[#0D101B] flex">
        <div className="hidden lg:block w-64 bg-[#181B2C] shrink-0 p-4 space-y-3">
          <div className="h-11 rounded-xl bg-white/10 animate-pulse" />
          <div className="pt-4 space-y-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-9 rounded-xl bg-white/5 animate-pulse" />
            ))}
          </div>
        </div>
        <div className="flex-1 p-5 sm:p-8 space-y-5">
          <div className="flex items-center justify-between">
            <div className="h-8 w-52 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
            <div className="h-9 w-28 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          </div>
          <AdminOverviewSkeleton />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#087A82] via-[#0E9AA3] to-[#F2FAFA] dark:from-[#081F24] dark:via-[#0B1B20] dark:to-[#0B1316] flex items-center justify-center p-6">
      <div className="w-full max-w-md space-y-4">
        <div className="flex flex-col items-center gap-3">
          <div className="w-16 h-16 rounded-full bg-white/25 animate-pulse" />
          <div className="h-5 w-48 rounded-full bg-white/25 animate-pulse" />
        </div>
        <div className="bg-white/95 dark:bg-[#121D22] rounded-[28px] p-6 space-y-4 shadow-xl">
          <div className="h-12 w-40 mx-auto rounded-xl bg-teal-100/70 dark:bg-slate-800 animate-pulse" />
          <div className="h-4 w-3/4 mx-auto rounded-full bg-slate-200 dark:bg-slate-800 animate-pulse" />
          <div className="h-11 rounded-2xl bg-teal-100 dark:bg-slate-800 animate-pulse" />
          <div className="h-11 rounded-2xl bg-slate-100 dark:bg-slate-800/70 animate-pulse" />
        </div>
      </div>
    </div>
  );
};

export const UnionDashboardSkeleton: React.FC = () => (
  <div className="space-y-5" aria-busy="true" aria-label="ড্যাশবোর্ড লোড হচ্ছে">
    {/* Slider Banner Skeleton */}
    <div className="h-44 sm:h-60 rounded-3xl bg-teal-100/80 dark:bg-[#12262C] border border-teal-200/70 dark:border-teal-900/60 animate-pulse" />

    {/* 4 Action Buttons Skeleton */}
    <div className="grid grid-cols-4 gap-2 sm:gap-4 py-1">
      {Array.from({ length: 4 }).map((_, i) => (
        <div key={i} className="flex flex-col items-center gap-2">
          <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-teal-100/90 dark:bg-[#132227] animate-pulse" />
          <div className="h-3 w-12 rounded-full bg-teal-100/80 dark:bg-slate-800 animate-pulse" />
        </div>
      ))}
    </div>

    {/* Chart + Finance Cards Skeleton */}
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-6 h-72 rounded-3xl bg-teal-100/60 dark:bg-[#10242B] border border-teal-200/60 dark:border-teal-900/60 animate-pulse" />
      <div className="lg:col-span-6 h-72 rounded-3xl bg-teal-100/60 dark:bg-[#10242B] border border-teal-200/60 dark:border-teal-900/60 animate-pulse" />
    </div>
  </div>
);

export const AdminOverviewSkeleton: React.FC = () => (
  <div className="space-y-5" aria-busy="true" aria-label="অ্যাডমিন ড্যাশবোর্ড লোড হচ্ছে">
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <div
          key={i}
          className="h-24 rounded-2xl bg-white dark:bg-[#151828] border border-slate-200/70 dark:border-slate-800 p-4 space-y-3"
        >
          <div className="h-3 w-20 rounded-full bg-slate-200 dark:bg-slate-800 animate-pulse" />
          <div className="h-6 w-28 rounded-lg bg-slate-200 dark:bg-slate-700 animate-pulse" />
        </div>
      ))}
    </div>
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div className="h-56 rounded-2xl bg-white dark:bg-[#151828] border border-slate-200/70 dark:border-slate-800 animate-pulse" />
      <div className="h-56 rounded-2xl bg-white dark:bg-[#151828] border border-slate-200/70 dark:border-slate-800 animate-pulse" />
    </div>
  </div>
);

export const AdminTableSkeleton: React.FC<{ rows?: number }> = ({ rows = 6 }) => (
  <div
    className="bg-white dark:bg-[#151828] rounded-2xl border border-slate-200/70 dark:border-slate-800 overflow-hidden"
    aria-busy="true"
  >
    <div className="h-11 bg-slate-50 dark:bg-[#0D101B] border-b border-slate-200 dark:border-slate-800" />
    <div className="divide-y divide-slate-100 dark:divide-slate-800/70 p-4 space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 pt-2 first:pt-0">
          <div className="w-9 h-9 rounded-full bg-slate-200 dark:bg-slate-800 animate-pulse shrink-0" />
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-1/3 rounded-full bg-slate-200 dark:bg-slate-800 animate-pulse" />
            <div className="h-3 w-1/2 rounded-full bg-slate-100 dark:bg-slate-800/60 animate-pulse" />
          </div>
          <div className="h-7 w-16 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse shrink-0" />
        </div>
      ))}
    </div>
  </div>
);
