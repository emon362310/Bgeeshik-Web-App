import React, { useState } from 'react';
import { motion } from 'motion/react';
import { Cake, Copy, Download, Share2, Trash2, Upload } from 'lucide-react';
import {
  apiFetch,
  copyTextToClipboard,
  formatWhatsAppHref,
  readFileAsResizedDataUrl,
} from '../lib/api.ts';
import {
  type BirthdayCardItem,
  UNION_BIRTHDAY_THEMES,
  type UnionInfo,
} from '../types/bagishik.ts';
import { LogoBadge, SafeImage } from './CommonUI.tsx';

interface BirthdayCardStudioProps {
  union: UnionInfo;
  cards: BirthdayCardItem[];
  canEdit: boolean;
  onRefresh: () => Promise<void>;
  onToast: (type: 'success' | 'error', text: string) => void;
}

const POSTER_BACKDROP = '/src/assets/images/birthday_poster_backdrop_1796045561998.jpg';
const DEFAULT_GREETING =
  'আপনার জীবন হোক আনন্দময়, সফল হোক প্রতিটি পদক্ষেপ, এবং আপনি সবসময় সুস্থ ও সুখী থাকুন—এই কামনা রইল।';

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

function wrapCenteredLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  startY: number,
  maxWidth: number,
  lineHeight: number,
  maxLines = 6
): number {
  const paragraphs = text.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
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
  }

  const clipped = lines.slice(0, maxLines);
  let y = startY;
  for (const line of clipped) {
    ctx.fillText(line, cx, y);
    y += lineHeight;
  }
  return y;
}

function drawBrushStrokeBanner(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number
) {
  ctx.save();
  const grad = ctx.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, '#073F8E');
  grad.addColorStop(0.5, '#0B57BD');
  grad.addColorStop(1, '#08459B');

  ctx.fillStyle = grad;
  ctx.shadowColor = 'rgba(7, 46, 110, 0.32)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 5;

  ctx.beginPath();
  ctx.moveTo(x + 18, y + 6);
  ctx.lineTo(x + w - 18, y + 4);
  ctx.lineTo(x + w + 8, y + h * 0.22);
  ctx.lineTo(x + w - 10, y + h * 0.36);
  ctx.lineTo(x + w + 12, y + h * 0.55);
  ctx.lineTo(x + w - 6, y + h * 0.74);
  ctx.lineTo(x + w + 6, y + h * 0.88);
  ctx.lineTo(x + w - 22, y + h - 4);
  ctx.lineTo(x + 22, y + h - 2);
  ctx.lineTo(x - 10, y + h * 0.85);
  ctx.lineTo(x + 8, y + h * 0.68);
  ctx.lineTo(x - 12, y + h * 0.5);
  ctx.lineTo(x + 10, y + h * 0.32);
  ctx.lineTo(x - 8, y + h * 0.16);
  ctx.closePath();
  ctx.fill();

  // Subtle bristle streaks on edges
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(14, 98, 206, 0.6)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x - 18, y + h * 0.42);
  ctx.lineTo(x + 24, y + h * 0.42);
  ctx.moveTo(x + w - 20, y + h * 0.28);
  ctx.lineTo(x + w + 20, y + h * 0.28);
  ctx.moveTo(x - 14, y + h * 0.76);
  ctx.lineTo(x + 26, y + h * 0.76);
  ctx.stroke();

  ctx.restore();
}

function drawCanvasGiftBox(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.14);

  // Box shadow
  ctx.shadowColor = 'rgba(10, 35, 90, 0.22)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 5;

  // Box body
  const boxGrad = ctx.createLinearGradient(0, 0, size, size);
  boxGrad.addColorStop(0, '#1D7AF3');
  boxGrad.addColorStop(1, '#09439E');
  ctx.fillStyle = boxGrad;
  ctx.beginPath();
  ctx.roundRect(size * 0.08, size * 0.28, size * 0.84, size * 0.68, 8);
  ctx.fill();

  // Lid
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#2587FF';
  ctx.beginPath();
  ctx.roundRect(0, size * 0.18, size, size * 0.18, 6);
  ctx.fill();

  // Vertical & horizontal gold ribbon
  const ribGrad = ctx.createLinearGradient(0, 0, size, 0);
  ribGrad.addColorStop(0, '#D99B16');
  ribGrad.addColorStop(0.5, '#FFE47A');
  ribGrad.addColorStop(1, '#C8890D');
  ctx.fillStyle = ribGrad;
  ctx.fillRect(size * 0.42, size * 0.18, size * 0.16, size * 0.78);
  ctx.fillRect(size * 0.08, size * 0.54, size * 0.84, size * 0.12);

  // Bow loops
  ctx.strokeStyle = '#FFD85E';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.ellipse(size * 0.36, size * 0.13, size * 0.15, size * 0.08, -0.35, 0, Math.PI * 2);
  ctx.ellipse(size * 0.64, size * 0.13, size * 0.15, size * 0.08, 0.35, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#F5B82E';
  ctx.beginPath();
  ctx.arc(size * 0.5, size * 0.17, size * 0.07, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  // Confetti splashes around gift box & Shubho Jonmodin
  const splashes: Array<{ sx: number; sy: number; r: number; rot: number; color: string }> = [
    { sx: x + 98, sy: y - 16, r: 9, rot: -0.6, color: '#E11D1D' },
    { sx: x + 114, sy: y - 4, r: 7, rot: 0.4, color: '#16A34A' },
    { sx: x + 36, sy: y + 106, r: 8, rot: -0.4, color: '#F59E0B' },
    { sx: x + 64, sy: y + 122, r: 8, rot: 0.2, color: '#0B5ED7' },
    { sx: x + 382, sy: y - 10, r: 10, rot: -0.5, color: '#0B5ED7' },
    { sx: x + 402, sy: y + 10, r: 11, rot: -0.1, color: '#FACC15' },
    { sx: x + 386, sy: y + 28, r: 8, rot: 0.3, color: '#16A34A' },
  ];

  for (const sp of splashes) {
    ctx.save();
    ctx.translate(sp.sx, sp.sy);
    ctx.rotate(sp.rot);
    ctx.fillStyle = sp.color;
    ctx.beginPath();
    ctx.ellipse(0, 0, sp.r * 1.4, sp.r * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

export const BirthdayCardStudio: React.FC<BirthdayCardStudioProps> = ({
  union,
  cards,
  canEdit,
  onRefresh,
  onToast,
}) => {
  const [personName, setPersonName] = useState('');
  const [designation, setDesignation] = useState('');
  const [greetingText, setGreetingText] = useState(DEFAULT_GREETING);
  const [photoUrl, setPhotoUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const theme = UNION_BIRTHDAY_THEMES[union.id] || UNION_BIRTHDAY_THEMES['union-01'];

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await readFileAsResizedDataUrl(file, 960, 0.88);
      setPhotoUrl(dataUrl);
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'ছবি আপলোড করা যায়নি।');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/api/union/birthday-cards', {
        method: 'POST',
        body: JSON.stringify({ personName, designation, greetingText, photoUrl }),
      });
      setPersonName('');
      setDesignation('');
      setPhotoUrl('');
      onToast('success', 'জন্মদিন কার্ড সফলভাবে তৈরি হয়েছে!');
      await onRefresh();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'কার্ড তৈরি করা যায়নি।');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiFetch(`/api/union/birthday-cards/${id}`, { method: 'DELETE' });
      onToast('success', 'কার্ড মুছে ফেলা হয়েছে।');
      await onRefresh();
    } catch (err: unknown) {
      onToast('error', err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।');
    }
  };

  const buildBirthdayShareText = (card: BirthdayCardItem) =>
    `🎂 শুভ জন্মদিন “${card.personName}” (${card.designation})!\n\n${card.greetingText}\n\nশুভেচ্ছান্তে:-\n${union.name}`;

  const handleDownloadCard = async (card: BirthdayCardItem) => {
    setDownloadingId(card.id);
    try {
      if (typeof document !== 'undefined' && document.fonts?.ready) {
        await document.fonts.ready;
      }

      const width = 1000;
      const height = 1100;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      // Base luminous sky-blue fallback
      const skyGrad = ctx.createRadialGradient(500, 480, 60, 500, 550, 720);
      skyGrad.addColorStop(0, '#FFFFFF');
      skyGrad.addColorStop(0.55, '#DDF4FF');
      skyGrad.addColorStop(1, '#92D9FC');
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, width, height);

      // Load and paint generated festive poster backdrop (flowers, balloons, cake, gift, roses/lilies)
      const bgImg = await loadImage(POSTER_BACKDROP);
      if (bgImg) {
        drawCoverImage(ctx, bgImg, 0, 0, width, height);
      }

      // Soft airy brightness scrim over middle text zones for crisp Bengali text legibility
      const textScrim = ctx.createRadialGradient(340, 450, 40, 420, 460, 460);
      textScrim.addColorStop(0, 'rgba(255,255,255,0.68)');
      textScrim.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = textScrim;
      ctx.fillRect(0, 0, width, height);

      // 1. Top-left Union Logo Badge
      const logoImg = await loadImage(union.logoUrl);
      const logoCx = 132;
      const logoCy = 122;
      const logoR = 82;
      ctx.save();
      ctx.shadowColor = 'rgba(255,255,255,0.9)';
      ctx.shadowBlur = 18;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(logoCx, logoCy, logoR + 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.arc(logoCx, logoCy, logoR, 0, Math.PI * 2);
      ctx.clip();
      if (logoImg) {
        drawCoverImage(ctx, logoImg, logoCx - logoR, logoCy - logoR, logoR * 2, logoR * 2);
      } else {
        ctx.fillStyle = '#087A82';
        ctx.fillRect(logoCx - logoR, logoCy - logoR, logoR * 2, logoR * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 28px "Noto Sans Bengali", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('বাগীশিক', logoCx, logoCy + 10);
      }
      ctx.restore();

      // 2. Top Quote + Ornamental Diamond Divider
      ctx.textAlign = 'center';
      ctx.fillStyle = '#07225A';
      ctx.font = '700 31px "Noto Sans Bengali", sans-serif';
      ctx.fillText('“ সুস্থতা, সফলতা', 376, 86);
      ctx.fillText('ও দীর্ঘায়ু কামনা করি ”', 376, 126);

      ctx.strokeStyle = '#0A3B86';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(260, 152);
      ctx.lineTo(352, 152);
      ctx.moveTo(400, 152);
      ctx.lineTo(492, 152);
      ctx.stroke();

      // Center diamond
      ctx.fillStyle = '#0A3B86';
      ctx.beginPath();
      ctx.moveTo(376, 141);
      ctx.lineTo(387, 152);
      ctx.lineTo(376, 163);
      ctx.lineTo(365, 152);
      ctx.closePath();
      ctx.fill();

      // 3. Left Column: Union Name + Designation
      const leftCx = 278;
      ctx.fillStyle = '#07225A';
      ctx.font = '700 28px "Noto Sans Bengali", sans-serif';
      const afterUnionY = wrapCenteredLines(
        ctx,
        `${union.name} এর`,
        leftCx,
        245,
        485,
        36,
        2
      );

      ctx.fillStyle = '#081D4A';
      ctx.font = '700 30px "Noto Sans Bengali", sans-serif';
      const afterDesigY = wrapCenteredLines(
        ctx,
        `সম্মানিত ${card.designation}`,
        leftCx,
        afterUnionY + 4,
        485,
        36,
        2
      );

      // 4. Royal Blue Brush Stroke Name Banner
      const bannerY = Math.max(308, afterDesigY - 6);
      drawBrushStrokeBanner(ctx, 56, bannerY, 444, 74);

      const quotedName = `“${card.personName}”`;
      ctx.fillStyle = '#FFE600';
      ctx.font =
        card.personName.length > 18
          ? '700 34px "Noto Sans Bengali", sans-serif'
          : '700 44px "Noto Sans Bengali", sans-serif';
      ctx.save();
      ctx.shadowColor = 'rgba(0, 18, 56, 0.55)';
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 2;
      ctx.fillText(quotedName, leftCx, bannerY + 52, 420);
      ctx.restore();

      // 5. "এর" + Gift Box + Huge "শুভ জন্মদিন"
      ctx.fillStyle = '#081D4A';
      ctx.font = '700 28px "Noto Sans Bengali", sans-serif';
      ctx.fillText('এর', leftCx + 12, bannerY + 112);

      drawCanvasGiftBox(ctx, 32, bannerY + 132, 92);

      // "শুভ"
      ctx.save();
      ctx.font = '700 94px "Noto Sans Bengali", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 10;
      ctx.strokeStyle = '#FFFFFF';
      ctx.strokeText('শুভ', 298, bannerY + 206);
      ctx.fillStyle = '#0B4EA2';
      ctx.fillText('শুভ', 298, bannerY + 206);

      // Decorative left blue curve beside শুভ
      ctx.strokeStyle = '#0B4EA2';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(174, bannerY + 188, 18, Math.PI * 0.8, Math.PI * 1.9);
      ctx.stroke();

      // "জন্মদিন"
      ctx.font = '700 84px "Noto Sans Bengali", sans-serif';
      ctx.lineWidth = 12;
      ctx.strokeStyle = '#FFFFFF';
      ctx.strokeText('জন্মদিন', 310, bannerY + 292);
      ctx.fillStyle = '#E11D1D';
      ctx.fillText('জন্মদিন', 310, bannerY + 292);

      // Sweeping crimson arc under জন্মদিন
      ctx.strokeStyle = '#E11D1D';
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(156, bannerY + 312);
      ctx.quadraticCurveTo(310, bannerY + 286, 444, bannerY + 340);
      ctx.stroke();
      ctx.restore();

      // 6. "এ জানাই" + "শুভেচ্ছা ও অভিনন্দন।"
      ctx.fillStyle = '#081D4A';
      ctx.font = '700 28px "Noto Sans Bengali", sans-serif';
      ctx.fillText('এ জানাই', 286, bannerY + 362);

      ctx.fillStyle = '#D91A1A';
      ctx.font = '700 34px "Noto Sans Bengali", sans-serif';
      ctx.fillText('শুভেচ্ছা ও অভিনন্দন।', 286, bannerY + 408);

      // Red flourish swoosh under অভিনন্দন
      ctx.fillStyle = '#E11D1D';
      ctx.beginPath();
      ctx.moveTo(210, bannerY + 458);
      ctx.quadraticCurveTo(335, bannerY + 412, 476, bannerY + 452);
      ctx.quadraticCurveTo(345, bannerY + 425, 210, bannerY + 458);
      ctx.fill();

      // 7. Right Column: Beveled Gold Portrait Frame
      const frameX = 532;
      const frameY = 74;
      const frameW = 408;
      const frameH = 524;
      const frameR = 26;

      // Outer shadow & gold bevel border
      ctx.save();
      ctx.shadowColor = 'rgba(12, 34, 76, 0.28)';
      ctx.shadowBlur = 20;
      ctx.shadowOffsetY = 8;

      const goldBorder = ctx.createLinearGradient(frameX, frameY, frameX + frameW, frameY + frameH);
      goldBorder.addColorStop(0, '#FFF1AA');
      goldBorder.addColorStop(0.25, '#D49A2A');
      goldBorder.addColorStop(0.55, '#FFF5C4');
      goldBorder.addColorStop(0.85, '#B87D14');
      goldBorder.addColorStop(1, '#F6DF87');

      ctx.fillStyle = goldBorder;
      ctx.beginPath();
      ctx.roundRect(frameX - 10, frameY - 10, frameW + 20, frameH + 20, frameR + 6);
      ctx.fill();
      ctx.restore();

      // Inner dark gold rim
      ctx.fillStyle = '#9E6B13';
      ctx.beginPath();
      ctx.roundRect(frameX - 2, frameY - 2, frameW + 4, frameH + 4, frameR + 1);
      ctx.fill();

      // Portrait Image Clipped
      const portrait = await loadImage(card.photoUrl);
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(frameX, frameY, frameW, frameH, frameR);
      ctx.clip();
      if (portrait) {
        drawCoverImage(ctx, portrait, frameX, frameY, frameW, frameH);
      } else {
        const fallbackGrad = ctx.createLinearGradient(frameX, frameY, frameX, frameY + frameH);
        fallbackGrad.addColorStop(0, '#E0F4FF');
        fallbackGrad.addColorStop(1, '#BAE6FD');
        ctx.fillStyle = fallbackGrad;
        ctx.fillRect(frameX, frameY, frameW, frameH);
        ctx.fillStyle = '#0B4EA2';
        ctx.font = 'bold 120px "Noto Sans Bengali", sans-serif';
        ctx.fillText(card.personName.slice(0, 1) || '★', frameX + frameW / 2, frameY + frameH / 2 + 40);
      }
      ctx.restore();

      // 3D Curved Golden Ribbon wrapping bottom of Portrait Frame
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.25)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 4;

      const ribCurveGrad = ctx.createLinearGradient(frameX - 14, frameY + frameH - 80, frameX + frameW + 20, frameY + frameH + 20);
      ribCurveGrad.addColorStop(0, '#D49825');
      ribCurveGrad.addColorStop(0.32, '#FFF2AC');
      ribCurveGrad.addColorStop(0.62, '#D79E28');
      ribCurveGrad.addColorStop(0.88, '#FCE488');
      ribCurveGrad.addColorStop(1, '#AA7312');

      ctx.fillStyle = ribCurveGrad;
      ctx.beginPath();
      ctx.moveTo(frameX - 10, frameY + frameH - 36);
      ctx.bezierCurveTo(
        frameX + 120,
        frameY + frameH + 22,
        frameX + 260,
        frameY + frameH - 125,
        frameX + frameW + 22,
        frameY + frameH - 72
      );
      ctx.lineTo(frameX + frameW + 20, frameY + frameH + 24);
      ctx.bezierCurveTo(
        frameX + 275,
        frameY + frameH - 42,
        frameX + 135,
        frameY + frameH + 74,
        frameX - 10,
        frameY + frameH + 14
      );
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // 8. Right Column Greeting Message + Golden Diamond Divider
      const rightCx = frameX + frameW / 2;
      ctx.fillStyle = '#092256';
      ctx.font =
        card.greetingText.length > 105
          ? '700 24px "Noto Sans Bengali", sans-serif'
          : '700 28px "Noto Sans Bengali", sans-serif';
      const afterGreetY = wrapCenteredLines(
        ctx,
        card.greetingText,
        rightCx,
        frameY + frameH + 62,
        405,
        36,
        5
      );

      const divY = Math.min(866, Math.max(frameY + frameH + 195, afterGreetY + 10));
      ctx.strokeStyle = '#C89228';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(rightCx - 165, divY);
      ctx.lineTo(rightCx - 24, divY);
      ctx.moveTo(rightCx + 24, divY);
      ctx.lineTo(rightCx + 165, divY);
      ctx.stroke();

      ctx.fillStyle = '#D49A2A';
      ctx.beginPath();
      ctx.moveTo(rightCx, divY - 12);
      ctx.lineTo(rightCx + 12, divY);
      ctx.lineTo(rightCx, divY + 12);
      ctx.lineTo(rightCx - 12, divY);
      ctx.closePath();
      ctx.fill();

      // 9. Bottom Curved Navy & Gold Footer Banner + "শুভেচ্ছান্তে:-" Pill
      ctx.save();
      // Sweeping bottom-left gold corner ribbon
      const cornerGold = ctx.createLinearGradient(0, 990, 175, 1100);
      cornerGold.addColorStop(0, '#FFF1A8');
      cornerGold.addColorStop(0.5, '#D49A2A');
      cornerGold.addColorStop(1, '#A66F12');
      ctx.fillStyle = cornerGold;
      ctx.beginPath();
      ctx.moveTo(0, 975);
      ctx.quadraticCurveTo(60, 1058, 170, 1100);
      ctx.lineTo(0, 1100);
      ctx.closePath();
      ctx.fill();

      // Deep Navy Banner with gold top rim
      const navyGrad = ctx.createLinearGradient(115, 960, 885, 1100);
      navyGrad.addColorStop(0, '#071B44');
      navyGrad.addColorStop(0.5, '#0D3682');
      navyGrad.addColorStop(1, '#071B44');

      ctx.fillStyle = navyGrad;
      ctx.beginPath();
      ctx.moveTo(116, 1100);
      ctx.quadraticCurveTo(106, 976, 224, 966);
      ctx.lineTo(776, 966);
      ctx.quadraticCurveTo(894, 976, 884, 1100);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#E5B44A';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(116, 1100);
      ctx.quadraticCurveTo(106, 976, 224, 966);
      ctx.lineTo(776, 966);
      ctx.quadraticCurveTo(894, 976, 884, 1100);
      ctx.stroke();

      // Gold Pill "শুভেচ্ছান্তে:-"
      const pillW = 224;
      const pillH = 54;
      const pillX = width / 2 - pillW / 2;
      const pillY = 934;
      const pillGrad = ctx.createLinearGradient(pillX, pillY, pillX, pillY + pillH);
      pillGrad.addColorStop(0, '#FFF1A8');
      pillGrad.addColorStop(0.5, '#E4AD3A');
      pillGrad.addColorStop(1, '#BE851B');

      ctx.fillStyle = pillGrad;
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, 27);
      ctx.fill();

      ctx.strokeStyle = '#FFF7C8';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.fillStyle = '#091E48';
      ctx.font = '700 28px "Noto Sans Bengali", sans-serif';
      ctx.fillText('শুভেচ্ছান্তে:-', width / 2, pillY + 37);

      // White Footer Union Name
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 40px "Noto Sans Bengali", sans-serif';
      ctx.fillText(union.name, width / 2, 1048, 690);
      ctx.restore();

      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `birthday-${card.personName.replace(/\s+/g, '-')}.png`;
      link.href = dataUrl;
      link.click();
      onToast('success', 'জন্মদিন কার্ড ডাউনলোড হয়েছে!');
    } catch {
      onToast('error', 'কার্ড ডাউনলোড করতে সমস্যা হয়েছে।');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleShare = async (card: BirthdayCardItem) => {
    const shareText = buildBirthdayShareText(card);
    if (navigator.share) {
      try {
        await navigator.share({
          title: `শুভ জন্মদিন - ${card.personName}`,
          text: shareText,
        });
        return;
      } catch {
        // Fallback to clipboard copy
      }
    }
    const ok = await copyTextToClipboard(shareText);
    if (ok) {
      onToast('success', 'শুভেচ্ছা বার্তা কপি হয়েছে! এখন হোয়াটসঅ্যাপে শেয়ার করতে পারেন।');
    } else {
      onToast('error', 'শেয়ার করা যায়নি।');
    }
  };

  const handleCopyText = async (card: BirthdayCardItem) => {
    const ok = await copyTextToClipboard(buildBirthdayShareText(card));
    onToast(
      ok ? 'success' : 'error',
      ok ? 'জন্মদিনের শুভেচ্ছা বার্তা কপি হয়েছে!' : 'কপি করা যায়নি।'
    );
  };

  return (
    <div className="space-y-8">
      {canEdit && (
        <form
          onSubmit={handleCreate}
          className="bg-white dark:bg-[#121D22] rounded-3xl border border-teal-100/90 dark:border-teal-900/50 p-5 sm:p-6 space-y-5 shadow-[0_6px_26px_rgba(10,125,134,0.06)]"
        >
          <div className="flex items-center justify-between gap-3 pb-3.5 border-b border-teal-100/80 dark:border-teal-900/40">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#087A82] to-[#13B4BC] flex items-center justify-center text-white shadow-sm shrink-0">
                <Cake className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-bold text-[#111C1E] dark:text-[#EDF7F7]">
                  জন্মদিন কার্ড তৈরি করুন
                </h3>
                <p className="text-xs text-[#6B8085] dark:text-[#96B5BA]">
                  {union.name} · {theme.badgeText}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#2E464B] dark:text-[#CBE5E7] mb-1.5">
                যার জন্মদিন তার নাম
              </label>
              <input
                type="text"
                value={personName}
                onChange={(e) => setPersonName(e.target.value)}
                placeholder="যেমন: শ্রী ইমন নাথ"
                required
                className="w-full min-h-[46px] px-4 py-2.5 rounded-2xl border border-teal-100/90 dark:border-teal-900/50 bg-[#F3F6F7] dark:bg-[#19262C] text-sm text-[#111C1E] dark:text-[#EDF7F7] focus:outline-none focus:ring-2 focus:ring-[#13B4BC]/40"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#2E464B] dark:text-[#CBE5E7] mb-1.5">
                তিনি কোন পদে আছেন
              </label>
              <input
                type="text"
                value={designation}
                onChange={(e) => setDesignation(e.target.value)}
                placeholder="যেমন: সহ অর্থ সম্পাদক"
                required
                className="w-full min-h-[46px] px-4 py-2.5 rounded-2xl border border-teal-100/90 dark:border-teal-900/50 bg-[#F3F6F7] dark:bg-[#19262C] text-sm text-[#111C1E] dark:text-[#EDF7F7] focus:outline-none focus:ring-2 focus:ring-[#13B4BC]/40"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#2E464B] dark:text-[#CBE5E7] mb-1.5">
              শুভেচ্ছা লেখা
            </label>
            <textarea
              rows={3}
              value={greetingText}
              onChange={(e) => setGreetingText(e.target.value)}
              required
              className="w-full px-4 py-3 rounded-2xl border border-teal-100/90 dark:border-teal-900/50 bg-[#F3F6F7] dark:bg-[#19262C] text-sm text-[#111C1E] dark:text-[#EDF7F7] focus:outline-none focus:ring-2 focus:ring-[#13B4BC]/40"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div>
              <label className="block text-xs font-semibold text-[#2E464B] dark:text-[#CBE5E7] mb-1.5">
                ছবি আপলোড করুন
              </label>
              <label className="min-h-[48px] px-4 py-2.5 rounded-2xl border border-dashed border-teal-300 dark:border-teal-800 bg-[#F3F6F7] dark:bg-[#19262C] flex items-center gap-3 cursor-pointer hover:border-[#0E9AA3] transition-colors text-xs sm:text-sm font-medium text-[#2E464B] dark:text-[#CBE5E7]">
                {photoUrl ? (
                  <img
                    src={photoUrl}
                    alt="প্রিভিউ"
                    className="w-8 h-8 rounded-lg object-cover border border-teal-200 shrink-0"
                  />
                ) : (
                  <Upload className="w-4 h-4 text-[#0E9AA3] shrink-0" />
                )}
                <span className="truncate">
                  {photoUrl ? 'ছবি নির্বাচিত হয়েছে (পরিবর্তন করুন)' : 'ছবি নির্বাচন করুন'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
              </label>
            </div>

            <div className="rounded-2xl bg-[#F3F6F7] dark:bg-[#19262C] border border-teal-100/80 dark:border-teal-900/40 px-4 py-2.5 flex items-center gap-3">
              <LogoBadge src={union.logoUrl} alt={union.name} sizeClass="w-9 h-9" />
              <div className="min-w-0">
                <p className="text-[11px] text-[#6B8085] dark:text-[#96B5BA]">
                  শুভেচ্ছান্তে (স্বয়ংক্রিয়)
                </p>
                <p className="text-xs font-semibold text-[#111C1E] dark:text-[#EDF7F7] truncate">
                  {union.name}
                </p>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full sm:w-auto min-h-[48px] px-8 py-2.5 rounded-full bg-gradient-to-r from-[#087A82] via-[#0E9AA3] to-[#17BFC8] text-white font-semibold text-sm shadow-md shadow-teal-600/20 transition-all hover:brightness-105 disabled:opacity-60 cursor-pointer"
          >
            {submitting ? 'কার্ড তৈরি হচ্ছে...' : 'কার্ড তৈরি করুন'}
          </button>
        </form>
      )}

      {/* Rendered Birthday Posters */}
      {cards.length === 0 ? (
        <div className="rounded-3xl border border-teal-100/90 dark:border-teal-900/50 bg-white dark:bg-[#121D22] p-10 text-center">
          <Cake className="w-10 h-10 mx-auto text-[#0E9AA3] opacity-70 mb-3" />
          <p className="text-sm font-medium text-[#6B8085] dark:text-[#96B5BA]">
            এখনো কোনো জন্মদিন কার্ড তৈরি করা হয়নি।
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-7">
          {cards.map((card, idx) => (
            <motion.div
              key={card.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: idx * 0.04 }}
              className="space-y-3"
            >
              {/* Festive Celebration Poster Card */}
              <div
                className="relative w-full aspect-[10/11] rounded-3xl overflow-hidden shadow-[0_14px_40px_rgba(8,52,115,0.18)] border border-sky-200/80 select-none bg-[#D9F1FF]"
                style={{ containerType: 'inline-size' }}
              >
                {/* Photorealistic Festive Backdrop (Flowers, Balloons, Lit Cake, Gift Box, Roses & Lilies) */}
                <img
                  src={POSTER_BACKDROP}
                  alt=""
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 w-full h-full object-cover"
                />

                {/* Soft luminous veil behind central text for ultra-crisp legibility */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background:
                      'radial-gradient(circle at 34% 42%, rgba(255,255,255,0.68) 0%, rgba(255,255,255,0) 58%)',
                  }}
                />

                {/* Top Left Union Logo + Top Quote */}
                <div className="relative z-10 flex items-start gap-[2.5%] px-[4.2%] pt-[3.2%]">
                  <div className="w-[17%] aspect-square rounded-full p-[0.6%] bg-white/95 shadow-[0_0_20px_rgba(255,255,255,0.95)] shrink-0 mt-[0.5%]">
                    <SafeImage
                      src={union.logoUrl}
                      alt={union.name}
                      className="w-full h-full rounded-full object-cover bg-white"
                      fallbackLabel="বাগীশিক"
                    />
                  </div>

                  <div className="w-[33%] pt-[1.2%] flex flex-col items-center text-center">
                    <p
                      className="font-bold text-[#07225A] leading-[1.25] tracking-tight"
                      style={{ fontSize: '3.05cqw' }}
                    >
                      “ সুস্থতা, সফলতা
                      <br />ও দীর্ঘায়ু কামনা করি ”
                    </p>
                    <div className="w-[82%] flex items-center justify-center gap-[4%] mt-[4%]">
                      <span className="h-[1.5px] flex-1 bg-[#0A3B86]/80" />
                      <span className="w-[1.6cqw] h-[1.6cqw] rotate-45 bg-[#0A3B86] shrink-0" />
                      <span className="h-[1.5px] flex-1 bg-[#0A3B86]/80" />
                    </div>
                  </div>
                </div>

                {/* Main 2-Column Content Area */}
                <div className="relative z-10 grid grid-cols-12 gap-[2.5%] px-[4%] pt-[1.5%]">
                  {/* LEFT COLUMN: Union, Designation, Royal Blue Brush Name, Gift Box + শুভ জন্মদিন */}
                  <div className="col-span-6 flex flex-col items-center text-center pt-[2.5%]">
                    <p
                      className="font-bold text-[#07225A] leading-[1.2] px-[1%]"
                      style={{ fontSize: '2.75cqw' }}
                    >
                      {union.name} এর
                    </p>
                    <p
                      className="font-bold text-[#081D4A] leading-[1.2] mt-[1%]"
                      style={{ fontSize: '2.95cqw' }}
                    >
                      সম্মানিত {card.designation}
                    </p>

                    {/* Royal Blue Jagged Brush-Stroke Banner */}
                    <div className="relative w-[98%] mt-[2.6%] flex items-center justify-center py-[2.8%] px-[5%]">
                      <svg
                        viewBox="0 0 460 88"
                        preserveAspectRatio="none"
                        className="absolute inset-0 w-full h-full drop-shadow-[0_4px_10px_rgba(7,46,110,0.35)]"
                        aria-hidden="true"
                      >
                        <defs>
                          <linearGradient id={`brush-${card.id}`} x1="0%" y1="0%" x2="100%" y2="0%">
                            <stop offset="0%" stopColor="#073F8E" />
                            <stop offset="50%" stopColor="#0B57BD" />
                            <stop offset="100%" stopColor="#08459B" />
                          </linearGradient>
                        </defs>
                        <path
                          d="M24,10 L432,7 L454,23 L438,34 L458,50 L440,66 L450,77 L426,82 L28,83 L4,71 L20,57 L2,42 L22,27 L6,15 Z"
                          fill={`url(#brush-${card.id})`}
                        />
                        <path
                          d="M0,37 L38,37 M424,24 L460,24 M2,66 L36,66"
                          stroke="#0D5FC7"
                          strokeWidth="4"
                          strokeLinecap="round"
                        />
                      </svg>
                      <span
                        className="relative z-10 font-bold text-[#FFE600] leading-tight truncate max-w-full"
                        style={{
                          fontSize: card.personName.length > 18 ? '3.35cqw' : '4.25cqw',
                          textShadow: '0 2px 6px rgba(0,18,56,0.55)',
                        }}
                      >
                        “{card.personName}”
                      </span>
                    </div>

                    <span
                      className="font-bold text-[#081D4A] mt-[1.5%] leading-none"
                      style={{ fontSize: '2.75cqw' }}
                    >
                      এর
                    </span>

                    {/* Gift Box + Splashes + Oversized "শুভ জন্মদিন" */}
                    <div className="relative w-full flex items-center justify-center mt-[1%]">
                      {/* Decorative 3D SVG Gift Box */}
                      <svg
                        viewBox="0 0 110 115"
                        className="w-[21%] shrink-0 -mr-[3%] drop-shadow-[0_5px_8px_rgba(10,35,90,0.28)]"
                        aria-hidden="true"
                      >
                        <g transform="rotate(-9 55 58)">
                          <rect x="16" y="34" width="76" height="64" rx="8" fill="#0B5ED7" />
                          <rect x="8" y="22" width="92" height="19" rx="6" fill="#2587FF" />
                          <rect x="46" y="22" width="16" height="76" fill="#FACC15" />
                          <rect x="16" y="58" width="76" height="12" fill="#FACC15" />
                          <ellipse
                            cx="42"
                            cy="16"
                            rx="14"
                            ry="7"
                            transform="rotate(-20 42 16)"
                            fill="none"
                            stroke="#FFD85E"
                            strokeWidth="6"
                          />
                          <ellipse
                            cx="66"
                            cy="16"
                            rx="14"
                            ry="7"
                            transform="rotate(20 66 16)"
                            fill="none"
                            stroke="#FFD85E"
                            strokeWidth="6"
                          />
                          <circle cx="54" cy="20" r="6" fill="#F59E0B" />
                        </g>
                      </svg>

                      {/* Layered Display "শুভ জন্মদিন" */}
                      <div className="relative flex flex-col items-center leading-none">
                        {/* Confetti accents */}
                        <span
                          aria-hidden="true"
                          className="absolute -right-[8%] top-[8%] w-[2.4cqw] h-[0.8cqw] rounded-full bg-[#0B5ED7] -rotate-25"
                        />
                        <span
                          aria-hidden="true"
                          className="absolute -right-[11%] top-[24%] w-[2.8cqw] h-[0.9cqw] rounded-full bg-[#FACC15] -rotate-6"
                        />
                        <span
                          aria-hidden="true"
                          className="absolute -right-[7%] top-[39%] w-[2cqw] h-[0.75cqw] rounded-full bg-[#16A34A] rotate-12"
                        />

                        <span
                          className="font-bold text-[#0B4EA2] tracking-tight"
                          style={{
                            fontSize: '9.2cqw',
                            lineHeight: 0.92,
                            WebkitTextStroke: '0.5cqw #FFFFFF',
                            paintOrder: 'stroke fill',
                          }}
                        >
                          শুভ
                        </span>
                        <span
                          className="font-bold text-[#E11D1D] tracking-tight -mt-[1.2%]"
                          style={{
                            fontSize: '8.1cqw',
                            lineHeight: 0.98,
                            WebkitTextStroke: '0.55cqw #FFFFFF',
                            paintOrder: 'stroke fill',
                          }}
                        >
                          জন্মদিন
                        </span>

                        {/* Curved Red Swoosh under জন্মদিন */}
                        <svg viewBox="0 0 260 28" className="w-[92%] -mt-[2%]" aria-hidden="true">
                          <path
                            d="M12,12 Q125,-2 248,22"
                            fill="none"
                            stroke="#E11D1D"
                            strokeWidth="8"
                            strokeLinecap="round"
                          />
                        </svg>
                      </div>
                    </div>

                    <p
                      className="font-bold text-[#081D4A] leading-tight mt-[1%]"
                      style={{ fontSize: '2.75cqw' }}
                    >
                      এ জানাই
                    </p>
                    <p
                      className="font-bold text-[#D91A1A] leading-tight mt-[0.5%]"
                      style={{ fontSize: '3.25cqw' }}
                    >
                      শুভেচ্ছা ও অভিনন্দন।
                    </p>
                    <svg viewBox="0 0 240 24" className="w-[74%] mt-[1%]" aria-hidden="true">
                      <path
                        d="M18,22 Q120,0 226,18 Q125,8 18,22 Z"
                        fill="#E11D1D"
                      />
                    </svg>
                  </div>

                  {/* RIGHT COLUMN: Double-Gold Portrait Frame + 3D Curved Gold Ribbon + Greeting Quote */}
                  <div className="col-span-6 flex flex-col items-center">
                    <div className="relative w-[92%] -mt-[16%]">
                      {/* Beveled Metallic Gold Double Frame */}
                      <div
                        className="rounded-[2.4cqw] p-[2.4%] shadow-[0_12px_28px_rgba(12,34,76,0.28)]"
                        style={{
                          background:
                            'linear-gradient(135deg, #FFF1AA 0%, #D49A2A 28%, #FFF5C4 55%, #B87D14 85%, #F6DF87 100%)',
                        }}
                      >
                        <div className="rounded-[2cqw] p-[1.2%] bg-[#9E6B13]">
                          <div className="aspect-[3/3.85] rounded-[1.8cqw] overflow-hidden bg-[#E0F4FF]">
                            {card.photoUrl ? (
                              <SafeImage
                                src={card.photoUrl}
                                alt={card.personName}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-[#0B4EA2] font-bold text-[12cqw]">
                                {card.personName.slice(0, 1) || '★'}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* 3D Curved Golden Ribbon Wrapping Bottom Edge of Portrait */}
                      <svg
                        viewBox="0 0 420 120"
                        className="pointer-events-none absolute -left-[3%] -right-[5%] -bottom-[5%] w-[108%] drop-shadow-[0_6px_12px_rgba(0,0,0,0.28)]"
                        aria-hidden="true"
                      >
                        <defs>
                          <linearGradient id={`rib-${card.id}`} x1="0%" y1="0%" x2="100%" y2="50%">
                            <stop offset="0%" stopColor="#D49825" />
                            <stop offset="32%" stopColor="#FFF2AC" />
                            <stop offset="62%" stopColor="#D79E28" />
                            <stop offset="88%" stopColor="#FCE488" />
                            <stop offset="100%" stopColor="#AA7312" />
                          </linearGradient>
                        </defs>
                        <path
                          d="M6,58 C125,115 265,-24 414,26 L412,110 C272,48 132,158 6,102 Z"
                          fill={`url(#rib-${card.id})`}
                        />
                      </svg>
                    </div>

                    {/* Greeting Text Below Portrait */}
                    <div className="w-full px-[3%] mt-[7.5%] text-center flex flex-col items-center">
                      <p
                        className="font-bold text-[#092256] leading-[1.32] line-clamp-5"
                        style={{
                          fontSize: card.greetingText.length > 105 ? '2.35cqw' : '2.7cqw',
                        }}
                      >
                        {card.greetingText}
                      </p>

                      {/* Gold Divider with 4-point Diamond Star */}
                      <div className="w-[82%] flex items-center justify-center gap-[4%] mt-[4%]">
                        <span className="h-[1.5px] flex-1 bg-gradient-to-r from-transparent via-[#C89228] to-[#C89228]" />
                        <span className="w-[2cqw] h-[2cqw] rotate-45 bg-gradient-to-br from-[#FFF09C] to-[#C89228] shrink-0" />
                        <span className="h-[1.5px] flex-1 bg-gradient-to-l from-transparent via-[#C89228] to-[#C89228]" />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Bottom Curved Deep Navy & Gold Footer Banner */}
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[14.5%] z-20 flex flex-col items-center justify-end">
                  {/* "শুভেচ্ছান্তে:-" Metallic Gold Pill Badge */}
                  <div
                    className="relative z-30 -mb-[2.3%] px-[4.8%] py-[0.65%] rounded-full border-[1.5px] border-[#FFF7C8] shadow-md font-bold text-[#091E48] leading-tight"
                    style={{
                      fontSize: '2.85cqw',
                      background:
                        'linear-gradient(180deg, #FFF1A8 0%, #E4AD3A 55%, #BE851B 100%)',
                    }}
                  >
                    শুভেচ্ছান্তে:-
                  </div>

                  {/* Curved Deep Navy Footer Container */}
                  <div
                    className="w-[77%] h-[78%] rounded-t-[5cqw] border-t-[3px] border-[#E5B44A] shadow-[0_-4px_16px_rgba(7,27,68,0.3)] flex items-center justify-center px-[5%] pt-[1.8%]"
                    style={{
                      background:
                        'linear-gradient(90deg, #071B44 0%, #0D3682 50%, #071B44 100%)',
                    }}
                  >
                    <p
                      className="font-bold text-white text-center truncate max-w-full tracking-tight"
                      style={{ fontSize: '3.9cqw' }}
                    >
                      {union.name}
                    </p>
                  </div>
                </div>
              </div>

              {/* Action Buttons: Download, Share, Copy, WhatsApp (& Delete for Admin) */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDownloadCard(card)}
                  disabled={downloadingId === card.id}
                  className="flex-1 min-w-[110px] min-h-[44px] px-4 py-2 rounded-2xl bg-gradient-to-r from-[#087A82] to-[#13B4BC] text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-sm hover:brightness-105 cursor-pointer disabled:opacity-60"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>{downloadingId === card.id ? 'তৈরি হচ্ছে...' : 'ডাউনলোড'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleShare(card)}
                  className="min-h-[44px] px-3.5 py-2 rounded-2xl border border-teal-200 dark:border-teal-800 bg-white dark:bg-[#121D22] text-[#111C1E] dark:text-[#EDF7F7] font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
                >
                  <Share2 className="w-4 h-4 text-[#0E9AA3]" />
                  <span>শেয়ার</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleCopyText(card)}
                  className="min-h-[44px] px-3.5 py-2 rounded-2xl border border-teal-200 dark:border-teal-800 bg-white dark:bg-[#121D22] text-[#111C1E] dark:text-[#EDF7F7] font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 hover:bg-teal-50 dark:hover:bg-teal-950/40 cursor-pointer"
                >
                  <Copy className="w-4 h-4 text-[#0E9AA3]" />
                  <span>কপি</span>
                </button>

                <a
                  href={formatWhatsAppHref('', buildBirthdayShareText(card))}
                  onClick={() => {
                    void copyTextToClipboard(buildBirthdayShareText(card)).then((ok) => {
                      if (ok) {
                        onToast(
                          'success',
                          'বার্তা কপি হয়েছে! হোয়াটসঅ্যাপে ইমোজি না দেখা গেলে Paste (Ctrl+V) করুন।'
                        );
                      }
                    });
                  }}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-3.5 py-2 rounded-2xl bg-[#16A34A] text-white font-semibold text-xs flex items-center justify-center hover:bg-[#15803D]"
                >
                  WhatsApp
                </a>

                {canEdit && (
                  <button
                    type="button"
                    onClick={() => handleDelete(card.id)}
                    className="min-h-[44px] min-w-[44px] rounded-2xl border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 flex items-center justify-center hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                    aria-label="মুছে ফেলুন"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
};
