-- SiGinjal hotfix: save patient profile from Nakes/Admin workspace without a direct client UPDATE.
-- Run once in Supabase SQL Editor. This function only updates patient profile fields and
-- requires an active staff role plus a valid server-side PIN grant.
create or replace function public.update_patient_profile_from_workspace(
  p_patient_id uuid,
  p_full_name text,
  p_age integer,
  p_gender text,
  p_medical_record_number text,
  p_care_status text,
  p_dry_weight_kg numeric,
  p_fluid_limit_ml integer,
  p_address text
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_profile public.profiles%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Sesi autentikasi tidak ditemukan.' using errcode = '28000';
  end if;

  if not (public.is_app_admin() or public.is_app_nakes()) then
    raise exception 'Hanya akun Nakes atau Admin aktif yang dapat mengubah profil pasien.' using errcode = '42501';
  end if;

  if not public.has_valid_nakes_pin() then
    raise exception 'Verifikasi PIN diperlukan untuk sesi login ini. Verifikasi PIN Nakes lalu coba simpan kembali.' using errcode = '42501';
  end if;

  if nullif(trim(coalesce(p_full_name, '')), '') is null then
    raise exception 'Nama lengkap pasien wajib diisi.' using errcode = '22023';
  end if;
  if p_age is not null and (p_age < 0 or p_age > 120) then
    raise exception 'Usia harus berada pada rentang 0 sampai 120 tahun.' using errcode = '22023';
  end if;
  if p_dry_weight_kg is not null and p_dry_weight_kg < 0 then
    raise exception 'Berat kering tidak boleh bernilai negatif.' using errcode = '22023';
  end if;
  if p_fluid_limit_ml is not null and p_fluid_limit_ml < 0 then
    raise exception 'Batas cairan tidak boleh bernilai negatif.' using errcode = '22023';
  end if;

  update public.profiles
  set full_name = trim(p_full_name),
      age = p_age,
      gender = nullif(trim(coalesce(p_gender, '')), ''),
      medical_record_number = nullif(trim(coalesce(p_medical_record_number, '')), ''),
      care_status = coalesce(nullif(trim(coalesce(p_care_status, '')), ''), 'Belum ditentukan'),
      dry_weight_kg = p_dry_weight_kg,
      fluid_limit_ml = p_fluid_limit_ml,
      address = nullif(trim(coalesce(p_address, '')), ''),
      updated_at = now()
  where id = p_patient_id and role = 'patient'
  returning * into v_profile;

  if not found then
    raise exception 'Pasien tidak ditemukan atau akun bukan berperan sebagai pasien.' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'id', v_profile.id,
    'full_name', v_profile.full_name,
    'age', v_profile.age,
    'gender', v_profile.gender,
    'medical_record_number', v_profile.medical_record_number,
    'care_status', v_profile.care_status,
    'dry_weight_kg', v_profile.dry_weight_kg,
    'fluid_limit_ml', v_profile.fluid_limit_ml,
    'address', v_profile.address,
    'updated_at', v_profile.updated_at
  );
end;
$$;

revoke all on function public.update_patient_profile_from_workspace(uuid,text,integer,text,text,text,numeric,integer,text) from public;
revoke all on function public.update_patient_profile_from_workspace(uuid,text,integer,text,text,text,numeric,integer,text) from anon;
grant execute on function public.update_patient_profile_from_workspace(uuid,text,integer,text,text,text,numeric,integer,text) to authenticated;


-- Self-service profile editing for authenticated patient and Nakes accounts.
-- Only personal identity fields are editable here; role, email, MRN and clinical settings remain protected.
create or replace function public.update_my_profile(
  p_full_name text,
  p_age integer default null,
  p_gender text default null,
  p_address text default null
) returns jsonb
language plpgsql security definer
set search_path = public, auth
as $$
declare v_profile public.profiles%rowtype;
begin
  if auth.uid() is null then raise exception 'Sesi autentikasi tidak ditemukan.' using errcode='28000'; end if;
  if nullif(trim(coalesce(p_full_name,'')),'') is null then raise exception 'Nama lengkap wajib diisi.' using errcode='22023'; end if;
  if p_age is not null and (p_age<0 or p_age>120) then raise exception 'Usia harus 0–120 tahun.' using errcode='22023'; end if;
  update public.profiles
     set full_name=trim(p_full_name),
         age=case when role='patient' then p_age else age end,
         gender=case when role='patient' then nullif(trim(coalesce(p_gender,'')),'') else gender end,
         address=nullif(trim(coalesce(p_address,'')),''),
         updated_at=now()
   where id=auth.uid() and is_active=true and role in ('patient','nakes','admin')
   returning * into v_profile;
  if not found then raise exception 'Profil aktif tidak ditemukan atau role tidak diizinkan.' using errcode='42501'; end if;
  return jsonb_build_object('id',v_profile.id,'full_name',v_profile.full_name,'age',v_profile.age,'gender',v_profile.gender,'address',v_profile.address,'role',v_profile.role,'updated_at',v_profile.updated_at);
end; $$;
revoke all on function public.update_my_profile(text,integer,text,text) from public, anon;
grant execute on function public.update_my_profile(text,integer,text,text) to authenticated;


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
