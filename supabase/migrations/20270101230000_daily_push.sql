-- Incremental: private daily status, reminder preferences and subscriptions.
begin;
alter table public.ff_strava_connections add column if not exists invalidated_at timestamptz;
create table public.ff_strava_coverage (
 user_id uuid not null references public.ff_strava_connections(user_id) on delete cascade,
 day date not null, checked_at timestamptz not null default now(),
 primary key(user_id,day)
);
create table public.ff_reminder_preferences (
 user_id uuid primary key references public.fairfield_members(user_id) on delete cascade,
 enabled boolean not null default false,
 reminder_minute integer not null default 1200 check(reminder_minute between 0 and 1439 and reminder_minute % 30=0),
 quiet_start integer not null default 1320 check(quiet_start between 0 and 1439 and quiet_start % 30=0),
 quiet_end integer not null default 480 check(quiet_end between 0 and 1439 and quiet_end % 30=0),
 daily boolean not null default true,
 weekly boolean not null default true,
 celebrations boolean not null default true
);
create table public.ff_push_subscriptions (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.fairfield_members(user_id) on delete cascade,
 endpoint text not null unique check(length(endpoint)<=2048),
 p256dh text not null check(length(p256dh)<=100),
 auth_key text not null check(length(auth_key)<=32),
 updated_at timestamptz not null default now(), last_test_at timestamptz
);
-- No message text, mileage, or completion outcomes retained here. Short-lived
-- delivery claims provide at-most-once dispatch, even after overlapping jobs.
create table public.ff_push_claims (
 user_id uuid not null references public.ff_strava_connections(user_id) on delete cascade,
 day date not null, kind text not null, week date not null,
 created_at timestamptz not null default now(),
 primary key(user_id,day),
 check(kind in ('daily','summary','goal','progress'))
);
create unique index ff_push_once_week on public.ff_push_claims(user_id,kind,week) where kind<>'daily';
alter table public.ff_strava_coverage enable row level security;
alter table public.ff_reminder_preferences enable row level security;
alter table public.ff_push_subscriptions enable row level security;
alter table public.ff_push_claims enable row level security;
revoke all on public.ff_strava_coverage,public.ff_reminder_preferences,public.ff_push_subscriptions,public.ff_push_claims from public,anon,authenticated;
grant select,insert,update,delete on public.ff_strava_coverage,public.ff_reminder_preferences,public.ff_push_subscriptions,public.ff_push_claims to service_role;

-- Record successful authoritative listing coverage even when zero runs exist.
-- A webhook during a fetch invalidates its result; the next sync reconciles.
create or replace function public.ff_strava_replace(p_user uuid,p_lock uuid,p_from date,p_to date,p_runs jsonb,p_current boolean) returns boolean
language plpgsql set search_path='' as $$
begin
 perform 1 from public.ff_strava_connections where user_id=p_user and lock_id=p_lock and lock_until>now()
 and (invalidated_at is null or invalidated_at<=lock_until-interval '3 minutes') for update;
 if not found then return false; end if;
 delete from public.ff_strava_runs where user_id=p_user and activity_date between p_from and p_to;
 insert into public.ff_strava_runs(user_id,activity_id,activity_date,meters)
 select p_user,r.activity_id,r.activity_date,r.meters from jsonb_to_recordset(p_runs) as r(activity_id text,activity_date date,meters numeric)
 where r.activity_date between p_from and p_to
 on conflict(user_id,activity_id) do update set activity_date=excluded.activity_date,meters=excluded.meters,fetched_at=now();
 insert into public.ff_strava_coverage(user_id,day,checked_at)
 select p_user,d::date,now() from generate_series(p_from::timestamp,p_to::timestamp,interval '1 day') d
 on conflict(user_id,day) do update set checked_at=excluded.checked_at;
 if p_current then update public.ff_strava_connections set last_sync=now() where user_id=p_user and lock_id=p_lock; end if;
 return true;
end $$;

create function public.ff_strava_invalidate(p_user uuid) returns void
language plpgsql set search_path='' as $$
begin
 update public.ff_strava_connections set invalidated_at=clock_timestamp(),last_sync=null where user_id=p_user;
 delete from public.ff_strava_runs where user_id=p_user;
 delete from public.ff_strava_coverage where user_id=p_user;
end $$;

-- Eastern is the existing challenge's canonical date boundary, including DST.
-- Past days without fresh authoritative coverage remain pending, not missed.
-- Manual lift/rest records are durable; run-derived results are computed from
-- the six-day cache and are never stored as permanent check-in flags.
create function public.ff_daily_data(p_user uuid,p_week date) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
 v_now timestamptz:=now(); v_today date:=(v_now at time zone 'America/New_York')::date;
 v_start date; v_days jsonb; v_miles numeric; v_lifts integer; v_goal record; v_covered boolean;
begin
 if p_week is null or extract(isodow from p_week)<>1 then raise exception 'Choose a Monday'; end if;
 select (u.created_at at time zone 'America/New_York')::date into v_start from auth.users u
 join public.fairfield_members m on m.user_id=u.id where u.id=p_user;
 if not found then raise exception 'Join a group first'; end if;
 with days as (
  select d::date as day from generate_series(greatest(v_start,p_week)::timestamp,(p_week+6)::timestamp,interval '1 day') d
 ), facts as (
 select d.day,
 exists(select 1 from public.fairfield_activities a where a.user_id=p_user and a.activity_date=d.day and a.kind in ('lift','rest')) as manual,
 exists(select 1 from public.ff_strava_runs r where r.user_id=p_user and r.activity_date=d.day and r.fetched_at>v_now-interval '6 days') as ran,
 c.checked_at
 from days d left join public.ff_strava_coverage c on c.user_id=p_user and c.day=d.day and c.checked_at>v_now-interval '6 days')
 select coalesce(jsonb_agg(jsonb_build_object('date',day,'status',case
 when day>v_today then 'upcoming'
 when manual or ran then 'completed'
 when day=v_today and checked_at>=v_now-interval '90 minutes' then 'due'
 when day<v_today and checked_at>=((day+2)::timestamp at time zone 'America/New_York') then 'missed'
 else 'pending-sync' end) order by day),'[]'::jsonb),
 coalesce(bool_and(checked_at is not null) filter(where day<=v_today),false)
 into v_days,v_covered from facts;
 select coalesce(sum(meters),0)/1609.344 into v_miles from public.ff_strava_runs where user_id=p_user and activity_date between greatest(v_start,p_week) and least(p_week+6,v_today) and fetched_at>v_now-interval '6 days';
 select count(*) into v_lifts from public.fairfield_activities where user_id=p_user and kind='lift' and activity_date between greatest(v_start,p_week) and least(p_week+6,v_today);
 select run_miles,lift_sessions into v_goal from public.fairfield_goals where user_id=p_user and week_start=p_week;
 return jsonb_build_object('week',p_week,'today',v_today,'days',v_days,'covered',v_covered,'miles',v_miles,'lifts',v_lifts,'runGoal',v_goal.run_miles,'liftGoal',v_goal.lift_sessions);
end $$;
create function public.fairfield_daily_status(p_week date) returns jsonb
language sql stable security definer set search_path='' as $$
 select public.ff_daily_data(auth.uid(),p_week);
$$;
-- Authenticate the caller inside the security-definer RPC. No user ID input.
create function public.fairfield_reminder_preferences() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid(); prefs jsonb;
begin
 if not exists(select 1 from public.fairfield_members where user_id=uid) then raise exception 'Join a group first'; end if;
 select to_jsonb(p)-'user_id' into prefs from public.ff_reminder_preferences p where user_id=uid;
 return coalesce(prefs,jsonb_build_object('enabled',false,'reminder_minute',1200,'quiet_start',1320,'quiet_end',480,'daily',true,'weekly',true,'celebrations',true))||jsonb_build_object('configured',prefs is not null);
end $$;
create function public.fairfield_save_reminders(p_enabled boolean,p_minute integer,p_quiet_start integer,p_quiet_end integer,p_daily boolean,p_weekly boolean,p_celebrations boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 if not exists(select 1 from public.fairfield_members where user_id=uid) then raise exception 'Join a group first'; end if;
 insert into public.ff_reminder_preferences(user_id,enabled,reminder_minute,quiet_start,quiet_end,daily,weekly,celebrations)
 values(uid,p_enabled,p_minute,p_quiet_start,p_quiet_end,p_daily,p_weekly,p_celebrations)
 on conflict(user_id) do update set enabled=excluded.enabled,reminder_minute=excluded.reminder_minute,quiet_start=excluded.quiet_start,quiet_end=excluded.quiet_end,daily=excluded.daily,weekly=excluded.weekly,celebrations=excluded.celebrations;
 return public.fairfield_reminder_preferences();
end $$;
-- Establish a device endpoint only if it is unclaimed or already owned by caller.
create function public.ff_push_register(p_user uuid,p_endpoint text,p_key text,p_auth text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.fairfield_members where user_id=p_user for update;
 if not found then return false; end if;
 if not exists(select 1 from public.ff_push_subscriptions where user_id=p_user and endpoint=p_endpoint)
 and (select count(*) from public.ff_push_subscriptions where user_id=p_user)>=5 then return false; end if;
 insert into public.ff_push_subscriptions(user_id,endpoint,p256dh,auth_key)
 values(p_user,p_endpoint,p_key,p_auth)
 on conflict(endpoint) do update set p256dh=excluded.p256dh,auth_key=excluded.auth_key,updated_at=now()
 where ff_push_subscriptions.user_id=excluded.user_id;
 return found;
end $$;
create function public.ff_push_test_claim(p_user uuid,p_endpoint text) returns jsonb
language sql set search_path='' as $$
 update public.ff_push_subscriptions s set last_test_at=now()
 where s.user_id=p_user and s.endpoint=p_endpoint and (s.last_test_at is null or s.last_test_at<now()-interval '10 minutes')
 and exists(select 1 from public.ff_reminder_preferences p where p.user_id=p_user and p.enabled)
 returning to_jsonb(s);
$$;
create function public.ff_push_claim(p_user uuid,p_day date,p_kind text,p_week date) returns boolean
language plpgsql set search_path='' as $$
begin
 -- Recheck enabled preference at claim time.
 if not exists(select 1 from public.ff_reminder_preferences where user_id=p_user and enabled
 and (case p_kind when 'daily' then daily when 'goal' then celebrations else weekly end)) then return false; end if;
 if p_kind='daily' and not exists(
  select 1 from jsonb_array_elements(public.ff_daily_data(p_user,p_week)->'days') d
  where d->>'date'=p_day::text and d->>'status'='due'
 ) then return false; end if;
 insert into public.ff_push_claims(user_id,day,kind,week) values(p_user,p_day,p_kind,p_week) on conflict do nothing;
 return found;
end $$;
revoke execute on function public.ff_daily_data(uuid,date),public.ff_strava_invalidate(uuid),public.ff_push_register(uuid,text,text,text),public.ff_push_claim(uuid,date,text,date),public.ff_push_test_claim(uuid,text) from public,anon,authenticated;
grant execute on function public.ff_daily_data(uuid,date),public.ff_strava_invalidate(uuid),public.ff_push_register(uuid,text,text,text),public.ff_push_claim(uuid,date,text,date),public.ff_push_test_claim(uuid,text) to service_role;
revoke execute on function public.fairfield_daily_status(date),public.fairfield_reminder_preferences(),public.fairfield_save_reminders(boolean,integer,integer,integer,boolean,boolean,boolean) from public,anon;
grant execute on function public.fairfield_daily_status(date),public.fairfield_reminder_preferences(),public.fairfield_save_reminders(boolean,integer,integer,integer,boolean,boolean,boolean) to authenticated;
create or replace function public.ff_strava_start(p_user uuid) returns date
language sql stable security definer set search_path='' as $$
 select (u.created_at at time zone 'America/New_York')::date from auth.users u
 join public.fairfield_members m on m.user_id=u.id where u.id=p_user;
$$;
-- Keep existing cron and secret, adding bounded expiry. No extra scheduler needed.
create or replace function public.ff_strava_tick() returns void
language plpgsql security definer set search_path='' as $$
begin
 delete from public.ff_strava_states where expires_at<=now();
 delete from public.ff_strava_runs where fetched_at<=now()-interval '6 days';
 delete from public.ff_strava_coverage where checked_at<=now()-interval '6 days';
 delete from public.ff_push_claims where created_at<=now()-interval '6 days';
 if exists(select 1 from public.ff_strava_connections) then
  perform net.http_post(url:='https://rkngalzxcybsfmbzhiet.supabase.co/functions/v1/fairfield-strava/cron',
    headers:=jsonb_build_object('Content-Type','application/json','x-sync-key',(select cron_key from public.ff_strava_control where id=1)),body:='{}'::jsonb,timeout_milliseconds:=120000);
 end if;
end $$;
create or replace function public.fairfield_schema_version() returns text
language sql stable set search_path='' as $$ select '20270101230000'::text; $$;
commit;
