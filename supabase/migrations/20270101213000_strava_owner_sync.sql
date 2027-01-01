-- Owner-only Strava synchronization. These tables never join fairfield_snapshot.
create table if not exists public.ff_strava_connections (
 user_id uuid primary key references auth.users(id) on delete cascade,
 athlete_id text not null unique check(athlete_id ~ '^[0-9]+$'),
 access_token text not null, refresh_token text not null,
 expires_at bigint not null, scope text not null,
 connected_at timestamptz not null default now(), last_sync timestamptz,
 lock_id uuid, lock_until timestamptz, generation uuid not null default gen_random_uuid()
);
create table if not exists public.ff_strava_states (
 state text primary key, user_id uuid not null references auth.users(id) on delete cascade,
 expires_at timestamptz not null default now()+interval '10 minutes'
);
create table if not exists public.ff_strava_runs (
 user_id uuid not null references public.ff_strava_connections(user_id) on delete cascade,
 activity_id text not null check(activity_id ~ '^[0-9]+$'),
 activity_date date not null, meters numeric not null check(meters>0 and meters<=1000000),
 fetched_at timestamptz not null default now(),
 primary key(user_id,activity_id)
);
create table if not exists public.ff_strava_control (
 id integer primary key check(id=1),
 cron_key text not null default replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),
 webhook_key text not null default replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''),
 subscription_id text
);
insert into public.ff_strava_control(id) values(1) on conflict do nothing;
alter table public.ff_strava_connections enable row level security;
alter table public.ff_strava_states enable row level security;
alter table public.ff_strava_runs enable row level security;
alter table public.ff_strava_control enable row level security;
revoke all on public.ff_strava_connections, public.ff_strava_states, public.ff_strava_runs, public.ff_strava_control from public, anon, authenticated;
grant select,insert,update,delete on public.ff_strava_connections, public.ff_strava_states, public.ff_strava_runs, public.ff_strava_control to service_role;
create index if not exists ff_strava_runs_expiry on public.ff_strava_runs(fetched_at);
-- Serializes token exchange/refresh and range replacement. An old invocation cannot commit after reconnect.
create or replace function public.ff_strava_claim(p_user uuid,p_lock uuid) returns jsonb
language sql set search_path='' as $$
 update public.ff_strava_connections set lock_id=p_lock,lock_until=now()+interval '3 minutes'
 where user_id=p_user and (lock_until is null or lock_until<now())
 returning to_jsonb(ff_strava_connections);
$$;
create or replace function public.ff_strava_replace(p_user uuid,p_lock uuid,p_from date,p_to date,p_runs jsonb,p_current boolean) returns boolean
language plpgsql set search_path='' as $$
begin
 perform 1 from public.ff_strava_connections where user_id=p_user and lock_id=p_lock and lock_until>now() for update;
 if not found then return false; end if;
 delete from public.ff_strava_runs where user_id=p_user and activity_date between p_from and p_to;
 insert into public.ff_strava_runs(user_id,activity_id,activity_date,meters)
 select p_user,r.activity_id,r.activity_date,r.meters from jsonb_to_recordset(p_runs) as r(activity_id text,activity_date date,meters numeric)
 where r.activity_date between p_from and p_to
 on conflict(user_id,activity_id) do update set activity_date=excluded.activity_date,meters=excluded.meters,fetched_at=now();
 if p_current then update public.ff_strava_connections set last_sync=now() where user_id=p_user and lock_id=p_lock; end if;
 return true;
end $$;
-- Read only the calling user's account creation date for filtering. Service role only.
create or replace function public.ff_strava_start(p_user uuid) returns date
language sql stable security definer set search_path='' as $$
 select (created_at at time zone 'America/New_York')::date from auth.users where id=p_user;
$$;
revoke execute on function public.ff_strava_claim(uuid,uuid),public.ff_strava_replace(uuid,uuid,date,date,jsonb,boolean),public.ff_strava_start(uuid) from public,anon,authenticated;
grant execute on function public.ff_strava_claim(uuid,uuid),public.ff_strava_replace(uuid,uuid,date,date,jsonb,boolean),public.ff_strava_start(uuid) to service_role;
-- Expire each cache entry before the seven-day maximum. Exclude it from responses immediately at expiry.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
create or replace function public.ff_strava_tick() returns void
language plpgsql security definer set search_path='' as $$
begin
 delete from public.ff_strava_states where expires_at<=now();
 delete from public.ff_strava_runs where fetched_at<=now()-interval '6 days';
 if exists(select 1 from public.ff_strava_connections) then
  perform net.http_post(url:='https://rkngalzxcybsfmbzhiet.supabase.co/functions/v1/fairfield-strava/cron',
    headers:=jsonb_build_object('Content-Type','application/json','x-sync-key',(select cron_key from public.ff_strava_control where id=1)),body:='{}'::jsonb);
 end if;
end $$;
revoke execute on function public.ff_strava_tick() from public,anon,authenticated;
select cron.schedule('fairfield-strava-sync','*/30 * * * *','select public.ff_strava_tick()');
create or replace function public.fairfield_schema_version() returns text
language sql stable set search_path='' as $$ select '20270101213000'::text; $$;
revoke execute on function public.fairfield_schema_version() from public,anon;
grant execute on function public.fairfield_schema_version() to authenticated;
