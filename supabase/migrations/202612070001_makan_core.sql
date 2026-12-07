create schema if not exists private;
create extension if not exists postgis with schema extensions;
create table private.rate_buckets (
  bucket text not null, window_id bigint not null, hits integer not null,
  primary key(bucket, window_id)
);
create table private.settings (name text primary key, value text not null);
create function private.take_rate(bucket_key text, cap integer, period integer)
returns boolean language sql set search_path = '' as $$
  insert into private.rate_buckets as b values
    (bucket_key, floor(extract(epoch from now()) / period)::bigint * period, 1)
  on conflict (bucket, window_id) do update set hits = b.hits + 1 where b.hits < cap
  returning true
$$;
create function public.makan_auth_rate(secret text, scope text, identity text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select from private.settings where name='rate_secret' and value=encode(sha256(convert_to(secret,'UTF8')),'hex'))
    or identity !~ '^[0-9a-f]{64}$' then return false; end if;
  case scope
  when 'request_ip' then return coalesce(private.take_rate(scope||identity, 8, 900),false);
  when 'request_email' then return coalesce(private.take_rate(scope||identity, 3, 900),false);
  when 'verify_ip' then return coalesce(private.take_rate(scope||identity, 20, 900),false);
  when 'verify_email' then return coalesce(private.take_rate(scope||identity, 8, 900),false);
  else return false;
  end case;
end $$;
revoke all on function public.makan_auth_rate(text,text,text) from public;
grant execute on function public.makan_auth_rate(text,text,text) to anon, authenticated;

create table public.makan_profiles (
  uid uuid primary key references auth.users on delete cascade,
  handle text unique not null check(handle ~ '^[a-z0-9_]{3,24}$')
);
create table public.makan_places (
  id uuid primary key default gen_random_uuid(),
  name text not null check(length(name) between 2 and 100),
  address text not null check(length(address) between 3 and 240),
  lat double precision not null check(lat between -90 and 90),
  lng double precision not null check(lng between -180 and 180),
  venue text not null check(venue in ('Hawker Centre / Medan Selera','Kopitiam','Restaurant','Cafe','Roadside Stall')),
  tags text[] not null default '{}' check(tags <@ array['JAKIM Certified','Muslim-Owned','Pork-Free / Alcohol-Free','Vegetarian','Beef-Free','Vegan']),
  peak text check(length(peak)<=100),
  created_at timestamptz not null default now()
);
create index makan_places_geo on public.makan_places using gist ((extensions.st_setsrid(extensions.st_makepoint(lng,lat),4326)::extensions.geography));
create table public.makan_reports (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.makan_places on delete cascade,
  kind text not null check(kind in ('queue','closure')),
  detail text not null check(length(detail) between 1 and 180),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index makan_reports_expiry on public.makan_reports(expires_at);
create table public.makan_recommendations (
  id uuid primary key default gen_random_uuid(),
  sender uuid not null references public.makan_profiles(uid) on delete cascade,
  recipient uuid not null references public.makan_profiles(uid) on delete cascade,
  place_id uuid not null references public.makan_places on delete cascade,
  note text not null check(length(note)<=280),
  created_at timestamptz not null default now()
);
create index makan_recommendations_inbox on public.makan_recommendations(recipient,created_at desc);
create table public.makan_lists (
  slug uuid primary key default gen_random_uuid(),
  owner uuid not null references auth.users on delete cascade,
  title text not null check(length(title) between 1 and 100),
  stops jsonb not null check(jsonb_typeof(stops)='array' and jsonb_array_length(stops) between 1 and 4),
  is_public boolean not null default false,
  created_at timestamptz not null default now()
);
create index makan_lists_owner on public.makan_lists(owner,created_at desc);
alter table public.makan_profiles enable row level security;
alter table public.makan_places enable row level security;
alter table public.makan_reports enable row level security;
alter table public.makan_recommendations enable row level security;
alter table public.makan_lists enable row level security;
revoke all on public.makan_profiles,public.makan_places,public.makan_reports,public.makan_recommendations,public.makan_lists from anon,authenticated;
grant select on public.makan_places,public.makan_reports to anon,authenticated;
grant select on public.makan_recommendations,public.makan_lists to authenticated;
grant select(slug,title,stops,created_at) on public.makan_lists to anon;
grant select on public.makan_profiles to authenticated;
create policy places_read on public.makan_places for select using(true);
create policy active_report_read on public.makan_reports for select using(expires_at>now());
create policy profiles_read on public.makan_profiles for select to authenticated using((select auth.uid())=uid);
create policy inbox_read on public.makan_recommendations for select to authenticated using((select auth.uid()) in (sender,recipient));
create policy lists_read on public.makan_lists for select using(is_public or owner=(select auth.uid()));

create function public.makan_write(action text, data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid:=auth.uid();
  item jsonb;
  place uuid;
  target uuid;
  result uuid;
  wait_label text;
begin
  if me is null then raise exception 'Sign in first' using errcode='42501'; end if;
  if action not in ('profile','place','queue','closure','send','list','delete_list') then raise exception 'Unknown action'; end if;
  if not coalesce(private.take_rate(me::text||':'||action, case action when 'place' then 4 when 'closure' then 6 when 'profile' then 8 else 15 end,3600),false)
  then raise sqlstate 'PT429' using message='Hourly limit reached. Try again later.'; end if;
  case action
  when 'profile' then
    insert into public.makan_profiles(uid,handle) values(me,lower(data->>'handle'))
    on conflict(uid) do update set handle=excluded.handle;
  when 'place' then
    insert into public.makan_places(name,address,lat,lng,venue,tags,peak) values(
      trim(data->>'name'),trim(data->>'address'),(data->>'lat')::double precision,(data->>'lng')::double precision,
      data->>'venue',array(select jsonb_array_elements_text(data->'tags')),nullif(trim(data->>'peak'),'')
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
  when 'send' then
    select uid into target from public.makan_profiles where handle=lower(trim(leading '@' from data->>'handle'));
    if target is null or target=me then raise exception 'Choose another MakanMana member by handle'; end if;
    if not exists(select from public.makan_profiles where uid=me) then raise exception 'Set your handle first'; end if;
    insert into public.makan_recommendations(sender,recipient,place_id,note)
    values(me,target,(data->>'place')::uuid,coalesce(trim(data->>'note'),'')) returning id into result;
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
revoke all on function public.makan_write(text,jsonb) from public;
grant execute on function public.makan_write(text,jsonb) to authenticated;

create function public.makan_inbox()
returns table(id uuid, sender text, place_id uuid, note text, sent_at timestamptz)
language sql stable security definer set search_path='' as $$
  select r.id,p.handle,r.place_id,r.note,r.created_at from public.makan_recommendations r
  join public.makan_profiles p on p.uid=r.sender where r.recipient=(select auth.uid())
  order by r.created_at desc limit 100
$$;
revoke all on function public.makan_inbox() from public;
grant execute on function public.makan_inbox() to authenticated;
