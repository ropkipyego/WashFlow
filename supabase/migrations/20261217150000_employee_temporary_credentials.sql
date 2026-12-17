alter table public.employee_pos_pins
  add column if not exists must_change_pin boolean not null default false;
