-- AK NEXUS AI: Sales, Purchase and Expenses foundation
-- Run once in Supabase SQL Editor. This migration records financial entries only.
-- It deliberately does NOT write to stock_movements or change Vyapar/master stock.
create table if not exists public.ak_sales (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  branch_id uuid not null references public.branches(id),
  invoice_no text,
  customer_name text,
  sale_date date not null default current_date,
  subtotal numeric(14,2) not null check (subtotal >= 0),
  discount numeric(14,2) not null default 0 check (discount >= 0),
  total_amount numeric(14,2) not null check (total_amount >= 0),
  payment_method text not null default 'cash' check (payment_method in ('cash','upi','card','bank','credit')),
  notes text,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);
create table if not exists public.ak_sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.ak_sales(id) on delete cascade,
  business_id uuid not null,
  branch_id uuid not null references public.branches(id),
  product_id uuid not null references public.products(id),
  quantity numeric(14,2) not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  line_total numeric(14,2) not null check (line_total >= 0),
  created_at timestamptz not null default now()
);
create table if not exists public.ak_purchases (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  branch_id uuid not null references public.branches(id),
  bill_no text,
  supplier_name text,
  purchase_date date not null default current_date,
  total_amount numeric(14,2) not null check (total_amount >= 0),
  payment_method text not null default 'bank' check (payment_method in ('cash','upi','card','bank','credit')),
  notes text,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);
create table if not exists public.ak_purchase_items (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.ak_purchases(id) on delete cascade,
  business_id uuid not null,
  branch_id uuid not null references public.branches(id),
  product_id uuid not null references public.products(id),
  quantity numeric(14,2) not null check (quantity > 0),
  unit_cost numeric(14,2) not null check (unit_cost >= 0),
  line_total numeric(14,2) not null check (line_total >= 0),
  created_at timestamptz not null default now()
);
create table if not exists public.ak_expenses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  branch_id uuid not null references public.branches(id),
  expense_date date not null default current_date,
  category text not null,
  description text,
  amount numeric(14,2) not null check (amount > 0),
  payment_method text not null default 'cash' check (payment_method in ('cash','upi','card','bank')),
  reference_no text,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists ak_sales_branch_date_idx on public.ak_sales(branch_id,sale_date desc);
create index if not exists ak_purchases_branch_date_idx on public.ak_purchases(branch_id,purchase_date desc);
create index if not exists ak_expenses_branch_date_idx on public.ak_expenses(branch_id,expense_date desc);
create index if not exists ak_sale_items_sale_idx on public.ak_sale_items(sale_id);
create index if not exists ak_purchase_items_purchase_idx on public.ak_purchase_items(purchase_id);

alter table public.ak_sales enable row level security;
alter table public.ak_sale_items enable row level security;
alter table public.ak_purchases enable row level security;
alter table public.ak_purchase_items enable row level security;
alter table public.ak_expenses enable row level security;

do $$ begin
 if not exists (select 1 from pg_policies where schemaname='public' and tablename='ak_sales' and policyname='ak_sales_owner_all') then
  create policy "ak_sales_owner_all" on public.ak_sales for all to authenticated using (created_by = auth.uid()) with check (created_by = auth.uid());
 end if;
end $$;
do $$ begin
 if not exists (select 1 from pg_policies where schemaname='public' and tablename='ak_sale_items' and policyname='ak_sale_items_owner_all') then
  create policy "ak_sale_items_owner_all" on public.ak_sale_items for all to authenticated
  using (exists (select 1 from public.ak_sales s where s.id = sale_id and s.created_by = auth.uid()))
  with check (exists (select 1 from public.ak_sales s where s.id = sale_id and s.created_by = auth.uid()));
 end if;
end $$;
do $$ begin
 if not exists (select 1 from pg_policies where schemaname='public' and tablename='ak_purchases' and policyname='ak_purchases_owner_all') then
  create policy "ak_purchases_owner_all" on public.ak_purchases for all to authenticated using (created_by = auth.uid()) with check (created_by = auth.uid());
 end if;
end $$;
do $$ begin
 if not exists (select 1 from pg_policies where schemaname='public' and tablename='ak_purchase_items' and policyname='ak_purchase_items_owner_all') then
  create policy "ak_purchase_items_owner_all" on public.ak_purchase_items for all to authenticated
  using (exists (select 1 from public.ak_purchases p where p.id = purchase_id and p.created_by = auth.uid()))
  with check (exists (select 1 from public.ak_purchases p where p.id = purchase_id and p.created_by = auth.uid()));
 end if;
end $$;
do $$ begin
 if not exists (select 1 from pg_policies where schemaname='public' and tablename='ak_expenses' and policyname='ak_expenses_owner_all') then
  create policy "ak_expenses_owner_all" on public.ak_expenses for all to authenticated using (created_by = auth.uid()) with check (created_by = auth.uid());
 end if;
end $$;

create or replace function public.ak_nexus_create_sale(
 p_business_id uuid, p_branch_id uuid, p_product_id uuid,
 p_quantity numeric, p_unit_price numeric, p_customer_name text default null,
 p_invoice_no text default null, p_payment_method text default 'cash',
 p_discount numeric default 0, p_notes text default null, p_sale_date date default current_date
) returns uuid language plpgsql security invoker set search_path=public as $$
declare v_sale_id uuid; v_subtotal numeric(14,2); v_total numeric(14,2);
begin
 if auth.uid() is null then raise exception 'Login required'; end if;
 if p_quantity <= 0 or p_unit_price < 0 or coalesce(p_discount,0) < 0 then raise exception 'Invalid quantity, price or discount'; end if;
 v_subtotal := round(p_quantity*p_unit_price,2);
 v_total := greatest(0,v_subtotal-coalesce(p_discount,0));
 insert into public.ak_sales(business_id,branch_id,invoice_no,customer_name,sale_date,subtotal,discount,total_amount,payment_method,notes,created_by)
 values(p_business_id,p_branch_id,p_invoice_no,nullif(trim(p_customer_name),''),coalesce(p_sale_date,current_date),v_subtotal,coalesce(p_discount,0),v_total,p_payment_method,p_notes,auth.uid())
 returning id into v_sale_id;
 insert into public.ak_sale_items(sale_id,business_id,branch_id,product_id,quantity,unit_price,line_total)
 values(v_sale_id,p_business_id,p_branch_id,p_product_id,p_quantity,p_unit_price,v_subtotal);
 return v_sale_id;
end; $$;

create or replace function public.ak_nexus_create_purchase(
 p_business_id uuid, p_branch_id uuid, p_product_id uuid,
 p_quantity numeric, p_unit_cost numeric, p_supplier_name text default null,
 p_bill_no text default null, p_payment_method text default 'bank',
 p_notes text default null, p_purchase_date date default current_date
) returns uuid language plpgsql security invoker set search_path=public as $$
declare v_purchase_id uuid; v_total numeric(14,2);
begin
 if auth.uid() is null then raise exception 'Login required'; end if;
 if p_quantity <= 0 or p_unit_cost < 0 then raise exception 'Invalid quantity or cost'; end if;
 v_total := round(p_quantity*p_unit_cost,2);
 insert into public.ak_purchases(business_id,branch_id,bill_no,supplier_name,purchase_date,total_amount,payment_method,notes,created_by)
 values(p_business_id,p_branch_id,p_bill_no,nullif(trim(p_supplier_name),''),coalesce(p_purchase_date,current_date),v_total,p_payment_method,p_notes,auth.uid())
 returning id into v_purchase_id;
 insert into public.ak_purchase_items(purchase_id,business_id,branch_id,product_id,quantity,unit_cost,line_total)
 values(v_purchase_id,p_business_id,p_branch_id,p_product_id,p_quantity,p_unit_cost,v_total);
 return v_purchase_id;
end; $$;

grant execute on function public.ak_nexus_create_sale(uuid,uuid,uuid,numeric,numeric,text,text,text,numeric,text,date) to authenticated;
grant execute on function public.ak_nexus_create_purchase(uuid,uuid,uuid,numeric,numeric,text,text,text,text,date) to authenticated;
