begin;

create table if not exists public.customer_qr_enrollment_attempts (
  shop_id uuid not null references public.shops(id) on delete cascade,
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  attempted_at timestamptz not null default now()
);

create index if not exists customer_qr_enrollment_attempts_lookup_idx
  on public.customer_qr_enrollment_attempts(shop_id, ip_hash, attempted_at desc);

alter table public.customer_qr_enrollment_attempts enable row level security;
revoke all on public.customer_qr_enrollment_attempts from public, anon, authenticated;

create table if not exists public.customer_qr_enrollment_ip_claims (
  shop_id uuid not null references public.shops(id) on delete cascade,
  ip_hash text not null check (ip_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  primary key (shop_id, ip_hash)
);

alter table public.customer_qr_enrollment_ip_claims enable row level security;
revoke all on public.customer_qr_enrollment_ip_claims from public, anon, authenticated;

commit;
