create or replace function public.makan_auth_rate(secret text, scope text, identity text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select from private.settings where name='rate_secret' and value=encode(sha256(convert_to(secret,'UTF8')),'hex'))
    or identity !~ '^[0-9a-f]{64}$' then return false; end if;
  case scope
  when 'request_ip' then return coalesce(private.take_rate(scope||identity, 16, 900),false);
  when 'request_email' then return coalesce(private.take_rate(scope||identity, 6, 900),false);
  when 'verify_ip' then return coalesce(private.take_rate(scope||identity, 20, 900),false);
  when 'verify_email' then return coalesce(private.take_rate(scope||identity, 8, 900),false);
  else return false;
  end case;
end $$;
