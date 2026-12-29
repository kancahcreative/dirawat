-- SiGinjal | Supabase schema
-- Jalankan di Supabase Dashboard > SQL Editor sebagai project owner.
-- Aturan ini mengasumsikan akun nakes diberi role dan assignment oleh administrator.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default 'Pengguna',
  email text,
  is_active boolean not null default true,
  age integer check (age is null or (age >= 0 and age <= 120)),
  gender text,
  medical_record_number text,
  care_status text not null default 'Belum ditentukan',
  primary_condition text not null default 'Belum ditentukan',
  comorbid_conditions text[] not null default '{}'::text[],
  dry_weight_kg numeric(6,2),
  fluid_limit_ml integer,
  address text,
  role text not null default 'patient' check (role in ('patient','family','nakes','admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles add column if not exists email text;
alter table public.profiles add column if not exists is_active boolean not null default true;
alter table public.profiles add column if not exists primary_condition text not null default 'Belum ditentukan';
alter table public.profiles add column if not exists comorbid_conditions text[] not null default '{}'::text[];
update public.profiles p set email = u.email from auth.users u where u.id = p.id and p.email is distinct from u.email;

create unique index if not exists profiles_medical_record_number_unique
  on public.profiles(medical_record_number)
  where medical_record_number is not null and medical_record_number <> '';

-- Undangan pendaftaran pasien. Akun Auth tetap dibuat melalui alur sign-up Supabase.
create table if not exists public.patient_invitations (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  full_name text not null,
  age integer check (age is null or (age >= 0 and age <= 120)),
  gender text,
  medical_record_number text,
  care_status text not null default 'Belum ditentukan',
  primary_condition text not null default 'Belum ditentukan',
  comorbid_conditions text[] not null default '{}'::text[],
  status text not null default 'pending' check (status in ('pending','accepted','cancelled')),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz
);
alter table public.patient_invitations add column if not exists primary_condition text not null default 'Belum ditentukan';
alter table public.patient_invitations add column if not exists comorbid_conditions text[] not null default '{}'::text[];
create unique index if not exists patient_invitations_pending_email_unique
  on public.patient_invitations(lower(email)) where status = 'pending';

create table if not exists public.patient_care_team (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.profiles(id) on delete cascade,
  professional_id uuid not null references public.profiles(id) on delete cascade,
  active boolean not null default true,
  assigned_at timestamptz not null default now(),
  unique(patient_id, professional_id)
);

create table if not exists public.patient_links (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.profiles(id) on delete cascade,
  viewer_id uuid not null references public.profiles(id) on delete cascade,
  relationship text not null default 'Keluarga',
  status text not null default 'pending' check (status in ('pending','active','revoked')),
  created_at timestamptz not null default now(),
  unique(patient_id, viewer_id)
);

create table if not exists public.daily_entries (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.profiles(id) on delete cascade,
  entry_date date not null,
  scores jsonb not null default '{}'::jsonb,
  flags text[] not null default '{}'::text[],
  checks text[] not null default '{}'::text[],
  dialysis_status text,
  swelling_level text,
  weight_kg numeric(6,2),
  fluid_ml integer,
  sleep_hours numeric(4,1),
  complaint text not null default '',
  holistic_assessment jsonb not null default '{}'::jsonb,
  condition_data jsonb not null default '{}'::jsonb,
  red_flag_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(patient_id, entry_date)
);

alter table public.daily_entries add column if not exists holistic_assessment jsonb not null default '{}'::jsonb;
alter table public.daily_entries add column if not exists condition_data jsonb not null default '{}'::jsonb;
alter table public.daily_entries add column if not exists red_flag_note text not null default '';

create table if not exists public.visit_records (
  id text primary key default gen_random_uuid()::text,
  patient_id uuid not null references public.profiles(id) on delete cascade,
  visit_type text not null,
  visit_date date not null,
  visit_time time,
  status text not null default 'Terjadwal' check (status in ('Terjadwal','Selesai','Dibatalkan')),
  location text not null default '',
  nakes_name text not null default '',
  preparation jsonb not null default '{"done":0,"total":4}'::jsonb,
  note text not null default '',
  vitals jsonb not null default '{}'::jsonb,
  result text not null default '',
  followup text not null default '',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.patient_support_notes (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.profiles(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  section_key text not null check (section_key in ('pendampingan','spiritual','dialisis','akhir')),
  body text not null check (length(trim(body)) > 0 and length(body) <= 5000),
  created_at timestamptz not null default now()
);

create table if not exists public.communication_cards (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.profiles(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete cascade,
  patient_name text not null default '',
  card_date date not null default current_date,
  main_concern text not null default '',
  questions text not null default '',
  support_needed text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.nakes_access_credentials (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  pin_hash text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.nakes_pin_grants (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  expires_at timestamptz not null,
  verified_at timestamptz not null default now(),
  session_id text not null default ''
);

-- PIN grant terikat pada satu sesi Supabase Auth, bukan TTL 10 menit.
-- ALTER menjaga kompatibilitas ketika schema dijalankan pada project lama.
alter table public.nakes_pin_grants
  add column if not exists session_id text not null default '';

create index if not exists patient_care_team_professional_idx on public.patient_care_team(professional_id, active);
-- Aturan penugasan 1:1: setiap pasien maksimal memiliki satu nakes aktif,
-- dan setiap nakes maksimal menangani satu pasien aktif.
-- Jika migrasi dijalankan pada database lama, rapikan duplikasi aktif terlebih dahulu.
create unique index if not exists patient_care_team_one_active_nakes_per_patient
  on public.patient_care_team(patient_id) where active = true;
create unique index if not exists patient_care_team_one_active_patient_per_nakes
  on public.patient_care_team(professional_id) where active = true;
create index if not exists patient_links_viewer_idx on public.patient_links(viewer_id, status);
create index if not exists daily_entries_patient_date_idx on public.daily_entries(patient_id, entry_date desc);
create index if not exists visit_records_patient_date_idx on public.visit_records(patient_id, visit_date);
create index if not exists patient_support_notes_patient_date_idx on public.patient_support_notes(patient_id, created_at desc);
create index if not exists communication_cards_patient_date_idx on public.communication_cards(patient_id, card_date desc);

create or replace function public.is_app_admin()
returns boolean language sql stable security definer set search_path = public, auth
as $$ select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin' and p.is_active = true) $$;

create or replace function public.is_assigned_nakes(target_patient uuid)
returns boolean language sql stable security definer set search_path = public, auth
as $$ select exists (select 1 from public.patient_care_team t join public.profiles professional on professional.id = t.professional_id where t.patient_id = target_patient and t.professional_id = auth.uid() and t.active = true and professional.role = 'nakes' and professional.is_active = true) $$;

create or replace function public.is_linked_viewer(target_patient uuid)
returns boolean language sql stable security definer set search_path = public, auth
as $$ select exists (select 1 from public.patient_links l join public.profiles viewer on viewer.id = l.viewer_id where l.patient_id = target_patient and l.viewer_id = auth.uid() and l.status = 'active' and viewer.role = 'family' and viewer.is_active = true) $$;

create or replace function public.can_view_patient(target_patient uuid)
returns boolean language sql stable security definer set search_path = public, auth
as $$
  select public.is_app_admin()
    or (
      exists (select 1 from public.profiles target where target.id = target_patient and target.is_active = true)
      and exists (select 1 from public.profiles viewer where viewer.id = auth.uid() and viewer.is_active = true)
      and (target_patient = auth.uid() or public.is_assigned_nakes(target_patient) or public.is_linked_viewer(target_patient))
    )
$$;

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
    where id = invitation_id
      and status = 'pending'
      and lower(email) = lower(new.email)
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
  )
  values (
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
  ) on conflict (id) do update set email = excluded.email;

  if invitation.id is not null then
    update public.patient_invitations
    set status = 'accepted', accepted_at = now()
    where id = invitation.id;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_renal_friendly on auth.users;
drop trigger if exists on_auth_user_created_si_ginjal on auth.users;
create trigger on_auth_user_created_si_ginjal
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

create or replace function public.get_patient_invitation(p_invitation_id uuid)
returns jsonb language sql stable security definer set search_path = public
as $$
  -- The public invite lookup returns only the identity needed to display the invitation.
  -- Clinical/profile fields are copied server-side by handle_new_user() after matching email + token.
  select jsonb_build_object(
    'email', i.email,
    'full_name', i.full_name
  )
  from public.patient_invitations i
  where i.id = p_invitation_id and i.status = 'pending';
$$;
revoke all on function public.get_patient_invitation(uuid) from public;
grant execute on function public.get_patient_invitation(uuid) to anon, authenticated;

create or replace function public.prevent_client_role_change()
returns trigger language plpgsql set search_path = public, auth
as $$
begin
  if auth.uid() is not null and (
    new.role is distinct from old.role
    or new.is_active is distinct from old.is_active
    or new.email is distinct from old.email
  ) and not public.is_app_admin() then
    raise exception 'Role, account status, and account email can only be changed by an administrator';
  end if;
  new.updated_at = now();
  return new;
end;
$$;
drop trigger if exists profiles_guard_role on public.profiles;
create trigger profiles_guard_role before update on public.profiles
  for each row execute procedure public.prevent_client_role_change();

alter table public.profiles enable row level security;
alter table public.patient_care_team enable row level security;
alter table public.patient_links enable row level security;
alter table public.daily_entries enable row level security;
alter table public.visit_records enable row level security;
alter table public.patient_support_notes enable row level security;
alter table public.communication_cards enable row level security;
-- PIN hash dan grant hanya dapat dibaca/ditulis oleh fungsi SECURITY DEFINER.
alter table public.nakes_access_credentials enable row level security;
alter table public.nakes_pin_grants enable row level security;
alter table public.patient_invitations enable row level security;

drop policy if exists patient_invitations_admin_all on public.patient_invitations;
create policy patient_invitations_admin_all on public.patient_invitations for all to authenticated
  using (public.is_app_admin()) with check (public.is_app_admin());

drop policy if exists profiles_select_scoped on public.profiles;
create policy profiles_select_scoped on public.profiles for select to authenticated
  using (public.is_app_admin() or id = auth.uid() or (is_active = true and (public.is_assigned_nakes(id) or public.is_linked_viewer(id))));
drop policy if exists profiles_update_scoped on public.profiles;
create policy profiles_update_scoped on public.profiles for update to authenticated
  using (public.is_app_admin() or (is_active = true and (id = auth.uid() or public.is_assigned_nakes(id))))
  with check (public.is_app_admin() or (is_active = true and (id = auth.uid() or public.is_assigned_nakes(id))));

-- Penugasan nakes/keluarga hanya dapat dibuat atau diubah oleh admin melalui dashboard/backend tepercaya.
drop policy if exists care_team_select_scoped on public.patient_care_team;
create policy care_team_select_scoped on public.patient_care_team for select to authenticated
  using (professional_id = auth.uid() or patient_id = auth.uid() or public.is_app_admin());
drop policy if exists care_team_admin_insert on public.patient_care_team;
create policy care_team_admin_insert on public.patient_care_team for insert to authenticated with check (public.is_app_admin());
drop policy if exists care_team_admin_update on public.patient_care_team;
create policy care_team_admin_update on public.patient_care_team for update to authenticated using (public.is_app_admin()) with check (public.is_app_admin());
drop policy if exists care_team_admin_delete on public.patient_care_team;
create policy care_team_admin_delete on public.patient_care_team for delete to authenticated using (public.is_app_admin());

drop policy if exists patient_links_select_scoped on public.patient_links;
create policy patient_links_select_scoped on public.patient_links for select to authenticated
  using (viewer_id = auth.uid() or patient_id = auth.uid() or public.is_app_admin());
drop policy if exists patient_links_admin_insert on public.patient_links;
create policy patient_links_admin_insert on public.patient_links for insert to authenticated with check (public.is_app_admin());
drop policy if exists patient_links_admin_update on public.patient_links;
create policy patient_links_admin_update on public.patient_links for update to authenticated using (public.is_app_admin()) with check (public.is_app_admin());
drop policy if exists patient_links_admin_delete on public.patient_links;
create policy patient_links_admin_delete on public.patient_links for delete to authenticated using (public.is_app_admin());

drop policy if exists daily_entries_select_scoped on public.daily_entries;
create policy daily_entries_select_scoped on public.daily_entries for select to authenticated using (public.can_view_patient(patient_id));
drop policy if exists daily_entries_insert_owner on public.daily_entries;
create policy daily_entries_insert_owner on public.daily_entries for insert to authenticated with check (public.is_app_admin() or (patient_id = auth.uid() and public.can_view_patient(patient_id)));
drop policy if exists daily_entries_update_owner on public.daily_entries;
create policy daily_entries_update_owner on public.daily_entries for update to authenticated using (public.is_app_admin() or (patient_id = auth.uid() and public.can_view_patient(patient_id))) with check (public.is_app_admin() or (patient_id = auth.uid() and public.can_view_patient(patient_id)));
drop policy if exists daily_entries_delete_owner on public.daily_entries;
create policy daily_entries_delete_owner on public.daily_entries for delete to authenticated using (public.is_app_admin() or (patient_id = auth.uid() and public.can_view_patient(patient_id)));

drop policy if exists support_notes_select_scoped on public.patient_support_notes;
create policy support_notes_select_scoped on public.patient_support_notes for select to authenticated
  using (public.can_view_patient(patient_id));
drop policy if exists support_notes_insert_linked on public.patient_support_notes;
create policy support_notes_insert_linked on public.patient_support_notes for insert to authenticated
  with check (author_id = auth.uid() and public.can_view_patient(patient_id) and (patient_id = auth.uid() or public.is_assigned_nakes(patient_id) or public.is_linked_viewer(patient_id) or public.is_app_admin()));
drop policy if exists support_notes_admin_update on public.patient_support_notes;
create policy support_notes_admin_update on public.patient_support_notes for update to authenticated
  using (public.is_app_admin()) with check (public.is_app_admin());
drop policy if exists support_notes_delete_own on public.patient_support_notes;
create policy support_notes_delete_own on public.patient_support_notes for delete to authenticated
  using (public.is_app_admin() or (author_id = auth.uid() and public.can_view_patient(patient_id)));

drop policy if exists communication_cards_select_scoped on public.communication_cards;
create policy communication_cards_select_scoped on public.communication_cards for select to authenticated
  using (public.can_view_patient(patient_id));
drop policy if exists communication_cards_insert_linked on public.communication_cards;
create policy communication_cards_insert_linked on public.communication_cards for insert to authenticated
  with check (created_by = auth.uid() and public.can_view_patient(patient_id) and (patient_id = auth.uid() or public.is_assigned_nakes(patient_id) or public.is_linked_viewer(patient_id) or public.is_app_admin()));
drop policy if exists communication_cards_admin_update on public.communication_cards;
create policy communication_cards_admin_update on public.communication_cards for update to authenticated
  using (public.is_app_admin()) with check (public.is_app_admin());
drop policy if exists communication_cards_delete_own on public.communication_cards;
create policy communication_cards_delete_own on public.communication_cards for delete to authenticated
  using (public.is_app_admin() or (created_by = auth.uid() and public.can_view_patient(patient_id)));

drop policy if exists visits_select_scoped on public.visit_records;
create policy visits_select_scoped on public.visit_records for select to authenticated using (public.can_view_patient(patient_id));
drop policy if exists visits_insert_nakes on public.visit_records;
create policy visits_insert_nakes on public.visit_records for insert to authenticated with check (public.has_valid_nakes_pin() and public.can_view_patient(patient_id) and (public.is_assigned_nakes(patient_id) or public.is_app_admin()));
drop policy if exists visits_update_nakes on public.visit_records;
create policy visits_update_nakes on public.visit_records for update to authenticated using (public.has_valid_nakes_pin() and public.can_view_patient(patient_id) and (public.is_assigned_nakes(patient_id) or public.is_app_admin())) with check (public.has_valid_nakes_pin() and public.can_view_patient(patient_id) and (public.is_assigned_nakes(patient_id) or public.is_app_admin()));
drop policy if exists visits_delete_nakes on public.visit_records;
create policy visits_delete_nakes on public.visit_records for delete to authenticated using (public.has_valid_nakes_pin() and public.can_view_patient(patient_id) and (public.is_assigned_nakes(patient_id) or public.is_app_admin()));

-- Optional: allow the project API role to use these tables; RLS policies still gate every row.
grant usage on schema public to anon, authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.patient_invitations to authenticated;
grant select, insert, update, delete on public.patient_care_team to authenticated;
grant select, insert, update, delete on public.patient_links to authenticated;
grant select, insert, update, delete on public.daily_entries to authenticated;
grant select, insert, update, delete on public.visit_records to authenticated;
grant select, insert, update, delete on public.patient_support_notes to authenticated;
grant select, insert, update, delete on public.communication_cards to authenticated;


-- ============================================================
-- PUSAT PERAWAT: akses lintas pasien untuk seluruh akun nakes.
-- Perawat dapat membaca seluruh profil pasien dan semua rekam input.
-- Perubahan data klinis/relasi memerlukan grant PIN aktif.
-- Role, status akun, dan email Auth tetap hanya dapat diubah admin.
-- ============================================================

create or replace function public.is_app_nakes()
returns boolean language sql stable security definer set search_path = public, auth
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'nakes' and p.is_active = true
  )
$$;

create or replace function public.can_view_patient(target_patient uuid)
returns boolean language sql stable security definer set search_path = public, auth
as $$
  select public.is_app_admin()
    or (
      public.is_app_nakes()
      and exists (select 1 from public.profiles target where target.id = target_patient and target.role = 'patient')
    )
    or (
      exists (select 1 from public.profiles target where target.id = target_patient and target.is_active = true)
      and exists (select 1 from public.profiles viewer where viewer.id = auth.uid() and viewer.is_active = true)
      and (target_patient = auth.uid() or public.is_assigned_nakes(target_patient) or public.is_linked_viewer(target_patient))
    )
$$;

-- Nakes dapat melihat semua profil pasien, profil sesama nakes, dan akun keluarga.
-- Profil admin, credential PIN, serta hash password tidak pernah diekspos.
drop policy if exists profiles_select_scoped on public.profiles;
create policy profiles_select_scoped on public.profiles for select to authenticated
  using (
    public.is_app_admin()
    or id = auth.uid()
    or (public.is_app_nakes() and role in ('patient','nakes','family'))
    or (is_active = true and (public.is_assigned_nakes(id) or public.is_linked_viewer(id)))
  );

drop policy if exists profiles_update_scoped on public.profiles;
create policy profiles_update_scoped on public.profiles for update to authenticated
  using (
    public.is_app_admin()
    or (public.is_app_nakes() and public.has_valid_nakes_pin() and role = 'patient')
    or (not public.is_app_nakes() and is_active = true and (id = auth.uid() or public.is_assigned_nakes(id)))
  )
  with check (
    public.is_app_admin()
    or (public.is_app_nakes() and public.has_valid_nakes_pin() and role = 'patient')
    or (not public.is_app_nakes() and is_active = true and (id = auth.uid() or public.is_assigned_nakes(id)))
  );

-- Pengelolaan penugasan dan relasi keluarga dapat dilakukan admin atau nakes.
drop policy if exists care_team_select_scoped on public.patient_care_team;
create policy care_team_select_scoped on public.patient_care_team for select to authenticated
  using (professional_id = auth.uid() or patient_id = auth.uid() or public.is_app_admin() or public.is_app_nakes());
drop policy if exists care_team_admin_insert on public.patient_care_team;
create policy care_team_admin_insert on public.patient_care_team for insert to authenticated
  with check ((public.is_app_admin() or (public.is_app_nakes() and public.has_valid_nakes_pin()))
    and exists (select 1 from public.profiles p where p.id = patient_id and p.role = 'patient')
    and exists (select 1 from public.profiles n where n.id = professional_id and n.role = 'nakes' and n.is_active = true));
drop policy if exists care_team_admin_update on public.patient_care_team;
create policy care_team_admin_update on public.patient_care_team for update to authenticated
  using (public.is_app_admin() or (public.is_app_nakes() and public.has_valid_nakes_pin()))
  with check ((public.is_app_admin() or (public.is_app_nakes() and public.has_valid_nakes_pin()))
    and exists (select 1 from public.profiles p where p.id = patient_id and p.role = 'patient')
    and exists (select 1 from public.profiles n where n.id = professional_id and n.role = 'nakes' and n.is_active = true));
drop policy if exists care_team_admin_delete on public.patient_care_team;
create policy care_team_admin_delete on public.patient_care_team for delete to authenticated
  using (public.is_app_admin() or (public.is_app_nakes() and public.has_valid_nakes_pin()));

drop policy if exists patient_links_select_scoped on public.patient_links;
create policy patient_links_select_scoped on public.patient_links for select to authenticated
  using (viewer_id = auth.uid() or patient_id = auth.uid() or public.is_app_admin() or public.is_app_nakes());
drop policy if exists patient_links_admin_insert on public.patient_links;
create policy patient_links_admin_insert on public.patient_links for insert to authenticated
  with check ((public.is_app_admin() or (public.is_app_nakes() and public.has_valid_nakes_pin()))
    and exists (select 1 from public.profiles p where p.id = patient_id and p.role = 'patient')
    and exists (select 1 from public.profiles f where f.id = viewer_id and f.role = 'family'));
drop policy if exists patient_links_admin_update on public.patient_links;
create policy patient_links_admin_update on public.patient_links for update to authenticated
  using (public.is_app_admin() or (public.is_app_nakes() and public.has_valid_nakes_pin()))
  with check ((public.is_app_admin() or (public.is_app_nakes() and public.has_valid_nakes_pin()))
    and exists (select 1 from public.profiles p where p.id = patient_id and p.role = 'patient')
    and exists (select 1 from public.profiles f where f.id = viewer_id and f.role = 'family'));
drop policy if exists patient_links_admin_delete on public.patient_links;
create policy patient_links_admin_delete on public.patient_links for delete to authenticated
  using (public.is_app_admin() or (public.is_app_nakes() and public.has_valid_nakes_pin()));

-- Undangan: nakes boleh menambah/melihat/membatalkan undangan pasien.
drop policy if exists patient_invitations_admin_all on public.patient_invitations;
create policy patient_invitations_admin_all on public.patient_invitations for all to authenticated
  using (public.is_app_admin() or public.is_app_nakes())
  with check (public.is_app_admin() or public.is_app_nakes());

-- Catatan harian pasien: nakes dapat membaca semua dan mengelola dengan PIN aktif.
drop policy if exists daily_entries_select_scoped on public.daily_entries;
create policy daily_entries_select_scoped on public.daily_entries for select to authenticated
  using (public.can_view_patient(patient_id));
drop policy if exists daily_entries_insert_owner on public.daily_entries;
create policy daily_entries_insert_owner on public.daily_entries for insert to authenticated
  with check (
    public.is_app_admin()
    or (public.is_app_nakes() and public.has_valid_nakes_pin() and public.can_view_patient(patient_id))
    or (patient_id = auth.uid() and public.can_view_patient(patient_id))
  );
drop policy if exists daily_entries_update_owner on public.daily_entries;
create policy daily_entries_update_owner on public.daily_entries for update to authenticated
  using (
    public.is_app_admin()
    or (public.is_app_nakes() and public.has_valid_nakes_pin() and public.can_view_patient(patient_id))
    or (patient_id = auth.uid() and public.can_view_patient(patient_id))
  )
  with check (
    public.is_app_admin()
    or (public.is_app_nakes() and public.has_valid_nakes_pin() and public.can_view_patient(patient_id))
    or (patient_id = auth.uid() and public.can_view_patient(patient_id))
  );
drop policy if exists daily_entries_delete_owner on public.daily_entries;
create policy daily_entries_delete_owner on public.daily_entries for delete to authenticated
  using (
    public.is_app_admin()
    or (public.is_app_nakes() and public.has_valid_nakes_pin() and public.can_view_patient(patient_id))
    or (patient_id = auth.uid() and public.can_view_patient(patient_id))
  );

-- Catatan pendampingan dan kartu komunikasi.
drop policy if exists support_notes_select_scoped on public.patient_support_notes;
create policy support_notes_select_scoped on public.patient_support_notes for select to authenticated
  using (public.can_view_patient(patient_id));
drop policy if exists support_notes_insert_linked on public.patient_support_notes;
create policy support_notes_insert_linked on public.patient_support_notes for insert to authenticated
  with check (
    author_id = auth.uid() and public.can_view_patient(patient_id)
    and (not public.is_app_nakes() or public.has_valid_nakes_pin())
    and (patient_id = auth.uid() or public.is_assigned_nakes(patient_id) or public.is_linked_viewer(patient_id) or public.is_app_nakes() or public.is_app_admin())
  );
drop policy if exists support_notes_admin_update on public.patient_support_notes;
create policy support_notes_admin_update on public.patient_support_notes for update to authenticated
  using (public.is_app_admin() or (public.is_app_nakes() and public.has_valid_nakes_pin() and public.can_view_patient(patient_id)))
  with check (public.is_app_admin() or (public.is_app_nakes() and public.has_valid_nakes_pin() and public.can_view_patient(patient_id)));
drop policy if exists support_notes_delete_own on public.patient_support_notes;
create policy support_notes_delete_own on public.patient_support_notes for delete to authenticated
  using (
    public.is_app_admin()
    or (public.is_app_nakes() and public.has_valid_nakes_pin() and public.can_view_patient(patient_id))
    or (not public.is_app_nakes() and author_id = auth.uid() and public.can_view_patient(patient_id))
  );

drop policy if exists communication_cards_select_scoped on public.communication_cards;
create policy communication_cards_select_scoped on public.communication_cards for select to authenticated
  using (public.can_view_patient(patient_id));
drop policy if exists communication_cards_insert_linked on public.communication_cards;
create policy communication_cards_insert_linked on public.communication_cards for insert to authenticated
  with check (
    created_by = auth.uid() and public.can_view_patient(patient_id)
    and (not public.is_app_nakes() or public.has_valid_nakes_pin())
    and (patient_id = auth.uid() or public.is_assigned_nakes(patient_id) or public.is_linked_viewer(patient_id) or public.is_app_nakes() or public.is_app_admin())
  );
drop policy if exists communication_cards_admin_update on public.communication_cards;
create policy communication_cards_admin_update on public.communication_cards for update to authenticated
  using (public.is_app_admin() or (public.is_app_nakes() and public.has_valid_nakes_pin() and public.can_view_patient(patient_id)))
  with check (public.is_app_admin() or (public.is_app_nakes() and public.has_valid_nakes_pin() and public.can_view_patient(patient_id)));
drop policy if exists communication_cards_delete_own on public.communication_cards;
create policy communication_cards_delete_own on public.communication_cards for delete to authenticated
  using (
    public.is_app_admin()
    or (public.is_app_nakes() and public.has_valid_nakes_pin() and public.can_view_patient(patient_id))
    or (not public.is_app_nakes() and created_by = auth.uid() and public.can_view_patient(patient_id))
  );

-- Pemeriksaan/visit: akses lintas pasien untuk nakes aktif dengan PIN yang valid.
drop policy if exists visits_select_scoped on public.visit_records;
create policy visits_select_scoped on public.visit_records for select to authenticated
  using (public.can_view_patient(patient_id));
drop policy if exists visits_insert_nakes on public.visit_records;
create policy visits_insert_nakes on public.visit_records for insert to authenticated
  with check (public.has_valid_nakes_pin() and public.can_view_patient(patient_id) and (public.is_assigned_nakes(patient_id) or public.is_app_nakes() or public.is_app_admin()));
drop policy if exists visits_update_nakes on public.visit_records;
create policy visits_update_nakes on public.visit_records for update to authenticated
  using (public.has_valid_nakes_pin() and public.can_view_patient(patient_id) and (public.is_assigned_nakes(patient_id) or public.is_app_nakes() or public.is_app_admin()))
  with check (public.has_valid_nakes_pin() and public.can_view_patient(patient_id) and (public.is_assigned_nakes(patient_id) or public.is_app_nakes() or public.is_app_admin()));
drop policy if exists visits_delete_nakes on public.visit_records;
create policy visits_delete_nakes on public.visit_records for delete to authenticated
  using (public.has_valid_nakes_pin() and public.can_view_patient(patient_id) and (public.is_assigned_nakes(patient_id) or public.is_app_nakes() or public.is_app_admin()));

-- ============================================================
-- PUSAT NAKES LENGKAP — modul tindak lanjut, tinjauan, audit, dan keamanan
-- Bagian ini bersifat additive dan aman dijalankan ulang.
-- ============================================================

create table if not exists public.care_followups (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.profiles(id) on delete cascade,
  source_entry_id uuid references public.daily_entries(id) on delete set null,
  title text not null check (length(trim(title)) between 1 and 160),
  details text not null default '' check (length(details) <= 4000),
  due_date date not null,
  status text not null default 'open' check (status in ('open','in_progress','done','cancelled')),
  assigned_to uuid references public.profiles(id) on delete set null,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);

alter table public.care_followups add column if not exists source_entry_id uuid references public.daily_entries(id) on delete set null;

create index if not exists care_followups_patient_due_idx on public.care_followups(patient_id,due_date);
create index if not exists care_followups_assignee_status_idx on public.care_followups(assigned_to,status,due_date);

create table if not exists public.care_attention_reviews (
  daily_entry_id uuid primary key references public.daily_entries(id) on delete cascade,
  patient_id uuid not null references public.profiles(id) on delete cascade,
  review_status text not null check (review_status in ('reviewed','follow_up')),
  review_note text not null default '' check (length(review_note) <= 3000),
  reviewed_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists care_attention_reviews_patient_idx on public.care_attention_reviews(patient_id,updated_at desc);

create table if not exists public.communication_card_reviews (
  communication_card_id uuid primary key references public.communication_cards(id) on delete cascade,
  patient_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'received' check (status in ('received','discussed')),
  note text not null default '' check (length(note) <= 3000),
  updated_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists communication_card_reviews_patient_idx on public.communication_card_reviews(patient_id,updated_at desc);

-- Log hanya menyimpan identitas aktor, rekam yang berubah, jenis operasi,
-- serta NAMA KOLOM yang berubah. Nilai klinis lama/baru tidak disalin ke log.
create table if not exists public.care_audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id) on delete set null,
  actor_role text,
  action text not null,
  table_name text not null,
  record_id text,
  patient_id uuid references public.profiles(id) on delete set null,
  changed_fields text[] not null default '{}'::text[],
  occurred_at timestamptz not null default now()
);

create index if not exists care_audit_logs_occurred_idx on public.care_audit_logs(occurred_at desc);
create index if not exists care_audit_logs_patient_idx on public.care_audit_logs(patient_id,occurred_at desc);

alter table public.care_followups enable row level security;
alter table public.care_attention_reviews enable row level security;
alter table public.communication_card_reviews enable row level security;
alter table public.care_audit_logs enable row level security;

drop policy if exists care_followups_select_staff on public.care_followups;
create policy care_followups_select_staff on public.care_followups for select to authenticated
  using (public.is_app_admin() or public.is_app_nakes());
drop policy if exists care_followups_insert_staff on public.care_followups;
create policy care_followups_insert_staff on public.care_followups for insert to authenticated
  with check (
    (public.is_app_admin() or (public.is_app_nakes() and public.has_valid_nakes_pin()))
    and exists (select 1 from public.profiles p where p.id = patient_id and p.role = 'patient')
    and (assigned_to is null or exists (select 1 from public.profiles n where n.id = assigned_to and n.role = 'nakes' and n.is_active = true))
    and created_by = auth.uid()
  );
drop policy if exists care_followups_update_staff on public.care_followups;
create policy care_followups_update_staff on public.care_followups for update to authenticated
  using (public.is_app_admin() or (public.is_app_nakes() and public.has_valid_nakes_pin()))
  with check (
    (public.is_app_admin() or (public.is_app_nakes() and public.has_valid_nakes_pin()))
    and exists (select 1 from public.profiles p where p.id = patient_id and p.role = 'patient')
    and (assigned_to is null or exists (select 1 from public.profiles n where n.id = assigned_to and n.role = 'nakes' and n.is_active = true))
  );
drop policy if exists care_followups_delete_staff on public.care_followups;
create policy care_followups_delete_staff on public.care_followups for delete to authenticated
  using (public.is_app_admin() or (public.is_app_nakes() and public.has_valid_nakes_pin()));

drop policy if exists care_attention_reviews_select_staff on public.care_attention_reviews;
create policy care_attention_reviews_select_staff on public.care_attention_reviews for select to authenticated
  using (public.is_app_admin() or public.is_app_nakes());
drop policy if exists care_attention_reviews_insert_staff on public.care_attention_reviews;
create policy care_attention_reviews_insert_staff on public.care_attention_reviews for insert to authenticated
  with check (
    (public.is_app_admin() or (public.is_app_nakes() and public.has_valid_nakes_pin()))
    and reviewed_by = auth.uid()
    and exists (select 1 from public.daily_entries e where e.id = care_attention_reviews.daily_entry_id and e.patient_id = care_attention_reviews.patient_id)
  );
drop policy if exists care_attention_reviews_update_staff on public.care_attention_reviews;
create policy care_attention_reviews_update_staff on public.care_attention_reviews for update to authenticated
  using (public.is_app_admin() or (public.is_app_nakes() and public.has_valid_nakes_pin()))
  with check (
    (public.is_app_admin() or (public.is_app_nakes() and public.has_valid_nakes_pin()))
    and reviewed_by = auth.uid()
    and exists (select 1 from public.daily_entries e where e.id = care_attention_reviews.daily_entry_id and e.patient_id = care_attention_reviews.patient_id)
  );

drop policy if exists communication_card_reviews_select_staff on public.communication_card_reviews;
create policy communication_card_reviews_select_staff on public.communication_card_reviews for select to authenticated
  using (public.is_app_admin() or public.is_app_nakes());
drop policy if exists communication_card_reviews_insert_staff on public.communication_card_reviews;
create policy communication_card_reviews_insert_staff on public.communication_card_reviews for insert to authenticated
  with check (
    (public.is_app_admin() or (public.is_app_nakes() and public.has_valid_nakes_pin()))
    and updated_by = auth.uid()
    and exists (select 1 from public.communication_cards c where c.id = communication_card_reviews.communication_card_id and c.patient_id = communication_card_reviews.patient_id)
  );
drop policy if exists communication_card_reviews_update_staff on public.communication_card_reviews;
create policy communication_card_reviews_update_staff on public.communication_card_reviews for update to authenticated
  using (public.is_app_admin() or (public.is_app_nakes() and public.has_valid_nakes_pin()))
  with check (
    (public.is_app_admin() or (public.is_app_nakes() and public.has_valid_nakes_pin()))
    and updated_by = auth.uid()
    and exists (select 1 from public.communication_cards c where c.id = communication_card_reviews.communication_card_id and c.patient_id = communication_card_reviews.patient_id)
  );

drop policy if exists care_audit_logs_select_staff on public.care_audit_logs;
create policy care_audit_logs_select_staff on public.care_audit_logs for select to authenticated
  using (public.is_app_admin() or public.is_app_nakes());

revoke all on public.care_audit_logs from anon, authenticated;
grant select on public.care_audit_logs to authenticated;
revoke all on public.care_followups, public.care_attention_reviews, public.communication_card_reviews from anon;
grant select, insert, update, delete on public.care_followups, public.care_attention_reviews, public.communication_card_reviews to authenticated;

-- Pengaturan PIN pribadi: PIN baru hanya bisa dibuat oleh akun nakes/admin itu sendiri.
-- PIN lama wajib cocok saat mengganti PIN yang sudah terdaftar.
create or replace function public.set_my_nakes_pin(p_new_pin text, p_current_pin text default null)
returns boolean language plpgsql security definer set search_path = public, auth, extensions
as $$
declare
  v_hash text;
  v_role text;
  v_active boolean;
begin
  if auth.uid() is null or coalesce(p_new_pin,'') !~ '^[0-9]{6,12}$' then return false; end if;
  select role,is_active into v_role,v_active from public.profiles where id = auth.uid();
  if v_role not in ('nakes','admin') or v_active is distinct from true then return false; end if;
  select pin_hash into v_hash from public.nakes_access_credentials where user_id = auth.uid();
  if v_hash is not null then
    if coalesce(p_current_pin,'') = '' or crypt(p_current_pin,v_hash) <> v_hash then return false; end if;
  end if;
  insert into public.nakes_access_credentials(user_id,pin_hash,updated_at)
  values(auth.uid(),crypt(p_new_pin,gen_salt('bf')),now())
  on conflict(user_id) do update set pin_hash = excluded.pin_hash,updated_at = now();
  delete from public.nakes_pin_grants where user_id = auth.uid();
  return true;
end;
$$;
revoke all on function public.set_my_nakes_pin(text,text) from public;
grant execute on function public.set_my_nakes_pin(text,text) to authenticated;

-- Status PIN aman untuk pemilik akun sendiri. Hash PIN tidak pernah dikirim ke browser.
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

-- Audit trigger generik. Kolom klinis tidak direkam nilainya, hanya nama kolom berubah.
create or replace function public.log_care_audit_change()
returns trigger language plpgsql security definer set search_path = public, auth
as $$
declare
  v_old jsonb := '{}'::jsonb;
  v_new jsonb := '{}'::jsonb;
  v_actor uuid := auth.uid();
  v_actor_role text;
  v_patient uuid;
  v_record_id text;
  v_changed text[] := '{}'::text[];
begin
  if tg_op in ('UPDATE','DELETE') then v_old := to_jsonb(old); end if;
  if tg_op in ('INSERT','UPDATE') then v_new := to_jsonb(new); end if;
  if v_actor is not null then
    select role into v_actor_role from public.profiles where id = v_actor;
    if tg_op = 'INSERT' then
      select coalesce(array_agg(k order by k),'{}'::text[]) into v_changed from jsonb_object_keys(v_new) as t(k);
    elsif tg_op = 'DELETE' then
      select coalesce(array_agg(k order by k),'{}'::text[]) into v_changed from jsonb_object_keys(v_old) as t(k);
    else
      select coalesce(array_agg(fields.k order by fields.k),'{}'::text[]) into v_changed
      from (select k from jsonb_object_keys(v_new) as t(k) union select k from jsonb_object_keys(v_old) as t(k)) as fields(k)
      where v_new->fields.k is distinct from v_old->fields.k;
    end if;
    v_record_id := coalesce(v_new->>'id',v_old->>'id',v_new->>'daily_entry_id',v_old->>'daily_entry_id',v_new->>'communication_card_id',v_old->>'communication_card_id');
    begin
      v_patient := nullif(coalesce(v_new->>'patient_id',v_old->>'patient_id'),'')::uuid;
    exception when others then v_patient := null;
    end;
    if v_patient is null and tg_table_name = 'profiles' and coalesce(v_new->>'role',v_old->>'role') = 'patient' then
      begin v_patient := coalesce(nullif(v_new->>'id',''),nullif(v_old->>'id',''))::uuid; exception when others then v_patient := null; end;
    end if;
    insert into public.care_audit_logs(actor_id,actor_role,action,table_name,record_id,patient_id,changed_fields)
    values(v_actor,v_actor_role,tg_op,tg_table_name,v_record_id,v_patient,v_changed);
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.log_care_audit_change() from public;

drop trigger if exists care_audit_profiles on public.profiles;
create trigger care_audit_profiles after update on public.profiles for each row execute procedure public.log_care_audit_change();
drop trigger if exists care_audit_daily_entries on public.daily_entries;
create trigger care_audit_daily_entries after insert or update or delete on public.daily_entries for each row execute procedure public.log_care_audit_change();
drop trigger if exists care_audit_visits on public.visit_records;
create trigger care_audit_visits after insert or update or delete on public.visit_records for each row execute procedure public.log_care_audit_change();
drop trigger if exists care_audit_support_notes on public.patient_support_notes;
create trigger care_audit_support_notes after insert or update or delete on public.patient_support_notes for each row execute procedure public.log_care_audit_change();
drop trigger if exists care_audit_communication_cards on public.communication_cards;
create trigger care_audit_communication_cards after insert or update or delete on public.communication_cards for each row execute procedure public.log_care_audit_change();
drop trigger if exists care_audit_care_team on public.patient_care_team;
create trigger care_audit_care_team after insert or update or delete on public.patient_care_team for each row execute procedure public.log_care_audit_change();
drop trigger if exists care_audit_patient_links on public.patient_links;
create trigger care_audit_patient_links after insert or update or delete on public.patient_links for each row execute procedure public.log_care_audit_change();
drop trigger if exists care_audit_invitations on public.patient_invitations;
create trigger care_audit_invitations after insert or update or delete on public.patient_invitations for each row execute procedure public.log_care_audit_change();
drop trigger if exists care_audit_followups on public.care_followups;
create trigger care_audit_followups after insert or update or delete on public.care_followups for each row execute procedure public.log_care_audit_change();
drop trigger if exists care_audit_attention_reviews on public.care_attention_reviews;
create trigger care_audit_attention_reviews after insert or update or delete on public.care_attention_reviews for each row execute procedure public.log_care_audit_change();
drop trigger if exists care_audit_card_reviews on public.communication_card_reviews;
create trigger care_audit_card_reviews after insert or update or delete on public.communication_card_reviews for each row execute procedure public.log_care_audit_change();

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


-- SiGinjal generalized condition profile: primary diagnosis and comorbidities are
-- maintained separately so that one patient may have multiple concurrent conditions.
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
  return jsonb_build_object(
    'id', v_profile.id,
    'primary_condition', v_profile.primary_condition,
    'comorbid_conditions', v_profile.comorbid_conditions,
    'updated_at', v_profile.updated_at
  );
end;
$$;
revoke all on function public.update_patient_conditions_from_workspace(uuid,text,text[]) from public;
revoke all on function public.update_patient_conditions_from_workspace(uuid,text,text[]) from anon;
grant execute on function public.update_patient_conditions_from_workspace(uuid,text,text[]) to authenticated;
