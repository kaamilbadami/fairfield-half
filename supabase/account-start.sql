-- Fairfield Half: restrict tracking to account creation dates (Eastern time).
-- Safe to apply to the existing database; does not delete any rows.
begin;
create or replace function public.fairfield_snapshot() returns jsonb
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

create or replace function public.fairfield_set_goal(week_date date,mile_target numeric,lift_target integer) returns jsonb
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

create or replace function public.fairfield_log(activity_kind text,distance numeric,completed_on date,activity_note text,activity_id uuid default null) returns jsonb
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
commit;
