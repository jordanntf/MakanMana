alter table public.makan_places add column revision integer not null default 0;

create table private.makan_place_edits (
  place_id uuid not null references public.makan_places(id) on delete cascade,
  revision integer not null,
  editor uuid references auth.users(id) on delete set null,
  previous_details jsonb not null,
  edited_at timestamptz not null default now(),
  primary key (place_id,revision)
);

create function public.makan_edit_place(data jsonb)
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
    note=nullif(trim(data->>'note'),''),
    lat=(data->>'lat')::double precision,
    lng=(data->>'lng')::double precision,
    revision=previous.revision+1
  where id=spot;

  insert into private.makan_place_edits(place_id,revision,editor,previous_details)
  values(spot,previous.revision+1,me,to_jsonb(previous));
  return jsonb_build_object('id',spot);
end $$;

revoke all on function public.makan_edit_place(jsonb) from public;
grant execute on function public.makan_edit_place(jsonb) to authenticated;
