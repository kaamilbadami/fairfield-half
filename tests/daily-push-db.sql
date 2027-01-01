-- Optional integration test for an isolated LOCAL Supabase project.
-- Do not run against production. Everything rolls back.
begin;
do $$
declare
 uid uuid:=gen_random_uuid(); other_uid uuid:=gen_random_uuid(); cid uuid:=gen_random_uuid();
 today date:=(now() at time zone 'America/New_York')::date;
 d date:=today-3; w date:=date_trunc('week',(today-3)::timestamp)::date;
 status text; claimed boolean; lock uuid:=gen_random_uuid();
begin
 insert into auth.users(id,email,created_at) values(uid,uid::text||'@example.invalid',now()-interval '30 days'),(other_uid,other_uid::text||'@example.invalid',now()-interval '30 days');
 insert into public.fairfield_crews(id,name,created_by) values(cid,'Local fixture',uid);
 insert into public.fairfield_members(user_id,crew_id,name) values(uid,cid,'Fixture'),(other_uid,cid,'Other');
 insert into public.ff_strava_connections(user_id,athlete_id,access_token,refresh_token,expires_at,scope)
 values(uid,'999999991','fixture','fixture',0,'activity:read');
 select x->>'status' into status from jsonb_array_elements(public.ff_daily_data(uid,w)->'days') x where x->>'date'=d::text;
 if status<>'pending-sync' then raise exception 'Expected pending, got %',status; end if;
 perform public.ff_strava_claim(uid,lock);
 if not public.ff_strava_replace(uid,lock,d,d,'[]'::jsonb,false) then raise exception 'Authoritative listing failed'; end if;
 select x->>'status' into status from jsonb_array_elements(public.ff_daily_data(uid,w)->'days') x where x->>'date'=d::text;
 if status<>'missed' then raise exception 'Expected missed, got %',status; end if;
 insert into public.ff_strava_runs(user_id,activity_id,activity_date,meters) values(uid,'1',d,1609.344),(uid,'2',d,1609.344);
 select x->>'status' into status from jsonb_array_elements(public.ff_daily_data(uid,w)->'days') x where x->>'date'=d::text;
 if status<>'completed' then raise exception 'Multiple runs should complete one day'; end if;
 if (public.ff_daily_data(other_uid,w)->>'miles')::numeric<>0 then raise exception 'Other member saw run data'; end if;
 perform public.ff_strava_invalidate(uid);
 if public.ff_strava_replace(uid,lock,d,d,'[]'::jsonb,false) then raise exception 'Stale in-flight sync accepted'; end if;
 select x->>'status' into status from jsonb_array_elements(public.ff_daily_data(uid,w)->'days') x where x->>'date'=d::text;
 if status<>'pending-sync' then raise exception 'Invalidation did not clear status'; end if;
 insert into public.fairfield_activities(user_id,kind,miles,activity_date) values(uid,'rest',0,d);
 select x->>'status' into status from jsonb_array_elements(public.ff_daily_data(uid,w)->'days') x where x->>'date'=d::text;
 if status<>'completed' then raise exception 'Explicit rest did not complete day'; end if;
 delete from public.fairfield_activities where user_id=uid;
 insert into public.ff_reminder_preferences(user_id,enabled) values(uid,true);
 claimed:=public.ff_push_claim(uid,today,'goal',date_trunc('week',today::timestamp)::date);
 if not claimed or public.ff_push_claim(uid,today,'progress',date_trunc('week',today::timestamp)::date) then raise exception 'Duplicate day claim'; end if;
 if public.ff_push_claim(uid,today+1,'goal',date_trunc('week',today::timestamp)::date) then raise exception 'Duplicate weekly claim'; end if;
 if has_function_privilege('authenticated','public.ff_daily_data(uuid,date)','EXECUTE') or has_table_privilege('authenticated','public.ff_push_subscriptions','SELECT') then raise exception 'Direct client privilege leak'; end if;
 delete from public.ff_strava_connections where user_id=uid;
 if exists(select 1 from public.ff_strava_coverage where user_id=uid) or exists(select 1 from public.ff_push_claims where user_id=uid) then raise exception 'Disconnect did not purge derived cache'; end if;
end $$;
rollback;
