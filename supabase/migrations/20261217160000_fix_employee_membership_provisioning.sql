create or replace function public.provision_employee_memberships(
  p_actor_id uuid, p_business_id uuid, p_branch_id uuid, p_user_id uuid, p_role public.app_role
)
returns void language plpgsql security definer set search_path = ''
as $function$
declare v_actor_role public.app_role; v_original_role text;
begin
  if p_role not in ('admin'::public.app_role,'attendant'::public.app_role) then raise exception 'Only admin and attendant accounts can be provisioned.'; end if;
  select m.role into v_actor_role from public.business_memberships m join public.profiles p on p.id=m.user_id and p.is_active=true where m.business_id=p_business_id and m.user_id=p_actor_id limit 1;
  if v_actor_role is null or v_actor_role not in ('owner'::public.app_role,'admin'::public.app_role) then raise exception 'The account creator is not authorized to manage this business.'; end if;
  if p_role='admin'::public.app_role and v_actor_role<>'owner'::public.app_role then raise exception 'Only the superadmin can create admin accounts.'; end if;
  if not exists(select 1 from public.branches b where b.id=p_branch_id and b.business_id=p_business_id and b.is_active=true) then raise exception 'Choose an active branch belonging to this business.'; end if;
  if not exists(select 1 from auth.users u where u.id=p_user_id) then raise exception 'The authentication account does not exist.'; end if;
  if exists(select 1 from public.business_memberships m where m.business_id=p_business_id and m.user_id=p_user_id) then raise exception 'This login already belongs to the business.'; end if;
  v_original_role:=current_setting('request.jwt.claim.role',true);
  perform set_config('request.jwt.claim.role','service_role',true);
  insert into public.business_memberships(business_id,user_id,role,created_by) values(p_business_id,p_user_id,p_role,p_actor_id);
  insert into public.branch_memberships(business_id,branch_id,user_id) values(p_business_id,p_branch_id,p_user_id);
  perform set_config('request.jwt.claim.role',coalesce(v_original_role,''),true);
exception when others then
  if v_original_role is not null then perform set_config('request.jwt.claim.role',v_original_role,true); end if;
  raise;
end;
$function$;
revoke all on function public.provision_employee_memberships(uuid,uuid,uuid,uuid,public.app_role) from public,anon,authenticated;
grant execute on function public.provision_employee_memberships(uuid,uuid,uuid,uuid,public.app_role) to service_role;
