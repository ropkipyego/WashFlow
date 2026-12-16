drop policy if exists "customers branch read" on public.customers;
create policy customers_admin_read
on public.customers for select to authenticated
using (private.has_role(business_id,array['owner','admin']::public.app_role[]));

drop policy if exists "vehicles business read" on public.vehicles;
create policy vehicles_admin_or_assigned_job_read
on public.vehicles for select to authenticated
using (
  private.has_role(business_id,array['owner','admin']::public.app_role[])
  or exists (
    select 1 from public.wash_jobs j
    where j.vehicle_id=vehicles.id and private.job_access(j.id)
  )
);
