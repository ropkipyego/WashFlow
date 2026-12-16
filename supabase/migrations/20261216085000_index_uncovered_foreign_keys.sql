
do $$
declare r record; idxname text; has_index boolean;
begin
 for r in
  select c.conrelid, c.conrelid::regclass as table_name, c.conname,
         c.conkey,
         string_agg(format('%I',a.attname),', ' order by u.ordinality) as column_list
  from pg_constraint c
  join pg_namespace ns on ns.oid=c.connamespace
  cross join lateral unnest(c.conkey) with ordinality as u(attnum,ordinality)
  join pg_attribute a on a.attrelid=c.conrelid and a.attnum=u.attnum
  where c.contype='f' and ns.nspname='public'
  group by c.conrelid,c.conname,c.conkey
 loop
  select exists(
   select 1 from pg_index i
   where i.indrelid=r.conrelid and i.indisvalid and i.indpred is null
     and (select array_agg(i.indkey[s]::int order by s)
          from generate_series(0,array_length(r.conkey,1)-1) s)=r.conkey::int[]
  ) into has_index;
  if not has_index then
   idxname:='idx_fk_'||substr(md5(r.table_name::text||':'||r.conname),1,16);
   execute format('create index if not exists %I on %s (%s)',idxname,r.table_name,r.column_list);
  end if;
 end loop;
end $$;
