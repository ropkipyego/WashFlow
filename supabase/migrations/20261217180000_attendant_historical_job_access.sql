-- Allow attendants to read their own historical wash jobs and completion events.
-- This is required for their personal performance history after a job is handed over.
create or replace function private.job_access(jid uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $function$
 select exists(
  select 1 from public.wash_jobs j
  where j.id=jid and (
   private.has_role(j.business_id,array['owner','admin']::public.app_role[])
   or (
    private.has_role(j.business_id,array['admin']::public.app_role[])
    and exists(
     select 1 from public.branch_memberships bm
     where bm.business_id=j.business_id
       and bm.branch_id=j.branch_id
       and bm.user_id=(select auth.uid())
    )
   )
   or exists(
    select 1
    from public.job_assignments a
    join public.employees e on e.id=a.employee_id
    where a.job_id=j.id
      and e.profile_id=(select auth.uid())
   )
  )
 );
$function$;
