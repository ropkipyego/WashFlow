
create or replace function private.guard_business_membership_roles()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_actor_role public.app_role; v_request_role text; v_business_id uuid;
begin
 v_request_role:=current_setting('request.jwt.claim.role',true);
 if v_request_role='service_role' then return case when tg_op='DELETE' then old else new end; end if;
 v_business_id:=case when tg_op='DELETE' then old.business_id else new.business_id end;
 select m.role into v_actor_role from public.business_memberships m join public.profiles p on p.id=m.user_id and p.is_active=true
 where m.business_id=v_business_id and m.user_id=(select auth.uid()) limit 1;
 if tg_op='INSERT' then
  if new.role='owner' and new.user_id=(select auth.uid()) and not exists(select 1 from public.business_memberships m where m.business_id=new.business_id) then return new; end if;
  if v_actor_role='owner' and new.role in ('admin','attendant') then return new; end if;
  if v_actor_role='admin' and new.role='attendant' then return new; end if;
  raise exception 'Only the superadmin can create admin accounts. Admins can create attendant accounts only.';
 end if;
 if tg_op='UPDATE' then
  if old.business_id is distinct from new.business_id or old.user_id is distinct from new.user_id then raise exception 'Business membership identity cannot be changed.'; end if;
  if old.role='owner' then raise exception 'The superadmin role cannot be changed here.'; end if;
  if v_actor_role='owner' and new.role in ('admin','attendant') then return new; end if;
  if v_actor_role='admin' and old.role='attendant' and new.role='attendant' then return new; end if;
  raise exception 'Only the superadmin can change admin roles. Admins can manage attendants only.';
 end if;
 if tg_op='DELETE' then
  if old.role='owner' then raise exception 'The superadmin membership cannot be deleted.'; end if;
  if v_actor_role='owner' then return old; end if;
  if v_actor_role='admin' and old.role='attendant' then return old; end if;
  raise exception 'You do not have permission to remove this account.';
 end if;
 return new;
end; $$;
revoke all on function private.guard_business_membership_roles() from public,anon,authenticated;
drop trigger if exists guard_business_membership_roles on public.business_memberships;
create trigger guard_business_membership_roles before insert or update or delete on public.business_memberships
for each row execute function private.guard_business_membership_roles();

create or replace function private.prevent_archived_entity_hard_delete()
returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'This record must be archived, not permanently deleted. The audit and recovery history must be preserved.'; end; $$;
revoke all on function private.prevent_archived_entity_hard_delete() from public,anon,authenticated;
drop trigger if exists protect_customers_delete on public.customers;
create trigger protect_customers_delete before delete on public.customers for each row execute function private.prevent_archived_entity_hard_delete();
drop trigger if exists protect_vehicles_delete on public.vehicles;
create trigger protect_vehicles_delete before delete on public.vehicles for each row execute function private.prevent_archived_entity_hard_delete();
drop trigger if exists protect_employees_delete on public.employees;
create trigger protect_employees_delete before delete on public.employees for each row execute function private.prevent_archived_entity_hard_delete();
drop trigger if exists protect_services_delete on public.services;
create trigger protect_services_delete before delete on public.services for each row execute function private.prevent_archived_entity_hard_delete();
drop trigger if exists protect_branches_delete on public.branches;
create trigger protect_branches_delete before delete on public.branches for each row execute function private.prevent_archived_entity_hard_delete();
drop trigger if exists protect_inventory_items_delete on public.inventory_items;
create trigger protect_inventory_items_delete before delete on public.inventory_items for each row execute function private.prevent_archived_entity_hard_delete();
drop trigger if exists protect_expenses_delete on public.expenses;
create trigger protect_expenses_delete before delete on public.expenses for each row execute function private.prevent_archived_entity_hard_delete();
