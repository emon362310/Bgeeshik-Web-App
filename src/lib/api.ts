export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const isSafeRetryable = method === 'GET' || method === 'HEAD';
  const maxAttempts = isSafeRetryable ? 3 : 1;

  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 14_000) : null;

    try {
      const res = await fetch(url, {
        ...options,
        headers,
        credentials: 'include',
        signal: options.signal ?? controller?.signal,
      });

      if (timeoutId) clearTimeout(timeoutId);

      // Retry transient upstream 502/503/504 errors on GET requests
      if (isSafeRetryable && (res.status === 502 || res.status === 503 || res.status === 504) && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, attempt * 450));
        continue;
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new ApiError(data?.error || 'সার্ভারে একটি ত্রুটি ঘটেছে।', res.status);
      }
      return data as T;
    } catch (err: unknown) {
      if (timeoutId) clearTimeout(timeoutId);
      lastError = err;
      // Do not retry explicit HTTP 4xx/5xx ApiErrors
      if (err instanceof ApiError) {
        throw err;
      }
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, attempt * 450));
        continue;
      }
    }
  }

  if (lastError instanceof Error) {
    if (lastError.name === 'AbortError') {
      throw new Error('সার্ভার রেসপন্স সময়সীমা অতিক্রম করেছে। অনুগ্রহ করে পুনরায় চেষ্টা করুন।');
    }
    throw lastError;
  }
  throw new Error('সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।');
}

const BN_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

const BN_DIGIT_CHARS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBengaliDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => BN_DIGIT_CHARS[Number(d)] ?? d);
}

export function toAsciiPhoneDigits(raw: string): string {
  return String(raw || '').replace(/[০-৯]/g, (d) => BN_DIGITS[d] ?? d);
}

export function formatWhatsAppHref(phone: string, text?: string): string {
  const digits = toAsciiPhoneDigits(phone).replace(/[^\d]/g, '');
  const normalized = digits.startsWith('01') ? `88${digits}` : digits;
  const base = normalized ? `https://wa.me/${normalized}` : 'https://wa.me/';
  if (text) {
    return `${base}?text=${encodeURIComponent(text)}`;
  }
  return base;
}

export function readFileAsResizedDataUrl(file: File, maxDim = 960, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('ফাইল পড়া সম্ভব হয়নি।'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('সঠিক ছবি নির্বাচন করুন।'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function formatBdt(amount: number): string {
  return `৳${Number(amount || 0).toLocaleString('en-US')}`;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below for restricted iframe contexts
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

