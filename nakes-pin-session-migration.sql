-- SiGinjal: PIN Nakes satu kali per sesi login Supabase.
-- Jalankan SEKALI di Supabase SQL Editor setelah backup database.
-- Otorisasi tidak berakhir setelah 10 menit dan tetap berlaku setelah refresh.
-- Sesi login baru (session_id berbeda) wajib diverifikasi kembali.

alter table public.nakes_pin_grants
  add column if not exists session_id text not null default '';

create or replace function public.has_valid_nakes_pin()
returns boolean language sql stable security definer set search_path = public, auth
as $$
  select exists (
    select 1 from public.nakes_pin_grants g
    where g.user_id = auth.uid()
      and g.session_id = coalesce(auth.jwt()->>'session_id', '')
      and g.session_id <> ''
      and exists (
        select 1 from auth.sessions s
        where s.id::text = g.session_id and s.user_id = g.user_id
      )
      and g.expires_at > now()
  )
$$;

create or replace function public.verify_nakes_pin(p_pin text)
returns boolean language plpgsql security definer set search_path = public, auth, extensions
as $$
declare
  stored_hash text;
  user_role text;
  user_active boolean;
  current_session_id text := coalesce(auth.jwt()->>'session_id', '');
begin
  if auth.uid() is null or coalesce(p_pin, '') = '' or current_session_id = '' then return false; end if;
  select role, is_active into user_role, user_active from public.profiles where id = auth.uid();
  if user_role not in ('nakes','admin') or user_active is distinct from true then return false; end if;
  if not exists (select 1 from auth.sessions s where s.id::text = current_session_id and s.user_id = auth.uid()) then return false; end if;
  select pin_hash into stored_hash from public.nakes_access_credentials where user_id = auth.uid();
  if stored_hash is null or crypt(p_pin, stored_hash) <> stored_hash then return false; end if;
  insert into public.nakes_pin_grants(user_id, expires_at, verified_at, session_id)
  values (auth.uid(), 'infinity'::timestamptz, now(), current_session_id)
  on conflict (user_id) do update
    set expires_at = 'infinity'::timestamptz,
        verified_at = excluded.verified_at,
        session_id = excluded.session_id;
  return true;
end;
$$;
revoke all on function public.verify_nakes_pin(text) from public;
grant execute on function public.verify_nakes_pin(text) to authenticated;

create or replace function public.get_my_nakes_security_status()
returns jsonb language plpgsql stable security definer set search_path = public, auth
as $$
declare
  v_role text;
  v_active boolean;
  v_has_pin boolean;
  v_verified boolean := false;
  v_session_id text := coalesce(auth.jwt()->>'session_id', '');
begin
  if auth.uid() is null then
    return jsonb_build_object('pin_configured',false,'pin_verified',false,'pin_verified_until',null);
  end if;
  select role,is_active into v_role,v_active from public.profiles where id = auth.uid();
  if v_role not in ('nakes','admin') or v_active is distinct from true then
    return jsonb_build_object('pin_configured',false,'pin_verified',false,'pin_verified_until',null);
  end if;
  select exists(select 1 from public.nakes_access_credentials c where c.user_id=auth.uid()) into v_has_pin;
  select exists(
    select 1 from public.nakes_pin_grants g
    where g.user_id=auth.uid()
      and g.session_id=v_session_id
      and v_session_id <> ''
      and exists (select 1 from auth.sessions s where s.id::text=g.session_id and s.user_id=g.user_id)
      and g.expires_at>now()
  ) into v_verified;
  return jsonb_build_object('pin_configured',v_has_pin,'pin_verified',v_verified,'pin_verified_until',null);
end;
$$;
revoke all on function public.get_my_nakes_security_status() from public;
grant execute on function public.get_my_nakes_security_status() to authenticated;

-- Grant lama 10 menit tidak dipakai lagi karena tidak punya session_id.
-- Semua Nakes/Admin melakukan verifikasi sekali pada sesi login mereka yang aktif.
delete from public.nakes_pin_grants;
