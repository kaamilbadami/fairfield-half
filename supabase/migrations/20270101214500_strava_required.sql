-- Reject new manual run records even from stale app versions or direct RPC calls.
-- Existing manual activities remain readable/deletable. Strava writes to its
-- own private cache, never to this shared activity table.
begin;
create or replace function public.fairfield_no_manual_runs() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.kind = 'run' then
  raise exception 'Add runs in Strava. They sync automatically.' using errcode='23514';
 end if;
 return new;
end;
$$;
revoke execute on function public.fairfield_no_manual_runs() from public,anon,authenticated;
drop trigger if exists fairfield_no_manual_runs on public.fairfield_activities;
create trigger fairfield_no_manual_runs
 before insert or update on public.fairfield_activities
 for each row execute function public.fairfield_no_manual_runs();
create or replace function public.fairfield_schema_version() returns text
language sql stable set search_path='' as $$ select '20270101214500'::text; $$;
revoke execute on function public.fairfield_schema_version() from public,anon;
grant execute on function public.fairfield_schema_version() to authenticated;
commit;
