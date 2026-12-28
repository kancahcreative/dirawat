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
    raise exception 'Verifikasi PIN sudah kedaluwarsa. Verifikasi PIN Nakes lalu coba simpan kembali.' using errcode = '42501';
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
