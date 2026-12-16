create or replace function private.guard_branch_archive()
returns trigger language plpgsql set search_path = '' as $$
declare v_stock numeric:=0;
begin
 if old.archived_at is null and new.archived_at is not null then
  if exists(select 1 from public.wash_jobs j where j.branch_id=old.id and j.status not in ('closed','cancelled')) then
   raise exception 'A branch with active wash jobs cannot be archived';
  end if;
  if exists(select 1 from public.employees e where e.branch_id=old.id and e.employment_status='active') then
   raise exception 'Deactivate or reassign active employees before archiving a branch';
  end if;
  select coalesce(sum(case when movement_type in ('issue','transfer_out') then -quantity else quantity end),0)
  into v_stock from public.stock_movements where branch_id=old.id;
  if v_stock>0 then raise exception 'Transfer or issue remaining branch stock before archiving'; end if;
 end if;
 return new;
end; $$;
revoke all on function private.guard_branch_archive() from public,anon,authenticated;
drop trigger if exists guard_branch_archive on public.branches;
create trigger guard_branch_archive before update of archived_at on public.branches for each row execute function private.guard_branch_archive();
