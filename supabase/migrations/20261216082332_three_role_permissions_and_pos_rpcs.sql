
alter table public.business_memberships drop constraint if exists business_memberships_supported_role_check;
alter table public.business_memberships add constraint business_memberships_supported_role_check check (role::text = any (array['owner','admin','attendant']::text[]));
CREATE OR REPLACE FUNCTION public.create_wash_job(p_business_id uuid, p_branch_id uuid, p_registration text, p_vehicle_type text, p_make_model text, p_customer_name text, p_customer_phone text, p_items jsonb, p_attendant_employee_id uuid DEFAULT NULL::uuid, p_client_request_id uuid DEFAULT NULL::uuid, p_price_override_reason text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); v_vehicle_id uuid; v_customer_id uuid; v_job_id uuid; v_service_id uuid; v_name text; v_qty numeric; v_price numeric; v_default numeric; v_total numeric:=0; v_count int:=0; v_allow_override boolean; v_item jsonb; v_employee_business uuid; v_has_override boolean:=false;
begin
 if uid is null then raise exception 'Authentication required'; end if;
 if not private.branch_role(p_business_id,p_branch_id,array['admin']::public.app_role[]) then raise exception 'Admin access required for this branch'; end if;
 if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'Select at least one service'; end if;
 if p_client_request_id is not null then select id into v_job_id from public.wash_jobs where business_id=p_business_id and client_request_id=p_client_request_id; if v_job_id is not null then return v_job_id; end if; end if;
 if p_attendant_employee_id is not null then select business_id into v_employee_business from public.employees where id=p_attendant_employee_id and branch_id=p_branch_id and employment_status='active'; if v_employee_business is distinct from p_business_id then raise exception 'Attendant is not active in this branch'; end if; end if;
 if nullif(trim(coalesce(p_customer_phone,'')),'') is not null then select id into v_customer_id from public.customers where business_id=p_business_id and phone=trim(p_customer_phone) limit 1; end if;
 if v_customer_id is null and (nullif(trim(coalesce(p_customer_name,'')),'') is not null or nullif(trim(coalesce(p_customer_phone,'')),'') is not null) then insert into public.customers(business_id,name,phone) values(p_business_id,nullif(trim(p_customer_name),''),nullif(trim(p_customer_phone),'')) returning id into v_customer_id; end if;
 select id into v_vehicle_id from public.vehicles where business_id=p_business_id and upper(registration)=upper(trim(p_registration));
 if v_vehicle_id is null then insert into public.vehicles(business_id,customer_id,registration,vehicle_type,make_model) values(p_business_id,v_customer_id,upper(trim(p_registration)),p_vehicle_type,p_make_model) returning id into v_vehicle_id;
 else update public.vehicles set customer_id=coalesce(v_customer_id,customer_id),vehicle_type=coalesce(p_vehicle_type,vehicle_type),make_model=coalesce(p_make_model,make_model) where id=v_vehicle_id; end if;
 insert into public.wash_jobs(business_id,branch_id,vehicle_id,service_id,attendant_employee_id,price,subtotal,created_by,client_request_id)
 values(p_business_id,p_branch_id,v_vehicle_id,(select id from public.services where business_id=p_business_id and is_active order by sort_order,id limit 1),p_attendant_employee_id,0,0,uid,p_client_request_id) returning id into v_job_id;
 for v_item in select value from jsonb_array_elements(p_items) loop
  v_service_id:=nullif(v_item->>'service_id','')::uuid; v_qty:=coalesce(nullif(v_item->>'quantity','')::numeric,1);
  if v_qty<=0 then raise exception 'Service quantity must be positive'; end if;
  if v_service_id is null then
   if not private.has_role(p_business_id,array['owner','admin']::public.app_role[]) then raise exception 'Only an admin can add a custom-priced service'; end if;
   v_name:=trim(coalesce(v_item->>'name','')); v_price:=coalesce(nullif(v_item->>'unit_price','')::numeric,0);
   if v_name='' or v_price<0 then raise exception 'Custom service requires a name and valid price'; end if; v_has_override:=true;
  else
   select name,default_price,allow_price_override into v_name,v_default,v_allow_override from public.services where id=v_service_id and business_id=p_business_id and is_active;
   if v_name is null then raise exception 'Selected service is not active or not available'; end if;
   v_price:=v_default;
   if v_item ? 'unit_price' and (v_item->>'unit_price')::numeric<>v_default then
    if not (v_allow_override and private.has_role(p_business_id,array['admin']::public.app_role[])) and not private.has_role(p_business_id,array['owner','admin']::public.app_role[]) then raise exception 'Price override is not permitted for this service'; end if;
    v_price:=(v_item->>'unit_price')::numeric; if v_price<0 then raise exception 'Price cannot be negative'; end if; v_has_override:=true;
   end if;
  end if;
  insert into public.wash_job_items(business_id,job_id,service_id,service_name,unit_price,quantity,line_total,is_custom) values(p_business_id,v_job_id,v_service_id,v_name,v_price,v_qty,round(v_price*v_qty,2),v_service_id is null);
  v_total:=v_total+round(v_price*v_qty,2); v_count:=v_count+1;
 end loop;
 if v_count=0 then raise exception 'Select at least one service'; end if;
 if v_has_override and nullif(trim(coalesce(p_price_override_reason,'')),'') is null then raise exception 'A reason is required when changing a service price'; end if;
 update public.wash_jobs set price=v_total,subtotal=v_total,price_override_reason=case when v_has_override then trim(p_price_override_reason) else null end where id=v_job_id;
 if p_attendant_employee_id is not null then
  insert into public.job_assignments(business_id,job_id,employee_id,assigned_by) values(p_business_id,v_job_id,p_attendant_employee_id,uid);
  update public.wash_jobs set status='assigned' where id=v_job_id;
 end if;
 insert into public.job_events(business_id,branch_id,job_id,actor_id,event_type,to_status,metadata) values(p_business_id,p_branch_id,v_job_id,uid,'job_created',case when p_attendant_employee_id is null then 'queued'::public.job_status else 'assigned'::public.job_status end,jsonb_build_object('service_count',v_count,'total',v_total));
 insert into public.audit_logs(business_id,branch_id,actor_id,action,entity_type,entity_id,after_data,reason) values(p_business_id,p_branch_id,uid,'job_created','wash_job',v_job_id,jsonb_build_object('total',v_total,'items',v_count),p_price_override_reason);
 return v_job_id;
end; $function$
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
CREATE OR REPLACE FUNCTION public.advance_wash_job(p_job_id uuid, p_action text, p_reason text DEFAULT NULL::text)
 RETURNS job_status
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); j public.wash_jobs%rowtype; v_employee_id uuid; v_next public.job_status;
begin
 if uid is null then raise exception 'Authentication required'; end if;
 select * into j from public.wash_jobs where id=p_job_id for update;
 if not found then raise exception 'Job not found'; end if;
 if p_action='start' then
  select id into v_employee_id from public.employees where profile_id=uid and business_id=j.business_id and branch_id=j.branch_id and employment_status='active' limit 1;
  if v_employee_id is null or not exists(select 1 from public.job_assignments where job_id=j.id and employee_id=v_employee_id and unassigned_at is null) then raise exception 'Only the assigned attendant can start this job'; end if;
  if j.status not in ('assigned','queued') then raise exception 'Job cannot be started from its current status'; end if;
  v_next:='washing'; update public.wash_jobs set status=v_next,started_at=coalesce(started_at,now()) where id=j.id;
 elsif p_action='complete' then
  select id into v_employee_id from public.employees where profile_id=uid and business_id=j.business_id and branch_id=j.branch_id and employment_status='active' limit 1;
  if v_employee_id is null or not exists(select 1 from public.job_assignments where job_id=j.id and employee_id=v_employee_id and unassigned_at is null) then raise exception 'Only the assigned attendant can complete this job'; end if;
  if j.status<>'washing' then raise exception 'Only a washing job can be completed'; end if;
  v_next:='ready'; update public.wash_jobs set status=v_next,completed_at=now() where id=j.id;
 elsif p_action='handover' then
  if not private.branch_role(j.business_id,j.branch_id,array['admin']::public.app_role[]) then raise exception 'Admin access required'; end if;
  if j.status<>'ready' then raise exception 'Only a ready job can be handed over'; end if;
  v_next:='closed'; update public.wash_jobs set status=v_next,handed_over_at=now() where id=j.id;
 elsif p_action='assign' then
  if not private.branch_role(j.business_id,j.branch_id,array['admin']::public.app_role[]) then raise exception 'Admin access required'; end if;
  if nullif(trim(coalesce(p_reason,'')),'') is null then raise exception 'Assignment employee ID must be provided in reason'; end if;
  raise exception 'Use admin assignment endpoint; assignment changes are not enabled yet';
 else raise exception 'Unsupported job action'; end if;
 insert into public.job_events(business_id,branch_id,job_id,actor_id,event_type,from_status,to_status,reason)
 values(j.business_id,j.branch_id,j.id,uid,p_action,j.status,v_next,nullif(trim(p_reason),'' ));
 insert into public.audit_logs(business_id,branch_id,actor_id,action,entity_type,entity_id,before_data,after_data,reason)
 values(j.business_id,j.branch_id,uid,'job_'||p_action,'wash_job',j.id,jsonb_build_object('status',j.status),jsonb_build_object('status',v_next),p_reason);
 return v_next;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.record_job_payment(p_job_id uuid, p_method text, p_amount numeric, p_reference text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); j public.wash_jobs%rowtype; pid uuid; p_status text;
begin
 if uid is null then raise exception 'Authentication required'; end if;
 select * into j from public.wash_jobs where id=p_job_id for update;
 if not found then raise exception 'Job not found'; end if;
 if not private.branch_role(j.business_id,j.branch_id,array['admin']::public.app_role[]) then raise exception 'Admin access required'; end if;
 if p_amount<=0 then raise exception 'Payment amount must be greater than zero'; end if;
 if p_method not in ('cash','mpesa','bank','card','credit') then raise exception 'Unsupported payment method'; end if;
 p_status:=case when p_method in ('mpesa','credit') then 'pending' else 'confirmed' end;
 insert into public.payments(business_id,branch_id,job_id,method,amount,status,external_reference,received_at,created_by)
 values(j.business_id,j.branch_id,j.id,p_method,p_amount,p_status,nullif(trim(p_reference),''),case when p_status='confirmed' then now() else null end,uid)
 returning id into pid;
 insert into public.audit_logs(business_id,branch_id,actor_id,action,entity_type,entity_id,after_data)
 values(j.business_id,j.branch_id,uid,'payment_recorded','payment',pid,jsonb_build_object('method',p_method,'amount',p_amount,'status',p_status));
 return pid;
end; $function$
;
CREATE OR REPLACE FUNCTION private.job_access(jid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select exists(
  select 1 from public.wash_jobs j
  where j.id=jid and (
   private.has_role(j.business_id,array['owner','admin']::public.app_role[])
   or (private.has_role(j.business_id,array['admin']::public.app_role[]) and exists(select 1 from public.branch_memberships bm where bm.business_id=j.business_id and bm.branch_id=j.branch_id and bm.user_id=(select auth.uid())))
   or exists(select 1 from public.job_assignments a join public.employees e on e.id=a.employee_id where a.job_id=j.id and a.unassigned_at is null and e.profile_id=(select auth.uid()))
  )
 );
$function$
;
revoke all on function public.create_wash_job(uuid,uuid,text,text,text,text,text,jsonb,uuid,uuid,text) from public, anon;
revoke all on function public.assign_wash_job(uuid,uuid,text) from public, anon;
revoke all on function public.advance_wash_job(uuid,text,text) from public, anon;
revoke all on function public.record_job_payment(uuid,text,numeric,text) from public, anon;
grant execute on function public.create_wash_job(uuid,uuid,text,text,text,text,text,jsonb,uuid,uuid,text) to authenticated;
grant execute on function public.assign_wash_job(uuid,uuid,text) to authenticated;
grant execute on function public.advance_wash_job(uuid,text,text) to authenticated;
grant execute on function public.record_job_payment(uuid,text,numeric,text) to authenticated;
do $$
declare p record; q text; c text;
begin
 for p in select schemaname,tablename,policyname,qual,with_check from pg_policies
  where schemaname='public' and (coalesce(qual,'') ilike '%cashier%' or coalesce(with_check,'') ilike '%cashier%')
 loop
  q:=case when p.qual is null then null else replace(p.qual,'cashier','admin') end;
  c:=case when p.with_check is null then null else replace(p.with_check,'cashier','admin') end;
  if q is null then execute format('alter policy %I on %I.%I with check (%s)',p.policyname,p.schemaname,p.tablename,c);
  elsif c is null then execute format('alter policy %I on %I.%I using (%s)',p.policyname,p.schemaname,p.tablename,q);
  else execute format('alter policy %I on %I.%I using (%s) with check (%s)',p.policyname,p.schemaname,p.tablename,q,c);
  end if;
 end loop;
end $$;
