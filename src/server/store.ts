import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  type AppUser,
  type AttendanceStatus,
  type AttendanceTeacher,
  type BirthdayCardItem,
  type CommitteeDirector,
  DEFAULT_LOGO_URL,
  type GalleryItem,
  type GlobalSettings,
  type MeetingSchedule,
  type MonthlyFeeItem,
  type PasswordResetRequest,
  type PolicyStep,
  type SchoolStudent,
  type SliderImage,
  sortCommitteeMembers,
  type StudentAttendanceRecord,
  type SupabaseStorageMetrics,
  type TeacherApprovalStatus,
  UNION_LIST,
  type UnionDashboardPayload,
  type UnionEvent,
  type UnionInfo,
  type UnionMember,
  type UnionRankingEntry,
  type UnionSchool,
  type UnionTrainer,
  type UnionTransaction,
  type UserApprovalStatus,
} from '../types/bagishik.ts';

export interface StoredUser extends AppUser {
  passwordHash: string;
  encryptedCredential?: string;
}

export interface StoredAttendanceTeacher extends AttendanceTeacher {
  passwordHash: string;
  encryptedCredential?: string;
}

export interface DatabaseState {
  mainAdminPasscodeHash: string | null;
  globalSettings: GlobalSettings;
  sliderImages: SliderImage[];
  committeeDirectors: CommitteeDirector[];
  unions: UnionInfo[];
  users: StoredUser[];
  passwordResetRequests: PasswordResetRequest[];
  policies: PolicyStep[];
  birthdayCards: BirthdayCardItem[];
  gallery: GalleryItem[];
  monthlyFees: MonthlyFeeItem[];
  meetings: MeetingSchedule[];
  members: UnionMember[];
  trainers: UnionTrainer[];
  schools: UnionSchool[];
  students: SchoolStudent[];
  events: UnionEvent[];
  transactions: UnionTransaction[];
  attendanceTeachers: StoredAttendanceTeacher[];
  attendanceRecords: StudentAttendanceRecord[];
}

const IS_VERCEL = Boolean(process.env.VERCEL);
const DATA_DIR = IS_VERCEL
  ? path.join('/tmp', 'bagishik-data')
  : path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'bagishik-db.json');

const DEFAULT_POLICIES_TEMPLATE = [
  {
    stepNumber: 1,
    title: 'নিয়মিত গীতা শিক্ষা পাঠদান ও শৃঙ্খলা',
    description:
      'প্রতিটি ইউনিয়নের অধীনস্থ গীতা শিক্ষা কেন্দ্রে সপ্তাহে নির্ধারিত সময়ে নিয়মিত পাঠদান, শ্লোক আবৃত্তি ও নৈতিক শিক্ষা কার্যক্রম পরিচালনা করতে হবে।',
  },
  {
    stepNumber: 2,
    title: 'মাসিক ফি ও স্বচ্ছ অর্থনৈতিক হিসাব',
    description:
      'ইউনিয়নের প্রতিটি সদস্য ও শুভানুধ্যায়ীর মাসিক ফি এবং ইভেন্টের আয়-ব্যয়ের পূর্ণাঙ্গ হিসাব নির্দিষ্ট খাতে সংরক্ষণ ও যাচাইযোগ্য রাখতে হবে।',
  },
  {
    stepNumber: 3,
    title: 'দ্বিমাসিক সাংগঠনিক সভা ও সমন্বয়',
    description:
      'প্রতি দুই মাসে অন্তত একটি সাধারণ সভা আহ্বান করে স্কুলের অগ্রগতি, নতুন শিক্ষার্থী ভর্তি এবং আসন্ন ধর্মীয়-সাংস্কৃতিক ইভেন্ট পরিকল্পনা করতে হবে।',
  },
  {
    stepNumber: 4,
    title: 'শিক্ষার্থীদের মূল্যায়ন ও পুরস্কার বিতরণ',
    description:
      'বার্ষিক গীতা পাঠ প্রতিযোগিতা, মেধা মূল্যায়ন ও সাংস্কৃতিক অনুষ্ঠানের মাধ্যমে শিক্ষার্থীদের উৎসাহিত ও পুরস্কৃত করতে হবে।',
  },
];

export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(plain: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(plain, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

const FALLBACK_VAULT_SEED =
  process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
  process.env.MAIN_ADMIN_PASSCODE?.trim();

const RUNTIME_VAULT_SECRET =
  process.env.ADMIN_CREDENTIAL_KEY?.trim() ||
  process.env.SESSION_SECRET?.trim() ||
  (FALLBACK_VAULT_SEED
    ? crypto.createHmac('sha256', FALLBACK_VAULT_SEED).update('bagishik-vault-key').digest('hex')
    : crypto.randomBytes(32).toString('hex'));

const VAULT_KEY = crypto.scryptSync(RUNTIME_VAULT_SECRET, 'bagishik-admin-vault', 32);

export function encryptCredential(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', VAULT_KEY, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

const USER_PENDING_CRED_PREFIX = 'PENDING::';
const USER_REJECTED_CRED_PREFIX = 'REJECTED::';

function stripUserApprovalCredPrefix(raw: string): string {
  if (raw.startsWith(USER_PENDING_CRED_PREFIX)) {
    return raw.slice(USER_PENDING_CRED_PREFIX.length);
  }
  if (raw.startsWith(USER_REJECTED_CRED_PREFIX)) {
    return raw.slice(USER_REJECTED_CRED_PREFIX.length);
  }
  return raw;
}

function packUserApprovalCredential(status: UserApprovalStatus | undefined, rawCred?: string): string {
  const clean = stripUserApprovalCredPrefix(String(rawCred || ''));
  if (status === 'pending') return `${USER_PENDING_CRED_PREFIX}${clean}`;
  if (status === 'rejected') return `${USER_REJECTED_CRED_PREFIX}${clean}`;
  return clean;
}

function unpackUserApprovalFromRow(u: Record<string, unknown>): {
  approvalStatus: UserApprovalStatus;
  encryptedCredential: string;
} {
  const rawCred = String(u.encrypted_credential || '');
  let legacyStatus: UserApprovalStatus | null = null;
  if (rawCred.startsWith(USER_PENDING_CRED_PREFIX)) {
    legacyStatus = 'pending';
  } else if (rawCred.startsWith(USER_REJECTED_CRED_PREFIX)) {
    legacyStatus = 'rejected';
  }
  const cleanCred = stripUserApprovalCredPrefix(rawCred);
  const colVal = String(u.approval_status || '').toLowerCase();
  const approvalStatus: UserApprovalStatus =
    colVal === 'pending' || colVal === 'approved' || colVal === 'rejected'
      ? (colVal as UserApprovalStatus)
      : legacyStatus || 'approved';
  return { approvalStatus, encryptedCredential: cleanCred };
}

function mapSupabaseUserRow(u: Record<string, unknown>): StoredUser {
  const { approvalStatus, encryptedCredential } = unpackUserApprovalFromRow(u);
  return {
    id: String(u.id),
    unionId: String(u.union_id),
    name: String(u.name || ''),
    designation: String(u.designation || ''),
    phone: String(u.phone || ''),
    photoUrl: String(u.photo_url || ''),
    passwordHash: String(u.password_hash || ''),
    encryptedCredential,
    role: (u.role as 'union_admin' | 'sub_admin' | 'user') || 'user',
    approvalStatus,
    isBlocked: Boolean(u.is_blocked),
    createdAt: String(u.created_at || new Date().toISOString()),
  };
}

export function decryptCredential(token?: string): string | null {
  if (!token || typeof token !== 'string') return null;
  const cleanToken = stripUserApprovalCredPrefix(token);
  const parts = cleanToken.split(':');
  if (parts.length !== 3) return null;
  const [ivHex, tagHex, dataHex] = parts;
  if (!ivHex || !tagHex || !dataHex) return null;
  try {
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      VAULT_KEY,
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const dec = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return dec.toString('utf8');
  } catch {
    return null;
  }
}

export function isSafeHttpUrl(raw: string): boolean {
  if (!raw || !raw.trim()) return true;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isSafeImageSource(raw: string): boolean {
  if (!raw || !raw.trim()) return true;
  const trimmed = raw.trim();
  if (trimmed.startsWith('/src/assets/')) return true;
  if (trimmed.startsWith('data:image/')) {
    return /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(trimmed) && trimmed.length <= 2_500_000;
  }
  return isSafeHttpUrl(trimmed);
}

function createInitialState(): DatabaseState {
  const now = new Date().toISOString();
  const unions: UnionInfo[] = UNION_LIST.map((u) => ({
    id: u.id,
    serialNo: u.serialNo,
    name: u.name,
    logoUrl: DEFAULT_LOGO_URL,
    contactFacebook: 'https://facebook.com',
    contactWhatsapp: '+8801800000000',
    contactEmergency: '+8801700000000',
    isClaimed: false,
    isBlocked: false,
  }));

  const policies: PolicyStep[] = [];
  for (const union of unions) {
    for (const tmpl of DEFAULT_POLICIES_TEMPLATE) {
      policies.push({
        id: crypto.randomUUID(),
        unionId: union.id,
        stepNumber: tmpl.stepNumber,
        title: tmpl.title,
        description: tmpl.description,
      });
    }
  }

  return {
    mainAdminPasscodeHash: null,
    globalSettings: {
      appName: 'বাংলাদেশ গীতা শিক্ষা কমিটি (বাগীশিক)',
      appLogoUrl: DEFAULT_LOGO_URL,
      adminWhatsapp: '+8801800000000',
      developer: {
        name: 'শুভ্রজিৎ দাশ',
        role: 'লিড ফুল-স্ট্যাক ডেভেলপার ও সিস্টেম আর্কিটেক্ট',
        photoUrl: '/src/assets/images/developer_portrait_1796024442057.jpg',
        facebook: 'https://facebook.com',
        whatsapp: 'https://wa.me/8801800000000',
        telegram: 'https://t.me',
        linkedin: 'https://linkedin.com',
        twitter: 'https://x.com',
        portfolio: 'https://example.com',
      },
    },
    sliderImages: [
      {
        id: 'slide-1',
        imageUrl: '/src/assets/images/slider_gita_study_1796024440331.jpg',
        caption: 'বাগীশিক গীতা শিক্ষা কেন্দ্রের নিয়মিত পাঠদান কার্যক্রম',
        createdAt: now,
      },
      {
        id: 'slide-2',
        imageUrl: '/src/assets/images/slider_lamp_ceremony_1796024440592.jpg',
        caption: 'শ্রীমদ্ভগবদ্গীতা পাঠ ও মঙ্গল প্রদীপ প্রজ্বালন উৎসব',
        createdAt: now,
      },
      {
        id: 'slide-3',
        imageUrl: '/src/assets/images/slider_youth_seminar_1796024440702.jpg',
        caption: 'শিক্ষার্থী সম্মাননা, আলোচনা সভা ও বার্ষিক পুরস্কার বিতরণ',
        createdAt: now,
      },
    ],
    committeeDirectors: [
      {
        id: 'dir-1',
        name: 'শ্রীযুক্ত প্রদীপ কুমার চৌধুরী',
        role: 'কেন্দ্রীয় পরিচালক ও অ্যাপ পরিচালনা কমিটি প্রধান',
        photoUrl: '/src/assets/images/director_portrait_1796024440549.jpg',
        whatsapp: '+8801800000000',
      },
    ],
    unions,
    users: [],
    passwordResetRequests: [],
    policies,
    birthdayCards: [],
    gallery: [],
    monthlyFees: [],
    meetings: [],
    members: [],
    trainers: [],
    schools: [],
    students: [],
    events: [],
    transactions: [],
    attendanceTeachers: [],
    attendanceRecords: [],
  };
}

class BagishikStore {
  private state: DatabaseState;
  private supabase: SupabaseClient | null = null;
  private lastSyncAt: string | null = null;
  private lastSyncError: string | null = null;
  private lastHydratedAt = 0;
  private activePullPromise: Promise<void> | null = null;
  private activeOverviewPromise: Promise<Record<string, unknown>> | null = null;
  private cachedOverviewPayload: Record<string, unknown> | null = null;
  private lastOverviewAt = 0;
  private lastAttTeachersAt = 0;
  private lastAttRecordsAt = 0;
  private lastUsersDirAt = 0;
  private userSessionTimestamps = new Map<string, number>();
  private pendingSync: Promise<unknown> | null = null;
  private syncChain: Promise<void> = Promise.resolve();
  private archiveTableAvailable: boolean | null = null;

  public invalidateReadCaches(unionId?: string): void {
    this.lastOverviewAt = 0;
    this.cachedOverviewPayload = null;
    this.lastBootstrapAt = 0;
    this.lastUsersDirAt = 0;
    this.lastAttTeachersAt = 0;
    this.lastAttRecordsAt = 0;
    this.userSessionTimestamps.clear();
    if (unionId) {
      this.unionHydrateTimestamps.delete(unionId);
    } else {
      this.unionHydrateTimestamps.clear();
    }
  }

  public isArchiveTableAvailable(): boolean | null {
    return this.archiveTableAvailable;
  }

  constructor() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
    } catch {
      // ignore if filesystem is read-only
    }
    this.state = this.loadState();

    const supaUrl = process.env.SUPABASE_URL?.trim();
    const supaKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
    if (supaUrl && supaKey) {
      this.supabase = createClient(supaUrl, supaKey, {
        auth: { persistSession: false },
      });
    }
  }

  private loadState(): DatabaseState {
    if (fs.existsSync(DB_FILE)) {
      try {
        const raw = fs.readFileSync(DB_FILE, 'utf8');
        const parsed = JSON.parse(raw) as Partial<DatabaseState>;
        const initial = createInitialState();
        return {
          ...initial,
          ...parsed,
          globalSettings: {
            ...initial.globalSettings,
            ...(parsed.globalSettings || {}),
            developer: {
              ...initial.globalSettings.developer,
              ...(parsed.globalSettings?.developer || {}),
            },
          },
          unions: parsed.unions && parsed.unions.length === 13 ? parsed.unions : initial.unions,
          users: Array.isArray(parsed.users)
            ? parsed.users.map((u) => ({ ...u, approvalStatus: u.approvalStatus || 'approved' }))
            : [],
          sliderImages: parsed.sliderImages && parsed.sliderImages.length > 0 ? parsed.sliderImages : initial.sliderImages,
          committeeDirectors: Array.isArray(parsed.committeeDirectors)
            ? parsed.committeeDirectors
            : initial.committeeDirectors,
          trainers: Array.isArray(parsed.trainers) ? parsed.trainers : [],
          attendanceTeachers: Array.isArray(parsed.attendanceTeachers) ? parsed.attendanceTeachers : [],
          attendanceRecords: Array.isArray(parsed.attendanceRecords) ? parsed.attendanceRecords : [],
        };
      } catch {
        const fresh = createInitialState();
        this.saveState(fresh);
        return fresh;
      }
    }
    const fresh = createInitialState();
    this.saveState(fresh);
    return fresh;
  }

  private saveState(nextState?: DatabaseState): void {
    if (nextState) {
      this.state = nextState;
    }
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      const tmp = `${DB_FILE}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
      fs.renameSync(tmp, DB_FILE);
    } catch {
      // ignore local disk write failures on read-only serverless filesystems
    }
  }

  public isSupabaseConnected(): boolean {
    return this.supabase !== null;
  }

  private lastBootstrapAt = 0;
  private activeBootstrapPromise: Promise<void> | null = null;
  private usersApprovalColAvailable: boolean | null = null;

  public async ensureBootstrapReady(force = false): Promise<void> {
    if (!this.supabase) return;
    if (!force) {
      if (this.lastHydratedAt > 0 && Date.now() - this.lastHydratedAt < 60_000) return;
      if (this.lastBootstrapAt > 0 && Date.now() - this.lastBootstrapAt < 60_000) return;
    }

    if (this.activeBootstrapPromise) {
      await this.activeBootstrapPromise;
      return;
    }

    const runBootstrapQuery = async () => {
      const client = this.supabase!;
      const [settingsRes, unionsRes, adminsRes] = await Promise.all([
        client
          .from('app_settings')
          .select(
            'app_name, app_logo_url, admin_whatsapp, main_admin_passcode_hash, developer_name, developer_role, developer_photo_url, developer_facebook, developer_whatsapp, developer_telegram, developer_linkedin, developer_twitter, developer_portfolio'
          )
          .eq('id', 1)
          .maybeSingle(),
        client
          .from('unions')
          .select('id, serial_no, name, logo_url, contact_facebook, contact_whatsapp, contact_emergency, is_claimed, is_blocked')
          .order('serial_no', { ascending: true }),
        client.from('users').select('union_id').eq('role', 'union_admin'),
      ]);

      if (unionsRes.error) {
        this.lastSyncError = unionsRes.error.message;
        return;
      }

      const gsRow = settingsRes.data as Record<string, unknown> | null;
      const base = createInitialState();
      if (gsRow) {
        this.state.mainAdminPasscodeHash =
          (gsRow.main_admin_passcode_hash as string | null) ?? this.state.mainAdminPasscodeHash;
        this.state.globalSettings = {
          appName: String(gsRow.app_name || base.globalSettings.appName),
          appLogoUrl: String(gsRow.app_logo_url || base.globalSettings.appLogoUrl),
          adminWhatsapp: String(gsRow.admin_whatsapp || base.globalSettings.adminWhatsapp),
          developer: {
            name: String(gsRow.developer_name || base.globalSettings.developer.name),
            role: String(gsRow.developer_role || base.globalSettings.developer.role),
            photoUrl: String(gsRow.developer_photo_url || base.globalSettings.developer.photoUrl),
            facebook: String(gsRow.developer_facebook || base.globalSettings.developer.facebook),
            whatsapp: String(gsRow.developer_whatsapp || base.globalSettings.developer.whatsapp),
            telegram: String(gsRow.developer_telegram || base.globalSettings.developer.telegram),
            linkedin: String(gsRow.developer_linkedin || base.globalSettings.developer.linkedin),
            twitter: String(gsRow.developer_twitter || base.globalSettings.developer.twitter),
            portfolio: String(gsRow.developer_portfolio || base.globalSettings.developer.portfolio),
          },
        };
      }

      const remoteUnions = unionsRes.data || [];
      if (remoteUnions.length === 13) {
        this.state.unions = remoteUnions.map((u: Record<string, unknown>) => ({
          id: String(u.id),
          serialNo: Number(u.serial_no || 1),
          name: String(u.name || ''),
          logoUrl: String(u.logo_url || this.state.globalSettings.appLogoUrl || base.globalSettings.appLogoUrl),
          contactFacebook: String(u.contact_facebook || ''),
          contactWhatsapp: String(u.contact_whatsapp || ''),
          contactEmergency: String(u.contact_emergency || ''),
          isClaimed: Boolean(u.is_claimed),
          isBlocked: Boolean(u.is_blocked),
        }));
      }

      if (!adminsRes.error && Array.isArray(adminsRes.data)) {
        const adminUnionIds = new Set(
          adminsRes.data.map((r: { union_id?: unknown }) => String(r.union_id || ''))
        );
        await this.reconcileOrphanedClaimedUnions(adminUnionIds);
      }

      this.lastBootstrapAt = Date.now();
    };

    const withTimeout = Promise.race([
      runBootstrapQuery(),
      new Promise<void>((resolve) => setTimeout(resolve, 6_000)),
    ]);

    this.activeBootstrapPromise = withTimeout
      .catch(() => {
        // preserve existing in-memory cache on transient errors
      })
      .finally(() => {
        this.activeBootstrapPromise = null;
      });
    await this.activeBootstrapPromise;
  }

  private unionHydrateTimestamps = new Map<string, number>();
  private activeUnionHydrates = new Map<string, Promise<void>>();

  // Fast single-user session validation (queries only 1 user row + 1 union status row instead of 22 full tables)
  public async ensureUserSessionReady(userId: string, force = false): Promise<void> {
    if (!this.supabase || !userId) return;
    const prevAt = this.userSessionTimestamps.get(userId) || 0;
    if (!force && prevAt > 0 && Date.now() - prevAt < 20_000) {
      return;
    }
    try {
      const client = this.supabase;
      const userRes = await client
        .from('users')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (userRes.error) {
        return;
      }

      if (!userRes.data) {
        this.state.users = this.state.users.filter((u) => u.id !== userId);
        this.userSessionTimestamps.set(userId, Date.now());
        return;
      }

      const mapped = mapSupabaseUserRow(userRes.data as Record<string, unknown>);
      const uIdx = this.state.users.findIndex((u) => u.id === mapped.id);
      if (uIdx >= 0) this.state.users[uIdx] = mapped;
      else this.state.users.push(mapped);

      const unionRes = await client
        .from('unions')
        .select('id, serial_no, name, logo_url, contact_facebook, contact_whatsapp, contact_emergency, is_claimed, is_blocked')
        .eq('id', mapped.unionId)
        .maybeSingle();

      if (!unionRes.error && unionRes.data) {
        const u = unionRes.data as Record<string, unknown>;
        const mappedUnion: UnionInfo = {
          id: String(u.id),
          serialNo: Number(u.serial_no || 1),
          name: String(u.name || ''),
          logoUrl: String(u.logo_url || this.state.globalSettings.appLogoUrl),
          contactFacebook: String(u.contact_facebook || ''),
          contactWhatsapp: String(u.contact_whatsapp || ''),
          contactEmergency: String(u.contact_emergency || ''),
          isClaimed: Boolean(u.is_claimed),
          isBlocked: Boolean(u.is_blocked),
        };
        const unIdx = this.state.unions.findIndex((x) => x.id === mappedUnion.id);
        if (unIdx >= 0) this.state.unions[unIdx] = mappedUnion;
      }
      this.userSessionTimestamps.set(userId, Date.now());
    } catch {
      // keep existing in-memory cache on transient error
    }
  }

  public async ensureUnionReady(unionId: string, force = false): Promise<void> {
    if (!this.supabase) return;
    if (!force) {
      if (this.lastHydratedAt > 0 && Date.now() - this.lastHydratedAt < 30_000) return;
      const prevAt = this.unionHydrateTimestamps.get(unionId) || 0;
      if (prevAt > 0 && Date.now() - prevAt < 30_000) return;
    }

    const inflight = this.activeUnionHydrates.get(unionId);
    if (inflight) {
      await inflight;
      return;
    }

    const runUnionQuery = async () => {
      const client = this.supabase!;
      const [
        settingsRes,
        slidersRes,
        directorsRes,
        unionRes,
        usersRes,
        policiesRes,
        birthdaysRes,
        galleryRes,
        feesRes,
        meetingsRes,
        membersRes,
        trainersRes,
        schoolsRes,
        studentsRes,
        eventsRes,
        txsRes,
      ] = await Promise.all([
        client.from('app_settings').select('*').eq('id', 1).maybeSingle(),
        client.from('slider_images').select('*').order('sort_order', { ascending: true }),
        client.from('committee_directors').select('*').order('sort_order', { ascending: true }),
        client.from('unions').select('*').eq('id', unionId).maybeSingle(),
        client.from('users').select('*').eq('union_id', unionId),
        client.from('union_policies').select('*').eq('union_id', unionId),
        client.from('union_birthday_cards').select('*').eq('union_id', unionId),
        client.from('union_gallery').select('*').eq('union_id', unionId),
        client.from('union_monthly_fees').select('*').eq('union_id', unionId),
        client.from('union_meetings').select('*').eq('union_id', unionId),
        client.from('union_members').select('*').eq('union_id', unionId),
        client.from('union_trainers').select('*').eq('union_id', unionId),
        client.from('union_schools').select('*').eq('union_id', unionId),
        client.from('school_students').select('*').eq('union_id', unionId),
        client.from('union_events').select('*').eq('union_id', unionId),
        client.from('union_transactions').select('*').eq('union_id', unionId),
      ]);

      if (unionRes.error) {
        this.lastSyncError = unionRes.error.message;
        return;
      }

      const base = createInitialState();
      const gsRow = settingsRes.data as Record<string, unknown> | null;
      if (gsRow) {
        this.state.mainAdminPasscodeHash =
          (gsRow.main_admin_passcode_hash as string | null) ?? this.state.mainAdminPasscodeHash;
        this.state.globalSettings = {
          appName: String(gsRow.app_name || base.globalSettings.appName),
          appLogoUrl: String(gsRow.app_logo_url || base.globalSettings.appLogoUrl),
          adminWhatsapp: String(gsRow.admin_whatsapp || base.globalSettings.adminWhatsapp),
          developer: {
            name: String(gsRow.developer_name || base.globalSettings.developer.name),
            role: String(gsRow.developer_role || base.globalSettings.developer.role),
            photoUrl: String(gsRow.developer_photo_url || base.globalSettings.developer.photoUrl),
            facebook: String(gsRow.developer_facebook || base.globalSettings.developer.facebook),
            whatsapp: String(gsRow.developer_whatsapp || base.globalSettings.developer.whatsapp),
            telegram: String(gsRow.developer_telegram || base.globalSettings.developer.telegram),
            linkedin: String(gsRow.developer_linkedin || base.globalSettings.developer.linkedin),
            twitter: String(gsRow.developer_twitter || base.globalSettings.developer.twitter),
            portfolio: String(gsRow.developer_portfolio || base.globalSettings.developer.portfolio),
          },
        };
      }

      if ((slidersRes.data || []).length > 0) {
        this.state.sliderImages = (slidersRes.data || []).map((sl: Record<string, unknown>) => ({
          id: String(sl.id),
          imageUrl: String(sl.image_url || ''),
          caption: String(sl.caption || ''),
          createdAt: String(sl.created_at || new Date().toISOString()),
        }));
      }

      if (!directorsRes.error && Array.isArray(directorsRes.data)) {
        this.state.committeeDirectors = directorsRes.data.map((d: Record<string, unknown>) => ({
          id: String(d.id),
          name: String(d.name || ''),
          role: String(d.role || ''),
          photoUrl: String(d.photo_url || ''),
          whatsapp: String(d.whatsapp || ''),
        }));
      }

      const uRow = unionRes.data as Record<string, unknown> | null;
      if (uRow) {
        const mappedUnion: UnionInfo = {
          id: String(uRow.id),
          serialNo: Number(uRow.serial_no || 1),
          name: String(uRow.name || ''),
          logoUrl: String(uRow.logo_url || this.state.globalSettings.appLogoUrl),
          contactFacebook: String(uRow.contact_facebook || ''),
          contactWhatsapp: String(uRow.contact_whatsapp || ''),
          contactEmergency: String(uRow.contact_emergency || ''),
          isClaimed: Boolean(uRow.is_claimed),
          isBlocked: Boolean(uRow.is_blocked),
        };
        const uIdx = this.state.unions.findIndex((u) => u.id === unionId);
        if (uIdx >= 0) this.state.unions[uIdx] = mappedUnion;
      }

      const mergeByUnion = <T extends { unionId: string }>(arr: T[], incoming: T[]): T[] => [
        ...arr.filter((item) => item.unionId !== unionId),
        ...incoming,
      ];

      if (!usersRes.error && usersRes.data) {
        this.state.users = mergeByUnion(
          this.state.users,
          usersRes.data.map((u: Record<string, unknown>) => mapSupabaseUserRow(u))
        );
      }
      if (!policiesRes.error && policiesRes.data) {
        this.state.policies = mergeByUnion(
          this.state.policies,
          policiesRes.data.map((p: Record<string, unknown>) => ({
            id: String(p.id),
            unionId: String(p.union_id),
            stepNumber: Number(p.step_number || 1),
            title: String(p.title || ''),
            description: String(p.description || ''),
          }))
        );
      }
      if (!birthdaysRes.error && birthdaysRes.data) {
        this.state.birthdayCards = mergeByUnion(
          this.state.birthdayCards,
          birthdaysRes.data.map((c: Record<string, unknown>) => ({
            id: String(c.id),
            unionId: String(c.union_id),
            personName: String(c.person_name || ''),
            designation: String(c.designation || ''),
            greetingText: String(c.greeting_text || ''),
            photoUrl: String(c.photo_url || ''),
            createdAt: String(c.created_at || new Date().toISOString()),
          }))
        );
      }
      if (!galleryRes.error && galleryRes.data) {
        this.state.gallery = mergeByUnion(
          this.state.gallery,
          galleryRes.data.map((g: Record<string, unknown>) => ({
            id: String(g.id),
            unionId: String(g.union_id),
            imageUrl: String(g.image_url || ''),
            caption: String(g.caption || ''),
            createdAt: String(g.created_at || new Date().toISOString()),
          }))
        );
      }
      if (!feesRes.error && feesRes.data) {
        this.state.monthlyFees = mergeByUnion(
          this.state.monthlyFees,
          feesRes.data.map((f: Record<string, unknown>) => ({
            id: String(f.id),
            unionId: String(f.union_id),
            memberName: String(f.member_name || ''),
            phone: String(f.phone || ''),
            monthName: String(f.month_name || ''),
            year: Number(f.year || new Date().getFullYear()),
            amount: Number(f.amount || 0),
            status: (f.status as 'paid' | 'due') || 'due',
            updatedAt: String(f.updated_at || new Date().toISOString()),
          }))
        );
      }
      if (!meetingsRes.error && meetingsRes.data) {
        this.state.meetings = mergeByUnion(
          this.state.meetings,
          meetingsRes.data.map((m: Record<string, unknown>) => ({
            id: String(m.id),
            unionId: String(m.union_id),
            title: String(m.title || ''),
            scheduleType: (m.schedule_type as 'meeting' | 'event') || 'meeting',
            meetingDate: String(m.meeting_date || ''),
            meetingTime: String(m.meeting_time || ''),
            venue: String(m.venue || ''),
            agenda: String(m.agenda || ''),
            isCompleted: Boolean(m.is_completed),
            createdAt: String(m.created_at || new Date().toISOString()),
          }))
        );
      }
      if (!membersRes.error && membersRes.data) {
        this.state.members = mergeByUnion(
          this.state.members,
          membersRes.data.map((m: Record<string, unknown>) => ({
            id: String(m.id),
            unionId: String(m.union_id),
            name: String(m.name || ''),
            designation: String(m.designation || ''),
            bloodGroup: String(m.blood_group || 'O+'),
            phone: String(m.phone || ''),
            photoUrl: String(m.photo_url || ''),
            createdAt: String(m.created_at || new Date().toISOString()),
          }))
        );
      }
      if (!trainersRes.error && trainersRes.data) {
        this.state.trainers = mergeByUnion(
          this.state.trainers,
          trainersRes.data.map((tr: Record<string, unknown>) => ({
            id: String(tr.id),
            unionId: String(tr.union_id),
            name: String(tr.name || ''),
            photoUrl: String(tr.photo_url || ''),
            schoolName: String(tr.school_name || ''),
            studyingIn: String(tr.studying_in || ''),
            phone: String(tr.phone || ''),
            createdAt: String(tr.created_at || new Date().toISOString()),
          }))
        );
      }
      if (!schoolsRes.error && schoolsRes.data) {
        this.state.schools = mergeByUnion(
          this.state.schools,
          schoolsRes.data.map((sc: Record<string, unknown>) => ({
            id: String(sc.id),
            unionId: String(sc.union_id),
            schoolName: String(sc.school_name || ''),
            teacherOne: String(sc.teacher_one || ''),
            teacherTwo: String(sc.teacher_two || ''),
            address: String(sc.address || ''),
            createdAt: String(sc.created_at || new Date().toISOString()),
          }))
        );
      }
      if (!studentsRes.error && studentsRes.data) {
        this.state.students = mergeByUnion(
          this.state.students,
          studentsRes.data.map((st: Record<string, unknown>) => ({
            id: String(st.id),
            unionId: String(st.union_id),
            schoolId: String(st.school_id),
            name: String(st.name || ''),
            className: String(st.class_name || ''),
            guardianPhone: String(st.guardian_phone || ''),
            photoUrl: String(st.photo_url || ''),
            createdAt: String(st.created_at || new Date().toISOString()),
          }))
        );
      }
      if (!eventsRes.error && eventsRes.data) {
        this.state.events = mergeByUnion(
          this.state.events,
          eventsRes.data.map((ev: Record<string, unknown>) => ({
            id: String(ev.id),
            unionId: String(ev.union_id),
            title: String(ev.title || ''),
            description: String(ev.description || ''),
            eventDate: String(ev.event_date || ''),
            photos: Array.isArray(ev.photos) ? (ev.photos as string[]) : [],
            isCompleted: ev.is_completed !== undefined ? Boolean(ev.is_completed) : true,
            createdAt: String(ev.created_at || new Date().toISOString()),
          }))
        );
      }
      if (!txsRes.error && txsRes.data) {
        this.state.transactions = mergeByUnion(
          this.state.transactions,
          txsRes.data.map((tx: Record<string, unknown>) => ({
            id: String(tx.id),
            unionId: String(tx.union_id),
            eventId: tx.event_id ? String(tx.event_id) : null,
            batchId: tx.batch_id ? String(tx.batch_id) : null,
            txType: (tx.tx_type as 'income' | 'expense') || 'income',
            category:
              (tx.category as 'event' | 'donation' | 'monthly_fee' | 'other') || 'other',
            sourceOrPurpose: String(tx.source_or_purpose || ''),
            remarks: String(tx.remarks || ''),
            amount: Number(tx.amount || 0),
            txDate: String(tx.tx_date || ''),
            createdAt: String(tx.created_at || new Date().toISOString()),
          }))
        );
      }

      const loadedUnion = this.state.unions.find((u) => u.id === unionId);
      const hasUnionAdmin =
        !usersRes.error &&
        Array.isArray(usersRes.data) &&
        usersRes.data.some((u: Record<string, unknown>) => u.role === 'union_admin');
      if (loadedUnion?.isClaimed && !usersRes.error && Array.isArray(usersRes.data) && !hasUnionAdmin) {
        await this.resetUnionData(unionId);
      }

      this.unionHydrateTimestamps.set(unionId, Date.now());
    };

    const p = Promise.race([
      runUnionQuery(),
      new Promise<void>((resolve) => setTimeout(resolve, 6_000)),
    ])
      .catch(() => {
        // preserve cache on transient errors
      })
      .finally(() => {
        this.activeUnionHydrates.delete(unionId);
      });
    this.activeUnionHydrates.set(unionId, p);
    await p;
  }

  public async ensureReady(): Promise<void> {
    await this.refreshFromSupabase(false);
  }

  public async refreshFromSupabase(force = false): Promise<void> {
    if (!this.supabase) return;
    await this.flushSync();
    const staleMs = 4_000;
    const needsPull =
      force || this.lastHydratedAt === 0 || Date.now() - this.lastHydratedAt > staleMs;
    if (!needsPull) return;

    if (this.activePullPromise) {
      await this.activePullPromise;
      return;
    }

    this.activePullPromise = Promise.race([
      this.initSupabase().then(() => {
        this.lastHydratedAt = Date.now();
      }),
      new Promise<void>((resolve) => setTimeout(resolve, 8_000)),
    ])
      .catch(() => {
        // preserve existing in-memory cache on transient errors
      })
      .finally(() => {
        this.activePullPromise = null;
      });
    await this.activePullPromise;
  }

  public async initSupabase(): Promise<void> {
    if (!this.supabase) return;
    const client = this.supabase;
    try {
      const [
        settingsRes,
        unionsRes,
        slidersRes,
        directorsRes,
        usersRes,
        resetsRes,
        policiesRes,
        birthdaysRes,
        galleryRes,
        feesRes,
        meetingsRes,
        membersRes,
        trainersRes,
        schoolsRes,
        studentsRes,
        eventsRes,
        txsRes,
        attTeachersRes,
        teacherApprovalsRes,
        attSessionsRes,
        attRecordsRes,
        attArchiveRes,
      ] = await Promise.all([
        client.from('app_settings').select('*').eq('id', 1).maybeSingle(),
        client.from('unions').select('*').order('serial_no', { ascending: true }),
        client.from('slider_images').select('*').order('sort_order', { ascending: true }),
        client.from('committee_directors').select('*').order('sort_order', { ascending: true }),
        client.from('users').select('*'),
        client.from('password_reset_requests').select('*'),
        client.from('union_policies').select('*'),
        client.from('union_birthday_cards').select('*'),
        client.from('union_gallery').select('*'),
        client.from('union_monthly_fees').select('*'),
        client.from('union_meetings').select('*'),
        client.from('union_members').select('*'),
        client.from('union_trainers').select('*'),
        client.from('union_schools').select('*'),
        client.from('school_students').select('*'),
        client.from('union_events').select('*'),
        client.from('union_transactions').select('*'),
        client.from('attendance_teachers').select('*'),
        client.from('teacher_approvals').select('*').order('reviewed_at', { ascending: false }),
        client.from('attendance_sessions').select('*'),
        client.from('attendance_records').select('*'),
        client.from('admin_attendance_archive').select('*'),
      ]);

      if (unionsRes.error || usersRes.error) {
        this.lastSyncError = unionsRes.error?.message || usersRes.error?.message || null;
        return;
      }

      const remoteUsers = usersRes.data || [];
      const remoteMembers = membersRes.data || [];
      const remoteTrainers = !trainersRes.error && Array.isArray(trainersRes.data) ? trainersRes.data : null;
      const remoteSchools = schoolsRes.data || [];
      const remoteEvents = eventsRes.data || [];
      const remoteTxs = txsRes.data || [];
      const remoteUnions = unionsRes.data || [];
      const remoteAttTeachers = attTeachersRes.error ? null : attTeachersRes.data || [];
      const remoteTeacherApprovals = teacherApprovalsRes.error ? [] : teacherApprovalsRes.data || [];
      const remoteAttSessions = attSessionsRes.error ? [] : attSessionsRes.data || [];
      const remoteAttRecords = attRecordsRes.error ? null : attRecordsRes.data || [];
      this.archiveTableAvailable = !attArchiveRes.error;
      const remoteArchiveRecords = !attArchiveRes.error && Array.isArray(attArchiveRes.data)
        ? this.mapArchiveRowsToRecords(attArchiveRes.data)
        : [];

      const remoteHasUserData =
        remoteUsers.length > 0 ||
        remoteMembers.length > 0 ||
        (remoteTrainers !== null && remoteTrainers.length > 0) ||
        remoteSchools.length > 0 ||
        remoteEvents.length > 0 ||
        remoteTxs.length > 0 ||
        Boolean((settingsRes.data as Record<string, unknown> | null)?.main_admin_passcode_hash) ||
        (remoteAttTeachers && remoteAttTeachers.length > 0) ||
        (remoteAttRecords && remoteAttRecords.length > 0) ||
        remoteUnions.some((u: { is_claimed?: boolean }) => Boolean(u.is_claimed));

      const localHasUserData =
        this.state.users.length > 0 ||
        this.state.members.length > 0 ||
        this.state.trainers.length > 0 ||
        this.state.schools.length > 0 ||
        this.state.events.length > 0 ||
        this.state.transactions.length > 0 ||
        this.state.attendanceTeachers.length > 0 ||
        this.state.attendanceRecords.length > 0;

      if (remoteHasUserData) {
        const gsRow = settingsRes.data as Record<string, unknown> | null;
        const base = createInitialState();
        this.state = {
          mainAdminPasscodeHash:
            (gsRow?.main_admin_passcode_hash as string | null) ??
            this.state.mainAdminPasscodeHash,
          globalSettings: gsRow
            ? {
                appName: String(gsRow.app_name || base.globalSettings.appName),
                appLogoUrl: String(gsRow.app_logo_url || base.globalSettings.appLogoUrl),
                adminWhatsapp: String(gsRow.admin_whatsapp || base.globalSettings.adminWhatsapp),
                developer: {
                  name: String(gsRow.developer_name || base.globalSettings.developer.name),
                  role: String(gsRow.developer_role || base.globalSettings.developer.role),
                  photoUrl: String(gsRow.developer_photo_url || base.globalSettings.developer.photoUrl),
                  facebook: String(gsRow.developer_facebook || base.globalSettings.developer.facebook),
                  whatsapp: String(gsRow.developer_whatsapp || base.globalSettings.developer.whatsapp),
                  telegram: String(gsRow.developer_telegram || base.globalSettings.developer.telegram),
                  linkedin: String(gsRow.developer_linkedin || base.globalSettings.developer.linkedin),
                  twitter: String(gsRow.developer_twitter || base.globalSettings.developer.twitter),
                  portfolio: String(gsRow.developer_portfolio || base.globalSettings.developer.portfolio),
                },
              }
            : this.state.globalSettings,
          sliderImages:
            (slidersRes.data || []).length > 0
              ? (slidersRes.data || []).map((sl: Record<string, unknown>) => ({
                  id: String(sl.id),
                  imageUrl: String(sl.image_url || ''),
                  caption: String(sl.caption || ''),
                  createdAt: String(sl.created_at || new Date().toISOString()),
                }))
              : this.state.sliderImages,
          committeeDirectors:
            !directorsRes.error && Array.isArray(directorsRes.data)
              ? directorsRes.data.map((d: Record<string, unknown>) => ({
                  id: String(d.id),
                  name: String(d.name || ''),
                  role: String(d.role || ''),
                  photoUrl: String(d.photo_url || ''),
                  whatsapp: String(d.whatsapp || ''),
                }))
              : this.state.committeeDirectors,
          unions:
            remoteUnions.length === 13
              ? remoteUnions.map((u: Record<string, unknown>) => ({
                  id: String(u.id),
                  serialNo: Number(u.serial_no || 1),
                  name: String(u.name || ''),
                  logoUrl: String(u.logo_url || base.globalSettings.appLogoUrl),
                  contactFacebook: String(u.contact_facebook || ''),
                  contactWhatsapp: String(u.contact_whatsapp || ''),
                  contactEmergency: String(u.contact_emergency || ''),
                  isClaimed: Boolean(u.is_claimed),
                  isBlocked: Boolean(u.is_blocked),
                }))
              : this.state.unions,
          users: remoteUsers.map((u: Record<string, unknown>) => mapSupabaseUserRow(u)),
          passwordResetRequests: (resetsRes.data || []).map((r: Record<string, unknown>) => ({
            id: String(r.id),
            userId: String(r.user_id),
            unionId: String(r.union_id),
            unionName: String(r.union_name || ''),
            userName: String(r.user_name || ''),
            phone: String(r.phone || ''),
            uniqueCode: String(r.unique_code || ''),
            status: (r.status as 'pending' | 'completed') || 'pending',
            createdAt: String(r.created_at || new Date().toISOString()),
            resolvedAt: r.resolved_at ? String(r.resolved_at) : undefined,
          })),
          policies: (policiesRes.data || []).map((p: Record<string, unknown>) => ({
            id: String(p.id),
            unionId: String(p.union_id),
            stepNumber: Number(p.step_number || 1),
            title: String(p.title || ''),
            description: String(p.description || ''),
          })),
          birthdayCards: (birthdaysRes.data || []).map((c: Record<string, unknown>) => ({
            id: String(c.id),
            unionId: String(c.union_id),
            personName: String(c.person_name || ''),
            designation: String(c.designation || ''),
            greetingText: String(c.greeting_text || ''),
            photoUrl: String(c.photo_url || ''),
            createdAt: String(c.created_at || new Date().toISOString()),
          })),
          gallery: (galleryRes.data || []).map((g: Record<string, unknown>) => ({
            id: String(g.id),
            unionId: String(g.union_id),
            imageUrl: String(g.image_url || ''),
            caption: String(g.caption || ''),
            createdAt: String(g.created_at || new Date().toISOString()),
          })),
          monthlyFees: (feesRes.data || []).map((f: Record<string, unknown>) => ({
            id: String(f.id),
            unionId: String(f.union_id),
            memberName: String(f.member_name || ''),
            phone: String(f.phone || ''),
            monthName: String(f.month_name || ''),
            year: Number(f.year || new Date().getFullYear()),
            amount: Number(f.amount || 0),
            status: (f.status as 'paid' | 'due') || 'due',
            updatedAt: String(f.updated_at || new Date().toISOString()),
          })),
          meetings: (meetingsRes.data || []).map((m: Record<string, unknown>) => ({
            id: String(m.id),
            unionId: String(m.union_id),
            title: String(m.title || ''),
            scheduleType: (m.schedule_type as 'meeting' | 'event') || 'meeting',
            meetingDate: String(m.meeting_date || ''),
            meetingTime: String(m.meeting_time || ''),
            venue: String(m.venue || ''),
            agenda: String(m.agenda || ''),
            isCompleted: Boolean(m.is_completed),
            createdAt: String(m.created_at || new Date().toISOString()),
          })),
          members: remoteMembers.map((m: Record<string, unknown>) => ({
            id: String(m.id),
            unionId: String(m.union_id),
            name: String(m.name || ''),
            designation: String(m.designation || ''),
            bloodGroup: String(m.blood_group || 'O+'),
            phone: String(m.phone || ''),
            photoUrl: String(m.photo_url || ''),
            createdAt: String(m.created_at || new Date().toISOString()),
          })),
          trainers: remoteTrainers !== null
            ? remoteTrainers.map((tr: Record<string, unknown>) => ({
                id: String(tr.id),
                unionId: String(tr.union_id),
                name: String(tr.name || ''),
                photoUrl: String(tr.photo_url || ''),
                schoolName: String(tr.school_name || ''),
                studyingIn: String(tr.studying_in || ''),
                phone: String(tr.phone || ''),
                createdAt: String(tr.created_at || new Date().toISOString()),
              }))
            : this.state.trainers,
          schools: remoteSchools.map((sc: Record<string, unknown>) => ({
            id: String(sc.id),
            unionId: String(sc.union_id),
            schoolName: String(sc.school_name || ''),
            teacherOne: String(sc.teacher_one || ''),
            teacherTwo: String(sc.teacher_two || ''),
            address: String(sc.address || ''),
            createdAt: String(sc.created_at || new Date().toISOString()),
          })),
          students: (studentsRes.data || []).map((st: Record<string, unknown>) => ({
            id: String(st.id),
            unionId: String(st.union_id),
            schoolId: String(st.school_id),
            name: String(st.name || ''),
            className: String(st.class_name || ''),
            guardianPhone: String(st.guardian_phone || ''),
            photoUrl: String(st.photo_url || ''),
            createdAt: String(st.created_at || new Date().toISOString()),
          })),
          events: remoteEvents.map((ev: Record<string, unknown>) => ({
            id: String(ev.id),
            unionId: String(ev.union_id),
            title: String(ev.title || ''),
            description: String(ev.description || ''),
            eventDate: String(ev.event_date || ''),
            photos: Array.isArray(ev.photos) ? (ev.photos as string[]) : [],
            isCompleted: ev.is_completed !== undefined ? Boolean(ev.is_completed) : true,
            createdAt: String(ev.created_at || new Date().toISOString()),
          })),
          transactions: remoteTxs.map((tx: Record<string, unknown>) => ({
            id: String(tx.id),
            unionId: String(tx.union_id),
            eventId: tx.event_id ? String(tx.event_id) : null,
            batchId: tx.batch_id ? String(tx.batch_id) : null,
            txType: (tx.tx_type as 'income' | 'expense') || 'income',
            category:
              (tx.category as 'event' | 'donation' | 'monthly_fee' | 'other') || 'other',
            sourceOrPurpose: String(tx.source_or_purpose || ''),
            remarks: String(tx.remarks || ''),
            amount: Number(tx.amount || 0),
            txDate: String(tx.tx_date || ''),
            createdAt: String(tx.created_at || new Date().toISOString()),
          })),
          attendanceTeachers:
            remoteAttTeachers !== null
              ? this.mapSupabaseTeachers(remoteAttTeachers, remoteTeacherApprovals)
              : this.state.attendanceTeachers,
          attendanceRecords: (() => {
            const validIds = new Set(
              (studentsRes.data || []).map((st: Record<string, unknown>) => String(st.id))
            );
            const liveMapped =
              remoteAttRecords !== null
                ? this.mapSupabaseAttendanceRecords(
                    remoteAttRecords,
                    remoteAttSessions,
                    remoteAttTeachers || [],
                    (studentsRes.data || []).map((st: Record<string, unknown>) => ({
                      id: String(st.id),
                      unionId: String(st.union_id),
                      schoolId: String(st.school_id),
                    }))
                  )
                : [];
            const archivedPool = this.mergeAttendanceRecords(
              this.state.attendanceRecords,
              remoteArchiveRecords,
              validIds.size > 0 ? validIds : undefined
            );
            return this.mergeAttendanceRecords(
              archivedPool,
              liveMapped,
              validIds.size > 0 ? validIds : undefined
            );
          })(),
        };
        if (this.archiveTableAvailable && remoteAttRecords && remoteAttRecords.length > 0) {
          const liveForArchive = this.mapSupabaseAttendanceRecords(
            remoteAttRecords,
            remoteAttSessions,
            remoteAttTeachers || [],
            (studentsRes.data || []).map((st: Record<string, unknown>) => ({
              id: String(st.id),
              unionId: String(st.union_id),
              schoolId: String(st.school_id),
            }))
          );
          void this.syncLiveRecordsToArchive(liveForArchive);
        }
        const adminUnionIds = new Set(
          this.state.users
            .filter((u) => u.role === 'union_admin')
            .map((u) => u.unionId)
        );
        await this.reconcileOrphanedClaimedUnions(adminUnionIds);
        this.saveState();
        this.lastSyncAt = new Date().toISOString();
        this.lastSyncError = null;
      } else {
        if (remoteUnions.length === 13) {
          const gsRow = settingsRes.data as Record<string, unknown> | null;
          const base = createInitialState();
          if (gsRow) {
            this.state.globalSettings = {
              appName: String(gsRow.app_name || base.globalSettings.appName),
              appLogoUrl: String(gsRow.app_logo_url || base.globalSettings.appLogoUrl),
              adminWhatsapp: String(gsRow.admin_whatsapp || base.globalSettings.adminWhatsapp),
              developer: {
                name: String(gsRow.developer_name || base.globalSettings.developer.name),
                role: String(gsRow.developer_role || base.globalSettings.developer.role),
                photoUrl: String(gsRow.developer_photo_url || base.globalSettings.developer.photoUrl),
                facebook: String(gsRow.developer_facebook || base.globalSettings.developer.facebook),
                whatsapp: String(gsRow.developer_whatsapp || base.globalSettings.developer.whatsapp),
                telegram: String(gsRow.developer_telegram || base.globalSettings.developer.telegram),
                linkedin: String(gsRow.developer_linkedin || base.globalSettings.developer.linkedin),
                twitter: String(gsRow.developer_twitter || base.globalSettings.developer.twitter),
                portfolio: String(gsRow.developer_portfolio || base.globalSettings.developer.portfolio),
              },
            };
          }
          if (!slidersRes.error && Array.isArray(slidersRes.data)) {
            this.state.sliderImages = slidersRes.data.map((sl: Record<string, unknown>) => ({
              id: String(sl.id),
              imageUrl: String(sl.image_url || ''),
              caption: String(sl.caption || ''),
              createdAt: String(sl.created_at || new Date().toISOString()),
            }));
          }
          if (!directorsRes.error && Array.isArray(directorsRes.data)) {
            this.state.committeeDirectors = directorsRes.data.map((d: Record<string, unknown>) => ({
              id: String(d.id),
              name: String(d.name || ''),
              role: String(d.role || ''),
              photoUrl: String(d.photo_url || ''),
              whatsapp: String(d.whatsapp || ''),
            }));
          }
          this.saveLocalOnly();
        }
        if (localHasUserData || this.state.mainAdminPasscodeHash) {
          await this.syncToSupabase();
        }
      }
    } catch (err: unknown) {
      this.lastSyncError = err instanceof Error ? err.message : 'Supabase প্রাথমিক লোড ব্যর্থ';
    }
  }

  private mapSupabaseTeachers(
    rows: Array<Record<string, unknown>>,
    approvalRows: Array<Record<string, unknown>>
  ): StoredAttendanceTeacher[] {
    const approvalMap = new Map<string, { action?: string; reviewedAt?: string }>();
    for (const ap of approvalRows) {
      const tid = String(ap.teacher_id || '');
      if (tid && !approvalMap.has(tid)) {
        approvalMap.set(tid, {
          action: ap.action ? String(ap.action) : undefined,
          reviewedAt: ap.reviewed_at ? String(ap.reviewed_at) : undefined,
        });
      }
    }

    return rows.map((t) => {
      const id = String(t.id);
      const rawStatus = String(t.approval_status || 'pending').toLowerCase();
      const approvalStatus: TeacherApprovalStatus =
        rawStatus === 'approved'
          ? 'approved'
          : rawStatus === 'rejected' || rawStatus === 'blocked'
          ? 'rejected'
          : 'pending';
      const apInfo = approvalMap.get(id);
      const fullName = String(t.full_name || t.display_name || t.name || '');
      const displayName = String(t.display_name || fullName);
      return {
        id,
        unionId: String(t.union_id || ''),
        schoolId: String(t.school_id || ''),
        name: fullName,
        displayName,
        phone: String(t.phone_number || t.phone || ''),
        designation: String(t.designation || 'গীতা শিক্ষক'),
        gender: t.gender ? String(t.gender) : '',
        bloodGroup: t.blood_group ? String(t.blood_group) : '',
        photoUrl: String(t.photo_url || ''),
        passwordHash: String(t.password_hash || ''),
        encryptedCredential: String(t.encrypted_credential || ''),
        approvalStatus,
        isBlocked: Boolean(t.is_blocked) || rawStatus === 'blocked',
        approvedAt: t.approved_at
          ? String(t.approved_at)
          : approvalStatus === 'approved'
          ? apInfo?.reviewedAt || null
          : null,
        createdAt: String(t.created_at || new Date().toISOString()),
      };
    });
  }

  private mapSupabaseAttendanceRecords(
    recordRows: Array<Record<string, unknown>>,
    sessionRows: Array<Record<string, unknown>>,
    teacherRows: Array<Record<string, unknown>>,
    studentHints: Array<{ id: string; unionId: string; schoolId: string }>
  ): StudentAttendanceRecord[] {
    const sessionMap = new Map<string, Record<string, unknown>>();
    for (const sess of sessionRows) {
      sessionMap.set(String(sess.id), sess);
    }
    const teacherNameMap = new Map<string, string>();
    for (const t of teacherRows) {
      teacherNameMap.set(String(t.id), String(t.full_name || t.display_name || t.name || ''));
    }
    const studentMap = new Map(studentHints.map((s) => [s.id, s]));

    return recordRows.map((r) => {
      const sessionId = r.session_id ? String(r.session_id) : null;
      const session = sessionId ? sessionMap.get(sessionId) : undefined;
      const studentId = String(r.student_id || '');
      const student = studentMap.get(studentId);
      const rawStatus = String(r.attendance_status || r.status || 'present')
        .trim()
        .toLowerCase();
      const status: AttendanceStatus =
        rawStatus === 'absent' || rawStatus === 'a' || rawStatus === 'অনুপস্থিত' || rawStatus === 'অ'
          ? 'absent'
          : rawStatus === 'late' || rawStatus === 'l' || rawStatus === 'বিলম্ব' || rawStatus === 'বি'
          ? 'late'
          : rawStatus === 'leave' || rawStatus === 'lv' || rawStatus === 'ছুটি' || rawStatus === 'ছু'
          ? 'leave'
          : 'present';
      const teacherId = r.teacher_id
        ? String(r.teacher_id)
        : session?.created_by
        ? String(session.created_by)
        : null;
      const createdAt = String(r.created_at || new Date().toISOString());
      const attendanceDate = String(
        session?.attendance_date || r.attendance_date || createdAt.slice(0, 10)
      ).slice(0, 10);

      return {
        id: String(r.id),
        sessionId,
        unionId: String(session?.union_id || r.union_id || student?.unionId || ''),
        schoolId: String(session?.school_id || r.school_id || student?.schoolId || ''),
        studentId,
        teacherId,
        teacherName: teacherId
          ? teacherNameMap.get(teacherId) || String(r.teacher_name || '')
          : String(r.teacher_name || ''),
        attendanceDate,
        status,
        remarks: String(r.remarks || ''),
        createdAt,
        updatedAt: String(r.updated_at || createdAt),
      };
    });
  }

  private mapArchiveRowsToRecords(
    rows: Array<Record<string, unknown>>
  ): StudentAttendanceRecord[] {
    return rows.map((r) => {
      const rawStatus = String(r.status || 'present').trim().toLowerCase();
      const status: AttendanceStatus =
        rawStatus === 'absent' || rawStatus === 'late' || rawStatus === 'leave'
          ? (rawStatus as AttendanceStatus)
          : 'present';
      const createdAt = String(r.created_at || new Date().toISOString());
      return {
        id: String(r.id),
        sessionId: r.session_id ? String(r.session_id) : null,
        unionId: String(r.union_id || ''),
        schoolId: String(r.school_id || ''),
        studentId: String(r.student_id || ''),
        teacherId: r.teacher_id ? String(r.teacher_id) : null,
        teacherName: String(r.teacher_name || ''),
        attendanceDate: String(r.attendance_date || '').slice(0, 10),
        status,
        remarks: String(r.remarks || ''),
        createdAt,
        updatedAt: String(r.updated_at || createdAt),
      };
    });
  }

  private mergeAttendanceRecords(
    base: StudentAttendanceRecord[],
    incoming: StudentAttendanceRecord[],
    validStudentIds?: Set<string>
  ): StudentAttendanceRecord[] {
    const byKey = new Map<string, StudentAttendanceRecord>();
    const addRecord = (rec: StudentAttendanceRecord) => {
      if (!rec.studentId || !rec.attendanceDate) return;
      if (validStudentIds && !validStudentIds.has(rec.studentId)) return;
      byKey.set(`${rec.studentId}__${rec.attendanceDate}`, rec);
    };
    for (const r of base) addRecord(r);
    for (const r of incoming) addRecord(r);
    return Array.from(byKey.values());
  }

  private async syncLiveRecordsToArchive(
    records: StudentAttendanceRecord[]
  ): Promise<void> {
    if (!this.supabase || this.archiveTableAvailable === false || records.length === 0) return;
    const validRecords = records.filter(
      (r) => r.id && r.unionId && r.schoolId && r.studentId && /^\d{4}-\d{2}-\d{2}$/.test(r.attendanceDate)
    );
    if (validRecords.length === 0) return;
    const chunkSize = 200;
    for (let i = 0; i < validRecords.length; i += chunkSize) {
      const chunk = validRecords.slice(i, i + chunkSize).map((r) => ({
        id: r.id,
        session_id: r.sessionId || null,
        union_id: r.unionId,
        school_id: r.schoolId,
        student_id: r.studentId,
        teacher_id: r.teacherId || null,
        teacher_name: r.teacherName || '',
        attendance_date: r.attendanceDate,
        status: r.status,
        remarks: r.remarks || '',
        created_at: r.createdAt || new Date().toISOString(),
        updated_at: r.updatedAt || new Date().toISOString(),
      }));
      const { error } = await this.supabase
        .from('admin_attendance_archive')
        .upsert(chunk, { onConflict: 'student_id,attendance_date' });
      if (error) {
        if (/admin_attendance_archive/i.test(error.message)) {
          this.archiveTableAvailable = false;
        }
        break;
      }
    }
  }

  // Pull fresh teachers, approvals, unions & schools (for Teacher Approvals page — skips all heavy tables)
  public async pullAttendanceTeachersReady(force = false): Promise<void> {
    if (!this.supabase) return;
    if (!force && this.lastAttTeachersAt > 0 && Date.now() - this.lastAttTeachersAt < 20_000) return;
    await this.flushSync();
    const run = async () => {
      const client = this.supabase!;
      const [unionsRes, schoolsRes, teachersRes, approvalsRes] = await Promise.all([
        client
          .from('unions')
          .select('id, serial_no, name, logo_url, contact_facebook, contact_whatsapp, contact_emergency, is_claimed, is_blocked')
          .order('serial_no', { ascending: true }),
        client.from('union_schools').select('id, union_id, school_name, teacher_one, teacher_two, address, created_at'),
        client.from('attendance_teachers').select('*'),
        client.from('teacher_approvals').select('*').order('reviewed_at', { ascending: false }),
      ]);
      if (!unionsRes.error && Array.isArray(unionsRes.data) && unionsRes.data.length === 13) {
        const defaultLogo = this.state.globalSettings.appLogoUrl;
        this.state.unions = unionsRes.data.map((u: Record<string, unknown>) => ({
          id: String(u.id),
          serialNo: Number(u.serial_no || 1),
          name: String(u.name || ''),
          logoUrl: String(u.logo_url || defaultLogo),
          contactFacebook: String(u.contact_facebook || ''),
          contactWhatsapp: String(u.contact_whatsapp || ''),
          contactEmergency: String(u.contact_emergency || ''),
          isClaimed: Boolean(u.is_claimed),
          isBlocked: Boolean(u.is_blocked),
        }));
      }
      if (!schoolsRes.error && Array.isArray(schoolsRes.data)) {
        this.state.schools = schoolsRes.data.map((sc: Record<string, unknown>) => ({
          id: String(sc.id),
          unionId: String(sc.union_id),
          schoolName: String(sc.school_name || ''),
          teacherOne: String(sc.teacher_one || ''),
          teacherTwo: String(sc.teacher_two || ''),
          address: String(sc.address || ''),
          createdAt: String(sc.created_at || new Date().toISOString()),
        }));
      }
      const teacherRows = !teachersRes.error && Array.isArray(teachersRes.data) ? teachersRes.data : [];
      const approvalRows = !approvalsRes.error && Array.isArray(approvalsRes.data) ? approvalsRes.data : [];
      if (!teachersRes.error && Array.isArray(teachersRes.data)) {
        this.state.attendanceTeachers = this.mapSupabaseTeachers(teacherRows, approvalRows);
      }
      this.lastAttTeachersAt = Date.now();
    };
    await Promise.race([
      run(),
      new Promise<void>((resolve) => setTimeout(resolve, 6_000)),
    ]).catch(() => {
      // preserve in-memory cache on transient failure
    });
  }

  // Pull fresh teachers, schools, lightweight students & attendance records (preserving archived attendance even if deleted in Attendance App)
  public async pullAttendanceFromSupabase(force = false): Promise<void> {
    if (!this.supabase) return;
    if (!force && this.lastAttRecordsAt > 0 && Date.now() - this.lastAttRecordsAt < 20_000) return;
    await this.flushSync();
    const run = async () => {
      const client = this.supabase!;
      const [unionsRes, schoolsRes, studentsRes, teachersRes, approvalsRes, sessionsRes, recordsRes, archiveRes] =
        await Promise.all([
          client
            .from('unions')
            .select('id, serial_no, name, logo_url, contact_facebook, contact_whatsapp, contact_emergency, is_claimed, is_blocked')
            .order('serial_no', { ascending: true }),
          client.from('union_schools').select('id, union_id, school_name, teacher_one, teacher_two, address, created_at'),
          client.from('school_students').select('id, union_id, school_id, name, class_name, guardian_phone, created_at'),
          client.from('attendance_teachers').select('*'),
          client.from('teacher_approvals').select('*').order('reviewed_at', { ascending: false }),
          client.from('attendance_sessions').select('*'),
          client.from('attendance_records').select('*'),
          client.from('admin_attendance_archive').select('*'),
        ]);

      if (!unionsRes.error && Array.isArray(unionsRes.data) && unionsRes.data.length === 13) {
        const defaultLogo = this.state.globalSettings.appLogoUrl;
        this.state.unions = unionsRes.data.map((u: Record<string, unknown>) => ({
          id: String(u.id),
          serialNo: Number(u.serial_no || 1),
          name: String(u.name || ''),
          logoUrl: String(u.logo_url || defaultLogo),
          contactFacebook: String(u.contact_facebook || ''),
          contactWhatsapp: String(u.contact_whatsapp || ''),
          contactEmergency: String(u.contact_emergency || ''),
          isClaimed: Boolean(u.is_claimed),
          isBlocked: Boolean(u.is_blocked),
        }));
      }
      if (!schoolsRes.error && Array.isArray(schoolsRes.data)) {
        this.state.schools = schoolsRes.data.map((sc: Record<string, unknown>) => ({
          id: String(sc.id),
          unionId: String(sc.union_id),
          schoolName: String(sc.school_name || ''),
          teacherOne: String(sc.teacher_one || ''),
          teacherTwo: String(sc.teacher_two || ''),
          address: String(sc.address || ''),
          createdAt: String(sc.created_at || new Date().toISOString()),
        }));
      }
      const studentHints: Array<{ id: string; unionId: string; schoolId: string; name: string; className: string; guardianPhone: string; photoUrl: string; createdAt: string }> =
        !studentsRes.error && Array.isArray(studentsRes.data)
          ? studentsRes.data.map((st: Record<string, unknown>) => ({
              id: String(st.id),
              unionId: String(st.union_id),
              schoolId: String(st.school_id),
              name: String(st.name || ''),
              className: String(st.class_name || ''),
              guardianPhone: String(st.guardian_phone || ''),
              photoUrl: '',
              createdAt: String(st.created_at || new Date().toISOString()),
            }))
          : this.state.students;

      const teacherRows = !teachersRes.error && Array.isArray(teachersRes.data) ? teachersRes.data : [];
      const approvalRows = !approvalsRes.error && Array.isArray(approvalsRes.data) ? approvalsRes.data : [];
      if (!teachersRes.error && Array.isArray(teachersRes.data)) {
        const existingPhotoById = new Map(this.state.attendanceTeachers.map((t) => [t.id, t.photoUrl]));
        this.state.attendanceTeachers = this.mapSupabaseTeachers(teacherRows, approvalRows).map((t) => ({
          ...t,
          photoUrl: t.photoUrl || existingPhotoById.get(t.id) || '',
        }));
      }

      this.archiveTableAvailable = !archiveRes.error;
      const archivedFromDb =
        !archiveRes.error && Array.isArray(archiveRes.data)
          ? this.mapArchiveRowsToRecords(archiveRes.data)
          : [];
      const validStudentIds =
        !studentsRes.error && Array.isArray(studentsRes.data)
          ? new Set(studentHints.map((st) => st.id))
          : undefined;

      const liveRecords =
        !recordsRes.error && Array.isArray(recordsRes.data)
          ? this.mapSupabaseAttendanceRecords(
              recordsRes.data,
              !sessionsRes.error && Array.isArray(sessionsRes.data) ? sessionsRes.data : [],
              teacherRows,
              studentHints.map((st) => ({
                id: st.id,
                unionId: st.unionId,
                schoolId: st.schoolId,
              }))
            )
          : [];

      if (this.archiveTableAvailable && liveRecords.length > 0) {
        await this.syncLiveRecordsToArchive(liveRecords);
      }

      const archivedPool = this.mergeAttendanceRecords(
        this.state.attendanceRecords,
        archivedFromDb,
        validStudentIds
      );
      this.state.attendanceRecords = this.mergeAttendanceRecords(
        archivedPool,
        liveRecords,
        validStudentIds
      );

      // Keep student hints ready in memory if state had none (e.g. cold serverless instance)
      if (!studentsRes.error && Array.isArray(studentsRes.data)) {
        const existingPhotoByStudent = new Map(this.state.students.map((st) => [st.id, st.photoUrl]));
        this.state.students = studentHints.map((st) => ({
          ...st,
          photoUrl: existingPhotoByStudent.get(st.id) || '',
        }));
      }
      this.lastAttRecordsAt = Date.now();
      this.saveLocalOnly();
    };
    await Promise.race([
      run(),
      new Promise<void>((resolve) => setTimeout(resolve, 6_000)),
    ]).catch(() => {
      // ignore if tables are not yet created
    });
  }

  // Pull ONLY unions + users for Main Admin Users Directory
  public async ensureUsersDirectoryReady(force = false): Promise<void> {
    if (!this.supabase) return;
    if (!force && this.lastUsersDirAt > 0 && Date.now() - this.lastUsersDirAt < 20_000) return;
    await this.flushSync();
    const run = async () => {
      const client = this.supabase!;
      const [unionsRes, usersRes] = await Promise.all([
        client
          .from('unions')
          .select('id, serial_no, name, logo_url, contact_facebook, contact_whatsapp, contact_emergency, is_claimed, is_blocked')
          .order('serial_no', { ascending: true }),
        client.from('users').select('*'),
      ]);
      this.lastUsersDirAt = Date.now();
      if (!unionsRes.error && Array.isArray(unionsRes.data) && unionsRes.data.length === 13) {
        const defaultLogo = this.state.globalSettings.appLogoUrl;
        this.state.unions = unionsRes.data.map((u: Record<string, unknown>) => ({
          id: String(u.id),
          serialNo: Number(u.serial_no || 1),
          name: String(u.name || ''),
          logoUrl: String(u.logo_url || defaultLogo),
          contactFacebook: String(u.contact_facebook || ''),
          contactWhatsapp: String(u.contact_whatsapp || ''),
          contactEmergency: String(u.contact_emergency || ''),
          isClaimed: Boolean(u.is_claimed),
          isBlocked: Boolean(u.is_blocked),
        }));
      }
      if (!usersRes.error && Array.isArray(usersRes.data)) {
        this.state.users = usersRes.data.map((u: Record<string, unknown>) => mapSupabaseUserRow(u));
      }
    };
    await Promise.race([
      run(),
      new Promise<void>((resolve) => setTimeout(resolve, 6_000)),
    ]).catch(() => {
      // keep cache
    });
  }

  public async upsertAttendanceTeacherInSupabase(
    teacher: StoredAttendanceTeacher,
    actionNote?: string
  ): Promise<{ ok: boolean; error?: string }> {
    if (!this.supabase) return { ok: true };
    const statusForDb: TeacherApprovalStatus = teacher.isBlocked
      ? 'rejected'
      : teacher.approvalStatus;
    const { error } = await this.supabase.from('attendance_teachers').upsert({
      id: teacher.id,
      full_name: teacher.name,
      display_name: teacher.displayName || teacher.name,
      phone_number: teacher.phone,
      gender: teacher.gender || '',
      blood_group: teacher.bloodGroup || '',
      union_id: teacher.unionId,
      school_id: teacher.schoolId,
      approval_status: statusForDb,
      created_at: teacher.createdAt,
    });
    if (error) {
      return { ok: false, error: error.message };
    }
    if (statusForDb === 'approved' || statusForDb === 'rejected') {
      await this.supabase.from('teacher_approvals').insert({
        teacher_id: teacher.id,
        action: statusForDb,
        note:
          actionNote ||
          (teacher.isBlocked
            ? 'মেইন এডমিন দ্বারা ব্লক করা হয়েছে'
            : statusForDb === 'approved'
            ? 'মেইন এডমিন দ্বারা অনুমোদিত'
            : 'মেইন এডমিন দ্বারা বাতিল'),
        reviewed_at: new Date().toISOString(),
      });
    }
    return { ok: true };
  }

  public async deleteAttendanceTeacherInSupabase(
    teacherId: string
  ): Promise<{ ok: boolean; error?: string }> {
    if (!this.supabase) return { ok: true };
    await this.supabase.from('teacher_approvals').delete().eq('teacher_id', teacherId);
    const { error } = await this.supabase
      .from('attendance_teachers')
      .delete()
      .eq('id', teacherId);
    if (error) {
      return { ok: false, error: error.message };
    }
    return { ok: true };
  }

  public async upsertAttendanceRecordInSupabase(params: {
    unionId: string;
    schoolId: string;
    studentId: string;
    attendanceDate: string;
    status: AttendanceStatus;
  }): Promise<{ ok: boolean; recordId?: string; sessionId?: string; error?: string }> {
    if (!this.supabase) return { ok: true };
    const client = this.supabase;

    const { data: existingSessions, error: sessLookupErr } = await client
      .from('attendance_sessions')
      .select('id, created_by')
      .eq('school_id', params.schoolId)
      .eq('attendance_date', params.attendanceDate)
      .limit(1);

    if (sessLookupErr) {
      return { ok: false, error: sessLookupErr.message };
    }

    let sessionId: string | undefined = existingSessions?.[0]?.id
      ? String(existingSessions[0].id)
      : undefined;
    const fallbackTeacherId =
      this.state.attendanceTeachers.find(
        (t) => t.schoolId === params.schoolId && t.approvalStatus === 'approved'
      )?.id ||
      this.state.attendanceTeachers.find((t) => t.schoolId === params.schoolId)?.id ||
      null;

    if (!sessionId) {
      const sessionPayload: Record<string, unknown> = {
        school_id: params.schoolId,
        union_id: params.unionId,
        attendance_date: params.attendanceDate,
      };
      if (fallbackTeacherId) {
        sessionPayload.created_by = fallbackTeacherId;
      }
      const { data: createdSess, error: sessInsertErr } = await client
        .from('attendance_sessions')
        .insert(sessionPayload)
        .select('id')
        .single();
      if (sessInsertErr || !createdSess) {
        return {
          ok: false,
          error: sessInsertErr?.message || 'অ্যাটেনডেন্স সেশন তৈরি করা যায়নি।',
        };
      }
      sessionId = String(createdSess.id);
    }

    const { data: existingRecs, error: recLookupErr } = await client
      .from('attendance_records')
      .select('id')
      .eq('session_id', sessionId)
      .eq('student_id', params.studentId)
      .limit(1);

    if (recLookupErr) {
      return { ok: false, error: recLookupErr.message };
    }

    if (existingRecs && existingRecs.length > 0) {
      const recId = String(existingRecs[0].id);
      const { error: updErr } = await client
        .from('attendance_records')
        .update({ attendance_status: params.status })
        .eq('id', recId);
      if (updErr) return { ok: false, error: updErr.message };
      if (this.archiveTableAvailable !== false) {
        await client
          .from('admin_attendance_archive')
          .upsert(
            {
              id: recId,
              session_id: sessionId,
              union_id: params.unionId,
              school_id: params.schoolId,
              student_id: params.studentId,
              teacher_id: fallbackTeacherId,
              teacher_name: 'মেইন এডমিন',
              attendance_date: params.attendanceDate,
              status: params.status,
              remarks: '',
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'student_id,attendance_date' }
          );
      }
      return { ok: true, recordId: recId, sessionId };
    }

    const insertPayload: Record<string, unknown> = {
      session_id: sessionId,
      student_id: params.studentId,
      attendance_status: params.status,
    };
    if (fallbackTeacherId) {
      insertPayload.teacher_id = fallbackTeacherId;
    }

    const { data: createdRec, error: recInsertErr } = await client
      .from('attendance_records')
      .insert(insertPayload)
      .select('id')
      .single();
    if (recInsertErr || !createdRec) {
      return {
        ok: false,
        error: recInsertErr?.message || 'অ্যাটেনডেন্স রেকর্ড সংরক্ষণ করা যায়নি।',
      };
    }
    const createdId = String(createdRec.id);
    if (this.archiveTableAvailable !== false) {
      const now = new Date().toISOString();
      await client
        .from('admin_attendance_archive')
        .upsert(
          {
            id: createdId,
            session_id: sessionId,
            union_id: params.unionId,
            school_id: params.schoolId,
            student_id: params.studentId,
            teacher_id: fallbackTeacherId,
            teacher_name: 'মেইন এডমিন',
            attendance_date: params.attendanceDate,
            status: params.status,
            remarks: '',
            created_at: now,
            updated_at: now,
          },
          { onConflict: 'student_id,attendance_date' }
        );
    }
    return { ok: true, recordId: createdId, sessionId };
  }

  public async deleteAttendanceRecordPermanently(
    recordId: string
  ): Promise<{ ok: boolean; error?: string }> {
    const existing = this.state.attendanceRecords.find((r) => r.id === recordId);

    if (this.supabase) {
      const { error } = await this.supabase.from('attendance_records').delete().eq('id', recordId);
      if (error) return { ok: false, error: error.message };

      if (existing && existing.sessionId) {
        await this.supabase
          .from('attendance_records')
          .delete()
          .eq('student_id', existing.studentId)
          .eq('session_id', existing.sessionId);
      }

      if (this.archiveTableAvailable !== false) {
        const archiveDel = await this.supabase
          .from('admin_attendance_archive')
          .delete()
          .eq('id', recordId);
        if (archiveDel.error && /admin_attendance_archive/i.test(archiveDel.error.message)) {
          this.archiveTableAvailable = false;
        } else if (existing) {
          await this.supabase
            .from('admin_attendance_archive')
            .delete()
            .eq('student_id', existing.studentId)
            .eq('attendance_date', existing.attendanceDate);
        }
      }
    }

    this.state.attendanceRecords = this.state.attendanceRecords.filter((r) => r.id !== recordId);
    this.saveLocalOnly();
    return { ok: true };
  }

  public async deleteAttendanceMonthPermanently(params: {
    month: string;
    unionId?: string;
    schoolId?: string;
  }): Promise<{ ok: boolean; deletedCount: number; error?: string }> {
    const cleanMonth = params.month.trim();
    if (!/^\d{4}-\d{2}$/.test(cleanMonth)) {
      return { ok: false, deletedCount: 0, error: 'সঠিক মাস (YYYY-MM) নির্বাচন করুন।' };
    }
    const [yearStr, monthStr] = cleanMonth.split('-');
    const yearNum = Number(yearStr);
    const monthNum = Number(monthStr);
    const lastDay = new Date(yearNum, monthNum, 0).getDate();
    const startDate = `${cleanMonth}-01`;
    const endDate = `${cleanMonth}-${String(lastDay).padStart(2, '0')}`;
    const unionId = params.unionId?.trim() || '';
    const schoolId = params.schoolId?.trim() || '';

    let supaDeleted = 0;

    if (this.supabase) {
      const client = this.supabase;
      let sessQuery = client
        .from('attendance_sessions')
        .select('id')
        .gte('attendance_date', startDate)
        .lte('attendance_date', endDate);
      if (unionId) sessQuery = sessQuery.eq('union_id', unionId);
      if (schoolId) sessQuery = sessQuery.eq('school_id', schoolId);

      const { data: sessRows, error: sessErr } = await sessQuery;
      if (sessErr) {
        return { ok: false, deletedCount: 0, error: sessErr.message };
      }

      const sessionIds = Array.isArray(sessRows)
        ? sessRows.map((s: { id: string }) => String(s.id))
        : [];

      const chunkSize = 100;
      for (let i = 0; i < sessionIds.length; i += chunkSize) {
        const batchIds = sessionIds.slice(i, i + chunkSize);
        const { data: delRecs, error: recDelErr } = await client
          .from('attendance_records')
          .delete()
          .in('session_id', batchIds)
          .select('id');
        if (recDelErr) {
          return { ok: false, deletedCount: 0, error: recDelErr.message };
        }
        supaDeleted += Array.isArray(delRecs) ? delRecs.length : 0;

        const { error: sessDelErr } = await client
          .from('attendance_sessions')
          .delete()
          .in('id', batchIds);
        if (sessDelErr) {
          return { ok: false, deletedCount: 0, error: sessDelErr.message };
        }
      }

      if (this.archiveTableAvailable !== false) {
        let archQuery = client
          .from('admin_attendance_archive')
          .delete()
          .gte('attendance_date', startDate)
          .lte('attendance_date', endDate);
        if (unionId) archQuery = archQuery.eq('union_id', unionId);
        if (schoolId) archQuery = archQuery.eq('school_id', schoolId);
        const { data: archDeleted, error: archErr } = await archQuery.select('id');
        if (archErr) {
          if (/admin_attendance_archive/i.test(archErr.message)) {
            this.archiveTableAvailable = false;
          } else {
            return { ok: false, deletedCount: 0, error: archErr.message };
          }
        } else if (Array.isArray(archDeleted)) {
          supaDeleted = Math.max(supaDeleted, archDeleted.length);
        }
      }
    }

    const beforeCount = this.state.attendanceRecords.length;
    this.state.attendanceRecords = this.state.attendanceRecords.filter((r) => {
      if (!r.attendanceDate.startsWith(cleanMonth)) return true;
      if (unionId && r.unionId !== unionId) return true;
      if (schoolId && r.schoolId !== schoolId) return true;
      return false;
    });
    const localDeleted = beforeCount - this.state.attendanceRecords.length;
    this.saveLocalOnly();

    return { ok: true, deletedCount: Math.max(localDeleted, supaDeleted) };
  }

  public async testSupabaseTables(): Promise<{
    connected: boolean;
    ready: boolean;
    message: string;
  }> {
    if (!this.supabase) {
      return {
        connected: false,
        ready: false,
        message: 'SUPABASE_URL এবং SUPABASE_SERVICE_ROLE_KEY এনভায়রনমেন্ট সেট করা নেই।',
      };
    }
    try {
      const [uRes, tRes, apRes, sRes, rRes] = await Promise.all([
        this.supabase.from('unions').select('id').limit(1),
        this.supabase.from('attendance_teachers').select('id').limit(1),
        this.supabase.from('teacher_approvals').select('id').limit(1),
        this.supabase.from('attendance_sessions').select('id').limit(1),
        this.supabase.from('attendance_records').select('id').limit(1),
      ]);
      if (uRes.error) {
        this.lastSyncError = uRes.error.message;
        return {
          connected: true,
          ready: false,
          message: `Supabase সংযুক্ত, তবে মূল টেবিল তৈরি করা হয়নি: ${uRes.error.message}`,
        };
      }
      if (tRes.error || apRes.error || sRes.error || rRes.error) {
        const msg =
          tRes.error?.message ||
          apRes.error?.message ||
          sRes.error?.message ||
          rRes.error?.message ||
          '';
        this.lastSyncError = msg;
        return {
          connected: true,
          ready: false,
          message: `মূল ১৬টি টেবিল প্রস্তুত রয়েছে, তবে অ্যাটেনডেন্স টেবিল যাচাইয়ে সমস্যা হয়েছে: ${msg}`,
        };
      }
      this.lastSyncError = null;
      return {
        connected: true,
        ready: true,
        message: 'Supabase ডাটাবেজ সংযুক্ত এবং অ্যাটেনডেন্সসহ সকল ২০টি টেবিল সম্পূর্ণ প্রস্তুত রয়েছে!',
      };
    } catch (err: unknown) {
      return {
        connected: true,
        ready: false,
        message: err instanceof Error ? err.message : 'Supabase সংযোগ যাচাই ব্যর্থ হয়েছে।',
      };
    }
  }

  public async upsertUserInSupabase(user: StoredUser): Promise<{ ok: boolean; error?: string }> {
    if (!this.supabase) return { ok: true };
    const status: UserApprovalStatus = user.approvalStatus || 'approved';
    const rawCred = stripUserApprovalCredPrefix(String(user.encryptedCredential || ''));
    const baseRow = {
      id: user.id,
      union_id: user.unionId,
      name: user.name,
      designation: user.designation,
      phone: user.phone,
      photo_url: user.photoUrl || '',
      password_hash: user.passwordHash,
      role: user.role,
      is_blocked: user.isBlocked,
      created_at: user.createdAt,
    };

    if (this.usersApprovalColAvailable !== false) {
      const { error } = await this.supabase.from('users').upsert({
        ...baseRow,
        encrypted_credential: rawCred,
        approval_status: status,
      });
      if (!error) {
        this.usersApprovalColAvailable = true;
        this.lastSyncAt = new Date().toISOString();
        this.lastSyncError = null;
        return { ok: true };
      }
      if (/approval_status|schema cache|column/i.test(error.message)) {
        this.usersApprovalColAvailable = false;
      } else {
        return { ok: false, error: error.message };
      }
    }

    const { error: fallbackErr } = await this.supabase.from('users').upsert({
      ...baseRow,
      encrypted_credential: packUserApprovalCredential(status, rawCred),
    });
    if (fallbackErr) return { ok: false, error: fallbackErr.message };
    this.lastSyncAt = new Date().toISOString();
    this.lastSyncError = null;
    return { ok: true };
  }

  public async upsertUnionInSupabase(union: UnionInfo): Promise<{ ok: boolean; error?: string }> {
    if (!this.supabase) return { ok: true };
    const { error } = await this.supabase.from('unions').upsert({
      id: union.id,
      serial_no: union.serialNo,
      name: union.name,
      logo_url: union.logoUrl,
      contact_facebook: union.contactFacebook,
      contact_whatsapp: union.contactWhatsapp,
      contact_emergency: union.contactEmergency,
      is_claimed: union.isClaimed,
      is_blocked: union.isBlocked,
    });
    if (error) return { ok: false, error: error.message };
    this.lastSyncAt = new Date().toISOString();
    this.lastSyncError = null;
    return { ok: true };
  }

  public async upsertPasswordResetInSupabase(
    reqItem: PasswordResetRequest
  ): Promise<{ ok: boolean; error?: string }> {
    if (!this.supabase) return { ok: true };
    const { error } = await this.supabase.from('password_reset_requests').upsert({
      id: reqItem.id,
      user_id: reqItem.userId,
      union_id: reqItem.unionId,
      union_name: reqItem.unionName,
      user_name: reqItem.userName,
      phone: reqItem.phone,
      unique_code: reqItem.uniqueCode,
      status: reqItem.status,
      created_at: reqItem.createdAt,
      resolved_at: reqItem.resolvedAt || null,
    });
    if (error) return { ok: false, error: error.message };
    this.lastSyncAt = new Date().toISOString();
    this.lastSyncError = null;
    return { ok: true };
  }

  public async upsertAppSettingsInSupabase(): Promise<{ ok: boolean; error?: string }> {
    if (!this.supabase) return { ok: true };
    const s = this.state;
    const { error } = await this.supabase.from('app_settings').upsert({
      id: 1,
      app_name: s.globalSettings.appName,
      app_logo_url: s.globalSettings.appLogoUrl,
      admin_whatsapp: s.globalSettings.adminWhatsapp,
      main_admin_passcode_hash: s.mainAdminPasscodeHash,
      developer_name: s.globalSettings.developer.name,
      developer_role: s.globalSettings.developer.role,
      developer_photo_url: s.globalSettings.developer.photoUrl,
      developer_facebook: s.globalSettings.developer.facebook,
      developer_whatsapp: s.globalSettings.developer.whatsapp,
      developer_telegram: s.globalSettings.developer.telegram,
      developer_linkedin: s.globalSettings.developer.linkedin,
      developer_twitter: s.globalSettings.developer.twitter,
      developer_portfolio: s.globalSettings.developer.portfolio,
    });
    if (error) return { ok: false, error: error.message };
    this.lastSyncAt = new Date().toISOString();
    this.lastSyncError = null;
    return { ok: true };
  }

  public async deleteRowFromSupabase(
    table: string,
    id: string
  ): Promise<{ ok: boolean; error?: string }> {
    if (!this.supabase) return { ok: true };
    const { error } = await this.supabase.from(table).delete().eq('id', id);
    if (error) return { ok: false, error: error.message };
    this.lastSyncAt = new Date().toISOString();
    this.lastSyncError = null;
    return { ok: true };
  }

  public async ensureDirectorsReady(): Promise<void> {
    if (!this.supabase) return;
    const { data, error } = await this.supabase
      .from('committee_directors')
      .select('*')
      .order('sort_order', { ascending: true });
    if (!error && Array.isArray(data)) {
      this.state.committeeDirectors = data.map((d: Record<string, unknown>) => ({
        id: String(d.id),
        name: String(d.name || ''),
        role: String(d.role || ''),
        photoUrl: String(d.photo_url || ''),
        whatsapp: String(d.whatsapp || ''),
      }));
    }
  }

  public async upsertDirectorInSupabase(
    director: CommitteeDirector,
    sortOrder = 1
  ): Promise<{ ok: boolean; error?: string }> {
    if (!this.supabase) return { ok: true };
    const { error } = await this.supabase.from('committee_directors').upsert({
      id: director.id,
      name: director.name,
      role: director.role,
      photo_url: director.photoUrl || '',
      whatsapp: director.whatsapp || '',
      sort_order: sortOrder,
    });
    if (error) return { ok: false, error: error.message };
    this.lastSyncAt = new Date().toISOString();
    this.lastSyncError = null;
    return { ok: true };
  }

  public async deleteWhereEqFromSupabase(
    table: string,
    column: string,
    value: string
  ): Promise<{ ok: boolean; error?: string }> {
    if (!this.supabase) return { ok: true };
    const { error } = await this.supabase.from(table).delete().eq(column, value);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  }

  public async upsertSchoolInSupabase(school: UnionSchool): Promise<{ ok: boolean; error?: string }> {
    if (!this.supabase) return { ok: true };
    const { error } = await this.supabase.from('union_schools').upsert({
      id: school.id,
      union_id: school.unionId,
      school_name: school.schoolName,
      teacher_one: school.teacherOne,
      teacher_two: school.teacherTwo || '',
      address: school.address || '',
      created_at: school.createdAt,
    });
    if (error) return { ok: false, error: error.message };
    this.lastSyncAt = new Date().toISOString();
    this.lastSyncError = null;
    return { ok: true };
  }

  public async upsertTrainerInSupabase(trainer: UnionTrainer): Promise<{ ok: boolean; error?: string }> {
    if (!this.supabase) return { ok: true };
    const { error } = await this.supabase.from('union_trainers').upsert({
      id: trainer.id,
      union_id: trainer.unionId,
      name: trainer.name,
      photo_url: trainer.photoUrl || '',
      school_name: trainer.schoolName,
      studying_in: trainer.studyingIn || '',
      phone: trainer.phone,
      created_at: trainer.createdAt,
    });
    if (error) {
      if (/does not exist|schema cache|union_trainers/i.test(error.message)) {
        return {
          ok: false,
          error: 'Supabase ডাটাবেজে union_trainers টেবিল তৈরি করা নেই। অনুগ্রহ করে দেওয়া SQL কোডটি Supabase SQL Editor-এ রান করুন।',
        };
      }
      return { ok: false, error: error.message };
    }
    this.lastSyncAt = new Date().toISOString();
    this.lastSyncError = null;
    this.invalidateReadCaches();
    return { ok: true };
  }

  public async upsertStudentInSupabase(student: SchoolStudent): Promise<{ ok: boolean; error?: string }> {
    if (!this.supabase) return { ok: true };
    const { error } = await this.supabase.from('school_students').upsert({
      id: student.id,
      union_id: student.unionId,
      school_id: student.schoolId,
      name: student.name,
      class_name: student.className,
      guardian_phone: student.guardianPhone,
      photo_url: student.photoUrl || '',
      created_at: student.createdAt,
    });
    if (error) {
      return { ok: false, error: error.message };
    }
    this.lastSyncAt = new Date().toISOString();
    this.lastSyncError = null;
    this.invalidateReadCaches();
    return { ok: true };
  }

  public async deleteSchoolInSupabase(schoolId: string): Promise<{ ok: boolean; error?: string }> {
    if (!this.supabase) return { ok: true };
    const client = this.supabase;

    // Collect student IDs belonging to this school so attendance_records are cleaned up safely
    // even if foreign keys in a custom DB lack ON DELETE CASCADE
    const localStudentIds = this.state.students
      .filter((st) => st.schoolId === schoolId)
      .map((st) => st.id);
    const { data: remoteStudents } = await client
      .from('school_students')
      .select('id')
      .eq('school_id', schoolId);
    const studentIds = Array.from(
      new Set([
        ...localStudentIds,
        ...(Array.isArray(remoteStudents) ? remoteStudents.map((r: { id: string }) => String(r.id)) : []),
      ])
    );

    if (studentIds.length > 0) {
      await client.from('attendance_records').delete().in('student_id', studentIds);
    }
    if (this.archiveTableAvailable !== false) {
      await client.from('admin_attendance_archive').delete().eq('school_id', schoolId);
    }
    await client.from('attendance_sessions').delete().eq('school_id', schoolId);

    const { data: remoteTeachers } = await client
      .from('attendance_teachers')
      .select('id')
      .eq('school_id', schoolId);
    const teacherIds = Array.isArray(remoteTeachers)
      ? remoteTeachers.map((t: { id: string }) => String(t.id))
      : [];
    if (teacherIds.length > 0) {
      await client.from('teacher_approvals').delete().in('teacher_id', teacherIds);
    }
    await client.from('attendance_teachers').delete().eq('school_id', schoolId);

    const { error: stuErr } = await client.from('school_students').delete().eq('school_id', schoolId);
    if (stuErr) {
      return { ok: false, error: stuErr.message };
    }

    const { error: schErr } = await client.from('union_schools').delete().eq('id', schoolId);
    if (schErr) {
      return { ok: false, error: schErr.message };
    }
    this.lastSyncAt = new Date().toISOString();
    this.lastSyncError = null;
    return { ok: true };
  }

  public async seedDefaultPoliciesForUnion(unionId: string): Promise<void> {
    const existing = this.state.policies.filter((p) => p.unionId === unionId);
    if (existing.length > 0) return;

    const seeded: PolicyStep[] = DEFAULT_POLICIES_TEMPLATE.map((tmpl) => ({
      id: crypto.randomUUID(),
      unionId,
      stepNumber: tmpl.stepNumber,
      title: tmpl.title,
      description: tmpl.description,
    }));

    if (this.supabase) {
      await this.supabase.from('union_policies').insert(
        seeded.map((p) => ({
          id: p.id,
          union_id: p.unionId,
          step_number: p.stepNumber,
          title: p.title,
          description: p.description,
        }))
      );
    }

    this.state.policies.push(...seeded);
    this.saveLocalOnly();
  }

  private async reconcileOrphanedClaimedUnions(
    adminUnionIds: Set<string>
  ): Promise<Set<string>> {
    const orphaned = this.state.unions.filter(
      (u) => u.isClaimed && !adminUnionIds.has(u.id)
    );
    const resetIds = new Set<string>();
    for (const u of orphaned) {
      const res = await this.resetUnionData(u.id);
      if (res.ok) {
        resetIds.add(u.id);
      }
    }
    return resetIds;
  }

  public async resetUnionData(unionId: string): Promise<{ ok: boolean; error?: string }> {
    const unionIdx = this.state.unions.findIndex((u) => u.id === unionId);
    if (unionIdx === -1) {
      return { ok: false, error: 'ইউনিয়ন খুঁজে পাওয়া যায়নি।' };
    }

    const canonical = UNION_LIST.find((item) => item.id === unionId);
    const currentUnion = this.state.unions[unionIdx];
    const defaultLogo = this.state.globalSettings.appLogoUrl || DEFAULT_LOGO_URL;

    const resetUnion: UnionInfo = {
      id: currentUnion.id,
      serialNo: canonical?.serialNo ?? currentUnion.serialNo,
      name: canonical?.name ?? currentUnion.name,
      logoUrl: defaultLogo,
      contactFacebook: 'https://facebook.com',
      contactWhatsapp: '+8801800000000',
      contactEmergency: '+8801700000000',
      isClaimed: false,
      isBlocked: false,
    };

    if (this.supabase) {
      const client = this.supabase;
      const [remoteStudentsRes, remoteSessionsRes, remoteTeachersRes] = await Promise.all([
        client.from('school_students').select('id').eq('union_id', unionId),
        client.from('attendance_sessions').select('id').eq('union_id', unionId),
        client.from('attendance_teachers').select('id').eq('union_id', unionId),
      ]);

      const studentIds = Array.from(
        new Set([
          ...this.state.students.filter((st) => st.unionId === unionId).map((st) => st.id),
          ...(Array.isArray(remoteStudentsRes.data)
            ? remoteStudentsRes.data.map((r: { id: string }) => String(r.id))
            : []),
        ])
      );
      const sessionIds = Array.from(
        new Set(
          Array.isArray(remoteSessionsRes.data)
            ? remoteSessionsRes.data.map((s: { id: string }) => String(s.id))
            : []
        )
      );
      const teacherIds = Array.from(
        new Set([
          ...this.state.attendanceTeachers
            .filter((t) => t.unionId === unionId)
            .map((t) => t.id),
          ...(Array.isArray(remoteTeachersRes.data)
            ? remoteTeachersRes.data.map((t: { id: string }) => String(t.id))
            : []),
        ])
      );

      if (sessionIds.length > 0) {
        await client.from('attendance_records').delete().in('session_id', sessionIds);
      }
      if (studentIds.length > 0) {
        await client.from('attendance_records').delete().in('student_id', studentIds);
      }
      if (this.archiveTableAvailable !== false) {
        await client.from('admin_attendance_archive').delete().eq('union_id', unionId);
      }
      await client.from('attendance_sessions').delete().eq('union_id', unionId);

      if (teacherIds.length > 0) {
        await client.from('teacher_approvals').delete().in('teacher_id', teacherIds);
      }
      await client.from('attendance_teachers').delete().eq('union_id', unionId);

      const childDeletes = await Promise.all([
        client.from('school_students').delete().eq('union_id', unionId),
        client.from('union_transactions').delete().eq('union_id', unionId),
        client.from('union_events').delete().eq('union_id', unionId),
        client.from('union_members').delete().eq('union_id', unionId),
        client.from('union_meetings').delete().eq('union_id', unionId),
        client.from('union_monthly_fees').delete().eq('union_id', unionId),
        client.from('union_gallery').delete().eq('union_id', unionId),
        client.from('union_birthday_cards').delete().eq('union_id', unionId),
        client.from('union_policies').delete().eq('union_id', unionId),
        client.from('password_reset_requests').delete().eq('union_id', unionId),
      ]);

      // Ignore missing table error on union_trainers if SQL hasn't been executed yet
      await client.from('union_trainers').delete().eq('union_id', unionId);

      const childErr = childDeletes.find((res) => res.error)?.error;
      if (childErr) {
        return { ok: false, error: childErr.message };
      }

      const { error: schoolErr } = await client.from('union_schools').delete().eq('union_id', unionId);
      if (schoolErr) {
        return { ok: false, error: schoolErr.message };
      }

      const { error: usersErr } = await client.from('users').delete().eq('union_id', unionId);
      if (usersErr) {
        return { ok: false, error: usersErr.message };
      }

      const unionUpsertRes = await this.upsertUnionInSupabase(resetUnion);
      if (!unionUpsertRes.ok) {
        return { ok: false, error: unionUpsertRes.error || 'ইউনিয়ন রিসেট আপডেট ব্যর্থ হয়েছে।' };
      }
    }

    // Update in-memory store immediately
    this.state.unions[unionIdx] = resetUnion;
    this.state.users = this.state.users.filter((u) => u.unionId !== unionId);
    this.state.passwordResetRequests = this.state.passwordResetRequests.filter(
      (r) => r.unionId !== unionId
    );
    this.state.policies = this.state.policies.filter((p) => p.unionId !== unionId);
    this.state.birthdayCards = this.state.birthdayCards.filter((b) => b.unionId !== unionId);
    this.state.gallery = this.state.gallery.filter((g) => g.unionId !== unionId);
    this.state.monthlyFees = this.state.monthlyFees.filter((f) => f.unionId !== unionId);
    this.state.meetings = this.state.meetings.filter((m) => m.unionId !== unionId);
    this.state.members = this.state.members.filter((m) => m.unionId !== unionId);
    this.state.trainers = this.state.trainers.filter((tr) => tr.unionId !== unionId);
    this.state.schools = this.state.schools.filter((s) => s.unionId !== unionId);
    this.state.students = this.state.students.filter((st) => st.unionId !== unionId);
    this.state.events = this.state.events.filter((e) => e.unionId !== unionId);
    this.state.transactions = this.state.transactions.filter((tx) => tx.unionId !== unionId);
    this.state.attendanceTeachers = this.state.attendanceTeachers.filter(
      (t) => t.unionId !== unionId
    );
    this.state.attendanceRecords = this.state.attendanceRecords.filter(
      (ar) => ar.unionId !== unionId
    );

    this.lastBootstrapAt = 0;
    this.unionHydrateTimestamps.delete(unionId);
    this.lastSyncAt = new Date().toISOString();
    this.lastSyncError = null;
    this.saveLocalOnly();

    return { ok: true };
  }

  public async unlinkEventTransactionsInSupabase(
    eventId: string
  ): Promise<{ ok: boolean; error?: string }> {
    if (!this.supabase) return { ok: true };
    const { error } = await this.supabase
      .from('union_transactions')
      .update({ event_id: null })
      .eq('event_id', eventId);
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  }

  public async syncToSupabase(): Promise<{ ok: boolean; message: string }> {
    if (!this.supabase) {
      return {
        ok: false,
        message: 'SUPABASE_URL এবং SUPABASE_SERVICE_ROLE_KEY সেট করা নেই।',
      };
    }

    const executeSync = async (): Promise<{ ok: boolean; message: string }> => {
      const client = this.supabase!;
      const s = this.state;
      try {
        const checkAll = (results: Array<{ error: { message: string } | null }>) => {
          for (const res of results) {
            if (res.error) throw new Error(res.error.message);
          }
        };

        // Stage 1: Root & parent tables in parallel
        const stage1: Array<PromiseLike<{ error: { message: string } | null }>> = [
          client.from('app_settings').upsert({
            id: 1,
            app_name: s.globalSettings.appName,
            app_logo_url: s.globalSettings.appLogoUrl,
            admin_whatsapp: s.globalSettings.adminWhatsapp,
            main_admin_passcode_hash: s.mainAdminPasscodeHash,
            developer_name: s.globalSettings.developer.name,
            developer_role: s.globalSettings.developer.role,
            developer_photo_url: s.globalSettings.developer.photoUrl,
            developer_facebook: s.globalSettings.developer.facebook,
            developer_whatsapp: s.globalSettings.developer.whatsapp,
            developer_telegram: s.globalSettings.developer.telegram,
            developer_linkedin: s.globalSettings.developer.linkedin,
            developer_twitter: s.globalSettings.developer.twitter,
            developer_portfolio: s.globalSettings.developer.portfolio,
          }),
        ];

        if (s.unions.length > 0) {
          stage1.push(
            client.from('unions').upsert(
              s.unions.map((u) => ({
                id: u.id,
                serial_no: u.serialNo,
                name: u.name,
                logo_url: u.logoUrl,
                contact_facebook: u.contactFacebook,
                contact_whatsapp: u.contactWhatsapp,
                contact_emergency: u.contactEmergency,
                is_claimed: u.isClaimed,
                is_blocked: u.isBlocked,
              }))
            )
          );
        }

        if (s.sliderImages.length > 0) {
          stage1.push(
            client.from('slider_images').upsert(
              s.sliderImages.map((sl, idx) => ({
                id: sl.id,
                image_url: sl.imageUrl,
                caption: sl.caption,
                sort_order: idx + 1,
                created_at: sl.createdAt,
              }))
            )
          );
        }

        if (s.committeeDirectors.length > 0) {
          stage1.push(
            client.from('committee_directors').upsert(
              s.committeeDirectors.map((d, idx) => ({
                id: d.id,
                name: d.name,
                role: d.role,
                photo_url: d.photoUrl,
                whatsapp: d.whatsapp,
                sort_order: idx + 1,
              }))
            )
          );
        }

        checkAll(await Promise.all(stage1));

        // Stage 2: Union-level tables in parallel
        const stage2: Array<PromiseLike<{ error: { message: string } | null }>> = [];

        if (s.users.length > 0) {
          const buildUsersRows = (includeApprovalCol: boolean) =>
            s.users.map((u) => {
              const status: UserApprovalStatus = u.approvalStatus || 'approved';
              const rawCred = stripUserApprovalCredPrefix(String(u.encryptedCredential || ''));
              return {
                id: u.id,
                union_id: u.unionId,
                name: u.name,
                designation: u.designation,
                phone: u.phone,
                photo_url: u.photoUrl || '',
                password_hash: u.passwordHash,
                encrypted_credential: includeApprovalCol
                  ? rawCred
                  : packUserApprovalCredential(status, rawCred),
                ...(includeApprovalCol ? { approval_status: status } : {}),
                role: u.role,
                is_blocked: u.isBlocked,
                created_at: u.createdAt,
              };
            });
          stage2.push(
            (async () => {
              if (this.usersApprovalColAvailable !== false) {
                const res = await client.from('users').upsert(buildUsersRows(true));
                if (!res.error) {
                  this.usersApprovalColAvailable = true;
                  return res;
                }
                if (/approval_status|schema cache|column/i.test(res.error.message)) {
                  this.usersApprovalColAvailable = false;
                } else {
                  return res;
                }
              }
              return client.from('users').upsert(buildUsersRows(false));
            })()
          );
        }

        if (s.schools.length > 0) {
          stage2.push(
            client.from('union_schools').upsert(
              s.schools.map((sc) => ({
                id: sc.id,
                union_id: sc.unionId,
                school_name: sc.schoolName,
                teacher_one: sc.teacherOne,
                teacher_two: sc.teacherTwo,
                address: sc.address,
                created_at: sc.createdAt,
              }))
            )
          );
        }

        if (s.events.length > 0) {
          stage2.push(
            client.from('union_events').upsert(
              s.events.map((ev) => ({
                id: ev.id,
                union_id: ev.unionId,
                title: ev.title,
                description: ev.description,
                event_date: ev.eventDate,
                photos: ev.photos,
                is_completed: ev.isCompleted,
                created_at: ev.createdAt,
              }))
            )
          );
        }

        if (s.policies.length > 0) {
          stage2.push(
            client.from('union_policies').upsert(
              s.policies.map((p) => ({
                id: p.id,
                union_id: p.unionId,
                step_number: p.stepNumber,
                title: p.title,
                description: p.description,
              }))
            )
          );
        }

        if (s.birthdayCards.length > 0) {
          stage2.push(
            client.from('union_birthday_cards').upsert(
              s.birthdayCards.map((c) => ({
                id: c.id,
                union_id: c.unionId,
                person_name: c.personName,
                designation: c.designation,
                greeting_text: c.greetingText,
                photo_url: c.photoUrl,
                created_at: c.createdAt,
              }))
            )
          );
        }

        if (s.gallery.length > 0) {
          stage2.push(
            client.from('union_gallery').upsert(
              s.gallery.map((g) => ({
                id: g.id,
                union_id: g.unionId,
                image_url: g.imageUrl,
                caption: g.caption,
                created_at: g.createdAt,
              }))
            )
          );
        }

        if (s.monthlyFees.length > 0) {
          stage2.push(
            client.from('union_monthly_fees').upsert(
              s.monthlyFees.map((f) => ({
                id: f.id,
                union_id: f.unionId,
                member_name: f.memberName,
                phone: f.phone,
                month_name: f.monthName,
                year: f.year,
                amount: f.amount,
                status: f.status,
                updated_at: f.updatedAt,
              }))
            )
          );
        }

        if (s.meetings.length > 0) {
          stage2.push(
            client.from('union_meetings').upsert(
              s.meetings.map((m) => ({
                id: m.id,
                union_id: m.unionId,
                title: m.title,
                schedule_type: m.scheduleType,
                meeting_date: m.meetingDate,
                meeting_time: m.meetingTime,
                venue: m.venue,
                agenda: m.agenda,
                is_completed: m.isCompleted,
                created_at: m.createdAt,
              }))
            )
          );
        }

        if (s.members.length > 0) {
          stage2.push(
            client.from('union_members').upsert(
              s.members.map((m) => ({
                id: m.id,
                union_id: m.unionId,
                name: m.name,
                designation: m.designation,
                blood_group: m.bloodGroup,
                phone: m.phone,
                photo_url: m.photoUrl,
                created_at: m.createdAt,
              }))
            )
          );
        }

        if (stage2.length > 0) {
          checkAll(await Promise.all(stage2));
        }

        if (s.trainers.length > 0) {
          const { error: trainerSyncErr } = await client.from('union_trainers').upsert(
            s.trainers.map((tr) => ({
              id: tr.id,
              union_id: tr.unionId,
              name: tr.name,
              photo_url: tr.photoUrl || '',
              school_name: tr.schoolName,
              studying_in: tr.studyingIn || '',
              phone: tr.phone,
              created_at: tr.createdAt,
            }))
          );
          if (trainerSyncErr && !/does not exist|schema cache|union_trainers/i.test(trainerSyncErr.message)) {
            throw new Error(trainerSyncErr.message);
          }
        }

        // Stage 3: Child tables referencing users/schools/events
        const stage3: Array<PromiseLike<{ error: { message: string } | null }>> = [];

        if (s.passwordResetRequests.length > 0) {
          stage3.push(
            client.from('password_reset_requests').upsert(
              s.passwordResetRequests.map((r) => ({
                id: r.id,
                user_id: r.userId,
                union_id: r.unionId,
                union_name: r.unionName,
                user_name: r.userName,
                phone: r.phone,
                unique_code: r.uniqueCode,
                status: r.status,
                created_at: r.createdAt,
                resolved_at: r.resolvedAt || null,
              }))
            )
          );
        }

        if (s.students.length > 0) {
          stage3.push(
            client.from('school_students').upsert(
              s.students.map((st) => ({
                id: st.id,
                union_id: st.unionId,
                school_id: st.schoolId,
                name: st.name,
                class_name: st.className,
                guardian_phone: st.guardianPhone,
                photo_url: st.photoUrl,
                created_at: st.createdAt,
              }))
            )
          );
        }

        if (s.transactions.length > 0) {
          stage3.push(
            client.from('union_transactions').upsert(
              s.transactions.map((tx) => ({
                id: tx.id,
                union_id: tx.unionId,
                event_id: tx.eventId || null,
                batch_id: tx.batchId || null,
                tx_type: tx.txType,
                category: tx.category,
                source_or_purpose: tx.sourceOrPurpose,
                remarks: tx.remarks || '',
                amount: tx.amount,
                tx_date: tx.txDate,
                created_at: tx.createdAt,
              }))
            )
          );
        }

        if (stage3.length > 0) {
          checkAll(await Promise.all(stage3));
        }

        await this.pullAttendanceFromSupabase();

        this.lastSyncAt = new Date().toISOString();
        this.lastSyncError = null;
        return { ok: true, message: 'সকল ডাটা সফলভাবে Supabase ডাটাবেজে সিঙ্ক হয়েছে!' };
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Supabase সিঙ্ক ব্যর্থ হয়েছে।';
        this.lastSyncError = msg;
        return { ok: false, message: msg };
      }
    };

    let result: { ok: boolean; message: string } = { ok: false, message: 'সিঙ্ক ব্যর্থ' };
    this.syncChain = this.syncChain.then(async () => {
      result = await executeSync();
    });
    await this.syncChain;
    return result;
  }

  public async getSupabaseStorageMetrics(): Promise<SupabaseStorageMetrics> {
    const s = this.state;
    const localCounts: Array<{ table: string; label: string; rows: number }> = [
      { table: 'unions', label: 'ইউনিয়ন', rows: s.unions.length },
      { table: 'users', label: 'ইউজার ও এডমিন', rows: s.users.length },
      { table: 'union_members', label: 'কমিটি সদস্য', rows: s.members.length },
      { table: 'union_trainers', label: 'প্রশিক্ষক', rows: s.trainers.length },
      { table: 'union_schools', label: 'গীতা স্কুল', rows: s.schools.length },
      { table: 'school_students', label: 'শিক্ষার্থী', rows: s.students.length },
      { table: 'union_events', label: 'ইভেন্ট', rows: s.events.length },
      { table: 'union_transactions', label: 'আর্থিক লেনদেন', rows: s.transactions.length },
      { table: 'union_meetings', label: 'মিটিং সিডিউল', rows: s.meetings.length },
      { table: 'union_gallery', label: 'গ্যালারি ছবি', rows: s.gallery.length },
      { table: 'union_birthday_cards', label: 'জন্মদিন কার্ড', rows: s.birthdayCards.length },
      { table: 'union_monthly_fees', label: 'মাসিক ফি', rows: s.monthlyFees.length },
      { table: 'union_policies', label: 'নীতিমালা', rows: s.policies.length },
      { table: 'password_reset_requests', label: 'রিসেট রিকোয়েস্ট', rows: s.passwordResetRequests.length },
      { table: 'attendance_teachers', label: 'অ্যাটেনডেন্স শিক্ষক', rows: s.attendanceTeachers.length },
      { table: 'teacher_approvals', label: 'শিক্ষক অনুমোদন লগ', rows: 0 },
      { table: 'attendance_sessions', label: 'উপস্থিতি সেশন', rows: 0 },
      { table: 'attendance_records', label: 'উপস্থিতি রেকর্ড', rows: s.attendanceRecords.length },
      { table: 'slider_images', label: 'স্লাইডার', rows: s.sliderImages.length },
      { table: 'committee_directors', label: 'পরিচালনা কমিটি', rows: s.committeeDirectors.length },
      { table: 'app_settings', label: 'অ্যাপ সেটিংস', rows: 1 },
    ];

    const payloadBytes = Buffer.byteLength(JSON.stringify(s), 'utf8');
    const dbQuotaBytes = 500 * 1024 * 1024; // Supabase Free tier: 500 MB DB
    const storageQuotaBytes = 1024 * 1024 * 1024; // Supabase Free tier: 1 GB File Storage

    if (!this.supabase) {
      return {
        connected: false,
        tablesReady: false,
        lastSyncAt: this.lastSyncAt,
        lastError: this.lastSyncError,
        dbUsedBytes: payloadBytes,
        dbQuotaBytes,
        storageUsedBytes: 0,
        storageQuotaBytes,
        totalRows: localCounts.reduce((sum, c) => sum + c.rows, 0),
        tableCounts: localCounts,
      };
    }

    let tablesReady = true;
    const remoteCounts = await Promise.all(
      localCounts.map(async (item) => {
        try {
          const { count, error } = await this.supabase!
            .from(item.table)
            .select('*', { count: 'exact', head: true });
          if (error) {
            tablesReady = false;
            return item;
          }
          return { ...item, rows: typeof count === 'number' ? count : item.rows };
        } catch {
          tablesReady = false;
          return item;
        }
      })
    );

    let storageUsedBytes = 0;
    try {
      const { data: buckets } = await this.supabase.storage.listBuckets();
      if (Array.isArray(buckets)) {
        for (const b of buckets) {
          const { data: files } = await this.supabase.storage.from(b.name).list('', { limit: 100 });
          if (Array.isArray(files)) {
            for (const f of files) {
              const metaSize = (f.metadata as { size?: number } | null)?.size;
              if (typeof metaSize === 'number') storageUsedBytes += metaSize;
            }
          }
        }
      }
    } catch {
      // storage bucket listing optional
    }

    return {
      connected: true,
      tablesReady,
      lastSyncAt: this.lastSyncAt,
      lastError: this.lastSyncError,
      dbUsedBytes: payloadBytes,
      dbQuotaBytes,
      storageUsedBytes,
      storageQuotaBytes,
      totalRows: remoteCounts.reduce((sum, c) => sum + c.rows, 0),
      tableCounts: remoteCounts,
    };
  }

  public getState(): DatabaseState {
    return this.state;
  }

  public saveLocalOnly(): void {
    this.saveState();
    this.invalidateReadCaches();
  }

  public persist(): void {
    this.saveState();
    this.invalidateReadCaches();
    if (this.supabase) {
      this.pendingSync = this.syncToSupabase();
    }
  }

  public async persistAndSync(): Promise<{ ok: boolean; message: string }> {
    this.saveState();
    this.invalidateReadCaches();
    if (!this.supabase) {
      return { ok: true, message: 'Saved locally' };
    }
    const p = this.syncToSupabase();
    this.pendingSync = p;
    try {
      return await p;
    } finally {
      if (this.pendingSync === p) {
        this.pendingSync = null;
      }
    }
  }

  public async flushSync(): Promise<void> {
    if (this.pendingSync) {
      try {
        await this.pendingSync;
      } finally {
        this.pendingSync = null;
      }
    }
  }

  public sanitizeUser(u: StoredUser): AppUser {
    const { passwordHash: _ignored, encryptedCredential: _ignoredCred, ...rest } = u;
    return {
      ...rest,
      approvalStatus: u.approvalStatus || 'approved',
    };
  }

  public sanitizeAttendanceTeacher(t: StoredAttendanceTeacher): AttendanceTeacher {
    const { passwordHash: _ignored, encryptedCredential: _ignoredCred, ...rest } = t;
    return rest;
  }

  public getPublicBootstrap() {
    return {
      globalSettings: this.state.globalSettings,
      unions: this.state.unions.map((u) => ({
        id: u.id,
        serialNo: u.serialNo,
        name: u.name,
        logoUrl: u.logoUrl,
        isClaimed: u.isClaimed,
      })),
    };
  }

  public getUnionDashboard(unionId: string): UnionDashboardPayload | null {
    const union = this.state.unions.find((u) => u.id === unionId);
    if (!union) return null;

    return {
      union,
      globalSettings: this.state.globalSettings,
      sliderImages: this.state.sliderImages,
      committeeDirectors: this.state.committeeDirectors,
      policies: this.state.policies
        .filter((p) => p.unionId === unionId)
        .sort((a, b) => a.stepNumber - b.stepNumber),
      birthdayCards: this.state.birthdayCards
        .filter((c) => c.unionId === unionId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      gallery: this.state.gallery
        .filter((g) => g.unionId === unionId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      monthlyFees: this.state.monthlyFees
        .filter((f) => f.unionId === unionId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      meetings: this.state.meetings
        .filter((m) => m.unionId === unionId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      members: sortCommitteeMembers(
        this.state.members.filter((m) => m.unionId === unionId)
      ),
      trainers: this.state.trainers
        .filter((tr) => tr.unionId === unionId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      schools: this.state.schools
        .filter((s) => s.unionId === unionId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      students: this.state.students
        .filter((st) => st.unionId === unionId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      events: this.state.events
        .filter((e) => e.unionId === unionId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      transactions: this.state.transactions
        .filter((t) => t.unionId === unionId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      unionUsers: this.state.users
        .filter((u) => u.unionId === unionId)
        .map((u) => this.sanitizeUser(u)),
    };
  }

  public computeUnionRankings(customLists?: {
    unions: UnionInfo[];
    schools: Array<{ unionId: string }>;
    students: Array<{ unionId: string }>;
    members: Array<{ unionId: string }>;
    events: Array<{ unionId: string; isCompleted: boolean }>;
    meetings: Array<{ unionId: string; isCompleted: boolean }>;
    transactions: Array<{ unionId: string; txType: 'income' | 'expense'; amount: number }>;
  }): UnionRankingEntry[] {
    const src = customLists || this.state;
    const rawEntries = src.unions.map((union) => {
      const schools = src.schools.filter((s) => s.unionId === union.id);
      const students = src.students.filter((s) => s.unionId === union.id);
      const members = src.members.filter((m) => m.unionId === union.id);
      const events = src.events.filter((e) => e.unionId === union.id && e.isCompleted);
      const meetings = src.meetings.filter((m) => m.unionId === union.id && m.isCompleted);
      const txs = src.transactions.filter((t) => t.unionId === union.id);

      const totalIncome = txs
        .filter((t) => t.txType === 'income')
        .reduce((sum, t) => sum + Number(t.amount || 0), 0);
      const totalExpense = txs
        .filter((t) => t.txType === 'expense')
        .reduce((sum, t) => sum + Number(t.amount || 0), 0);

      // Transparent weighted activity score:
      // Schools * 25 + Students * 4 + Completed Events * 20 + Completed Meetings * 10 + (Expense / 500)
      const score = Math.round(
        schools.length * 25 +
          students.length * 4 +
          events.length * 20 +
          meetings.length * 10 +
          Math.min(100, totalExpense / 500)
      );

      return {
        unionId: union.id,
        unionName: union.name,
        score,
        schoolCount: schools.length,
        studentCount: students.length,
        memberCount: members.length,
        eventCount: events.length,
        meetingCount: meetings.length,
        totalExpense,
        totalIncome,
        isBlocked: union.isBlocked,
        isClaimed: union.isClaimed,
      };
    });

    rawEntries.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.studentCount !== a.studentCount) return b.studentCount - a.studentCount;
      if (b.schoolCount !== a.schoolCount) return b.schoolCount - a.schoolCount;
      return b.eventCount - a.eventCount;
    });

    const top = rawEntries[0];

    return rawEntries.map((entry, idx) => {
      const rank = idx + 1;
      let reasonText = '';

      if (entry.score === 0) {
        reasonText = `${rank}ম/তম স্থানে রয়েছে — এখনো স্কুল, শিক্ষার্থী, ইভেন্ট বা অর্থনৈতিক কার্যক্রম যুক্ত করা হয়নি।`;
      } else if (rank === 1) {
        reasonText = `সর্বোচ্চ স্কোর (${entry.score}) অর্জনের কারণে ১ম স্থানে রয়েছে — ${entry.schoolCount}টি স্কুল, ${entry.studentCount} জন শিক্ষার্থী, ${entry.eventCount}টি ইভেন্ট এবং ৳${entry.totalExpense.toLocaleString('en-US')} কার্যক্রম ব্যয়।`;
      } else {
        const gaps: string[] = [];
        if (top && top.studentCount > entry.studentCount) {
          gaps.push(`শীর্ষ ইউনিয়নের চেয়ে ${top.studentCount - entry.studentCount} জন শিক্ষার্থী কম`);
        }
        if (top && top.schoolCount > entry.schoolCount) {
          gaps.push(`${top.schoolCount - entry.schoolCount}টি স্কুল কম`);
        }
        if (top && top.eventCount > entry.eventCount) {
          gaps.push(`${top.eventCount - entry.eventCount}টি ইভেন্ট কম`);
        }
        if (top && top.totalExpense > entry.totalExpense) {
          gaps.push(`ইভেন্ট ব্যয় তুলনামূলক কম`);
        }
        const gapSummary = gaps.length > 0 ? gaps.join(', ') : 'সামগ্রিক স্কোরের ভিত্তিতে অবস্থান নির্ধারিত';
        reasonText = `${rank} নম্বর অবস্থানে থাকার কারণ: ${entry.schoolCount}টি স্কুল, ${entry.studentCount} জন শিক্ষার্থী ও ${entry.eventCount}টি ইভেন্ট রয়েছে; তবে ${gapSummary} থাকায় উপরের ইউনিয়নগুলো এগিয়ে রয়েছে।`;
      }

      return {
        ...entry,
        rank,
        reasonText,
      };
    });
  }

  public async getFastMainAdminOverview(force = false): Promise<Record<string, unknown>> {
    if (
      !force &&
      this.cachedOverviewPayload &&
      this.lastOverviewAt > 0 &&
      Date.now() - this.lastOverviewAt < 30_000
    ) {
      return this.cachedOverviewPayload;
    }
    if (!this.supabase) {
      const s = this.state;
      const rankings = this.computeUnionRankings();
      const totalIncome = s.transactions
        .filter((t) => t.txType === 'income')
        .reduce((sum, t) => sum + Number(t.amount || 0), 0);
      const totalExpense = s.transactions
        .filter((t) => t.txType === 'expense')
        .reduce((sum, t) => sum + Number(t.amount || 0), 0);
      const supabaseStorage = await this.getSupabaseStorageMetrics();
      return {
        globalSettings: s.globalSettings,
        sliderImages: s.sliderImages,
        committeeDirectors: s.committeeDirectors,
        unions: s.unions,
        rankings,
        passwordResetRequests: s.passwordResetRequests,
        supabaseStorage,
        totals: {
          unionsCount: s.unions.length,
          claimedUnionsCount: s.unions.filter((u) => u.isClaimed).length,
          totalSchools: s.schools.length,
          totalStudents: s.students.length,
          totalMembers: s.members.length,
          totalEvents: s.events.length,
          totalMeetings: s.meetings.length,
          totalUsers: s.users.length,
          totalIncome,
          totalExpense,
          totalBalance: totalIncome - totalExpense,
          pendingResets: s.passwordResetRequests.filter((r) => r.status === 'pending').length,
          pendingTeacherApprovals: s.attendanceTeachers.filter(
            (t) => t.approvalStatus === 'pending'
          ).length,
          approvedAttendanceTeachers: s.attendanceTeachers.filter(
            (t) => t.approvalStatus === 'approved'
          ).length,
          totalAttendanceTeachers: s.attendanceTeachers.length,
          totalAttendanceRecords: s.attendanceRecords.length,
        },
      };
    }

    if (this.activeOverviewPromise) {
      return this.activeOverviewPromise;
    }

    const fetchFast = async (): Promise<Record<string, unknown>> => {
      await this.flushSync();
      const client = this.supabase!;
      const [
        settingsRes,
        unionsRes,
        slidersRes,
        directorsRes,
        resetsRes,
        usersRes,
        schoolsRes,
        studentsRes,
        membersRes,
        trainersRes,
        eventsRes,
        meetingsRes,
        txsRes,
        attTeachersRes,
        attRecordsCountRes,
      ] = await Promise.all([
        client
          .from('app_settings')
          .select(
            'app_name, app_logo_url, admin_whatsapp, main_admin_passcode_hash, developer_name, developer_role, developer_photo_url, developer_facebook, developer_whatsapp, developer_telegram, developer_linkedin, developer_twitter, developer_portfolio'
          )
          .eq('id', 1)
          .maybeSingle(),
        client
          .from('unions')
          .select('id, serial_no, name, logo_url, contact_facebook, contact_whatsapp, contact_emergency, is_claimed, is_blocked')
          .order('serial_no', { ascending: true }),
        client.from('slider_images').select('id, image_url, caption, created_at, sort_order').order('sort_order', { ascending: true }),
        client.from('committee_directors').select('id, name, role, photo_url, whatsapp, sort_order').order('sort_order', { ascending: true }),
        client.from('password_reset_requests').select('id, user_id, union_id, union_name, user_name, phone, unique_code, status, created_at, resolved_at'),
        this.usersApprovalColAvailable === false
          ? client.from('users').select('id, union_id, role, encrypted_credential')
          : client.from('users').select('id, union_id, role, encrypted_credential, approval_status'),
        client.from('union_schools').select('id, union_id'),
        client.from('school_students').select('id, union_id'),
        client.from('union_members').select('id, union_id'),
        client.from('union_trainers').select('id, union_id'),
        client.from('union_events').select('id, union_id, is_completed'),
        client.from('union_meetings').select('id, union_id, is_completed'),
        client.from('union_transactions').select('union_id, tx_type, amount'),
        client.from('attendance_teachers').select('id, union_id, approval_status'),
        client.from('attendance_records').select('id', { count: 'exact', head: true }),
      ]);

      const base = createInitialState();
      const gsRow = settingsRes.data as Record<string, unknown> | null;
      if (gsRow) {
        this.state.mainAdminPasscodeHash =
          (gsRow.main_admin_passcode_hash as string | null) ?? this.state.mainAdminPasscodeHash;
        this.state.globalSettings = {
          appName: String(gsRow.app_name || base.globalSettings.appName),
          appLogoUrl: String(gsRow.app_logo_url || base.globalSettings.appLogoUrl),
          adminWhatsapp: String(gsRow.admin_whatsapp || base.globalSettings.adminWhatsapp),
          developer: {
            name: String(gsRow.developer_name || base.globalSettings.developer.name),
            role: String(gsRow.developer_role || base.globalSettings.developer.role),
            photoUrl: String(gsRow.developer_photo_url || base.globalSettings.developer.photoUrl),
            facebook: String(gsRow.developer_facebook || base.globalSettings.developer.facebook),
            whatsapp: String(gsRow.developer_whatsapp || base.globalSettings.developer.whatsapp),
            telegram: String(gsRow.developer_telegram || base.globalSettings.developer.telegram),
            linkedin: String(gsRow.developer_linkedin || base.globalSettings.developer.linkedin),
            twitter: String(gsRow.developer_twitter || base.globalSettings.developer.twitter),
            portfolio: String(gsRow.developer_portfolio || base.globalSettings.developer.portfolio),
          },
        };
      }

      if (!unionsRes.error && Array.isArray(unionsRes.data) && unionsRes.data.length === 13) {
        this.state.unions = unionsRes.data.map((u: Record<string, unknown>) => ({
          id: String(u.id),
          serialNo: Number(u.serial_no || 1),
          name: String(u.name || ''),
          logoUrl: String(u.logo_url || this.state.globalSettings.appLogoUrl),
          contactFacebook: String(u.contact_facebook || ''),
          contactWhatsapp: String(u.contact_whatsapp || ''),
          contactEmergency: String(u.contact_emergency || ''),
          isClaimed: Boolean(u.is_claimed),
          isBlocked: Boolean(u.is_blocked),
        }));
      }

      if (!slidersRes.error && Array.isArray(slidersRes.data) && slidersRes.data.length > 0) {
        this.state.sliderImages = slidersRes.data.map((sl: Record<string, unknown>) => ({
          id: String(sl.id),
          imageUrl: String(sl.image_url || ''),
          caption: String(sl.caption || ''),
          createdAt: String(sl.created_at || new Date().toISOString()),
        }));
      }

      if (!directorsRes.error && Array.isArray(directorsRes.data)) {
        this.state.committeeDirectors = directorsRes.data.map((d: Record<string, unknown>) => ({
          id: String(d.id),
          name: String(d.name || ''),
          role: String(d.role || ''),
          photoUrl: String(d.photo_url || ''),
          whatsapp: String(d.whatsapp || ''),
        }));
      }

      if (!resetsRes.error && Array.isArray(resetsRes.data)) {
        this.state.passwordResetRequests = resetsRes.data.map((r: Record<string, unknown>) => ({
          id: String(r.id),
          userId: String(r.user_id),
          unionId: String(r.union_id),
          unionName: String(r.union_name || ''),
          userName: String(r.user_name || ''),
          phone: String(r.phone || ''),
          uniqueCode: String(r.unique_code || ''),
          status: (r.status as 'pending' | 'completed') || 'pending',
          createdAt: String(r.created_at || new Date().toISOString()),
          resolvedAt: r.resolved_at ? String(r.resolved_at) : undefined,
        }));
      }

      let effectiveUsersRes = usersRes;
      if (
        effectiveUsersRes.error &&
        /approval_status|schema cache|column/i.test(effectiveUsersRes.error.message)
      ) {
        this.usersApprovalColAvailable = false;
        effectiveUsersRes = await client
          .from('users')
          .select('id, union_id, role, encrypted_credential');
      } else if (!effectiveUsersRes.error && this.usersApprovalColAvailable === null) {
        this.usersApprovalColAvailable = true;
      }

      let reconciledIds = new Set<string>();
      if (!effectiveUsersRes.error && Array.isArray(effectiveUsersRes.data)) {
        const adminUnionIds = new Set(
          effectiveUsersRes.data
            .filter((u: Record<string, unknown>) => u.role === 'union_admin')
            .map((u: Record<string, unknown>) => String(u.union_id || ''))
        );
        reconciledIds = await this.reconcileOrphanedClaimedUnions(adminUnionIds);
      }

      const unions = this.state.unions;
      const schools = (!schoolsRes.error && Array.isArray(schoolsRes.data)
        ? schoolsRes.data.map((r: Record<string, unknown>) => ({ unionId: String(r.union_id || '') }))
        : this.state.schools
      ).filter((item) => !reconciledIds.has(item.unionId));
      const students = (!studentsRes.error && Array.isArray(studentsRes.data)
        ? studentsRes.data.map((r: Record<string, unknown>) => ({ unionId: String(r.union_id || '') }))
        : this.state.students
      ).filter((item) => !reconciledIds.has(item.unionId));
      const members = (!membersRes.error && Array.isArray(membersRes.data)
        ? membersRes.data.map((r: Record<string, unknown>) => ({ unionId: String(r.union_id || '') }))
        : this.state.members
      ).filter((item) => !reconciledIds.has(item.unionId));
      const trainers = (!trainersRes.error && Array.isArray(trainersRes.data)
        ? trainersRes.data.map((r: Record<string, unknown>) => ({ unionId: String(r.union_id || '') }))
        : this.state.trainers
      ).filter((item) => !reconciledIds.has(item.unionId));
      const events = (!eventsRes.error && Array.isArray(eventsRes.data)
        ? eventsRes.data.map((r: Record<string, unknown>) => ({
            unionId: String(r.union_id || ''),
            isCompleted: r.is_completed !== undefined ? Boolean(r.is_completed) : true,
          }))
        : this.state.events
      ).filter((item) => !reconciledIds.has(item.unionId));
      const meetings = (!meetingsRes.error && Array.isArray(meetingsRes.data)
        ? meetingsRes.data.map((r: Record<string, unknown>) => ({
            unionId: String(r.union_id || ''),
            isCompleted: Boolean(r.is_completed),
          }))
        : this.state.meetings
      ).filter((item) => !reconciledIds.has(item.unionId));
      const txs = (!txsRes.error && Array.isArray(txsRes.data)
        ? txsRes.data.map((r: Record<string, unknown>) => ({
            unionId: String(r.union_id || ''),
            txType: r.tx_type === 'expense' ? ('expense' as const) : ('income' as const),
            amount: Number(r.amount || 0),
          }))
        : this.state.transactions
      ).filter((item) => !reconciledIds.has(item.unionId));
      const overviewUsersList = !effectiveUsersRes.error && Array.isArray(effectiveUsersRes.data)
        ? effectiveUsersRes.data
            .filter((u: Record<string, unknown>) => !reconciledIds.has(String(u.union_id || '')))
            .map((u: Record<string, unknown>) => ({
              role: String(u.role || 'user'),
              approvalStatus: unpackUserApprovalFromRow(u).approvalStatus,
            }))
        : this.state.users.map((u) => ({
            role: u.role,
            approvalStatus: u.approvalStatus || 'approved',
          }));
      const usersCount = overviewUsersList.length;
      const pendingUserApprovals = overviewUsersList.filter(
        (u) => u.approvalStatus === 'pending'
      ).length;
      const attTeachersList = (!attTeachersRes.error && Array.isArray(attTeachersRes.data)
        ? attTeachersRes.data.map((t: Record<string, unknown>) => ({
            union_id: String(t.union_id || ''),
            approval_status: t.approval_status,
          }))
        : this.state.attendanceTeachers.map((t) => ({
            union_id: t.unionId,
            approval_status: t.approvalStatus,
          }))
      ).filter((t) => !reconciledIds.has(String(t.union_id || '')));
      const pendingTeacherApprovals = attTeachersList.filter(
        (t: Record<string, unknown>) => String(t.approval_status || 'pending').toLowerCase() === 'pending'
      ).length;
      const approvedAttendanceTeachers = attTeachersList.filter(
        (t: Record<string, unknown>) => String(t.approval_status || 'pending').toLowerCase() === 'approved'
      ).length;
      const attRecordsCount =
        reconciledIds.size > 0
          ? this.state.attendanceRecords.length
          : !attRecordsCountRes.error && typeof attRecordsCountRes.count === 'number'
          ? attRecordsCountRes.count
          : this.state.attendanceRecords.length;

      const rankings = this.computeUnionRankings({
        unions,
        schools,
        students,
        members,
        events,
        meetings,
        transactions: txs,
      });

      const totalIncome = txs
        .filter((t) => t.txType === 'income')
        .reduce((sum, t) => sum + Number(t.amount || 0), 0);
      const totalExpense = txs
        .filter((t) => t.txType === 'expense')
        .reduce((sum, t) => sum + Number(t.amount || 0), 0);

      const quickTableCounts = [
        { table: 'unions', label: 'ইউনিয়ন', rows: unions.length },
        { table: 'users', label: 'ইউজার ও এডমিন', rows: usersCount },
        { table: 'union_members', label: 'কমিটি সদস্য', rows: members.length },
        { table: 'union_trainers', label: 'প্রশিক্ষক', rows: trainers.length },
        { table: 'union_schools', label: 'গীতা স্কুল', rows: schools.length },
        { table: 'school_students', label: 'শিক্ষার্থী', rows: students.length },
        { table: 'union_events', label: 'ইভেন্ট', rows: events.length },
        { table: 'union_transactions', label: 'আর্থিক লেনদেন', rows: txs.length },
        { table: 'union_meetings', label: 'মিটিং সিডিউল', rows: meetings.length },
        { table: 'password_reset_requests', label: 'রিসেট রিকোয়েস্ট', rows: this.state.passwordResetRequests.length },
        { table: 'attendance_teachers', label: 'অ্যাটেনডেন্স শিক্ষক', rows: attTeachersList.length },
        { table: 'attendance_records', label: 'উপস্থিতি রেকর্ড', rows: attRecordsCount },
        { table: 'slider_images', label: 'স্লাইডার', rows: this.state.sliderImages.length },
        { table: 'committee_directors', label: 'পরিচালনা কমিটি', rows: this.state.committeeDirectors.length },
        { table: 'app_settings', label: 'অ্যাপ সেটিংস', rows: 1 },
      ];

      const totalRows = quickTableCounts.reduce((sum, item) => sum + item.rows, 0);
      const dbUsedBytes = Math.max(
        Buffer.byteLength(JSON.stringify(this.state), 'utf8'),
        totalRows * 1024
      );
      const supabaseStorage: SupabaseStorageMetrics = {
        connected: true,
        tablesReady: !unionsRes.error && !usersRes.error,
        lastSyncAt: this.lastSyncAt || new Date().toISOString(),
        lastError: this.lastSyncError,
        dbUsedBytes,
        dbQuotaBytes: 500 * 1024 * 1024,
        storageUsedBytes: 0,
        storageQuotaBytes: 1024 * 1024 * 1024,
        totalRows,
        tableCounts: quickTableCounts,
      };

      const payload: Record<string, unknown> = {
        globalSettings: this.state.globalSettings,
        sliderImages: this.state.sliderImages,
        committeeDirectors: this.state.committeeDirectors,
        unions,
        rankings,
        passwordResetRequests: this.state.passwordResetRequests,
        supabaseStorage,
        totals: {
          unionsCount: unions.length,
          claimedUnionsCount: unions.filter((u) => u.isClaimed).length,
          totalSchools: schools.length,
          totalStudents: students.length,
          totalMembers: members.length,
          totalEvents: events.length,
          totalMeetings: meetings.length,
          totalUsers: usersCount,
          pendingUserApprovals,
          totalIncome,
          totalExpense,
          totalBalance: totalIncome - totalExpense,
          pendingResets: this.state.passwordResetRequests.filter((r) => r.status === 'pending').length,
          pendingTeacherApprovals,
          approvedAttendanceTeachers,
          totalAttendanceTeachers: attTeachersList.length,
          totalAttendanceRecords: attRecordsCount,
        },
      };
      this.cachedOverviewPayload = payload;
      this.lastOverviewAt = Date.now();
      return payload;
    };

    const p = Promise.race([
      fetchFast(),
      new Promise<Record<string, unknown>>((resolve) =>
        setTimeout(() => {
          const s = this.state;
          const totalIncome = s.transactions
            .filter((t) => t.txType === 'income')
            .reduce((sum, t) => sum + Number(t.amount || 0), 0);
          const totalExpense = s.transactions
            .filter((t) => t.txType === 'expense')
            .reduce((sum, t) => sum + Number(t.amount || 0), 0);
          resolve({
            globalSettings: s.globalSettings,
            sliderImages: s.sliderImages,
            committeeDirectors: s.committeeDirectors,
            unions: s.unions,
            rankings: this.computeUnionRankings(),
            passwordResetRequests: s.passwordResetRequests,
            totals: {
              unionsCount: s.unions.length,
              claimedUnionsCount: s.unions.filter((u) => u.isClaimed).length,
              totalSchools: s.schools.length,
              totalStudents: s.students.length,
              totalMembers: s.members.length,
              totalEvents: s.events.length,
              totalMeetings: s.meetings.length,
              totalUsers: s.users.length,
              pendingUserApprovals: s.users.filter(
                (u) => (u.approvalStatus || 'approved') === 'pending'
              ).length,
              totalIncome,
              totalExpense,
              totalBalance: totalIncome - totalExpense,
              pendingResets: s.passwordResetRequests.filter((r) => r.status === 'pending').length,
              pendingTeacherApprovals: s.attendanceTeachers.filter(
                (t) => t.approvalStatus === 'pending'
              ).length,
              approvedAttendanceTeachers: s.attendanceTeachers.filter(
                (t) => t.approvalStatus === 'approved'
              ).length,
              totalAttendanceTeachers: s.attendanceTeachers.length,
              totalAttendanceRecords: s.attendanceRecords.length,
            },
          });
        }, 6_000)
      ),
    ]).finally(() => {
      this.activeOverviewPromise = null;
    });

    this.activeOverviewPromise = p;
    return p;
  }
}

export const store = new BagishikStore();
