-- SiGinjal | Migrasi asesmen holistik dan dukungan multi-kondisi
-- Jalankan satu kali di Supabase SQL Editor setelah backup database.
-- Tidak menghapus atau mengubah catatan ginjal lama.

alter table public.profiles
  add column if not exists primary_condition text not null default 'Belum ditentukan',
  add column if not exists comorbid_conditions text[] not null default '{}'::text[];

alter table public.patient_invitations
  add column if not exists primary_condition text not null default 'Belum ditentukan',
  add column if not exists comorbid_conditions text[] not null default '{}'::text[];

alter table public.daily_entries
  add column if not exists holistic_assessment jsonb not null default '{}'::jsonb,
  add column if not exists condition_data jsonb not null default '{}'::jsonb,
  add column if not exists red_flag_note text not null default '';

create or replace function public.update_patient_conditions_from_workspace(
  p_patient_id uuid,
  p_primary_condition text,
  p_comorbid_conditions text[] default '{}'::text[]
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_profile public.profiles%rowtype;
  v_comorbid text[];
begin
  if auth.uid() is null then
    raise exception 'Sesi autentikasi tidak ditemukan.' using errcode = '28000';
  end if;
  if not (public.is_app_admin() or public.is_app_nakes()) then
    raise exception 'Hanya Nakes atau Admin aktif yang dapat mengubah diagnosis pasien.' using errcode = '42501';
  end if;
  if not public.has_valid_nakes_pin() then
    raise exception 'Verifikasi PIN diperlukan untuk sesi login ini.' using errcode = '42501';
  end if;
  v_comorbid := coalesce(p_comorbid_conditions, '{}'::text[]);
  if cardinality(v_comorbid) > 20 then
    raise exception 'Maksimal 20 kondisi penyerta.' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_comorbid) as c(value) where length(trim(c.value)) > 180) then
    raise exception 'Setiap kondisi penyerta maksimal 180 karakter.' using errcode = '22023';
  end if;
  update public.profiles
  set primary_condition = coalesce(nullif(trim(coalesce(p_primary_condition, '')), ''), 'Belum ditentukan'),
      comorbid_conditions = coalesce((select array_agg(distinct trim(c.value)) from unnest(v_comorbid) as c(value) where trim(c.value) <> ''), '{}'::text[]),
      updated_at = now()
  where id = p_patient_id and role = 'patient'
  returning * into v_profile;
  if not found then
    raise exception 'Pasien tidak ditemukan atau akun bukan berperan sebagai pasien.' using errcode = 'P0002';
  end if;
  return jsonb_build_object('id', v_profile.id, 'primary_condition', v_profile.primary_condition,
    'comorbid_conditions', v_profile.comorbid_conditions, 'updated_at', v_profile.updated_at);
end;
$$;
revoke all on function public.update_patient_conditions_from_workspace(uuid,text,text[]) from public;
revoke all on function public.update_patient_conditions_from_workspace(uuid,text,text[]) from anon;
grant execute on function public.update_patient_conditions_from_workspace(uuid,text,text[]) to authenticated;


-- Keep patient sign-up and one-time invitation registration in sync with the new fields.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public, auth
as $$
declare
  invitation public.patient_invitations%rowtype;
  invitation_id uuid;
  metadata_comorbid text[];
begin
  if coalesce(new.raw_user_meta_data->>'patient_invite_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    invitation_id := (new.raw_user_meta_data->>'patient_invite_id')::uuid;
  end if;
  if invitation_id is not null then
    select * into invitation
    from public.patient_invitations
    where id = invitation_id and status = 'pending' and lower(email) = lower(new.email)
    for update;
  end if;
  select coalesce(array_agg(c.value), '{}'::text[]) into metadata_comorbid
  from jsonb_array_elements_text(
    case when jsonb_typeof(new.raw_user_meta_data->'comorbid_conditions') = 'array'
      then new.raw_user_meta_data->'comorbid_conditions' else '[]'::jsonb end
  ) as c(value);
  insert into public.profiles(
    id, full_name, email, age, gender, medical_record_number, care_status,
    primary_condition, comorbid_conditions, role
  ) values (
    new.id,
    coalesce(invitation.full_name, nullif(new.raw_user_meta_data->>'full_name',''), 'Pengguna'),
    new.email,
    case when invitation.id is not null then invitation.age
      when coalesce(new.raw_user_meta_data->>'age','') ~ '^[0-9]+$' then (new.raw_user_meta_data->>'age')::integer else null end,
    coalesce(invitation.gender, nullif(new.raw_user_meta_data->>'gender','')),
    coalesce(invitation.medical_record_number, nullif(new.raw_user_meta_data->>'medical_record_number','')),
    coalesce(invitation.care_status, nullif(new.raw_user_meta_data->>'care_status',''), 'Belum ditentukan'),
    coalesce(invitation.primary_condition, nullif(new.raw_user_meta_data->>'primary_condition',''), 'Belum ditentukan'),
    case when invitation.id is not null then coalesce(invitation.comorbid_conditions, '{}'::text[]) else metadata_comorbid end,
    'patient'
  ) on conflict (id) do update set
    email = excluded.email,
    primary_condition = excluded.primary_condition,
    comorbid_conditions = excluded.comorbid_conditions;
  if invitation.id is not null then
    update public.patient_invitations set status='accepted', accepted_at=now() where id=invitation.id;
  end if;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created_renal_friendly on auth.users;
drop trigger if exists on_auth_user_created_si_ginjal on auth.users;
create trigger on_auth_user_created_si_ginjal after insert on auth.users
for each row execute procedure public.handle_new_user();
