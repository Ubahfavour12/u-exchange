-- U-Exchange private data (apply to the paid U-Exchange Supabase project).
-- Coins and trades live on uchain; only personal data lives here.
-- Users log in by signing a one-time message with their wallet key; a server function
-- checks the signature and issues a Supabase session whose JWT carries the wallet address
-- in the "wallet" claim. RLS below relies on that claim.

create type kyc_status as enum ('none', 'pending', 'verified', 'rejected');

create table public.profiles (
  wallet text primary key check (char_length(wallet) between 40 and 60),
  full_name text check (char_length(full_name) <= 120),
  phone text check (char_length(phone) <= 30),
  kyc_status kyc_status not null default 'none',
  created_at timestamptz not null default now()
);

-- Bank accounts sellers get paid into. Buyers never read this table directly: a server
-- function shows a seller's account only to the buyer of an open trade, after checking uchain.
create table public.payment_methods (
  id uuid primary key default gen_random_uuid(),
  wallet text not null references public.profiles(wallet) on delete cascade,
  bank_name text not null check (char_length(bank_name) <= 80),
  account_number text not null check (account_number ~ '^\d{10}$'), -- NUBAN
  account_name text not null check (char_length(account_name) <= 120),
  verified boolean not null default false, -- name matches KYC name (set by staff/server only)
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.payment_methods enable row level security;

create function public.my_wallet() returns text language sql stable
  as $$ select auth.jwt() ->> 'wallet' $$;

-- Users read and edit only their own profile, and can't change their own KYC status.
create policy own_profile_read on public.profiles for select to authenticated using (wallet = public.my_wallet());
create policy own_profile_insert on public.profiles for insert to authenticated
  with check (wallet = public.my_wallet() and kyc_status = 'none');
create policy own_profile_update on public.profiles for update to authenticated
  using (wallet = public.my_wallet()) with check (wallet = public.my_wallet());
revoke update (kyc_status) on public.profiles from authenticated;

create policy own_payment_read on public.payment_methods for select to authenticated using (wallet = public.my_wallet());
create policy own_payment_write on public.payment_methods for insert to authenticated
  with check (wallet = public.my_wallet() and verified = false);
create policy own_payment_delete on public.payment_methods for delete to authenticated using (wallet = public.my_wallet());
revoke update on public.payment_methods from authenticated;

revoke all on public.profiles, public.payment_methods from anon;

-- KYC images go in a private storage bucket "kyc", path <wallet>/<file>; only staff (service role) can read them.
