
create index if not exists business_memberships_created_by_idx on public.business_memberships(created_by);
create index if not exists business_memberships_updated_by_idx on public.business_memberships(updated_by);
create index if not exists employees_created_by_idx on public.employees(created_by);
create index if not exists employees_updated_by_idx on public.employees(updated_by);

drop policy if exists "attendance admin manage" on public.attendance;
drop policy if exists attendance_admin_write on public.attendance;
drop policy if exists "attendance admin read" on public.attendance;
drop policy if exists attendance_read_admin_cashier on public.attendance;
drop policy if exists "attendance self read" on public.attendance;
drop policy if exists "attendance self clock" on public.attendance;
drop policy if exists attendance_self_clock_out on public.attendance;
create policy attendance_select_scoped on public.attendance for select to authenticated using (
 private.branch_role(business_id,branch_id,array['owner','admin']::public.app_role[])
 or exists(select 1 from public.employees e where e.id=attendance.employee_id and e.profile_id=(select auth.uid()))
);
create policy attendance_insert_scoped on public.attendance for insert to authenticated with check (
 private.branch_role(business_id,branch_id,array['owner','admin']::public.app_role[])
 or (clock_out is null and exists(select 1 from public.employees e where e.id=attendance.employee_id and e.profile_id=(select auth.uid()) and e.business_id=attendance.business_id and e.branch_id=attendance.branch_id and e.employment_status='active'))
);
create policy attendance_update_scoped on public.attendance for update to authenticated using (
 private.branch_role(business_id,branch_id,array['owner','admin']::public.app_role[])
 or (clock_out is null and exists(select 1 from public.employees e where e.id=attendance.employee_id and e.profile_id=(select auth.uid()) and e.business_id=attendance.business_id and e.branch_id=attendance.branch_id and e.employment_status='active'))
) with check (
 private.branch_role(business_id,branch_id,array['owner','admin']::public.app_role[])
 or (clock_out is not null and exists(select 1 from public.employees e where e.id=attendance.employee_id and e.profile_id=(select auth.uid()) and e.business_id=attendance.business_id and e.branch_id=attendance.branch_id and e.employment_status='active'))
);

drop policy if exists audit_admin_read on public.audit_logs;
drop policy if exists branch_memberships_read on public.branch_memberships;
drop policy if exists branches_admin_delete on public.branches;
drop policy if exists branches_admin_insert on public.branches;
drop policy if exists branches_admin_update on public.branches;
drop policy if exists branches_select_member on public.branches;
drop policy if exists business_memberships_read on public.business_memberships;
drop policy if exists businesses_select_member on public.businesses;

drop policy if exists "customers cashier manage" on public.customers;
drop policy if exists customers_insert_cashier_admin on public.customers;
drop policy if exists customers_read_cashier_admin on public.customers;
drop policy if exists customers_update_cashier_admin on public.customers;
create policy customers_admin_update on public.customers for update to authenticated
using(private.has_role(business_id,array['owner','admin']::public.app_role[]))
with check(private.has_role(business_id,array['owner','admin']::public.app_role[]));

drop policy if exists "employees admin manage" on public.employees;
drop policy if exists employees_admin_cashier_read on public.employees;
drop policy if exists employees_admin_write on public.employees;

drop policy if exists "expenses admin manage" on public.expenses;
drop policy if exists expenses_admin_all on public.expenses;
create policy expenses_admin_insert on public.expenses for insert to authenticated
with check(private.branch_role(business_id,branch_id,array['owner','admin']::public.app_role[]));
create policy expenses_admin_update on public.expenses for update to authenticated
using(private.branch_role(business_id,branch_id,array['owner','admin']::public.app_role[]))
with check(private.branch_role(business_id,branch_id,array['owner','admin']::public.app_role[]));

drop policy if exists "inventory admin manage" on public.inventory_items;
drop policy if exists inventory_admin_all on public.inventory_items;
create policy inventory_admin_insert on public.inventory_items for insert to authenticated
with check(private.has_role(business_id,array['owner','admin']::public.app_role[]));
create policy inventory_admin_update on public.inventory_items for update to authenticated
using(private.has_role(business_id,array['owner','admin']::public.app_role[]))
with check(private.has_role(business_id,array['owner','admin']::public.app_role[]));

drop policy if exists "job assignments branch read" on public.job_assignments;
drop policy if exists "job events branch read" on public.job_events;
drop policy if exists payments_read_cashier_admin on public.payments;
create policy payments_owner_admin_read on public.payments for select to authenticated
using(private.branch_role(business_id,branch_id,array['owner','admin']::public.app_role[]));

drop policy if exists profiles_self_select on public.profiles;
drop policy if exists profiles_self_update on public.profiles;

drop policy if exists "services admin manage" on public.services;
drop policy if exists services_admin_delete on public.services;
drop policy if exists services_admin_insert on public.services;
drop policy if exists services_admin_update on public.services;
drop policy if exists services_read_member on public.services;
create policy services_admin_insert on public.services for insert to authenticated
with check(private.has_role(business_id,array['owner','admin']::public.app_role[]));
create policy services_admin_update on public.services for update to authenticated
using(private.has_role(business_id,array['owner','admin']::public.app_role[]))
with check(private.has_role(business_id,array['owner','admin']::public.app_role[]));

drop policy if exists "stock admin manage" on public.stock_movements;
drop policy if exists stock_admin_all on public.stock_movements;
create policy stock_admin_insert on public.stock_movements for insert to authenticated
with check(private.branch_role(business_id,branch_id,array['owner','admin']::public.app_role[]));

drop policy if exists "vehicles cashier manage" on public.vehicles;
drop policy if exists vehicles_insert_cashier_admin on public.vehicles;
drop policy if exists vehicles_read_cashier_admin on public.vehicles;
drop policy if exists vehicles_update_cashier_admin on public.vehicles;
create policy vehicles_admin_update on public.vehicles for update to authenticated
using(private.has_role(business_id,array['owner','admin']::public.app_role[]))
with check(private.has_role(business_id,array['owner','admin']::public.app_role[]));

drop policy if exists "job items branch read" on public.wash_job_items;
drop policy if exists "jobs branch read" on public.wash_jobs;

drop policy if exists "branches admin manage" on public.branches;
create policy branches_admin_insert on public.branches for insert to authenticated
with check(private.has_role(business_id,array['owner','admin']::public.app_role[]));
create policy branches_admin_update on public.branches for update to authenticated
using(private.has_role(business_id,array['owner','admin']::public.app_role[]))
with check(private.has_role(business_id,array['owner','admin']::public.app_role[]));

revoke update on public.profiles from authenticated;
grant update(full_name,phone) on public.profiles to authenticated;

create or replace function private.prevent_stock_movement_update()
returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'Stock movements are immutable. Record a correcting movement instead of editing history.'; end; $$;
revoke all on function private.prevent_stock_movement_update() from public,anon,authenticated;
drop trigger if exists prevent_stock_movement_update on public.stock_movements;
create trigger prevent_stock_movement_update before update on public.stock_movements for each row execute function private.prevent_stock_movement_update();
