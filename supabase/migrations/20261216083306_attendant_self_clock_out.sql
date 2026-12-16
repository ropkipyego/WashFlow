drop policy if exists attendance_self_clock_out on public.attendance;
create policy attendance_self_clock_out on public.attendance
for update to authenticated
using (
 clock_out is null and exists(
  select 1 from public.employees e
  where e.id=attendance.employee_id and e.profile_id=(select auth.uid())
    and e.business_id=attendance.business_id and e.branch_id=attendance.branch_id
    and e.employment_status='active'
 )
)
with check (
 clock_out is not null and exists(
  select 1 from public.employees e
  where e.id=attendance.employee_id and e.profile_id=(select auth.uid())
    and e.business_id=attendance.business_id and e.branch_id=attendance.branch_id
    and e.employment_status='active'
 )
);
revoke update on public.attendance from authenticated;
grant update(clock_out) on public.attendance to authenticated;
