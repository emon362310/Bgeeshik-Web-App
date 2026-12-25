import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import {
  decryptCredential,
  encryptCredential,
  hashPassword,
  isSafeHttpUrl,
  isSafeImageSource,
  type StoredAttendanceTeacher,
  type StoredUser,
  store,
  verifyPassword,
} from './src/server/store.ts';
import type { AttendanceStatus, TeacherApprovalStatus } from './src/types/bagishik.ts';

const PORT = 3000;
const USER_COOKIE_NAME = 'bagishik_session';
const ADMIN_COOKIE_NAME = 'bagishik_main_admin';

const FALLBACK_SESSION_SEED =
  process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
  process.env.MAIN_ADMIN_PASSCODE?.trim();

// Session signing key: read from env, or derive consistently from server secret, else ephemeral dev key
const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : FALLBACK_SESSION_SEED
    ? crypto.createHmac('sha256', FALLBACK_SESSION_SEED).update('bagishik-session-secret').digest('hex')
    : crypto.randomBytes(32).toString('hex');

interface SessionPayload {
  sub: string;
  type: 'user' | 'main_admin';
  exp: number;
}

function signToken(payload: SessionPayload): string {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyToken(token: string | undefined, expectedType: 'user' | 'main_admin'): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  if (!data || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as SessionPayload;
    if (parsed.type !== expectedType) return null;
    if (typeof parsed.exp !== 'number' || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

function setSessionCookie(res: Response, name: string, token: string, maxAgeMs: number): void {
  res.cookie(name, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    maxAge: maxAgeMs,
    path: '/',
  });
}

function clearSessionCookie(res: Response, name: string): void {
  res.clearCookie(name, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
  });
}

const BENGALI_TO_ASCII_DIGITS: Record<string, string> = {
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

function normalizePhone(raw: string): string {
  const ascii = String(raw || '').replace(/[০-৯]/g, (d) => BENGALI_TO_ASCII_DIGITS[d] ?? d);
  return ascii.replace(/[^\d+]/g, '').trim();
}

function verifyCsrf(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  const hasCustomHeader = req.get('x-requested-with') === 'XMLHttpRequest';
  const origin = req.get('origin');
  const host = req.get('x-forwarded-host') || req.get('host');
  let originMatches = false;
  if (origin && host) {
    try {
      originMatches = new URL(origin).host === host;
    } catch {
      originMatches = false;
    }
  }
  if (!hasCustomHeader && !originMatches) {
    res.status(403).json({ error: 'নিরাপত্তা যাচাই ব্যর্থ হয়েছে। অনুগ্রহ করে পেজটি রিফ্রেশ করুন।' });
    return;
  }
  next();
}

interface AuthedRequest extends Request {
  currentUser?: StoredUser;
}

async function resolveAuthedUser(req: AuthedRequest, res: Response): Promise<StoredUser | null> {
  const token = req.cookies?.[USER_COOKIE_NAME] as string | undefined;
  const payload = verifyToken(token, 'user');
  if (!payload) {
    res.status(401).json({ error: 'অনুগ্রহ করে পুনরায় লগইন করুন।' });
    return null;
  }
  await store.ensureUserSessionReady(payload.sub);
  let state = store.getState();
  let user = state.users.find((u) => u.id === payload.sub);
  if (!user) {
    await store.ensureUserSessionReady(payload.sub, true);
    state = store.getState();
    user = state.users.find((u) => u.id === payload.sub);
  }
  if (!user) {
    clearSessionCookie(res, USER_COOKIE_NAME);
    res.status(401).json({ error: 'ব্যবহারকারী খুঁজে পাওয়া যায়নি।' });
    return null;
  }
  const union = state.unions.find((u) => u.id === user.unionId);
  if (!union || union.isBlocked || user.isBlocked) {
    clearSessionCookie(res, USER_COOKIE_NAME);
    res.status(403).json({
      error: 'আপনার ইউনিয়ন বা অ্যাকাউন্ট সাময়িকভাবে মেইন এডমিন দ্বারা ব্লক করা হয়েছে।',
    });
    return null;
  }
  if (user.approvalStatus === 'pending') {
    clearSessionCookie(res, USER_COOKIE_NAME);
    res.status(403).json({
      error: 'আপনার ইউজার অ্যাকাউন্টটি এখনো মেইন এডমিনের অনুমোদনের অপেক্ষায় রয়েছে। অনুমোদনের পর লগইন করতে পারবেন।',
    });
    return null;
  }
  if (user.approvalStatus === 'rejected') {
    clearSessionCookie(res, USER_COOKIE_NAME);
    res.status(403).json({
      error: 'আপনার ইউজার অ্যাকাউন্ট আবেদনটি মেইন এডমিন কর্তৃক বাতিল করা হয়েছে।',
    });
    return null;
  }
  return user;
}

async function requireUserAuth(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await resolveAuthedUser(req, res);
    if (!user) return;
    req.currentUser = user;
    next();
  } catch (err) {
    next(err);
  }
}

async function requireUnionManager(req: AuthedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await resolveAuthedUser(req, res);
    if (!user) return;
    if (user.role !== 'union_admin' && user.role !== 'sub_admin') {
      res.status(403).json({ error: 'শুধুমাত্র ইউনিয়ন এডমিন বা সাব-এডমিন এই পরিবর্তন করতে পারবেন।' });
      return;
    }
    req.currentUser = user;
    next();
  } catch (err) {
    next(err);
  }
}

function requireMainAdminAuth(req: Request, res: Response, next: NextFunction): void {
  const token = req.cookies?.[ADMIN_COOKIE_NAME] as string | undefined;
  const payload = verifyToken(token, 'main_admin');
  if (!payload) {
    res.status(401).json({ error: 'মেইন এডমিন লগইন প্রয়োজন।' });
    return;
  }
  next();
}

export function createApiApp(): Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(cookieParser());
  app.use(express.json({ limit: '10mb' }));
  app.use('/api', verifyCsrf, (_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    next();
  });

  // --------------------------------------------------------------------------
  // PUBLIC BOOTSTRAP & AUTH ROUTES
  // --------------------------------------------------------------------------

  app.get('/api/bootstrap', async (req, res) => {
    const force = req.query.refresh === '1';
    await store.ensureBootstrapReady(force);
    res.json(store.getPublicBootstrap());
  });

  app.get('/api/auth/me', async (req, res) => {
    const token = req.cookies?.[USER_COOKIE_NAME] as string | undefined;
    const payload = verifyToken(token, 'user');
    if (!payload) {
      res.json({ user: null });
      return;
    }
    await store.ensureUserSessionReady(payload.sub);
    let state = store.getState();
    let user = state.users.find((u) => u.id === payload.sub);
    if (!user) {
      await store.ensureUserSessionReady(payload.sub, true);
      state = store.getState();
      user = state.users.find((u) => u.id === payload.sub);
    }
    if (!user) {
      clearSessionCookie(res, USER_COOKIE_NAME);
      res.json({ user: null });
      return;
    }
    const union = state.unions.find((u) => u.id === user.unionId);
    if (!union || union.isBlocked || user.isBlocked) {
      clearSessionCookie(res, USER_COOKIE_NAME);
      res.json({
        user: null,
        blockedMessage: 'আপনার ইউনিয়ন বা অ্যাকাউন্ট সাময়িকভাবে মেইন এডমিন দ্বারা ব্লক করা হয়েছে।',
      });
      return;
    }
    if (user.approvalStatus === 'pending') {
      clearSessionCookie(res, USER_COOKIE_NAME);
      res.json({
        user: null,
        blockedMessage:
          'আপনার ইউজার অ্যাকাউন্টটি এখনো মেইন এডমিনের অনুমোদনের অপেক্ষায় রয়েছে। অনুমোদন হলে লগইন করতে পারবেন।',
      });
      return;
    }
    if (user.approvalStatus === 'rejected') {
      clearSessionCookie(res, USER_COOKIE_NAME);
      res.json({
        user: null,
        blockedMessage: 'আপনার ইউজার অ্যাকাউন্ট আবেদনটি মেইন এডমিন কর্তৃক বাতিল করা হয়েছে।',
      });
      return;
    }
    res.json({ user: store.sanitizeUser(user) });
  });

  app.post('/api/auth/register-union', async (req, res) => {
    const { unionId, name, designation, phone, photoUrl, password, confirmPassword } = req.body || {};
    const cleanPhone = normalizePhone(phone);
    const cleanName = String(name || '').trim();
    const cleanDesignation = String(designation || '').trim();
    const cleanPhoto = String(photoUrl || '').trim();

    if (!unionId || !cleanName || !cleanDesignation || !password) {
      res.status(400).json({ error: 'অনুগ্রহ করে সকল প্রয়োজনীয় ঘর সঠিকভাবে পূরণ করুন।' });
      return;
    }
    if (!cleanPhone || cleanPhone.replace(/[^\d]/g, '').length < 6) {
      res.status(400).json({ error: 'অনুগ্রহ করে সঠিক মোবাইল নাম্বার দিন।' });
      return;
    }
    if (cleanPhoto && !isSafeImageSource(cleanPhoto)) {
      res.status(400).json({ error: 'ছবির ফরম্যাট সঠিক নয়।' });
      return;
    }
    if (String(password).length < 6) {
      res.status(400).json({ error: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' });
      return;
    }
    if (password !== confirmPassword) {
      res.status(400).json({ error: 'পাসওয়ার্ড এবং কনফার্ম পাসওয়ার্ড মেলেনি।' });
      return;
    }

    await store.ensureUsersDirectoryReady();
    const state = store.getState();
    const union = state.unions.find((u) => u.id === unionId);
    if (!union) {
      res.status(404).json({ error: 'নির্বাচিত ইউনিয়ন খুঁজে পাওয়া যায়নি।' });
      return;
    }
    if (union.isBlocked) {
      res.status(403).json({ error: 'এই ইউনিয়নটি সাময়িকভাবে ব্লক করা রয়েছে।' });
      return;
    }
    const existingAdmin = state.users.find((u) => u.unionId === unionId && u.role === 'union_admin');
    if (existingAdmin) {
      res.status(409).json({
        error: 'এই ইউনিয়ন ইতিমধ্যে রেজিস্টার করা হয়েছে। অনুগ্রহ করে ইউজার হিসেবে রেজিস্টার করুন অথবা লগইন করুন।',
      });
      return;
    }
    if (state.users.some((u) => u.phone === cleanPhone)) {
      res.status(409).json({ error: 'এই মোবাইল নাম্বার দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট রয়েছে।' });
      return;
    }

    const newUser: StoredUser = {
      id: crypto.randomUUID(),
      unionId,
      name: cleanName,
      designation: cleanDesignation,
      phone: cleanPhone,
      photoUrl: cleanPhoto,
      passwordHash: hashPassword(String(password)),
      encryptedCredential: encryptCredential(String(password)),
      role: 'union_admin',
      approvalStatus: 'approved',
      isBlocked: false,
      createdAt: new Date().toISOString(),
    };

    const supaUserRes = await store.upsertUserInSupabase(newUser);
    if (!supaUserRes.ok) {
      res.status(500).json({ error: supaUserRes.error || 'Supabase-এ অ্যাকাউন্ট সংরক্ষণ ব্যর্থ হয়েছে।' });
      return;
    }
    const updatedUnion = { ...union, isClaimed: true };
    const supaUnionRes = await store.upsertUnionInSupabase(updatedUnion);
    if (!supaUnionRes.ok) {
      await store.deleteRowFromSupabase('users', newUser.id);
      res.status(500).json({ error: supaUnionRes.error || 'Supabase-এ ইউনিয়ন আপডেট ব্যর্থ হয়েছে।' });
      return;
    }

    union.isClaimed = true;
    state.users.push(newUser);
    await store.seedDefaultPoliciesForUnion(unionId);
    store.saveLocalOnly();

    const token = signToken({
      sub: newUser.id,
      type: 'user',
      exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
    });
    setSessionCookie(res, USER_COOKIE_NAME, token, 30 * 24 * 60 * 60 * 1000);
    res.status(201).json({ user: store.sanitizeUser(newUser) });
  });

  app.post('/api/auth/register-user', async (req, res) => {
    const { unionId, name, designation, phone, photoUrl, password, confirmPassword } = req.body || {};
    const cleanPhone = normalizePhone(phone);
    const cleanName = String(name || '').trim();
    const cleanDesignation = String(designation || '').trim();
    const cleanPhoto = String(photoUrl || '').trim();

    if (!unionId || !cleanName || !cleanDesignation || !password) {
      res.status(400).json({ error: 'অনুগ্রহ করে পদবীসহ সকল প্রয়োজনীয় তথ্য সঠিকভাবে পূরণ করুন।' });
      return;
    }
    if (!cleanPhone || cleanPhone.replace(/[^\d]/g, '').length < 6) {
      res.status(400).json({ error: 'অনুগ্রহ করে সঠিক মোবাইল নাম্বার দিন।' });
      return;
    }
    if (cleanPhoto && !isSafeImageSource(cleanPhoto)) {
      res.status(400).json({ error: 'ছবির ফরম্যাট সঠিক নয়।' });
      return;
    }
    if (String(password).length < 6) {
      res.status(400).json({ error: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' });
      return;
    }
    if (password !== confirmPassword) {
      res.status(400).json({ error: 'পাসওয়ার্ড এবং কনফার্ম পাসওয়ার্ড মেলেনি।' });
      return;
    }

    await store.ensureUsersDirectoryReady();
    const state = store.getState();
    const union = state.unions.find((u) => u.id === unionId);
    if (!union) {
      res.status(404).json({ error: 'নির্বাচিত ইউনিয়ন খুঁজে পাওয়া যায়নি।' });
      return;
    }
    if (union.isBlocked) {
      res.status(403).json({ error: 'এই ইউনিয়নটি সাময়িকভাবে ব্লক করা রয়েছে।' });
      return;
    }
    const existingByPhone = state.users.find((u) => u.phone === cleanPhone);
    if (existingByPhone) {
      res.status(409).json({
        error:
          existingByPhone.approvalStatus === 'pending'
            ? 'এই মোবাইল নাম্বার দিয়ে ইতিমধ্যে একটি ইউজার আবেদন মেইন এডমিনের অনুমোদনের অপেক্ষায় রয়েছে।'
            : 'এই মোবাইল নাম্বার দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট রয়েছে।',
      });
      return;
    }

    const newUser: StoredUser = {
      id: crypto.randomUUID(),
      unionId,
      name: cleanName,
      designation: cleanDesignation,
      phone: cleanPhone,
      photoUrl: cleanPhoto,
      passwordHash: hashPassword(String(password)),
      encryptedCredential: encryptCredential(String(password)),
      role: 'user',
      approvalStatus: 'pending',
      isBlocked: false,
      createdAt: new Date().toISOString(),
    };

    const supaUnionRes = await store.upsertUnionInSupabase(union);
    if (!supaUnionRes.ok) {
      res.status(500).json({ error: supaUnionRes.error || 'Supabase-এ ইউনিয়ন যাচাই ব্যর্থ হয়েছে।' });
      return;
    }
    const supaUserRes = await store.upsertUserInSupabase(newUser);
    if (!supaUserRes.ok) {
      res.status(500).json({ error: supaUserRes.error || 'Supabase-এ অ্যাকাউন্ট সংরক্ষণ ব্যর্থ হয়েছে।' });
      return;
    }

    state.users.push(newUser);
    store.saveLocalOnly();

    res.status(201).json({
      pendingApproval: true,
      message:
        'আপনার ইউজার রেজিস্ট্রেশন আবেদনটি মেইন এডমিন প্যানেলে পাঠানো হয়েছে। মেইন এডমিন অনুমোদন করলে লগইন করতে পারবেন।',
      user: store.sanitizeUser(newUser),
    });
  });

  app.post('/api/auth/login', async (req, res) => {
    const { loginType, unionId, phone, password } = req.body || {};
    const cleanPhone = normalizePhone(phone);

    if (!unionId || !cleanPhone || !password) {
      res.status(400).json({ error: 'ইউনিয়ন, সঠিক মোবাইল নাম্বার এবং পাসওয়ার্ড দিন।' });
      return;
    }

    await store.ensureUsersDirectoryReady();
    const state = store.getState();
    const union = state.unions.find((u) => u.id === unionId);
    if (!union) {
      res.status(404).json({ error: 'ইউনিয়ন খুঁজে পাওয়া যায়নি।' });
      return;
    }
    if (union.isBlocked) {
      res.status(403).json({ error: 'এই ইউনিয়নটি সাময়িকভাবে মেইন এডমিন দ্বারা ব্লক করা হয়েছে।' });
      return;
    }

    const user = state.users.find((u) => u.phone === cleanPhone && u.unionId === unionId);
    if (!user || !verifyPassword(String(password), user.passwordHash)) {
      res.status(401).json({ error: 'মোবাইল নাম্বার অথবা পাসওয়ার্ড সঠিক নয়।' });
      return;
    }

    if (loginType === 'union' && user.role !== 'union_admin' && user.role !== 'sub_admin') {
      res.status(403).json({ error: 'এই অ্যাকাউন্টটি ইউনিয়ন এডমিন অ্যাকাউন্ট নয়। অনুগ্রহ করে ইউজার লগইন ব্যবহার করুন।' });
      return;
    }

    if (user.approvalStatus === 'pending') {
      res.status(403).json({
        error:
          'আপনার ইউজার অ্যাকাউন্টটি এখনো মেইন এডমিনের অনুমোদনের অপেক্ষায় রয়েছে। অনুমোদন হলে লগইন করতে পারবেন।',
        approvalStatus: 'pending',
      });
      return;
    }

    if (user.approvalStatus === 'rejected') {
      res.status(403).json({
        error: 'আপনার ইউজার অ্যাকাউন্ট আবেদনটি মেইন এডমিন কর্তৃক বাতিল করা হয়েছে।',
        approvalStatus: 'rejected',
      });
      return;
    }

    if (user.isBlocked) {
      res.status(403).json({ error: 'আপনার অ্যাকাউন্টটি সাময়িকভাবে ব্লক করা হয়েছে।' });
      return;
    }

    const token = signToken({
      sub: user.id,
      type: 'user',
      exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
    });
    setSessionCookie(res, USER_COOKIE_NAME, token, 30 * 24 * 60 * 60 * 1000);
    res.json({ user: store.sanitizeUser(user) });
  });

  app.post('/api/auth/logout', (_req, res) => {
    clearSessionCookie(res, USER_COOKIE_NAME);
    res.json({ ok: true });
  });

  app.post('/api/auth/forgot-password', async (req, res) => {
    const cleanPhone = normalizePhone(req.body?.phone);
    if (!cleanPhone) {
      res.status(400).json({ error: 'আপনার নিবন্ধিত মোবাইল নাম্বার লিখুন।' });
      return;
    }

    await store.refreshFromSupabase(true);
    const state = store.getState();
    const user = state.users.find((u) => u.phone === cleanPhone);
    if (!user) {
      res.status(404).json({ error: 'এই মোবাইল নাম্বার দিয়ে কোনো অ্যাকাউন্ট খুঁজে পাওয়া যায়নি।' });
      return;
    }
    if (user.approvalStatus === 'pending') {
      res.status(403).json({
        error:
          'আপনার ইউজার অ্যাকাউন্টটি এখনো মেইন এডমিনের অনুমোদনের অপেক্ষায় রয়েছে। অনুমোদনের পর পাসওয়ার্ড রিসেট করতে পারবেন।',
      });
      return;
    }
    const union = state.unions.find((u) => u.id === user.unionId);
    const uniqueCode = `BGK-${crypto.randomInt(100000, 999999)}`;

    const resetReq = {
      id: crypto.randomUUID(),
      userId: user.id,
      unionId: user.unionId,
      unionName: union?.name || 'বাগীশিক ইউনিয়ন',
      userName: user.name,
      phone: user.phone,
      uniqueCode,
      status: 'pending' as const,
      createdAt: new Date().toISOString(),
    };

    const supaRes = await store.upsertPasswordResetInSupabase(resetReq);
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'রিসেট রিকোয়েস্ট সংরক্ষণ করা যায়নি।' });
      return;
    }

    state.passwordResetRequests.unshift(resetReq);
    store.saveLocalOnly();

    res.status(201).json({
      request: resetReq,
      adminWhatsapp: state.globalSettings.adminWhatsapp,
    });
  });

  // --------------------------------------------------------------------------
  // UNION DASHBOARD & WORKSPACE ROUTES
  // --------------------------------------------------------------------------

  app.get('/api/union/dashboard', requireUserAuth, async (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    await store.ensureUnionReady(user.unionId);
    const dashboard = store.getUnionDashboard(user.unionId);
    if (!dashboard) {
      res.status(404).json({ error: 'ইউনিয়ন তথ্য পাওয়া যায়নি।' });
      return;
    }
    res.json(dashboard);
  });

  app.patch('/api/union/profile', requireUnionManager, async (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const { name, logoUrl } = req.body || {};
    const state = store.getState();
    const union = state.unions.find((u) => u.id === user.unionId);
    if (!union) {
      res.status(404).json({ error: 'ইউনিয়ন পাওয়া যায়নি।' });
      return;
    }
    if (name !== undefined && String(name).trim()) {
      union.name = String(name).trim();
    }
    if (logoUrl !== undefined && String(logoUrl).trim()) {
      if (!isSafeImageSource(String(logoUrl))) {
        res.status(400).json({ error: 'লোগোর ছবির ফরম্যাট সঠিক নয়।' });
        return;
      }
      union.logoUrl = String(logoUrl).trim();
    }
    await store.upsertUnionInSupabase(union);
    store.saveLocalOnly();
    res.json({ union });
  });

  app.patch('/api/union/contact', requireUnionManager, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const { contactFacebook, contactWhatsapp, contactEmergency } = req.body || {};
    const state = store.getState();
    const union = state.unions.find((u) => u.id === user.unionId);
    if (!union) {
      res.status(404).json({ error: 'ইউনিয়ন পাওয়া যায়নি।' });
      return;
    }
    if (contactFacebook !== undefined) {
      if (!isSafeHttpUrl(String(contactFacebook))) {
        res.status(400).json({ error: 'সঠিক ফেসবুক লিংক দিন।' });
        return;
      }
      union.contactFacebook = String(contactFacebook).trim();
    }
    if (contactWhatsapp !== undefined) {
      union.contactWhatsapp = String(contactWhatsapp).trim();
    }
    if (contactEmergency !== undefined) {
      union.contactEmergency = String(contactEmergency).trim();
    }
    store.persist();
    res.json({ union });
  });

  // Policies
  app.post('/api/union/policies', requireUnionManager, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const { title, description, stepNumber } = req.body || {};
    if (!String(title || '').trim() || !String(description || '').trim()) {
      res.status(400).json({ error: 'শিরোনাম ও বিবরণ লিখুন।' });
      return;
    }
    const state = store.getState();
    const existing = state.policies.filter((p) => p.unionId === user.unionId);
    const nextStep = Number(stepNumber) || existing.length + 1;
    const item = {
      id: crypto.randomUUID(),
      unionId: user.unionId,
      stepNumber: nextStep,
      title: String(title).trim(),
      description: String(description).trim(),
    };
    state.policies.push(item);
    store.persist();
    res.status(201).json({ policy: item });
  });

  app.patch('/api/union/policies/:id', requireUnionManager, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const state = store.getState();
    const item = state.policies.find((p) => p.id === req.params.id && p.unionId === user.unionId);
    if (!item) {
      res.status(404).json({ error: 'নীতিমালা খুঁজে পাওয়া যায়নি।' });
      return;
    }
    if (req.body?.title !== undefined) item.title = String(req.body.title).trim();
    if (req.body?.description !== undefined) item.description = String(req.body.description).trim();
    if (req.body?.stepNumber !== undefined) item.stepNumber = Number(req.body.stepNumber) || item.stepNumber;
    store.persist();
    res.json({ policy: item });
  });

  app.delete('/api/union/policies/:id', requireUnionManager, async (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const state = store.getState();
    const idx = state.policies.findIndex((p) => p.id === req.params.id && p.unionId === user.unionId);
    if (idx === -1) {
      res.status(404).json({ error: 'নীতিমালা পাওয়া যায়নি।' });
      return;
    }
    await store.deleteRowFromSupabase('union_policies', req.params.id);
    state.policies.splice(idx, 1);
    store.saveLocalOnly();
    res.json({ ok: true });
  });

  // Birthday Cards
  app.post('/api/union/birthday-cards', requireUnionManager, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const { personName, designation, greetingText, photoUrl } = req.body || {};
    if (!String(personName || '').trim() || !String(designation || '').trim() || !String(greetingText || '').trim()) {
      res.status(400).json({ error: 'নাম, পদবী এবং শুভেচ্ছা বার্তা লিখুন।' });
      return;
    }
    if (photoUrl && !isSafeImageSource(String(photoUrl))) {
      res.status(400).json({ error: 'ছবির ফরম্যাট সঠিক নয়।' });
      return;
    }
    const item = {
      id: crypto.randomUUID(),
      unionId: user.unionId,
      personName: String(personName).trim(),
      designation: String(designation).trim(),
      greetingText: String(greetingText).trim(),
      photoUrl: String(photoUrl || '').trim(),
      createdAt: new Date().toISOString(),
    };
    store.getState().birthdayCards.unshift(item);
    store.persist();
    res.status(201).json({ card: item });
  });

  app.delete('/api/union/birthday-cards/:id', requireUnionManager, async (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const state = store.getState();
    const idx = state.birthdayCards.findIndex((c) => c.id === req.params.id && c.unionId === user.unionId);
    if (idx === -1) {
      res.status(404).json({ error: 'কার্ড পাওয়া যায়নি।' });
      return;
    }
    await store.deleteRowFromSupabase('union_birthday_cards', req.params.id);
    state.birthdayCards.splice(idx, 1);
    store.saveLocalOnly();
    res.json({ ok: true });
  });

  // Gallery
  app.post('/api/union/gallery', requireUnionManager, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const { imageUrl, caption } = req.body || {};
    if (!String(imageUrl || '').trim() || !isSafeImageSource(String(imageUrl))) {
      res.status(400).json({ error: 'সঠিক ছবি আপলোড করুন।' });
      return;
    }
    const item = {
      id: crypto.randomUUID(),
      unionId: user.unionId,
      imageUrl: String(imageUrl).trim(),
      caption: String(caption || '').trim(),
      createdAt: new Date().toISOString(),
    };
    store.getState().gallery.unshift(item);
    store.persist();
    res.status(201).json({ item });
  });

  app.delete('/api/union/gallery/:id', requireUnionManager, async (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const state = store.getState();
    const idx = state.gallery.findIndex((g) => g.id === req.params.id && g.unionId === user.unionId);
    if (idx === -1) {
      res.status(404).json({ error: 'ছবি পাওয়া যায়নি।' });
      return;
    }
    await store.deleteRowFromSupabase('union_gallery', req.params.id);
    state.gallery.splice(idx, 1);
    store.saveLocalOnly();
    res.json({ ok: true });
  });

  // Monthly Fees
  app.post('/api/union/monthly-fees', requireUnionManager, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const { memberName, phone, monthName, year, amount, status } = req.body || {};
    if (!String(memberName || '').trim() || !String(monthName || '').trim()) {
      res.status(400).json({ error: 'সদস্যের নাম ও মাস নির্বাচন করুন।' });
      return;
    }
    const item = {
      id: crypto.randomUUID(),
      unionId: user.unionId,
      memberName: String(memberName).trim(),
      phone: normalizePhone(phone || ''),
      monthName: String(monthName).trim(),
      year: Number(year) || new Date().getFullYear(),
      amount: Math.max(0, Number(amount) || 0),
      status: status === 'paid' ? ('paid' as const) : ('due' as const),
      updatedAt: new Date().toISOString(),
    };
    store.getState().monthlyFees.unshift(item);
    store.persist();
    res.status(201).json({ fee: item });
  });

  app.patch('/api/union/monthly-fees/:id', requireUnionManager, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const state = store.getState();
    const item = state.monthlyFees.find((f) => f.id === req.params.id && f.unionId === user.unionId);
    if (!item) {
      res.status(404).json({ error: 'তথ্য পাওয়া যায়নি।' });
      return;
    }
    if (req.body?.memberName !== undefined) item.memberName = String(req.body.memberName).trim();
    if (req.body?.phone !== undefined) item.phone = normalizePhone(req.body.phone);
    if (req.body?.monthName !== undefined) item.monthName = String(req.body.monthName).trim();
    if (req.body?.year !== undefined) item.year = Number(req.body.year) || item.year;
    if (req.body?.amount !== undefined) item.amount = Math.max(0, Number(req.body.amount) || 0);
    if (req.body?.status === 'paid' || req.body?.status === 'due') item.status = req.body.status;
    item.updatedAt = new Date().toISOString();
    store.persist();
    res.json({ fee: item });
  });

  app.delete('/api/union/monthly-fees/:id', requireUnionManager, async (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const state = store.getState();
    const idx = state.monthlyFees.findIndex((f) => f.id === req.params.id && f.unionId === user.unionId);
    if (idx === -1) {
      res.status(404).json({ error: 'তথ্য পাওয়া যায়নি।' });
      return;
    }
    await store.deleteRowFromSupabase('union_monthly_fees', req.params.id);
    state.monthlyFees.splice(idx, 1);
    store.saveLocalOnly();
    res.json({ ok: true });
  });

  // Meetings & Schedules
  app.post('/api/union/meetings', requireUnionManager, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const { title, scheduleType, meetingDate, meetingTime, venue, agenda, isCompleted } = req.body || {};
    if (!String(title || '').trim() || !String(meetingDate || '').trim() || !String(venue || '').trim()) {
      res.status(400).json({ error: 'শিরোনাম, তারিখ এবং স্থান উল্লেখ করুন।' });
      return;
    }
    const item = {
      id: crypto.randomUUID(),
      unionId: user.unionId,
      title: String(title).trim(),
      scheduleType: scheduleType === 'event' ? ('event' as const) : ('meeting' as const),
      meetingDate: String(meetingDate).trim(),
      meetingTime: String(meetingTime || '').trim(),
      venue: String(venue).trim(),
      agenda: String(agenda || '').trim(),
      isCompleted: Boolean(isCompleted),
      createdAt: new Date().toISOString(),
    };
    store.getState().meetings.unshift(item);
    store.persist();
    res.status(201).json({ meeting: item });
  });

  app.patch('/api/union/meetings/:id', requireUnionManager, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const state = store.getState();
    const item = state.meetings.find((m) => m.id === req.params.id && m.unionId === user.unionId);
    if (!item) {
      res.status(404).json({ error: 'সিডিউল পাওয়া যায়নি।' });
      return;
    }
    if (req.body?.title !== undefined) item.title = String(req.body.title).trim();
    if (req.body?.scheduleType === 'meeting' || req.body?.scheduleType === 'event') {
      item.scheduleType = req.body.scheduleType;
    }
    if (req.body?.meetingDate !== undefined) item.meetingDate = String(req.body.meetingDate).trim();
    if (req.body?.meetingTime !== undefined) item.meetingTime = String(req.body.meetingTime).trim();
    if (req.body?.venue !== undefined) item.venue = String(req.body.venue).trim();
    if (req.body?.agenda !== undefined) item.agenda = String(req.body.agenda).trim();
    if (req.body?.isCompleted !== undefined) item.isCompleted = Boolean(req.body.isCompleted);
    store.persist();
    res.json({ meeting: item });
  });

  app.delete('/api/union/meetings/:id', requireUnionManager, async (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const state = store.getState();
    const idx = state.meetings.findIndex((m) => m.id === req.params.id && m.unionId === user.unionId);
    if (idx === -1) {
      res.status(404).json({ error: 'সিডিউল পাওয়া যায়নি।' });
      return;
    }
    await store.deleteRowFromSupabase('union_meetings', req.params.id);
    state.meetings.splice(idx, 1);
    store.saveLocalOnly();
    res.json({ ok: true });
  });

  // Union Committee Members
  app.post('/api/union/members', requireUnionManager, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const { name, designation, bloodGroup, phone, photoUrl } = req.body || {};
    if (!String(name || '').trim() || !String(designation || '').trim() || !String(phone || '').trim()) {
      res.status(400).json({ error: 'সদস্যের নাম, পদবী এবং মোবাইল নাম্বার দিন।' });
      return;
    }
    if (photoUrl && !isSafeImageSource(String(photoUrl))) {
      res.status(400).json({ error: 'ছবির ফরম্যাট সঠিক নয়।' });
      return;
    }
    const item = {
      id: crypto.randomUUID(),
      unionId: user.unionId,
      name: String(name).trim(),
      designation: String(designation).trim(),
      bloodGroup: String(bloodGroup || 'O+').trim(),
      phone: normalizePhone(phone),
      photoUrl: String(photoUrl || '').trim(),
      createdAt: new Date().toISOString(),
    };
    store.getState().members.unshift(item);
    store.persist();
    res.status(201).json({ member: item });
  });

  app.patch('/api/union/members/:id', requireUnionManager, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const state = store.getState();
    const item = state.members.find(
      (m) => m.id === req.params.id && m.unionId === user.unionId
    );
    if (!item) {
      res.status(404).json({ error: 'সদস্য পাওয়া যায়নি।' });
      return;
    }
    if (req.body?.name !== undefined) {
      const nextName = String(req.body.name).trim();
      if (!nextName) {
        res.status(400).json({ error: 'সদস্যের নাম লিখুন।' });
        return;
      }
      item.name = nextName;
    }
    if (req.body?.designation !== undefined) {
      const nextDesignation = String(req.body.designation).trim();
      if (!nextDesignation) {
        res.status(400).json({ error: 'সদস্যের পদবী লিখুন।' });
        return;
      }
      item.designation = nextDesignation;
    }
    if (req.body?.bloodGroup !== undefined) {
      item.bloodGroup = String(req.body.bloodGroup).trim() || item.bloodGroup;
    }
    if (req.body?.phone !== undefined) {
      const nextPhone = normalizePhone(req.body.phone);
      if (!nextPhone) {
        res.status(400).json({ error: 'সঠিক মোবাইল নাম্বার দিন।' });
        return;
      }
      item.phone = nextPhone;
    }
    if (req.body?.photoUrl !== undefined) {
      const pUrl = String(req.body.photoUrl).trim();
      if (pUrl && !isSafeImageSource(pUrl)) {
        res.status(400).json({ error: 'ছবির ফরম্যাট সঠিক নয়।' });
        return;
      }
      item.photoUrl = pUrl;
    }
    store.persist();
    res.json({ member: item });
  });

  app.delete('/api/union/members/:id', requireUnionManager, async (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const state = store.getState();
    const idx = state.members.findIndex((m) => m.id === req.params.id && m.unionId === user.unionId);
    if (idx === -1) {
      res.status(404).json({ error: 'সদস্য পাওয়া যায়নি।' });
      return;
    }
    await store.deleteRowFromSupabase('union_members', req.params.id);
    state.members.splice(idx, 1);
    store.saveLocalOnly();
    res.json({ ok: true });
  });

  // Trainers (প্রশিক্ষক)
  app.post('/api/union/trainers', requireUnionManager, async (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const { name, photoUrl, schoolName, studyingIn, phone } = req.body || {};
    if (!String(name || '').trim() || !String(schoolName || '').trim() || !String(studyingIn || '').trim() || !String(phone || '').trim()) {
      res.status(400).json({ error: 'প্রশিক্ষকের নাম, স্কুল, শ্রেণি/কিসে পড়ে এবং মোবাইল নাম্বার দিন।' });
      return;
    }
    const cleanPhone = normalizePhone(phone);
    if (!cleanPhone) {
      res.status(400).json({ error: 'সঠিক মোবাইল নাম্বার দিন।' });
      return;
    }
    const cleanPhoto = String(photoUrl || '').trim();
    if (cleanPhoto && !isSafeImageSource(cleanPhoto)) {
      res.status(400).json({ error: 'ছবির ফরম্যাট সঠিক নয়।' });
      return;
    }
    const item = {
      id: crypto.randomUUID(),
      unionId: user.unionId,
      name: String(name).trim(),
      photoUrl: cleanPhoto,
      schoolName: String(schoolName).trim(),
      studyingIn: String(studyingIn).trim(),
      phone: cleanPhone,
      createdAt: new Date().toISOString(),
    };
    await store.flushSync();
    const supaRes = await store.upsertTrainerInSupabase(item);
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'Supabase-এ প্রশিক্ষক সংরক্ষণ করা যায়নি।' });
      return;
    }
    store.getState().trainers.unshift(item);
    store.saveLocalOnly();
    res.status(201).json({ trainer: item });
  });

  app.patch('/api/union/trainers/:id', requireUnionManager, async (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    await store.flushSync();
    let state = store.getState();
    let item = state.trainers.find((tr) => tr.id === req.params.id && tr.unionId === user.unionId);
    if (!item) {
      await store.ensureUnionReady(user.unionId);
      state = store.getState();
      item = state.trainers.find((tr) => tr.id === req.params.id && tr.unionId === user.unionId);
    }
    if (!item) {
      res.status(404).json({ error: 'প্রশিক্ষকের তথ্য পাওয়া যায়নি।' });
      return;
    }
    const updated = { ...item };
    if (req.body?.name !== undefined) {
      const nextName = String(req.body.name).trim();
      if (!nextName) {
        res.status(400).json({ error: 'প্রশিক্ষকের নাম লিখুন।' });
        return;
      }
      updated.name = nextName;
    }
    if (req.body?.schoolName !== undefined) {
      const nextSchool = String(req.body.schoolName).trim();
      if (!nextSchool) {
        res.status(400).json({ error: 'কোন স্কুলের শিক্ষার্থী তা লিখুন।' });
        return;
      }
      updated.schoolName = nextSchool;
    }
    if (req.body?.studyingIn !== undefined) {
      const nextStudy = String(req.body.studyingIn).trim();
      if (!nextStudy) {
        res.status(400).json({ error: 'কিসে পড়ে তা লিখুন।' });
        return;
      }
      updated.studyingIn = nextStudy;
    }
    if (req.body?.phone !== undefined) {
      const nextPhone = normalizePhone(req.body.phone);
      if (!nextPhone) {
        res.status(400).json({ error: 'সঠিক মোবাইল নাম্বার দিন।' });
        return;
      }
      updated.phone = nextPhone;
    }
    if (req.body?.photoUrl !== undefined) {
      const pUrl = String(req.body.photoUrl).trim();
      if (pUrl && !isSafeImageSource(pUrl)) {
        res.status(400).json({ error: 'ছবির ফরম্যাট সঠিক নয়।' });
        return;
      }
      updated.photoUrl = pUrl;
    }
    const supaRes = await store.upsertTrainerInSupabase(updated);
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'Supabase-এ প্রশিক্ষক আপডেট করা যায়নি।' });
      return;
    }
    Object.assign(item, updated);
    store.saveLocalOnly();
    res.json({ trainer: item });
  });

  app.delete('/api/union/trainers/:id', requireUnionManager, async (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    await store.flushSync();
    let state = store.getState();
    let idx = state.trainers.findIndex((tr) => tr.id === req.params.id && tr.unionId === user.unionId);
    if (idx === -1) {
      await store.ensureUnionReady(user.unionId);
      state = store.getState();
      idx = state.trainers.findIndex((tr) => tr.id === req.params.id && tr.unionId === user.unionId);
    }
    if (idx === -1) {
      res.status(404).json({ error: 'প্রশিক্ষকের তথ্য পাওয়া যায়নি।' });
      return;
    }
    const delRes = await store.deleteRowFromSupabase('union_trainers', req.params.id);
    if (!delRes.ok) {
      res.status(500).json({ error: delRes.error || 'প্রশিক্ষকের তথ্য মুছে ফেলা যায়নি।' });
      return;
    }
    state.trainers.splice(idx, 1);
    store.saveLocalOnly();
    res.json({ ok: true });
  });

  // Schools & Students
  app.post('/api/union/schools', requireUnionManager, async (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const { schoolName, teacherOne, teacherTwo, address } = req.body || {};
    if (!String(schoolName || '').trim() || !String(teacherOne || '').trim()) {
      res.status(400).json({ error: 'স্কুলের নাম এবং অন্তত একজন শিক্ষকের নাম লিখুন।' });
      return;
    }
    const item = {
      id: crypto.randomUUID(),
      unionId: user.unionId,
      schoolName: String(schoolName).trim(),
      teacherOne: String(teacherOne).trim(),
      teacherTwo: String(teacherTwo || '').trim(),
      address: String(address || '').trim(),
      createdAt: new Date().toISOString(),
    };
    await store.flushSync();
    const supaRes = await store.upsertSchoolInSupabase(item);
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'Supabase-এ স্কুল সংরক্ষণ করা যায়নি।' });
      return;
    }
    store.getState().schools.unshift(item);
    store.saveLocalOnly();
    res.status(201).json({ school: item });
  });

  app.delete('/api/union/schools/:id', requireUnionManager, async (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    await store.flushSync();
    let state = store.getState();
    let idx = state.schools.findIndex((s) => s.id === req.params.id && s.unionId === user.unionId);
    if (idx === -1) {
      await store.refreshFromSupabase(true);
      state = store.getState();
      idx = state.schools.findIndex((s) => s.id === req.params.id && s.unionId === user.unionId);
    }
    if (idx === -1) {
      res.status(404).json({ error: 'স্কুল পাওয়া যায়নি।' });
      return;
    }
    const delRes = await store.deleteSchoolInSupabase(req.params.id);
    if (!delRes.ok) {
      res.status(500).json({ error: delRes.error || 'ডাটাবেজ থেকে স্কুল ডিলিট করা যায়নি।' });
      return;
    }
    state.schools.splice(idx, 1);
    state.students = state.students.filter((st) => st.schoolId !== req.params.id);
    state.attendanceTeachers = state.attendanceTeachers.filter((t) => t.schoolId !== req.params.id);
    state.attendanceRecords = state.attendanceRecords.filter((r) => r.schoolId !== req.params.id);
    store.saveLocalOnly();
    res.json({ ok: true });
  });

  app.post('/api/union/students', requireUnionManager, async (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const { schoolId, name, className, guardianPhone, photoUrl } = req.body || {};
    if (!schoolId || !String(name || '').trim() || !String(className || '').trim() || !String(guardianPhone || '').trim()) {
      res.status(400).json({ error: 'শিক্ষার্থীর নাম, শ্রেণি এবং অভিভাবকের নাম্বার দিন।' });
      return;
    }
    let state = store.getState();
    let school = state.schools.find((s) => s.id === schoolId && s.unionId === user.unionId);
    if (!school) {
      await store.ensureUnionReady(user.unionId, true);
      state = store.getState();
      school = state.schools.find((s) => s.id === schoolId && s.unionId === user.unionId);
    }
    if (!school) {
      res.status(404).json({ error: 'স্কুল পাওয়া যায়নি।' });
      return;
    }
    if (photoUrl && !isSafeImageSource(String(photoUrl))) {
      res.status(400).json({ error: 'ছবির ফরম্যাট সঠিক নয়।' });
      return;
    }
    const item = {
      id: crypto.randomUUID(),
      unionId: user.unionId,
      schoolId,
      name: String(name).trim(),
      className: String(className).trim(),
      guardianPhone: normalizePhone(guardianPhone),
      photoUrl: String(photoUrl || '').trim(),
      createdAt: new Date().toISOString(),
    };
    const supaRes = await store.upsertStudentInSupabase(item);
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'Supabase-এ শিক্ষার্থী সংরক্ষণ করা যায়নি।' });
      return;
    }
    state.students.unshift(item);
    store.saveLocalOnly();
    res.status(201).json({ student: item });
  });

  app.patch('/api/union/students/:id', requireUnionManager, async (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    await store.flushSync();
    let state = store.getState();
    let item = state.students.find((s) => s.id === req.params.id && s.unionId === user.unionId);
    if (!item) {
      await store.ensureUnionReady(user.unionId, true);
      state = store.getState();
      item = state.students.find((s) => s.id === req.params.id && s.unionId === user.unionId);
    }
    if (!item) {
      res.status(404).json({ error: 'শিক্ষার্থী পাওয়া যায়নি।' });
      return;
    }
    const updated = { ...item };
    if (req.body?.schoolId !== undefined && req.body.schoolId !== item.schoolId) {
      const targetSchool = state.schools.find((s) => s.id === req.body.schoolId && s.unionId === user.unionId);
      if (!targetSchool) {
        res.status(404).json({ error: 'নির্বাচিত স্কুল পাওয়া যায়নি।' });
        return;
      }
      updated.schoolId = targetSchool.id;
    }
    if (req.body?.name !== undefined) {
      const nextName = String(req.body.name).trim();
      if (!nextName) {
        res.status(400).json({ error: 'শিক্ষার্থীর নাম লিখুন।' });
        return;
      }
      updated.name = nextName;
    }
    if (req.body?.className !== undefined) {
      const nextClass = String(req.body.className).trim();
      if (!nextClass) {
        res.status(400).json({ error: 'শ্রেণি লিখুন।' });
        return;
      }
      updated.className = nextClass;
    }
    if (req.body?.guardianPhone !== undefined) {
      const nextPhone = normalizePhone(req.body.guardianPhone);
      if (!nextPhone) {
        res.status(400).json({ error: 'অভিভাবকের সঠিক মোবাইল নাম্বার দিন।' });
        return;
      }
      updated.guardianPhone = nextPhone;
    }
    if (req.body?.photoUrl !== undefined) {
      const pUrl = String(req.body.photoUrl).trim();
      if (pUrl && !isSafeImageSource(pUrl)) {
        res.status(400).json({ error: 'ছবির ফরম্যাট সঠিক নয়।' });
        return;
      }
      updated.photoUrl = pUrl;
    }
    const supaRes = await store.upsertStudentInSupabase(updated);
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'Supabase-এ শিক্ষার্থীর তথ্য আপডেট করা যায়নি।' });
      return;
    }
    Object.assign(item, updated);
    store.saveLocalOnly();
    res.json({ student: item });
  });

  app.delete('/api/union/students/:id', requireUnionManager, async (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const state = store.getState();
    const idx = state.students.findIndex((s) => s.id === req.params.id && s.unionId === user.unionId);
    if (idx === -1) {
      res.status(404).json({ error: 'শিক্ষার্থী পাওয়া যায়নি।' });
      return;
    }
    await store.deleteRowFromSupabase('school_students', req.params.id);
    state.students.splice(idx, 1);
    store.saveLocalOnly();
    res.json({ ok: true });
  });

  // Events
  app.post('/api/union/events', requireUnionManager, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const { title, description, eventDate, photos, isCompleted } = req.body || {};
    if (!String(title || '').trim() || !String(description || '').trim()) {
      res.status(400).json({ error: 'ইভেন্টের শিরোনাম ও বিস্তারিত বিবরণ লিখুন।' });
      return;
    }
    const safePhotos = Array.isArray(photos)
      ? photos.filter((p) => typeof p === 'string' && isSafeImageSource(p)).slice(0, 8)
      : [];

    const item = {
      id: crypto.randomUUID(),
      unionId: user.unionId,
      title: String(title).trim(),
      description: String(description).trim(),
      eventDate: String(eventDate || new Date().toISOString().slice(0, 10)),
      photos: safePhotos,
      isCompleted: isCompleted !== undefined ? Boolean(isCompleted) : true,
      createdAt: new Date().toISOString(),
    };
    store.getState().events.unshift(item);
    store.persist();
    res.status(201).json({ event: item });
  });

  app.delete('/api/union/events/:id', requireUnionManager, async (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const state = store.getState();
    const idx = state.events.findIndex((e) => e.id === req.params.id && e.unionId === user.unionId);
    if (idx === -1) {
      res.status(404).json({ error: 'ইভেন্ট পাওয়া যায়নি।' });
      return;
    }
    await store.unlinkEventTransactionsInSupabase(req.params.id);
    await store.deleteRowFromSupabase('union_events', req.params.id);
    state.events.splice(idx, 1);
    for (const tx of state.transactions) {
      if (tx.eventId === req.params.id) {
        tx.eventId = null;
      }
    }
    store.saveLocalOnly();
    res.json({ ok: true });
  });

  // Transactions (Finance)
  app.post('/api/union/transactions', requireUnionManager, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const { eventId, batchId, txType, category, sourceOrPurpose, remarks, amount, txDate } = req.body || {};
    if (!String(sourceOrPurpose || '').trim() || Number(amount) <= 0) {
      res.status(400).json({ error: 'সঠিক খাত/উৎস এবং টাকার পরিমাণ লিখুন।' });
      return;
    }
    const state = store.getState();
    let validEventId: string | null = null;
    if (eventId) {
      const ev = state.events.find((e) => e.id === eventId && e.unionId === user.unionId);
      if (ev) validEventId = ev.id;
    }
    const validCategories = ['event', 'donation', 'monthly_fee', 'other'] as const;
    const chosenCategory = validCategories.includes(category) ? category : validEventId ? 'event' : 'other';

    const item = {
      id: crypto.randomUUID(),
      unionId: user.unionId,
      eventId: validEventId,
      batchId: batchId ? String(batchId) : null,
      txType: txType === 'expense' ? ('expense' as const) : ('income' as const),
      category: chosenCategory,
      sourceOrPurpose: String(sourceOrPurpose).trim(),
      remarks: String(remarks || '').trim(),
      amount: Math.max(0, Number(amount)),
      txDate: String(txDate || new Date().toISOString().slice(0, 10)),
      createdAt: new Date().toISOString(),
    };
    state.transactions.unshift(item);
    store.persist();
    res.status(201).json({ transaction: item });
  });

  app.post('/api/union/transactions/batch', requireUnionManager, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const { eventId, category, txDate, entries } = req.body || {};
    if (!Array.isArray(entries) || entries.length === 0) {
      res.status(400).json({ error: 'কমপক্ষে একটি আয় অথবা ব্যয়ের হিসাব যুক্ত করুন।' });
      return;
    }

    const validEntries = entries
      .map((entry: { txType?: string; sourceOrPurpose?: string; amount?: number; remarks?: string }) => ({
        txType: entry?.txType === 'expense' ? ('expense' as const) : ('income' as const),
        sourceOrPurpose: String(entry?.sourceOrPurpose || '').trim(),
        remarks: String(entry?.remarks || '').trim(),
        amount: Math.max(0, Number(entry?.amount) || 0),
      }))
      .filter((e) => e.sourceOrPurpose.length > 0 && e.amount > 0);

    if (validEntries.length === 0) {
      res.status(400).json({ error: 'সঠিক বিবরণ এবং টাকার পরিমাণ লিখুন।' });
      return;
    }

    const state = store.getState();
    let validEventId: string | null = null;
    if (eventId) {
      const ev = state.events.find((e) => e.id === eventId && e.unionId === user.unionId);
      if (ev) validEventId = ev.id;
    }
    const validCategories = ['event', 'donation', 'monthly_fee', 'other'] as const;
    const chosenCategory = validCategories.includes(category) ? category : validEventId ? 'event' : 'other';
    const batchId = crypto.randomUUID();
    const dateStr = String(txDate || new Date().toISOString().slice(0, 10));
    const now = new Date().toISOString();

    const created = validEntries.map((entry) => ({
      id: crypto.randomUUID(),
      unionId: user.unionId,
      eventId: validEventId,
      batchId,
      txType: entry.txType,
      category: chosenCategory,
      sourceOrPurpose: entry.sourceOrPurpose,
      remarks: entry.remarks,
      amount: entry.amount,
      txDate: dateStr,
      createdAt: now,
    }));

    // Prepend newest batch entries while keeping entry order intuitive
    for (let i = created.length - 1; i >= 0; i--) {
      state.transactions.unshift(created[i]);
    }
    store.persist();
    res.status(201).json({ batchId, transactions: created });
  });

  app.patch('/api/union/transactions/:id', requireUnionManager, (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const state = store.getState();
    const tx = state.transactions.find((t) => t.id === req.params.id && t.unionId === user.unionId);
    if (!tx) {
      res.status(404).json({ error: 'লেনদেন পাওয়া যায়নি।' });
      return;
    }
    if (req.body?.txType === 'income' || req.body?.txType === 'expense') tx.txType = req.body.txType;
    if (req.body?.sourceOrPurpose !== undefined) tx.sourceOrPurpose = String(req.body.sourceOrPurpose).trim();
    if (req.body?.remarks !== undefined) tx.remarks = String(req.body.remarks || '').trim();
    if (req.body?.amount !== undefined) tx.amount = Math.max(0, Number(req.body.amount) || 0);
    if (req.body?.txDate !== undefined) tx.txDate = String(req.body.txDate).trim();
    if (req.body?.category !== undefined) {
      const validCategories = ['event', 'donation', 'monthly_fee', 'other'];
      if (validCategories.includes(req.body.category)) tx.category = req.body.category;
    }
    if (req.body?.eventId !== undefined) {
      tx.eventId = req.body.eventId || null;
    }
    store.persist();
    res.json({ transaction: tx });
  });

  app.delete('/api/union/transactions/:id', requireUnionManager, async (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const state = store.getState();
    const idx = state.transactions.findIndex((t) => t.id === req.params.id && t.unionId === user.unionId);
    if (idx === -1) {
      res.status(404).json({ error: 'লেনদেন পাওয়া যায়নি।' });
      return;
    }
    await store.deleteRowFromSupabase('union_transactions', req.params.id);
    state.transactions.splice(idx, 1);
    store.saveLocalOnly();
    res.json({ ok: true });
  });

  // Union Sub-Admin Management
  app.patch('/api/union/users/:id/sub-admin', requireUnionManager, async (req: AuthedRequest, res) => {
    const actor = req.currentUser!;
    await store.refreshFromSupabase(true);
    const state = store.getState();
    const target = state.users.find((u) => u.id === req.params.id && u.unionId === actor.unionId);
    if (!target) {
      res.status(404).json({ error: 'ব্যবহারকারী পাওয়া যায়নি।' });
      return;
    }
    if (target.role === 'union_admin') {
      res.status(400).json({ error: 'মূল ইউনিয়ন এডমিনের রোল পরিবর্তন করা যাবে না।' });
      return;
    }
    if (target.approvalStatus === 'pending' || target.approvalStatus === 'rejected') {
      res.status(400).json({
        error: 'মেইন এডমিন কর্তৃক ইউজার অনুমোদন করার পরই কেবল সাব-এডমিন করা যাবে।',
      });
      return;
    }
    const prevRole = target.role;
    target.role = req.body?.makeSubAdmin ? 'sub_admin' : 'user';
    const supaRes = await store.upsertUserInSupabase(target);
    if (!supaRes.ok) {
      target.role = prevRole;
      res.status(500).json({ error: supaRes.error || 'Supabase-এ আপডেট ব্যর্থ হয়েছে।' });
      return;
    }
    store.saveLocalOnly();
    res.json({ user: store.sanitizeUser(target) });
  });

  // --------------------------------------------------------------------------
  // COMPLETELY SEPARATE MAIN ADMIN PANEL ROUTES (/api/main-admin/*)
  // --------------------------------------------------------------------------

  app.get('/api/main-admin/status', async (req, res) => {
    await store.ensureBootstrapReady();
    const envPasscode = process.env.MAIN_ADMIN_PASSCODE?.trim();
    const state = store.getState();
    const claimed = Boolean(envPasscode) || Boolean(state.mainAdminPasscodeHash);
    const token = req.cookies?.[ADMIN_COOKIE_NAME] as string | undefined;
    const authed = verifyToken(token, 'main_admin') !== null;
    res.json({
      claimed,
      envConfigured: Boolean(envPasscode),
      hasCustomHash: Boolean(state.mainAdminPasscodeHash),
      authenticated: authed,
      supabaseConnected: store.isSupabaseConnected(),
    });
  });

  app.post('/api/main-admin/claim', async (req, res) => {
    await store.refreshFromSupabase(true);
    const envPasscode = process.env.MAIN_ADMIN_PASSCODE?.trim();
    const state = store.getState();
    if (envPasscode || state.mainAdminPasscodeHash) {
      res.status(409).json({ error: 'মেইন এডমিন পাসওয়ার্ড ইতিমধ্যে সেট করা হয়েছে।' });
      return;
    }
    const { passcode } = req.body || {};
    if (!passcode || String(passcode).length < 6) {
      res.status(400).json({ error: 'কমপক্ষে ৬ অক্ষরের শক্তিশালী পাসওয়ার্ড দিন।' });
      return;
    }
    state.mainAdminPasscodeHash = hashPassword(String(passcode));
    await store.upsertAppSettingsInSupabase();
    store.saveLocalOnly();

    const token = signToken({
      sub: 'main_admin',
      type: 'main_admin',
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    });
    setSessionCookie(res, ADMIN_COOKIE_NAME, token, 7 * 24 * 60 * 60 * 1000);
    res.status(201).json({ ok: true });
  });

  app.post('/api/main-admin/login', async (req, res) => {
    const { passcode } = req.body || {};
    if (!passcode) {
      res.status(400).json({ error: 'পাসওয়ার্ড দিন।' });
      return;
    }
    await store.ensureBootstrapReady();
    const envPasscode = process.env.MAIN_ADMIN_PASSCODE?.trim();
    const state = store.getState();

    let valid = false;
    if (state.mainAdminPasscodeHash) {
      valid = verifyPassword(String(passcode), state.mainAdminPasscodeHash);
    } else if (envPasscode) {
      const a = Buffer.from(String(passcode));
      const b = Buffer.from(envPasscode);
      valid = a.length === b.length && crypto.timingSafeEqual(a, b);
    } else {
      res.status(400).json({ error: 'প্রথমে মেইন এডমিন পাসওয়ার্ড সেটআপ করুন।' });
      return;
    }

    if (!valid) {
      res.status(401).json({ error: 'মেইন এডমিন পাসওয়ার্ড সঠিক নয়।' });
      return;
    }

    const token = signToken({
      sub: 'main_admin',
      type: 'main_admin',
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    });
    setSessionCookie(res, ADMIN_COOKIE_NAME, token, 7 * 24 * 60 * 60 * 1000);
    res.json({ ok: true });
  });

  app.post('/api/main-admin/change-password', requireMainAdminAuth, async (req, res) => {
    const { currentPassword, newPassword, confirmPassword } = req.body || {};
    const cur = String(currentPassword || '');
    const next = String(newPassword || '').trim();
    const confirm = String(confirmPassword || '').trim();

    if (!cur || !next || !confirm) {
      res.status(400).json({ error: 'বর্তমান ও নতুন পাসওয়ার্ডের সকল ঘর পূরণ করুন।' });
      return;
    }
    if (next.length < 6) {
      res.status(400).json({ error: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' });
      return;
    }
    if (next !== confirm) {
      res.status(400).json({ error: 'নতুন পাসওয়ার্ড এবং কনফার্ম পাসওয়ার্ড মেলেনি।' });
      return;
    }

    await store.refreshFromSupabase(true);
    const envPasscode = process.env.MAIN_ADMIN_PASSCODE?.trim();
    const state = store.getState();

    let currentValid = false;
    if (state.mainAdminPasscodeHash) {
      currentValid = verifyPassword(cur, state.mainAdminPasscodeHash);
    } else if (envPasscode) {
      const a = Buffer.from(cur);
      const b = Buffer.from(envPasscode);
      currentValid = a.length === b.length && crypto.timingSafeEqual(a, b);
    }

    if (!currentValid) {
      res.status(401).json({ error: 'বর্তমান মেইন এডমিন পাসওয়ার্ড সঠিক নয়।' });
      return;
    }

    state.mainAdminPasscodeHash = hashPassword(next);
    const supaRes = await store.upsertAppSettingsInSupabase();
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'Supabase-এ পাসওয়ার্ড আপডেট ব্যর্থ হয়েছে।' });
      return;
    }
    store.saveLocalOnly();
    res.json({ ok: true, message: 'মেইন এডমিন পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে!' });
  });

  app.post('/api/main-admin/logout', (_req, res) => {
    clearSessionCookie(res, ADMIN_COOKIE_NAME);
    res.json({ ok: true });
  });

  app.get('/api/main-admin/overview', requireMainAdminAuth, async (req, res) => {
    const force = req.query.refresh === '1';
    const overview = await store.getFastMainAdminOverview(force);
    res.json(overview);
  });

  app.get('/api/main-admin/unions/:id', requireMainAdminAuth, async (req, res) => {
    const force = req.query.refresh === '1';
    await store.ensureUnionReady(req.params.id, force);
    const dashboard = store.getUnionDashboard(req.params.id);
    if (!dashboard) {
      res.status(404).json({ error: 'ইউনিয়ন পাওয়া যায়নি।' });
      return;
    }
    res.json(dashboard);
  });

  // Main Admin: Update Union Basic Info & Contacts
  app.patch('/api/main-admin/unions/:unionId', requireMainAdminAuth, (req, res) => {
    const state = store.getState();
    const union = state.unions.find((u) => u.id === req.params.unionId);
    if (!union) {
      res.status(404).json({ error: 'ইউনিয়ন পাওয়া যায়নি।' });
      return;
    }
    const { name, logoUrl, contactFacebook, contactWhatsapp, contactEmergency } = req.body || {};
    if (name !== undefined) {
      const trimmed = String(name).trim();
      if (!trimmed) {
        res.status(400).json({ error: 'ইউনিয়নের নাম খালি রাখা যাবে না।' });
        return;
      }
      union.name = trimmed;
    }
    if (logoUrl !== undefined) {
      const logoStr = String(logoUrl).trim();
      if (logoStr && !isSafeImageSource(logoStr)) {
        res.status(400).json({ error: 'লোগো ছবির ফরম্যাট সঠিক নয়।' });
        return;
      }
      union.logoUrl = logoStr || union.logoUrl;
    }
    if (contactFacebook !== undefined) {
      const fbStr = String(contactFacebook).trim();
      if (fbStr && !isSafeHttpUrl(fbStr)) {
        res.status(400).json({ error: 'ফেসবুক লিংকটি সঠিক http/https ইউআরএল হতে হবে।' });
        return;
      }
      union.contactFacebook = fbStr;
    }
    if (contactWhatsapp !== undefined) union.contactWhatsapp = normalizePhone(contactWhatsapp);
    if (contactEmergency !== undefined) union.contactEmergency = normalizePhone(contactEmergency);
    store.persist();
    res.json({ union });
  });

  // Main Admin: Union Members CRUD
  app.post('/api/main-admin/unions/:unionId/members', requireMainAdminAuth, (req, res) => {
    const state = store.getState();
    const union = state.unions.find((u) => u.id === req.params.unionId);
    if (!union) {
      res.status(404).json({ error: 'ইউনিয়ন পাওয়া যায়নি।' });
      return;
    }
    const { name, designation, bloodGroup, phone, photoUrl } = req.body || {};
    if (!String(name || '').trim() || !String(designation || '').trim() || !String(phone || '').trim()) {
      res.status(400).json({ error: 'সদস্যের নাম, পদবী এবং মোবাইল নাম্বার দিন।' });
      return;
    }
    if (photoUrl && !isSafeImageSource(String(photoUrl))) {
      res.status(400).json({ error: 'ছবির ফরম্যাট সঠিক নয়।' });
      return;
    }
    const item = {
      id: crypto.randomUUID(),
      unionId: union.id,
      name: String(name).trim(),
      designation: String(designation).trim(),
      bloodGroup: String(bloodGroup || 'O+').trim(),
      phone: normalizePhone(phone),
      photoUrl: String(photoUrl || '').trim(),
      createdAt: new Date().toISOString(),
    };
    state.members.unshift(item);
    store.persist();
    res.status(201).json({ member: item });
  });

  app.patch('/api/main-admin/unions/:unionId/members/:id', requireMainAdminAuth, (req, res) => {
    const state = store.getState();
    const item = state.members.find((m) => m.id === req.params.id && m.unionId === req.params.unionId);
    if (!item) {
      res.status(404).json({ error: 'সদস্য পাওয়া যায়নি।' });
      return;
    }
    if (req.body?.name !== undefined) item.name = String(req.body.name).trim() || item.name;
    if (req.body?.designation !== undefined) item.designation = String(req.body.designation).trim() || item.designation;
    if (req.body?.bloodGroup !== undefined) item.bloodGroup = String(req.body.bloodGroup).trim() || item.bloodGroup;
    if (req.body?.phone !== undefined) item.phone = normalizePhone(req.body.phone) || item.phone;
    if (req.body?.photoUrl !== undefined) {
      const pUrl = String(req.body.photoUrl).trim();
      if (pUrl && !isSafeImageSource(pUrl)) {
        res.status(400).json({ error: 'ছবির ফরম্যাট সঠিক নয়।' });
        return;
      }
      item.photoUrl = pUrl;
    }
    store.persist();
    res.json({ member: item });
  });

  app.delete('/api/main-admin/unions/:unionId/members/:id', requireMainAdminAuth, async (req, res) => {
    const state = store.getState();
    const idx = state.members.findIndex((m) => m.id === req.params.id && m.unionId === req.params.unionId);
    if (idx === -1) {
      res.status(404).json({ error: 'সদস্য পাওয়া যায়নি।' });
      return;
    }
    await store.deleteRowFromSupabase('union_members', req.params.id);
    state.members.splice(idx, 1);
    store.saveLocalOnly();
    res.json({ ok: true });
  });

  // Main Admin: Union Trainers (প্রশিক্ষক) CRUD
  app.post('/api/main-admin/unions/:unionId/trainers', requireMainAdminAuth, async (req, res) => {
    const state = store.getState();
    const union = state.unions.find((u) => u.id === req.params.unionId);
    if (!union) {
      res.status(404).json({ error: 'ইউনিয়ন পাওয়া যায়নি।' });
      return;
    }
    const { name, photoUrl, schoolName, studyingIn, phone } = req.body || {};
    if (!String(name || '').trim() || !String(schoolName || '').trim() || !String(studyingIn || '').trim() || !String(phone || '').trim()) {
      res.status(400).json({ error: 'প্রশিক্ষকের নাম, স্কুল, শ্রেণি/কিসে পড়ে এবং মোবাইল নাম্বার দিন।' });
      return;
    }
    const cleanPhone = normalizePhone(phone);
    if (!cleanPhone) {
      res.status(400).json({ error: 'সঠিক মোবাইল নাম্বার দিন।' });
      return;
    }
    const cleanPhoto = String(photoUrl || '').trim();
    if (cleanPhoto && !isSafeImageSource(cleanPhoto)) {
      res.status(400).json({ error: 'ছবির ফরম্যাট সঠিক নয়।' });
      return;
    }
    const item = {
      id: crypto.randomUUID(),
      unionId: union.id,
      name: String(name).trim(),
      photoUrl: cleanPhoto,
      schoolName: String(schoolName).trim(),
      studyingIn: String(studyingIn).trim(),
      phone: cleanPhone,
      createdAt: new Date().toISOString(),
    };
    await store.flushSync();
    const supaRes = await store.upsertTrainerInSupabase(item);
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'Supabase-এ প্রশিক্ষক সংরক্ষণ করা যায়নি।' });
      return;
    }
    state.trainers.unshift(item);
    store.saveLocalOnly();
    res.status(201).json({ trainer: item });
  });

  app.patch('/api/main-admin/unions/:unionId/trainers/:id', requireMainAdminAuth, async (req, res) => {
    await store.flushSync();
    let state = store.getState();
    let item = state.trainers.find((tr) => tr.id === req.params.id && tr.unionId === req.params.unionId);
    if (!item) {
      await store.ensureUnionReady(req.params.unionId);
      state = store.getState();
      item = state.trainers.find((tr) => tr.id === req.params.id && tr.unionId === req.params.unionId);
    }
    if (!item) {
      res.status(404).json({ error: 'প্রশিক্ষকের তথ্য পাওয়া যায়নি।' });
      return;
    }
    const updated = { ...item };
    if (req.body?.name !== undefined) {
      const nextName = String(req.body.name).trim();
      if (nextName) updated.name = nextName;
    }
    if (req.body?.schoolName !== undefined) {
      const nextSchool = String(req.body.schoolName).trim();
      if (nextSchool) updated.schoolName = nextSchool;
    }
    if (req.body?.studyingIn !== undefined) {
      const nextStudy = String(req.body.studyingIn).trim();
      if (nextStudy) updated.studyingIn = nextStudy;
    }
    if (req.body?.phone !== undefined) {
      const nextPhone = normalizePhone(req.body.phone);
      if (nextPhone) updated.phone = nextPhone;
    }
    if (req.body?.photoUrl !== undefined) {
      const pUrl = String(req.body.photoUrl).trim();
      if (pUrl && !isSafeImageSource(pUrl)) {
        res.status(400).json({ error: 'ছবির ফরম্যাট সঠিক নয়।' });
        return;
      }
      updated.photoUrl = pUrl;
    }
    const supaRes = await store.upsertTrainerInSupabase(updated);
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'Supabase-এ প্রশিক্ষক আপডেট করা যায়নি।' });
      return;
    }
    Object.assign(item, updated);
    store.saveLocalOnly();
    res.json({ trainer: item });
  });

  app.delete('/api/main-admin/unions/:unionId/trainers/:id', requireMainAdminAuth, async (req, res) => {
    await store.flushSync();
    let state = store.getState();
    let idx = state.trainers.findIndex((tr) => tr.id === req.params.id && tr.unionId === req.params.unionId);
    if (idx === -1) {
      await store.ensureUnionReady(req.params.unionId);
      state = store.getState();
      idx = state.trainers.findIndex((tr) => tr.id === req.params.id && tr.unionId === req.params.unionId);
    }
    if (idx === -1) {
      res.status(404).json({ error: 'প্রশিক্ষকের তথ্য পাওয়া যায়নি।' });
      return;
    }
    const delRes = await store.deleteRowFromSupabase('union_trainers', req.params.id);
    if (!delRes.ok) {
      res.status(500).json({ error: delRes.error || 'প্রশিক্ষকের তথ্য মুছে ফেলা যায়নি।' });
      return;
    }
    state.trainers.splice(idx, 1);
    store.saveLocalOnly();
    res.json({ ok: true });
  });

  // Main Admin: Union Schools & Students CRUD
  app.post('/api/main-admin/unions/:unionId/schools', requireMainAdminAuth, async (req, res) => {
    const state = store.getState();
    const union = state.unions.find((u) => u.id === req.params.unionId);
    if (!union) {
      res.status(404).json({ error: 'ইউনিয়ন পাওয়া যায়নি।' });
      return;
    }
    const { schoolName, teacherOne, teacherTwo, address } = req.body || {};
    if (!String(schoolName || '').trim() || !String(teacherOne || '').trim()) {
      res.status(400).json({ error: 'স্কুলের নাম এবং অন্তত একজন শিক্ষকের নাম লিখুন।' });
      return;
    }
    const item = {
      id: crypto.randomUUID(),
      unionId: union.id,
      schoolName: String(schoolName).trim(),
      teacherOne: String(teacherOne).trim(),
      teacherTwo: String(teacherTwo || '').trim(),
      address: String(address || '').trim(),
      createdAt: new Date().toISOString(),
    };
    await store.flushSync();
    const supaRes = await store.upsertSchoolInSupabase(item);
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'Supabase-এ স্কুল সংরক্ষণ করা যায়নি।' });
      return;
    }
    state.schools.unshift(item);
    store.saveLocalOnly();
    res.status(201).json({ school: item });
  });

  app.patch('/api/main-admin/unions/:unionId/schools/:id', requireMainAdminAuth, async (req, res) => {
    await store.flushSync();
    let state = store.getState();
    let item = state.schools.find((s) => s.id === req.params.id && s.unionId === req.params.unionId);
    if (!item) {
      await store.refreshFromSupabase(true);
      state = store.getState();
      item = state.schools.find((s) => s.id === req.params.id && s.unionId === req.params.unionId);
    }
    if (!item) {
      res.status(404).json({ error: 'স্কুল পাওয়া যায়নি।' });
      return;
    }
    if (req.body?.schoolName !== undefined) item.schoolName = String(req.body.schoolName).trim() || item.schoolName;
    if (req.body?.teacherOne !== undefined) item.teacherOne = String(req.body.teacherOne).trim() || item.teacherOne;
    if (req.body?.teacherTwo !== undefined) item.teacherTwo = String(req.body.teacherTwo).trim();
    if (req.body?.address !== undefined) item.address = String(req.body.address).trim();
    const supaRes = await store.upsertSchoolInSupabase(item);
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'Supabase-এ স্কুল আপডেট করা যায়নি।' });
      return;
    }
    store.saveLocalOnly();
    res.json({ school: item });
  });

  app.delete('/api/main-admin/unions/:unionId/schools/:id', requireMainAdminAuth, async (req, res) => {
    await store.flushSync();
    let state = store.getState();
    let idx = state.schools.findIndex((s) => s.id === req.params.id && s.unionId === req.params.unionId);
    if (idx === -1) {
      await store.refreshFromSupabase(true);
      state = store.getState();
      idx = state.schools.findIndex((s) => s.id === req.params.id && s.unionId === req.params.unionId);
    }
    if (idx === -1) {
      res.status(404).json({ error: 'স্কুল পাওয়া যায়নি।' });
      return;
    }
    const delRes = await store.deleteSchoolInSupabase(req.params.id);
    if (!delRes.ok) {
      res.status(500).json({ error: delRes.error || 'ডাটাবেজ থেকে স্কুল ডিলিট করা যায়নি।' });
      return;
    }
    state.schools.splice(idx, 1);
    state.students = state.students.filter((st) => st.schoolId !== req.params.id);
    state.attendanceTeachers = state.attendanceTeachers.filter((t) => t.schoolId !== req.params.id);
    state.attendanceRecords = state.attendanceRecords.filter((r) => r.schoolId !== req.params.id);
    store.saveLocalOnly();
    res.json({ ok: true });
  });

  app.post('/api/main-admin/unions/:unionId/students', requireMainAdminAuth, async (req, res) => {
    let state = store.getState();
    const { schoolId, name, className, guardianPhone, photoUrl } = req.body || {};
    if (!schoolId || !String(name || '').trim() || !String(className || '').trim() || !String(guardianPhone || '').trim()) {
      res.status(400).json({ error: 'শিক্ষার্থীর নাম, শ্রেণি এবং অভিভাবকের নাম্বার দিন।' });
      return;
    }
    let school = state.schools.find((s) => s.id === schoolId && s.unionId === req.params.unionId);
    if (!school) {
      await store.ensureUnionReady(req.params.unionId, true);
      state = store.getState();
      school = state.schools.find((s) => s.id === schoolId && s.unionId === req.params.unionId);
    }
    if (!school) {
      res.status(404).json({ error: 'স্কুল পাওয়া যায়নি।' });
      return;
    }
    if (photoUrl && !isSafeImageSource(String(photoUrl))) {
      res.status(400).json({ error: 'ছবির ফরম্যাট সঠিক নয়।' });
      return;
    }
    const item = {
      id: crypto.randomUUID(),
      unionId: req.params.unionId,
      schoolId,
      name: String(name).trim(),
      className: String(className).trim(),
      guardianPhone: normalizePhone(guardianPhone),
      photoUrl: String(photoUrl || '').trim(),
      createdAt: new Date().toISOString(),
    };
    const supaRes = await store.upsertStudentInSupabase(item);
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'Supabase-এ শিক্ষার্থী সংরক্ষণ করা যায়নি।' });
      return;
    }
    state.students.unshift(item);
    store.saveLocalOnly();
    res.status(201).json({ student: item });
  });

  app.patch('/api/main-admin/unions/:unionId/students/:id', requireMainAdminAuth, async (req, res) => {
    await store.flushSync();
    let state = store.getState();
    let item = state.students.find((s) => s.id === req.params.id && s.unionId === req.params.unionId);
    if (!item) {
      await store.ensureUnionReady(req.params.unionId, true);
      state = store.getState();
      item = state.students.find((s) => s.id === req.params.id && s.unionId === req.params.unionId);
    }
    if (!item) {
      res.status(404).json({ error: 'শিক্ষার্থী পাওয়া যায়নি।' });
      return;
    }
    const updated = { ...item };
    if (req.body?.schoolId !== undefined && req.body.schoolId !== item.schoolId) {
      const targetSchool = state.schools.find((s) => s.id === req.body.schoolId && s.unionId === req.params.unionId);
      if (!targetSchool) {
        res.status(404).json({ error: 'নির্বাচিত স্কুল পাওয়া যায়নি।' });
        return;
      }
      updated.schoolId = targetSchool.id;
    }
    if (req.body?.name !== undefined) {
      const nextName = String(req.body.name).trim();
      if (!nextName) {
        res.status(400).json({ error: 'শিক্ষার্থীর নাম লিখুন।' });
        return;
      }
      updated.name = nextName;
    }
    if (req.body?.className !== undefined) {
      const nextClass = String(req.body.className).trim();
      if (!nextClass) {
        res.status(400).json({ error: 'শ্রেণি লিখুন।' });
        return;
      }
      updated.className = nextClass;
    }
    if (req.body?.guardianPhone !== undefined) {
      const nextPhone = normalizePhone(req.body.guardianPhone);
      if (!nextPhone) {
        res.status(400).json({ error: 'অভিভাবকের সঠিক মোবাইল নাম্বার দিন।' });
        return;
      }
      updated.guardianPhone = nextPhone;
    }
    if (req.body?.photoUrl !== undefined) {
      const pUrl = String(req.body.photoUrl).trim();
      if (pUrl && !isSafeImageSource(pUrl)) {
        res.status(400).json({ error: 'ছবির ফরম্যাট সঠিক নয়।' });
        return;
      }
      updated.photoUrl = pUrl;
    }
    const supaRes = await store.upsertStudentInSupabase(updated);
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'Supabase-এ শিক্ষার্থীর তথ্য আপডেট করা যায়নি।' });
      return;
    }
    Object.assign(item, updated);
    store.saveLocalOnly();
    res.json({ student: item });
  });

  app.delete('/api/main-admin/unions/:unionId/students/:id', requireMainAdminAuth, async (req, res) => {
    const state = store.getState();
    const idx = state.students.findIndex((s) => s.id === req.params.id && s.unionId === req.params.unionId);
    if (idx === -1) {
      res.status(404).json({ error: 'শিক্ষার্থী পাওয়া যায়নি।' });
      return;
    }
    await store.deleteRowFromSupabase('school_students', req.params.id);
    state.students.splice(idx, 1);
    store.saveLocalOnly();
    res.json({ ok: true });
  });

  // Main Admin: Union Events CRUD
  app.post('/api/main-admin/unions/:unionId/events', requireMainAdminAuth, (req, res) => {
    const state = store.getState();
    const union = state.unions.find((u) => u.id === req.params.unionId);
    if (!union) {
      res.status(404).json({ error: 'ইউনিয়ন পাওয়া যায়নি।' });
      return;
    }
    const { title, description, eventDate, photos, isCompleted } = req.body || {};
    if (!String(title || '').trim() || !String(description || '').trim()) {
      res.status(400).json({ error: 'ইভেন্টের শিরোনাম ও বিবরণ লিখুন।' });
      return;
    }
    const safePhotos = Array.isArray(photos)
      ? photos.filter((p) => typeof p === 'string' && isSafeImageSource(p)).slice(0, 8)
      : [];
    const item = {
      id: crypto.randomUUID(),
      unionId: union.id,
      title: String(title).trim(),
      description: String(description).trim(),
      eventDate: String(eventDate || new Date().toISOString().slice(0, 10)),
      photos: safePhotos,
      isCompleted: isCompleted !== undefined ? Boolean(isCompleted) : true,
      createdAt: new Date().toISOString(),
    };
    state.events.unshift(item);
    store.persist();
    res.status(201).json({ event: item });
  });

  app.patch('/api/main-admin/unions/:unionId/events/:id', requireMainAdminAuth, (req, res) => {
    const state = store.getState();
    const item = state.events.find((e) => e.id === req.params.id && e.unionId === req.params.unionId);
    if (!item) {
      res.status(404).json({ error: 'ইভেন্ট পাওয়া যায়নি।' });
      return;
    }
    if (req.body?.title !== undefined) item.title = String(req.body.title).trim() || item.title;
    if (req.body?.description !== undefined) item.description = String(req.body.description).trim() || item.description;
    if (req.body?.eventDate !== undefined) item.eventDate = String(req.body.eventDate).trim() || item.eventDate;
    if (req.body?.isCompleted !== undefined) item.isCompleted = Boolean(req.body.isCompleted);
    if (Array.isArray(req.body?.photos)) {
      item.photos = req.body.photos.filter((p: unknown) => typeof p === 'string' && isSafeImageSource(p)).slice(0, 8);
    }
    store.persist();
    res.json({ event: item });
  });

  app.delete('/api/main-admin/unions/:unionId/events/:id', requireMainAdminAuth, async (req, res) => {
    const state = store.getState();
    const idx = state.events.findIndex((e) => e.id === req.params.id && e.unionId === req.params.unionId);
    if (idx === -1) {
      res.status(404).json({ error: 'ইভেন্ট পাওয়া যায়নি।' });
      return;
    }
    await store.unlinkEventTransactionsInSupabase(req.params.id);
    await store.deleteRowFromSupabase('union_events', req.params.id);
    state.events.splice(idx, 1);
    for (const tx of state.transactions) {
      if (tx.eventId === req.params.id) {
        tx.eventId = null;
      }
    }
    store.saveLocalOnly();
    res.json({ ok: true });
  });

  // Main Admin: Union Finance Transactions CRUD
  app.post('/api/main-admin/unions/:unionId/transactions', requireMainAdminAuth, (req, res) => {
    const state = store.getState();
    const union = state.unions.find((u) => u.id === req.params.unionId);
    if (!union) {
      res.status(404).json({ error: 'ইউনিয়ন পাওয়া যায়নি।' });
      return;
    }
    const { eventId, batchId, txType, category, sourceOrPurpose, remarks, amount, txDate } = req.body || {};
    if (!String(sourceOrPurpose || '').trim() || Number(amount) <= 0) {
      res.status(400).json({ error: 'সঠিক খাত/উৎস এবং টাকার পরিমাণ লিখুন।' });
      return;
    }
    let validEventId: string | null = null;
    if (eventId) {
      const ev = state.events.find((e) => e.id === eventId && e.unionId === union.id);
      if (ev) validEventId = ev.id;
    }
    const validCategories = ['event', 'donation', 'monthly_fee', 'other'] as const;
    const chosenCategory = validCategories.includes(category) ? category : validEventId ? 'event' : 'other';
    const item = {
      id: crypto.randomUUID(),
      unionId: union.id,
      eventId: validEventId,
      batchId: batchId ? String(batchId) : null,
      txType: txType === 'expense' ? ('expense' as const) : ('income' as const),
      category: chosenCategory,
      sourceOrPurpose: String(sourceOrPurpose).trim(),
      remarks: String(remarks || '').trim(),
      amount: Math.max(0, Number(amount)),
      txDate: String(txDate || new Date().toISOString().slice(0, 10)),
      createdAt: new Date().toISOString(),
    };
    state.transactions.unshift(item);
    store.persist();
    res.status(201).json({ transaction: item });
  });

  app.patch('/api/main-admin/unions/:unionId/transactions/:id', requireMainAdminAuth, (req, res) => {
    const state = store.getState();
    const tx = state.transactions.find((t) => t.id === req.params.id && t.unionId === req.params.unionId);
    if (!tx) {
      res.status(404).json({ error: 'লেনদেন পাওয়া যায়নি।' });
      return;
    }
    if (req.body?.txType === 'income' || req.body?.txType === 'expense') tx.txType = req.body.txType;
    if (req.body?.sourceOrPurpose !== undefined) tx.sourceOrPurpose = String(req.body.sourceOrPurpose).trim() || tx.sourceOrPurpose;
    if (req.body?.remarks !== undefined) tx.remarks = String(req.body.remarks || '').trim();
    if (req.body?.amount !== undefined) tx.amount = Math.max(0, Number(req.body.amount) || 0);
    if (req.body?.txDate !== undefined) tx.txDate = String(req.body.txDate).trim();
    if (req.body?.category !== undefined) {
      const validCategories = ['event', 'donation', 'monthly_fee', 'other'];
      if (validCategories.includes(req.body.category)) tx.category = req.body.category;
    }
    if (req.body?.eventId !== undefined) tx.eventId = req.body.eventId || null;
    store.persist();
    res.json({ transaction: tx });
  });

  app.delete('/api/main-admin/unions/:unionId/transactions/:id', requireMainAdminAuth, async (req, res) => {
    const state = store.getState();
    const idx = state.transactions.findIndex((t) => t.id === req.params.id && t.unionId === req.params.unionId);
    if (idx === -1) {
      res.status(404).json({ error: 'লেনদেন পাওয়া যায়নি।' });
      return;
    }
    await store.deleteRowFromSupabase('union_transactions', req.params.id);
    state.transactions.splice(idx, 1);
    store.saveLocalOnly();
    res.json({ ok: true });
  });

  // Main Admin: Union Meetings CRUD
  app.post('/api/main-admin/unions/:unionId/meetings', requireMainAdminAuth, (req, res) => {
    const state = store.getState();
    const union = state.unions.find((u) => u.id === req.params.unionId);
    if (!union) {
      res.status(404).json({ error: 'ইউনিয়ন পাওয়া যায়নি।' });
      return;
    }
    const { title, scheduleType, meetingDate, meetingTime, venue, agenda, isCompleted } = req.body || {};
    if (!String(title || '').trim() || !String(meetingDate || '').trim() || !String(venue || '').trim()) {
      res.status(400).json({ error: 'শিরোনাম, তারিখ এবং স্থান উল্লেখ করুন।' });
      return;
    }
    const item = {
      id: crypto.randomUUID(),
      unionId: union.id,
      title: String(title).trim(),
      scheduleType: scheduleType === 'event' ? ('event' as const) : ('meeting' as const),
      meetingDate: String(meetingDate).trim(),
      meetingTime: String(meetingTime || '').trim(),
      venue: String(venue).trim(),
      agenda: String(agenda || '').trim(),
      isCompleted: Boolean(isCompleted),
      createdAt: new Date().toISOString(),
    };
    state.meetings.unshift(item);
    store.persist();
    res.status(201).json({ meeting: item });
  });

  app.patch('/api/main-admin/unions/:unionId/meetings/:id', requireMainAdminAuth, (req, res) => {
    const state = store.getState();
    const item = state.meetings.find((m) => m.id === req.params.id && m.unionId === req.params.unionId);
    if (!item) {
      res.status(404).json({ error: 'সিডিউল পাওয়া যায়নি।' });
      return;
    }
    if (req.body?.title !== undefined) item.title = String(req.body.title).trim() || item.title;
    if (req.body?.scheduleType === 'meeting' || req.body?.scheduleType === 'event') item.scheduleType = req.body.scheduleType;
    if (req.body?.meetingDate !== undefined) item.meetingDate = String(req.body.meetingDate).trim() || item.meetingDate;
    if (req.body?.meetingTime !== undefined) item.meetingTime = String(req.body.meetingTime).trim();
    if (req.body?.venue !== undefined) item.venue = String(req.body.venue).trim() || item.venue;
    if (req.body?.agenda !== undefined) item.agenda = String(req.body.agenda).trim();
    if (req.body?.isCompleted !== undefined) item.isCompleted = Boolean(req.body.isCompleted);
    store.persist();
    res.json({ meeting: item });
  });

  app.delete('/api/main-admin/unions/:unionId/meetings/:id', requireMainAdminAuth, async (req, res) => {
    const state = store.getState();
    const idx = state.meetings.findIndex((m) => m.id === req.params.id && m.unionId === req.params.unionId);
    if (idx === -1) {
      res.status(404).json({ error: 'সিডিউল পাওয়া যায়নি।' });
      return;
    }
    await store.deleteRowFromSupabase('union_meetings', req.params.id);
    state.meetings.splice(idx, 1);
    store.saveLocalOnly();
    res.json({ ok: true });
  });

  // Main Admin: Union Gallery CRUD
  app.post('/api/main-admin/unions/:unionId/gallery', requireMainAdminAuth, (req, res) => {
    const state = store.getState();
    const union = state.unions.find((u) => u.id === req.params.unionId);
    if (!union) {
      res.status(404).json({ error: 'ইউনিয়ন পাওয়া যায়নি।' });
      return;
    }
    const { imageUrl, caption } = req.body || {};
    if (!String(imageUrl || '').trim() || !isSafeImageSource(String(imageUrl))) {
      res.status(400).json({ error: 'সঠিক ছবি আপলোড করুন।' });
      return;
    }
    const item = {
      id: crypto.randomUUID(),
      unionId: union.id,
      imageUrl: String(imageUrl).trim(),
      caption: String(caption || '').trim(),
      createdAt: new Date().toISOString(),
    };
    state.gallery.unshift(item);
    store.persist();
    res.status(201).json({ item });
  });

  app.patch('/api/main-admin/unions/:unionId/gallery/:id', requireMainAdminAuth, (req, res) => {
    const state = store.getState();
    const item = state.gallery.find((g) => g.id === req.params.id && g.unionId === req.params.unionId);
    if (!item) {
      res.status(404).json({ error: 'ছবি পাওয়া যায়নি।' });
      return;
    }
    if (req.body?.caption !== undefined) item.caption = String(req.body.caption).trim();
    if (req.body?.imageUrl !== undefined) {
      const img = String(req.body.imageUrl).trim();
      if (!img || !isSafeImageSource(img)) {
        res.status(400).json({ error: 'ছবির ফরম্যাট সঠিক নয়।' });
        return;
      }
      item.imageUrl = img;
    }
    store.persist();
    res.json({ item });
  });

  app.delete('/api/main-admin/unions/:unionId/gallery/:id', requireMainAdminAuth, async (req, res) => {
    const state = store.getState();
    const idx = state.gallery.findIndex((g) => g.id === req.params.id && g.unionId === req.params.unionId);
    if (idx === -1) {
      res.status(404).json({ error: 'ছবি পাওয়া যায়নি।' });
      return;
    }
    await store.deleteRowFromSupabase('union_gallery', req.params.id);
    state.gallery.splice(idx, 1);
    store.saveLocalOnly();
    res.json({ ok: true });
  });

  // Main Admin: Union Policies CRUD
  app.post('/api/main-admin/unions/:unionId/policies', requireMainAdminAuth, (req, res) => {
    const state = store.getState();
    const union = state.unions.find((u) => u.id === req.params.unionId);
    if (!union) {
      res.status(404).json({ error: 'ইউনিয়ন পাওয়া যায়নি।' });
      return;
    }
    const { title, description, stepNumber } = req.body || {};
    if (!String(title || '').trim() || !String(description || '').trim()) {
      res.status(400).json({ error: 'শিরোনাম ও বিবরণ লিখুন।' });
      return;
    }
    const count = state.policies.filter((p) => p.unionId === union.id).length;
    const item = {
      id: crypto.randomUUID(),
      unionId: union.id,
      stepNumber: Number(stepNumber) || count + 1,
      title: String(title).trim(),
      description: String(description).trim(),
    };
    state.policies.push(item);
    store.persist();
    res.status(201).json({ policy: item });
  });

  app.patch('/api/main-admin/unions/:unionId/policies/:id', requireMainAdminAuth, (req, res) => {
    const state = store.getState();
    const item = state.policies.find((p) => p.id === req.params.id && p.unionId === req.params.unionId);
    if (!item) {
      res.status(404).json({ error: 'নীতিমালা পাওয়া যায়নি।' });
      return;
    }
    if (req.body?.title !== undefined) item.title = String(req.body.title).trim() || item.title;
    if (req.body?.description !== undefined) item.description = String(req.body.description).trim() || item.description;
    if (req.body?.stepNumber !== undefined) item.stepNumber = Number(req.body.stepNumber) || item.stepNumber;
    store.persist();
    res.json({ policy: item });
  });

  app.delete('/api/main-admin/unions/:unionId/policies/:id', requireMainAdminAuth, async (req, res) => {
    const state = store.getState();
    const idx = state.policies.findIndex((p) => p.id === req.params.id && p.unionId === req.params.unionId);
    if (idx === -1) {
      res.status(404).json({ error: 'নীতিমালা পাওয়া যায়নি।' });
      return;
    }
    await store.deleteRowFromSupabase('union_policies', req.params.id);
    state.policies.splice(idx, 1);
    store.saveLocalOnly();
    res.json({ ok: true });
  });

  // Main Admin: Union Monthly Fees CRUD
  app.post('/api/main-admin/unions/:unionId/monthly-fees', requireMainAdminAuth, (req, res) => {
    const state = store.getState();
    const union = state.unions.find((u) => u.id === req.params.unionId);
    if (!union) {
      res.status(404).json({ error: 'ইউনিয়ন পাওয়া যায়নি।' });
      return;
    }
    const { memberName, phone, monthName, year, amount, status } = req.body || {};
    if (!String(memberName || '').trim() || !String(monthName || '').trim()) {
      res.status(400).json({ error: 'সদস্যের নাম ও মাস নির্বাচন করুন।' });
      return;
    }
    const item = {
      id: crypto.randomUUID(),
      unionId: union.id,
      memberName: String(memberName).trim(),
      phone: normalizePhone(phone || ''),
      monthName: String(monthName).trim(),
      year: Number(year) || new Date().getFullYear(),
      amount: Math.max(0, Number(amount) || 0),
      status: status === 'paid' ? ('paid' as const) : ('due' as const),
      updatedAt: new Date().toISOString(),
    };
    state.monthlyFees.unshift(item);
    store.persist();
    res.status(201).json({ fee: item });
  });

  app.patch('/api/main-admin/unions/:unionId/monthly-fees/:id', requireMainAdminAuth, (req, res) => {
    const state = store.getState();
    const item = state.monthlyFees.find((f) => f.id === req.params.id && f.unionId === req.params.unionId);
    if (!item) {
      res.status(404).json({ error: 'তথ্য পাওয়া যায়নি।' });
      return;
    }
    if (req.body?.memberName !== undefined) item.memberName = String(req.body.memberName).trim() || item.memberName;
    if (req.body?.phone !== undefined) item.phone = normalizePhone(req.body.phone);
    if (req.body?.monthName !== undefined) item.monthName = String(req.body.monthName).trim() || item.monthName;
    if (req.body?.year !== undefined) item.year = Number(req.body.year) || item.year;
    if (req.body?.amount !== undefined) item.amount = Math.max(0, Number(req.body.amount) || 0);
    if (req.body?.status === 'paid' || req.body?.status === 'due') item.status = req.body.status;
    item.updatedAt = new Date().toISOString();
    store.persist();
    res.json({ fee: item });
  });

  app.delete('/api/main-admin/unions/:unionId/monthly-fees/:id', requireMainAdminAuth, async (req, res) => {
    const state = store.getState();
    const idx = state.monthlyFees.findIndex((f) => f.id === req.params.id && f.unionId === req.params.unionId);
    if (idx === -1) {
      res.status(404).json({ error: 'তথ্য পাওয়া যায়নি।' });
      return;
    }
    await store.deleteRowFromSupabase('union_monthly_fees', req.params.id);
    state.monthlyFees.splice(idx, 1);
    store.saveLocalOnly();
    res.json({ ok: true });
  });

  // Main Admin: Union Registered Users Edit & Delete
  app.patch('/api/main-admin/unions/:unionId/users/:id', requireMainAdminAuth, async (req, res) => {
    await store.ensureUsersDirectoryReady();
    const state = store.getState();
    const user = state.users.find((u) => u.id === req.params.id && u.unionId === req.params.unionId);
    if (!user) {
      res.status(404).json({ error: 'ব্যবহারকারী পাওয়া যায়নি।' });
      return;
    }
    if (req.body?.name !== undefined) user.name = String(req.body.name).trim() || user.name;
    if (req.body?.designation !== undefined) user.designation = String(req.body.designation).trim();
    if (req.body?.phone !== undefined) {
      const nextPhone = normalizePhone(req.body.phone);
      if (nextPhone && nextPhone !== user.phone) {
        const conflict = state.users.find((u) => u.phone === nextPhone && u.id !== user.id);
        if (conflict) {
          res.status(409).json({ error: 'এই মোবাইল নাম্বারটি অন্য একটি অ্যাকাউন্টে ব্যবহৃত হচ্ছে।' });
          return;
        }
        user.phone = nextPhone;
      }
    }
    if (req.body?.role === 'union_admin' || req.body?.role === 'sub_admin' || req.body?.role === 'user') {
      user.role = req.body.role;
      if (req.body.role === 'union_admin') {
        const union = state.unions.find((u) => u.id === user.unionId);
        if (union && !union.isClaimed) {
          union.isClaimed = true;
          await store.upsertUnionInSupabase(union);
        }
      }
    }
    if (req.body?.isBlocked !== undefined) user.isBlocked = Boolean(req.body.isBlocked);
    if (
      req.body?.approvalStatus === 'pending' ||
      req.body?.approvalStatus === 'approved' ||
      req.body?.approvalStatus === 'rejected'
    ) {
      if (user.role === 'union_admin' && req.body.approvalStatus !== 'approved') {
        res.status(400).json({ error: 'ইউনিয়ন এডমিন সবসময় অনুমোদিত থাকবে।' });
        return;
      }
      user.approvalStatus = req.body.approvalStatus;
      if (req.body.approvalStatus === 'approved') user.isBlocked = false;
    }
    const supaRes = await store.upsertUserInSupabase(user);
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'Supabase-এ আপডেট ব্যর্থ হয়েছে।' });
      return;
    }
    store.saveLocalOnly();
    res.json({ user: store.sanitizeUser(user) });
  });

  app.delete('/api/main-admin/unions/:unionId/users/:id', requireMainAdminAuth, async (req, res) => {
    await store.ensureUsersDirectoryReady();
    const state = store.getState();
    const idx = state.users.findIndex((u) => u.id === req.params.id && u.unionId === req.params.unionId);
    if (idx === -1) {
      res.status(404).json({ error: 'ব্যবহারকারী পাওয়া যায়নি।' });
      return;
    }
    const targetUser = state.users[idx];
    if (targetUser.role === 'union_admin') {
      const resetRes = await store.resetUnionData(targetUser.unionId);
      if (!resetRes.ok) {
        res.status(500).json({ error: resetRes.error || 'ইউনিয়নের ডেটা রিসেট করা যায়নি।' });
        return;
      }
      res.json({ ok: true, unionReset: true, unionId: targetUser.unionId });
      return;
    }

    await store.deleteWhereEqFromSupabase('password_reset_requests', 'user_id', req.params.id);
    const supaRes = await store.deleteRowFromSupabase('users', req.params.id);
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'Supabase থেকে মুছে ফেলা যায়নি।' });
      return;
    }
    state.users.splice(idx, 1);
    state.passwordResetRequests = state.passwordResetRequests.filter(
      (r) => r.userId !== req.params.id
    );
    store.saveLocalOnly();
    res.json({ ok: true, unionReset: false, unionId: targetUser.unionId });
  });

  app.post('/api/main-admin/unions/:id/reset', requireMainAdminAuth, async (req, res) => {
    await store.ensureBootstrapReady();
    const resetRes = await store.resetUnionData(req.params.id);
    if (!resetRes.ok) {
      res.status(500).json({ error: resetRes.error || 'ইউনিয়ন রিসেট ব্যর্থ হয়েছে।' });
      return;
    }
    const union = store.getState().unions.find((u) => u.id === req.params.id) || null;
    res.json({ ok: true, unionReset: true, unionId: req.params.id, union });
  });

  app.patch('/api/main-admin/unions/:id/toggle-block', requireMainAdminAuth, async (req, res) => {
    await store.ensureBootstrapReady();
    const state = store.getState();
    const union = state.unions.find((u) => u.id === req.params.id);
    if (!union) {
      res.status(404).json({ error: 'ইউনিয়ন পাওয়া যায়নি।' });
      return;
    }
    union.isBlocked = !union.isBlocked;
    await store.upsertUnionInSupabase(union);
    store.saveLocalOnly();
    res.json({ union });
  });

  // Main Admin: Complete Users & Admins Directory across all 13 unions
  app.get('/api/main-admin/users', requireMainAdminAuth, async (_req, res) => {
    await store.ensureUsersDirectoryReady();
    const state = store.getState();
    const unionMap = new Map(state.unions.map((u) => [u.id, u]));
    const users = state.users
      .map((u) => {
        const union = unionMap.get(u.unionId);
        const { passwordHash, encryptedCredential, ...safeFields } = u;
        return {
          ...safeFields,
          approvalStatus: u.approvalStatus || 'approved',
          photoUrl: u.photoUrl || '',
          unionName: union?.name || u.unionId,
          unionSerialNo: union?.serialNo ?? 99,
          hasPasswordSet: Boolean(passwordHash),
          passwordVisible: decryptCredential(encryptedCredential),
        };
      })
      .sort((a, b) => {
        if (a.unionSerialNo !== b.unionSerialNo) return a.unionSerialNo - b.unionSerialNo;
        const order = { union_admin: 0, sub_admin: 1, user: 2 } as const;
        return (order[a.role] ?? 3) - (order[b.role] ?? 3);
      });
    res.json({ users });
  });

  app.post('/api/main-admin/users', requireMainAdminAuth, async (req, res) => {
    const { unionId, name, designation, phone, photoUrl, role, password } = req.body || {};
    const cleanPhone = normalizePhone(phone);
    const cleanName = String(name || '').trim();
    const cleanPhoto = String(photoUrl || '').trim();
    if (!unionId || !cleanName || !cleanPhone || !password) {
      res.status(400).json({ error: 'ইউনিয়ন, নাম, মোবাইল নাম্বার এবং পাসওয়ার্ড দিন।' });
      return;
    }
    if (String(password).length < 6) {
      res.status(400).json({ error: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' });
      return;
    }
    if (cleanPhoto && !isSafeImageSource(cleanPhoto)) {
      res.status(400).json({ error: 'ছবির ফরম্যাট সঠিক নয়।' });
      return;
    }
    await store.refreshFromSupabase(true);
    const state = store.getState();
    const union = state.unions.find((u) => u.id === unionId);
    if (!union) {
      res.status(404).json({ error: 'ইউনিয়ন পাওয়া যায়নি।' });
      return;
    }
    if (state.users.some((u) => u.phone === cleanPhone)) {
      res.status(409).json({ error: 'এই মোবাইল নাম্বার দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট রয়েছে।' });
      return;
    }
    const chosenRole =
      role === 'union_admin' || role === 'sub_admin' || role === 'user' ? role : 'user';
    const newUser: StoredUser = {
      id: crypto.randomUUID(),
      unionId,
      name: cleanName,
      designation: String(designation || (chosenRole === 'union_admin' ? 'ইউনিয়ন এডমিন' : 'ইউনিয়ন সদস্য')).trim(),
      phone: cleanPhone,
      photoUrl: cleanPhoto,
      passwordHash: hashPassword(String(password)),
      encryptedCredential: encryptCredential(String(password)),
      role: chosenRole,
      approvalStatus: 'approved',
      isBlocked: false,
      createdAt: new Date().toISOString(),
    };
    const supaRes = await store.upsertUserInSupabase(newUser);
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'Supabase-এ অ্যাকাউন্ট সংরক্ষণ ব্যর্থ হয়েছে।' });
      return;
    }
    if (chosenRole === 'union_admin') {
      union.isClaimed = true;
      await store.upsertUnionInSupabase(union);
    }
    state.users.push(newUser);
    store.saveLocalOnly();
    res.status(201).json({ user: store.sanitizeUser(newUser) });
  });

  app.patch('/api/main-admin/users/:id', requireMainAdminAuth, async (req, res) => {
    await store.refreshFromSupabase(true);
    const state = store.getState();
    const user = state.users.find((u) => u.id === req.params.id);
    if (!user) {
      res.status(404).json({ error: 'ব্যবহারকারী পাওয়া যায়নি।' });
      return;
    }
    const {
      name,
      designation,
      phone,
      photoUrl,
      role,
      approvalStatus,
      isBlocked,
      newPassword,
      unionId,
    } = req.body || {};
    if (name !== undefined && String(name).trim()) user.name = String(name).trim();
    if (designation !== undefined) user.designation = String(designation).trim();
    if (unionId !== undefined) {
      const targetUnion = state.unions.find((u) => u.id === unionId);
      if (targetUnion) user.unionId = targetUnion.id;
    }
    if (phone !== undefined) {
      const nextPhone = normalizePhone(phone);
      if (!nextPhone) {
        res.status(400).json({ error: 'সঠিক মোবাইল নাম্বার দিন।' });
        return;
      }
      const conflict = state.users.find((u) => u.phone === nextPhone && u.id !== user.id);
      if (conflict) {
        res.status(409).json({ error: 'এই মোবাইল নাম্বারটি অন্য একটি অ্যাকাউন্টে ব্যবহৃত হচ্ছে।' });
        return;
      }
      user.phone = nextPhone;
    }
    if (photoUrl !== undefined) {
      const cleanPhoto = String(photoUrl).trim();
      if (cleanPhoto && !isSafeImageSource(cleanPhoto)) {
        res.status(400).json({ error: 'ছবির ফরম্যাট সঠিক নয়।' });
        return;
      }
      user.photoUrl = cleanPhoto;
    }
    if (role === 'union_admin' || role === 'sub_admin' || role === 'user') {
      user.role = role;
      if (role === 'union_admin') {
        const targetUnion = state.unions.find((u) => u.id === user.unionId);
        if (targetUnion && !targetUnion.isClaimed) {
          targetUnion.isClaimed = true;
          await store.upsertUnionInSupabase(targetUnion);
        }
      }
    }
    if (
      approvalStatus === 'pending' ||
      approvalStatus === 'approved' ||
      approvalStatus === 'rejected'
    ) {
      if (user.role === 'union_admin' && approvalStatus !== 'approved') {
        res.status(400).json({ error: 'ইউনিয়ন এডমিন সবসময় অনুমোদিত থাকবে।' });
        return;
      }
      user.approvalStatus = approvalStatus;
      if (approvalStatus === 'approved') user.isBlocked = false;
    }
    if (isBlocked !== undefined) user.isBlocked = Boolean(isBlocked);
    if (newPassword !== undefined && String(newPassword).trim()) {
      const pwd = String(newPassword).trim();
      if (pwd.length < 6) {
        res.status(400).json({ error: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' });
        return;
      }
      user.passwordHash = hashPassword(pwd);
      user.encryptedCredential = encryptCredential(pwd);
    }
    const supaRes = await store.upsertUserInSupabase(user);
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'Supabase-এ আপডেট ব্যর্থ হয়েছে।' });
      return;
    }
    store.saveLocalOnly();
    res.json({ user: store.sanitizeUser(user) });
  });

  app.delete('/api/main-admin/users/:id', requireMainAdminAuth, async (req, res) => {
    await store.ensureUsersDirectoryReady();
    const state = store.getState();
    const idx = state.users.findIndex((u) => u.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'ব্যবহারকারী পাওয়া যায়নি।' });
      return;
    }
    const targetUser = state.users[idx];
    if (targetUser.role === 'union_admin') {
      const resetRes = await store.resetUnionData(targetUser.unionId);
      if (!resetRes.ok) {
        res.status(500).json({ error: resetRes.error || 'ইউনিয়নের ডেটা রিসেট করা যায়নি।' });
        return;
      }
      res.json({ ok: true, unionReset: true, unionId: targetUser.unionId });
      return;
    }

    await store.deleteWhereEqFromSupabase('password_reset_requests', 'user_id', req.params.id);
    const supaRes = await store.deleteRowFromSupabase('users', req.params.id);
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'Supabase থেকে মুছে ফেলা যায়নি।' });
      return;
    }
    state.users.splice(idx, 1);
    state.passwordResetRequests = state.passwordResetRequests.filter(
      (r) => r.userId !== req.params.id
    );
    store.saveLocalOnly();
    res.json({ ok: true, unionReset: false, unionId: targetUser.unionId });
  });

  app.patch('/api/main-admin/users/:id/toggle-block', requireMainAdminAuth, async (req, res) => {
    await store.refreshFromSupabase(true);
    const state = store.getState();
    const user = state.users.find((u) => u.id === req.params.id);
    if (!user) {
      res.status(404).json({ error: 'ব্যবহারকারী পাওয়া যায়নি।' });
      return;
    }
    user.isBlocked = !user.isBlocked;
    const supaRes = await store.upsertUserInSupabase(user);
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'Supabase-এ আপডেট ব্যর্থ হয়েছে।' });
      return;
    }
    store.saveLocalOnly();
    res.json({ user: store.sanitizeUser(user) });
  });

  app.patch('/api/main-admin/users/:id/approval', requireMainAdminAuth, async (req, res) => {
    const nextStatus = req.body?.approvalStatus;
    if (nextStatus !== 'approved' && nextStatus !== 'rejected' && nextStatus !== 'pending') {
      res.status(400).json({ error: 'সঠিক অনুমোদন স্ট্যাটাস নির্বাচন করুন।' });
      return;
    }
    await store.ensureUsersDirectoryReady();
    const state = store.getState();
    const user = state.users.find((u) => u.id === req.params.id);
    if (!user) {
      res.status(404).json({ error: 'ব্যবহারকারী পাওয়া যায়নি।' });
      return;
    }
    if (user.role === 'union_admin' && nextStatus !== 'approved') {
      res.status(400).json({ error: 'মূল ইউনিয়ন এডমিন অ্যাকাউন্ট বাতিল করা যাবে না।' });
      return;
    }
    const prevStatus = user.approvalStatus || 'approved';
    const prevBlocked = user.isBlocked;
    user.approvalStatus = nextStatus;
    if (nextStatus === 'approved') {
      user.isBlocked = false;
    }
    const supaRes = await store.upsertUserInSupabase(user);
    if (!supaRes.ok) {
      user.approvalStatus = prevStatus;
      user.isBlocked = prevBlocked;
      res.status(500).json({ error: supaRes.error || 'Supabase-এ আপডেট ব্যর্থ হয়েছে।' });
      return;
    }
    store.saveLocalOnly();
    res.json({ user: store.sanitizeUser(user) });
  });

  app.post('/api/main-admin/password-resets/:id/resolve', requireMainAdminAuth, async (req, res) => {
    const { newPassword } = req.body || {};
    if (!newPassword || String(newPassword).length < 6) {
      res.status(400).json({ error: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' });
      return;
    }
    await store.refreshFromSupabase(true);
    const state = store.getState();
    const resetReq = state.passwordResetRequests.find((r) => r.id === req.params.id);
    if (!resetReq) {
      res.status(404).json({ error: 'রিকোয়েস্ট পাওয়া যায়নি।' });
      return;
    }
    const user = state.users.find((u) => u.id === resetReq.userId);
    if (!user) {
      res.status(404).json({ error: 'সংশ্লিষ্ট ব্যবহারকারী পাওয়া যায়নি।' });
      return;
    }
    user.passwordHash = hashPassword(String(newPassword));
    user.encryptedCredential = encryptCredential(String(newPassword));
    resetReq.status = 'completed';
    resetReq.resolvedAt = new Date().toISOString();

    const supaUserRes = await store.upsertUserInSupabase(user);
    if (!supaUserRes.ok) {
      res.status(500).json({ error: supaUserRes.error || 'পাসওয়ার্ড আপডেট ব্যর্থ হয়েছে।' });
      return;
    }
    await store.upsertPasswordResetInSupabase(resetReq);
    store.saveLocalOnly();
    res.json({ request: resetReq });
  });

  // Slider Management
  app.post('/api/main-admin/slider', requireMainAdminAuth, (req, res) => {
    const { imageUrl, caption } = req.body || {};
    if (!String(imageUrl || '').trim() || !isSafeImageSource(String(imageUrl))) {
      res.status(400).json({ error: 'সঠিক ছবির লিংক বা ফাইল দিন।' });
      return;
    }
    const slide = {
      id: crypto.randomUUID(),
      imageUrl: String(imageUrl).trim(),
      caption: String(caption || '').trim(),
      createdAt: new Date().toISOString(),
    };
    store.getState().sliderImages.push(slide);
    store.persist();
    res.status(201).json({ slide });
  });

  app.delete('/api/main-admin/slider/:id', requireMainAdminAuth, async (req, res) => {
    const state = store.getState();
    const idx = state.sliderImages.findIndex((s) => s.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'স্লাইড পাওয়া যায়নি।' });
      return;
    }
    await store.deleteRowFromSupabase('slider_images', req.params.id);
    state.sliderImages.splice(idx, 1);
    store.saveLocalOnly();
    res.json({ ok: true });
  });

  // Global App Settings & Developer Info
  app.patch('/api/main-admin/settings', requireMainAdminAuth, (req, res) => {
    const state = store.getState();
    const gs = state.globalSettings;
    const { appName, appLogoUrl, adminWhatsapp, developer } = req.body || {};

    if (appName !== undefined && String(appName).trim()) gs.appName = String(appName).trim();
    if (appLogoUrl !== undefined && String(appLogoUrl).trim()) {
      if (!isSafeImageSource(String(appLogoUrl))) {
        res.status(400).json({ error: 'লোগোর ছবির ফরম্যাট সঠিক নয়।' });
        return;
      }
      gs.appLogoUrl = String(appLogoUrl).trim();
    }
    if (adminWhatsapp !== undefined) gs.adminWhatsapp = normalizePhone(adminWhatsapp) || gs.adminWhatsapp;

    if (developer && typeof developer === 'object') {
      if (developer.name !== undefined) gs.developer.name = String(developer.name).trim();
      if (developer.role !== undefined) gs.developer.role = String(developer.role).trim();
      if (developer.photoUrl !== undefined && isSafeImageSource(String(developer.photoUrl))) {
        gs.developer.photoUrl = String(developer.photoUrl).trim();
      }
      const socialKeys = ['facebook', 'whatsapp', 'telegram', 'linkedin', 'twitter', 'portfolio'] as const;
      for (const key of socialKeys) {
        if (developer[key] !== undefined && isSafeHttpUrl(String(developer[key]))) {
          gs.developer[key] = String(developer[key]).trim();
        }
      }
    }
    store.persist();
    res.json({ globalSettings: gs });
  });

  // Committee Directors CRUD
  app.post('/api/main-admin/directors', requireMainAdminAuth, async (req, res) => {
    const { name, role, photoUrl, whatsapp } = req.body || {};
    const cleanName = String(name || '').trim();
    const cleanRole = String(role || '').trim();
    const cleanPhoto = String(photoUrl || '').trim();
    if (!cleanName || !cleanRole) {
      res.status(400).json({ error: 'নাম ও পদবী লিখুন।' });
      return;
    }
    if (cleanPhoto && !isSafeImageSource(cleanPhoto)) {
      res.status(400).json({ error: 'ছবির ফরম্যাট সঠিক নয়।' });
      return;
    }
    await store.flushSync();
    await store.ensureDirectorsReady();
    const state = store.getState();
    const director = {
      id: crypto.randomUUID(),
      name: cleanName,
      role: cleanRole,
      photoUrl: cleanPhoto,
      whatsapp: normalizePhone(whatsapp || ''),
    };
    const supaRes = await store.upsertDirectorInSupabase(
      director,
      state.committeeDirectors.length + 1
    );
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'Supabase-এ পরিচালক সংরক্ষণ করা যায়নি।' });
      return;
    }
    state.committeeDirectors.push(director);
    store.saveLocalOnly();
    res.status(201).json({ director, committeeDirectors: state.committeeDirectors });
  });

  app.patch('/api/main-admin/directors/:id', requireMainAdminAuth, async (req, res) => {
    const { name, role, photoUrl, whatsapp } = req.body || {};
    await store.flushSync();
    await store.ensureDirectorsReady();
    const state = store.getState();
    const idx = state.committeeDirectors.findIndex((d) => d.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'পরিচালক পাওয়া যায়নি।' });
      return;
    }
    const existing = state.committeeDirectors[idx];
    const nextName = name !== undefined ? String(name).trim() : existing.name;
    const nextRole = role !== undefined ? String(role).trim() : existing.role;
    if (!nextName || !nextRole) {
      res.status(400).json({ error: 'নাম ও পদবী লিখুন।' });
      return;
    }
    let nextPhoto = existing.photoUrl;
    if (photoUrl !== undefined) {
      const cleanPhoto = String(photoUrl || '').trim();
      if (cleanPhoto && !isSafeImageSource(cleanPhoto)) {
        res.status(400).json({ error: 'ছবির ফরম্যাট সঠিক নয়।' });
        return;
      }
      nextPhoto = cleanPhoto;
    }
    const nextWhatsapp =
      whatsapp !== undefined ? normalizePhone(String(whatsapp || '')) : existing.whatsapp;

    const updated = {
      ...existing,
      name: nextName,
      role: nextRole,
      photoUrl: nextPhoto,
      whatsapp: nextWhatsapp,
    };
    const supaRes = await store.upsertDirectorInSupabase(updated, idx + 1);
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'পরিচালকের তথ্য আপডেট করা যায়নি।' });
      return;
    }
    state.committeeDirectors[idx] = updated;
    store.saveLocalOnly();
    res.json({ director: updated, committeeDirectors: state.committeeDirectors });
  });

  app.delete('/api/main-admin/directors/:id', requireMainAdminAuth, async (req, res) => {
    await store.flushSync();
    await store.ensureDirectorsReady();
    const state = store.getState();
    const idx = state.committeeDirectors.findIndex((d) => d.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'পরিচালক পাওয়া যায়নি।' });
      return;
    }
    const delRes = await store.deleteRowFromSupabase('committee_directors', req.params.id);
    if (!delRes.ok) {
      res.status(500).json({ error: delRes.error || 'পরিচালক ডিলিট করা যায়নি।' });
      return;
    }
    state.committeeDirectors.splice(idx, 1);
    store.saveLocalOnly();
    res.json({ ok: true, committeeDirectors: state.committeeDirectors });
  });

  app.get('/api/main-admin/supabase-sql', requireMainAdminAuth, (_req, res) => {
    const sqlPath = path.resolve(process.cwd(), 'supabase_schema.sql');
    if (fs.existsSync(sqlPath)) {
      res.json({ sql: fs.readFileSync(sqlPath, 'utf8') });
      return;
    }
    res.json({ sql: '' });
  });

  app.get('/api/main-admin/supabase-status', requireMainAdminAuth, async (_req, res) => {
    const result = await store.testSupabaseTables();
    const metrics = await store.getSupabaseStorageMetrics();
    res.json({ ...result, metrics });
  });

  app.post('/api/main-admin/supabase-sync', requireMainAdminAuth, async (_req, res) => {
    const result = await store.syncToSupabase();
    const metrics = await store.getSupabaseStorageMetrics();
    if (!result.ok) {
      res.status(400).json({ error: result.message, metrics });
      return;
    }
    res.json({ ...result, metrics });
  });

  // --------------------------------------------------------------------------
  // MAIN ADMIN: ATTENDANCE TEACHERS APPROVAL & MONTHLY ATTENDANCE REGISTER
  // --------------------------------------------------------------------------

  app.get('/api/main-admin/attendance/teachers', requireMainAdminAuth, async (_req, res) => {
    await store.pullAttendanceTeachersReady();
    const state = store.getState();
    const unionMap = new Map(state.unions.map((u) => [u.id, u]));
    const schoolMap = new Map(state.schools.map((s) => [s.id, s]));

    const teachers = state.attendanceTeachers
      .map((t) => {
        const union = unionMap.get(t.unionId);
        const school = schoolMap.get(t.schoolId);
        const { passwordHash, encryptedCredential, ...safeFields } = t;
        return {
          ...safeFields,
          photoUrl: t.photoUrl || '',
          unionName: union?.name || t.unionId,
          schoolName: school?.schoolName || t.schoolId,
          hasPasswordSet: Boolean(passwordHash),
          passwordVisible: decryptCredential(encryptedCredential),
        };
      })
      .sort((a, b) => {
        const rank = { pending: 0, approved: 1, rejected: 2 } as const;
        const diff = (rank[a.approvalStatus] ?? 3) - (rank[b.approvalStatus] ?? 3);
        if (diff !== 0) return diff;
        return b.createdAt.localeCompare(a.createdAt);
      });

    res.json({
      teachers,
      unions: state.unions,
      schools: state.schools,
    });
  });

  app.post('/api/main-admin/attendance/teachers', requireMainAdminAuth, async (req, res) => {
    const {
      unionId,
      schoolId,
      name,
      displayName,
      phone,
      designation,
      gender,
      bloodGroup,
      photoUrl,
      password,
      approvalStatus,
    } = req.body || {};
    const cleanName = String(name || '').trim();
    const cleanPhone = normalizePhone(phone);
    const cleanPhoto = String(photoUrl || '').trim();

    if (!unionId || !schoolId || !cleanName || !cleanPhone) {
      res.status(400).json({ error: 'ইউনিয়ন, স্কুল, শিক্ষকের নাম এবং মোবাইল নাম্বার দিন।' });
      return;
    }
    if (password && String(password).length < 6) {
      res.status(400).json({ error: 'পাসওয়ার্ড দিলে কমপক্ষে ৬ অক্ষরের হতে হবে।' });
      return;
    }
    if (cleanPhoto && !isSafeImageSource(cleanPhoto)) {
      res.status(400).json({ error: 'ছবির ফরম্যাট সঠিক নয়।' });
      return;
    }
    const state = store.getState();
    const school = state.schools.find((s) => s.id === schoolId && s.unionId === unionId);
    if (!school) {
      res.status(404).json({ error: 'নির্বাচিত ইউনিয়নে স্কুলটি খুঁজে পাওয়া যায়নি।' });
      return;
    }
    if (state.attendanceTeachers.some((t) => t.phone === cleanPhone)) {
      res.status(409).json({ error: 'এই মোবাইল নাম্বারে ইতিমধ্যে একজন শিক্ষক নিবন্ধিত আছেন।' });
      return;
    }

    const chosenStatus: TeacherApprovalStatus =
      approvalStatus === 'pending' || approvalStatus === 'rejected' || approvalStatus === 'approved'
        ? approvalStatus
        : 'approved';

    const newTeacher: StoredAttendanceTeacher = {
      id: crypto.randomUUID(),
      unionId,
      schoolId,
      name: cleanName,
      displayName: String(displayName || cleanName).trim(),
      phone: cleanPhone,
      designation: String(designation || 'গীতা শিক্ষক').trim(),
      gender: String(gender || '').trim(),
      bloodGroup: String(bloodGroup || '').trim(),
      photoUrl: cleanPhoto,
      passwordHash: password ? hashPassword(String(password)) : '',
      encryptedCredential: password ? encryptCredential(String(password)) : '',
      approvalStatus: chosenStatus,
      isBlocked: false,
      approvedAt: chosenStatus === 'approved' ? new Date().toISOString() : null,
      createdAt: new Date().toISOString(),
    };

    const supaRes = await store.upsertAttendanceTeacherInSupabase(
      newTeacher,
      'মেইন এডমিন প্যানেল থেকে যুক্ত'
    );
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'Supabase-এ শিক্ষক যুক্ত করা যায়নি।' });
      return;
    }

    state.attendanceTeachers.push(newTeacher);
    store.persist();
    res.status(201).json({ teacher: store.sanitizeAttendanceTeacher(newTeacher) });
  });

  app.patch('/api/main-admin/attendance/teachers/:id', requireMainAdminAuth, async (req, res) => {
    const state = store.getState();
    const teacher = state.attendanceTeachers.find((t) => t.id === req.params.id);
    if (!teacher) {
      res.status(404).json({ error: 'শিক্ষক অ্যাকাউন্ট পাওয়া যায়নি।' });
      return;
    }
    const {
      name,
      displayName,
      phone,
      designation,
      gender,
      bloodGroup,
      unionId,
      schoolId,
      photoUrl,
      approvalStatus,
      isBlocked,
      newPassword,
    } = req.body || {};

    if (name !== undefined && String(name).trim()) teacher.name = String(name).trim();
    if (displayName !== undefined) teacher.displayName = String(displayName).trim() || teacher.name;
    if (designation !== undefined) teacher.designation = String(designation).trim();
    if (gender !== undefined) teacher.gender = String(gender).trim();
    if (bloodGroup !== undefined) teacher.bloodGroup = String(bloodGroup).trim();
    if (unionId !== undefined && schoolId !== undefined) {
      const targetSchool = state.schools.find((s) => s.id === schoolId && s.unionId === unionId);
      if (!targetSchool) {
        res.status(404).json({ error: 'নির্বাচিত স্কুল পাওয়া যায়নি।' });
        return;
      }
      teacher.unionId = unionId;
      teacher.schoolId = schoolId;
    }
    if (phone !== undefined) {
      const nextPhone = normalizePhone(phone);
      if (!nextPhone) {
        res.status(400).json({ error: 'সঠিক মোবাইল নাম্বার দিন।' });
        return;
      }
      const conflict = state.attendanceTeachers.find(
        (t) => t.phone === nextPhone && t.id !== teacher.id
      );
      if (conflict) {
        res.status(409).json({ error: 'এই মোবাইল নাম্বারে অন্য একজন শিক্ষক রয়েছেন।' });
        return;
      }
      teacher.phone = nextPhone;
    }
    if (photoUrl !== undefined) {
      const cleanPhoto = String(photoUrl).trim();
      if (cleanPhoto && !isSafeImageSource(cleanPhoto)) {
        res.status(400).json({ error: 'ছবির ফরম্যাট সঠিক নয়।' });
        return;
      }
      teacher.photoUrl = cleanPhoto;
    }
    if (approvalStatus === 'pending' || approvalStatus === 'approved' || approvalStatus === 'rejected') {
      teacher.approvalStatus = approvalStatus;
      if (approvalStatus === 'approved') {
        teacher.approvedAt = new Date().toISOString();
        teacher.isBlocked = false;
      }
    }
    if (isBlocked !== undefined) teacher.isBlocked = Boolean(isBlocked);
    if (newPassword !== undefined && String(newPassword).trim()) {
      const pwd = String(newPassword).trim();
      if (pwd.length < 6) {
        res.status(400).json({ error: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' });
        return;
      }
      teacher.passwordHash = hashPassword(pwd);
      teacher.encryptedCredential = encryptCredential(pwd);
    }

    const supaRes = await store.upsertAttendanceTeacherInSupabase(teacher);
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'Supabase-এ শিক্ষক আপডেট ব্যর্থ হয়েছে।' });
      return;
    }

    store.persist();
    res.json({ teacher: store.sanitizeAttendanceTeacher(teacher) });
  });

  app.delete('/api/main-admin/attendance/teachers/:id', requireMainAdminAuth, async (req, res) => {
    const state = store.getState();
    const idx = state.attendanceTeachers.findIndex((t) => t.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'শিক্ষক অ্যাকাউন্ট পাওয়া যায়নি।' });
      return;
    }
    const supaRes = await store.deleteAttendanceTeacherInSupabase(req.params.id);
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'Supabase থেকে শিক্ষক মুছে ফেলা যায়নি।' });
      return;
    }
    state.attendanceTeachers.splice(idx, 1);
    store.persist();
    res.json({ ok: true });
  });

  app.get('/api/union/attendance/records', requireUserAuth, async (req: AuthedRequest, res) => {
    const user = req.currentUser!;
    const force = req.query.refresh === '1';
    await store.pullAttendanceFromSupabase(force);
    const state = store.getState();
    const month = typeof req.query.month === 'string' ? req.query.month.trim() : '';
    const schoolId = typeof req.query.schoolId === 'string' ? req.query.schoolId.trim() : '';

    const union = state.unions.find((u) => u.id === user.unionId) || null;
    const unionSchools = state.schools.filter((s) => s.unionId === user.unionId);
    const filteredStudents = state.students.filter((st) => {
      if (st.unionId !== user.unionId) return false;
      if (schoolId && st.schoolId !== schoolId) return false;
      return true;
    });
    const filteredRecords = state.attendanceRecords
      .filter((r) => {
        if (r.unionId !== user.unionId) return false;
        if (month && !r.attendanceDate.startsWith(month)) return false;
        if (schoolId && r.schoolId !== schoolId) return false;
        return true;
      })
      .sort((a, b) => b.attendanceDate.localeCompare(a.attendanceDate));

    res.json({
      union,
      schools: unionSchools,
      students: filteredStudents,
      records: filteredRecords,
      teachers: state.attendanceTeachers
        .filter((t) => t.unionId === user.unionId)
        .map((t) => store.sanitizeAttendanceTeacher(t)),
    });
  });

  app.get('/api/main-admin/attendance/records', requireMainAdminAuth, async (req, res) => {
    const force = req.query.refresh === '1';
    await store.pullAttendanceFromSupabase(force);
    const state = store.getState();
    const month = typeof req.query.month === 'string' ? req.query.month.trim() : '';
    const unionId = typeof req.query.unionId === 'string' ? req.query.unionId.trim() : '';
    const schoolId = typeof req.query.schoolId === 'string' ? req.query.schoolId.trim() : '';

    const filteredSchools = state.schools.filter((s) => (!unionId ? true : s.unionId === unionId));
    const filteredStudents = state.students.filter((st) => {
      if (unionId && st.unionId !== unionId) return false;
      if (schoolId && st.schoolId !== schoolId) return false;
      return true;
    });
    const filteredRecords = state.attendanceRecords
      .filter((r) => {
        if (month && !r.attendanceDate.startsWith(month)) return false;
        if (unionId && r.unionId !== unionId) return false;
        if (schoolId && r.schoolId !== schoolId) return false;
        return true;
      })
      .sort((a, b) => b.attendanceDate.localeCompare(a.attendanceDate));

    res.json({
      unions: state.unions,
      schools: filteredSchools,
      students: filteredStudents,
      records: filteredRecords,
      teachers: state.attendanceTeachers.map((t) => store.sanitizeAttendanceTeacher(t)),
      archiveTableReady: store.isArchiveTableAvailable() !== false,
    });
  });

  app.post('/api/main-admin/attendance/records', requireMainAdminAuth, async (req, res) => {
    const { studentId, attendanceDate, status, remarks, teacherName } = req.body || {};
    const cleanDate = String(attendanceDate || '').trim();
    if (!studentId || !/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      res.status(400).json({ error: 'সঠিক শিক্ষার্থী এবং YYYY-MM-DD তারিখ দিন।' });
      return;
    }
    const validStatus: AttendanceStatus =
      status === 'present' || status === 'absent' || status === 'late' || status === 'leave'
        ? status
        : 'present';
    const state = store.getState();
    const student = state.students.find((s) => s.id === studentId);
    if (!student) {
      res.status(404).json({ error: 'শিক্ষার্থী খুঁজে পাওয়া যায়নি।' });
      return;
    }

    const supaRes = await store.upsertAttendanceRecordInSupabase({
      unionId: student.unionId,
      schoolId: student.schoolId,
      studentId: student.id,
      attendanceDate: cleanDate,
      status: validStatus,
    });
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'Supabase-এ উপস্থিতি সেভ করা যায়নি।' });
      return;
    }

    const now = new Date().toISOString();
    const existing = state.attendanceRecords.find(
      (r) => r.studentId === student.id && r.attendanceDate === cleanDate
    );
    if (existing) {
      if (supaRes.recordId) existing.id = supaRes.recordId;
      if (supaRes.sessionId) existing.sessionId = supaRes.sessionId;
      existing.status = validStatus;
      existing.remarks = String(remarks || '').trim();
      if (teacherName !== undefined) existing.teacherName = String(teacherName || 'মেইন এডমিন').trim();
      existing.updatedAt = now;
      store.persist();
      res.json({ record: existing });
      return;
    }

    const record = {
      id: supaRes.recordId || crypto.randomUUID(),
      sessionId: supaRes.sessionId || null,
      unionId: student.unionId,
      schoolId: student.schoolId,
      studentId: student.id,
      teacherId: null,
      teacherName: String(teacherName || 'মেইন এডমিন').trim(),
      attendanceDate: cleanDate,
      status: validStatus,
      remarks: String(remarks || '').trim(),
      createdAt: now,
      updatedAt: now,
    };
    state.attendanceRecords.push(record);
    store.persist();
    res.status(201).json({ record });
  });

  app.delete('/api/main-admin/attendance/records/:id', requireMainAdminAuth, async (req, res) => {
    const supaRes = await store.deleteAttendanceRecordPermanently(req.params.id);
    if (!supaRes.ok) {
      res.status(500).json({ error: supaRes.error || 'Supabase থেকে উপস্থিতি রেকর্ড মুছে ফেলা যায়নি।' });
      return;
    }
    res.json({ ok: true });
  });

  app.delete('/api/main-admin/attendance/month', requireMainAdminAuth, async (req, res) => {
    const month =
      typeof req.query.month === 'string'
        ? req.query.month.trim()
        : typeof req.body?.month === 'string'
        ? req.body.month.trim()
        : '';
    const unionId =
      typeof req.query.unionId === 'string'
        ? req.query.unionId.trim()
        : typeof req.body?.unionId === 'string'
        ? req.body.unionId.trim()
        : '';
    const schoolId =
      typeof req.query.schoolId === 'string'
        ? req.query.schoolId.trim()
        : typeof req.body?.schoolId === 'string'
        ? req.body.schoolId.trim()
        : '';

    if (!/^\d{4}-\d{2}$/.test(month)) {
      res.status(400).json({ error: 'সঠিক মাস (YYYY-MM) নির্বাচন করুন।' });
      return;
    }

    const delRes = await store.deleteAttendanceMonthPermanently({
      month,
      unionId: unionId || undefined,
      schoolId: schoolId || undefined,
    });
    if (!delRes.ok) {
      res.status(500).json({ error: delRes.error || 'মাসের উপস্থিতি ডিলিট করা যায়নি।' });
      return;
    }
    res.json({ ok: true, deletedCount: delRes.deletedCount });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (!res.headersSent) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'সার্ভারে একটি অপ্রত্যাশিত ত্রুটি ঘটেছে।',
      });
    }
  });

  return app;
}

async function startServer() {
  const app = createApiApp();
  const httpServer = http.createServer(app);

  // Hydrate initial store state from Supabase if configured
  await store.ensureReady();

  // --------------------------------------------------------------------------
  // VITE / STATIC SERVING
  // --------------------------------------------------------------------------
  if (process.env.NODE_ENV !== 'production') {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: true,
        ws: { server: httpServer },
        watch: hmrDisabled ? null : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (filePath.endsWith('sw.js') || filePath.endsWith('index.html') || filePath.endsWith('.webmanifest')) {
            res.setHeader('Cache-Control', 'no-cache');
          } else {
            res.setHeader('Cache-Control', 'public, max-age=86400');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Bagishik server running on http://0.0.0.0:${PORT}`);
  });
}

const currentFilePath = fileURLToPath(import.meta.url);
const mainEntryPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (!process.env.VERCEL && mainEntryPath === currentFilePath) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
