alter table public.makan_places add column opening_hours text check (length(opening_hours) <= 240);

create or replace function public.makan_write(action text, data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid:=auth.uid();
  item jsonb;
  place uuid;
  result uuid;
  wait_label text;
begin
  if me is null then raise exception 'Sign in first' using errcode='42501'; end if;
  if action not in ('profile','place','queue','closure','list','delete_list') then raise exception 'Unknown action'; end if;
  if not coalesce(private.take_rate(me::text||':'||action, case action when 'place' then 4 when 'closure' then 6 when 'profile' then 8 else 15 end,3600),false)
  then raise sqlstate 'PT429' using message='Hourly limit reached. Try again later.'; end if;
  case action
  when 'profile' then
    insert into public.makan_profiles(uid,handle) values(me,lower(data->>'handle'))
    on conflict(uid) do update set handle=excluded.handle;
  when 'place' then
    insert into public.makan_places(name,address,lat,lng,venue,tags,peak,note,opening_hours) values(
      trim(data->>'name'),trim(data->>'address'),(data->>'lat')::double precision,(data->>'lng')::double precision,
      data->>'venue',array(select jsonb_array_elements_text(data->'tags')),nullif(trim(data->>'peak'),''),nullif(trim(data->>'note'),''),nullif(trim(data->>'opening_hours'),'')
    ) returning id into result;
  when 'queue' then
    wait_label:=data->>'detail';
    if wait_label is null or wait_label not in ('No queue','5–15 min','15–30 min','30+ min') then raise exception 'Choose a wait time'; end if;
    insert into public.makan_reports(place_id,kind,detail,expires_at)
    values((data->>'place')::uuid,action,wait_label,now()+interval '75 minutes') returning id into result;
  when 'closure' then
    insert into public.makan_reports(place_id,kind,detail,expires_at)
    values((data->>'place')::uuid,action,trim(data->>'detail'),
      now()+make_interval(hours=>greatest(1,least((data->>'hours')::integer,168)))) returning id into result;
  when 'list' then
    if jsonb_typeof(data->'stops') is distinct from 'array' or jsonb_array_length(data->'stops') not between 1 and 4 then
      raise exception 'Choose one to four stops'; end if;
    for item in select value from jsonb_array_elements(data->'stops') loop
      place:=(item->>'place')::uuid;
      if not exists(select from public.makan_places where id=place) or length(coalesce(item->>'note',''))>280 then raise exception 'Invalid stop'; end if;
    end loop;
    insert into public.makan_lists(owner,title,stops,is_public)
    values(me,trim(data->>'title'),data->'stops',coalesce((data->>'public')::boolean,false)) returning slug into result;
  when 'delete_list' then
    delete from public.makan_lists where slug=(data->>'slug')::uuid and owner=me returning slug into result;
  end case;
  return jsonb_build_object('id',result);
end $$;

create or replace function public.makan_edit_place(data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  me uuid := auth.uid();
  previous public.makan_places%rowtype;
  spot uuid := (data->>'place')::uuid;
begin
  if me is null then raise exception 'Sign in first' using errcode='42501'; end if;
  select * into previous from public.makan_places where id=spot for update;
  if not found then raise sqlstate 'PT404' using message='Food spot not found.'; end if;
  if previous.revision is distinct from (data->>'revision')::integer then
    raise sqlstate 'PT409' using message='This spot changed since you opened it. Reopen Edit to see the latest details.';
  end if;
  if not coalesce(private.take_rate(me::text||':edit_place',10,3600),false) then
    raise sqlstate 'PT429' using message='Hourly edit limit reached.';
  end if;

  update public.makan_places set
    name=trim(data->>'name'),
    address=trim(data->>'address'),
    tags=array(select jsonb_array_elements_text(data->'tags')),
    peak=nullif(trim(data->>'peak'),''),
    note=nullif(trim(data->>'note'),''), opening_hours=nullif(trim(data->>'opening_hours'),''),
    lat=(data->>'lat')::double precision,
    lng=(data->>'lng')::double precision,
    revision=previous.revision+1
  where id=spot;

  insert into private.makan_place_edits(place_id,revision,editor,previous_details)
  values(spot,previous.revision+1,me,to_jsonb(previous));
  return jsonb_build_object('id',spot);
end $$;
