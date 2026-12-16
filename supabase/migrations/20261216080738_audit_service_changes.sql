create or replace function private.capture_service_audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_business_id uuid;
  v_service_id uuid;
begin
  v_business_id := case when tg_op = 'DELETE' then old.business_id else new.business_id end;
  v_service_id := case when tg_op = 'DELETE' then old.id else new.id end;

  insert into public.audit_logs (
    business_id, actor_id, action, entity_type, entity_id, before_data, after_data, reason
  ) values (
    v_business_id,
    (select auth.uid()),
    case when tg_op = 'DELETE' then 'service_deleted' else 'service_updated' end,
    'service',
    v_service_id,
    case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) else null end,
    case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) else null end,
    case when tg_op = 'UPDATE' and old.is_active is distinct from new.is_active
      then case when new.is_active then 'Service restored' else 'Service deactivated' end
      else null end
  );

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function private.capture_service_audit() from public, anon, authenticated;

drop trigger if exists services_audit_changes on public.services;
create trigger services_audit_changes
after update or delete on public.services
for each row execute function private.capture_service_audit();
