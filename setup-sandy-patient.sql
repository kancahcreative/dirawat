-- Jalankan setelah akun sandy@gmail.com dibuat di Supabase Authentication > Users.
-- Mengatur profil pasien dan memasangkannya dengan Rosa Rahmania.
DO $$
DECLARE
  v_patient_id uuid;
  v_rosa_id uuid := 'dd7a73c9-e4c5-434f-83c5-83711c02085d'::uuid;
  v_existing record;
BEGIN
  SELECT id INTO v_patient_id
  FROM auth.users
  WHERE lower(email) = 'sandy@gmail.com'
  LIMIT 1;

  IF v_patient_id IS NULL THEN
    RAISE EXCEPTION 'Akun sandy@gmail.com belum ada di Authentication > Users. Buat akun terlebih dahulu.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = v_rosa_id) THEN
    RAISE EXCEPTION 'Akun Rosa Rahmania belum ditemukan di auth.users.';
  END IF;

  UPDATE public.profiles
  SET full_name = 'Sandy', role = 'patient', updated_at = now()
  WHERE id = v_patient_id;

  IF NOT FOUND THEN
    INSERT INTO public.profiles (id, full_name, role, care_status)
    VALUES (v_patient_id, 'Sandy', 'patient', 'Belum ditentukan');
  END IF;

  SELECT patient_id, professional_id INTO v_existing
  FROM public.patient_care_team
  WHERE active = true
    AND (patient_id = v_patient_id OR professional_id = v_rosa_id)
  LIMIT 1;

  IF FOUND AND NOT (v_existing.patient_id = v_patient_id AND v_existing.professional_id = v_rosa_id) THEN
    RAISE EXCEPTION 'Rosa atau pasien sudah memiliki penugasan aktif lain. Periksa public.patient_care_team sebelum melanjutkan.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.patient_care_team
    WHERE patient_id = v_patient_id AND professional_id = v_rosa_id AND active = true
  ) THEN
    INSERT INTO public.patient_care_team (patient_id, professional_id, active)
    VALUES (v_patient_id, v_rosa_id, true);
  END IF;
END $$;

SELECT p.id, p.full_name, p.role, u.email
FROM public.profiles p
JOIN auth.users u ON u.id = p.id
WHERE lower(u.email) = 'sandy@gmail.com';

SELECT patient_id, professional_id, active, assigned_at
FROM public.patient_care_team
WHERE professional_id = 'dd7a73c9-e4c5-434f-83c5-83711c02085d'::uuid
  AND active = true;
