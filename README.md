# Dirawat — Platform Pendampingan Kesehatan Holistik

Website ini menggunakan Supabase sebagai sumber data akun, profil pasien, catatan harian, jadwal dan hasil visit, catatan pendampingan, serta kartu komunikasi. Tidak ada akun pasien, nama pasien, hasil visit, atau catatan harian contoh yang dibuat otomatis di browser. Konten edukasi dan label navigasi tetap merupakan konten aplikasi, sedangkan data yang diisi pengguna dibaca/ditulis ke Supabase.

## 1. Siapkan project Supabase

1. Buat project di https://supabase.com/dashboard.
2. Buka **SQL Editor → New query**.
3. Tempel seluruh isi `supabase-schema.sql`, lalu jalankan.
4. Buka **Project Settings / Connect** dan salin **Project URL** serta **Publishable key** (`sb_publishable_...`).
5. Masukkan kedua nilai ke `config.js`:

   ```js
   window.DIRAWAT_CONFIG = {
     url: "https://PROJECT_REF.supabase.co",
     publishableKey: "sb_publishable_KEY_KAMU"
   };
   ```

6. Sajikan folder ini melalui HTTPS atau server lokal. `config.js` dan Supabase JS SDK harus dapat dimuat.

## 2. Akun dan role

- Pendaftaran dari website membuat akun pasien melalui Supabase Auth. Profil dibuat oleh trigger database.
- Akun nakes dibuat melalui Supabase Auth, lalu administrator mengubah peran menjadi `nakes`. Setelah login, dashboard nakes dapat melihat seluruh pasien dan seluruh data input yang tersimpan. Tabel `patient_care_team` tetap mencatat nakes penanggung jawab utama, bukan membatasi daftar pasien yang dapat dibaca nakes.
- Akun keluarga harus ditautkan pada pasien melalui `patient_links` setelah persetujuan dan verifikasi.
- Jangan mengubah role melalui UI biasa. Perubahan role hanya dilakukan administrator melalui proses tepercaya.

Contoh SQL untuk menetapkan akun nakes dan menghubungkannya ke pasien (ganti alamat email dengan email akun yang sudah ada):

```sql
update public.profiles p
set role = 'nakes'
from auth.users u
where p.id = u.id and u.email = 'nakes@rumahsakit.id';

insert into public.patient_care_team (patient_id, professional_id, active)
select patient.id, staff.id, true
from public.profiles patient
join auth.users pu on pu.id = patient.id
join public.profiles staff on staff.id = (select id from auth.users where email = 'nakes@rumahsakit.id')
where pu.email = 'pasien@example.com'
on conflict (patient_id, professional_id) do update set active = true;
```

## 3. Buat akun dan tetapkan perawat Rosa Rahmania

Akun bukan diunggah lewat Table Editor. Buat akun melalui **Supabase Dashboard → Authentication → Users → Add user**. Untuk pasien, bisa juga gunakan formulir pendaftaran di website setelah konfigurasi Supabase aktif.

1. Buat akun nakes menggunakan email Rosa yang benar. Isi kata sandi sementara atau gunakan alur undangan yang disediakan dashboard.
2. Buat/daftarkan satu akun pasien.
3. Buka SQL Editor dan gunakan `assign-rosa-one-patient.sql`. Ganti `ROSA_EMAIL_GANTI` dan `EMAIL_PASIEN_GANTI` dengan email yang dipakai saat membuat akun. Nama tampilan nakes akan diatur menjadi **Rosa Rahmania**.
4. Jalankan SQL tersebut. Jika Rosa atau pasien sudah ditugaskan ke akun lain, SQL akan berhenti agar relasi lama tidak diganti diam-diam.

Database mempertahankan aturan penugasan utama **1 perawat aktif : 1 pasien aktif** untuk menjaga penanggung jawab utama. Aturan ini tidak membatasi akses baca dashboard: setiap akun nakes aktif dapat menelusuri seluruh pasien dan riwayat inputnya.

Catatan: login memakai email dan kata sandi Supabase Auth; nama tampilan seperti “Rosa Rahmania” disimpan pada `profiles.full_name`, bukan dijadikan username login.


## 3A. Buat akun Rosa dan satu pasien sekaligus

Untuk membuat akun Supabase Auth tanpa menambah data palsu atau memerlukan akun terlebih dahulu, gunakan `BUAT-AKUN-ROSA-DAN-PASIEN.md` dan `scripts/provision-rosa-patient.mjs`. Script ini meminta email asli Rosa, email pasien, dan nama pasien, kemudian membuat akun bila belum ada dan memasang relasi aktif 1:1. Script memerlukan `SUPABASE_SERVICE_ROLE_KEY` sebagai environment variable lokal; key ini tidak pernah dimasukkan ke website. Jangan kirim atau commit secret key.

## 4. PIN Nakes

PIN diverifikasi oleh fungsi database `verify_nakes_pin`. Simpan hash bcrypt, bukan PIN dalam teks biasa:

```sql
insert into public.nakes_access_credentials (user_id, pin_hash)
select id, crypt('GANTI_DENGAN_PIN_RAHASIA', gen_salt('bf'))
from auth.users where email = 'nakes@rumahsakit.id'
on conflict (user_id) do update
set pin_hash = excluded.pin_hash, updated_at = now();
```

Jangan gunakan PIN contoh atau memasukkan secret key ke browser.

## 5. Sumber data

- Profil dan peran: `profiles` + Supabase Auth.
- Penugasan nakes: `patient_care_team`.
- Relasi keluarga: `patient_links`.
- Catatan harian dan skala gejala: `daily_entries`.
- Jadwal, hasil pemeriksaan, dan tindak lanjut visit: `visit_records`.
- Catatan pendampingan yang dibuat pengguna: `patient_support_notes`.
- Kartu komunikasi yang tersimpan dan dapat dibuka kembali: `communication_cards`.
- PIN dan grant akses nakes: `nakes_access_credentials` dan `nakes_pin_grants`.

Profil, catatan harian, visit, catatan pendampingan, dan kartu komunikasi dimuat dari Supabase ke cache memori selama sesi berlangsung. Data yang diisi disimpan langsung ke database; tidak menggunakan localStorage sebagai penyimpanan alternatif. Jika konfigurasi Supabase tidak tersedia, pengguna tidak dapat masuk atau menyimpan data.

## 6. Sebelum penggunaan nyata

Uji Row Level Security untuk setiap peran, termasuk pasien, keluarga, nakes, dan admin. Review proses tautan keluarga, akses darurat, audit log, backup, penghapusan/retensi data medis, kebijakan privasi, dan seluruh konten klinis. Jangan gunakan data pasien nyata sebelum pengujian keamanan dan persetujuan pihak klinis selesai.

## Pilihan masuk pasien dan perawat

Halaman awal memiliki dua pilihan: **Masuk sebagai Pasien/Keluarga** dan **Masuk sebagai Perawat**. Pilihan ini memeriksa `profiles.role` dari Supabase setelah autentikasi. Pendaftaran mandiri hanya membuat akun pasien. Akun perawat dibuat melalui Supabase Auth dan role `nakes` ditetapkan oleh administrator. Penugasan utama dicatat melalui `patient_care_team`, tetapi dashboard perawat tetap menampilkan semua pasien. Administrator juga dapat masuk melalui pilihan Perawat.

## 7. Dashboard administrator

Dashboard administrator tersedia setelah akun diberi role `admin`. Jalankan SQL berikut dari Supabase SQL Editor (ganti email dengan email akun admin yang sudah dibuat melalui Supabase Auth):

```sql
update public.profiles p
set role = 'admin'
from auth.users u
where p.id = u.id and lower(u.email) = lower('admin@rumahsakit.id');
```

Set PIN untuk setiap akun nakes yang akan mengelola data. PIN administrator juga dapat disiapkan dengan pola yang sama. PIN hanya disimpan sebagai hash bcrypt dan diverifikasi melalui fungsi database `verify_nakes_pin`:

```sql
insert into public.nakes_access_credentials (user_id, pin_hash)
select id, crypt('GANTI_DENGAN_PIN_RAHASIA', gen_salt('bf'))
from auth.users where email = 'nakes@rumahsakit.id'
on conflict (user_id) do update
set pin_hash = excluded.pin_hash, updated_at = now();
```

Jalankan ulang seluruh `supabase-schema.sql` untuk memasang pembaruan dashboard (kolom email dan status akun, tabel undangan pasien, fungsi redeem undangan, serta policy pusat perawat). Setelah itu, masuk melalui pilihan **Masuk sebagai Perawat** menggunakan akun ber-role `nakes` atau `admin`. Dashboard menampilkan seluruh pasien, detail seluruh data yang diinput pasien, seluruh riwayat catatan harian dan skala gejala, hasil visit dan tanda vital, pendampingan, kartu komunikasi, akun pasien dan nakes, undangan, penugasan, serta relasi keluarga.

Admin membuat pasien baru melalui **Undang pasien**. Dashboard membuat tautan pendaftaran sekali pakai yang terikat pada email tujuan; pasien menetapkan kata sandinya sendiri. Pembuatan akun Auth tetap dilakukan oleh pasien melalui undangan, bukan dengan menyimpan service-role key di browser. Pasien yang tidak lagi aktif dapat **diarsipkan**; profil Auth dan seluruh rekam medis tetap dipertahankan. Penghapusan permanen akun Auth harus dilakukan melalui proses backend/retensi data yang disetujui, bukan tombol hapus biasa.

Perubahan profil pasien, pemeriksaan, catatan harian, pendampingan, kartu komunikasi, penugasan, dan relasi keluarga melalui dashboard memerlukan PIN Nakes serta tunduk pada grant berbasis sesi login Supabase di database. RLS mengizinkan nakes aktif mengakses seluruh rekam pasien, sedangkan role, status akun, dan email autentikasi tetap hanya dapat diubah administrator. Nakes dapat mengirim tautan reset password ke email pasien atau sesama perawat. Kata sandi lama tidak dapat dilihat karena Supabase menyimpan hash, bukan teks biasa. Username/ID login aplikasi saat ini adalah email akun; belum ada username terpisah.

Sebelum penggunaan dengan data nyata, uji kembali setiap policy RLS, alur undangan, pengarsipan akun, dan akses sesuai persetujuan institusi serta kebijakan retensi rekam medis.


### Hak akses pusat perawat

- Nakes aktif dapat membaca seluruh profil pasien, akun nakes/keluarga, undangan, catatan harian, skala gejala, checklist, tanda perhatian, berat badan, cairan, parameter kondisi yang relevan, keluhan, jadwal/hasil visit, tanda vital, catatan pendampingan, kartu komunikasi, relasi keluarga, dan penugasan.
- Nakes dapat membuat dan mengelola data pasien serta rekam klinis melalui dashboard setelah verifikasi PIN. PIN cukup diverifikasi satu kali untuk setiap sesi login Supabase. Grant mengikuti `session_id`, tetap aktif setelah refresh, dan tidak berlaku pada sesi login baru.
- Nakes tidak dapat mengubah role, email autentikasi, atau status aktif/nonaktif akun. Hal tersebut tetap menjadi kewenangan administrator.
- Kata sandi tidak dapat ditampilkan. Fitur **Kirim tautan reset** mengirim email pemulihan ke pemilik akun. Pastikan URL website tercantum pada Supabase Auth → URL Configuration → Redirect URLs agar tautan kembali ke aplikasi.
- Akses lintas pasien merupakan kebijakan sensitif. Terapkan hanya pada akun nakes yang sah, gunakan akun individual, audit aktivitas, dan pastikan persetujuan serta kebijakan privasi institusi telah disetujui.

## Perbaikan stabilitas sesi dashboard nakes (28 Desember 2026)

- Seluruh form administrasi nakes/admin kini mencegah submit HTML biasa sejak awal, sehingga konteks role yang terlambat dimuat tidak akan menyebabkan navigasi ulang halaman yang terlihat seperti logout.
- Sebelum menyimpan, dashboard memeriksa sesi Supabase dan memulihkan profil staf dari sesi aktif bila konteks memori belum sinkron. Pemeriksaan ini tidak memanggil `signOut()`.
- Edit profil pasien meminta hasil baris yang diperbarui dari Supabase, memperbarui cache tampilan, dan menampilkan pesan kesalahan di dashboard bila update ditolak. Kegagalan simpan tidak menghapus sesi atau mengalihkan pengguna ke halaman login.
- Perbaikan ini berada di sisi JavaScript dashboard; tidak memerlukan perubahan schema SQL. Tetap pastikan schema/policy PIN yang berlaku sudah terpasang agar update profil nakes diizinkan oleh RLS.


## Pusat Kerja Nakes — versi lengkap

Pembaruan ini memperluas dashboard tenaga kesehatan menjadi 14 modul kerja dan mempertahankan data serta halaman lama. Navigasi mencakup:

1. **Ringkasan** — pasien aktif, input hari ini, visit, catatan bertanda perhatian, dan tindak lanjut terbuka.
2. **Seluruh pasien** — pencarian dan detail profil pasien lintas penugasan.
3. **Catatan harian & skala gejala** — seluruh input pasien, filter, detail catatan, serta status tinjauan.
4. **Riwayat & grafik** — tren skala gejala, berat badan, cairan, tidur, dan volume input harian menurut periode.
5. **Pemeriksaan & visit** — jadwal, tanda vital, hasil dan tindak lanjut pemeriksaan.
6. **Kartu komunikasi** — isi kartu pasien dan status apakah sudah dibahas.
7. **Catatan pendampingan** — catatan dukungan pasien dan keluarga.
8. **Panduan & edukasi** — bahan edukasi Dirawat yang relevan untuk pasien dan pendamping.
9. **Akun pengguna** — direktori pasien, Nakes dan keluarga, email login, UUID, role, status, undangan dan tautan reset password.
10. **Penugasan & relasi** — penanggung jawab Nakes dan relasi akun keluarga.
11. **Tindak lanjut** — tugas, tenggat, penanggung jawab, dan status pekerjaan.
12. **Laporan** — ekspor CSV atau laporan PDF berkop fasilitas yang memuat metadata, ringkasan administratif, rincian data, dan kolom pengesahan.
13. **Audit aktivitas** — riwayat operasi dan kolom yang berubah; nilai klinis lama/baru tidak disalin ke log.
14. **Profil & keamanan** — identitas sesi dan pengaturan PIN pribadi.

### Penerapan pembaruan

1. Cadangkan project dan database sebelum deploy.
2. Ganti file project dengan isi folder `dirawat` dari ZIP pembaruan. File `nakes-workspace.js` harus ikut di-deploy dan dipanggil setelah `admin-dashboard.js` dari `index.html`.
3. Buka **Supabase → SQL Editor**, lalu jalankan file `supabase-schema.sql` versi pembaruan secara utuh. Bagian **PUSAT NAKES LENGKAP** di akhir file bersifat additive dan memakai `IF NOT EXISTS` / `DROP ... IF EXISTS` untuk objek yang dikelolanya. Tetap lakukan backup terlebih dahulu dan periksa hasil eksekusi SQL.
4. Jalankan `nakes-pin-session-migration.sql` satu kali di Supabase SQL Editor (atau gunakan versi terbaru `patient-profile-save-fix.sql` yang sudah memuat migrasi ini). Migrasi mengikat grant PIN ke `session_id` Supabase, sehingga verifikasi tidak kedaluwarsa setelah 10 menit dan tetap aktif setelah refresh.
5. Pastikan akun Nakes aktif dan memiliki PIN. PIN dapat dibuat atau diubah dari **Nakes → Profil & keamanan**. PIN harus 6–12 angka; saat mengganti PIN yang sudah ada, PIN lama wajib dimasukkan.
6. Isi identitas rumah sakit/fasilitas pada bagian **Laporan → Pengaturan kop laporan**. Identitas kop disimpan pada browser/perangkat yang mengisi dan digunakan pada PDF dari perangkat tersebut.
7. Uji login Nakes, verifikasi PIN, refresh halaman, logout/login ulang, akses data, dan ekspor PDF pada staging sebelum digunakan untuk data pasien aktif.

### Batasan keamanan dan cakupan data

- Password asli tidak ditampilkan. Supabase Auth menyimpan kredensial secara hash; dashboard hanya menyediakan alur reset password melalui email. Email merupakan identitas login saat ini.
- Nakes aktif dapat membaca data lintas pasien sesuai kebijakan RLS yang ada. Perubahan rekam klinis, review, penugasan, dan follow-up memerlukan satu verifikasi PIN per sesi login Supabase. Grant tidak memakai TTL 10 menit dan otomatis tidak berlaku setelah sesi Supabase berakhir atau sesi login baru menggantikannya. Pengaturan role dan status akun tetap khusus administrator.
- Status tinjauan tanda perhatian dan status pembahasan kartu komunikasi disimpan pada tabel tambahan `care_attention_reviews` dan `communication_card_reviews`. Tugas follow-up disimpan pada `care_followups`. Audit dicatat di `care_audit_logs`.
- Audit mencatat aktor, jenis operasi, pasien terkait, ID rekam, dan nama kolom yang berubah—bukan nilai klinis lama atau baru. Audit hanya tersedia untuk perubahan yang terjadi setelah trigger diaktifkan.
- Modul hanya menampilkan informasi yang memang tersimpan di database. Tabel terstruktur untuk obat/dosis, alergi, hasil laboratorium, diagnosis terstruktur, dokumen klinis, dan riwayat sesi dialisis rinci belum disediakan oleh skema saat ini; dashboard tidak membuat data tersebut secara otomatis.
- Materi edukasi adalah referensi isi website dan bukan pengganti instruksi klinis atau protokol fasilitas kesehatan. Tanda perhatian berasal dari input pasien dan bukan penilaian triase otomatis.

### Pemeriksaan sebelum produksi

Paket ini telah diperiksa secara statis untuk sintaks JavaScript dan struktur HTML. Koneksi Supabase, kebijakan RLS, fungsi RPC, dan migrasi SQL tetap perlu diuji pada project Supabase tujuan karena pengujian langsung memerlukan kredensial serta data staging milik pemilik project.

## Perbaikan login pertama (28 Desember 2026)

- Semua koleksi dashboard Nakes (`profiles`, `entries`, `visits`, `followups`, tinjauan, audit, dan relasi lainnya) diinisialisasi sebagai array sebelum halaman pertama dirender.
- Status loading disiapkan sebelum pembuka aplikasi melakukan render sinkron, sehingga halaman tidak mencoba menjalankan `.filter()` pada data yang belum dimuat.
- Perbaikan ini hanya pada frontend JavaScript dan **tidak memerlukan migrasi SQL tambahan**.


## Hotfix penyimpanan profil pasien Nakes/Admin (28 Desember 2026)

Pembaruan ini mengganti tombol Simpan profil pasien menjadi aksi klik khusus (bukan submit form/native navigation) dan menyimpan perubahan melalui RPC `update_patient_profile_from_workspace`. Fungsi database membatasi perubahan pada kolom profil pasien dan memeriksa role Nakes/Admin aktif serta grant PIN di sisi server.

**Wajib:** jalankan `patient-profile-save-fix.sql` satu kali di Supabase SQL Editor sebelum menguji tombol Simpan. File yang sama juga disertakan pada bagian akhir `supabase-schema.sql`. Deploy ulang seluruh folder project, terutama `index.html`, `admin-dashboard.js`, dan `nakes-workspace.js`. Query versi script sudah diganti agar browser meminta file JavaScript baru. Jika SQL migration belum dijalankan, aplikasi akan menampilkan pesan yang menyebutkan file SQL yang perlu dipasang; sesi login tidak dihapus ketika simpan gagal.


### Edit profil pribadi & pemulihan sesi (28 Desember 2026)

Jalankan ulang file `patient-profile-save-fix.sql` di Supabase SQL Editor untuk memasang RPC `update_my_profile`. Pasien dapat mengubah nama, usia, jenis kelamin, dan alamat. Nakes/Admin dapat mengubah nama dan alamat; role, email autentikasi, dan data klinis tidak dapat diubah melalui formulir profil pribadi. Sesi Supabase menggunakan `persistSession` dan dipulihkan otomatis setelah refresh. Jika pemuatan data tambahan gagal, aplikasi tetap membuka sesi yang valid dan menampilkan peringatan, bukan menghapus sesi.


## Laporan PDF berkop dan verifikasi PIN per sesi (28 Desember 2026)

- Modul **Laporan** menyediakan ekspor CSV serta cetak/simpan sebagai PDF. PDF menggunakan kop fasilitas kesehatan, nomor dokumen otomatis, tanggal terbit, rentang tanggal data, maksud dan cakupan, ringkasan administratif, rincian tabel, serta kolom penyusun dan pejabat yang mengetahui/menyetujui. Ekspor riwayat dan visit dari akun pasien juga memakai format kop, metadata pasien, periode, tabel rincian, dan kolom pengesahan.
- Nama fasilitas, alamat, telepon, dan email diatur pada **Laporan → Pengaturan kop laporan**. Pengaturan ini disimpan pada browser/perangkat saat ini; isi dengan identitas fasilitas yang benar sebelum mencetak dokumen resmi. Sistem tidak mengarang nama rumah sakit atau alamat.
- Pada dialog cetak browser pilih **Save as PDF / Simpan sebagai PDF** untuk menghasilkan file PDF. Pengaturan kop dibagikan pada browser yang sama melalui localStorage; pengisian pada perangkat lain perlu dilakukan kembali.
- PIN Nakes/Admin diverifikasi satu kali per sesi autentikasi Supabase. Database mengikat grant ke claim `session_id`, grant tetap berlaku setelah refresh selama sesi Supabase masih aktif, dan sesi login baru membutuhkan verifikasi baru. PIN tetap disimpan dalam bentuk hash.
- **Wajib untuk database yang sudah berjalan:** jalankan `nakes-pin-session-migration.sql` (atau bagian migrasi yang juga disertakan di akhir `patient-profile-save-fix.sql`) satu kali pada Supabase SQL Editor. Migrasi menghapus grant 10 menit lama agar setiap petugas melakukan verifikasi sekali pada sesi login yang sedang aktif.


## Revisi lintas kondisi dan asesmen holistik (29 Desember 2026)

Pembaruan ini menggunakan **Dirawat** sebagai identitas utama platform pendampingan kesehatan holistik untuk berbagai kondisi kesehatan. Modul dan data ginjal tetap dipertahankan sebagai bagian dari pemantauan khusus sesuai diagnosis pasien, bukan sebagai identitas seluruh aplikasi.

### Perubahan yang diterapkan

1. **Tanda Bahaya Hari Ini menjadi halaman tersendiri.** Tautan navigasi terpisah dari Catatan Harian. Formulir mempunyai tanggal, daftar tanda bahaya umum, keterangan, dan pesan keselamatan. Data disimpan pada rekam harian dengan tanggal yang sama, tetapi penyimpanan tanda bahaya tidak menghapus skor gejala, checklist, parameter kondisi, atau asesmen holistik yang sudah tersimpan.
2. **Asesmen Holistik menjadi formulir terstruktur tujuh aspek.** Aspek yang diisi terpisah: fisik, psikologis/emosional, sosial/dukungan, spiritual/nilai/makna, fungsi/kemandirian, lingkungan/kebutuhan praktis, serta informasi/keputusan/tujuan perawatan. Tiap aspek memiliki pertanyaan pilihan dan/atau catatan bebas. Pertanyaan spiritual bersifat inklusif dan tidak mengasumsikan agama atau keyakinan tertentu; pasien boleh melewati pertanyaan yang tidak ingin dijawab.
3. **Diagnosis utama dan kondisi penyerta bersifat terbuka.** Pendaftaran pasien, undangan admin, edit profil pasien, edit profil admin, dan detail profil memakai kolom teks diagnosis dengan saran umum; diagnosis tidak lagi dibatasi daftar PGK/DM/hipertensi. Kondisi penyerta dapat diisi beberapa item, misalnya DM + PGK, hipertensi + penyakit jantung, atau kondisi lain yang sudah dikonfirmasi tenaga kesehatan.
4. **Pemantauan mengikuti diagnosis.** Parameter ginjal/dialisis hanya ditampilkan jika profil atau riwayat pasien menunjukkan kondisi ginjal. Parameter diabetes mencakup hasil gula darah, konteks pemeriksaan, dan pemeriksaan kaki bila relevan. Parameter tekanan darah muncul sesuai kondisi hipertensi. Ada isian parameter tambahan bebas untuk kondisi lain berdasarkan rencana tenaga kesehatan.
5. **Panduan gejala digeneralisasi.** Materi nyeri, gatal, dan sesak telah dibersihkan dari instruksi yang hanya cocok untuk gagal ginjal/dialisis. Tidak ada penentuan terapi/dosis otomatis; pengguna diarahkan mengikuti rencana klinis personal. Tanda gawat umum menekankan pencarian bantuan segera dan bukan alat triase otomatis.
6. **Dashboard, detail pasien, laporan, dan ekspor** menampilkan diagnosis/kondisi penyerta, parameter kondisi khusus, tanda bahaya dan catatannya, serta data asesmen holistik. Label parameter ginjal ditandai “jika relevan” untuk mencegahnya terbaca sebagai data wajib semua pasien.
7. **Kompatibilitas data lama.** Kolom lama seperti `dialysis_status`, `swelling_level`, `fluid_ml`, dan data ginjal yang sudah tersimpan tidak dihapus. Catatan lama tetap bisa dibaca; pemantauan baru menggunakan `condition_data`, sedangkan asesmen tujuh aspek disimpan pada `holistic_assessment` dalam `daily_entries`.

### Migrasi database untuk project yang sudah berjalan

1. Cadangkan database terlebih dahulu.
2. Jalankan `general-health-holistic-migration.sql` di Supabase SQL Editor satu kali. File menambahkan kolom diagnosis/kondisi penyerta dan kolom asesmen holistik/parameter khusus/tanda bahaya jika belum ada, lalu membuat RPC `update_patient_conditions_from_workspace` dengan pemeriksaan role Nakes/Admin dan PIN sesi.
3. Deploy ulang seluruh file aplikasi dari folder ZIP, bukan hanya `index.html`. Pastikan `admin-dashboard.js` dan `nakes-workspace.js` ikut diperbarui.
4. Uji di akun staging: pendaftaran baru, undangan, edit diagnosis pasien, kombinasi beberapa komorbid, catatan harian, tanda bahaya, asesmen holistik pada tanggal yang sama, ekspor laporan, dan tampilan dashboard Nakes/Admin.

### Catatan cakupan

Identitas produk pada antarmuka, judul browser, favicon, panduan, dashboard, ekspor CSV, dan kop PDF telah diperbarui menjadi **Dirawat — Platform Pendampingan Kesehatan Holistik**. Nama variabel konfigurasi lama `SI_GINJAL_CONFIG` tetap disediakan sebagai alias kompatibilitas, sedangkan konfigurasi baru menggunakan `DIRAWAT_CONFIG`. Kunci localStorage `siginjal_report_identity_v1` sengaja dipertahankan supaya identitas kop fasilitas yang sebelumnya sudah diatur pada browser tidak hilang. Nama domain, alamat email, dan URL deployment tidak diubah oleh paket ini; pemilik project dapat menyesuaikannya secara terpisah.

Paket sudah diperiksa secara statis untuk sintaks JavaScript dan konsistensi file. Fungsi SQL, RLS, dan alur penyimpanan tetap harus diuji di project Supabase tujuan sebelum digunakan untuk data pasien aktif.
