
alter table public.employees add column if not exists created_by uuid references public.profiles(id);
alter table public.employees add column if not exists updated_by uuid references public.profiles(id);
alter table public.business_memberships add column if not exists created_by uuid references public.profiles(id);
alter table public.business_memberships add column if not exists updated_by uuid references public.profiles(id);

create or replace function private.capture_record_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_old jsonb; v_new jsonb; v_row jsonb; v_business_id uuid; v_branch_id uuid; v_entity_id uuid; v_actor_id uuid; v_action text; v_reason text;
begin
 v_old:=case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) else null end;
 v_new:=case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) else null end;
 v_row:=coalesce(v_new,v_old);
 v_business_id:=nullif(v_row->>'business_id','')::uuid;
 v_branch_id:=nullif(v_row->>'branch_id','')::uuid;
 v_entity_id:=nullif(v_row->>'id','')::uuid;
 v_actor_id:=coalesce((select auth.uid()),nullif(v_row->>'archived_by','')::uuid,nullif(v_row->>'updated_by','')::uuid,nullif(v_row->>'created_by','')::uuid);
 v_action:=lower(tg_table_name)||'_'||lower(tg_op);
 v_reason:=coalesce(v_row->>'archive_reason',v_row->>'reason',v_old->>'archive_reason',v_old->>'reason');
 if v_business_id is not null and v_entity_id is not null then
  insert into public.audit_logs(business_id,branch_id,actor_id,action,entity_type,entity_id,before_data,after_data,reason)
  values(v_business_id,v_branch_id,v_actor_id,v_action,tg_table_name,v_entity_id,v_old,v_new,v_reason);
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end; $$;
revoke all on function private.capture_record_audit() from public,anon,authenticated;
