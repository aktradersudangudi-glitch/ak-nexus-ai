-- AK NEXUS AI: Customer, CCTV service and AMC foundation
-- Run once in Supabase SQL Editor. Does not send messages or make external commitments.
create table if not exists public.ak_customers (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null,
 branch_id uuid not null references public.branches(id),
 customer_name text not null,
 phone text,
 email text,
 address text,
 notes text,
 created_by uuid not null default auth.uid(),
 created_at timestamptz not null default now()
);
create table if not exists public.ak_service_jobs (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null,
 branch_id uuid not null references public.branches(id),
 customer_id uuid references public.ak_customers(id) on delete set null,
 customer_name text not null,
 phone text,
 service_date date not null default current_date,
 issue_description text not null,
 resolution text,
 status text not null default 'open' check (status in ('open','in_progress','completed','cancelled')),
 service_charge numeric(14,2) not null default 0 check (service_charge >= 0),
 next_followup_date date,
 created_by uuid not null default auth.uid(),
 created_at timestamptz not null default now()
);
create table if not exists public.ak_amc_contracts (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null,
 branch_id uuid not null references public.branches(id),
 customer_id uuid references public.ak_customers(id) on delete set null,
 customer_name text not null,
 phone text,
 site_address text,
 start_date date not null,
 end_date date not null,
 amount numeric(14,2) not null default 0 check (amount >= 0),
 status text not null default 'active' check (status in ('active','expired','cancelled','pending')),
 notes text,
 created_by uuid not null default auth.uid(),
 created_at timestamptz not null default now(),
 check (end_date >= start_date)
);
create index if not exists ak_customers_branch_idx on public.ak_customers(branch_id,customer_name);
create index if not exists ak_service_jobs_date_idx on public.ak_service_jobs(branch_id,service_date desc);
create index if not exists ak_amc_end_date_idx on public.ak_amc_contracts(branch_id,end_date);
alter table public.ak_customers enable row level security;
alter table public.ak_service_jobs enable row level security;
alter table public.ak_amc_contracts enable row level security;
do $$ begin
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='ak_customers' and policyname='ak_customers_owner_all') then
  create policy "ak_customers_owner_all" on public.ak_customers for all to authenticated using(created_by=auth.uid()) with check(created_by=auth.uid());
 end if;
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='ak_service_jobs' and policyname='ak_service_jobs_owner_all') then
  create policy "ak_service_jobs_owner_all" on public.ak_service_jobs for all to authenticated using(created_by=auth.uid()) with check(created_by=auth.uid());
 end if;
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='ak_amc_contracts' and policyname='ak_amc_contracts_owner_all') then
  create policy "ak_amc_contracts_owner_all" on public.ak_amc_contracts for all to authenticated using(created_by=auth.uid()) with check(created_by=auth.uid());
 end if;
end $$;
