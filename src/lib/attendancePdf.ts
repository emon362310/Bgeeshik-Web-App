import { jsPDF } from 'jspdf';
import type { AttendanceStatus } from '../types/bagishik.ts';

export type DailyPdfVariant = 'full' | 'summary';

export interface DailyAttendancePdfRow {
  serial: number;
  studentName: string;
  className: string;
  schoolName: string;
  unionName: string;
  guardianPhone: string;
  status: AttendanceStatus | 'unmarked';
  teacherName?: string;
  remarks?: string;
}

export interface DailyAttendancePdfSummary {
  total: number;
  present: number;
  absent: number;
  late: number;
  leave: number;
  unmarked: number;
  marked: number;
  ratePct: number;
}

export interface DailyAttendancePdfInput {
  appName: string;
  unionLabel: string;
  schoolLabel: string;
  dateKey: string; // YYYY-MM-DD
  summary: DailyAttendancePdfSummary;
  rows: DailyAttendancePdfRow[];
}

const A4_W = 1240;
const A4_H = 1754;
const FONT_FAMILY = '"Noto Sans Bengali", "Plus Jakarta Sans", sans-serif';

const BN_DIGIT_MAP = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];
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
const BN_WEEKDAYS = [
  'রবিবার',
  'সোমবার',
  'মঙ্গলবার',
  'বুধবার',
  'বৃহস্পতিবার',
  'শুক্রবার',
  'শনিবার',
];

export function toBengaliNum(val: number | string): string {
  return String(val).replace(/\d/g, (d) => BN_DIGIT_MAP[Number(d)] ?? d);
}

export function formatBengaliFullDate(dateKey: string): {
  full: string;
  day: string;
  monthYear: string;
  weekday: string;
} {
  const parts = dateKey.split('-');
  const year = Number(parts[0]) || new Date().getFullYear();
  const monthIdx = Math.max(0, Math.min(11, (Number(parts[1]) || 1) - 1));
  const day = Number(parts[2]) || 1;
  const dt = new Date(year, monthIdx, day);
  const weekday = BN_WEEKDAYS[dt.getDay()] || '';
  const bnDay = toBengaliNum(String(day).padStart(2, '0'));
  const bnYear = toBengaliNum(year);
  const monthName = BN_MONTH_NAMES[monthIdx];
  return {
    full: `${bnDay} ${monthName} ${bnYear}`,
    day: bnDay,
    monthYear: `${monthName} ${bnYear}`,
    weekday,
  };
}

const PDF_STATUS_META: Record<
  AttendanceStatus | 'unmarked',
  { label: string; bg: string; fg: string; border: string }
> = {
  present: {
    label: 'উপস্থিত',
    bg: '#DCFCE7',
    fg: '#166534',
    border: '#86EFAC',
  },
  absent: {
    label: 'অনুপস্থিত',
    bg: '#FEE2E2',
    fg: '#991B1B',
    border: '#FCA5A5',
  },
  late: {
    label: 'দেরি',
    bg: '#FEF3C7',
    fg: '#92400E',
    border: '#FCD34D',
  },
  leave: {
    label: 'ছুটি',
    bg: '#E0F2FE',
    fg: '#075985',
    border: '#7DD3FC',
  },
  unmarked: {
    label: 'বাকি',
    bg: '#F1F5F9',
    fg: '#475569',
    border: '#CBD5E1',
  },
};

function loadSameOriginLogo(): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = '/bageeshik-icon-192.png';
  });
}

function drawTruncatedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxW: number
): void {
  if (!text) return;
  if (ctx.measureText(text).width <= maxW) {
    ctx.fillText(text, x, y);
    return;
  }
  let truncated = text;
  while (truncated.length > 1 && ctx.measureText(`${truncated}…`).width > maxW) {
    truncated = truncated.slice(0, -1);
  }
  ctx.fillText(`${truncated}…`, x, y);
}

function drawPageFrame(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, A4_W, A4_H);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.strokeRect(26, 26, A4_W - 52, A4_H - 52);
}

function drawHeaderBanner(
  ctx: CanvasRenderingContext2D,
  logoImg: HTMLImageElement | null,
  input: DailyAttendancePdfInput,
  reportSubtitle: string,
  compact = false
): number {
  const bx = 26;
  const by = 26;
  const bw = A4_W - 52;
  const bh = compact ? 112 : 178;
  const dateInfo = formatBengaliFullDate(input.dateKey);

  const grad = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
  grad.addColorStop(0, '#0F172A');
  grad.addColorStop(0.52, '#1E2452');
  grad.addColorStop(1, '#4C1D95');
  ctx.fillStyle = grad;
  ctx.fillRect(bx, by, bw, bh);

  // Subtle decorative circles
  ctx.save();
  ctx.beginPath();
  ctx.rect(bx, by, bw, bh);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.045)';
  ctx.beginPath();
  ctx.arc(bx + bw - 90, by + 20, compact ? 95 : 155, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(bx + 120, by + bh + 30, compact ? 80 : 120, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Gold accent strip
  const gold = ctx.createLinearGradient(bx, by + bh, bx + bw, by + bh);
  gold.addColorStop(0, '#D97706');
  gold.addColorStop(0.5, '#FBBF24');
  gold.addColorStop(1, '#D97706');
  ctx.fillStyle = gold;
  ctx.fillRect(bx, by + bh, bw, 6);

  // Logo badge
  const logoRadius = compact ? 30 : 44;
  const logoCx = bx + (compact ? 58 : 78);
  const logoCy = by + bh / 2;

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(logoCx, logoCy, logoRadius, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(252,211,77,0.85)';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  if (logoImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(logoCx, logoCy, logoRadius - 4, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(
      logoImg,
      logoCx - (logoRadius - 4),
      logoCy - (logoRadius - 4),
      (logoRadius - 4) * 2,
      (logoRadius - 4) * 2
    );
    ctx.restore();
  } else {
    ctx.fillStyle = '#1E2452';
    ctx.textAlign = 'center';
    ctx.font = `700 ${compact ? 18 : 24}px ${FONT_FAMILY}`;
    ctx.fillText('বা', logoCx, logoCy + (compact ? 7 : 9));
  }

  // Title text
  const tx = logoCx + logoRadius + 24;
  const maxTextW = bw - (tx - bx) - (compact ? 250 : 285);
  ctx.textAlign = 'left';

  if (compact) {
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 20px ${FONT_FAMILY}`;
    drawTruncatedText(ctx, input.appName || 'বাংলাদেশ গীতা শিক্ষা কমিটি (বাগীশিক)', tx, by + 40, maxTextW);

    ctx.fillStyle = '#FCD34D';
    ctx.font = `800 23px ${FONT_FAMILY}`;
    drawTruncatedText(ctx, input.schoolLabel, tx, by + 72, maxTextW);

    ctx.fillStyle = '#E2E8F0';
    ctx.font = `500 13.5px ${FONT_FAMILY}`;
    drawTruncatedText(ctx, `${reportSubtitle} · ${input.unionLabel}`, tx, by + 96, maxTextW);
  } else {
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 26px ${FONT_FAMILY}`;
    drawTruncatedText(ctx, input.appName || 'বাংলাদেশ গীতা শিক্ষা কমিটি (বাগীশিক)', tx, by + 58, maxTextW);

    ctx.fillStyle = '#FCD34D';
    ctx.font = `700 20px ${FONT_FAMILY}`;
    drawTruncatedText(ctx, reportSubtitle, tx, by + 94, maxTextW);

    ctx.fillStyle = '#E2E8F0';
    ctx.font = `500 16px ${FONT_FAMILY}`;
    drawTruncatedText(ctx, input.unionLabel, tx, by + 128, maxTextW);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = `400 14px ${FONT_FAMILY}`;
    ctx.fillText(`প্রস্তুতির তারিখ: ${new Date().toLocaleDateString('bn-BD')}`, tx, by + 154);
  }

  // Right date badge
  const cardW = compact ? 205 : 228;
  const cardH = compact ? 74 : 114;
  const cardX = bx + bw - cardW - 28;
  const cardY = by + (bh - cardH) / 2;

  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.strokeStyle = 'rgba(252,211,77,0.72)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.roundRect(cardX, cardY, cardW, cardH, 14);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'center';
  const cardCx = cardX + cardW / 2;
  if (compact) {
    ctx.fillStyle = '#FDE68A';
    ctx.font = `600 13px ${FONT_FAMILY}`;
    ctx.fillText('হাজিরার তারিখ', cardCx, cardY + 26);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 19px ${FONT_FAMILY}`;
    ctx.fillText(dateInfo.full, cardCx, cardY + 55);
  } else {
    ctx.fillStyle = '#FDE68A';
    ctx.font = `600 14px ${FONT_FAMILY}`;
    ctx.fillText('হাজিরার তারিখ', cardCx, cardY + 28);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 22px ${FONT_FAMILY}`;
    ctx.fillText(dateInfo.full, cardCx, cardY + 62);
    ctx.fillStyle = '#E2E8F0';
    ctx.font = `500 14px ${FONT_FAMILY}`;
    ctx.fillText(dateInfo.weekday, cardCx, cardY + 92);
  }

  return by + bh + 6;
}

function drawSchoolTitleBanner(
  ctx: CanvasRenderingContext2D,
  schoolLabel: string,
  unionLabel: string,
  x: number,
  w: number,
  y: number
): number {
  const h = 98;
  const cx = x + w / 2;

  // Soft tinted card with crisp indigo-purple border
  const bgGrad = ctx.createLinearGradient(x, y, x + w, y);
  bgGrad.addColorStop(0, '#EEF2FF');
  bgGrad.addColorStop(0.5, '#FFFFFF');
  bgGrad.addColorStop(1, '#F5F3FF');
  ctx.fillStyle = bgGrad;
  ctx.strokeStyle = '#6366F1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 16);
  ctx.fill();
  ctx.stroke();

  // Left & Right gold-indigo vertical accent bars
  ctx.fillStyle = '#4C1D95';
  ctx.beginPath();
  ctx.roundRect(x, y + 10, 7, h - 20, [0, 6, 6, 0]);
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(x + w - 7, y + 10, 7, h - 20, [6, 0, 0, 6]);
  ctx.fill();

  const isSingleSchool =
    schoolLabel && !schoolLabel.startsWith('সকল ') && schoolLabel.trim().length > 0;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#4338CA';
  ctx.font = `700 13px ${FONT_FAMILY}`;
  ctx.fillText(isSingleSchool ? 'গীতা স্কুলের নাম' : 'প্রতিষ্ঠানের আওতা', cx, y + 24);

  // Auto-fit large bold school name so long names remain legible without truncation
  const maxTextW = w - 64;
  let fontSize = 38;
  ctx.font = `800 ${fontSize}px ${FONT_FAMILY}`;
  while (fontSize > 22 && ctx.measureText(schoolLabel).width > maxTextW) {
    fontSize -= 2;
    ctx.font = `800 ${fontSize}px ${FONT_FAMILY}`;
  }
  ctx.fillStyle = '#0F172A';
  drawTruncatedText(ctx, schoolLabel, cx, y + 63, maxTextW);

  ctx.fillStyle = '#475569';
  ctx.font = `600 14.5px ${FONT_FAMILY}`;
  drawTruncatedText(ctx, unionLabel, cx, y + 86, maxTextW);

  return y + h;
}

function isSingleSchoolReport(schoolLabel: string): boolean {
  return Boolean(schoolLabel && schoolLabel.trim().length > 0 && !schoolLabel.startsWith('সকল '));
}

function drawSignatures(ctx: CanvasRenderingContext2D, y: number, isSingleSchool: boolean): void {
  const leftCx = 240;
  const midCx = A4_W / 2;
  const rightCx = A4_W - 240;
  const half = 165;
  const maxLabelW = half * 2 + 12;

  ctx.strokeStyle = '#64748B';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(leftCx - half, y);
  ctx.lineTo(leftCx + half, y);
  ctx.moveTo(midCx - half, y);
  ctx.lineTo(midCx + half, y);
  ctx.moveTo(rightCx - half, y);
  ctx.lineTo(rightCx + half, y);
  ctx.stroke();

  const labels = isSingleSchool
    ? ['গীতা প্রশিক্ষক', 'সভাপতি', 'সাধারণ সম্পাদক']
    : ['গীতা বিদ্যাপীঠ পরিচালনা বিষয়ক সম্পাদক', 'সভাপতি', 'সাধারণ সম্পাদক'];

  ctx.fillStyle = '#1E293B';
  ctx.textAlign = 'center';

  const drawLabel = (text: string, cx: number) => {
    let fontSize = 16;
    ctx.font = `600 ${fontSize}px ${FONT_FAMILY}`;
    while (fontSize > 12.5 && ctx.measureText(text).width > maxLabelW) {
      fontSize -= 0.5;
      ctx.font = `600 ${fontSize}px ${FONT_FAMILY}`;
    }
    ctx.fillText(text, cx, y + 26);
  };

  drawLabel(labels[0], leftCx);
  drawLabel(labels[1], midCx);
  drawLabel(labels[2], rightCx);
}

function drawFooterBar(
  ctx: CanvasRenderingContext2D,
  pageIndex: number,
  totalPages: number,
  dateKey: string
): void {
  const lineY = A4_H - 68;
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(56, lineY);
  ctx.lineTo(A4_W - 56, lineY);
  ctx.stroke();

  ctx.fillStyle = '#64748B';
  ctx.font = `500 13px ${FONT_FAMILY}`;
  ctx.textAlign = 'left';
  ctx.fillText(
    `বাগীশিক অ্যাটেনডেন্স রিপোর্ট  ·  তারিখ: ${formatBengaliFullDate(dateKey).full} (${dateKey})`,
    56,
    lineY + 26
  );

  ctx.textAlign = 'right';
  ctx.fillText(
    `পৃষ্ঠা ${toBengaliNum(pageIndex + 1)} / ${toBengaliNum(totalPages)}`,
    A4_W - 56,
    lineY + 26
  );
}

export async function buildDailyFullAttendancePdfPages(
  input: DailyAttendancePdfInput
): Promise<string[]> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    await document.fonts.ready;
  }
  const logoImg = await loadSameOriginLogo();

  const marginX = 56;
  const tableW = A4_W - marginX * 2;
  const rowH = 44;
  const tableHeaderH = 46;

  // Compute pagination chunks (accounting for prominent School Name banner on Page 1)
  const p1TableTop = 446;
  const p1UsableBottom = A4_H - 180; // reserve space for signatures + footer if single page
  const p1MaxRowsIfSingle = Math.floor((p1UsableBottom - p1TableTop - tableHeaderH) / rowH);
  const p1MaxRowsIfMulti = Math.floor((A4_H - 92 - p1TableTop - tableHeaderH) / rowH);

  const pNextTableTop = 170;
  const pNextMaxRowsIfLast = Math.floor((A4_H - 180 - pNextTableTop - tableHeaderH) / rowH);
  const pNextMaxRowsIfMid = Math.floor((A4_H - 92 - pNextTableTop - tableHeaderH) / rowH);

  const chunks: DailyAttendancePdfRow[][] = [];
  if (input.rows.length <= p1MaxRowsIfSingle) {
    chunks.push(input.rows);
  } else {
    let idx = 0;
    const firstTake = Math.min(p1MaxRowsIfMulti, input.rows.length - 1);
    chunks.push(input.rows.slice(0, firstTake));
    idx = firstTake;
    while (idx < input.rows.length) {
      const remaining = input.rows.length - idx;
      if (remaining <= pNextMaxRowsIfLast) {
        chunks.push(input.rows.slice(idx));
        break;
      }
      const take = Math.min(pNextMaxRowsIfMid, remaining - 1);
      chunks.push(input.rows.slice(idx, idx + Math.max(1, take)));
      idx += Math.max(1, take);
    }
  }

  const totalPages = chunks.length;
  const colWidths = {
    serial: 58,
    name: 318,
    school: 274,
    phone: 162,
    status: 136,
    remarks: tableW - (58 + 318 + 274 + 162 + 136),
  };

  const pages: string[] = [];

  chunks.forEach((rows, pageIdx) => {
    const canvas = document.createElement('canvas');
    canvas.width = A4_W;
    canvas.height = A4_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');

    drawPageFrame(ctx);
    const isFirst = pageIdx === 0;
    const isLast = pageIdx === totalPages - 1;

    const afterHeaderY = drawHeaderBanner(
      ctx,
      logoImg,
      input,
      'দৈনিক শিক্ষার্থী উপস্থিতি রিপোর্ট (সম্পূর্ণ তালিকা)',
      !isFirst
    );

    let tableY = pNextTableTop;

    if (isFirst) {
      // Prominent School Name Banner on Page 1
      const afterSchoolY = drawSchoolTitleBanner(
        ctx,
        input.schoolLabel,
        input.unionLabel,
        marginX,
        tableW,
        afterHeaderY + 18
      );

      // Summary KPI Strip on Page 1
      const stripY = afterSchoolY + 18;
      const stripH = 84;
      const kpis = [
        {
          label: 'মোট শিক্ষার্থী',
          value: toBengaliNum(input.summary.total),
          unit: 'জন',
          bg: '#EEF2FF',
          border: '#C7D2FE',
          fg: '#4338CA',
        },
        {
          label: 'উপস্থিত (Present)',
          value: toBengaliNum(input.summary.present),
          unit: 'জন',
          bg: '#ECFDF5',
          border: '#A7F3D0',
          fg: '#047857',
        },
        {
          label: 'অনুপস্থিত (Absent)',
          value: toBengaliNum(input.summary.absent),
          unit: 'জন',
          bg: '#FFF1F2',
          border: '#FECDD3',
          fg: '#BE123C',
        },
        {
          label: 'দেরি (Late)',
          value: toBengaliNum(input.summary.late),
          unit: 'জন',
          bg: '#FFFBEB',
          border: '#FDE68A',
          fg: '#B45309',
        },
        {
          label: 'ছুটি (Leave)',
          value: toBengaliNum(input.summary.leave),
          unit: 'জন',
          bg: '#F0F9FF',
          border: '#BAE6FD',
          fg: '#0369A1',
        },
        {
          label: 'উপস্থিতির হার',
          value: `${toBengaliNum(input.summary.ratePct)}%`,
          unit: '',
          bg: '#F8FAFC',
          border: '#CBD5E1',
          fg: '#0F172A',
        },
      ];
      const gap = 12;
      const cardW = (tableW - gap * (kpis.length - 1)) / kpis.length;
      kpis.forEach((k, i) => {
        const kx = marginX + i * (cardW + gap);
        ctx.fillStyle = k.bg;
        ctx.strokeStyle = k.border;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(kx, stripY, cardW, stripH, 12);
        ctx.fill();
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.fillStyle = '#475569';
        ctx.font = `600 12.5px ${FONT_FAMILY}`;
        ctx.fillText(k.label, kx + cardW / 2, stripY + 26);

        ctx.fillStyle = k.fg;
        ctx.font = `800 25px ${FONT_FAMILY}`;
        ctx.fillText(k.unit ? `${k.value} ${k.unit}` : k.value, kx + cardW / 2, stripY + 63);
      });

      tableY = stripY + stripH + 18;
    }

    // Table Header
    ctx.fillStyle = '#1E293B';
    ctx.beginPath();
    ctx.roundRect(marginX, tableY, tableW, tableHeaderH, [10, 10, 0, 0]);
    ctx.fill();

    let hx = marginX;
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 14px ${FONT_FAMILY}`;
    ctx.textAlign = 'center';
    ctx.fillText('ক্রম', hx + colWidths.serial / 2, tableY + 29);
    hx += colWidths.serial;

    ctx.textAlign = 'left';
    ctx.fillText('শিক্ষার্থীর নাম ও শ্রেণি', hx + 12, tableY + 29);
    hx += colWidths.name;

    ctx.fillText('গীতা স্কুল ও ইউনিয়ন', hx + 12, tableY + 29);
    hx += colWidths.school;

    ctx.textAlign = 'center';
    ctx.fillText('মোবাইল', hx + colWidths.phone / 2, tableY + 29);
    hx += colWidths.phone;

    ctx.fillText('অবস্থা', hx + colWidths.status / 2, tableY + 29);
    hx += colWidths.status;

    ctx.textAlign = 'left';
    ctx.fillText('মন্তব্য', hx + 10, tableY + 29);

    // Table Body
    const bodyTop = tableY + tableHeaderH;
    if (rows.length === 0) {
      const emptyH = 120;
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(marginX, bodyTop, tableW, emptyH);
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1;
      ctx.strokeRect(marginX, tableY, tableW, tableHeaderH + emptyH);

      ctx.fillStyle = '#64748B';
      ctx.textAlign = 'center';
      ctx.font = `600 18px ${FONT_FAMILY}`;
      ctx.fillText(
        'নির্বাচিত ফিল্টারে কোনো শিক্ষার্থী পাওয়া যায়নি।',
        A4_W / 2,
        bodyTop + 66
      );
    } else {
      rows.forEach((row, rIdx) => {
        const ry = bodyTop + rIdx * rowH;
        ctx.fillStyle = rIdx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
        ctx.fillRect(marginX, ry, tableW, rowH);

        // Row bottom line
        ctx.strokeStyle = '#E2E8F0';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(marginX, ry + rowH);
        ctx.lineTo(marginX + tableW, ry + rowH);
        ctx.stroke();

        let cx = marginX;

        // Serial
        ctx.fillStyle = '#475569';
        ctx.textAlign = 'center';
        ctx.font = `600 14px ${FONT_FAMILY}`;
        ctx.fillText(toBengaliNum(row.serial), cx + colWidths.serial / 2, ry + 27);
        cx += colWidths.serial;

        // Name + Class
        ctx.textAlign = 'left';
        ctx.fillStyle = '#0F172A';
        ctx.font = `700 14.5px ${FONT_FAMILY}`;
        drawTruncatedText(ctx, row.studentName, cx + 12, ry + 20, colWidths.name - 20);
        ctx.fillStyle = '#64748B';
        ctx.font = `500 11.5px ${FONT_FAMILY}`;
        drawTruncatedText(ctx, row.className || 'শ্রেণি উল্লেখ নেই', cx + 12, ry + 36, colWidths.name - 20);
        cx += colWidths.name;

        // School + Union
        ctx.fillStyle = '#1E293B';
        ctx.font = `600 13px ${FONT_FAMILY}`;
        drawTruncatedText(ctx, row.schoolName, cx + 12, ry + 20, colWidths.school - 20);
        ctx.fillStyle = '#64748B';
        ctx.font = `400 11px ${FONT_FAMILY}`;
        drawTruncatedText(ctx, row.unionName, cx + 12, ry + 36, colWidths.school - 20);
        cx += colWidths.school;

        // Phone
        ctx.textAlign = 'center';
        ctx.fillStyle = '#334155';
        ctx.font = `500 12.5px "JetBrains Mono", ${FONT_FAMILY}`;
        drawTruncatedText(ctx, row.guardianPhone || '—', cx + colWidths.phone / 2, ry + 27, colWidths.phone - 12);
        cx += colWidths.phone;

        // Status Pill
        const meta = PDF_STATUS_META[row.status];
        const pillW = colWidths.status - 26;
        const pillH = 26;
        const pillX = cx + 13;
        const pillY = ry + (rowH - pillH) / 2;
        ctx.fillStyle = meta.bg;
        ctx.strokeStyle = meta.border;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(pillX, pillY, pillW, pillH, 8);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = meta.fg;
        ctx.textAlign = 'center';
        ctx.font = `700 12.5px ${FONT_FAMILY}`;
        ctx.fillText(meta.label, pillX + pillW / 2, pillY + 18);
        cx += colWidths.status;

        // Remarks / teacher
        ctx.textAlign = 'left';
        ctx.fillStyle = '#475569';
        ctx.font = `400 11.5px ${FONT_FAMILY}`;
        const note = row.remarks?.trim() || (row.teacherName ? `শিক্ষক: ${row.teacherName}` : '—');
        drawTruncatedText(ctx, note, cx + 10, ry + 27, colWidths.remarks - 16);
      });

      const bodyH = rows.length * rowH;
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 1.3;
      ctx.strokeRect(marginX, tableY, tableW, tableHeaderH + bodyH);
    }

    if (isLast) {
      drawSignatures(ctx, A4_H - 134, isSingleSchoolReport(input.schoolLabel));
    }

    drawFooterBar(ctx, pageIdx, totalPages, input.dateKey);
    pages.push(canvas.toDataURL('image/png'));
  });

  return pages;
}

export async function buildDailySummaryAttendancePdfPages(
  input: DailyAttendancePdfInput
): Promise<string[]> {
  if (typeof document !== 'undefined' && 'fonts' in document) {
    await document.fonts.ready;
  }
  const logoImg = await loadSameOriginLogo();

  const canvas = document.createElement('canvas');
  canvas.width = A4_W;
  canvas.height = A4_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  drawPageFrame(ctx);
  const afterHeaderY = drawHeaderBanner(
    ctx,
    logoImg,
    input,
    'দৈনিক উপস্থিতির সারসংক্ষেপ প্রতিবেদন',
    false
  );

  const marginX = 68;
  const contentW = A4_W - marginX * 2;
  const { total, present, absent, late, leave, unmarked, marked, ratePct } = input.summary;
  const denom = Math.max(1, total);

  // Prominent School Name Banner directly under header
  const afterSchoolY = drawSchoolTitleBanner(
    ctx,
    input.schoolLabel,
    input.unionLabel,
    marginX,
    contentW,
    afterHeaderY + 18
  );

  // Subtle decorative background badge panel
  const heroY = afterSchoolY + 24;
  const heroH = 266;
  ctx.fillStyle = '#F8FAFC';
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(marginX, heroY, contentW, heroH, 22);
  ctx.fill();
  ctx.stroke();

  // Left: Donut Ring Chart
  const donutCx = marginX + 185;
  const donutCy = heroY + heroH / 2;
  const donutR = 92;
  const donutStroke = 23;

  // Base track
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = donutStroke;
  ctx.beginPath();
  ctx.arc(donutCx, donutCy, donutR, 0, Math.PI * 2);
  ctx.stroke();

  const segments = [
    { value: present, color: '#10B981' },
    { value: late, color: '#F59E0B' },
    { value: leave, color: '#0EA5E9' },
    { value: absent, color: '#F43F5E' },
    { value: unmarked, color: '#CBD5E1' },
  ];
  let startAngle = -Math.PI / 2;
  for (const seg of segments) {
    if (seg.value <= 0) continue;
    const sweep = (seg.value / denom) * Math.PI * 2;
    ctx.strokeStyle = seg.color;
    ctx.lineWidth = donutStroke;
    ctx.beginPath();
    ctx.arc(donutCx, donutCy, donutR, startAngle, startAngle + sweep);
    ctx.stroke();
    startAngle += sweep;
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = '#0F172A';
  ctx.font = `800 42px ${FONT_FAMILY}`;
  ctx.fillText(`${toBengaliNum(ratePct)}%`, donutCx, donutCy + 8);
  ctx.fillStyle = '#64748B';
  ctx.font = `600 15px ${FONT_FAMILY}`;
  ctx.fillText('উপস্থিতির হার', donutCx, donutCy + 35);

  // Right: Highlight Summary Details inside Hero Card
  const infoX = marginX + 345;
  const infoW = contentW - 385;
  ctx.textAlign = 'left';

  ctx.fillStyle = '#4C1D95';
  ctx.font = `700 15px ${FONT_FAMILY}`;
  ctx.fillText('আজকের উপস্থিতির সামগ্রিক চিত্র', infoX, heroY + 52);

  ctx.fillStyle = '#0F172A';
  ctx.font = `800 32px ${FONT_FAMILY}`;
  ctx.fillText(
    formatBengaliFullDate(input.dateKey).full,
    infoX,
    heroY + 96
  );
  ctx.fillStyle = '#475569';
  ctx.font = `500 16.5px ${FONT_FAMILY}`;
  drawTruncatedText(
    ctx,
    `${formatBengaliFullDate(input.dateKey).weekday}  ·  ${input.unionLabel}`,
    infoX,
    heroY + 128,
    infoW
  );
  ctx.fillStyle = '#1E293B';
  ctx.font = `700 19px ${FONT_FAMILY}`;
  drawTruncatedText(ctx, `স্কুল: ${input.schoolLabel}`, infoX, heroY + 162, infoW);

  // Pill inside hero
  ctx.fillStyle = marked > 0 ? '#DCFCE7' : '#FEF3C7';
  ctx.strokeStyle = marked > 0 ? '#86EFAC' : '#FCD34D';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(infoX, heroY + 188, Math.min(390, infoW), 44, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = marked > 0 ? '#166534' : '#92400E';
  ctx.font = `700 15px ${FONT_FAMILY}`;
  const statusLine =
    marked > 0
      ? `মোট ${toBengaliNum(total)} জনের মধ্যে ${toBengaliNum(marked)} জনের হাজিরা সম্পন্ন`
      : 'এই তারিখে এখনো কোনো হাজিরা এন্ট্রি হয়নি';
  drawTruncatedText(ctx, statusLine, infoX + 18, heroY + 216, Math.min(354, infoW - 36));

  // Main 2x2 Executive KPI Cards
  const gridY = heroY + heroH + 26;
  const gridGap = 20;
  const cardW = (contentW - gridGap) / 2;
  const cardH = 182;

  const pctOfTotal = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

  const bigCards = [
    {
      title: 'মোট শিক্ষার্থী',
      subtitle: 'Total Students',
      value: total,
      accent: '#4F46E5',
      bg: '#EEF2FF',
      border: '#C7D2FE',
      note: 'নির্বাচিত ইউনিয়ন ও স্কুলের মোট নিবন্ধিত শিক্ষার্থী',
    },
    {
      title: 'উপস্থিত',
      subtitle: 'Present',
      value: present,
      accent: '#059669',
      bg: '#ECFDF5',
      border: '#A7F3D0',
      note: `মোট শিক্ষার্থীর ${toBengaliNum(pctOfTotal(present))}% জন উপস্থিত ছিলেন`,
    },
    {
      title: 'উপস্থিত নেই (অনুপস্থিত)',
      subtitle: 'Absent',
      value: absent,
      accent: '#E11D48',
      bg: '#FFF1F2',
      border: '#FECDD3',
      note: `মোট শিক্ষার্থীর ${toBengaliNum(pctOfTotal(absent))}% জন অনুপস্থিত ছিলেন`,
    },
    {
      title: 'ছুটিতে আছেন',
      subtitle: 'On Leave',
      value: leave,
      accent: '#0284C7',
      bg: '#F0F9FF',
      border: '#BAE6FD',
      note: `মোট শিক্ষার্থীর ${toBengaliNum(pctOfTotal(leave))}% জন অনুমোদিত ছুটিতে ছিলেন`,
    },
  ];

  bigCards.forEach((c, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = marginX + col * (cardW + gridGap);
    const y = gridY + row * (cardH + gridGap);

    ctx.fillStyle = c.bg;
    ctx.strokeStyle = c.border;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, cardW, cardH, 20);
    ctx.fill();
    ctx.stroke();

    // Top accent bar
    ctx.fillStyle = c.accent;
    ctx.beginPath();
    ctx.roundRect(x + 26, y, 108, 8, [0, 0, 8, 8]);
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#0F172A';
    ctx.font = `700 21px ${FONT_FAMILY}`;
    ctx.fillText(c.title, x + 28, y + 48);

    ctx.fillStyle = '#64748B';
    ctx.font = `600 13px "Plus Jakarta Sans", ${FONT_FAMILY}`;
    ctx.fillText(c.subtitle, x + 28, y + 70);

    ctx.fillStyle = c.accent;
    ctx.font = `800 52px ${FONT_FAMILY}`;
    ctx.fillText(`${toBengaliNum(c.value)} জন`, x + 28, y + 130);

    ctx.fillStyle = '#475569';
    ctx.font = `500 14px ${FONT_FAMILY}`;
    drawTruncatedText(ctx, c.note, x + 28, y + 160, cardW - 56);
  });

  // Secondary Row: Late + Unmarked (so every count reconciles clearly)
  const subRowY = gridY + cardH * 2 + gridGap + 20;
  const subCardH = 96;
  const subCards = [
    {
      label: 'দেরি করে উপস্থিত (Late)',
      value: late,
      color: '#B45309',
      bg: '#FFFBEB',
      border: '#FDE68A',
      extra: `${toBengaliNum(pctOfTotal(late))}%`,
    },
    {
      label: 'হাজিরা এখনো বাকি (Unmarked)',
      value: unmarked,
      color: '#475569',
      bg: '#F8FAFC',
      border: '#CBD5E1',
      extra: `${toBengaliNum(pctOfTotal(unmarked))}%`,
    },
  ];
  subCards.forEach((sc, idx) => {
    const x = marginX + idx * (cardW + gridGap);
    ctx.fillStyle = sc.bg;
    ctx.strokeStyle = sc.border;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(x, subRowY, cardW, subCardH, 16);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#334155';
    ctx.font = `700 17px ${FONT_FAMILY}`;
    ctx.fillText(sc.label, x + 26, subRowY + 40);

    ctx.fillStyle = '#64748B';
    ctx.font = `500 14px ${FONT_FAMILY}`;
    ctx.fillText(`মোটের ${sc.extra}`, x + 26, subRowY + 68);

    ctx.textAlign = 'right';
    ctx.fillStyle = sc.color;
    ctx.font = `800 32px ${FONT_FAMILY}`;
    ctx.fillText(`${toBengaliNum(sc.value)} জন`, x + cardW - 26, subRowY + 62);
  });

  // Stacked Horizontal Distribution Bar
  const barCardY = subRowY + subCardH + 24;
  const barCardH = 176;
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(marginX, barCardY, contentW, barCardH, 20);
  ctx.fill();
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#0F172A';
  ctx.font = `700 19px ${FONT_FAMILY}`;
  ctx.fillText('উপস্থিতির অনুপাত বিশ্লেষণ', marginX + 30, barCardY + 38);

  const barX = marginX + 30;
  const barY = barCardY + 58;
  const barW = contentW - 60;
  const barH = 36;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(barX, barY, barW, barH, 12);
  ctx.clip();
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(barX, barY, barW, barH);

  let curX = barX;
  const barParts = [
    { label: 'উপস্থিত', value: present, color: '#10B981' },
    { label: 'দেরি', value: late, color: '#F59E0B' },
    { label: 'ছুটি', value: leave, color: '#0EA5E9' },
    { label: 'অনুপস্থিত', value: absent, color: '#F43F5E' },
    { label: 'বাকি', value: unmarked, color: '#94A3B8' },
  ];
  barParts.forEach((bp) => {
    if (bp.value <= 0 || total <= 0) return;
    const sw = (bp.value / total) * barW;
    ctx.fillStyle = bp.color;
    ctx.fillRect(curX, barY, sw + 0.5, barH);
    curX += sw;
  });
  ctx.restore();

  // Legend items inside bar card
  const lgY = barY + 68;
  const lgGap = barW / barParts.length;
  barParts.forEach((bp, i) => {
    const lx = barX + i * lgGap;
    ctx.fillStyle = bp.color;
    ctx.beginPath();
    ctx.roundRect(lx, lgY - 12, 16, 16, 4);
    ctx.fill();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#1E293B';
    ctx.font = `700 14.5px ${FONT_FAMILY}`;
    ctx.fillText(
      `${bp.label}: ${toBengaliNum(bp.value)}`,
      lx + 24,
      lgY + 1
    );
    ctx.fillStyle = '#64748B';
    ctx.font = `500 12.5px ${FONT_FAMILY}`;
    ctx.fillText(`(${toBengaliNum(pctOfTotal(bp.value))}%)`, lx + 24, lgY + 21);
  });

  // Reconciliation equation bar
  const eqY = barCardY + barCardH + 20;
  ctx.fillStyle = '#F1F5F9';
  ctx.beginPath();
  ctx.roundRect(marginX, eqY, contentW, 52, 12);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#334155';
  ctx.font = `600 15px ${FONT_FAMILY}`;
  ctx.fillText(
    `মোট হিসাব: উপস্থিত (${toBengaliNum(present)}) + দেরি (${toBengaliNum(late)}) + ছুটি (${toBengaliNum(leave)}) + অনুপস্থিত (${toBengaliNum(absent)}) + বাকি (${toBengaliNum(unmarked)}) = ${toBengaliNum(total)} জন`,
    A4_W / 2,
    eqY + 32
  );

  // Signature block
  drawSignatures(ctx, A4_H - 148, isSingleSchoolReport(input.schoolLabel));
  drawFooterBar(ctx, 0, 1, input.dateKey);

  return [canvas.toDataURL('image/png')];
}

export function downloadDataUrlPagesAsPdf(pages: string[], filename: string): void {
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  pages.forEach((dataUrl, idx) => {
    if (idx > 0) pdf.addPage('a4', 'portrait');
    pdf.addImage(dataUrl, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
  });

  pdf.save(filename);
}
