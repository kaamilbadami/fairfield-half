-- Report the installed app schema version without exposing user data.
create or replace function public.fairfield_schema_version() returns text
language sql stable set search_path='' as $$
 select '20270101203500'::text;
$$;
revoke execute on function public.fairfield_schema_version() from public,anon;
grant execute on function public.fairfield_schema_version() to authenticated;
