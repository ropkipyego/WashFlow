-- WashFlow foundation schema. RLS is enabled on every exposed table.
-- Access intentionally remains closed until reviewed tenant/branch policies are added.
create extension if not exists pgcrypto;

create type public.app_role as enum ('owner','admin','manager','cashier','attendant','storekeeper','accountant');
create type public.job_status as enum ('queued','assigned','washing','ready','closed','on_hold','cancelled');

create table public.businesses (
  id uuid primary key default gen_random_uuid(), name text not null, slug text not null unique,
  currency text not null default 'KES', timezone text not null default 'Africa/Nairobi',
  created_at timestamptz not null default now()
);
create table public.branches (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict,
  name text not null, code text not null, address text, is_active boolean not null default true,
  created_at timestamptz not null default now(), unique(business_id,code), unique(id,business_id)
);
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null, phone text, is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.business_memberships (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role public.app_role not null, created_at timestamptz not null default now(),
  unique(business_id,user_id)
);
create table public.branch_memberships (
  id uuid primary key default gen_random_uuid(), business_id uuid not null, branch_id uuid not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(), unique(branch_id,user_id),
  foreign key(branch_id,business_id) references public.branches(id,business_id) on delete restrict
);
create table public.employees (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict,
  branch_id uuid not null, profile_id uuid references public.profiles(id) on delete set null,
  employee_no text not null, full_name text not null, phone text,
  employment_status text not null default 'active' check(employment_status in ('active','inactive','suspended')),
  pay_type text not null default 'monthly' check(pay_type in ('daily','weekly','monthly','commission')),
  base_pay numeric(12,2) not null default 0 check(base_pay>=0),
  created_at timestamptz not null default now(), unique(business_id,employee_no),
  foreign key(branch_id,business_id) references public.branches(id,business_id)
);
create table public.services (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict,
  name text not null, description text, default_price numeric(12,2) not null check(default_price>=0),
  is_active boolean not null default true, created_at timestamptz not null default now(),
  unique(business_id,name)
);
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict,
  name text, phone text, created_at timestamptz not null default now()
);
create table public.vehicles (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict,
  customer_id uuid references public.customers(id) on delete set null,
  registration text not null, vehicle_type text, make_model text,
  created_at timestamptz not null default now(), unique(business_id,registration)
);
create table public.wash_jobs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict,
  branch_id uuid not null, vehicle_id uuid not null references public.vehicles(id) on delete restrict,
  service_id uuid not null references public.services(id) on delete restrict,
  attendant_employee_id uuid references public.employees(id) on delete set null,
  job_number bigint generated always as identity, status public.job_status not null default 'queued',
  price numeric(12,2) not null check(price>=0), notes text,
  created_by uuid not null references public.profiles(id), created_at timestamptz not null default now(),
  started_at timestamptz, completed_at timestamptz, handed_over_at timestamptz, cancelled_at timestamptz,
  unique(branch_id,job_number), foreign key(branch_id,business_id) references public.branches(id,business_id)
);
create index wash_jobs_branch_status_created_idx on public.wash_jobs(branch_id,status,created_at desc);
create table public.job_assignments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict,
  job_id uuid not null references public.wash_jobs(id) on delete restrict,
  employee_id uuid not null references public.employees(id) on delete restrict,
  assigned_by uuid not null references public.profiles(id), assigned_at timestamptz not null default now(),
  unassigned_at timestamptz, reason text
);
create table public.job_events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict, branch_id uuid not null,
  job_id uuid not null references public.wash_jobs(id) on delete restrict,
  actor_id uuid not null references public.profiles(id), event_type text not null,
  from_status public.job_status, to_status public.job_status, reason text,
  occurred_at timestamptz not null default now(), metadata jsonb not null default '{}'::jsonb,
  foreign key(branch_id,business_id) references public.branches(id,business_id)
);
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict, branch_id uuid not null,
  job_id uuid not null references public.wash_jobs(id) on delete restrict,
  method text not null check(method in ('cash','mpesa','bank','card','credit')),
  amount numeric(12,2) not null check(amount>0),
  status text not null default 'pending' check(status in ('pending','confirmed','failed','refunded')),
  external_reference text, received_at timestamptz,
  created_by uuid not null references public.profiles(id), created_at timestamptz not null default now(),
  foreign key(branch_id,business_id) references public.branches(id,business_id)
);
create table public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict,
  name text not null, unit text not null, reorder_level numeric(12,3) not null default 0 check(reorder_level>=0),
  created_at timestamptz not null default now(), unique(business_id,name)
);
create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict, branch_id uuid not null,
  item_id uuid not null references public.inventory_items(id) on delete restrict,
  movement_type text not null check(movement_type in ('opening','purchase','issue','adjustment','transfer_in','transfer_out')),
  quantity numeric(12,3) not null check(quantity>0), unit_cost numeric(12,2) check(unit_cost>=0),
  reference text, reason text, created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(), foreign key(branch_id,business_id) references public.branches(id,business_id)
);
create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict, branch_id uuid not null,
  category text not null, description text not null, amount numeric(12,2) not null check(amount>0),
  payment_method text, expense_date date not null default current_date,
  recorded_by uuid not null references public.profiles(id), created_at timestamptz not null default now(),
  foreign key(branch_id,business_id) references public.branches(id,business_id)
);
create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict, branch_id uuid not null,
  employee_id uuid not null references public.employees(id) on delete restrict,
  clock_in timestamptz not null default now(), clock_out timestamptz,
  recorded_by uuid references public.profiles(id), created_at timestamptz not null default now(),
  foreign key(branch_id,business_id) references public.branches(id,business_id),
  check(clock_out is null or clock_out>=clock_in)
);
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict,
  branch_id uuid, actor_id uuid references public.profiles(id),
  action text not null, entity_type text not null, entity_id uuid,
  before_data jsonb, after_data jsonb, reason text, created_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['businesses','branches','profiles','business_memberships','branch_memberships','employees','services','customers','vehicles','wash_jobs','job_assignments','job_events','payments','inventory_items','stock_movements','expenses','attendance','audit_logs']
  loop execute format('alter table public.%I enable row level security',t); end loop;
end $$;
