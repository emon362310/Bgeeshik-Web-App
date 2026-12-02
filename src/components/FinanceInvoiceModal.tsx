import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Download, FileText, MapPin, Pencil, Phone, X } from 'lucide-react';
import { type UnionInfo, type UnionTransaction } from '../types/bagishik.ts';

interface FinanceInvoiceModalProps {
  open: boolean;
  onClose: () => void;
  union: UnionInfo;
  scopeTitle: string;
  transactions: UnionTransaction[];
  onToast: (type: 'success' | 'error', text: string) => void;
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBengaliDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

const BN_NUMS_0_TO_99: string[] = [
  'শূন্য', 'এক', 'দুই', 'তিন', 'চার', 'পাঁচ', 'ছয়', 'সাত', 'আট', 'নয়',
  'দশ', 'এগারো', 'বারো', 'তেরো', 'চৌদ্দ', 'পনেরো', 'ষোল', 'সতেরো', 'আঠারো', 'উনিশ',
  'বিশ', 'একুশ', 'বাইশ', 'তেইশ', 'চব্বিশ', 'পঁচিশ', 'ছাব্বিশ', 'সাতাশ', 'আটাশ', 'ঊনত্রিশ',
  'ত্রিশ', 'একত্রিশ', 'বত্রিশ', 'তেত্রিশ', 'চৌত্রিশ', 'পঁয়ত্রিশ', 'ছত্রিশ', 'সাঁইত্রিশ', 'আটত্রিশ', 'ঊনচল্লিশ',
  'চল্লিশ', 'একচল্লিশ', 'বিয়াল্লিশ', 'তেতাল্লিশ', 'চুয়াল্লিশ', 'পঁয়তাল্লিশ', 'ছেচল্লিশ', 'সাতচল্লিশ', 'আটচল্লিশ', 'ঊনপঞ্চাশ',
  'পঞ্চাশ', 'একান্ন', 'বাহান্ন', 'তিপ্পান্ন', 'চুয়ান্ন', 'পঞ্চান্ন', 'ছাপ্পান্ন', 'সাতান্ন', 'আটান্ন', 'ঊনষাট',
  'ষাট', 'একষট্টি', 'বাষট্টি', 'তেষট্টি', 'চৌষট্টি', 'পঁয়ষট্টি', 'ছেষট্টি', 'সাতষট্টি', 'আটষট্টি', 'ঊনসত্তর',
  'সত্তর', 'একাত্তর', 'বাহাত্তর', 'তিয়াত্তর', 'চুয়াত্তর', 'পঁচাত্তর', 'ছিয়াত্তর', 'সাতাত্তর', 'আটাত্তর', 'ঊনআশি',
  'আশি', 'একাশি', 'বিরাশি', 'তিরাশি', 'চুরাশি', 'পঁচাশি', 'ছিয়াশি', 'সাতাশি', 'আটাশি', 'ঊননব্বই',
  'নব্বই', 'একানব্বই', 'বিরানব্বই', 'তিরানব্বই', 'চুরানব্বই', 'পঁচানব্বই', 'ছিয়ানব্বই', 'সাতানব্বই', 'আটানব্বই', 'নিরানব্বই',
];

function convertChunkBelow1000(n: number): string {
  const parts: string[] = [];
  const hundreds = Math.floor(n / 100);
  const rem = n % 100;
  if (hundreds > 0) {
    parts.push(`${BN_NUMS_0_TO_99[hundreds]} শত`);
  }
  if (rem > 0) {
    parts.push(BN_NUMS_0_TO_99[rem]);
  }
  return parts.join(' ');
}

export function numberToBengaliWords(rawAmount: number): string {
  const num = Math.round(Math.abs(Number(rawAmount) || 0));
  if (num === 0) return 'শূন্য টাকা মাত্র ।';

  const parts: string[] = [];
  const crore = Math.floor(num / 10000000);
  const lakh = Math.floor((num % 10000000) / 100000);
  const thousand = Math.floor((num % 100000) / 1000);
  const rest = num % 1000;

  if (crore > 0) {
    parts.push(`${crore < 100 ? BN_NUMS_0_TO_99[crore] : convertChunkBelow1000(crore)} কোটি`);
  }
  if (lakh > 0) {
    parts.push(`${BN_NUMS_0_TO_99[lakh]} লক্ষ`);
  }
  if (thousand > 0) {
    parts.push(`${BN_NUMS_0_TO_99[thousand]} হাজার`);
  }
  if (rest > 0) {
    parts.push(convertChunkBelow1000(rest));
  }

  return `${parts.join(' ')} টাকা মাত্র ।`;
}

function formatMoneyAmount(val: number): string {
  return Number(val || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function deriveUnionAddress(unionName: string): string {
  const cleaned = unionName
    .replace(/^বাগীশিক\s+/u, '')
    .replace(/\s+ইউনিয়ন$/u, '')
    .trim();
  return cleaned ? `${cleaned}, হাটহাজারী, চট্টগ্রাম` : 'হাটহাজারী, চট্টগ্রাম';
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const scale = Math.max(w / img.width, h / img.height);
  const dw = img.width * scale;
  const dh = img.height * scale;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return ['-'];
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export const FinanceInvoiceModal: React.FC<FinanceInvoiceModalProps> = ({
  open,
  onClose,
  union,
  scopeTitle,
  transactions,
  onToast,
}) => {
  const todayFormatted = useMemo(() => {
    const d = new Date();
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${dd}-${mm}-${yyyy}`;
  }, []);

  const defaultInvoiceNo = useMemo(() => {
    const d = new Date();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `BU-${d.getFullYear()}-${mm}${dd}`;
  }, []);

  const [invoiceNo, setInvoiceNo] = useState(defaultInvoiceNo);
  const [invoiceDate, setInvoiceDate] = useState(todayFormatted);
  const [unionAddress, setUnionAddress] = useState(() => deriveUnionAddress(union.name));
  const [unionPhone, setUnionPhone] = useState(
    union.contactEmergency || union.contactWhatsapp || '+880 1800 000000'
  );
  const [recipientName, setRecipientName] = useState('');
  const [recipientAddress, setRecipientAddress] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [noteText, setNoteText] = useState('আপনার সহযোগিতার জন্য ধন্যবাদ ।');
  const [showCustomize, setShowCustomize] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (open) {
      setUnionAddress(deriveUnionAddress(union.name));
      setUnionPhone(union.contactEmergency || union.contactWhatsapp || '+880 1800 000000');
      setInvoiceNo(defaultInvoiceNo);
      setInvoiceDate(todayFormatted);
    }
  }, [open, union.name, union.contactEmergency, union.contactWhatsapp, defaultInvoiceNo, todayFormatted]);

  // Sort chronological or keep intuitive order (incomes first, then expenses, or by date)
  const orderedRows = useMemo(() => {
    const incomes = transactions.filter((t) => t.txType === 'income');
    const expenses = transactions.filter((t) => t.txType === 'expense');
    return [...incomes, ...expenses];
  }, [transactions]);

  const totalIncome = useMemo(
    () => orderedRows.filter((t) => t.txType === 'income').reduce((s, t) => s + Number(t.amount || 0), 0),
    [orderedRows]
  );
  const totalExpense = useMemo(
    () => orderedRows.filter((t) => t.txType === 'expense').reduce((s, t) => s + Number(t.amount || 0), 0),
    [orderedRows]
  );
  const netBalance = totalIncome - totalExpense;
  const inWordsText = useMemo(() => {
    const words = numberToBengaliWords(netBalance);
    return netBalance < 0 ? `ঘাটতি ${words}` : words;
  }, [netBalance]);

  const handleDownloadInvoice = async () => {
    setDownloading(true);
    try {
      if (typeof document !== 'undefined' && document.fonts?.ready) {
        await document.fonts.ready;
      }

      const W = 1240;
      const rowHeight = 58;
      const visibleRowCount = Math.max(5, orderedRows.length);
      const extraRowsHeight = Math.max(0, visibleRowCount - 6) * rowHeight;
      const H = 1754 + extraRowsHeight;

      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      // Paper background
      ctx.fillStyle = '#F8FBFF';
      ctx.fillRect(0, 0, W, H);

      // Subtle paper corner gradient
      const bgGrad = ctx.createLinearGradient(0, 0, W, H);
      bgGrad.addColorStop(0, '#FFFFFF');
      bgGrad.addColorStop(0.5, '#F8FBFF');
      bgGrad.addColorStop(1, '#EFF6FE');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      // ================= TOP CURVED ROYAL BLUE + GOLD BANNER =================
      // Gold accent ribbon beneath top wave
      ctx.save();
      const topGoldGrad = ctx.createLinearGradient(0, 0, W, 0);
      topGoldGrad.addColorStop(0, '#E3B23C');
      topGoldGrad.addColorStop(0.5, '#F5CB5C');
      topGoldGrad.addColorStop(1, '#D19A1D');
      ctx.fillStyle = topGoldGrad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(W, 0);
      ctx.lineTo(W, 118);
      ctx.bezierCurveTo(W * 0.72, 138, W * 0.42, 48, 0, 74);
      ctx.closePath();
      ctx.fill();

      // Main Royal Blue wave
      const topBlueGrad = ctx.createLinearGradient(0, 0, W, 120);
      topBlueGrad.addColorStop(0, '#093878');
      topBlueGrad.addColorStop(0.55, '#0F52A8');
      topBlueGrad.addColorStop(1, '#0A3D82');
      ctx.fillStyle = topBlueGrad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(W, 0);
      ctx.lineTo(W, 102);
      ctx.bezierCurveTo(W * 0.68, 124, W * 0.36, 26, 0, 56);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Top-right Motto
      ctx.save();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '600 26px "Noto Sans Bengali", sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('সেবা  •  সংহতি  •  উন্নয়ন', W - 46, 52);
      ctx.restore();

      // ================= UNION LOGO + HEADER DETAILS =================
      const logoImg = await loadImage(union.logoUrl);
      const logoCx = 148;
      const logoCy = 205;
      const logoR = 92;

      ctx.save();
      ctx.shadowColor = 'rgba(10, 56, 117, 0.18)';
      ctx.shadowBlur = 16;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(logoCx, logoCy, logoR + 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.arc(logoCx, logoCy, logoR, 0, Math.PI * 2);
      ctx.clip();
      if (logoImg) {
        drawCoverImage(ctx, logoImg, logoCx - logoR, logoCy - logoR, logoR * 2, logoR * 2);
      } else {
        ctx.fillStyle = '#0B4694';
        ctx.fillRect(logoCx - logoR, logoCy - logoR, logoR * 2, logoR * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 34px "Noto Sans Bengali", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('বাগীশিক', logoCx, logoCy + 12);
      }
      ctx.restore();

      // Ring border around logo
      ctx.strokeStyle = '#0D4CA0';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(logoCx, logoCy, logoR + 2, 0, Math.PI * 2);
      ctx.stroke();

      // Union Name Title
      const headerCenterX = 720;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0A3570';
      ctx.font = '800 50px "Noto Sans Bengali", sans-serif';
      ctx.fillText(union.name, headerCenterX, 186, 860);

      // Address line
      ctx.fillStyle = '#1E293B';
      ctx.font = '600 28px "Noto Sans Bengali", sans-serif';
      ctx.fillText(`📍 ${unionAddress}`, headerCenterX, 236, 840);

      // Phone line
      ctx.font = '700 26px "Noto Sans Bengali", sans-serif';
      ctx.fillText(`📞 ${unionPhone}`, headerCenterX, 278, 840);

      // Decorative Horizontal Line + Diamonds
      const divY = 318;
      ctx.strokeStyle = '#2563A8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(56, divY);
      ctx.lineTo(W - 56, divY);
      ctx.stroke();

      const diamondColors = ['#D99B16', '#0A3570', '#1D6FD8', '#0A3570', '#D99B16'];
      diamondColors.forEach((col, i) => {
        const dx = W / 2 + (i - 2) * 26;
        const size = i === 2 ? 9 : 7;
        ctx.save();
        ctx.translate(dx, divY);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = col;
        ctx.fillRect(-size, -size, size * 2, size * 2);
        ctx.restore();
      });

      // ================= INVOICE RIBBON BADGE =================
      const ribY = 386;
      // Left & Right gold bars
      ctx.fillStyle = '#D99B16';
      ctx.beginPath();
      ctx.moveTo(58, ribY - 5);
      ctx.lineTo(392, ribY - 9);
      ctx.lineTo(392, ribY - 2);
      ctx.lineTo(58, ribY - 2);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(58, ribY + 5);
      ctx.lineTo(392, ribY + 9);
      ctx.lineTo(392, ribY + 2);
      ctx.lineTo(58, ribY + 2);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(W - 58, ribY - 5);
      ctx.lineTo(W - 392, ribY - 9);
      ctx.lineTo(W - 392, ribY - 2);
      ctx.lineTo(W - 58, ribY - 2);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(W - 58, ribY + 5);
      ctx.lineTo(W - 392, ribY + 9);
      ctx.lineTo(W - 392, ribY + 2);
      ctx.lineTo(W - 58, ribY + 2);
      ctx.closePath();
      ctx.fill();

      // Hexagon Navy Badge
      const bW = 420;
      const bH = 92;
      const bx = (W - bW) / 2;
      const by = ribY - bH / 2;
      ctx.save();
      ctx.fillStyle = '#092F66';
      ctx.strokeStyle = '#E0A82E';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(bx + 28, by);
      ctx.lineTo(bx + bW - 28, by);
      ctx.lineTo(bx + bW, by + bH / 2);
      ctx.lineTo(bx + bW - 28, by + bH);
      ctx.lineTo(bx + 28, by + bH);
      ctx.lineTo(bx, by + bH / 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 42px "Noto Sans Bengali", sans-serif';
      ctx.fillText('ইনভয়েস', W / 2, by + 48);
      ctx.fillStyle = '#E2EEFF';
      ctx.font = '600 22px "Noto Sans Bengali", sans-serif';
      ctx.fillText('———  (INVOICE)  ———', W / 2, by + 79);
      ctx.restore();

      // ================= TWO INFO BOXES =================
      const boxY = 468;
      const boxH = 152;
      // Left Info Box
      ctx.save();
      ctx.fillStyle = '#EBF3FD';
      ctx.strokeStyle = '#2B5C9E';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(56, boxY, 470, boxH, 16);
      ctx.fill();
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.fillStyle = '#0F172A';
      ctx.font = '600 24px "Noto Sans Bengali", sans-serif';
      ctx.fillText(`ইনভয়েস নং`, 82, boxY + 42);
      ctx.fillText(`:  ${invoiceNo}`, 215, boxY + 42);
      ctx.fillText(`তারিখ`, 82, boxY + 84);
      ctx.fillText(`:  ${invoiceDate}`, 215, boxY + 84);
      ctx.fillText(`খাত / বিষয়`, 82, boxY + 126);
      ctx.fillText(`:  ${scopeTitle}`, 215, boxY + 126, 290);
      ctx.restore();

      // Right Recipient Box
      const rBoxX = 680;
      const rBoxW = 504;
      ctx.save();
      ctx.fillStyle = '#EBF3FD';
      ctx.strokeStyle = '#2B5C9E';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(rBoxX, boxY, rBoxW, boxH, 16);
      ctx.fill();
      ctx.stroke();

      // Top-left angled tag "প্রাপকঃ"
      ctx.fillStyle = '#0B3B7B';
      ctx.beginPath();
      ctx.moveTo(rBoxX, boxY);
      ctx.lineTo(rBoxX + 165, boxY);
      ctx.lineTo(rBoxX + 190, boxY + 40);
      ctx.lineTo(rBoxX, boxY + 40);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 24px "Noto Sans Bengali", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('প্রাপকঃ', rBoxX + 22, boxY + 29);

      ctx.fillStyle = '#0F172A';
      ctx.font = '600 22px "Noto Sans Bengali", sans-serif';
      ctx.fillText(`নামঃ  ${recipientName || '____________________________________'}`, rBoxX + 20, boxY + 74, rBoxW - 40);
      ctx.fillText(`ঠিকানাঃ  ${recipientAddress || '__________________________________'}`, rBoxX + 20, boxY + 108, rBoxW - 40);
      ctx.fillText(`মোবাইলঃ  ${recipientPhone || '_________________________________'}`, rBoxX + 20, boxY + 140, rBoxW - 40);
      ctx.restore();

      // ================= FAINT WATERMARK LOGO BEHIND TABLE =================
      const tableX = 56;
      const tableW = W - 112; // 1128
      const tableY = 656;
      const headerH = 74;
      const tableRowsHeight = visibleRowCount * rowHeight;

      if (logoImg) {
        ctx.save();
        ctx.globalAlpha = 0.08;
        const wmSize = 360;
        const wmX = W / 2 - wmSize / 2;
        const wmY = tableY + headerH + Math.max(0, (tableRowsHeight - wmSize) / 2);
        ctx.drawImage(logoImg, wmX, wmY, wmSize, wmSize);
        ctx.restore();
      }

      // ================= LEDGER TABLE =================
      // Column widths sum to 1128
      const colWidths = [98, 430, 210, 210, 180];
      const colX: number[] = [tableX];
      for (let i = 0; i < colWidths.length; i++) {
        colX.push(colX[i] + colWidths[i]);
      }

      // Table Header
      ctx.save();
      ctx.fillStyle = '#0A3875';
      ctx.fillRect(tableX, tableY, tableW, headerH);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 24px "Noto Sans Bengali", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('ক্রমিক', colX[0] + colWidths[0] / 2, tableY + 32);
      ctx.fillText('নং', colX[0] + colWidths[0] / 2, tableY + 60);
      ctx.fillText('বিবরণ', colX[1] + colWidths[1] / 2, tableY + 46);
      ctx.fillText('আয় / ডেবিট (৳)', colX[2] + colWidths[2] / 2, tableY + 46);
      ctx.fillText('ব্যয় / ক্রেডিট (৳)', colX[3] + colWidths[3] / 2, tableY + 46);
      ctx.fillText('মন্তব্য', colX[4] + colWidths[4] / 2, tableY + 46);

      // Header vertical dividers
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1.5;
      for (let c = 1; c < colX.length - 1; c++) {
        ctx.beginPath();
        ctx.moveTo(colX[c], tableY);
        ctx.lineTo(colX[c], tableY + headerH);
        ctx.stroke();
      }
      ctx.restore();

      // Table Rows
      let curY = tableY + headerH;
      for (let r = 0; r < visibleRowCount; r++) {
        const tx = orderedRows[r];
        ctx.fillStyle = r % 2 === 0 ? 'rgba(255,255,255,0.72)' : 'rgba(235,244,254,0.68)';
        ctx.fillRect(tableX, curY, tableW, rowHeight);

        if (tx) {
          const isIncome = tx.txType === 'income';
          ctx.fillStyle = '#0F172A';
          ctx.font = '600 22px "Noto Sans Bengali", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(toBengaliDigits(r + 1), colX[0] + colWidths[0] / 2, curY + 37);

          ctx.textAlign = 'left';
          ctx.fillText(tx.sourceOrPurpose, colX[1] + 18, curY + 37, colWidths[1] - 32);

          ctx.textAlign = 'right';
          ctx.font = '600 22px "Noto Sans Bengali", monospace';
          ctx.fillStyle = isIncome ? '#065F46' : '#475569';
          ctx.fillText(
            isIncome ? formatMoneyAmount(tx.amount) : '-',
            colX[2] + colWidths[2] - 20,
            curY + 37
          );

          ctx.fillStyle = !isIncome ? '#991B1B' : '#475569';
          ctx.fillText(
            !isIncome ? formatMoneyAmount(tx.amount) : '-',
            colX[3] + colWidths[3] - 20,
            curY + 37
          );

          ctx.textAlign = 'center';
          ctx.fillStyle = '#334155';
          ctx.font = '500 20px "Noto Sans Bengali", sans-serif';
          ctx.fillText(tx.remarks || '-', colX[4] + colWidths[4] / 2, curY + 37, colWidths[4] - 18);
        }

        // Row bottom line
        ctx.strokeStyle = '#6B8DB5';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(tableX, curY + rowHeight);
        ctx.lineTo(tableX + tableW, curY + rowHeight);
        ctx.stroke();

        curY += rowHeight;
      }

      // Total Row (মোট হিসাব)
      const totalRowH = 60;
      ctx.fillStyle = '#D5E7FB';
      ctx.fillRect(tableX, curY, tableW, totalRowH);

      ctx.fillStyle = '#0A2F66';
      ctx.font = '700 24px "Noto Sans Bengali", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('মোট হিসাব', (colX[0] + colX[2]) / 2, curY + 39);

      ctx.textAlign = 'right';
      ctx.font = '700 23px "Noto Sans Bengali", monospace';
      ctx.fillText(formatMoneyAmount(totalIncome), colX[2] + colWidths[2] - 20, curY + 39);
      ctx.fillText(formatMoneyAmount(totalExpense), colX[3] + colWidths[3] - 20, curY + 39);

      curY += totalRowH;

      // Net Balance Row (নিট ব্যালেন্স)
      const netRowH = 64;
      const splitX = colX[3]; // span cols 0-2 navy, cols 3-4 gold
      ctx.fillStyle = '#0A3875';
      ctx.fillRect(tableX, curY, splitX - tableX, netRowH);
      ctx.fillStyle = '#F7D249';
      ctx.fillRect(splitX, curY, tableX + tableW - splitX, netRowH);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 26px "Noto Sans Bengali", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        netBalance >= 0 ? 'নিট ব্যালেন্স (উদ্বৃত্ত)' : 'নিট ব্যালেন্স (ঘাটতি)',
        (tableX + splitX) / 2,
        curY + 41
      );

      ctx.fillStyle = '#0A2F66';
      ctx.font = '800 28px "Noto Sans Bengali", monospace';
      ctx.fillText(
        `${netBalance < 0 ? '-' : ''}৳ ${formatMoneyAmount(Math.abs(netBalance))}`,
        (splitX + tableX + tableW) / 2,
        curY + 42
      );

      curY += netRowH;

      // Table outer & vertical column borders
      ctx.strokeStyle = '#1E4E8C';
      ctx.lineWidth = 2;
      ctx.strokeRect(tableX, tableY, tableW, curY - tableY);

      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#6B8DB5';
      // Col 1 divider stops before Total row
      ctx.beginPath();
      ctx.moveTo(colX[1], tableY + headerH);
      ctx.lineTo(colX[1], curY - netRowH - totalRowH);
      ctx.stroke();

      // Col 2, 3, 4 dividers
      [2, 3, 4].forEach((cIdx) => {
        ctx.beginPath();
        ctx.moveTo(colX[cIdx], tableY + headerH);
        ctx.lineTo(colX[cIdx], cIdx === 3 ? curY : curY - netRowH);
        ctx.stroke();
      });

      // Horizontal border between Total and Net Balance
      ctx.strokeStyle = '#1E4E8C';
      ctx.beginPath();
      ctx.moveTo(tableX, curY - netRowH);
      ctx.lineTo(tableX + tableW, curY - netRowH);
      ctx.stroke();

      // ================= IN WORDS STRIP (কথায়:) =================
      const wordsY = curY + 34;
      const wordsH = 60;
      ctx.save();
      ctx.fillStyle = '#FCF6DC';
      ctx.strokeStyle = '#2B5C9E';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(tableX, wordsY, tableW, wordsH, 12);
      ctx.fill();
      ctx.stroke();

      // Navy angled label
      ctx.fillStyle = '#0A3570';
      ctx.beginPath();
      ctx.roundRect(tableX, wordsY, 175, wordsH, [12, 0, 0, 12]);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(tableX + 170, wordsY);
      ctx.lineTo(tableX + 202, wordsY + wordsH / 2);
      ctx.lineTo(tableX + 170, wordsY + wordsH);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 25px "Noto Sans Bengali", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('কথায়:', tableX + 92, wordsY + 39);

      ctx.fillStyle = '#0F172A';
      ctx.font = 'italic 600 24px "Noto Sans Bengali", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(inWordsText, tableX + 224, wordsY + 39, tableW - 246);
      ctx.restore();

      // ================= NOTES / REMARKS BOX (বিবরণ / মন্তব্য:) =================
      const noteTagY = wordsY + wordsH + 34;
      const noteBoxY = noteTagY + 42;
      const noteBoxH = 92;

      ctx.save();
      ctx.fillStyle = '#0A3570';
      ctx.beginPath();
      ctx.moveTo(tableX, noteTagY + 8);
      ctx.quadraticCurveTo(tableX, noteTagY, tableX + 10, noteTagY);
      ctx.lineTo(tableX + 258, noteTagY);
      ctx.lineTo(tableX + 286, noteBoxY);
      ctx.lineTo(tableX, noteBoxY);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#F7D249';
      ctx.font = '700 22px "Noto Sans Bengali", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('✎  বিবরণ / মন্তব্য:', tableX + 18, noteTagY + 30);

      ctx.fillStyle = '#EBF3FD';
      ctx.strokeStyle = '#2B5C9E';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(tableX, noteBoxY, tableW, noteBoxH, [0, 14, 14, 14]);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#0F172A';
      ctx.font = '500 23px "Noto Sans Bengali", sans-serif';
      const noteLines = wrapCanvasText(ctx, noteText || 'আপনার সহযোগিতার জন্য ধন্যবাদ ।', tableW - 48);
      noteLines.slice(0, 2).forEach((ln, idx) => {
        ctx.fillText(ln, tableX + 24, noteBoxY + 38 + idx * 32);
      });
      ctx.restore();

      // ================= SIGNATURES ROW =================
      const sigY = H - 205;
      ctx.save();
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = 2;
      // Left signature line
      ctx.beginPath();
      ctx.moveTo(106, sigY);
      ctx.lineTo(386, sigY);
      ctx.stroke();

      // Right signature line
      ctx.beginPath();
      ctx.moveTo(W - 406, sigY);
      ctx.lineTo(W - 106, sigY);
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#0F172A';
      ctx.font = '700 22px "Noto Sans Bengali", sans-serif';
      ctx.fillText('প্রস্তুতকারক', 246, sigY + 34);
      ctx.fillText('সভাপতি / সাধারণ সম্পাদক', W - 256, sigY + 34);

      ctx.font = '600 19px "Noto Sans Bengali", sans-serif';
      ctx.fillStyle = '#1E293B';
      ctx.fillText(union.name, 246, sigY + 62, 340);
      ctx.fillText(union.name, W - 256, sigY + 62, 360);
      ctx.restore();

      // ================= BOTTOM CURVED ROYAL BLUE + GOLD BANNER =================
      ctx.save();
      const botGoldGrad = ctx.createLinearGradient(0, H - 130, W, H);
      botGoldGrad.addColorStop(0, '#D19A1D');
      botGoldGrad.addColorStop(0.5, '#F5CB5C');
      botGoldGrad.addColorStop(1, '#E3B23C');
      ctx.fillStyle = botGoldGrad;
      ctx.beginPath();
      ctx.moveTo(0, H - 115);
      ctx.bezierCurveTo(W * 0.34, H - 148, W * 0.68, H - 68, W, H - 94);
      ctx.lineTo(W, H);
      ctx.lineTo(0, H);
      ctx.closePath();
      ctx.fill();

      const botBlueGrad = ctx.createLinearGradient(0, H - 110, W, H);
      botBlueGrad.addColorStop(0, '#0A3D82');
      botBlueGrad.addColorStop(0.5, '#0F52A8');
      botBlueGrad.addColorStop(1, '#093878');
      ctx.fillStyle = botBlueGrad;
      ctx.beginPath();
      ctx.moveTo(0, H - 96);
      ctx.bezierCurveTo(W * 0.32, H - 126, W * 0.68, H - 48, W, H - 72);
      ctx.lineTo(W, H);
      ctx.lineTo(0, H);
      ctx.closePath();
      ctx.fill();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 28px "Noto Sans Bengali", sans-serif';
      ctx.fillText('————   “সুশাসনই আমাদের অঙ্গীকার”   ————', W / 2, H - 30);
      ctx.restore();

      // Trigger PNG Download
      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `bagishik-invoice-${invoiceNo.replace(/[^a-zA-Z0-9_-]/g, '') || 'bill'}.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      onToast('success', 'ইনভয়েস বিল সফলভাবে ডাউনলোড হয়েছে!');
    } catch (err) {
      console.error(err);
      onToast('error', 'ইনভয়েস ডাউনলোড করা যায়নি। আবার চেষ্টা করুন।');
    } finally {
      setDownloading(false);
    }
  };

  if (!open) return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm overflow-y-auto p-3 sm:p-6 flex items-start justify-center"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 14 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 14 }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-4xl bg-[#E7F4F6] dark:bg-[#0D1A1F] rounded-3xl border border-[#72C8D4] dark:border-teal-800 shadow-2xl overflow-hidden my-4"
        >
          {/* Modal Toolbar */}
          <div className="px-4 sm:px-6 py-4 bg-gradient-to-r from-[#087A82] via-[#0E9AA3] to-[#13B4BC] text-white flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-2xl bg-white/18 border border-white/25 flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5 text-white" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base sm:text-lg font-bold truncate">
                  চূড়ান্ত হিসাব ইনভয়েস / বিল প্রিভিউ
                </h3>
                <p className="text-xs text-cyan-100/90 truncate">
                  {scopeTitle} · {orderedRows.length}টি লেনদেন
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCustomize((v) => !v)}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>তথ্য এডিট</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadInvoice}
                disabled={downloading}
                className="min-h-[40px] px-4 py-1.5 rounded-xl bg-[#F7D249] hover:bg-[#F5C826] text-[#0A2F66] text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 shadow-md cursor-pointer disabled:opacity-60"
              >
                <Download className="w-4 h-4" />
                <span>{downloading ? 'তৈরি হচ্ছে...' : 'বিল ডাউনলোড (PNG)'}</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] min-w-[40px] rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 flex items-center justify-center cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Optional Customization Drawer */}
          {showCustomize && (
            <div className="p-4 sm:p-5 bg-white/90 dark:bg-[#11232A] border-b border-teal-200/80 dark:border-teal-800/60 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  ইউনিয়নের ঠিকানা
                </label>
                <input
                  type="text"
                  value={unionAddress}
                  onChange={(e) => setUnionAddress(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#172C34] text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  যোগাযোগ নাম্বার
                </label>
                <input
                  type="text"
                  value={unionPhone}
                  onChange={(e) => setUnionPhone(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#172C34] text-slate-900 dark:text-white font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  ইনভয়েস নং
                </label>
                <input
                  type="text"
                  value={invoiceNo}
                  onChange={(e) => setInvoiceNo(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#172C34] text-slate-900 dark:text-white font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  প্রাপকের নাম (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="খালি রাখলে লাইন দেখাবে"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#172C34] text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  প্রাপকের ঠিকানা (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  value={recipientAddress}
                  onChange={(e) => setRecipientAddress(e.target.value)}
                  placeholder="খালি রাখলে লাইন দেখাবে"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#172C34] text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  প্রাপকের মোবাইল (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  value={recipientPhone}
                  onChange={(e) => setRecipientPhone(e.target.value)}
                  placeholder="খালি রাখলে লাইন দেখাবে"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#172C34] text-slate-900 dark:text-white font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  বিবরণ / মন্তব্য
                </label>
                <input
                  type="text"
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#172C34] text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  তারিখ
                </label>
                <input
                  type="text"
                  value={invoiceDate}
                  onChange={(e) => setInvoiceDate(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#172C34] text-slate-900 dark:text-white font-mono"
                />
              </div>
            </div>
          )}

          {/* Live Formal Invoice Visual Preview */}
          <div className="p-3 sm:p-6 overflow-x-auto">
            <div className="min-w-[660px] max-w-[780px] mx-auto bg-white text-slate-900 rounded-xl shadow-xl border border-slate-200 overflow-hidden relative">
              {/* Top Wave SVG */}
              <div className="relative">
                <svg viewBox="0 0 1240 132" className="w-full h-14 sm:h-16 block" preserveAspectRatio="none">
                  <path
                    d="M0,0 L1240,0 L1240,118 C890,138 520,48 0,74 Z"
                    fill="#E3B23C"
                  />
                  <path
                    d="M0,0 L1240,0 L1240,102 C840,124 450,26 0,56 Z"
                    fill="#0B4392"
                  />
                </svg>
                <span className="absolute top-2.5 right-5 text-white text-[11px] sm:text-xs font-semibold tracking-wide">
                  সেবা • সংহতি • উন্নয়ন
                </span>
              </div>

              <div className="px-5 sm:px-8 pb-6 relative">
                {/* Header Row: Logo + Union Name */}
                <div className="flex items-center gap-4 pt-1">
                  <div className="w-20 h-20 rounded-full p-1 border-2 border-[#0D4CA0] bg-white shadow-md shrink-0 overflow-hidden">
                    <img
                      src={union.logoUrl}
                      alt={union.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full rounded-full object-cover"
                    />
                  </div>
                  <div className="flex-1 text-center">
                    <h4 className="text-xl sm:text-2xl font-extrabold text-[#0A3570] leading-tight">
                      {union.name}
                    </h4>
                    <p className="text-xs sm:text-sm font-semibold text-slate-700 mt-1 inline-flex items-center justify-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#0B4392]" />
                      <span>{unionAddress}</span>
                    </p>
                    <p className="text-xs sm:text-sm font-bold text-slate-800 mt-0.5 flex items-center justify-center gap-1 font-mono">
                      <Phone className="w-3.5 h-3.5 text-[#0B4392]" />
                      <span>{unionPhone}</span>
                    </p>
                  </div>
                </div>

                {/* Decorative Diamond Divider */}
                <div className="relative my-3.5 flex items-center justify-center">
                  <div className="w-full h-[2px] bg-[#2563A8]" />
                  <div className="absolute flex items-center gap-2 bg-white px-2">
                    <span className="w-2 h-2 rotate-45 bg-[#D99B16]" />
                    <span className="w-2 h-2 rotate-45 bg-[#0A3570]" />
                    <span className="w-2.5 h-2.5 rotate-45 bg-[#1D6FD8]" />
                    <span className="w-2 h-2 rotate-45 bg-[#0A3570]" />
                    <span className="w-2 h-2 rotate-45 bg-[#D99B16]" />
                  </div>
                </div>

                {/* Invoice Center Ribbon */}
                <div className="flex items-center justify-center gap-3 my-4">
                  <div className="flex-1 space-y-1">
                    <div className="h-[2px] bg-[#D99B16]" />
                    <div className="h-[2px] bg-[#D99B16]" />
                  </div>
                  <div className="px-8 py-1.5 bg-[#092F66] text-white border-2 border-[#E0A82E] rounded-xl text-center shadow-md">
                    <p className="text-lg sm:text-xl font-extrabold leading-tight">ইনভয়েস</p>
                    <p className="text-[10px] tracking-widest text-blue-100">— (INVOICE) —</p>
                  </div>
                  <div className="flex-1 space-y-1">
                    <div className="h-[2px] bg-[#D99B16]" />
                    <div className="h-[2px] bg-[#D99B16]" />
                  </div>
                </div>

                {/* Left & Right Meta Boxes */}
                <div className="grid grid-cols-2 gap-5 my-4 text-xs">
                  <div className="rounded-xl bg-[#EBF3FD] border border-[#2B5C9E] p-3 space-y-1.5">
                    <div className="flex gap-2">
                      <span className="font-semibold w-20 shrink-0">ইনভয়েস নং</span>
                      <span className="font-mono font-bold">: {invoiceNo}</span>
                    </div>
                    <div className="flex gap-2">
                      <span className="font-semibold w-20 shrink-0">তারিখ</span>
                      <span className="font-mono font-bold">: {invoiceDate}</span>
                    </div>
                    <div className="flex gap-2">
                      <span className="font-semibold w-20 shrink-0">খাত / বিষয়</span>
                      <span className="font-semibold truncate">: {scopeTitle}</span>
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#EBF3FD] border border-[#2B5C9E] overflow-hidden">
                    <div className="inline-block bg-[#0B3B7B] text-white font-bold px-4 py-1 rounded-br-xl text-xs">
                      প্রাপকঃ
                    </div>
                    <div className="px-3 pb-2.5 pt-1 space-y-1 text-[11px]">
                      <p>নামঃ {recipientName || '___________________________'}</p>
                      <p>ঠিকানাঃ {recipientAddress || '_________________________'}</p>
                      <p>মোবাইলঃ {recipientPhone || '_________________________'}</p>
                    </div>
                  </div>
                </div>

                {/* Main Ledger Table with faint Logo Watermark */}
                <div className="relative rounded-md overflow-hidden border-2 border-[#1E4E8C]">
                  <img
                    src={union.logoUrl}
                    alt=""
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                    className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-44 h-44 object-contain opacity-[0.08]"
                  />
                  <table className="w-full text-xs border-collapse relative z-10">
                    <thead>
                      <tr className="bg-[#0A3875] text-white">
                        <th className="py-2.5 px-2 border-r border-white/30 w-16 text-center">ক্রমিক নং</th>
                        <th className="py-2.5 px-3 border-r border-white/30 text-left">বিবরণ</th>
                        <th className="py-2.5 px-3 border-r border-white/30 text-right w-28">আয় / ডেবিট (৳)</th>
                        <th className="py-2.5 px-3 border-r border-white/30 text-right w-28">ব্যয় / ক্রেডিট (৳)</th>
                        <th className="py-2.5 px-2 text-center w-24">মন্তব্য</th>
                      </tr>
                    </thead>
                    <tbody>
                      {orderedRows.map((tx, idx) => (
                        <tr
                          key={tx.id}
                          className="border-t border-[#6B8DB5] bg-white/75 odd:bg-white/75 even:bg-[#EBF4FE]/65"
                        >
                          <td className="py-2 px-2 border-r border-[#6B8DB5] text-center font-semibold">
                            {toBengaliDigits(idx + 1)}
                          </td>
                          <td className="py-2 px-3 border-r border-[#6B8DB5] font-medium">
                            {tx.sourceOrPurpose}
                          </td>
                          <td className="py-2 px-3 border-r border-[#6B8DB5] text-right font-mono font-semibold text-emerald-800">
                            {tx.txType === 'income' ? formatMoneyAmount(tx.amount) : '-'}
                          </td>
                          <td className="py-2 px-3 border-r border-[#6B8DB5] text-right font-mono font-semibold text-rose-800">
                            {tx.txType === 'expense' ? formatMoneyAmount(tx.amount) : '-'}
                          </td>
                          <td className="py-2 px-2 text-center text-slate-600">
                            {tx.remarks || '-'}
                          </td>
                        </tr>
                      ))}

                      {/* Total Row */}
                      <tr className="border-t border-[#1E4E8C] bg-[#D5E7FB] font-bold text-[#0A2F66]">
                        <td colSpan={2} className="py-2.5 px-3 border-r border-[#6B8DB5] text-center">
                          মোট হিসাব
                        </td>
                        <td className="py-2.5 px-3 border-r border-[#6B8DB5] text-right font-mono">
                          {formatMoneyAmount(totalIncome)}
                        </td>
                        <td className="py-2.5 px-3 border-r border-[#6B8DB5] text-right font-mono">
                          {formatMoneyAmount(totalExpense)}
                        </td>
                        <td className="py-2.5 px-2" />
                      </tr>

                      {/* Net Balance Row */}
                      <tr className="border-t border-[#1E4E8C] font-extrabold">
                        <td colSpan={3} className="py-2.5 px-3 bg-[#0A3875] text-white text-center">
                          {netBalance >= 0 ? 'নিট ব্যালেন্স (উদ্বৃত্ত)' : 'নিট ব্যালেন্স (ঘাটতি)'}
                        </td>
                        <td colSpan={2} className="py-2.5 px-3 bg-[#F7D249] text-[#0A2F66] text-center font-mono text-sm">
                          {netBalance < 0 ? '-' : ''}৳ {formatMoneyAmount(Math.abs(netBalance))}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {/* In Words Strip */}
                <div className="mt-4 rounded-xl border border-[#2B5C9E] bg-[#FCF6DC] overflow-hidden flex items-center text-xs">
                  <span className="bg-[#0A3570] text-white font-bold px-4 py-2.5 shrink-0">
                    কথায়:
                  </span>
                  <span className="px-4 py-2 font-semibold italic text-slate-900">
                    {inWordsText}
                  </span>
                </div>

                {/* Notes Box */}
                <div className="mt-4">
                  <div className="inline-block bg-[#0A3570] text-[#F7D249] font-bold text-xs px-3.5 py-1 rounded-t-lg">
                    ✎ বিবরণ / মন্তব্য:
                  </div>
                  <div className="rounded-b-xl rounded-tr-xl border border-[#2B5C9E] bg-[#EBF3FD] px-4 py-3 text-xs text-slate-800">
                    {noteText || 'আপনার সহযোগিতার জন্য ধন্যবাদ ।'}
                  </div>
                </div>

                {/* Signatures */}
                <div className="mt-12 mb-2 flex items-end justify-between px-4 text-center text-[11px]">
                  <div>
                    <div className="w-40 border-t border-slate-500 pt-1 font-bold text-slate-900">
                      প্রস্তুতকারক
                    </div>
                    <p className="text-slate-600">{union.name}</p>
                  </div>
                  <div>
                    <div className="w-44 border-t border-slate-500 pt-1 font-bold text-slate-900">
                      সভাপতি / সাধারণ সম্পাদক
                    </div>
                    <p className="text-slate-600">{union.name}</p>
                  </div>
                </div>
              </div>

              {/* Bottom Wave SVG */}
              <div className="relative">
                <svg viewBox="0 0 1240 110" className="w-full h-12 sm:h-14 block" preserveAspectRatio="none">
                  <path
                    d="M0,18 C420,-15 840,65 1240,32 L1240,110 L0,110 Z"
                    fill="#D99B16"
                  />
                  <path
                    d="M0,34 C400,4 840,80 1240,52 L1240,110 L0,110 Z"
                    fill="#0B4392"
                  />
                </svg>
                <span className="absolute bottom-2 inset-x-0 text-center text-white text-xs sm:text-sm font-bold">
                  ——— “সুশাসনই আমাদের অঙ্গীকার” ———
                </span>
              </div>
            </div>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};
