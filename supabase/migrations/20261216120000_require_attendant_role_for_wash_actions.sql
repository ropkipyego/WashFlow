create or replace function public.advance_wash_job(p_job_id uuid, p_action text, p_reason text default null)
returns public.job_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  j public.wash_jobs%rowtype;
  v_employee_id uuid;
  v_next public.job_status;
  v_paid numeric := 0;
  v_credit numeric := 0;
begin
  if uid is null then raise exception 'Authentication required'; end if;
  select * into j from public.wash_jobs where id=p_job_id for update;
  if not found then raise exception 'Job not found'; end if;

  if p_action='start' then
    if not private.has_role(j.business_id,array['attendant']::public.app_role[]) then
      raise exception 'Only attendant accounts can start wash jobs';
    end if;
    select id into v_employee_id from public.employees
      where profile_id=uid and business_id=j.business_id and branch_id=j.branch_id and employment_status='active'
      limit 1;
    if v_employee_id is null or not exists(
      select 1 from public.job_assignments
      where job_id=j.id and employee_id=v_employee_id and unassigned_at is null
    ) then raise exception 'Only the assigned attendant can start this job'; end if;
    if j.status not in ('assigned','queued') then raise exception 'Job cannot be started from its current status'; end if;
    v_next:='washing';
    update public.wash_jobs set status=v_next,started_at=coalesce(started_at,now()) where id=j.id;

  elsif p_action='complete' then
    if not private.has_role(j.business_id,array['attendant']::public.app_role[]) then
      raise exception 'Only attendant accounts can complete wash jobs';
    end if;
    select id into v_employee_id from public.employees
      where profile_id=uid and business_id=j.business_id and branch_id=j.branch_id and employment_status='active'
      limit 1;
    if v_employee_id is null or not exists(
      select 1 from public.job_assignments
      where job_id=j.id and employee_id=v_employee_id and unassigned_at is null
    ) then raise exception 'Only the assigned attendant can complete this job'; end if;
    if j.status<>'washing' then raise exception 'Only a washing job can be completed'; end if;
    v_next:='ready';
    update public.wash_jobs set status=v_next,completed_at=now() where id=j.id;

  elsif p_action='handover' then
    if not private.branch_role(j.business_id,j.branch_id,array['admin']::public.app_role[]) then raise exception 'Admin access required'; end if;
    if j.status<>'ready' then raise exception 'Only a ready job can be handed over'; end if;
    select
      coalesce(sum(amount) filter(where status='confirmed'),0),
      coalesce(sum(amount) filter(where status='pending' and method='credit'),0)
    into v_paid,v_credit from public.payments where job_id=j.id;
    if v_paid+v_credit<j.price then
      raise exception 'Outstanding balance of KES % must be paid or recorded as approved credit before handover',greatest(0,j.price-v_paid-v_credit);
    end if;
    v_next:='closed';
    update public.wash_jobs set status=v_next,handed_over_at=now() where id=j.id;
  else
    raise exception 'Unsupported job action';
  end if;

  insert into public.job_events(business_id,branch_id,job_id,actor_id,event_type,from_status,to_status,reason)
  values(j.business_id,j.branch_id,j.id,uid,p_action,j.status,v_next,nullif(trim(coalesce(p_reason,'')),''));
  insert into public.audit_logs(business_id,branch_id,actor_id,action,entity_type,entity_id,before_data,after_data,reason)
  values(j.business_id,j.branch_id,uid,'job_'||p_action,'wash_job',j.id,
    jsonb_build_object('status',j.status),jsonb_build_object('status',v_next),p_reason);
  return v_next;
end;
$$;
revoke all on function public.advance_wash_job(uuid,text,text) from public, anon;
grant execute on function public.advance_wash_job(uuid,text,text) to authenticated;
