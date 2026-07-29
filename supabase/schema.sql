-- Stick Calibration — Supabase schema
-- Run in the Supabase SQL editor for a fresh project, or via `supabase db push`.
-- Auth users live in Supabase's built-in auth.users; everything here references that.

create table if not exists public.controllers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  nickname text not null,
  model text not null check (model in ('DS4', 'DS5', 'DS5_Edge', 'VR2')),
  serial_hash text not null, -- sha256 of the real serial; never store it raw
  created_at timestamptz not null default now()
);

create table if not exists public.calibrations (
  id uuid primary key default gen_random_uuid(),
  controller_id uuid not null references public.controllers(id) on delete cascade,
  drift_before_deg numeric,
  drift_after_deg numeric,
  trigger text not null default 'manual' check (trigger in ('manual', 'auto_alert')),
  created_at timestamptz not null default now()
);

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  stripe_customer_id text,
  stripe_subscription_id text unique,
  tier text not null default 'free' check (tier in ('free', 'plus', 'pro')),
  status text not null default 'free' check (status in ('free', 'active', 'trialing', 'past_due', 'canceled', 'unpaid')),
  current_period_end timestamptz,
  payment_issue boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.processed_stripe_events (
  id text primary key, -- Stripe event.id, used purely for webhook idempotency
  processed_at timestamptz not null default now()
);

create index if not exists controllers_user_id_idx on public.controllers(user_id);
create index if not exists calibrations_controller_id_idx on public.calibrations(controller_id);

-- Row Level Security: every table is user-scoped except processed_stripe_events,
-- which only the service role (webhook handler) ever touches.
alter table public.controllers enable row level security;
alter table public.calibrations enable row level security;
alter table public.subscriptions enable row level security;
alter table public.processed_stripe_events enable row level security;

create policy "Users manage their own controllers"
  on public.controllers for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users read/write calibrations for their own controllers"
  on public.calibrations for all
  using (exists (
    select 1 from public.controllers c
    where c.id = calibrations.controller_id and c.user_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.controllers c
    where c.id = calibrations.controller_id and c.user_id = auth.uid()
  ));

create policy "Users read their own subscription"
  on public.subscriptions for select
  using (auth.uid() = user_id);
-- Inserts/updates to subscriptions only ever happen from the Stripe webhook route,
-- which uses the service-role key and therefore bypasses RLS entirely.
