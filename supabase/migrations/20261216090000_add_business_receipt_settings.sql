create table if not exists public.business_settings (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  company_name text,
  phone text,
  email text,
  address text,
  kra_pin text,
  logo_url text,
  receipt_prefix text not null default 'WF',
  receipt_footer text not null default 'Thank you for choosing us. We appreciate your business.',
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

alter table public.business_settings enable row level security;

drop policy if exists "business_settings_read_members" on public.business_settings;
create policy "business_settings_read_members"
on public.business_settings for select to authenticated
using (exists (
  select 1 from public.business_memberships m
  where m.business_id = business_settings.business_id
    and m.user_id = auth.uid()
));

drop policy if exists "business_settings_insert_managers" on public.business_settings;
create policy "business_settings_insert_managers"
on public.business_settings for insert to authenticated
with check (exists (
  select 1 from public.business_memberships m
  where m.business_id = business_settings.business_id
    and m.user_id = auth.uid()
    and m.role in ('owner','admin')
));

drop policy if exists "business_settings_update_managers" on public.business_settings;
create policy "business_settings_update_managers"
on public.business_settings for update to authenticated
using (exists (
  select 1 from public.business_memberships m
  where m.business_id = business_settings.business_id
    and m.user_id = auth.uid()
    and m.role in ('owner','admin')
))
with check (exists (
  select 1 from public.business_memberships m
  where m.business_id = business_settings.business_id
    and m.user_id = auth.uid()
    and m.role in ('owner','admin')
));
