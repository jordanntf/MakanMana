create function private.valid_food_spot_tags(tags text[])
returns boolean language sql immutable set search_path='' as $$
  select cardinality(tags)<=20 and not exists (
    select from unnest(tags) as tag
    where tag is null or length(tag) not between 1 and 48
      or tag<>trim(tag) or tag ~ '[[:cntrl:]]'
  ) and cardinality(tags)=(select count(distinct lower(tag)) from unnest(tags) as tag)
$$;

alter table public.makan_places drop constraint makan_places_tags_check;

update public.makan_places
set tags=array_replace(tags,'JAKIM Certified','Halal Certified'),revision=revision+1
where 'JAKIM Certified'=any(tags);

alter table public.makan_places add constraint makan_places_tags_check
  check (private.valid_food_spot_tags(tags));
