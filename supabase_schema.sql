-- ============================================================================
-- বাংলাদেশ গীতা শিক্ষা কমিটি (বাগীশিক) — সম্পূর্ণ ওয়েবসাইট ও মেইন এডমিন প্যানেল
-- সম্পূর্ণ Supabase (PostgreSQL) ডাটাবেজ স্কিমা ও সিড ডেটা
-- Supabase Dashboard -> SQL Editor-এ পেস্ট করে Run করুন
-- ============================================================================

create extension if not exists "pgcrypto";

-- স্বয়ংক্রিয়ভাবে updated_at আপডেট করার ফাংশন
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ============================================================================
-- ১. গ্লোবাল অ্যাপ সেটিংস, মেইন এডমিন পাসকোড হ্যাশ ও ডেভেলপার পরিচিতি
-- ============================================================================
create table if not exists public.app_settings (
  id integer primary key default 1 check (id = 1),
  app_name text not null default 'বাংলাদেশ গীতা শিক্ষা কমিটি (বাগীশিক)',
  app_logo_url text not null default 'https://i.postimg.cc/SK2kSqgd/Screenshot-20261128-211346.jpg',
  admin_whatsapp text not null default '+8801800000000',
  main_admin_passcode_hash text,
  developer_name text not null default 'শুভ্রজিৎ দাশ',
  developer_role text not null default 'লিড ফুল-স্ট্যাক ডেভেলপার ও সিস্টেম আর্কিটেক্ট',
  developer_photo_url text not null default '/src/assets/images/developer_portrait_1796024442057.jpg',
  developer_facebook text not null default 'https://facebook.com',
  developer_whatsapp text not null default 'https://wa.me/8801800000000',
  developer_telegram text not null default 'https://t.me',
  developer_linkedin text not null default 'https://linkedin.com',
  developer_twitter text not null default 'https://x.com',
  developer_portfolio text not null default 'https://example.com',
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_app_settings_updated_at on public.app_settings;
create trigger trg_app_settings_updated_at
before update on public.app_settings
for each row execute function public.set_updated_at();

-- ============================================================================
-- ২. হোমপেজ গ্লোবাল ইমেজ স্লাইডার (মেইন এডমিন নিয়ন্ত্রিত)
-- ============================================================================
create table if not exists public.slider_images (
  id text primary key default gen_random_uuid()::text,
  image_url text not null,
  caption text not null default '',
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- ৩. অ্যাপ পরিচালনা কমিটি (Apps সম্পর্কে জানুন পেজ - মেইন এডমিন নিয়ন্ত্রিত)
-- ============================================================================
create table if not exists public.committee_directors (
  id text primary key default gen_random_uuid()::text,
  name text not null,
  role text not null,
  photo_url text not null default '',
  whatsapp text not null default '',
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- ৪. ১৩টি ইউনিয়ন তালিকা ও যোগাযোগ তথ্য
-- ============================================================================
create table if not exists public.unions (
  id text primary key,
  serial_no integer not null unique,
  name text not null,
  logo_url text not null default 'https://i.postimg.cc/SK2kSqgd/Screenshot-20261128-211346.jpg',
  contact_facebook text not null default 'https://facebook.com',
  contact_whatsapp text not null default '+8801800000000',
  contact_emergency text not null default '+8801700000000',
  is_claimed boolean not null default false,
  is_blocked boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_unions_updated_at on public.unions;
create trigger trg_unions_updated_at
before update on public.unions
for each row execute function public.set_updated_at();

-- ============================================================================
-- ৫. ইউনিয়ন এডমিন, সাব-এডমিন এবং সাধারণ ইউজার অ্যাকাউন্ট (ছবি ও এনক্রিপ্টেড ক্রেডেনশিয়ালসহ)
-- ============================================================================
create table if not exists public.users (
  id text primary key default gen_random_uuid()::text,
  union_id text not null references public.unions(id) on delete cascade,
  name text not null,
  designation text not null default 'ইউনিয়ন সদস্য',
  phone text not null unique,
  photo_url text not null default '',
  password_hash text not null,
  encrypted_credential text not null default '',
  role text not null check (role in ('union_admin', 'sub_admin', 'user')),
  approval_status text not null default 'approved' check (approval_status in ('pending', 'approved', 'rejected')),
  is_blocked boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.users add column if not exists photo_url text not null default '';
alter table public.users add column if not exists encrypted_credential text not null default '';
alter table public.users add column if not exists approval_status text not null default 'approved';
alter table public.users add column if not exists updated_at timestamptz not null default now();

create index if not exists idx_users_union_id on public.users(union_id);
create index if not exists idx_users_phone on public.users(phone);
create index if not exists idx_users_role on public.users(role);
create index if not exists idx_users_approval_status on public.users(approval_status);

drop trigger if exists trg_users_updated_at on public.users;
create trigger trg_users_updated_at
before update on public.users
for each row execute function public.set_updated_at();

-- ============================================================================
-- ৬. পাসওয়ার্ড রিসেট রিকোয়েস্ট (ফরগট পাসওয়ার্ড -> ইউনিক কোড -> মেইন এডমিন)
-- ============================================================================
create table if not exists public.password_reset_requests (
  id text primary key default gen_random_uuid()::text,
  user_id text not null references public.users(id) on delete cascade,
  union_id text not null references public.unions(id) on delete cascade,
  union_name text not null,
  user_name text not null,
  phone text not null,
  unique_code text not null,
  status text not null default 'pending' check (status in ('pending', 'completed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);

create index if not exists idx_reset_requests_status on public.password_reset_requests(status);
create index if not exists idx_reset_requests_union on public.password_reset_requests(union_id);

-- ============================================================================
-- ৭. ইউনিয়ন নীতিমালা (ধাপে ধাপে)
-- ============================================================================
create table if not exists public.union_policies (
  id text primary key default gen_random_uuid()::text,
  union_id text not null references public.unions(id) on delete cascade,
  step_number integer not null default 1,
  title text not null,
  description text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_policies_union on public.union_policies(union_id);

-- ============================================================================
-- ৮. জন্মদিন কার্ড (ইউনিয়ন থিম ও ছবি অনুযায়ী ডিজাইন)
-- ============================================================================
create table if not exists public.union_birthday_cards (
  id text primary key default gen_random_uuid()::text,
  union_id text not null references public.unions(id) on delete cascade,
  person_name text not null,
  designation text not null,
  greeting_text text not null,
  photo_url text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_birthday_union on public.union_birthday_cards(union_id);

-- ============================================================================
-- ৯. ইউনিয়ন ইমেজ গ্যালারি
-- ============================================================================
create table if not exists public.union_gallery (
  id text primary key default gen_random_uuid()::text,
  union_id text not null references public.unions(id) on delete cascade,
  image_url text not null,
  caption text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_gallery_union on public.union_gallery(union_id);

-- ============================================================================
-- ১০. মাসিক ফি জমা ও বকেয়া হিসাব
-- ============================================================================
create table if not exists public.union_monthly_fees (
  id text primary key default gen_random_uuid()::text,
  union_id text not null references public.unions(id) on delete cascade,
  member_name text not null,
  phone text not null default '',
  month_name text not null,
  year integer not null,
  amount numeric(12, 2) not null default 0,
  status text not null check (status in ('paid', 'due')),
  updated_at timestamptz not null default now()
);

create index if not exists idx_monthly_fees_union on public.union_monthly_fees(union_id);

-- ============================================================================
-- ১১. দ্বিমাসিক সভা ও ইভেন্ট সিডিউল
-- ============================================================================
create table if not exists public.union_meetings (
  id text primary key default gen_random_uuid()::text,
  union_id text not null references public.unions(id) on delete cascade,
  title text not null,
  schedule_type text not null check (schedule_type in ('meeting', 'event')),
  meeting_date text not null,
  meeting_time text not null default '',
  venue text not null,
  agenda text not null default '',
  is_completed boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_meetings_union on public.union_meetings(union_id);

-- ============================================================================
-- ১২. ইউনিয়ন কমিটির সদস্য তালিকা
-- ============================================================================
create table if not exists public.union_members (
  id text primary key default gen_random_uuid()::text,
  union_id text not null references public.unions(id) on delete cascade,
  name text not null,
  designation text not null,
  blood_group text not null default 'O+',
  phone text not null,
  photo_url text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_members_union on public.union_members(union_id);

-- ============================================================================
-- ১২খ. ইউনিয়নের প্রশিক্ষক তালিকা (Union Trainers)
-- ============================================================================
create table if not exists public.union_trainers (
  id text primary key default gen_random_uuid()::text,
  union_id text not null references public.unions(id) on delete cascade,
  name text not null,
  photo_url text not null default '',
  school_name text not null,
  studying_in text not null default '',
  phone text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_trainers_union on public.union_trainers(union_id);

-- ============================================================================
-- ১৩. ইউনিয়নের অধীনস্থ গীতা স্কুল
-- ============================================================================
create table if not exists public.union_schools (
  id text primary key default gen_random_uuid()::text,
  union_id text not null references public.unions(id) on delete cascade,
  school_name text not null,
  teacher_one text not null,
  teacher_two text not null default '',
  address text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_schools_union on public.union_schools(union_id);

-- ============================================================================
-- ১৪. গীতা স্কুলের শিক্ষার্থী তথ্য
-- ============================================================================
create table if not exists public.school_students (
  id text primary key default gen_random_uuid()::text,
  union_id text not null references public.unions(id) on delete cascade,
  school_id text not null references public.union_schools(id) on delete cascade,
  name text not null,
  class_name text not null,
  guardian_phone text not null,
  photo_url text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_students_school on public.school_students(school_id);
create index if not exists idx_students_union on public.school_students(union_id);

-- ============================================================================
-- ১৫. ইউনিয়ন ইভেন্টসমূহ
-- ============================================================================
create table if not exists public.union_events (
  id text primary key default gen_random_uuid()::text,
  union_id text not null references public.unions(id) on delete cascade,
  title text not null,
  description text not null,
  event_date text not null default '',
  photos jsonb not null default '[]'::jsonb,
  is_completed boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_events_union on public.union_events(union_id);

-- ============================================================================
-- ১৬. অর্থনৈতিক লেনদেন (একসাথে আয়-ব্যয় ব্যাচ, মন্তব্য ও ইনভয়েস সাপোর্টসহ)
-- ============================================================================
create table if not exists public.union_transactions (
  id text primary key default gen_random_uuid()::text,
  union_id text not null references public.unions(id) on delete cascade,
  event_id text references public.union_events(id) on delete set null,
  batch_id text,
  tx_type text not null check (tx_type in ('income', 'expense')),
  category text not null check (category in ('event', 'donation', 'monthly_fee', 'other')),
  source_or_purpose text not null,
  remarks text not null default '',
  amount numeric(12, 2) not null check (amount >= 0),
  tx_date text not null,
  created_at timestamptz not null default now()
);

alter table public.union_transactions add column if not exists batch_id text;
alter table public.union_transactions add column if not exists remarks text not null default '';

create index if not exists idx_transactions_union on public.union_transactions(union_id);
create index if not exists idx_transactions_event on public.union_transactions(event_id);
create index if not exists idx_transactions_batch on public.union_transactions(batch_id);

-- ============================================================================
-- ১৭. অ্যাটেনডেন্স অ্যাপ: গীতা শিক্ষক অ্যাকাউন্ট (মেইন এডমিন অনুমোদন সাপেক্ষ)
-- ============================================================================
create table if not exists public.attendance_teachers (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  display_name text not null default '',
  phone_number text not null unique,
  gender text not null default '',
  blood_group text not null default '',
  union_id text not null references public.unions(id) on delete cascade,
  school_id text not null references public.union_schools(id) on delete cascade,
  approval_status text not null default 'pending' check (approval_status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now()
);

create index if not exists idx_att_teachers_union on public.attendance_teachers(union_id);
create index if not exists idx_att_teachers_school on public.attendance_teachers(school_id);
create index if not exists idx_att_teachers_status on public.attendance_teachers(approval_status);

-- ============================================================================
-- ১৮. অ্যাটেনডেন্স অ্যাপ: শিক্ষক অনুমোদন / বাতিল হিস্ট্রি লগ
-- ============================================================================
create table if not exists public.teacher_approvals (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.attendance_teachers(id) on delete cascade,
  action text not null check (action in ('approved', 'rejected')),
  note text not null default '',
  reviewed_by uuid,
  reviewed_at timestamptz not null default now()
);

create index if not exists idx_teacher_approvals_teacher on public.teacher_approvals(teacher_id);

-- ============================================================================
-- ১৯. অ্যাটেনডেন্স অ্যাপ: দৈনিক উপস্থিতি সেশন (স্কুল ও তারিখ ভিত্তিক)
-- ============================================================================
create table if not exists public.attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  school_id text not null references public.union_schools(id) on delete cascade,
  union_id text not null references public.unions(id) on delete cascade,
  attendance_date date not null,
  created_by uuid references public.attendance_teachers(id) on delete set null,
  status text not null default 'completed',
  created_at timestamptz not null default now()
);

create index if not exists idx_att_sessions_union on public.attendance_sessions(union_id);
create index if not exists idx_att_sessions_school on public.attendance_sessions(school_id);
create index if not exists idx_att_sessions_date on public.attendance_sessions(attendance_date);

-- ============================================================================
-- ২০. অ্যাটেনডেন্স অ্যাপ: শিক্ষার্থী উপস্থিতি রেকর্ড (সেশন ভিত্তিক)
-- ============================================================================
create table if not exists public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.attendance_sessions(id) on delete cascade,
  student_id text not null references public.school_students(id) on delete cascade,
  teacher_id uuid references public.attendance_teachers(id) on delete set null,
  attendance_status text not null check (attendance_status in ('present', 'absent', 'late', 'leave')),
  created_at timestamptz not null default now()
);

create index if not exists idx_att_records_session on public.attendance_records(session_id);
create index if not exists idx_att_records_student on public.attendance_records(student_id);

-- ============================================================================
-- ২০খ. মেইন এডমিন স্থায়ী উপস্থিতি আর্কাইভ (শিক্ষক অ্যাপ থেকে ডিলিট করলেও সংরক্ষিত থাকে)
-- ============================================================================
create table if not exists public.admin_attendance_archive (
  id text primary key,
  session_id text,
  union_id text not null references public.unions(id) on delete cascade,
  school_id text not null references public.union_schools(id) on delete cascade,
  student_id text not null references public.school_students(id) on delete cascade,
  teacher_id text,
  teacher_name text not null default '',
  attendance_date text not null,
  status text not null check (status in ('present', 'absent', 'late', 'leave')),
  remarks text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_admin_att_archive_date on public.admin_attendance_archive(attendance_date);
create index if not exists idx_admin_att_archive_union on public.admin_attendance_archive(union_id);
create index if not exists idx_admin_att_archive_school on public.admin_attendance_archive(school_id);
create unique index if not exists idx_admin_att_archive_student_date on public.admin_attendance_archive(student_id, attendance_date);

alter table public.admin_attendance_archive enable row level security;

-- ============================================================================
-- ২১. এডমিন অ্যানালিটিক্স ভিউ (ইউনিয়ন সামারি ও মাসিক উপস্থিতি সামারি)
-- ============================================================================
create or replace view public.union_activity_summary as
select
  u.id as union_id,
  u.serial_no,
  u.name as union_name,
  u.is_claimed,
  u.is_blocked,
  (select count(*) from public.union_members m where m.union_id = u.id) as member_count,
  (select count(*) from public.union_schools s where s.union_id = u.id) as school_count,
  (select count(*) from public.school_students st where st.union_id = u.id) as student_count,
  (select count(*) from public.union_events e where e.union_id = u.id and e.is_completed = true) as event_count,
  (select count(*) from public.union_meetings mt where mt.union_id = u.id and mt.is_completed = true) as meeting_count,
  (select count(*) from public.users usr where usr.union_id = u.id) as user_count,
  coalesce((select sum(tx.amount) from public.union_transactions tx where tx.union_id = u.id and tx.tx_type = 'income'), 0) as total_income,
  coalesce((select sum(tx.amount) from public.union_transactions tx where tx.union_id = u.id and tx.tx_type = 'expense'), 0) as total_expense
from public.unions u
order by u.serial_no asc;

create or replace view public.monthly_attendance_summary as
select
  to_char(s.attendance_date, 'YYYY-MM') as month_key,
  s.union_id,
  s.school_id,
  r.student_id,
  count(*) filter (where r.attendance_status = 'present') as present_days,
  count(*) filter (where r.attendance_status = 'absent') as absent_days,
  count(*) filter (where r.attendance_status = 'late') as late_days,
  count(*) filter (where r.attendance_status = 'leave') as leave_days,
  count(*) as total_marked_days
from public.attendance_records r
join public.attendance_sessions s on s.id = r.session_id
group by 1, 2, 3, 4;

-- ============================================================================
-- ২২. Row Level Security (সার্ভার-সাইড Service Role দিয়ে নিরাপদ অ্যাক্সেস)
-- ============================================================================
alter table public.app_settings enable row level security;
alter table public.slider_images enable row level security;
alter table public.committee_directors enable row level security;
alter table public.unions enable row level security;
alter table public.users enable row level security;
alter table public.password_reset_requests enable row level security;
alter table public.union_policies enable row level security;
alter table public.union_birthday_cards enable row level security;
alter table public.union_gallery enable row level security;
alter table public.union_monthly_fees enable row level security;
alter table public.union_meetings enable row level security;
alter table public.union_members enable row level security;
alter table public.union_trainers enable row level security;
alter table public.union_schools enable row level security;
alter table public.school_students enable row level security;
alter table public.union_events enable row level security;
alter table public.union_transactions enable row level security;
alter table public.attendance_teachers enable row level security;
alter table public.teacher_approvals enable row level security;
alter table public.attendance_sessions enable row level security;
alter table public.attendance_records enable row level security;

-- ============================================================================
-- ২১. প্রাথমিক সিড ডেটা (অ্যাপ সেটিংস, স্লাইডার, কমিটি, ১৩টি ইউনিয়ন ও নীতিমালা)
-- ============================================================================
insert into public.app_settings (id) values (1) on conflict (id) do nothing;

insert into public.slider_images (id, image_url, caption, sort_order) values
  ('slide-1', '/src/assets/images/slider_gita_study_1796024440331.jpg', 'বাগীশিক গীতা শিক্ষা কেন্দ্রের নিয়মিত পাঠদান কার্যক্রম', 1),
  ('slide-2', '/src/assets/images/slider_lamp_ceremony_1796024440592.jpg', 'শ্রীমদ্ভগবদ্গীতা পাঠ ও মঙ্গল প্রদীপ প্রজ্বালন উৎসব', 2),
  ('slide-3', '/src/assets/images/slider_youth_seminar_1796024440702.jpg', 'শিক্ষার্থী সম্মাননা, আলোচনা সভা ও বার্ষিক পুরস্কার বিতরণ', 3)
on conflict (id) do nothing;

insert into public.committee_directors (id, name, role, photo_url, whatsapp, sort_order) values
  ('dir-1', 'শ্রীযুক্ত প্রদীপ কুমার চৌধুরী', 'কেন্দ্রীয় পরিচালক ও অ্যাপ পরিচালনা কমিটি প্রধান', '/src/assets/images/director_portrait_1796024440549.jpg', '+8801800000000', 1)
on conflict (id) do nothing;

insert into public.unions (id, serial_no, name) values
  ('union-01', 1, 'বাগীশিক উত্তর মাদার্শা ইউনিয়ন'),
  ('union-02', 2, 'বাগীশিক ফতেপুর ইউনিয়ন'),
  ('union-03', 3, 'বাগীশিক মির্জাপুর ইউনিয়ন'),
  ('union-04', 4, 'বাগীশিক বুড়িশ্চর ইউনিয়ন'),
  ('union-05', 5, 'বাগীশিক ফরহাদাবাদ ইউনিয়ন'),
  ('union-06', 6, 'বাগীশিক হাটহাজারী পৌরসভা ইউনিয়ন'),
  ('union-07', 7, 'বাগীশিক চিকনদন্ডী ইউনিয়ন'),
  ('union-08', 8, 'বাগীশিক মেখল ইউনিয়ন'),
  ('union-09', 9, 'বাগীশিক নাঙ্গলমোড়া ইউনিয়ন'),
  ('union-10', 10, 'বাগীশিক ধলই ইউনিয়ন'),
  ('union-11', 11, 'বাগীশিক গুমানমর্দন ইউনিয়ন'),
  ('union-12', 12, 'বাগীশিক শিকারপুর ইউনিয়ন'),
  ('union-13', 13, 'বাগীশিক নাজিরহাট ইউনিয়ন')
on conflict (id) do nothing;

-- প্রতিটি ইউনিয়নে ৪টি মৌলিক নীতিমালা ধাপ (যদি পূর্বে না থাকে)
insert into public.union_policies (union_id, step_number, title, description)
select u.id, p.step_number, p.title, p.description
from public.unions u
cross join (
  values
    (1, 'নিয়মিত গীতা শিক্ষা পাঠদান ও শৃঙ্খলা', 'প্রতিটি ইউনিয়নের অধীনস্থ গীতা শিক্ষা কেন্দ্রে সপ্তাহে নির্ধারিত সময়ে নিয়মিত পাঠদান, শ্লোক আবৃত্তি ও নৈতিক শিক্ষা কার্যক্রম পরিচালনা করতে হবে।'),
    (2, 'মাসিক ফি ও স্বচ্ছ অর্থনৈতিক হিসাব', 'ইউনিয়নের প্রতিটি সদস্য ও শুভানুধ্যায়ীর মাসিক ফি এবং ইভেন্টের আয়-ব্যয়ের পূর্ণাঙ্গ হিসাব নির্দিষ্ট খাতে সংরক্ষণ ও যাচাইযোগ্য রাখতে হবে।'),
    (3, 'দ্বিমাসিক সাংগঠনিক সভা ও সমন্বয়', 'প্রতি দুই মাসে অন্তত একটি সাধারণ সভা আহ্বান করে স্কুলের অগ্রগতি, নতুন শিক্ষার্থী ভর্তি এবং আসন্ন ধর্মীয়-সাংস্কৃতিক ইভেন্ট পরিকল্পনা করতে হবে।'),
    (4, 'শিক্ষার্থীদের মূল্যায়ন ও পুরস্কার বিতরণ', 'বার্ষিক গীতা পাঠ প্রতিযোগিতা, মেধা মূল্যায়ন ও সাংস্কৃতিক অনুষ্ঠানের মাধ্যমে শিক্ষার্থীদের উৎসাহিত ও পুরস্কৃত করতে হবে।')
) as p(step_number, title, description)
where not exists (
  select 1 from public.union_policies ep where ep.union_id = u.id
);
