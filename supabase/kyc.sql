-- U-Exchange KYC. Lives in "Ubahfavour12's Project" for now; copy to its own project on Pro.
-- No public access at all: only the uex-kyc server function (service role) reads or writes these.

create table if not exists public.uex_kyc (
  wallet text primary key check (char_length(wallet) between 40 and 60),
  full_name text not null check (char_length(full_name) between 3 and 120),
  date_of_birth date not null,
  phone text not null check (phone ~ '^\+234[789][01][0-9]{8}$'),
  nin text not null check (nin ~ '^[0-9]{11}$'),
  id_doc_path text not null,
  selfie_path text not null,
  status text not null default 'pending' check (status in ('pending', 'verified', 'rejected')),
  reject_reason text check (char_length(reject_reason) <= 300),
  submitted_at timestamptz not null default now(),
  reviewed_by text,
  reviewed_at timestamptz,
  -- 0.01 UCN fee credit sent from the sponsor wallet after approval.
  topup_status text not null default 'none' check (topup_status in ('none', 'waiting_for_chain', 'sending', 'sent', 'failed')),
  topup_tx text,
  topup_error text check (char_length(topup_error) <= 500)
);
-- One identity, one wallet: stops people farming the fee credit with many wallets.
create unique index if not exists uex_kyc_one_wallet_per_nin on public.uex_kyc (nin);

-- Wallets allowed to review KYC (later: the arbiters).
create table if not exists public.uex_staff (
  wallet text primary key,
  name text not null,
  added_at timestamptz not null default now()
);

-- Each signed request works once.
create table if not exists public.uex_used_signatures (
  signature text primary key,
  used_at timestamptz not null default now()
);

alter table public.uex_kyc enable row level security;
alter table public.uex_staff enable row level security;
alter table public.uex_used_signatures enable row level security;
revoke all on public.uex_kyc, public.uex_staff, public.uex_used_signatures from anon, authenticated;

-- Private bucket for ID photos and selfies; staff see them only via 60-second links.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('uex-kyc', 'uex-kyc', false, 3145728, array['image/jpeg'])
on conflict (id) do nothing;

-- v2: provider flags, trade limits, fee-credit refills, bank accounts, dispute evidence.
alter table public.uex_kyc
  add column if not exists verified_at timestamptz,
  add column if not exists flag_reason text check (char_length(flag_reason) <= 300), -- why the ID provider sent it to staff
  add column if not exists limit_override_kobo bigint check (limit_override_kobo > 0), -- staff-raised per-trade limit
  add column if not exists last_refill_at timestamptz;

-- The seller's one payout account. Name must match the verified KYC name (checked by the server function).
create table if not exists public.uex_bank_accounts (
  wallet text primary key references public.uex_kyc(wallet) on delete cascade,
  bank_name text not null check (char_length(bank_name) between 2 and 80),
  account_number text not null check (account_number ~ '^[0-9]{10}$'),
  account_name text not null check (char_length(account_name) between 3 and 120),
  updated_at timestamptz not null default now()
);

-- Dispute evidence; files live in the private "uex-evidence" bucket.
create table if not exists public.uex_evidence (
  id uuid primary key default gen_random_uuid(),
  trade_id bigint not null,
  wallet text not null,
  kind text not null check (kind in ('bank_statement', 'transfer_receipt', 'chat_screenshot')),
  path text not null,
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists uex_evidence_trade on public.uex_evidence (trade_id);

alter table public.uex_bank_accounts enable row level security;
alter table public.uex_evidence enable row level security;
revoke all on public.uex_bank_accounts, public.uex_evidence from anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('uex-evidence', 'uex-evidence', false, 5242880, array['image/jpeg', 'application/pdf'])
on conflict (id) do nothing;
