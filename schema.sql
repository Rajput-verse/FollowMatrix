-- FOLLOWMATRIX — Complete Supabase PostgreSQL Schema
-- Safe & idempotent: run anytime in Supabase SQL Editor.
-- All 4 tables enforce Row Level Security (server routes use SUPABASE_SERVICE_ROLE_KEY).

-- 1. Registered extension & web users (per-Instagram-account usage & plan)
create table if not exists app_users (
  id uuid primary key,
  ig_username text,
  ig_user_id text,
  plan text not null default 'free',
  pro_key_used text,
  total_scans int not null default 0,
  monthly_scans int not null default 0,
  usage_month text,
  pdf_downloads int not null default 0,
  last_followers_count int not null default 0,
  last_following_count int not null default 0,
  source text not null default 'extension',
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index if not exists idx_app_users_last_seen on app_users(last_seen_at desc);
create index if not exists idx_app_users_ig_username on app_users(ig_username);

-- 2. Synced follower/following snapshots
create table if not exists snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  account_username text,
  synced_at timestamptz not null,
  followers_count int not null,
  following_count int not null,
  mutuals_count int not null default 0,
  you_dont_follow_back_count int not null default 0,
  source text not null default 'extension',
  not_following_back jsonb not null default '[]'::jsonb,
  raw_followers jsonb not null default '[]'::jsonb,
  raw_following jsonb not null default '[]'::jsonb,
  created_at timestamptz default now()
);

alter table snapshots add column if not exists account_username text;
alter table snapshots add column if not exists mutuals_count int not null default 0;
alter table snapshots add column if not exists you_dont_follow_back_count int not null default 0;
alter table snapshots add column if not exists source text not null default 'extension';
create index if not exists idx_snapshots_user_id on snapshots(user_id, synced_at desc);

-- 3. Audit trail of every sync, PDF export, and Pro activation
create table if not exists activity_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  ig_username text,
  event_type text not null,
  source text not null default 'extension',
  details jsonb not null default '{}'::jsonb,
  ip_hash text,
  user_agent text,
  created_at timestamptz not null default now()
);

create index if not exists idx_activity_logs_created on activity_logs(created_at desc);
create index if not exists idx_activity_logs_event on activity_logs(event_type, created_at desc);
create index if not exists idx_activity_logs_user on activity_logs(user_id, created_at desc);

-- 4. Owner-only private Pro keys (never shown to public users)
create table if not exists pro_licenses (
  key_code text primary key,
  plan_tier text not null default '1m',
  max_uses int not null default 1,
  used_count int not null default 0,
  active boolean not null default true,
  expires_at timestamptz,
  notes text,
  created_at timestamptz not null default now()
);

-- 5. Verified Razorpay payments (INR + USD multi-currency checkout)
create table if not exists payments (
  razorpay_payment_id text primary key,
  razorpay_order_id text not null,
  user_id uuid,
  ig_username text,
  ig_user_id text,
  plan_tier text not null,
  currency text not null default 'INR',
  amount_minor int not null,
  display_price text not null,
  status text not null default 'captured',
  source text not null default 'web',
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_payments_created on payments(created_at desc);
create index if not exists idx_payments_ig_username on payments(ig_username);

-- Strict Row Level Security: block direct public/anon reads & writes.
alter table app_users enable row level security;
alter table snapshots enable row level security;
alter table activity_logs enable row level security;
alter table pro_licenses enable row level security;
alter table payments enable row level security;
