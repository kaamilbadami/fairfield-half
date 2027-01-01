-- Fairfield Half. Run once in the Supabase SQL Editor of a NEW project.
-- No personal data or keys are included. All access to these tables is
-- through narrowly scoped authenticated RPC functions below.
begin;
create table public.fairfield_crews (
 id uuid primary key default gen_random_uuid(),
 name text not null check (char_length(name) between 1 and 40),
 invite_code text not null unique default upper(substr(replace(gen_random_uuid()::text,'-',''),1,16)),
 created_by uuid not null references auth.users(id) on delete cascade,
 created_at timestamptz not null default now()
);
create table public.fairfield_members (
 user_id uuid primary key references auth.users(id) on delete cascade,
 crew_id uuid not null references public.fairfield_crews(id) on delete cascade,
 name text not null check (char_length(name) between 1 and 40),
 joined_at timestamptz not null default now()
);
create table public.fairfield_goals (
 user_id uuid not null references public.fairfield_members(user_id) on delete cascade,
 week_start date not null check (extract(isodow from week_start)=1),
 run_miles numeric(7,2) not null check(run_miles between 0 and 300),
 lift_sessions integer not null check(lift_sessions between 0 and 21),
 primary key(user_id,week_start)
);
create table public.fairfield_activities (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references public.fairfield_members(user_id) on delete cascade,
 kind text not null check(kind in ('run','lift','rest')),
 miles numeric(6,2) not null check((kind='run' and miles>0 and miles<=150) or (kind<>'run' and miles=0)),
 activity_date date not null,
 note text not null default '' check(char_length(note)<=180),
 title text not null default '' check(char_length(title)<=60),
 created_at timestamptz not null default now()
);
create table public.fairfield_reactions (
 activity_id uuid not null references public.fairfield_activities(id) on delete cascade,
 user_id uuid not null references public.fairfield_members(user_id) on delete cascade,
 primary key(activity_id,user_id)
);
create index fairfield_members_crew_idx on public.fairfield_members(crew_id);
create index fairfield_activities_date_idx on public.fairfield_activities(user_id,activity_date);
alter table public.fairfield_crews enable row level security;
alter table public.fairfield_members enable row level security;
alter table public.fairfield_goals enable row level security;
alter table public.fairfield_activities enable row level security;
alter table public.fairfield_reactions enable row level security;
revoke all on public.fairfield_crews,public.fairfield_members,public.fairfield_goals,public.fairfield_activities,public.fairfield_reactions from public,anon,authenticated;
-- No direct client permissions or policies. Functions enforce own-user and same-crew boundaries.
create function public.fairfield_snapshot() returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); cid uuid; out_json jsonb;
begin
 if uid is null then raise exception 'Sign in first'; end if;
 select crew_id into cid from public.fairfield_members where user_id=uid;
 if cid is null then return jsonb_build_object('me',uid,'crew',null,'members','[]'::jsonb,'goals','[]'::jsonb,'activities','[]'::jsonb); end if;
 select jsonb_build_object(
 'me',uid,
 'crew',(select jsonb_build_object('id',c.id,'name',c.name,'invite_code',c.invite_code) from public.fairfield_crews c where c.id=cid),
 'members',(select coalesce(jsonb_agg(jsonb_build_object('user_id',m.user_id,'name',m.name,'start_date',(u.created_at at time zone 'America/New_York')::date) order by m.joined_at),'[]'::jsonb) from public.fairfield_members m join auth.users u on u.id=m.user_id where m.crew_id=cid),
 'goals',(select coalesce(jsonb_agg(jsonb_build_object('user_id',g.user_id,'week_start',g.week_start,'run_miles',g.run_miles,'lift_sessions',g.lift_sessions)),'[]'::jsonb) from public.fairfield_goals g join public.fairfield_members m on g.user_id=m.user_id join auth.users u on u.id=m.user_id where m.crew_id=cid and g.week_start>=date_trunc('week',u.created_at at time zone 'America/New_York')::date),
 'activities',(select coalesce(jsonb_agg(to_jsonb(a)||jsonb_build_object('reactions',(select coalesce(jsonb_agg(r.user_id),'[]'::jsonb) from public.fairfield_reactions r where r.activity_id=a.id)) order by a.activity_date desc,a.created_at desc),'[]'::jsonb) from public.fairfield_activities a join public.fairfield_members m on a.user_id=m.user_id join auth.users u on u.id=m.user_id where m.crew_id=cid and a.activity_date>=(u.created_at at time zone 'America/New_York')::date)
 ) into out_json;
 return out_json;
end $$;
create function public.fairfield_create_crew(display_name text,crew_name text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); new_id uuid;
begin
 if uid is null then raise exception 'Sign in first'; end if;
 if exists(select 1 from public.fairfield_members where user_id=uid) then raise exception 'You already have a crew'; end if;
 insert into public.fairfield_crews(name,created_by) values(trim(crew_name),uid) returning id into new_id;
 insert into public.fairfield_members(user_id,crew_id,name) values(uid,new_id,trim(display_name));
 return public.fairfield_snapshot();
end $$;
create function public.fairfield_join_crew(display_name text,join_code text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); cid uuid;
begin
 if uid is null then raise exception 'Sign in first'; end if;
 if exists(select 1 from public.fairfield_members where user_id=uid) then raise exception 'You already have a crew'; end if;
 select id into cid from public.fairfield_crews where invite_code=upper(trim(join_code));
 if cid is null then raise exception 'Invalid invite code'; end if;
 insert into public.fairfield_members(user_id,crew_id,name) values(uid,cid,trim(display_name));
 return public.fairfield_snapshot();
end $$;
create function public.fairfield_set_name(display_name text) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 update public.fairfield_members set name=trim(display_name) where user_id=auth.uid();
 if not found then raise exception 'Join a crew first'; end if;
 return public.fairfield_snapshot();
end $$;
create function public.fairfield_set_goal(week_date date,mile_target numeric,lift_target integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 if uid is null or not exists(select 1 from public.fairfield_members where user_id=uid) then raise exception 'Join a crew first'; end if;
 if week_date<(select date_trunc('week',u.created_at at time zone 'America/New_York')::date from auth.users u where u.id=uid) then raise exception 'Week precedes account creation'; end if;
 insert into public.fairfield_goals(user_id,week_start,run_miles,lift_sessions)
 values(uid,week_date,mile_target,lift_target)
 on conflict(user_id,week_start) do update set run_miles=excluded.run_miles,lift_sessions=excluded.lift_sessions;
 return public.fairfield_snapshot();
end $$;
create function public.fairfield_log(activity_kind text,distance numeric,completed_on date,activity_note text,activity_id uuid default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 if uid is null or not exists(select 1 from public.fairfield_members where user_id=uid) then raise exception 'Join a crew first'; end if;
 if completed_on<(select (u.created_at at time zone 'America/New_York')::date from auth.users u where u.id=uid) then raise exception 'Activity date precedes account creation'; end if;
 if completed_on>(now() at time zone 'America/New_York')::date then raise exception 'Cannot log a future date'; end if;
 if activity_id is null then
 insert into public.fairfield_activities(user_id,kind,miles,activity_date,note) values(uid,activity_kind,distance,completed_on,coalesce(activity_note,''));
 else
 update public.fairfield_activities set kind=activity_kind,miles=distance,activity_date=completed_on,note=coalesce(activity_note,'') where id=activity_id and user_id=uid;
 if not found then raise exception 'Activity not found'; end if;
 end if;
 return public.fairfield_snapshot();
end $$;
create function public.fairfield_delete_activity(activity_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 delete from public.fairfield_activities where id=activity_id and user_id=auth.uid();
 if not found then raise exception 'Activity not found'; end if;
 return public.fairfield_snapshot();
end $$;
create function public.fairfield_react(activity_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); cid uuid;
begin
 select crew_id into cid from public.fairfield_members where user_id=uid;
 if cid is null or not exists(select 1 from public.fairfield_activities a join public.fairfield_members m on a.user_id=m.user_id where a.id=activity_id and m.crew_id=cid) then raise exception 'Activity not found'; end if;
 delete from public.fairfield_reactions r where r.activity_id=fairfield_react.activity_id and r.user_id=uid;
 if not found then insert into public.fairfield_reactions(activity_id,user_id) values(activity_id,uid) on conflict do nothing; end if;
 return public.fairfield_snapshot();
end $$;
-- Functions are initially executable by PUBLIC in PostgreSQL; lock them down.
revoke execute on function public.fairfield_snapshot(),public.fairfield_create_crew(text,text),public.fairfield_join_crew(text,text),public.fairfield_set_name(text),public.fairfield_set_goal(date,numeric,integer),public.fairfield_log(text,numeric,date,text,uuid),public.fairfield_delete_activity(uuid),public.fairfield_react(uuid) from public,anon;
grant execute on function public.fairfield_snapshot(),public.fairfield_create_crew(text,text),public.fairfield_join_crew(text,text),public.fairfield_set_name(text),public.fairfield_set_goal(date,numeric,integer),public.fairfield_log(text,numeric,date,text,uuid),public.fairfield_delete_activity(uuid),public.fairfield_react(uuid) to authenticated;
create or replace function public.fairfield_log_v2(activity_kind text,distance numeric,completed_on date,activity_note text,activity_id uuid,activity_title text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 if uid is null or not exists(select 1 from public.fairfield_members where user_id=uid) then raise exception 'Join a crew first'; end if;
 if completed_on<(select (u.created_at at time zone 'America/New_York')::date from auth.users u where u.id=uid) then raise exception 'Activity date precedes account creation'; end if;
 if completed_on>(now() at time zone 'America/New_York')::date then raise exception 'Cannot log a future date'; end if;
 if activity_id is null then
 insert into public.fairfield_activities(user_id,kind,miles,activity_date,note,title) values(uid,activity_kind,distance,completed_on,coalesce(activity_note,''),case when activity_kind='lift' then coalesce(trim(activity_title),'') else '' end);
 else
 update public.fairfield_activities set kind=activity_kind,miles=distance,activity_date=completed_on,note=coalesce(activity_note,''),title=case when activity_kind='lift' then coalesce(trim(activity_title),'') else '' end where id=activity_id and user_id=uid;
 if not found then raise exception 'Activity not found'; end if;
 end if;
 return public.fairfield_snapshot();
end $$;

revoke execute on function public.fairfield_log_v2(text,numeric,date,text,uuid,text) from public,anon;
grant execute on function public.fairfield_log_v2(text,numeric,date,text,uuid,text) to authenticated;
-- Report the installed app schema version without exposing user data.
create or replace function public.fairfield_schema_version() returns text
language sql stable set search_path='' as $$
 select '20270101203500'::text;
$$;
revoke execute on function public.fairfield_schema_version() from public,anon;
grant execute on function public.fairfield_schema_version() to authenticated;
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

-- The project-specific cron job is installed by the Strava migration.
create or replace function public.fairfield_schema_version() returns text language sql stable set search_path='' as $$ select '20270101213000'::text; $$;
commit;
