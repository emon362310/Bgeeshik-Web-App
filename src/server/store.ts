import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  type AppUser,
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
  type SupabaseStorageMetrics,
  UNION_LIST,
  type UnionDashboardPayload,
  type UnionEvent,
  type UnionInfo,
  type UnionMember,
  type UnionRankingEntry,
  type UnionSchool,
  type UnionTransaction,
} from '../types/bagishik.ts';

export interface StoredUser extends AppUser {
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
  schools: UnionSchool[];
  students: SchoolStudent[];
  events: UnionEvent[];
  transactions: UnionTransaction[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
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

const RUNTIME_VAULT_SECRET =
  process.env.ADMIN_CREDENTIAL_KEY?.trim() ||
  process.env.SESSION_SECRET?.trim() ||
  crypto.randomBytes(32).toString('hex');

const VAULT_KEY = crypto.scryptSync(RUNTIME_VAULT_SECRET, 'bagishik-admin-vault', 32);

export function encryptCredential(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', VAULT_KEY, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

export function decryptCredential(token?: string): string | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split(':');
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
    schools: [],
    students: [],
    events: [],
    transactions: [],
  };
}

class BagishikStore {
  private state: DatabaseState;
  private supabase: SupabaseClient | null = null;
  private lastSyncAt: string | null = null;
  private lastSyncError: string | null = null;
  private syncChain: Promise<void> = Promise.resolve();

  constructor() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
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
          sliderImages: parsed.sliderImages && parsed.sliderImages.length > 0 ? parsed.sliderImages : initial.sliderImages,
          committeeDirectors:
            parsed.committeeDirectors && parsed.committeeDirectors.length > 0
              ? parsed.committeeDirectors
              : initial.committeeDirectors,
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
    const tmp = `${DB_FILE}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
    fs.renameSync(tmp, DB_FILE);
  }

  public isSupabaseConnected(): boolean {
    return this.supabase !== null;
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
        schoolsRes,
        studentsRes,
        eventsRes,
        txsRes,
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
        client.from('union_schools').select('*'),
        client.from('school_students').select('*'),
        client.from('union_events').select('*'),
        client.from('union_transactions').select('*'),
      ]);

      if (unionsRes.error) {
        this.lastSyncError = unionsRes.error.message;
        return;
      }

      const remoteUsers = usersRes.data || [];
      const remoteMembers = membersRes.data || [];
      const remoteSchools = schoolsRes.data || [];
      const remoteEvents = eventsRes.data || [];
      const remoteTxs = txsRes.data || [];
      const remoteUnions = unionsRes.data || [];

      const remoteHasUserData =
        remoteUsers.length > 0 ||
        remoteMembers.length > 0 ||
        remoteSchools.length > 0 ||
        remoteEvents.length > 0 ||
        remoteTxs.length > 0 ||
        remoteUnions.some((u: { is_claimed?: boolean }) => Boolean(u.is_claimed));

      const localHasUserData =
        this.state.users.length > 0 ||
        this.state.members.length > 0 ||
        this.state.schools.length > 0 ||
        this.state.events.length > 0 ||
        this.state.transactions.length > 0;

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
            (directorsRes.data || []).length > 0
              ? (directorsRes.data || []).map((d: Record<string, unknown>) => ({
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
          users: remoteUsers.map((u: Record<string, unknown>) => ({
            id: String(u.id),
            unionId: String(u.union_id),
            name: String(u.name || ''),
            designation: String(u.designation || ''),
            phone: String(u.phone || ''),
            photoUrl: String(u.photo_url || ''),
            passwordHash: String(u.password_hash || ''),
            encryptedCredential: String(u.encrypted_credential || ''),
            role: (u.role as 'union_admin' | 'sub_admin' | 'user') || 'user',
            isBlocked: Boolean(u.is_blocked),
            createdAt: String(u.created_at || new Date().toISOString()),
          })),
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
        };
        this.saveState();
        this.lastSyncAt = new Date().toISOString();
        this.lastSyncError = null;
      } else if (localHasUserData || this.state.mainAdminPasscodeHash) {
        await this.syncToSupabase();
      }
    } catch (err: unknown) {
      this.lastSyncError = err instanceof Error ? err.message : 'Supabase প্রাথমিক লোড ব্যর্থ';
    }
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
      const { error } = await this.supabase.from('unions').select('id').limit(1);
      if (error) {
        this.lastSyncError = error.message;
        return {
          connected: true,
          ready: false,
          message: `Supabase সংযুক্ত, তবে টেবিল তৈরি করা হয়নি: ${error.message}`,
        };
      }
      this.lastSyncError = null;
      return {
        connected: true,
        ready: true,
        message: 'Supabase ডাটাবেজ সংযুক্ত এবং সকল টেবিল প্রস্তুত রয়েছে।',
      };
    } catch (err: unknown) {
      return {
        connected: true,
        ready: false,
        message: err instanceof Error ? err.message : 'Supabase সংযোগ যাচাই ব্যর্থ হয়েছে।',
      };
    }
  }

  private async reconcileDeletedIds(table: string, localIds: string[]): Promise<void> {
    if (!this.supabase) return;
    const { data, error } = await this.supabase.from(table).select('id');
    if (error || !data) return;
    const keepSet = new Set(localIds);
    const staleIds = data
      .map((row: { id: string }) => String(row.id))
      .filter((id) => !keepSet.has(id));
    if (staleIds.length > 0) {
      await this.supabase.from(table).delete().in('id', staleIds);
    }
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
        const checkErr = (res: { error: { message: string } | null }) => {
          if (res.error) throw new Error(res.error.message);
        };

        checkErr(
          await client.from('app_settings').upsert({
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
          })
        );

        if (s.unions.length > 0) {
          checkErr(
            await client.from('unions').upsert(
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
          checkErr(
            await client.from('slider_images').upsert(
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
          checkErr(
            await client.from('committee_directors').upsert(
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

        if (s.users.length > 0) {
          checkErr(
            await client.from('users').upsert(
              s.users.map((u) => ({
                id: u.id,
                union_id: u.unionId,
                name: u.name,
                designation: u.designation,
                phone: u.phone,
                photo_url: u.photoUrl || '',
                password_hash: u.passwordHash,
                encrypted_credential: u.encryptedCredential || '',
                role: u.role,
                is_blocked: u.isBlocked,
                created_at: u.createdAt,
              }))
            )
          );
        }

        if (s.schools.length > 0) {
          checkErr(
            await client.from('union_schools').upsert(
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
          checkErr(
            await client.from('union_events').upsert(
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

        if (s.passwordResetRequests.length > 0) {
          checkErr(
            await client.from('password_reset_requests').upsert(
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

        if (s.policies.length > 0) {
          checkErr(
            await client.from('union_policies').upsert(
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
          checkErr(
            await client.from('union_birthday_cards').upsert(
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
          checkErr(
            await client.from('union_gallery').upsert(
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
          checkErr(
            await client.from('union_monthly_fees').upsert(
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
          checkErr(
            await client.from('union_meetings').upsert(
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
          checkErr(
            await client.from('union_members').upsert(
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

        if (s.students.length > 0) {
          checkErr(
            await client.from('school_students').upsert(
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
          checkErr(
            await client.from('union_transactions').upsert(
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

        // Reconcile deletions bottom-up (children before parents)
        await this.reconcileDeletedIds('union_transactions', s.transactions.map((x) => x.id));
        await this.reconcileDeletedIds('school_students', s.students.map((x) => x.id));
        await this.reconcileDeletedIds('union_events', s.events.map((x) => x.id));
        await this.reconcileDeletedIds('union_schools', s.schools.map((x) => x.id));
        await this.reconcileDeletedIds('union_members', s.members.map((x) => x.id));
        await this.reconcileDeletedIds('union_meetings', s.meetings.map((x) => x.id));
        await this.reconcileDeletedIds('union_monthly_fees', s.monthlyFees.map((x) => x.id));
        await this.reconcileDeletedIds('union_gallery', s.gallery.map((x) => x.id));
        await this.reconcileDeletedIds('union_birthday_cards', s.birthdayCards.map((x) => x.id));
        await this.reconcileDeletedIds('union_policies', s.policies.map((x) => x.id));
        await this.reconcileDeletedIds(
          'password_reset_requests',
          s.passwordResetRequests.map((x) => x.id)
        );
        await this.reconcileDeletedIds('users', s.users.map((x) => x.id));
        await this.reconcileDeletedIds('slider_images', s.sliderImages.map((x) => x.id));
        await this.reconcileDeletedIds(
          'committee_directors',
          s.committeeDirectors.map((x) => x.id)
        );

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

  public persist(): void {
    this.saveState();
    if (this.supabase) {
      void this.syncToSupabase();
    }
  }

  public sanitizeUser(u: StoredUser): AppUser {
    const { passwordHash: _ignored, encryptedCredential: _ignoredCred, ...rest } = u;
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
      members: this.state.members
        .filter((m) => m.unionId === unionId)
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

  public computeUnionRankings(): UnionRankingEntry[] {
    const rawEntries = this.state.unions.map((union) => {
      const schools = this.state.schools.filter((s) => s.unionId === union.id);
      const students = this.state.students.filter((s) => s.unionId === union.id);
      const members = this.state.members.filter((m) => m.unionId === union.id);
      const events = this.state.events.filter((e) => e.unionId === union.id && e.isCompleted);
      const meetings = this.state.meetings.filter((m) => m.unionId === union.id && m.isCompleted);
      const txs = this.state.transactions.filter((t) => t.unionId === union.id);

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
}

export const store = new BagishikStore();
