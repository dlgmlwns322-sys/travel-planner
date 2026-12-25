begin;

create or replace function public.namba_trip_member_count(p_trip_id uuid)
 returns integer
 language sql
 stable
 security definer
 set search_path to ''
as $function$
  select count(*)::integer
  from public.namba_trip_members m
  where m.trip_id = p_trip_id
    and exists (
      select 1 from public.namba_trip_members own
      where own.trip_id = p_trip_id and own.user_id = (select auth.uid())
    );
$function$;

create or replace function public.namba_leave_trip(p_trip_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  perform 1 from public.namba_trips where id = p_trip_id for update;

  delete from public.namba_trip_members
  where trip_id = p_trip_id and user_id = (select auth.uid());
  if not found then
    raise exception 'trip membership required' using errcode = '42501';
  end if;

  delete from public.namba_trips t
  where t.id = p_trip_id
    and not exists (select 1 from public.namba_trip_members m where m.trip_id = t.id);
end;
$function$;

revoke all on function public.namba_trip_member_count(uuid) from public, anon;
revoke all on function public.namba_leave_trip(uuid) from public, anon;
grant execute on function public.namba_trip_member_count(uuid) to authenticated;
grant execute on function public.namba_leave_trip(uuid) to authenticated;

commit;
