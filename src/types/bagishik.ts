export type UserRole = 'union_admin' | 'sub_admin' | 'user';
export type UserApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface UnionThemeStyle {
  id: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  surfaceTint: string;
  badgeText: string;
  cardFrameStyle: string;
}

export interface UnionInfo {
  id: string;
  serialNo: number;
  name: string;
  logoUrl: string;
  contactFacebook: string;
  contactWhatsapp: string;
  contactEmergency: string;
  isClaimed: boolean;
  isBlocked: boolean;
}

export interface AppUser {
  id: string;
  unionId: string;
  name: string;
  designation: string;
  phone: string;
  photoUrl?: string;
  role: UserRole;
  approvalStatus?: UserApprovalStatus;
  isBlocked: boolean;
  createdAt: string;
}

export interface AdminUserDirectoryEntry extends AppUser {
  unionName: string;
  unionSerialNo: number;
  passwordVisible: string | null;
  hasPasswordSet: boolean;
}

export interface GlobalSettings {
  appName: string;
  appLogoUrl: string;
  adminWhatsapp: string;
  developer: {
    name: string;
    role: string;
    photoUrl: string;
    facebook: string;
    whatsapp: string;
    telegram: string;
    linkedin: string;
    twitter: string;
    portfolio: string;
  };
}

export interface SliderImage {
  id: string;
  imageUrl: string;
  caption: string;
  createdAt: string;
}

export interface CommitteeDirector {
  id: string;
  name: string;
  role: string;
  photoUrl: string;
  whatsapp: string;
}

export interface PasswordResetRequest {
  id: string;
  userId: string;
  unionId: string;
  unionName: string;
  userName: string;
  phone: string;
  uniqueCode: string;
  status: 'pending' | 'completed';
  createdAt: string;
  resolvedAt?: string;
}

export interface PolicyStep {
  id: string;
  unionId: string;
  stepNumber: number;
  title: string;
  description: string;
}

export interface BirthdayCardItem {
  id: string;
  unionId: string;
  personName: string;
  designation: string;
  greetingText: string;
  photoUrl: string;
  createdAt: string;
}

export interface GalleryItem {
  id: string;
  unionId: string;
  imageUrl: string;
  caption: string;
  createdAt: string;
}

export interface MonthlyFeeItem {
  id: string;
  unionId: string;
  memberName: string;
  phone: string;
  monthName: string;
  year: number;
  amount: number;
  status: 'paid' | 'due';
  updatedAt: string;
}

export interface MeetingSchedule {
  id: string;
  unionId: string;
  title: string;
  scheduleType: 'meeting' | 'event';
  meetingDate: string;
  meetingTime: string;
  venue: string;
  agenda: string;
  isCompleted: boolean;
  createdAt: string;
}

export interface UnionMember {
  id: string;
  unionId: string;
  name: string;
  designation: string;
  bloodGroup: string;
  phone: string;
  photoUrl: string;
  createdAt: string;
}

export interface UnionSchool {
  id: string;
  unionId: string;
  schoolName: string;
  teacherOne: string;
  teacherTwo: string;
  address: string;
  createdAt: string;
}

export interface SchoolStudent {
  id: string;
  unionId: string;
  schoolId: string;
  name: string;
  className: string;
  guardianPhone: string;
  photoUrl: string;
  createdAt: string;
}

export interface UnionTrainer {
  id: string;
  unionId: string;
  name: string;
  photoUrl: string;
  schoolName: string;
  studyingIn: string;
  phone: string;
  createdAt: string;
}

export interface UnionEvent {
  id: string;
  unionId: string;
  title: string;
  description: string;
  eventDate: string;
  photos: string[];
  isCompleted: boolean;
  createdAt: string;
}

export interface UnionTransaction {
  id: string;
  unionId: string;
  eventId?: string | null;
  batchId?: string | null;
  txType: 'income' | 'expense';
  category: 'event' | 'donation' | 'monthly_fee' | 'other';
  sourceOrPurpose: string;
  remarks?: string;
  amount: number;
  txDate: string;
  createdAt: string;
}

export interface UnionDashboardPayload {
  union: UnionInfo;
  globalSettings: GlobalSettings;
  sliderImages: SliderImage[];
  committeeDirectors: CommitteeDirector[];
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
  unionUsers: AppUser[];
}

export interface UnionRankingEntry {
  rank: number;
  unionId: string;
  unionName: string;
  score: number;
  schoolCount: number;
  studentCount: number;
  memberCount: number;
  eventCount: number;
  meetingCount: number;
  totalExpense: number;
  totalIncome: number;
  isBlocked: boolean;
  isClaimed: boolean;
  reasonText: string;
}

export interface SupabaseStorageMetrics {
  connected: boolean;
  tablesReady: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
  dbUsedBytes: number;
  dbQuotaBytes: number;
  storageUsedBytes: number;
  storageQuotaBytes: number;
  totalRows: number;
  tableCounts: Array<{ table: string; label: string; rows: number }>;
}

export type TeacherApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface AttendanceTeacher {
  id: string;
  unionId: string;
  schoolId: string;
  name: string;
  displayName?: string;
  phone: string;
  designation: string;
  gender?: string;
  bloodGroup?: string;
  photoUrl: string;
  approvalStatus: TeacherApprovalStatus;
  isBlocked: boolean;
  approvedAt?: string | null;
  createdAt: string;
}

export interface AdminAttendanceTeacherEntry extends AttendanceTeacher {
  unionName: string;
  schoolName: string;
  passwordVisible: string | null;
  hasPasswordSet: boolean;
}

export type AttendanceStatus = 'present' | 'absent' | 'late' | 'leave';

export interface StudentAttendanceRecord {
  id: string;
  sessionId?: string | null;
  unionId: string;
  schoolId: string;
  studentId: string;
  teacherId?: string | null;
  teacherName: string;
  attendanceDate: string;
  status: AttendanceStatus;
  remarks: string;
  createdAt: string;
  updatedAt: string;
}

export const DEFAULT_LOGO_URL = 'https://i.postimg.cc/SK2kSqgd/Screenshot-20261128-211346.jpg';

export const SOCIAL_BUTTON_ICONS = {
  facebook: 'https://i.postimg.cc/FzvDr8Mr/images.png',
  whatsapp: 'https://i.postimg.cc/FsZnRFFP/images-(1).png',
  telegram: 'https://i.postimg.cc/hjd5P9hh/images-(2).png',
  linkedin: 'https://i.postimg.cc/FsgwLgpk/images-(3).png',
  twitter: 'https://i.postimg.cc/VNHxNfRD/images-(4).png',
  portfolio: 'https://i.postimg.cc/ZKth3qSn/portfolio-icon-shadowed-detailed-portfolio-logo-free-vector.jpg',
};

export const HOME_FEATURE_ICONS = {
  gallery: 'https://i.postimg.cc/FRrVw335/images.jpg',
  monthlyFee: 'https://i.postimg.cc/GhVz9BwJ/images-(1).jpg',
  schedule: 'https://i.postimg.cc/MTq9xh22/images-(2).jpg',
};

export const UNION_LIST: Array<{ id: string; serialNo: number; name: string }> = [
  { id: 'union-01', serialNo: 1, name: 'বাগীশিক উত্তর মাদার্শা ইউনিয়ন' },
  { id: 'union-02', serialNo: 2, name: 'বাগীশিক ফতেপুর ইউনিয়ন' },
  { id: 'union-03', serialNo: 3, name: 'বাগীশিক মির্জাপুর ইউনিয়ন' },
  { id: 'union-04', serialNo: 4, name: 'বাগীশিক বুড়িশ্চর ইউনিয়ন' },
  { id: 'union-05', serialNo: 5, name: 'বাগীশিক ফরহাদাবাদ ইউনিয়ন' },
  { id: 'union-06', serialNo: 6, name: 'বাগীশিক হাটহাজারী পৌরসভা ইউনিয়ন' },
  { id: 'union-07', serialNo: 7, name: 'বাগীশিক চিকনদন্ডী ইউনিয়ন' },
  { id: 'union-08', serialNo: 8, name: 'বাগীশিক মেখল ইউনিয়ন' },
  { id: 'union-09', serialNo: 9, name: 'বাগীশিক নাঙ্গলমোড়া ইউনিয়ন' },
  { id: 'union-10', serialNo: 10, name: 'বাগীশিক ধলই ইউনিয়ন' },
  { id: 'union-11', serialNo: 11, name: 'বাগীশিক গুমানমর্দন ইউনিয়ন' },
  { id: 'union-12', serialNo: 12, name: 'বাগীশিক শিকারপুর ইউনিয়ন' },
  { id: 'union-13', serialNo: 13, name: 'বাগীশিক নাজিরহাট ইউনিয়ন' },
];

export const UNION_BIRTHDAY_THEMES: Record<string, UnionThemeStyle> = {
  'union-01': {
    id: 'union-01',
    primaryColor: '#8B1E1E',
    secondaryColor: '#D97706',
    accentColor: '#F59E0B',
    surfaceTint: '#FFF9ED',
    badgeText: 'রয়েল গৈরিক ও সোনালি ঐতিহ্য',
    cardFrameStyle: 'royal-crimson',
  },
  'union-02': {
    id: 'union-02',
    primaryColor: '#0F5132',
    secondaryColor: '#CA8A04',
    accentColor: '#16A34A',
    surfaceTint: '#F2FBF6',
    badgeText: 'শ্যামল পান্না ও স্বর্ণপদ্ম',
    cardFrameStyle: 'emerald-gold',
  },
  'union-03': {
    id: 'union-03',
    primaryColor: '#1E3A8A',
    secondaryColor: '#D97706',
    accentColor: '#2563EB',
    surfaceTint: '#F4F7FF',
    badgeText: 'নীলাভ রাজকীয় আলপনা',
    cardFrameStyle: 'sapphire-ornate',
  },
  'union-04': {
    id: 'union-04',
    primaryColor: '#7C2D12',
    secondaryColor: '#EA580C',
    accentColor: '#F97316',
    surfaceTint: '#FFF7F2',
    badgeText: 'প্রদীপ শিখা ও গেরুয়া',
    cardFrameStyle: 'terracotta-diya',
  },
  'union-05': {
    id: 'union-05',
    primaryColor: '#581C87',
    secondaryColor: '#D97706',
    accentColor: '#9333EA',
    surfaceTint: '#FAF5FF',
    badgeText: 'বেগুনি ও স্বর্ণালি মণ্ডল',
    cardFrameStyle: 'amethyst-lotus',
  },
  'union-06': {
    id: 'union-06',
    primaryColor: '#9F1239',
    secondaryColor: '#E11D48',
    accentColor: '#F59E0B',
    surfaceTint: '#FFF1F4',
    badgeText: 'পৌর উৎসব ও গোলাপী আভা',
    cardFrameStyle: 'rose-imperial',
  },
  'union-07': {
    id: 'union-07',
    primaryColor: '#115E59',
    secondaryColor: '#D97706',
    accentColor: '#0D9488',
    surfaceTint: '#F0FDFA',
    badgeText: 'ময়ূরকণ্ঠী ও সোনালি কারুকাজ',
    cardFrameStyle: 'teal-mandala',
  },
  'union-08': {
    id: 'union-08',
    primaryColor: '#78350F',
    secondaryColor: '#B45309',
    accentColor: '#F59E0B',
    surfaceTint: '#FEFCE8',
    badgeText: 'চন্দন কাঠ ও কাঁচা সোনা',
    cardFrameStyle: 'sandalwood-gold',
  },
  'union-09': {
    id: 'union-09',
    primaryColor: '#312E81',
    secondaryColor: '#CA8A04',
    accentColor: '#4F46E5',
    surfaceTint: '#EEF2FF',
    badgeText: 'গভীর নীল ও গীতা প্রভা',
    cardFrameStyle: 'indigo-heritage',
  },
  'union-10': {
    id: 'union-10',
    primaryColor: '#365314',
    secondaryColor: '#CA8A04',
    accentColor: '#65A30D',
    surfaceTint: '#F7FEE7',
    badgeText: 'তুলসী পাতা ও স্বর্ণরেখা',
    cardFrameStyle: 'olive-serenity',
  },
  'union-11': {
    id: 'union-11',
    primaryColor: '#831843',
    secondaryColor: '#D97706',
    accentColor: '#DB2777',
    surfaceTint: '#FDF2F8',
    badgeText: 'মাঙ্গলিক সিঁদুর ও পদ্ম',
    cardFrameStyle: 'magenta-festive',
  },
  'union-12': {
    id: 'union-12',
    primaryColor: '#0C4A6E',
    secondaryColor: '#D97706',
    accentColor: '#0284C7',
    surfaceTint: '#F0F9FF',
    badgeText: 'নদীতীর ও শান্তির প্রতীক',
    cardFrameStyle: 'sky-crest',
  },
  'union-13': {
    id: 'union-13',
    primaryColor: '#4C1D95',
    secondaryColor: '#B45309',
    accentColor: '#7C3AED',
    surfaceTint: '#F5F3FF',
    badgeText: 'শঙ্খধ্বনি ও উৎসব মঞ্চ',
    cardFrameStyle: 'royal-conch',
  },
};

export const COMMITTEE_DESIGNATION_ORDER = [
  'সভাপতি',
  'সহ-সভাপতি',
  'সাধারণ সম্পাদক',
  'সহ-সাধারণ সম্পাদক',
  'সাংগঠনিক সম্পাদক',
  'সহ-সাংগঠনিক সম্পাদক',
  'অর্থ সম্পাদক',
  'সহ-অর্থ সম্পাদক',
  'শিক্ষা ও সমাজ কল্যাণ সম্পাদক',
  'সংস্কৃতিক সম্পাদক',
  'প্রচার ও প্রকাশনা সম্পাদক',
  'মহিলা বিষয়ক সম্পাদক',
  'তথ্য ও প্রযুক্তি বিষয়ক সম্পাদক',
  'ত্রাণ ও পুনর্বাসন বিষয়ক সম্পাদক',
  'গীতা বিদ্যাপিঠ পরিচালনা বিষয়ক সম্পাদক',
  'নির্বাহী সদস্য',
  'সদস্য',
] as const;

export function normalizeCommitteeDesignation(raw: string): string {
  return String(raw || '')
    .normalize('NFC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[-–—_.,:।()[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/সাংস্কৃতিক/g, 'সংস্কৃতিক')
    .replace(/বিদ্যাপীঠ/g, 'বিদ্যাপিঠ')
    .replace(/ত্রান/g, 'ত্রাণ')
    .replace(/কল্যান/g, 'কল্যাণ');
}

const DESIGNATION_EXACT_RANK = new Map<string, number>();
COMMITTEE_DESIGNATION_ORDER.forEach((title, idx) => {
  DESIGNATION_EXACT_RANK.set(normalizeCommitteeDesignation(title), idx);
});
// Common shortened / alternate forms
DESIGNATION_EXACT_RANK.set(normalizeCommitteeDesignation('সহ-সাধারণ'), 3);
DESIGNATION_EXACT_RANK.set(normalizeCommitteeDesignation('সহ সাধারণ'), 3);
DESIGNATION_EXACT_RANK.set(normalizeCommitteeDesignation('সহ-সাংগঠনিক'), 5);
DESIGNATION_EXACT_RANK.set(normalizeCommitteeDesignation('সহ সাংগঠনিক'), 5);
DESIGNATION_EXACT_RANK.set(normalizeCommitteeDesignation('সহ-অর্থ'), 7);
DESIGNATION_EXACT_RANK.set(normalizeCommitteeDesignation('সহ অর্থ'), 7);
DESIGNATION_EXACT_RANK.set(normalizeCommitteeDesignation('গীতা বিদ্যাপিঠ সম্পাদক'), 14);
DESIGNATION_EXACT_RANK.set(normalizeCommitteeDesignation('গীতা বিদ্যাপিঠ পরিচালনা সম্পাদক'), 14);
DESIGNATION_EXACT_RANK.set(normalizeCommitteeDesignation('কার্যনির্বাহী সদস্য'), 15);
DESIGNATION_EXACT_RANK.set(normalizeCommitteeDesignation('সাধারণ সদস্য'), 16);

// Ordered from most specific to least specific so "সহ-সভাপতি" never matches "সভাপতি"
const DESIGNATION_SUBSTRING_RULES: Array<[string, number]> = [
  ['সহ সভাপতি', 1],
  ['সভাপতি', 0],
  ['সহ সাধারণ', 3],
  ['সাধারণ সম্পাদক', 2],
  ['সহ সাংগঠনিক', 5],
  ['সাংগঠনিক সম্পাদক', 4],
  ['সহ অর্থ', 7],
  ['অর্থ সম্পাদক', 6],
  ['শিক্ষা ও সমাজ কল্যাণ', 8],
  ['সংস্কৃতিক', 9],
  ['প্রচার ও প্রকাশনা', 10],
  ['মহিলা', 11],
  ['তথ্য ও প্রযুক্তি', 12],
  ['ত্রাণ ও পুনর্বাসন', 13],
  ['গীতা বিদ্যাপিঠ', 14],
  ['নির্বাহী সদস্য', 15],
  ['সদস্য', 16],
];

export function getCommitteeDesignationRank(designation: string): number {
  const norm = normalizeCommitteeDesignation(designation);
  if (!norm) return 999;

  const exact = DESIGNATION_EXACT_RANK.get(norm);
  if (exact !== undefined) return exact;

  for (const [needle, rank] of DESIGNATION_SUBSTRING_RULES) {
    if (norm.includes(normalizeCommitteeDesignation(needle))) {
      return rank;
    }
  }
  return 999;
}

export function sortCommitteeMembers<
  T extends { designation: string; createdAt?: string; id?: string }
>(members: readonly T[]): T[] {
  return [...members].sort((a, b) => {
    const rankDiff =
      getCommitteeDesignationRank(a.designation) - getCommitteeDesignationRank(b.designation);
    if (rankDiff !== 0) return rankDiff;

    const timeDiff = String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    if (timeDiff !== 0) return timeDiff;

    return String(a.id || '').localeCompare(String(b.id || ''));
  });
}

