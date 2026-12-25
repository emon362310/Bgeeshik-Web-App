import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarCheck,
  ClipboardList,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  PieChart,
  RefreshCw,
  Search,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import { CACHE_KEYS, CACHE_TTL, dedupeFetch, readCache, writeCache } from '../lib/cache.ts';
import type { DailyAttendancePdfInput, DailyPdfVariant } from '../lib/attendancePdf.ts';
import type {
  AttendanceStatus,
  AttendanceTeacher,
  SchoolStudent,
  StudentAttendanceRecord,
  UnionInfo,
  UnionSchool,
} from '../types/bagishik.ts';
import { AdminTableSkeleton } from './SkeletonLoaders.tsx';

const BN_DIGIT_ARR = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
const BN_MONTH_NAMES = [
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

function toBengaliNum(val: number | string): string {
  return String(val).replace(/\d/g, (d) => BN_DIGIT_ARR[Number(d)] ?? d);
}

function getCurrentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function getTodayDateKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

function getDaysInMonth(monthKey: string): number {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return 30;
  return new Date(y, m, 0).getDate();
}

function formatMonthBn(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m || m < 1 || m > 12) return monthKey;
  return `${BN_MONTH_NAMES[m - 1]} ${toBengaliNum(y)}`;
}

function formatBengaliFullDate(dateKey: string): string {
  const parts = dateKey.split('-');
  const year = Number(parts[0]) || new Date().getFullYear();
  const monthIdx = Math.max(0, Math.min(11, (Number(parts[1]) || 1) - 1));
  const day = Number(parts[2]) || 1;
  return `${toBengaliNum(String(day).padStart(2, '0'))} ${BN_MONTH_NAMES[monthIdx]} ${toBengaliNum(year)}`;
}

const STATUS_META: Record<
  AttendanceStatus,
  { short: string; label: string; badgeCls: string; cellCls: string }
> = {
  present: {
    short: 'P',
    label: 'উপস্থিত',
    badgeCls:
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
    cellCls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200',
  },
  absent: {
    short: 'A',
    label: 'অনুপস্থিত',
    badgeCls:
      'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
    cellCls: 'bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-200',
  },
  late: {
    short: 'L',
    label: 'দেরি',
    badgeCls:
      'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
    cellCls: 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200',
  },
  leave: {
    short: 'LV',
    label: 'ছুটি',
    badgeCls:
      'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
    cellCls: 'bg-sky-100 text-sky-800 dark:bg-sky-900/60 dark:text-sky-200',
  },
};

interface UnionAttendanceResponse {
  union: UnionInfo | null;
  schools: UnionSchool[];
  students: SchoolStudent[];
  records: StudentAttendanceRecord[];
  teachers: AttendanceTeacher[];
}

interface UnionAttendanceReportModalProps {
  open: boolean;
  onClose: () => void;
  userId: string;
  appName?: string;
  union: UnionInfo;
  schools: UnionSchool[];
  onToast: (type: 'success' | 'error', text: string) => void;
}

const PAGE_SIZE = 30;

export const UnionAttendanceReportModal: React.FC<UnionAttendanceReportModalProps> = ({
  open,
  onClose,
  userId,
  appName,
  union,
  schools: initialSchools,
  onToast,
}) => {
  const [monthKey, setMonthKey] = useState<string>(getCurrentMonthKey);
  const [schoolFilter, setSchoolFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [viewMode, setViewMode] = useState<'matrix' | 'logs'>('matrix');
  const [dailyDate, setDailyDate] = useState<string>(getTodayDateKey);

  const [schools, setSchools] = useState<UnionSchool[]>(initialSchools);
  const [students, setStudents] = useState<SchoolStudent[]>([]);
  const [records, setRecords] = useState<StudentAttendanceRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);

  const [matrixPage, setMatrixPage] = useState<number>(1);
  const [logsPage, setLogsPage] = useState<number>(1);

  const [exportingSheet, setExportingSheet] = useState<boolean>(false);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [exportingDailyPdf, setExportingDailyPdf] = useState<DailyPdfVariant | null>(null);
  const [dailyPreviewVariant, setDailyPreviewVariant] = useState<DailyPdfVariant | null>(null);
  const [dailyPreviewPages, setDailyPreviewPages] = useState<string[]>([]);
  const [dailyPreviewLoading, setDailyPreviewLoading] = useState<boolean>(false);

  useEffect(() => {
    setMatrixPage(1);
    setLogsPage(1);
  }, [monthKey, schoolFilter, searchQuery]);

  const loadAttendance = useCallback(
    async (forceRefresh = false) => {
      const filterKey = `${monthKey}__${schoolFilter}`;
      const cacheKey = CACHE_KEYS.userAttendance(userId, union.id, filterKey);

      if (!forceRefresh) {
        const cached = readCache<UnionAttendanceResponse>(cacheKey);
        if (cached?.data) {
          setSchools(cached.data.schools?.length ? cached.data.schools : initialSchools);
          setStudents(cached.data.students || []);
          setRecords(cached.data.records || []);
          setLoading(false);
          if (cached.isFresh) return;
        }
      }

      if (forceRefresh) {
        setRefreshing(true);
      } else if (students.length === 0 && records.length === 0) {
        setLoading(true);
      }

      try {
        const params = new URLSearchParams();
        if (monthKey) params.set('month', monthKey);
        if (schoolFilter) params.set('schoolId', schoolFilter);
        if (forceRefresh) params.set('refresh', '1');

        const url = `/api/union/attendance/records?${params.toString()}`;
        const res = forceRefresh
          ? await apiFetch<UnionAttendanceResponse>(url)
          : await dedupeFetch(cacheKey, () => apiFetch<UnionAttendanceResponse>(url));

        setSchools(res.schools || initialSchools);
        setStudents(res.students || []);
        setRecords(res.records || []);
        writeCache(cacheKey, res, CACHE_TTL.userAttendance);
      } catch (err: unknown) {
        onToast(
          'error',
          err instanceof Error ? err.message : 'অ্যাটেনডেন্স রিপোর্ট লোড করা যায়নি।'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [monthKey, schoolFilter, userId, union.id, initialSchools, onToast, students.length, records.length]
  );

  useEffect(() => {
    if (!open) return;
    void loadAttendance(false);
  }, [open, monthKey, schoolFilter]);

  const schoolMap = useMemo(() => {
    const map = new Map<string, UnionSchool>();
    schools.forEach((sc) => map.set(sc.id, sc));
    return map;
  }, [schools]);

  const daysInMonth = useMemo(() => getDaysInMonth(monthKey), [monthKey]);
  const dayNumbers = useMemo(
    () => Array.from({ length: daysInMonth }, (_, i) => i + 1),
    [daysInMonth]
  );

  const attendanceLookup = useMemo(() => {
    const map = new Map<string, StudentAttendanceRecord>();
    records.forEach((r) => {
      map.set(`${r.studentId}__${r.attendanceDate}`, r);
    });
    return map;
  }, [records]);

  const studentRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students
      .filter((st) => {
        if (schoolFilter && st.schoolId !== schoolFilter) return false;
        if (!q) return true;
        const scName = schoolMap.get(st.schoolId)?.schoolName || '';
        return `${st.name} ${st.className} ${st.guardianPhone} ${scName}`
          .toLowerCase()
          .includes(q);
      })
      .map((st, idx) => {
        let presentCount = 0;
        let absentCount = 0;
        let lateCount = 0;
        let leaveCount = 0;
        dayNumbers.forEach((day) => {
          const dk = `${monthKey}-${String(day).padStart(2, '0')}`;
          const rec = attendanceLookup.get(`${st.id}__${dk}`);
          if (!rec) return;
          if (rec.status === 'present') presentCount++;
          else if (rec.status === 'absent') absentCount++;
          else if (rec.status === 'late') lateCount++;
          else if (rec.status === 'leave') leaveCount++;
        });
        const totalMarked = presentCount + absentCount + lateCount + leaveCount;
        const rate =
          totalMarked > 0 ? Math.round(((presentCount + lateCount) / totalMarked) * 100) : 0;
        return {
          serial: idx + 1,
          student: st,
          schoolName: schoolMap.get(st.schoolId)?.schoolName || 'অজানা স্কুল',
          unionName: union.name,
          presentCount,
          absentCount,
          lateCount,
          leaveCount,
          totalMarked,
          rate,
        };
      });
  }, [students, schoolFilter, searchQuery, schoolMap, dayNumbers, monthKey, attendanceLookup, union.name]);

  const filteredLogRecords = useMemo(() => {
    const studentSet = new Set(studentRows.map((r) => r.student.id));
    return records
      .filter((r) => {
        if (!r.attendanceDate.startsWith(monthKey)) return false;
        if (schoolFilter && r.schoolId !== schoolFilter) return false;
        if (searchQuery.trim() && !studentSet.has(r.studentId)) return false;
        return true;
      })
      .sort((a, b) => b.attendanceDate.localeCompare(a.attendanceDate));
  }, [records, studentRows, monthKey, schoolFilter, searchQuery]);

  const monthlyTotals = useMemo(() => {
    let present = 0;
    let absent = 0;
    let late = 0;
    let leave = 0;
    filteredLogRecords.forEach((r) => {
      if (r.status === 'present') present++;
      else if (r.status === 'absent') absent++;
      else if (r.status === 'late') late++;
      else if (r.status === 'leave') leave++;
    });
    const marked = present + absent + late + leave;
    const avgRate = marked > 0 ? Math.round(((present + late) / marked) * 100) : 0;
    return {
      totalStudents: studentRows.length,
      presentEntries: present + late,
      absentEntries: absent,
      leaveEntries: leave,
      avgRate,
    };
  }, [filteredLogRecords, studentRows.length]);

  // Keep dailyDate synced to latest recorded date in the selected month if current date isn't in that month
  const latestRecordedDateInMonth = useMemo(() => {
    const dates = filteredLogRecords
      .map((r) => r.attendanceDate)
      .filter((d) => d.startsWith(`${monthKey}-`))
      .sort();
    return dates.length > 0 ? dates[dates.length - 1] : null;
  }, [filteredLogRecords, monthKey]);

  useEffect(() => {
    if (dailyDate.startsWith(`${monthKey}-`)) return;
    if (latestRecordedDateInMonth) {
      setDailyDate(latestRecordedDateInMonth);
      return;
    }
    const todayStr = getTodayDateKey();
    setDailyDate(todayStr.startsWith(`${monthKey}-`) ? todayStr : `${monthKey}-01`);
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
        unionName: union.name,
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
    const resolvedSchoolLabel = schoolFilter
      ? schoolMap.get(schoolFilter)?.schoolName || 'নির্বাচিত গীতা স্কুল'
      : uniqueSchools.length === 1
        ? uniqueSchools[0]
        : 'সকল গীতা স্কুল';

    return {
      appName: appName || 'বাংলাদেশ গীতা শিক্ষা কমিটি (বাগীশিক)',
      unionLabel: union.name,
      schoolLabel: resolvedSchoolLabel,
      dateKey: dailyDate,
      summary: { total, present, absent, late, leave, unmarked, marked, ratePct },
      rows,
    };
  }, [studentRows, attendanceLookup, dailyDate, appName, union.name, schoolFilter, schoolMap]);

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
          ? `${formatBengaliFullDate(dailyDate)} তারিখের সম্পূর্ণ উপস্থিতি PDF ডাউনলোড হয়েছে!`
          : `${formatBengaliFullDate(dailyDate)} তারিখের সারসংক্ষেপ PDF ডাউনলোড হয়েছে!`
      );
    } catch (err: unknown) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'PDF ডাউনলোড করতে সমস্যা হয়েছে।'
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

  const handleExportCsv = () => {
    if (studentRows.length === 0) {
      onToast('error', 'এক্সপোর্ট করার জন্য কোনো শিক্ষার্থী নেই।');
      return;
    }
    const headers = [
      'ক্রম',
      'শিক্ষার্থীর নাম',
      'শ্রেণি',
      'অভিভাবকের নাম্বার',
      'গীতা স্কুল',
      ...dayNumbers.map((d) => `${monthKey}-${String(d).padStart(2, '0')}`),
      'মোট উপস্থিত',
      'মোট অনুপস্থিত',
      'মোট দেরি',
      'মোট ছুটি',
      'উপস্থিতির হার (%)',
    ];
    const csvRows = [headers.join(',')];
    studentRows.forEach((r) => {
      const cells = [
        String(r.serial),
        `"${r.student.name.replace(/"/g, '""')}"`,
        `"${r.student.className.replace(/"/g, '""')}"`,
        `"${r.student.guardianPhone.replace(/"/g, '""')}"`,
        `"${r.schoolName.replace(/"/g, '""')}"`,
      ];
      dayNumbers.forEach((day) => {
        const dk = `${monthKey}-${String(day).padStart(2, '0')}`;
        const rec = attendanceLookup.get(`${r.student.id}__${dk}`);
        cells.push(rec ? STATUS_META[rec.status].short : '');
      });
      cells.push(
        String(r.presentCount),
        String(r.absentCount),
        String(r.lateCount),
        String(r.leaveCount),
        `${r.rate}%`
      );
      csvRows.push(cells.join(','));
    });

    const blob = new Blob([`\uFEFF${csvRows.join('\n')}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `bagishik-attendance-${monthKey}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    onToast('success', 'CSV / Excel ফাইল ডাউনলোড হয়েছে!');
  };

  const buildMonthlySheetCanvasDataUrl = async (): Promise<string> => {
    if (typeof document !== 'undefined' && 'fonts' in document) {
      await document.fonts.ready;
    }
    const visibleRows = studentRows;
    const serialW = 58;
    const nameW = 290;
    const schoolW = 260;
    const dayW = 36;
    const summaryW = 210;
    const tableX = 48;
    const tableW = serialW + nameW + schoolW + daysInMonth * dayW + summaryW;
    const canvasW = tableW + tableX * 2;
    const headerH = 210;
    const tableHeaderH = 54;
    const rowH = 44;
    const tableBodyH = Math.max(1, visibleRows.length) * rowH;
    const footerH = 148;
    const tableY = headerH + 28;
    const canvasH = tableY + tableHeaderH + tableBodyH + footerH;

    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvasW, canvasH);

    // Header banner (Baegeshik teal gradient)
    const grad = ctx.createLinearGradient(0, 0, canvasW, headerH);
    grad.addColorStop(0, '#064E54');
    grad.addColorStop(0.55, '#087A82');
    grad.addColorStop(1, '#14B5BE');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvasW, headerH);

    const uniqueSheetSchools = Array.from(
      new Set(visibleRows.map((r) => r.schoolName).filter((n) => n && n.trim().length > 0))
    );
    const isSingleSchoolSheet = Boolean(schoolFilter) || uniqueSheetSchools.length === 1;
    const resolvedSchoolTitle = schoolFilter
      ? schoolMap.get(schoolFilter)?.schoolName || 'নির্বাচিত গীতা স্কুল'
      : uniqueSheetSchools.length === 1
        ? uniqueSheetSchools[0]
        : 'সকল গীতা স্কুল';

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 38px "Noto Sans Bengali", sans-serif';
    ctx.fillText(appName || 'বাংলাদেশ গীতা শিক্ষা কমিটি (বাগীশিক)', 48, 62);

    ctx.fillStyle = '#FEF08A';
    ctx.font = '800 32px "Noto Sans Bengali", sans-serif';
    ctx.fillText(resolvedSchoolTitle, 48, 112);

    ctx.fillStyle = '#E0F2FE';
    ctx.font = '600 22px "Noto Sans Bengali", sans-serif';
    ctx.fillText(`${union.name}  |  মাস: ${formatMonthBn(monthKey)}`, 48, 152);

    ctx.fillStyle = '#CCFBF1';
    ctx.font = '500 18px "Noto Sans Bengali", sans-serif';
    ctx.fillText(
      `মোট শিক্ষার্থী: ${monthlyTotals.totalStudents} জন  ·  উপস্থিত: ${monthlyTotals.presentEntries}  ·  অনুপস্থিত: ${monthlyTotals.absentEntries}  ·  গড় উপস্থিতি: ${monthlyTotals.avgRate}%`,
      48,
      188
    );

    // Table header
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(tableX, tableY, tableW, tableHeaderH);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 17px "Noto Sans Bengali", sans-serif';
    ctx.textAlign = 'center';
    let hx = tableX;
    ctx.fillText('ক্রম', hx + serialW / 2, tableY + 33);
    hx += serialW;
    ctx.textAlign = 'left';
    ctx.fillText('শিক্ষার্থীর নাম ও শ্রেণি', hx + 12, tableY + 33);
    hx += nameW;
    ctx.fillText('গীতা স্কুল', hx + 12, tableY + 33);
    hx += schoolW;
    ctx.textAlign = 'center';
    dayNumbers.forEach((d) => {
      ctx.fillText(String(d).padStart(2, '0'), hx + dayW / 2, tableY + 33);
      hx += dayW;
    });
    ctx.fillText('মোট P / A / %', hx + summaryW / 2, tableY + 33);

    // Rows
    if (visibleRows.length === 0) {
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(tableX, tableY + tableHeaderH, tableW, rowH);
      ctx.fillStyle = '#64748B';
      ctx.textAlign = 'center';
      ctx.font = '600 18px "Noto Sans Bengali", sans-serif';
      ctx.fillText('নির্বাচিত ফিল্টারে কোনো শিক্ষার্থী পাওয়া যায়নি।', tableX + tableW / 2, tableY + tableHeaderH + 28);
    } else {
      visibleRows.forEach((row, idx) => {
        const ry = tableY + tableHeaderH + idx * rowH;
        ctx.fillStyle = idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
        ctx.fillRect(tableX, ry, tableW, rowH);
        ctx.strokeStyle = '#E2E8F0';
        ctx.lineWidth = 1;
        ctx.strokeRect(tableX, ry, tableW, rowH);

        let cx = tableX;
        ctx.fillStyle = '#334155';
        ctx.textAlign = 'center';
        ctx.font = '600 16px "Noto Sans Bengali", sans-serif';
        ctx.fillText(String(row.serial), cx + serialW / 2, ry + 28);
        cx += serialW;

        ctx.textAlign = 'left';
        ctx.fillStyle = '#0F172A';
        ctx.font = '700 16px "Noto Sans Bengali", sans-serif';
        ctx.fillText(row.student.name.slice(0, 26), cx + 10, ry + 20);
        ctx.fillStyle = '#64748B';
        ctx.font = '500 13px "Noto Sans Bengali", sans-serif';
        ctx.fillText(row.student.className || '', cx + 10, ry + 37);
        cx += nameW;

        ctx.fillStyle = '#1E293B';
        ctx.font = '600 14.5px "Noto Sans Bengali", sans-serif';
        ctx.fillText(row.schoolName.slice(0, 24), cx + 10, ry + 28);
        cx += schoolW;

        ctx.textAlign = 'center';
        dayNumbers.forEach((d) => {
          const dk = `${monthKey}-${String(d).padStart(2, '0')}`;
          const rec = attendanceLookup.get(`${row.student.id}__${dk}`);
          ctx.strokeStyle = '#E2E8F0';
          ctx.strokeRect(cx, ry, dayW, rowH);
          if (rec) {
            ctx.fillStyle =
              rec.status === 'present'
                ? '#DCFCE7'
                : rec.status === 'absent'
                  ? '#FEE2E2'
                  : rec.status === 'late'
                    ? '#FEF3C7'
                    : '#E0F2FE';
            ctx.fillRect(cx + 1, ry + 1, dayW - 2, rowH - 2);
            ctx.fillStyle =
              rec.status === 'present'
                ? '#166534'
                : rec.status === 'absent'
                  ? '#991B1B'
                  : rec.status === 'late'
                    ? '#92400E'
                    : '#075985';
            ctx.font = '800 14px sans-serif';
            ctx.fillText(STATUS_META[rec.status].short, cx + dayW / 2, ry + 27);
          } else {
            ctx.fillStyle = '#CBD5E1';
            ctx.font = '500 13px sans-serif';
            ctx.fillText('·', cx + dayW / 2, ry + 27);
          }
          cx += dayW;
        });

        ctx.fillStyle = '#0F172A';
        ctx.font = '700 15px "Noto Sans Bengali", sans-serif';
        ctx.fillText(
          `${row.presentCount + row.lateCount}P / ${row.absentCount}A / ${row.rate}%`,
          cx + summaryW / 2,
          ry + 28
        );
      });
    }

    // Outer table border
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(tableX, tableY, tableW, tableHeaderH + tableBodyH);

    // Signatures (matching the exact 3-signatory rule)
    const sigY = canvasH - 80;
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
    if (studentRows.length === 0) {
      onToast('error', 'ডাউনলোড করার জন্য কোনো শিক্ষার্থী পাওয়া যায়নি।');
      return;
    }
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
        link.remove();
        onToast('success', 'মাসিক অ্যাটেনডেন্স শিট (PNG) ডাউনলোড হয়েছে!');
      }
    } catch {
      onToast('error', 'মাসিক শিট তৈরি করতে সমস্যা হয়েছে।');
    } finally {
      setExportingSheet(false);
    }
  };

  if (!open) return null;

  const matrixTotalPages = Math.max(1, Math.ceil(studentRows.length / PAGE_SIZE));
  const safeMatrixPage = Math.min(matrixPage, matrixTotalPages);
  const pagedMatrixRows = studentRows.slice(
    (safeMatrixPage - 1) * PAGE_SIZE,
    safeMatrixPage * PAGE_SIZE
  );

  const logsTotalPages = Math.max(1, Math.ceil(filteredLogRecords.length / PAGE_SIZE));
  const safeLogsPage = Math.min(logsPage, logsTotalPages);
  const pagedLogs = filteredLogRecords.slice(
    (safeLogsPage - 1) * PAGE_SIZE,
    safeLogsPage * PAGE_SIZE
  );

  const studentById = new Map(students.map((s) => [s.id, s]));

  return (
    <div className="fixed inset-0 z-[70] bg-slate-950/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-[#EEF8FA] dark:bg-[#0D1A1F] w-full sm:max-w-6xl h-[96vh] sm:max-h-[92vh] sm:rounded-3xl rounded-t-3xl border border-[#72C8D4] dark:border-teal-800/70 shadow-2xl flex flex-col overflow-hidden">
        {/* Top Modal Header */}
        <div className="px-4 sm:px-6 py-4 bg-gradient-to-r from-[#087A82] via-[#0E9AA3] to-[#17BFC8] text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-white/18 border border-white/25 flex items-center justify-center shrink-0">
              <CalendarCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-extrabold truncate">
                অ্যাটেনডেন্স রিপোর্ট
              </h2>
              <p className="text-[11px] sm:text-xs text-cyan-100 truncate">
                {union.name} · সকল স্কুলের দৈনিক ও মাসিক হাজিরা ও PDF ডাউনলোড
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer shrink-0 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-4">
          {/* KPI Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white dark:bg-[#132227] rounded-2xl border border-teal-100 dark:border-teal-900/60 p-3.5 shadow-xs">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-teal-200/70">
                মোট শিক্ষার্থী
              </p>
              <p className="text-xl sm:text-2xl font-extrabold text-[#087A82] dark:text-teal-300 mt-1 tabular-nums">
                {toBengaliNum(monthlyTotals.totalStudents)}{' '}
                <span className="text-xs font-semibold">জন</span>
              </p>
            </div>
            <div className="bg-white dark:bg-[#132227] rounded-2xl border border-emerald-100 dark:border-emerald-900/50 p-3.5 shadow-xs">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-teal-200/70">
                মাসিক উপস্থিতি (এন্ট্রি)
              </p>
              <p className="text-xl sm:text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
                {toBengaliNum(monthlyTotals.presentEntries)}{' '}
                <span className="text-xs font-semibold">বার</span>
              </p>
            </div>
            <div className="bg-white dark:bg-[#132227] rounded-2xl border border-rose-100 dark:border-rose-900/50 p-3.5 shadow-xs">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-teal-200/70">
                মাসিক অনুপস্থিতি
              </p>
              <p className="text-xl sm:text-2xl font-extrabold text-rose-600 dark:text-rose-400 mt-1 tabular-nums">
                {toBengaliNum(monthlyTotals.absentEntries)}{' '}
                <span className="text-xs font-semibold">বার</span>
              </p>
            </div>
            <div className="bg-white dark:bg-[#132227] rounded-2xl border border-sky-100 dark:border-sky-900/50 p-3.5 shadow-xs">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-teal-200/70">
                গড় উপস্থিতির হার
              </p>
              <p className="text-xl sm:text-2xl font-extrabold text-sky-600 dark:text-sky-400 mt-1 tabular-nums">
                {toBengaliNum(monthlyTotals.avgRate)}%
              </p>
            </div>
          </div>

          {/* Filters & Actions Card */}
          <div className="bg-white dark:bg-[#132227] rounded-2xl border border-teal-100 dark:border-teal-900/60 p-4 space-y-4 shadow-xs">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  মাসিক শিক্ষার্থী উপস্থিতি (কলাম শিট ও ডাউনলোড)
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  স্কুল অনুযায়ী উপস্থিতির বিস্তারিত দেখুন, মাসিক শিট বা দৈনিক PDF ডাউনলোড করুন।
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadAttendance(true)}
                  disabled={refreshing}
                  className="px-3 py-1.5 rounded-xl border border-teal-200 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/40 text-[#087A82] dark:text-teal-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                  <span>রিফ্রেশ</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadMonthlySheet(true)}
                  disabled={exportingSheet || loading}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>শিট প্রিভিউ</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadMonthlySheet(false)}
                  disabled={exportingSheet || loading}
                  className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#087A82] to-[#17BFC8] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>মাসিক শিট (PNG)</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  disabled={loading}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Excel / CSV</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-teal-200/80 mb-1">
                  মাস নির্বাচন
                </label>
                <input
                  type="month"
                  value={monthKey}
                  onChange={(e) => e.target.value && setMonthKey(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-teal-200/80 dark:border-slate-700 bg-[#F4FAFA] dark:bg-[#19262C] text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-teal-200/80 mb-1">
                  গীতা স্কুল
                </label>
                <select
                  value={schoolFilter}
                  onChange={(e) => setSchoolFilter(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-teal-200/80 dark:border-slate-700 bg-[#F4FAFA] dark:bg-[#19262C] text-xs font-semibold"
                >
                  <option value="">সকল গীতা স্কুল ({toBengaliNum(schools.length)}টি)</option>
                  {schools.map((sc) => (
                    <option key={sc.id} value={sc.id}>
                      {sc.schoolName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-teal-200/80 mb-1">
                  শিক্ষার্থী খুঁজুন
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="নাম, শ্রেণি বা ফোন..."
                    className="w-full min-h-[40px] pl-8 pr-3 py-2 rounded-xl border border-teal-200/80 dark:border-slate-700 bg-[#F4FAFA] dark:bg-[#19262C] text-xs"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-teal-200/80 mb-1">
                  ভিউ ধরন
                </label>
                <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-[#0D1A1F] min-h-[40px]">
                  <button
                    type="button"
                    onClick={() => setViewMode('matrix')}
                    className={`rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                      viewMode === 'matrix'
                        ? 'bg-white dark:bg-[#19262C] text-[#087A82] dark:text-teal-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <CalendarCheck className="w-3.5 h-3.5" />
                    <span>কলাম শিট</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('logs')}
                    className={`rounded-lg text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                      viewMode === 'logs'
                        ? 'bg-white dark:bg-[#19262C] text-[#087A82] dark:text-teal-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <ClipboardList className="w-3.5 h-3.5" />
                    <span>দৈনিক লগ</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Daily PDF Download Panel */}
            <div className="rounded-2xl border border-teal-200/80 dark:border-teal-800/60 bg-gradient-to-br from-[#F0FBFD] to-[#E3F5F8] dark:from-[#0F242B] dark:to-[#132B33] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[#087A82] dark:text-teal-300" />
                  <p className="text-xs font-bold text-[#064E54] dark:text-teal-100">
                    দৈনিক উপস্থিতি PDF ডাউনলোড ({formatBengaliFullDate(dailyDate)})
                  </p>
                </div>
                <input
                  type="date"
                  value={dailyDate}
                  onChange={(e) => e.target.value && setDailyDate(e.target.value)}
                  className="px-3 py-1.5 rounded-xl border border-teal-200 dark:border-teal-700 bg-white dark:bg-[#19262C] text-xs font-semibold"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
                <span className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                  মোট: {toBengaliNum(dailyPdfPayload.summary.total)}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                  উপস্থিত: {toBengaliNum(dailyPdfPayload.summary.present)}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                  অনুপস্থিত: {toBengaliNum(dailyPdfPayload.summary.absent)}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                  দেরি: {toBengaliNum(dailyPdfPayload.summary.late)}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                  ছুটি: {toBengaliNum(dailyPdfPayload.summary.leave)}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  বাকি: {toBengaliNum(dailyPdfPayload.summary.unmarked)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleOpenDailyPdfPreview('full')}
                  disabled={loading || exportingDailyPdf !== null}
                  className="px-3 py-2 rounded-xl border border-teal-200 dark:border-teal-700 bg-white dark:bg-[#19262C] text-[#087A82] dark:text-teal-300 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>PDF প্রিভিউ</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadDailyPdf('full')}
                  disabled={loading || exportingDailyPdf !== null}
                  className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    {exportingDailyPdf === 'full' ? 'তৈরি হচ্ছে...' : 'সম্পূর্ণ PDF (সব শিক্ষার্থী)'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadDailyPdf('summary')}
                  disabled={loading || exportingDailyPdf !== null}
                  className="px-3.5 py-2 rounded-xl bg-[#087A82] hover:bg-[#065E64] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <PieChart className="w-3.5 h-3.5" />
                  <span>
                    {exportingDailyPdf === 'summary' ? 'তৈরি হচ্ছে...' : 'সারসংক্ষেপ PDF (হিসাব)'}
                  </span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300">
              <span className="font-semibold">সংকেত:</span>
              {(['present', 'absent', 'late', 'leave'] as AttendanceStatus[]).map((st) => (
                <span
                  key={st}
                  className={`px-2 py-0.5 rounded-md border font-bold ${STATUS_META[st].badgeCls}`}
                >
                  {STATUS_META[st].short} = {STATUS_META[st].label}
                </span>
              ))}
              <span className="text-slate-500">
                (তারিখের কলামে ক্লিক করে দ্রুত দৈনিক PDF-এর তারিখ নির্বাচন করা যাবে)
              </span>
            </div>
          </div>

          {/* Data Display */}
          {loading ? (
            <AdminTableSkeleton rows={6} />
          ) : viewMode === 'matrix' ? (
            studentRows.length === 0 ? (
              <div className="bg-white dark:bg-[#132227] rounded-2xl border border-teal-100 dark:border-teal-900/60 p-10 text-center space-y-2">
                <Users className="w-8 h-8 text-teal-400 mx-auto" />
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  নির্বাচিত ফিল্টারে কোনো শিক্ষার্থী পাওয়া যায়নি।
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  স্কুল ও শিক্ষার্থীর তালিকা থেকে উপস্থিতির কলাম শিট এখানে স্বয়ংক্রিয়ভাবে প্রদর্শিত হবে।
                </p>
              </div>
            ) : (
              <div className="bg-white dark:bg-[#132227] rounded-2xl border border-teal-100 dark:border-teal-900/60 overflow-hidden shadow-xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-[#0B464D] text-white">
                        <th className="sticky left-0 z-10 bg-[#0B464D] px-2.5 py-2.5 text-center border-r border-white/10 w-10">
                          #
                        </th>
                        <th className="sticky left-10 z-10 bg-[#0B464D] px-3 py-2.5 text-left border-r border-white/10 min-w-[155px]">
                          শিক্ষার্থী
                        </th>
                        <th className="px-3 py-2.5 text-left border-r border-white/10 min-w-[140px]">
                          গীতা স্কুল
                        </th>
                        {dayNumbers.map((day) => {
                          const dk = `${monthKey}-${String(day).padStart(2, '0')}`;
                          const isSelected = selectedDailyDayNumber === day;
                          return (
                            <th
                              key={day}
                              onClick={() => setDailyDate(dk)}
                              title={`${dk} তারিখটি দৈনিক PDF-এর জন্য বেছে নিন`}
                              className={`px-1 py-2.5 text-center border-r border-white/10 min-w-[30px] cursor-pointer select-none transition-colors ${
                                isSelected ? 'bg-amber-400 text-slate-950 font-extrabold' : 'hover:bg-white/15'
                              }`}
                            >
                              {String(day).padStart(2, '0')}
                            </th>
                          );
                        })}
                        <th className="px-2.5 py-2.5 text-center min-w-[92px]">
                          P / A / %
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-teal-900/50">
                      {pagedMatrixRows.map((row) => (
                        <tr
                          key={row.student.id}
                          className="hover:bg-teal-50/40 dark:hover:bg-teal-950/30"
                        >
                          <td className="sticky left-0 z-10 bg-white dark:bg-[#132227] px-2 py-2 text-center font-mono font-semibold text-slate-500 border-r border-slate-100 dark:border-teal-900/50">
                            {row.serial}
                          </td>
                          <td className="sticky left-10 z-10 bg-white dark:bg-[#132227] px-3 py-2 border-r border-slate-100 dark:border-teal-900/50">
                            <p className="font-bold text-slate-900 dark:text-slate-100 truncate max-w-[165px]">
                              {row.student.name}
                            </p>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                              {row.student.className}
                            </p>
                          </td>
                          <td className="px-3 py-2 border-r border-slate-100 dark:border-teal-900/50 text-slate-700 dark:text-teal-100/90 max-w-[160px] truncate">
                            {row.schoolName}
                          </td>
                          {dayNumbers.map((day) => {
                            const dk = `${monthKey}-${String(day).padStart(2, '0')}`;
                            const rec = attendanceLookup.get(`${row.student.id}__${dk}`);
                            return (
                              <td
                                key={day}
                                className={`px-0.5 py-1.5 text-center border-r border-slate-100 dark:border-teal-900/40 ${
                                  selectedDailyDayNumber === day
                                    ? 'bg-amber-50/70 dark:bg-amber-950/20'
                                    : ''
                                }`}
                              >
                                {rec ? (
                                  <span
                                    title={`${STATUS_META[rec.status].label}${rec.teacherName ? ` · ${rec.teacherName}` : ''}${rec.remarks ? ` · ${rec.remarks}` : ''}`}
                                    className={`inline-flex items-center justify-center w-6 h-6 rounded-md text-[10px] font-extrabold ${STATUS_META[rec.status].cellCls}`}
                                  >
                                    {STATUS_META[rec.status].short}
                                  </span>
                                ) : (
                                  <span className="text-slate-300 dark:text-slate-700">·</span>
                                )}
                              </td>
                            );
                          })}
                          <td className="px-2 py-2 text-center font-mono text-[11px] font-bold whitespace-nowrap text-slate-800 dark:text-slate-100">
                            <span className="text-emerald-600 dark:text-emerald-400">
                              {row.presentCount + row.lateCount}
                            </span>
                            {' / '}
                            <span className="text-rose-600 dark:text-rose-400">
                              {row.absentCount}
                            </span>
                            {' / '}
                            <span>{row.rate}%</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {matrixTotalPages > 1 && (
                  <div className="px-4 py-2.5 border-t border-slate-100 dark:border-teal-900/50 flex items-center justify-between text-xs">
                    <span className="text-slate-500">
                      পৃষ্ঠা {toBengaliNum(safeMatrixPage)} / {toBengaliNum(matrixTotalPages)} (মোট{' '}
                      {toBengaliNum(studentRows.length)} জন)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={safeMatrixPage <= 1}
                        onClick={() => setMatrixPage((p) => Math.max(1, p - 1))}
                        className="px-3 py-1 rounded-lg border border-teal-200 dark:border-teal-800 disabled:opacity-40 cursor-pointer"
                      >
                        আগের
                      </button>
                      <button
                        type="button"
                        disabled={safeMatrixPage >= matrixTotalPages}
                        onClick={() => setMatrixPage((p) => Math.min(matrixTotalPages, p + 1))}
                        className="px-3 py-1 rounded-lg border border-teal-200 dark:border-teal-800 disabled:opacity-40 cursor-pointer"
                      >
                        পরের
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )
          ) : filteredLogRecords.length === 0 ? (
            <div className="bg-white dark:bg-[#132227] rounded-2xl border border-teal-100 dark:border-teal-900/60 p-10 text-center space-y-2">
              <ClipboardList className="w-8 h-8 text-teal-400 mx-auto" />
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                এই মাসে এখনো কোনো দৈনিক হাজিরা লগ পাওয়া যায়নি।
              </p>
            </div>
          ) : (
            <div className="bg-white dark:bg-[#132227] rounded-2xl border border-teal-100 dark:border-teal-900/60 overflow-hidden shadow-xs">
              <div className="divide-y divide-slate-100 dark:divide-teal-900/50">
                {pagedLogs.map((rec) => {
                  const st = studentById.get(rec.studentId);
                  const sc = schoolMap.get(rec.schoolId);
                  const meta = STATUS_META[rec.status];
                  return (
                    <div
                      key={rec.id}
                      className="px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 text-xs hover:bg-teal-50/40 dark:hover:bg-teal-950/30"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-bold text-slate-900 dark:text-slate-100">
                          {st?.name || 'শিক্ষার্থী'}{' '}
                          {st?.className ? (
                            <span className="font-normal text-slate-500">({st.className})</span>
                          ) : null}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {sc?.schoolName || 'গীতা স্কুল'} · তারিখ:{' '}
                          <span className="font-mono font-semibold text-slate-700 dark:text-teal-200">
                            {rec.attendanceDate}
                          </span>
                          {rec.teacherName ? ` · শিক্ষক: ${rec.teacherName}` : ''}
                        </p>
                        {rec.remarks && (
                          <p className="text-[11px] text-slate-600 dark:text-slate-300">
                            মন্তব্য: {rec.remarks}
                          </p>
                        )}
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold shrink-0 ${meta.badgeCls}`}
                      >
                        {meta.label}
                      </span>
                    </div>
                  );
                })}
              </div>

              {logsTotalPages > 1 && (
                <div className="px-4 py-2.5 border-t border-slate-100 dark:border-teal-900/50 flex items-center justify-between text-xs">
                  <span className="text-slate-500">
                    পৃষ্ঠা {toBengaliNum(safeLogsPage)} / {toBengaliNum(logsTotalPages)} (মোট{' '}
                    {toBengaliNum(filteredLogRecords.length)} টি এন্ট্রি)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={safeLogsPage <= 1}
                      onClick={() => setLogsPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1 rounded-lg border border-teal-200 dark:border-teal-800 disabled:opacity-40 cursor-pointer"
                    >
                      আগের
                    </button>
                    <button
                      type="button"
                      disabled={safeLogsPage >= logsTotalPages}
                      onClick={() => setLogsPage((p) => Math.min(logsTotalPages, p + 1))}
                      className="px-3 py-1 rounded-lg border border-teal-200 dark:border-teal-800 disabled:opacity-40 cursor-pointer"
                    >
                      পরের
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Monthly Sheet PNG Preview */}
      {previewDataUrl && (
        <div className="fixed inset-0 z-[80] bg-slate-950/80 backdrop-blur-xs p-3 sm:p-5 flex items-center justify-center">
          <div className="bg-white dark:bg-[#132227] rounded-2xl border border-teal-200 dark:border-teal-800 max-w-5xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-teal-900 flex items-center justify-between gap-2">
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                মাসিক উপস্থিতি শিট প্রিভিউ — {formatMonthBn(monthKey)}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownloadMonthlySheet(false)}
                  className="px-3 py-1.5 rounded-xl bg-[#087A82] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>PNG ডাউনলোড</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDataUrl(null)}
                  className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-4 bg-slate-100 dark:bg-slate-950">
              <img
                src={previewDataUrl}
                alt="মাসিক উপস্থিতি শিট প্রিভিউ"
                className="w-full h-auto rounded-lg shadow-md bg-white"
              />
            </div>
          </div>
        </div>
      )}

      {/* Daily PDF Preview Modal */}
      {dailyPreviewVariant && (
        <div className="fixed inset-0 z-[80] bg-slate-950/80 backdrop-blur-xs p-3 sm:p-5 flex items-center justify-center">
          <div className="bg-white dark:bg-[#132227] rounded-2xl border border-teal-200 dark:border-teal-800 max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-teal-900 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  দৈনিক উপস্থিতি PDF প্রিভিউ — {formatBengaliFullDate(dailyDate)}
                </p>
                <p className="text-[11px] text-slate-500 truncate">
                  {dailyPdfPayload.unionLabel} · {dailyPdfPayload.schoolLabel}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center p-1 bg-slate-100 dark:bg-[#0D1A1F] rounded-xl">
                  <button
                    type="button"
                    onClick={() => void handleSwitchDailyPreviewTab('full')}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer ${
                      dailyPreviewVariant === 'full'
                        ? 'bg-white dark:bg-[#19262C] text-indigo-700 dark:text-indigo-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    সম্পূর্ণ PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSwitchDailyPreviewTab('summary')}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer ${
                      dailyPreviewVariant === 'summary'
                        ? 'bg-white dark:bg-[#19262C] text-[#087A82] dark:text-teal-300 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    সারসংক্ষেপ PDF
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDownloadDailyPdf(dailyPreviewVariant)}
                  disabled={exportingDailyPdf !== null || dailyPreviewLoading}
                  className="px-3.5 py-1.5 rounded-xl bg-[#087A82] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>PDF ডাউনলোড</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDailyPreviewVariant(null);
                    setDailyPreviewPages([]);
                  }}
                  className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-4 bg-slate-100 dark:bg-slate-950 space-y-4">
              {dailyPreviewLoading ? (
                <div className="py-16 flex flex-col items-center gap-3 text-slate-600 dark:text-slate-300">
                  <div className="w-8 h-8 rounded-full border-4 border-[#087A82] border-t-transparent animate-spin" />
                  <p className="text-xs font-semibold">PDF প্রিভিউ তৈরি হচ্ছে...</p>
                </div>
              ) : (
                dailyPreviewPages.map((src, idx) => (
                  <img
                    key={idx}
                    src={src}
                    alt={`PDF পৃষ্ঠা ${idx + 1}`}
                    className="w-full max-w-[780px] mx-auto h-auto rounded-lg shadow-lg bg-white border border-slate-200"
                  />
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
