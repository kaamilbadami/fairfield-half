-- Optional workout titles, separate from activity notes. Existing rows are preserved.
alter table public.fairfield_activities add column if not exists title text not null default '' check(char_length(title)<=60);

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
