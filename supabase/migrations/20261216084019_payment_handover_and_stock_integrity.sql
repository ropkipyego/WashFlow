CREATE OR REPLACE FUNCTION public.record_job_payment(p_job_id uuid, p_method text, p_amount numeric, p_reference text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); j public.wash_jobs%rowtype; pid uuid; p_status text; v_confirmed numeric:=0; v_pending numeric:=0; v_outstanding numeric:=0;
begin
 if uid is null then raise exception 'Authentication required'; end if;
 select * into j from public.wash_jobs where id=p_job_id for update;
 if not found then raise exception 'Job not found'; end if;
 if not private.branch_role(j.business_id,j.branch_id,array['admin']::public.app_role[]) then raise exception 'Admin access required'; end if;
 if p_amount<=0 then raise exception 'Payment amount must be greater than zero'; end if;
 if p_method not in ('cash','bank','card','credit') then raise exception 'Unsupported payment method. Use the M-Pesa STK flow for mobile money.'; end if;
 select coalesce(sum(amount) filter(where status='confirmed'),0),coalesce(sum(amount) filter(where status='pending'),0)
 into v_confirmed,v_pending from public.payments where job_id=j.id;
 v_outstanding:=greatest(0,j.price-v_confirmed-v_pending);
 if v_outstanding<=0 then raise exception 'This job has no outstanding balance'; end if;
 if p_amount>v_outstanding then raise exception 'Payment exceeds the outstanding balance of KES %',v_outstanding; end if;
 p_status:=case when p_method='credit' then 'pending' else 'confirmed' end;
 insert into public.payments(business_id,branch_id,job_id,method,amount,status,external_reference,received_at,created_by)
 values(j.business_id,j.branch_id,j.id,p_method,p_amount,p_status,nullif(trim(p_reference),''),case when p_status='confirmed' then now() else null end,uid)
 returning id into pid;
 insert into public.audit_logs(business_id,branch_id,actor_id,action,entity_type,entity_id,after_data)
 values(j.business_id,j.branch_id,uid,'payment_recorded','payment',pid,jsonb_build_object('method',p_method,'amount',p_amount,'status',p_status));
 return pid;
end; $function$
;
CREATE OR REPLACE FUNCTION public.advance_wash_job(p_job_id uuid, p_action text, p_reason text DEFAULT NULL::text)
 RETURNS job_status
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$
;
CREATE OR REPLACE FUNCTION public.assign_wash_job(p_job_id uuid, p_employee_id uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); j public.wash_jobs%rowtype; v_business uuid;
begin
 if uid is null then raise exception 'Authentication required'; end if;
 select * into j from public.wash_jobs where id=p_job_id for update;
 if not found then raise exception 'Job not found'; end if;
 if not private.branch_role(j.business_id,j.branch_id,array['admin']::public.app_role[]) then raise exception 'Admin access required'; end if;
 if j.status in ('closed','cancelled') then raise exception 'Closed or cancelled jobs cannot be assigned'; end if;
 if nullif(trim(coalesce(p_reason,'')),'') is null then raise exception 'A reason is required for assignment or reassignment'; end if;
 select business_id into v_business from public.employees where id=p_employee_id and branch_id=j.branch_id and employment_status='active';
 if v_business is distinct from j.business_id then raise exception 'Employee is not active in this branch'; end if;
 update public.job_assignments set unassigned_at=now(),reason=trim(p_reason) where job_id=j.id and unassigned_at is null;
 insert into public.job_assignments(business_id,job_id,employee_id,assigned_by,reason) values(j.business_id,j.id,p_employee_id,uid,trim(p_reason));
 update public.wash_jobs set attendant_employee_id=p_employee_id,status=case when status='queued' then 'assigned'::public.job_status else status end where id=j.id;
 insert into public.job_events(business_id,branch_id,job_id,actor_id,event_type,from_status,to_status,reason,metadata)
 values(j.business_id,j.branch_id,j.id,uid,'job_reassigned',j.status,case when j.status='queued' then 'assigned'::public.job_status else j.status end,trim(p_reason),jsonb_build_object('employee_id',p_employee_id));
 insert into public.audit_logs(business_id,branch_id,actor_id,action,entity_type,entity_id,before_data,after_data,reason)
 values(j.business_id,j.branch_id,uid,'job_reassigned','wash_job',j.id,jsonb_build_object('attendant_employee_id',j.attendant_employee_id),jsonb_build_object('attendant_employee_id',p_employee_id),trim(p_reason));
end; $function$
;
create or replace function private.prevent_negative_stock()
returns trigger language plpgsql set search_path = '' as $$
declare v_balance numeric:=0;
begin
 if new.movement_type in ('issue','transfer_out') then
  perform 1 from public.inventory_items i where i.id=new.item_id and i.business_id=new.business_id for update;
  select coalesce(sum(case when movement_type in ('issue','transfer_out') then -quantity else quantity end),0)
  into v_balance from public.stock_movements where item_id=new.item_id and branch_id=new.branch_id;
  if new.quantity>v_balance then raise exception 'Insufficient stock. Available quantity is %',v_balance; end if;
 end if;
 return new;
end; $$;
revoke all on function private.prevent_negative_stock() from public,anon,authenticated;
drop trigger if exists prevent_negative_stock on public.stock_movements;
create trigger prevent_negative_stock before insert on public.stock_movements for each row execute function private.prevent_negative_stock();

create or replace function private.guard_vehicle_archive()
returns trigger language plpgsql set search_path = '' as $$
begin
 if old.archived_at is null and new.archived_at is not null and exists(
  select 1 from public.wash_jobs j where j.vehicle_id=old.id and j.status not in ('closed','cancelled')
 ) then raise exception 'A vehicle with active wash jobs cannot be archived'; end if;
 return new;
end; $$;
revoke all on function private.guard_vehicle_archive() from public,anon,authenticated;
drop trigger if exists guard_vehicle_archive on public.vehicles;
create trigger guard_vehicle_archive before update of archived_at on public.vehicles for each row execute function private.guard_vehicle_archive();

create or replace function private.guard_inventory_archive()
returns trigger language plpgsql set search_path = '' as $$
declare v_balance numeric:=0;
begin
 if old.archived_at is null and new.archived_at is not null then
  select coalesce(sum(case when movement_type in ('issue','transfer_out') then -quantity else quantity end),0)
  into v_balance from public.stock_movements where item_id=old.id;
  if v_balance>0 then raise exception 'Inventory with remaining stock cannot be archived'; end if;
 end if;
 return new;
end; $$;
revoke all on function private.guard_inventory_archive() from public,anon,authenticated;
drop trigger if exists guard_inventory_archive on public.inventory_items;
create trigger guard_inventory_archive before update of archived_at on public.inventory_items for each row execute function private.guard_inventory_archive();
