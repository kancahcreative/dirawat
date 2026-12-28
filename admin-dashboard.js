/* SiGinjal Admin — operational dashboard built on the existing Supabase schema. */
'use strict';

const sgBaseSetupNav = setupNav;
const sgBaseGo = go;
const sgBaseRenderPage = renderPage;
const sgBaseOpenApp = openApp;
const sgBaseSubmitCloudAuth = submitCloudAuth;
const sgBaseNormalizeProfile = normalizeProfile;
normalizeProfile = function(profile, email = '') {
  const normalized = sgBaseNormalizeProfile(profile, email);
  return { ...normalized, email: profile?.email || email || '', is_active: profile?.is_active !== false };
};

Object.assign(pageMeta, {
  'admin-dashboard': ['Ringkasan layanan', 'Ikhtisar aktivitas dan data SiGinjal'],
  'admin-patients': ['Data pasien', 'Profil pasien dan undangan pendaftaran'],
  'admin-visits': ['Pemeriksaan & visit', 'Jadwal, hasil pemeriksaan, dan tindak lanjut'],
  'admin-monitoring': ['Catatan harian', 'Rekam pemantauan dan skor ESAS'],
  'admin-support': ['Pendampingan', 'Catatan pendampingan dan kartu komunikasi'],
  'admin-access': ['Pengguna & relasi', 'Tenaga kesehatan, keluarga, dan penugasan']
});

var sgAdminData = {
  loaded: false, loading: false, error: '',
  profiles: [], invitations: [], visits: [], entries: [],
  supportNotes: [], communicationCards: [], careTeam: [], links: []
};
var sgAdminPinUntil = 0;
var sgAdminInviteToken = '';
var sgAdminInviteDetails = null;

function sgAdminIsActiveProfile(profile) { return profile.is_active !== false; }
function sgAdminPatientName(id) {
  const profile = sgAdminData.profiles.find(p => p.id === id);
  return profile?.full_name || profile?.name || 'Pasien tidak ditemukan';
}
function sgAdminUserName(id) {
  const profile = sgAdminData.profiles.find(p => p.id === id);
  return profile?.full_name || profile?.name || 'Pengguna tidak ditemukan';
}
function sgAdminDate(value, options) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('id-ID', options || { day: 'numeric', month: 'short', year: 'numeric' });
}
function sgAdminTime(value) {
  if (!value) return '—';
  return String(value).slice(0, 5);
}
function sgAdminStatus(value) {
  const cls = value === 'Selesai' || value === 'active' || value === 'accepted' ? 'green' :
    value === 'Dibatalkan' || value === 'cancelled' || value === 'revoked' ? 'red' :
    value === 'Terjadwal' || value === 'pending' ? 'gold' : 'blue';
  return `<span class="badge ${cls}"><span class="dot"></span>${escapeHtml(value || '—')}</span>`;
}
function sgAdminMetric(icon, label, value, note) {
  return `<article class="sg-admin-metric"><div class="sg-admin-metric-top"><span>${escapeHtml(label)}</span><span class="stat-icon">${ico(icon)}</span></div><strong>${value}</strong><small>${escapeHtml(note || '')}</small></article>`;
}
function sgAdminButton(action, label, icon, kind = 'quiet', extra = '') {
  return `<button type="button" class="sg-admin-action ${kind}" data-sga="${action}" ${extra}>${icon ? ico(icon) : ''}<span>${label}</span></button>`;
}
function sgAdminEmpty(title, detail) {
  return `<div class="sg-admin-empty"><div class="empty-icon">${ico('clipboard')}</div><b>${escapeHtml(title)}</b><p>${escapeHtml(detail)}</p></div>`;
}
function sgAdminTableEmpty(cols, label) {
  return `<tr><td colspan="${cols}" class="sg-admin-table-empty">${escapeHtml(label)}</td></tr>`;
}
function sgAdminHead(eyebrow, title, description, action = '') {
  return `<div class="page-head sg-admin-page-head"><div><div class="eyebrow">${escapeHtml(eyebrow)}</div><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p></div><div class="page-head-actions">${action}</div></div>`;
}
function sgAdminPatientOptions(selected = '') {
  return sgAdminData.profiles.filter(p => p.role === 'patient').sort((a,b) => (a.full_name||'').localeCompare(b.full_name||'', 'id')).map(p =>
    `<option value="${escapeHtml(p.id)}" ${p.id === selected ? 'selected' : ''}>${escapeHtml(p.full_name || 'Tanpa nama')}${p.is_active === false ? ' · Diarsipkan' : ''}${p.medical_record_number ? ` · ${escapeHtml(p.medical_record_number)}` : ''}</option>`
  ).join('');
}
function sgAdminNakesOptions(selected = '') {
  return sgAdminData.profiles.filter(p => p.role === 'nakes' && sgAdminIsActiveProfile(p)).sort((a,b) => (a.full_name||'').localeCompare(b.full_name||'', 'id')).map(p =>
    `<option value="${escapeHtml(p.id)}" ${p.id === selected ? 'selected' : ''}>${escapeHtml(p.full_name || 'Tanpa nama')} · ${escapeHtml(p.email || 'email tidak tersedia')}</option>`
  ).join('');
}
function sgAdminFamilyOptions(selected = '') {
  return sgAdminData.profiles.filter(p => p.role === 'family' && sgAdminIsActiveProfile(p)).sort((a,b) => (a.full_name||'').localeCompare(b.full_name||'', 'id')).map(p =>
    `<option value="${escapeHtml(p.id)}" ${p.id === selected ? 'selected' : ''}>${escapeHtml(p.full_name || 'Tanpa nama')} · ${escapeHtml(p.email || 'email tidak tersedia')}</option>`
  ).join('');
}
async function sgAdminFetchAll(table, orderColumn = 'created_at', ascending = false) {
  const all = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    let query = supabaseClient.from(table).select('*').range(from, from + pageSize - 1);
    if (orderColumn) query = query.order(orderColumn, { ascending, nullsFirst: false });
    const { data, error } = await query;
    if (error) throw new Error(`${table}: ${error.message}`);
    all.push(...(data || []));
    if (!data || data.length < pageSize) break;
  }
  return all;
}
async function loadAdminData(showToast = false) {
  if (cloudProfile?.role !== 'admin' || !cloudEnabled || !cloudReady) return;
  sgAdminData.loading = true;
  sgAdminData.error = '';
  try {
    const [profiles, invitations, visits, entries, supportNotes, communicationCards, careTeam, links] = await Promise.all([
      sgAdminFetchAll('profiles', 'created_at', false),
      sgAdminFetchAll('patient_invitations', 'created_at', false),
      sgAdminFetchAll('visit_records', 'visit_date', false),
      sgAdminFetchAll('daily_entries', 'entry_date', false),
      sgAdminFetchAll('patient_support_notes', 'created_at', false),
      sgAdminFetchAll('communication_cards', 'card_date', false),
      sgAdminFetchAll('patient_care_team', 'assigned_at', false),
      sgAdminFetchAll('patient_links', 'created_at', false)
    ]);
    Object.assign(sgAdminData, { profiles, invitations, visits, entries, supportNotes, communicationCards, careTeam, links, loaded: true });
    if (showToast) toast('Seluruh data admin berhasil diperbarui dari Supabase.');
  } catch (error) {
    console.error('SiGinjal admin data load failed:', error);
    sgAdminData.error = error.message || 'Data admin gagal dimuat.';
    if (showToast) toast(sgAdminData.error, 'error');
  } finally {
    sgAdminData.loading = false;
    if (cloudProfile?.role === 'admin' && currentPage.startsWith('admin-')) renderPage();
  }
}

setupNav = function() {
  if (cloudProfile?.role !== 'admin') return sgBaseSetupNav();
  const groups = [
    { title: 'Administrasi', items: [
      ['admin-dashboard', 'home', 'Ringkasan'],
      ['admin-patients', 'users', 'Data Pasien']
    ]},
    { title: 'Rekam Perawatan', items: [
      ['admin-visits', 'calendar', 'Pemeriksaan & Visit'],
      ['admin-monitoring', 'clipboard', 'Catatan Harian'],
      ['admin-support', 'message', 'Pendampingan']
    ]},
    { title: 'Pengelolaan Akses', items: [
      ['admin-access', 'shield', 'Pengguna & Relasi']
    ]}
  ];
  $('#navMain').innerHTML = groups.map(group => `<section class="nav-group"><div class="nav-group-title">${escapeHtml(group.title)}</div>${group.items.map(([id, icon, label]) => `<button class="nav-item nav-subitem" data-page="${id}">${ico(icon)}<span>${escapeHtml(label)}</span></button>`).join('')}</section>`).join('');
};
go = function(page) {
  if (cloudProfile?.role !== 'admin') return sgBaseGo(page);
  const allowed = ['admin-dashboard','admin-patients','admin-visits','admin-monitoring','admin-support','admin-access'];
  currentPage = allowed.includes(page) ? page : 'admin-dashboard';
  renderPage();
  $$('.nav-item').forEach(button => button.classList.toggle('active', button.dataset.page === currentPage));
  $('#topTitle').textContent = pageMeta[currentPage][0];
  $('#topCaption').textContent = pageMeta[currentPage][1];
  $('#sidebar').classList.remove('open');
  $('#overlay').classList.remove('show');
  window.scrollTo({ top: 0, behavior: 'smooth' });
};
renderPage = function() {
  if (cloudProfile?.role !== 'admin') return sgBaseRenderPage();
  const routes = {
    'admin-dashboard': renderAdminDashboard,
    'admin-patients': renderAdminPatients,
    'admin-visits': renderAdminVisits,
    'admin-monitoring': renderAdminMonitoring,
    'admin-support': renderAdminSupport,
    'admin-access': renderAdminAccess
  };
  $('#pageContent').innerHTML = routes[currentPage] ? routes[currentPage]() : renderAdminDashboard();
};
openApp = function(role = 'patient', user) {
  const isAdmin = cloudProfile?.role === 'admin' || role === 'admin';
  sgBaseOpenApp(isAdmin ? 'admin' : role, user);
  if (isAdmin) {
    currentRole = 'admin';
    go('admin-dashboard');
    loadAdminData(false);
    renderPage();
  }
};

function sgAdminConnectionNotice() {
  if (sgAdminData.error && sgAdminData.loaded) return `<div class="demo-banner">${ico('info')}<div><b>Gagal memperbarui data.</b> ${escapeHtml(sgAdminData.error)}. Data terakhir yang berhasil dimuat tetap ditampilkan.</div></div>`;
  if (!cloudReady) return `<div class="demo-banner">${ico('info')}<div><b>Database belum terhubung.</b> Masuk menggunakan akun administrator untuk melihat data.</div></div>`;
  return `<div class="cloud-status"><span class="dot"></span><span>Data operasional langsung dari Supabase · akses administrator</span><span class="sg-admin-last-sync">${sgAdminData.loaded ? 'Data termuat' : 'Memuat data'}</span></div>`;
}
function renderAdminDashboard() {
  if (sgAdminData.loading && !sgAdminData.loaded) return `${sgAdminConnectionNotice()}<div class="sg-admin-loading"><span class="sg-admin-spinner"></span><b>Memuat data layanan</b><p>Mengambil profil, pemeriksaan, dan catatan dari Supabase.</p></div>`;
  if (sgAdminData.error && !sgAdminData.loaded) return `${sgAdminHead('Administrasi', 'Ringkasan layanan', 'Data admin tidak dapat ditampilkan sebelum akses database berhasil diverifikasi.', sgAdminButton('refresh', 'Coba muat ulang', 'activity', 'primary'))}<div class="demo-banner">${ico('info')}<div><b>Gagal memuat data.</b> ${escapeHtml(sgAdminData.error)}. Pastikan SQL schema terbaru sudah dijalankan dan policy admin aktif.</div></div>`;

  const patients = sgAdminData.profiles.filter(p => p.role === 'patient');
  const activePatients = patients.filter(sgAdminIsActiveProfile);
  const nakes = sgAdminData.profiles.filter(p => p.role === 'nakes' && sgAdminIsActiveProfile(p));
  const families = sgAdminData.profiles.filter(p => p.role === 'family' && sgAdminIsActiveProfile(p));
  const scheduled = sgAdminData.visits.filter(v => v.status === 'Terjadwal');
  const todayEntries = sgAdminData.entries.filter(e => e.entry_date === today());
  const urgentEntries = sgAdminData.entries.filter(e => Array.isArray(e.flags) && e.flags.length);
  const pendingInvites = sgAdminData.invitations.filter(i => i.status === 'pending');
  const recentVisits = [...sgAdminData.visits].sort((a,b) => String(b.visit_date).localeCompare(String(a.visit_date))).slice(0,5);
  const recentPatients = [...patients].sort((a,b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0,5);
  const range = Array.from({length:7}, (_,i) => { const d = new Date(); d.setDate(d.getDate() - (6-i)); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; });
  const trend = range.map(date => ({ date, count: sgAdminData.entries.filter(e => e.entry_date === date).length }));
  const maxCount = Math.max(1, ...trend.map(d => d.count));
  const trendBars = trend.map(d => `<div class="sg-admin-bar-col"><div class="sg-admin-bar-value">${d.count || ''}</div><div class="sg-admin-bar-track"><i style="height:${d.count ? Math.max(8, d.count/maxCount*100) : 2}%"></i></div><span>${new Date(d.date+'T12:00:00').toLocaleDateString('id-ID',{weekday:'short'})}</span></div>`).join('');
  const nextVisit = [...scheduled].filter(v => v.visit_date >= today()).sort((a,b) => `${a.visit_date} ${a.visit_time||''}`.localeCompare(`${b.visit_date} ${b.visit_time||''}`))[0];
  const adminActions = `${sgAdminButton('refresh', 'Perbarui data', 'activity', 'quiet')} ${sgAdminButton('admin-pin', 'Akses edit pemeriksaan', 'lock', 'primary')}`;

  return `${sgAdminConnectionNotice()}
    ${sgAdminHead('Pusat administrasi', 'Ringkasan layanan', 'Pantau data pasien, aktivitas pemantauan, pemeriksaan, dan keterhubungan tim pendamping.', adminActions)}
    <section class="sg-admin-welcome"><div><span class="sg-admin-kicker">SISTEM PENDAMPINGAN GINJAL</span><h2>Seluruh layanan, dalam satu pandangan.</h2><p>Data diperbarui dari basis data SiGinjal. Gunakan ringkasan ini untuk melihat aktivitas dan menelusuri rekam perawatan.</p></div><div class="sg-admin-welcome-mark">${ico('activity')}</div><div class="sg-admin-welcome-foot"><span>Administrator</span><b>${escapeHtml(currentUser.name || 'Admin')}</b></div></section>
    <section class="sg-admin-metrics">
      ${sgAdminMetric('users','Pasien aktif',activePatients.length,`${patients.length-activePatients.length} pasien diarsipkan`)}
      ${sgAdminMetric('stethoscope','Tenaga kesehatan',nakes.length,'Akun nakes aktif')}
      ${sgAdminMetric('clipboard','Catatan harian',sgAdminData.entries.length,`${todayEntries.length} catatan hari ini`)}
      ${sgAdminMetric('calendar','Pemeriksaan terjadwal',scheduled.length,`${sgAdminData.visits.filter(v=>v.status==='Selesai').length} visit selesai`)}
    </section>
    <section class="sg-admin-overview-grid">
      <article class="sg-admin-panel sg-admin-activity-panel"><div class="sg-admin-panel-head"><div><span class="eyebrow">Aktivitas pemantauan</span><h3>Catatan harian</h3><p>Jumlah catatan yang tersimpan selama tujuh hari terakhir.</p></div><button class="text-link" data-page="admin-monitoring">Buka catatan ${ico('chevron')}</button></div><div class="sg-admin-chart">${trendBars}</div><div class="sg-admin-chart-foot"><span>7 hari terakhir</span><b>${trend.reduce((n,d)=>n+d.count,0)} catatan</b></div></article>
      <article class="sg-admin-panel sg-admin-attention-panel"><div class="sg-admin-panel-head"><div><span class="eyebrow">Perlu ditinjau</span><h3>Catatan bertanda perhatian</h3><p>Catatan yang memiliki tanda bahaya terpilih. Bukan diagnosis otomatis.</p></div><span class="sg-admin-attention-icon">${ico('shield')}</span></div><div class="sg-admin-attention-number">${urgentEntries.length}</div><div class="sg-admin-attention-copy">catatan dengan satu atau lebih tanda perhatian sepanjang riwayat</div><div class="sg-admin-panel-divider"></div><div class="sg-admin-inline-link"><span>${todayEntries.length} catatan masuk hari ini</span><button class="text-link" data-page="admin-monitoring">Tinjau data →</button></div></article>
    </section>
    <section class="sg-admin-lower-grid">
      <article class="sg-admin-panel"><div class="sg-admin-panel-head"><div><span class="eyebrow">Jadwal berikutnya</span><h3>Agenda pemeriksaan</h3></div><button class="text-link" data-page="admin-visits">Lihat semua →</button></div>
        ${nextVisit ? `<div class="sg-admin-next-visit"><div class="sg-admin-calendar-tile"><b>${new Date(nextVisit.visit_date+'T12:00:00').getDate()}</b><span>${new Date(nextVisit.visit_date+'T12:00:00').toLocaleDateString('id-ID',{month:'short'})}</span></div><div class="sg-admin-next-details"><b>${escapeHtml(nextVisit.visit_type)}</b><span>${escapeHtml(sgAdminPatientName(nextVisit.patient_id))}</span><small>${sgAdminTime(nextVisit.visit_time)} · ${escapeHtml(nextVisit.location || 'Lokasi belum diisi')}</small></div>${sgAdminStatus(nextVisit.status)}</div>` : sgAdminEmpty('Belum ada agenda terjadwal','Pemeriksaan yang memiliki status Terjadwal akan muncul di sini.')}
        <div class="sg-admin-panel-divider"></div><div class="sg-admin-small-stats"><div><b>${scheduled.length}</b><span>Terjadwal</span></div><div><b>${sgAdminData.visits.filter(v=>v.status==='Selesai').length}</b><span>Selesai</span></div><div><b>${sgAdminData.visits.filter(v=>v.status==='Dibatalkan').length}</b><span>Dibatalkan</span></div></div>
      </article>
      <article class="sg-admin-panel"><div class="sg-admin-panel-head"><div><span class="eyebrow">Pendaftaran</span><h3>Pasien terbaru</h3><p>${pendingInvites.length} undangan menunggu pendaftaran.</p></div><button class="text-link" data-page="admin-patients">Kelola pasien →</button></div>
        ${recentPatients.length ? `<div class="sg-admin-recent-list">${recentPatients.map(p=>`<div class="sg-admin-recent-person"><span class="sg-admin-avatar">${escapeHtml((p.full_name||'P').split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase())}</span><div><b>${escapeHtml(p.full_name||'Tanpa nama')}</b><small>${escapeHtml(p.email||'Email tidak tersedia')} · ${sgAdminDate(p.created_at)}</small></div>${p.is_active===false?'<span class="badge red">Arsip</span>':'<span class="badge green">Aktif</span>'}</div>`).join('')}</div>` : sgAdminEmpty('Belum ada pasien','Profil pasien akan muncul setelah akun melakukan pendaftaran.')}
      </article>
    </section>
    <section class="sg-admin-panel sg-admin-recent-visits"><div class="sg-admin-panel-head"><div><span class="eyebrow">Aktivitas terakhir</span><h3>Riwayat pemeriksaan</h3></div><button class="text-link" data-page="admin-visits">Buka rekam pemeriksaan →</button></div>
      <div class="sg-admin-table-wrap"><table class="sg-admin-table"><thead><tr><th>Tanggal</th><th>Pasien</th><th>Jenis pemeriksaan</th><th>Tenaga kesehatan</th><th>Status</th></tr></thead><tbody>${recentVisits.length ? recentVisits.map(v=>`<tr><td>${sgAdminDate(v.visit_date)}</td><td><b>${escapeHtml(sgAdminPatientName(v.patient_id))}</b></td><td>${escapeHtml(v.visit_type)}</td><td>${escapeHtml(v.nakes_name||'—')}</td><td>${sgAdminStatus(v.status)}</td></tr>`).join('') : sgAdminTableEmpty(5,'Belum ada data pemeriksaan.')}</tbody></table></div>
    </section>
    <p class="footer-note">Ringkasan administratif ini menampilkan data yang tersimpan. Tanda perhatian bukan penilaian klinis dan tetap perlu ditinjau tenaga kesehatan.</p>`;
}

function renderAdminPatients() {
  const patients = sgAdminData.profiles.filter(p => p.role === 'patient').sort((a,b)=>(a.full_name||'').localeCompare(b.full_name||'', 'id'));
  const activeCount = patients.filter(sgAdminIsActiveProfile).length;
  const pending = sgAdminData.invitations.filter(i => i.status === 'pending');
  const action = sgAdminButton('invite-new', 'Undang pasien', 'plus', 'primary');
  return `${sgAdminConnectionNotice()}${sgAdminHead('Administrasi data', 'Data pasien', 'Kelola profil, identitas rekam medis, status perawatan, dan undangan pendaftaran.', action)}
    <div class="sg-admin-list-summary"><div><b>${patients.length}</b><span>Total profil pasien</span></div><div><b>${activeCount}</b><span>Pasien aktif</span></div><div><b>${pending.length}</b><span>Undangan menunggu</span></div></div>
    <section class="sg-admin-panel"><div class="sg-admin-panel-head"><div><span class="eyebrow">Basis data pasien</span><h3>Daftar pasien</h3><p>Profil pasien yang sudah memiliki akun SiGinjal.</p></div><div class="sg-admin-search">${ico('info')}<input type="search" placeholder="Cari nama, email, atau no. RM" data-sg-search="patients"></div></div>
      <div class="sg-admin-table-wrap"><table class="sg-admin-table"><thead><tr><th>Pasien</th><th>No. rekam medis</th><th>Usia</th><th>Status perawatan</th><th>Akun</th><th></th></tr></thead><tbody>${patients.length ? patients.map(p=>`<tr data-sg-row="patients" data-search="${escapeHtml([p.full_name,p.email,p.medical_record_number,p.care_status].join(' ').toLowerCase())}"><td><div class="sg-admin-cell-person"><span class="sg-admin-avatar">${escapeHtml((p.full_name||'P').split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase())}</span><div><b>${escapeHtml(p.full_name||'Tanpa nama')}</b><small>${escapeHtml(p.email||'Email belum tersinkron')}</small></div></div></td><td>${escapeHtml(p.medical_record_number||'—')}</td><td>${p.age===null||p.age===undefined?'—':escapeHtml(p.age)} th</td><td>${escapeHtml(p.care_status||'Belum ditentukan')}</td><td>${p.is_active===false?sgAdminStatus('Diarsipkan'):sgAdminStatus('Aktif')}</td><td><div class="sg-admin-row-actions">${sgAdminButton('patient-edit','Edit','info','quiet',`data-id="${p.id}"`)}${sgAdminButton(p.is_active===false?'patient-restore':'patient-archive',p.is_active===false?'Pulihkan':'Arsipkan',p.is_active===false?'activity':'lock', 'quiet',`data-id="${p.id}"`)}</div></td></tr>`).join('') : sgAdminTableEmpty(6,'Belum ada profil pasien.')}</tbody></table></div>
      <div class="sg-admin-table-foot">Akun terhubung ke Supabase Auth. Data pasien tidak dihapus permanen dari panel ini; gunakan arsip agar riwayat perawatan tetap terjaga.</div>
    </section>
    <section class="sg-admin-panel sg-admin-section-gap"><div class="sg-admin-panel-head"><div><span class="eyebrow">Pendaftaran akun</span><h3>Undangan pasien</h3><p>Undangan menghasilkan tautan pendaftaran pribadi yang dapat dikirimkan kepada pasien.</p></div></div>
      <div class="sg-admin-table-wrap"><table class="sg-admin-table"><thead><tr><th>Nama</th><th>Email tujuan</th><th>Dibuat</th><th>Status</th><th></th></tr></thead><tbody>${sgAdminData.invitations.length ? sgAdminData.invitations.map(i=>`<tr><td><b>${escapeHtml(i.full_name)}</b></td><td>${escapeHtml(i.email)}</td><td>${sgAdminDate(i.created_at)}</td><td>${sgAdminStatus(i.status)}</td><td><div class="sg-admin-row-actions">${i.status==='pending'?sgAdminButton('invite-copy','Salin tautan','copy','quiet',`data-id="${i.id}"`):''}${i.status==='pending'?sgAdminButton('invite-cancel','Batalkan','trash','quiet',`data-id="${i.id}"`):''}</div></td></tr>`).join('') : sgAdminTableEmpty(5,'Belum ada undangan pasien.')}</tbody></table></div>
      <div class="sg-admin-table-foot">Pasien membuat kata sandinya sendiri melalui tautan undangan. Dashboard tidak menyimpan atau mengirim kata sandi.</div>
    </section>`;
}

function renderAdminVisits() {
  const visits = [...sgAdminData.visits].sort((a,b)=>`${b.visit_date} ${b.visit_time||''}`.localeCompare(`${a.visit_date} ${a.visit_time||''}`));
  const action = `${sgAdminButton('admin-pin', 'Verifikasi PIN edit', 'lock', 'quiet')} ${sgAdminButton('visit-new', 'Tambah pemeriksaan', 'plus', 'primary')}`;
  return `${sgAdminConnectionNotice()}${sgAdminHead('Rekam perawatan', 'Pemeriksaan & visit', 'Seluruh jadwal, hasil pemeriksaan, tanda vital, catatan, dan tindak lanjut pasien.', action)}
    <div class="sg-admin-list-summary"><div><b>${visits.length}</b><span>Total pemeriksaan</span></div><div><b>${visits.filter(v=>v.status==='Terjadwal').length}</b><span>Terjadwal</span></div><div><b>${visits.filter(v=>v.status==='Selesai').length}</b><span>Selesai</span></div></div>
    <section class="sg-admin-panel"><div class="sg-admin-panel-head"><div><span class="eyebrow">Rekam pemeriksaan</span><h3>Daftar pemeriksaan</h3><p>Data berdasarkan seluruh pasien di database.</p></div><div class="sg-admin-search">${ico('info')}<input type="search" placeholder="Cari pasien, jenis, atau tenaga kesehatan" data-sg-search="visits"></div></div>
      <div class="sg-admin-table-wrap"><table class="sg-admin-table"><thead><tr><th>Tanggal / waktu</th><th>Pasien</th><th>Pemeriksaan</th><th>Tenaga kesehatan</th><th>Status</th><th></th></tr></thead><tbody>${visits.length ? visits.map(v=>`<tr data-sg-row="visits" data-search="${escapeHtml([sgAdminPatientName(v.patient_id),v.visit_type,v.nakes_name,v.location,v.status].join(' ').toLowerCase())}"><td><b>${sgAdminDate(v.visit_date)}</b><small>${sgAdminTime(v.visit_time)}</small></td><td>${escapeHtml(sgAdminPatientName(v.patient_id))}</td><td><b>${escapeHtml(v.visit_type)}</b><small>${escapeHtml(v.location||'Lokasi belum diisi')}</small></td><td>${escapeHtml(v.nakes_name||'—')}</td><td>${sgAdminStatus(v.status)}</td><td><div class="sg-admin-row-actions">${sgAdminButton('visit-edit','Detail / edit','info','quiet',`data-id="${v.id}"`)}${sgAdminButton('visit-delete','Hapus','trash','quiet',`data-id="${v.id}"`)}</div></td></tr>`).join('') : sgAdminTableEmpty(6,'Belum ada data pemeriksaan.')}</tbody></table></div>
    </section>`;
}

function renderAdminMonitoring() {
  const entries = [...sgAdminData.entries].sort((a,b)=>String(b.entry_date).localeCompare(String(a.entry_date)));
  const flagged = entries.filter(e => (e.flags||[]).length).length;
  const action = sgAdminButton('entry-new', 'Tambah catatan', 'plus', 'primary');
  return `${sgAdminConnectionNotice()}${sgAdminHead('Rekam pemantauan', 'Catatan harian', 'Telusuri catatan ESAS, tanda perhatian, checklist, berat badan, cairan, dan keluhan.', action)}
    <div class="sg-admin-list-summary"><div><b>${entries.length}</b><span>Total catatan</span></div><div><b>${entries.filter(e=>e.entry_date===today()).length}</b><span>Masuk hari ini</span></div><div><b>${flagged}</b><span>Memiliki tanda perhatian</span></div></div>
    <section class="sg-admin-panel"><div class="sg-admin-panel-head"><div><span class="eyebrow">Pemantauan pasien</span><h3>Riwayat catatan harian</h3><p>Nilai ESAS menampilkan skor yang dimasukkan pasien, bukan interpretasi klinis otomatis.</p></div><div class="sg-admin-search">${ico('info')}<input type="search" placeholder="Cari nama, tanggal, atau keluhan" data-sg-search="entries"></div></div>
      <div class="sg-admin-table-wrap"><table class="sg-admin-table"><thead><tr><th>Tanggal</th><th>Pasien</th><th>Skor ESAS rata-rata*</th><th>Berat / cairan</th><th>Tanda perhatian</th><th></th></tr></thead><tbody>${entries.length ? entries.map(e=>{const scores=Object.values(e.scores||{}).map(Number);const avg=scores.length?(scores.reduce((a,b)=>a+b,0)/scores.length).toFixed(1):'—';return `<tr data-sg-row="entries" data-search="${escapeHtml([sgAdminPatientName(e.patient_id),e.entry_date,e.complaint,(e.flags||[]).join(' ')].join(' ').toLowerCase())}"><td><b>${sgAdminDate(e.entry_date)}</b></td><td>${escapeHtml(sgAdminPatientName(e.patient_id))}</td><td><span class="sg-admin-score">${avg}<small>/10</small></span></td><td>${e.weight_kg??'—'} kg<small>${e.fluid_ml??'—'} ml</small></td><td>${(e.flags||[]).length?`<span class="badge red">${e.flags.length} tanda</span>`:'<span class="muted">Tidak ada</span>'}</td><td><div class="sg-admin-row-actions">${sgAdminButton('entry-edit','Lihat / edit','info','quiet',`data-id="${e.id}"`)}${sgAdminButton('entry-delete','Hapus','trash','quiet',`data-id="${e.id}"`)}</div></td></tr>`}).join('') : sgAdminTableEmpty(6,'Belum ada catatan harian.')}</tbody></table></div><div class="sg-admin-table-foot">*Rata-rata aritmetika dari skor gejala yang tersimpan. Tidak digunakan sebagai diagnosis maupun keputusan perawatan.</div>
    </section>`;
}

function renderAdminSupport() {
  const notes = [...sgAdminData.supportNotes].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));
  const cards = [...sgAdminData.communicationCards].sort((a,b)=>String(b.card_date).localeCompare(String(a.card_date)));
  return `${sgAdminConnectionNotice()}${sgAdminHead('Pendampingan pasien', 'Pendampingan', 'Kelola catatan pendampingan serta kartu komunikasi yang disimpan pasien dan tim pendamping.', '')}
    <section class="sg-admin-panel"><div class="sg-admin-panel-head"><div><span class="eyebrow">Catatan pendampingan</span><h3>Catatan tim</h3><p>Catatan tersimpan berdasarkan bagian pendampingan yang dipilih pembuatnya.</p></div>${sgAdminButton('support-new','Tambah catatan','plus','primary')}</div>
      <div class="sg-admin-table-wrap"><table class="sg-admin-table"><thead><tr><th>Waktu</th><th>Pasien</th><th>Bagian</th><th>Penulis</th><th>Catatan</th><th></th></tr></thead><tbody>${notes.length?notes.map(n=>`<tr><td>${sgAdminDate(n.created_at)}</td><td>${escapeHtml(sgAdminPatientName(n.patient_id))}</td><td>${escapeHtml(n.section_key)}</td><td>${escapeHtml(sgAdminUserName(n.author_id))}</td><td class="sg-admin-note-cell">${escapeHtml(n.body)}</td><td><div class="sg-admin-row-actions">${sgAdminButton('support-edit','Edit','info','quiet',`data-id="${n.id}"`)}${sgAdminButton('support-delete','Hapus','trash','quiet',`data-id="${n.id}"`)}</div></td></tr>`).join(''):sgAdminTableEmpty(6,'Belum ada catatan pendampingan.')}</tbody></table></div>
    </section>
    <section class="sg-admin-panel sg-admin-section-gap"><div class="sg-admin-panel-head"><div><span class="eyebrow">Persiapan konsultasi</span><h3>Kartu komunikasi</h3><p>Hal yang ingin disampaikan pasien kepada tenaga kesehatan.</p></div>${sgAdminButton('card-new','Tambah kartu','plus','primary')}</div>
      <div class="sg-admin-table-wrap"><table class="sg-admin-table"><thead><tr><th>Tanggal</th><th>Pasien</th><th>Keluhan utama</th><th>Pertanyaan</th><th>Dukungan</th><th></th></tr></thead><tbody>${cards.length?cards.map(c=>`<tr><td>${sgAdminDate(c.card_date)}</td><td>${escapeHtml(c.patient_name||sgAdminPatientName(c.patient_id))}</td><td class="sg-admin-note-cell">${escapeHtml(c.main_concern||'—')}</td><td class="sg-admin-note-cell">${escapeHtml(c.questions||'—')}</td><td class="sg-admin-note-cell">${escapeHtml(c.support_needed||'—')}</td><td><div class="sg-admin-row-actions">${sgAdminButton('card-edit','Edit','info','quiet',`data-id="${c.id}"`)}${sgAdminButton('card-delete','Hapus','trash','quiet',`data-id="${c.id}"`)}</div></td></tr>`).join(''):sgAdminTableEmpty(6,'Belum ada kartu komunikasi.')}</tbody></table></div>
    </section>`;
}

function renderAdminAccess() {
  const staff = sgAdminData.profiles.filter(p => ['patient','nakes','family'].includes(p.role));
  const assignments = [...sgAdminData.careTeam].sort((a,b)=>String(b.assigned_at).localeCompare(String(a.assigned_at)));
  const links = [...sgAdminData.links].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));
  return `${sgAdminConnectionNotice()}${sgAdminHead('Pengelolaan akses', 'Pengguna & relasi', 'Atur peran pengguna, penugasan tenaga kesehatan, dan hubungan akun keluarga dengan pasien.', '')}
    <section class="sg-admin-panel"><div class="sg-admin-panel-head"><div><span class="eyebrow">Pengguna terdaftar</span><h3>Akun & peran pengguna</h3><p>Kelola peran pasien, tenaga kesehatan, dan keluarga. Akun Auth dibuat melalui proses pendaftaran tepercaya.</p></div></div>
      <div class="sg-admin-table-wrap"><table class="sg-admin-table"><thead><tr><th>Nama pengguna</th><th>Email</th><th>Peran</th><th>Status akun</th><th></th></tr></thead><tbody>${staff.length?staff.map(p=>`<tr><td><b>${escapeHtml(p.full_name||'Tanpa nama')}</b></td><td>${escapeHtml(p.email||'—')}</td><td>${escapeHtml(p.role==='nakes'?'Tenaga kesehatan':p.role==='family'?'Keluarga':'Pasien')}</td><td>${p.is_active===false?sgAdminStatus('Diarsipkan'):sgAdminStatus('Aktif')}</td><td><div class="sg-admin-row-actions">${sgAdminButton('role-edit','Ubah peran','info','quiet',`data-id="${p.id}"`)}${sgAdminButton(p.is_active===false?'user-restore':'user-archive',p.is_active===false?'Aktifkan':'Nonaktifkan',p.is_active===false?'activity':'lock','quiet',`data-id="${p.id}"`)}</div></td></tr>`).join(''):sgAdminTableEmpty(5,'Belum ada akun pengguna.')}</tbody></table></div>
    </section>
    <section class="sg-admin-panel sg-admin-section-gap"><div class="sg-admin-panel-head"><div><span class="eyebrow">Tim perawatan</span><h3>Penugasan tenaga kesehatan</h3><p>Database membatasi satu penugasan nakes aktif untuk satu pasien dan sebaliknya.</p></div>${sgAdminButton('team-new','Tambah penugasan','plus','primary')}</div>
      <div class="sg-admin-table-wrap"><table class="sg-admin-table"><thead><tr><th>Pasien</th><th>Tenaga kesehatan</th><th>Tanggal ditugaskan</th><th>Status</th><th></th></tr></thead><tbody>${assignments.length?assignments.map(a=>`<tr><td>${escapeHtml(sgAdminPatientName(a.patient_id))}</td><td>${escapeHtml(sgAdminUserName(a.professional_id))}</td><td>${sgAdminDate(a.assigned_at)}</td><td>${a.active?sgAdminStatus('Aktif'):sgAdminStatus('Nonaktif')}</td><td><div class="sg-admin-row-actions">${sgAdminButton('team-toggle',a.active?'Nonaktifkan':'Aktifkan',a.active?'lock':'activity','quiet',`data-id="${a.id}"`)}${sgAdminButton('team-delete','Hapus','trash','quiet',`data-id="${a.id}"`)}</div></td></tr>`).join(''):sgAdminTableEmpty(5,'Belum ada penugasan nakes.')}</tbody></table></div>
    </section>
    <section class="sg-admin-panel sg-admin-section-gap"><div class="sg-admin-panel-head"><div><span class="eyebrow">Akses keluarga</span><h3>Relasi pasien & keluarga</h3><p>Kelola akses akun keluarga berdasarkan persetujuan dan verifikasi.</p></div>${sgAdminButton('link-new','Hubungkan keluarga','plus','primary')}</div>
      <div class="sg-admin-table-wrap"><table class="sg-admin-table"><thead><tr><th>Pasien</th><th>Akun keluarga</th><th>Hubungan</th><th>Status</th><th></th></tr></thead><tbody>${links.length?links.map(l=>`<tr><td>${escapeHtml(sgAdminPatientName(l.patient_id))}</td><td>${escapeHtml(sgAdminUserName(l.viewer_id))}</td><td>${escapeHtml(l.relationship)}</td><td>${sgAdminStatus(l.status)}</td><td><div class="sg-admin-row-actions">${sgAdminButton('link-toggle','Ubah status','info','quiet',`data-id="${l.id}"`)}${sgAdminButton('link-delete','Hapus','trash','quiet',`data-id="${l.id}"`)}</div></td></tr>`).join(''):sgAdminTableEmpty(5,'Belum ada relasi keluarga.')}</tbody></table></div>
    </section>`;
}

function sgAdminModal(content, wide = false) {
  $('#modalRoot').innerHTML = `<div class="modal-backdrop"><div class="modal sg-admin-modal ${wide?'wide':''}">${content}</div></div>`;
  $$('[data-sga-close]', $('#modalRoot')).forEach(close => { close.onclick = () => { $('#modalRoot').innerHTML = ''; }; });
}
function sgAdminModalHead(eyebrow, title, description) {
  return `<div class="modal-head"><div><div class="eyebrow">${escapeHtml(eyebrow)}</div><h2>${escapeHtml(title)}</h2><p>${escapeHtml(description)}</p></div><button type="button" class="modal-close" data-sga-close aria-label="Tutup">×</button></div>`;
}
function openAdminInviteModal() {
  sgAdminModal(`${sgAdminModalHead('Pendaftaran pasien','Buat undangan pasien','Undangan akan menghasilkan tautan pendaftaran. Pasien menentukan kata sandinya sendiri.')}
    <form id="sgInviteForm"><div class="form-grid">
      <div class="field full"><label>Nama lengkap pasien</label><input name="full_name" required maxlength="160" placeholder="Nama sesuai identitas"></div>
      <div class="field full"><label>Email pasien</label><input name="email" type="email" required maxlength="254" placeholder="nama@email.com"></div>
      <div class="field"><label>Usia</label><input name="age" type="number" min="0" max="120" placeholder="Tahun"></div>
      <div class="field"><label>Jenis kelamin</label><select name="gender"><option value="">Belum diisi</option><option>Perempuan</option><option>Laki-laki</option></select></div>
      <div class="field"><label>No. rekam medis</label><input name="medical_record_number" placeholder="Opsional"></div>
      <div class="field"><label>Status perawatan</label><select name="care_status"><option>Belum ditentukan</option><option>Hemodialisa</option><option>CAPD</option><option>Tanpa cuci darah</option></select></div>
    </div><div class="sg-admin-modal-note">Tautan undangan berlaku sampai pasien menyelesaikan pendaftaran atau administrator membatalkannya. Jangan bagikan tautan kepada orang yang tidak berwenang.</div><div class="form-footer"><button type="button" class="btn secondary" data-sga-close>Batal</button><button type="submit" class="btn">Buat undangan →</button></div></form>`);
}
function openAdminPatientEdit(id) {
  const p = sgAdminData.profiles.find(x=>x.id===id);
  if (!p) return;
  sgAdminModal(`${sgAdminModalHead('Data pasien','Edit profil pasien','Perbarui data identitas dan informasi perawatan. Riwayat pemeriksaan tidak ikut diubah.')}
    <form id="sgPatientForm"><input type="hidden" name="id" value="${escapeHtml(p.id)}"><div class="form-grid">
      <div class="field full"><label>Nama lengkap</label><input name="full_name" required value="${escapeHtml(p.full_name||'')}"></div>
      <div class="field full"><label>Email akun</label><input value="${escapeHtml(p.email||'')}" disabled><small class="muted">Email autentikasi dikelola oleh Supabase Auth.</small></div>
      <div class="field"><label>Usia</label><input name="age" type="number" min="0" max="120" value="${p.age??''}"></div>
      <div class="field"><label>Jenis kelamin</label><select name="gender"><option value="">Belum diisi</option><option ${p.gender==='Perempuan'?'selected':''}>Perempuan</option><option ${p.gender==='Laki-laki'?'selected':''}>Laki-laki</option></select></div>
      <div class="field"><label>No. rekam medis</label><input name="medical_record_number" value="${escapeHtml(p.medical_record_number||'')}"></div>
      <div class="field"><label>Status perawatan</label><select name="care_status">${['Belum ditentukan','Hemodialisa','CAPD','Tanpa cuci darah'].map(s=>`<option ${p.care_status===s?'selected':''}>${s}</option>`).join('')}</select></div>
      <div class="field"><label>Berat kering (kg)</label><input name="dry_weight_kg" type="number" step="0.1" value="${p.dry_weight_kg??''}"></div>
      <div class="field"><label>Batas cairan (ml)</label><input name="fluid_limit_ml" type="number" value="${p.fluid_limit_ml??''}"></div>
      <div class="field full"><label>Alamat</label><textarea name="address">${escapeHtml(p.address||'')}</textarea></div>
    </div><div class="form-footer"><button type="button" class="btn secondary" data-sga-close>Batal</button><button type="submit" class="btn">Simpan perubahan</button></div></form>`);
}
async function ensureAdminPin() {
  if (sgAdminPinUntil > Date.now()) return true;
  return new Promise(resolve => {
    sgAdminModal(`${sgAdminModalHead('Konfirmasi akses klinis','Verifikasi PIN Nakes','Perubahan data pemeriksaan memerlukan PIN yang sudah disetel untuk akun administrator.')}
      <form id="sgAdminPinForm"><div class="field"><label>PIN Nakes</label><input name="pin" type="password" inputmode="numeric" autocomplete="one-time-code" required autofocus placeholder="Masukkan PIN"></div><div class="sg-admin-modal-note">Verifikasi berlaku sementara sesuai masa grant yang ditetapkan database.</div><div class="form-footer"><button type="button" class="btn secondary" id="sgAdminPinCancel">Batal</button><button type="submit" class="btn">Verifikasi</button></div></form>`);
    $('#sgAdminPinCancel').onclick = () => { $('#modalRoot').innerHTML=''; resolve(false); };
    $('#sgAdminPinForm').onsubmit = async e => {
      e.preventDefault(); const button=e.currentTarget.querySelector('button[type=submit]'); button.disabled=true;
      try {
        const {data,error}=await supabaseClient.rpc('verify_nakes_pin',{p_pin:new FormData(e.currentTarget).get('pin')});
        if(error) throw error;
        if(data!==true) throw new Error('PIN tidak sesuai atau belum disetel.');
        sgAdminPinUntil=Date.now()+9*60*1000; $('#modalRoot').innerHTML=''; toast('Akses edit pemeriksaan berhasil diverifikasi.'); resolve(true);
      } catch(err) { toast(err.message||'Verifikasi PIN gagal.','error'); button.disabled=false; }
    };
  });
}
function openAdminVisitEditor(id) {
  const v = id ? sgAdminData.visits.find(x=>x.id===id) : null;
  if (id && !v) return;
  const values = v || { patient_id: sgAdminData.profiles.find(p=>p.role==='patient'&&p.is_active!==false)?.id||'', visit_type:'Kunjungan Rumah', visit_date:today(), visit_time:'10:00', status:'Terjadwal', location:'', nakes_name:'', preparation:{done:0,total:4}, note:'', vitals:{}, result:'', followup:'' };
  const vitals=values.vitals||{};
  sgAdminModal(`${sgAdminModalHead('Rekam pemeriksaan',v?'Edit pemeriksaan':'Tambah pemeriksaan','Catat jadwal, pemeriksaan, tanda vital, hasil, dan tindak lanjut.')}
    <form id="sgVisitForm"><input type="hidden" name="id" value="${escapeHtml(values.id||'')}"><div class="form-grid">
      <div class="field full"><label>Pasien</label><select name="patient_id" required>${sgAdminPatientOptions(values.patient_id)}</select></div>
      <div class="field"><label>Jenis pemeriksaan</label><select name="visit_type"><option ${values.visit_type==='Kunjungan Rumah'?'selected':''}>Kunjungan Rumah</option><option ${values.visit_type==='Kontrol Rumah Sakit'?'selected':''}>Kontrol Rumah Sakit</option><option ${values.visit_type==='Telekonsultasi'?'selected':''}>Telekonsultasi</option><option ${values.visit_type==='Pemeriksaan Lain'?'selected':''}>Pemeriksaan Lain</option></select></div>
      <div class="field"><label>Status</label><select name="status">${['Terjadwal','Selesai','Dibatalkan'].map(s=>`<option ${values.status===s?'selected':''}>${s}</option>`).join('')}</select></div>
      <div class="field"><label>Tanggal</label><input type="date" name="visit_date" required value="${escapeHtml(values.visit_date||today())}"></div>
      <div class="field"><label>Waktu</label><input type="time" name="visit_time" value="${escapeHtml(sgAdminTime(values.visit_time)==='—'?'':sgAdminTime(values.visit_time))}"></div>
      <div class="field"><label>Lokasi</label><input name="location" value="${escapeHtml(values.location||'')}"></div>
      <div class="field"><label>Nama tenaga kesehatan</label><input name="nakes_name" value="${escapeHtml(values.nakes_name||'')}"></div>
      <div class="field"><label>Persiapan selesai</label><input type="number" min="0" name="prep_done" value="${values.preparation?.done??0}"></div>
      <div class="field"><label>Total persiapan</label><input type="number" min="0" name="prep_total" value="${values.preparation?.total??4}"></div>
      <div class="field"><label>Tekanan darah</label><input name="bp" value="${escapeHtml(vitals.bp||'')}" placeholder="Contoh: 120/80 mmHg"></div>
      <div class="field"><label>Nadi</label><input name="pulse" value="${escapeHtml(vitals.pulse||'')}" placeholder="x/menit"></div>
      <div class="field"><label>Frekuensi napas</label><input name="rr" value="${escapeHtml(vitals.rr||'')}" placeholder="x/menit"></div>
      <div class="field"><label>Suhu</label><input name="temp" value="${escapeHtml(vitals.temp||'')}" placeholder="°C"></div>
      <div class="field"><label>SpO₂</label><input name="spo2" value="${escapeHtml(vitals.spo2||'')}" placeholder="%"></div>
      <div class="field"><label>Berat badan</label><input name="weight" value="${escapeHtml(vitals.weight||'')}" placeholder="kg"></div>
      <div class="field full"><label>Catatan pemeriksaan</label><textarea name="note">${escapeHtml(values.note||'')}</textarea></div>
      <div class="field full"><label>Hasil pemeriksaan</label><textarea name="result">${escapeHtml(values.result||'')}</textarea></div>
      <div class="field full"><label>Tindak lanjut</label><textarea name="followup">${escapeHtml(values.followup||'')}</textarea></div>
    </div><div class="form-footer"><button type="button" class="btn secondary" data-sga-close>Batal</button><button type="submit" class="btn">Simpan pemeriksaan</button></div></form>`, true);
}
function openAdminEntryEditor(id) {
  const entry=id?sgAdminData.entries.find(x=>x.id===id):null;
  if(id&&!entry)return;
  const e=entry||{patient_id:sgAdminData.profiles.find(p=>p.role==='patient'&&p.is_active!==false)?.id||'',entry_date:today(),scores:{},flags:[],checks:[],dialysis_status:'',swelling_level:'',weight_kg:'',fluid_ml:'',sleep_hours:'',complaint:''};
  const scoreFields=symptomDefs.map(([key,label,help])=>`<div class="field"><label>${escapeHtml(label)}</label><input type="number" min="0" max="10" name="score_${key}" value="${e.scores?.[key]??0}"><small class="muted">0–10</small></div>`).join('');
  const flagFields=redFlags.map(flag=>`<label class="sg-admin-check"><input type="checkbox" name="flags" value="${escapeHtml(flag)}" ${(e.flags||[]).includes(flag)?'checked':''}><span>${escapeHtml(flag)}</span></label>`).join('');
  const checkFields=dailyChecks.map(item=>`<label class="sg-admin-check"><input type="checkbox" name="checks" value="${escapeHtml(item)}" ${(e.checks||[]).includes(item)?'checked':''}><span>${escapeHtml(item)}</span></label>`).join('');
  sgAdminModal(`${sgAdminModalHead('Rekam pemantauan',entry?'Edit catatan harian':'Tambah catatan harian','Perubahan akan tersimpan pada rekam harian pasien di Supabase.')}
    <form id="sgEntryForm"><input type="hidden" name="id" value="${escapeHtml(e.id||'')}"><div class="form-grid">
      <div class="field full"><label>Pasien</label><select name="patient_id" required>${sgAdminPatientOptions(e.patient_id)}</select></div>
      <div class="field full"><label>Tanggal catatan</label><input type="date" name="entry_date" required max="${today()}" value="${escapeHtml(e.entry_date||today())}"></div>
      <div class="field full"><label>Skor gejala ESAS</label><div class="sg-admin-score-grid">${scoreFields}</div></div>
      <div class="field full"><label>Tanda bahaya yang dilaporkan</label><div class="sg-admin-check-grid">${flagFields}</div></div>
      <div class="field full"><label>Checklist harian</label><div class="sg-admin-check-grid">${checkFields}</div></div>
      <div class="field"><label>Status cuci darah</label><input name="dialysis_status" value="${escapeHtml(e.dialysis_status||'')}"></div>
      <div class="field"><label>Tingkat bengkak</label><input name="swelling_level" value="${escapeHtml(e.swelling_level||'')}"></div>
      <div class="field"><label>Berat badan (kg)</label><input type="number" step="0.1" name="weight_kg" value="${e.weight_kg??''}"></div>
      <div class="field"><label>Total cairan (ml)</label><input type="number" name="fluid_ml" value="${e.fluid_ml??''}"></div>
      <div class="field"><label>Durasi tidur (jam)</label><input type="number" step="0.1" name="sleep_hours" value="${e.sleep_hours??''}"></div>
      <div class="field full"><label>Keluhan tambahan</label><textarea name="complaint">${escapeHtml(e.complaint||'')}</textarea></div>
    </div><div class="sg-admin-modal-note">Catatan yang dibuat administrator harus mencerminkan informasi yang benar-benar disampaikan atau didokumentasikan. Jangan mengisi nilai klinis berdasarkan perkiraan.</div><div class="form-footer"><button type="button" class="btn secondary" data-sga-close>Batal</button><button type="submit" class="btn">Simpan catatan</button></div></form>`, true);
}
function openAdminSupportEditor(id) {
  const n=id?sgAdminData.supportNotes.find(x=>x.id===id):null;
  if(id&&!n)return;
  const patients=sgAdminPatientOptions(n?.patient_id||'');
  sgAdminModal(`${sgAdminModalHead('Pendampingan','Catatan pendampingan',n?'Perbarui isi catatan pendampingan.':'Tambahkan catatan untuk pasien yang dipilih.')}
    <form id="sgSupportForm"><input type="hidden" name="id" value="${escapeHtml(n?.id||'')}"><div class="field"><label>Pasien</label><select name="patient_id" required>${patients}</select></div><div class="field"><label>Bagian</label><select name="section_key">${[['pendampingan','Pendampingan'],['spiritual','Spiritual dan emosional'],['dialisis','Keputusan dialisis'],['akhir','Akhir hidup']].map(([k,l])=>`<option value="${k}" ${n?.section_key===k?'selected':''}>${l}</option>`).join('')}</select></div><div class="field"><label>Isi catatan</label><textarea name="body" required maxlength="5000" rows="6">${escapeHtml(n?.body||'')}</textarea></div><div class="form-footer"><button type="button" class="btn secondary" data-sga-close>Batal</button><button class="btn" type="submit">Simpan catatan</button></div></form>`);
}
function openAdminCardEditor(id) {
  const c=id?sgAdminData.communicationCards.find(x=>x.id===id):null;
  if(id&&!c)return;
  sgAdminModal(`${sgAdminModalHead('Persiapan konsultasi','Kartu komunikasi',c?'Perbarui kartu komunikasi pasien.':'Buat kartu komunikasi baru untuk pasien.')}
    <form id="sgCardForm"><input type="hidden" name="id" value="${escapeHtml(c?.id||'')}"><div class="field"><label>Pasien</label><select name="patient_id" required>${sgAdminPatientOptions(c?.patient_id||'')}</select></div><div class="field"><label>Nama pada kartu</label><input name="patient_name" value="${escapeHtml(c?.patient_name||'')}" placeholder="Otomatis menggunakan nama pasien bila kosong"></div><div class="field"><label>Tanggal</label><input type="date" name="card_date" required value="${escapeHtml(c?.card_date||today())}"></div><div class="field"><label>Hal yang paling mengganggu</label><textarea name="main_concern">${escapeHtml(c?.main_concern||'')}</textarea></div><div class="field"><label>Pertanyaan untuk tenaga kesehatan</label><textarea name="questions">${escapeHtml(c?.questions||'')}</textarea></div><div class="field"><label>Dukungan yang dibutuhkan</label><textarea name="support_needed">${escapeHtml(c?.support_needed||'')}</textarea></div><div class="form-footer"><button type="button" class="btn secondary" data-sga-close>Batal</button><button class="btn" type="submit">Simpan kartu</button></div></form>`);
  const select=$('#sgCardForm select[name=patient_id]');
  select.addEventListener('change',()=>{const p=sgAdminData.profiles.find(x=>x.id===select.value);const field=$('#sgCardForm [name=patient_name]');if(field&&!field.value)field.value=p?.full_name||'';});
}
function openAdminRoleEditor(id) {
  const p=sgAdminData.profiles.find(x=>x.id===id); if(!p)return;
  sgAdminModal(`${sgAdminModalHead('Pengelolaan akun','Ubah peran pengguna','Pastikan perubahan peran telah disetujui. Peran admin tidak dapat diubah dari halaman ini.')}
    <form id="sgRoleForm"><input type="hidden" name="id" value="${p.id}"><div class="field"><label>Pengguna</label><input value="${escapeHtml(p.full_name||'')} · ${escapeHtml(p.email||'')}" disabled></div><div class="field"><label>Peran</label><select name="role" ${p.role==='admin'?'disabled':''}>${['patient','nakes','family'].map(r=>`<option value="${r}" ${p.role===r?'selected':''}>${r==='patient'?'Pasien':r==='nakes'?'Tenaga kesehatan':'Keluarga'}</option>`).join('')}</select></div><div class="sg-admin-modal-note">Akun harus sudah ada di Supabase Auth. Mengubah peran akan mengubah akses fitur yang dapat dibuka pengguna.</div><div class="form-footer"><button type="button" class="btn secondary" data-sga-close>Batal</button><button type="submit" class="btn" ${p.role==='admin'?'disabled':''}>Simpan peran</button></div></form>`);
}
function openAdminTeamEditor() {
  sgAdminModal(`${sgAdminModalHead('Tim perawatan','Tambah penugasan nakes','Pilih satu pasien dan satu tenaga kesehatan yang aktif.')}
    <form id="sgTeamForm"><div class="field"><label>Pasien</label><select name="patient_id" required>${sgAdminPatientOptions()}</select></div><div class="field"><label>Tenaga kesehatan</label><select name="professional_id" required><option value="">Pilih tenaga kesehatan</option>${sgAdminNakesOptions()}</select></div><div class="sg-admin-modal-note">Satu nakes aktif hanya dapat ditugaskan kepada satu pasien pada waktu yang sama. Nonaktifkan penugasan lama terlebih dahulu bila terjadi konflik.</div><div class="form-footer"><button type="button" class="btn secondary" data-sga-close>Batal</button><button type="submit" class="btn">Simpan penugasan</button></div></form>`);
}
function openAdminLinkEditor() {
  sgAdminModal(`${sgAdminModalHead('Akses keluarga','Hubungkan akun keluarga','Buat relasi hanya setelah identitas dan persetujuan keluarga diverifikasi.')}
    <form id="sgLinkForm"><div class="field"><label>Pasien</label><select name="patient_id" required>${sgAdminPatientOptions()}</select></div><div class="field"><label>Akun keluarga</label><select name="viewer_id" required><option value="">Pilih akun keluarga</option>${sgAdminFamilyOptions()}</select></div><div class="field"><label>Hubungan</label><input name="relationship" required maxlength="80" placeholder="Contoh: Anak, pasangan"></div><div class="field"><label>Status relasi</label><select name="status"><option value="pending">Menunggu verifikasi</option><option value="active">Aktif</option></select></div><div class="form-footer"><button type="button" class="btn secondary" data-sga-close>Batal</button><button type="submit" class="btn">Simpan relasi</button></div></form>`);
}

async function sgAdminRefresh() { await loadAdminData(true); }
async function sgAdminSave(form, handler) {
  const button=form.querySelector('button[type=submit]'); if(button)button.disabled=true;
  try { await handler(new FormData(form)); $('#modalRoot').innerHTML=''; await loadAdminData(false); toast('Perubahan berhasil disimpan ke Supabase.'); }
  catch(error) { console.error(error); toast(error.message||'Perubahan gagal disimpan. Periksa koneksi dan izin database.','error'); if(button)button.disabled=false; }
}
async function sgAdminDelete(table, id, label, extraColumn = 'id') {
  if (!confirm(`Hapus ${label} ini dari database? Tindakan ini tidak dapat dibatalkan.`)) return;
  try { const {error}=await supabaseClient.from(table).delete().eq(extraColumn,id); if(error)throw error; await loadAdminData(false); toast(`${label} berhasil dihapus.`); }
  catch(error) { console.error(error); toast(error.message||`${label} gagal dihapus.`,'error'); }
}
async function sgAdminArchiveUser(id, active) {
  const user=sgAdminData.profiles.find(p=>p.id===id); if(!user)return;
  const action=active?'mengaktifkan kembali':'menonaktifkan';
  if(!confirm(`Yakin ${action} akun ${user.full_name||'pengguna'}? ${active?'Akun dapat masuk kembali.':'Akses aplikasi akan diblokir, tetapi data tetap disimpan.'}`))return;
  try { const {error}=await supabaseClient.from('profiles').update({is_active:active,updated_at:new Date().toISOString()}).eq('id',id);if(error)throw error;await loadAdminData(false);toast(`Akun ${active?'diaktifkan':'dinonaktifkan'}.`); }
  catch(error) { console.error(error);toast(error.message||'Status akun gagal diubah.','error'); }
}
async function sgAdminArchivePatient(id, active) {
  const p=sgAdminData.profiles.find(x=>x.id===id); if(!p)return;
  const action=active?'memulihkan':'mengarsipkan';
  if(!confirm(`Yakin ${action} akun ${p.full_name||'pasien'}? ${active?'Akun akan aktif kembali.':'Pasien tidak dapat masuk melalui aplikasi, tetapi riwayat perawatan tetap disimpan.'}`))return;
  try { const {error}=await supabaseClient.from('profiles').update({is_active:active,updated_at:new Date().toISOString()}).eq('id',id); if(error)throw error; await loadAdminData(false); toast(`Pasien berhasil ${active?'dipulihkan':'diarsipkan'}.`); }
  catch(error) { console.error(error); toast(error.message||'Status pasien gagal diubah.','error'); }
}

// Delegated admin interactions — isolated from the patient-facing application flow.
document.addEventListener('click', async event => {
  const button=event.target.closest('[data-sga]'); if(!button)return;
  if(cloudProfile?.role!=='admin')return;
  const action=button.dataset.sga, id=button.dataset.id;
  if(action==='refresh') { await sgAdminRefresh(); return; }
  if(action==='admin-pin') { await ensureAdminPin(); return; }
  if(action==='invite-new') { openAdminInviteModal(); return; }
  if(action==='patient-edit') { openAdminPatientEdit(id); return; }
  if(action==='patient-archive') { await sgAdminArchivePatient(id,false); return; }
  if(action==='patient-restore') { await sgAdminArchivePatient(id,true); return; }
  if(action==='invite-copy') { const invite=sgAdminData.invitations.find(x=>x.id===id);if(invite){const url=`${location.origin}${location.pathname}?invite=${encodeURIComponent(invite.id)}`;await copyText(url);}return; }
  if(action==='invite-cancel') { const invite=sgAdminData.invitations.find(x=>x.id===id);if(invite&&confirm(`Batalkan undangan untuk ${invite.email}?`)){const {error}=await supabaseClient.from('patient_invitations').update({status:'cancelled'}).eq('id',id);if(error)toast(error.message,'error');else{await loadAdminData(false);toast('Undangan dibatalkan.')}}return; }
  if(action==='visit-new'||action==='visit-edit') { if(await ensureAdminPin())openAdminVisitEditor(action==='visit-edit'?id:null); return; }
  if(action==='visit-delete') { if(await ensureAdminPin())await sgAdminDelete('visit_records',id,'pemeriksaan'); return; }
  if(action==='entry-new') { openAdminEntryEditor(null); return; }
  if(action==='entry-edit') { openAdminEntryEditor(id); return; }
  if(action==='entry-delete') { await sgAdminDelete('daily_entries',id,'catatan harian'); return; }
  if(action==='support-new') { openAdminSupportEditor(null); return; }
  if(action==='support-edit') { openAdminSupportEditor(id); return; }
  if(action==='support-delete') { await sgAdminDelete('patient_support_notes',id,'catatan pendampingan'); return; }
  if(action==='card-new') { openAdminCardEditor(null); return; }
  if(action==='card-edit') { openAdminCardEditor(id); return; }
  if(action==='card-delete') { await sgAdminDelete('communication_cards',id,'kartu komunikasi'); return; }
  if(action==='role-edit') { openAdminRoleEditor(id); return; }
  if(action==='user-archive'||action==='user-restore') { await sgAdminArchiveUser(id,action==='user-restore'); return; }
  if(action==='team-new') { openAdminTeamEditor(); return; }
  if(action==='team-toggle') { const a=sgAdminData.careTeam.find(x=>x.id===id);if(a){const {error}=await supabaseClient.from('patient_care_team').update({active:!a.active}).eq('id',id);if(error)toast(error.message,'error');else{await loadAdminData(false);toast('Status penugasan diperbarui.')}}return; }
  if(action==='team-delete') { await sgAdminDelete('patient_care_team',id,'penugasan'); return; }
  if(action==='link-new') { openAdminLinkEditor(); return; }
  if(action==='link-toggle') { const l=sgAdminData.links.find(x=>x.id===id);if(l){const next=l.status==='active'?'revoked':l.status==='revoked'?'pending':'active';const {error}=await supabaseClient.from('patient_links').update({status:next}).eq('id',id);if(error)toast(error.message,'error');else{await loadAdminData(false);toast('Status relasi diperbarui.')}}return; }
  if(action==='link-delete') { await sgAdminDelete('patient_links',id,'relasi keluarga'); return; }
});

document.addEventListener('submit', async event => {
  const form=event.target;
  if(cloudProfile?.role!=='admin')return;
  if(form.id==='sgInviteForm') {
    event.preventDefault(); await sgAdminSave(form,async data=>{
      const payload={email:String(data.get('email')).trim().toLowerCase(),full_name:String(data.get('full_name')).trim(),age:data.get('age')?Number(data.get('age')):null,gender:data.get('gender')||null,medical_record_number:String(data.get('medical_record_number')||'').trim()||null,care_status:data.get('care_status')||'Belum ditentukan',created_by:cloudSessionUser.id};
      const {error}=await supabaseClient.from('patient_invitations').insert(payload);if(error)throw error;
    }); return;
  }
  if(form.id==='sgPatientForm') {
    event.preventDefault(); await sgAdminSave(form,async data=>{
      const id=data.get('id');const payload={full_name:String(data.get('full_name')).trim(),age:data.get('age')===''?null:Number(data.get('age')),gender:data.get('gender')||null,medical_record_number:String(data.get('medical_record_number')||'').trim()||null,care_status:data.get('care_status')||'Belum ditentukan',dry_weight_kg:data.get('dry_weight_kg')===''?null:Number(data.get('dry_weight_kg')),fluid_limit_ml:data.get('fluid_limit_ml')===''?null:Number(data.get('fluid_limit_ml')),address:String(data.get('address')||'').trim()||null,updated_at:new Date().toISOString()};
      const {error}=await supabaseClient.from('profiles').update(payload).eq('id',id);if(error)throw error;
    }); return;
  }
  if(form.id==='sgVisitForm') {
    event.preventDefault(); if(!(await ensureAdminPin()))return;
    await sgAdminSave(form,async data=>{
      const id=data.get('id')||crypto.randomUUID();const vitals={};['bp','pulse','rr','temp','spo2','weight'].forEach(k=>{if(String(data.get(k)||'').trim())vitals[k]=String(data.get(k)).trim();});
      const existing=sgAdminData.visits.find(v=>v.id===id);
      const payload={id,patient_id:data.get('patient_id'),visit_type:data.get('visit_type'),visit_date:data.get('visit_date'),visit_time:data.get('visit_time')||null,status:data.get('status'),location:String(data.get('location')||''),nakes_name:String(data.get('nakes_name')||''),preparation:{done:Number(data.get('prep_done')||0),total:Number(data.get('prep_total')||4)},note:String(data.get('note')||''),vitals,result:String(data.get('result')||''),followup:String(data.get('followup')||''),updated_at:new Date().toISOString(),created_by:existing?.created_by||cloudSessionUser.id};
      const {error}=await supabaseClient.from('visit_records').upsert(payload,{onConflict:'id'});if(error)throw error;
    }); return;
  }
  if(form.id==='sgEntryForm') {
    event.preventDefault(); await sgAdminSave(form,async data=>{
      const id=data.get('id');const scores={};symptomDefs.forEach(([key])=>scores[key]=Math.max(0,Math.min(10,Number(data.get(`score_${key}`)||0))));
      const payload={patient_id:data.get('patient_id'),entry_date:data.get('entry_date'),scores,flags:data.getAll('flags'),checks:data.getAll('checks'),dialysis_status:String(data.get('dialysis_status')||'')||null,swelling_level:String(data.get('swelling_level')||'')||null,weight_kg:data.get('weight_kg')===''?null:Number(data.get('weight_kg')),fluid_ml:data.get('fluid_ml')===''?null:Number(data.get('fluid_ml')),sleep_hours:data.get('sleep_hours')===''?null:Number(data.get('sleep_hours')),complaint:String(data.get('complaint')||''),updated_at:new Date().toISOString()};
      const result=id?await supabaseClient.from('daily_entries').update(payload).eq('id',id):await supabaseClient.from('daily_entries').insert(payload);if(result.error)throw result.error;
    }); return;
  }
  if(form.id==='sgSupportForm') {
    event.preventDefault(); await sgAdminSave(form,async data=>{
      const id=data.get('id');const payload={patient_id:data.get('patient_id'),section_key:data.get('section_key'),body:String(data.get('body')||'').trim()};
      const result=id?await supabaseClient.from('patient_support_notes').update(payload).eq('id',id):await supabaseClient.from('patient_support_notes').insert({...payload,author_id:cloudSessionUser.id});if(result.error)throw result.error;
    }); return;
  }
  if(form.id==='sgCardForm') {
    event.preventDefault(); await sgAdminSave(form,async data=>{
      const id=data.get('id');const patient=sgAdminData.profiles.find(p=>p.id===data.get('patient_id'));const payload={patient_id:data.get('patient_id'),patient_name:String(data.get('patient_name')||patient?.full_name||''),card_date:data.get('card_date'),main_concern:String(data.get('main_concern')||''),questions:String(data.get('questions')||''),support_needed:String(data.get('support_needed')||'')};
      const result=id?await supabaseClient.from('communication_cards').update(payload).eq('id',id):await supabaseClient.from('communication_cards').insert({...payload,created_by:cloudSessionUser.id});if(result.error)throw result.error;
    }); return;
  }
  if(form.id==='sgRoleForm') {
    event.preventDefault(); await sgAdminSave(form,async data=>{const {error}=await supabaseClient.from('profiles').update({role:data.get('role')}).eq('id',data.get('id'));if(error)throw error;}); return;
  }
  if(form.id==='sgTeamForm') {
    event.preventDefault(); await sgAdminSave(form,async data=>{const {error}=await supabaseClient.from('patient_care_team').insert({patient_id:data.get('patient_id'),professional_id:data.get('professional_id'),active:true});if(error)throw error;}); return;
  }
  if(form.id==='sgLinkForm') {
    event.preventDefault(); await sgAdminSave(form,async data=>{const {error}=await supabaseClient.from('patient_links').insert({patient_id:data.get('patient_id'),viewer_id:data.get('viewer_id'),relationship:String(data.get('relationship')||'').trim(),status:data.get('status')});if(error)throw error;}); return;
  }
});

document.addEventListener('input', event => {
  const input=event.target.closest('[data-sg-search]'); if(!input)return;
  const key=input.dataset.sgSearch, query=input.value.trim().toLowerCase();
  $$(`[data-sg-row="${key}"]`).forEach(row=>{row.hidden=query&&!String(row.dataset.search||'').includes(query);});
});

// Patient sign-up can redeem an administrator-created, email-bound invitation.
async function sgPreparePatientInvitation() {
  const token=new URLSearchParams(location.search).get('invite');
  if(!token)return;
  if(!/^[0-9a-f-]{36}$/i.test(token)) { toast('Tautan undangan tidak valid.','error'); return; }
  if(!cloudEnabled) { toast('Supabase belum terkonfigurasi. Pendaftaran undangan belum dapat dibuka.','error'); return; }
  try {
    const {data,error}=await supabaseClient.rpc('get_patient_invitation',{p_invitation_id:token});
    if(error)throw error;
    if(!data)throw new Error('Undangan tidak ditemukan, sudah digunakan, atau dibatalkan.');
    sgAdminInviteToken=token;sgAdminInviteDetails=data;
    loginAudience='patient';loginMode='register';
    $$('[data-login-audience]').forEach(b=>b.classList.toggle('active',b.dataset.loginAudience==='patient'));
    $$('[data-login-tab]').forEach(b=>b.classList.toggle('active',b.dataset.loginTab==='register'));
    $('#loginTabs').classList.remove('hide');$('#registerFields').classList.remove('hide');
    $('#loginHeading').textContent='Selesaikan pendaftaran pasien';
    $('#loginSubtitle').textContent='Undangan sudah disiapkan administrator. Buat kata sandi untuk mengaktifkan akun SiGinjal.';
    $('#loginAudienceNote').textContent='Email dan data dasar mengikuti undangan administrator. Kata sandi dibuat oleh pemilik akun.';
    $('#loginEmail').value=data.email||'';$('#loginEmail').readOnly=true;
    $('#regName').value=data.full_name||'';$('#regName').readOnly=true;
    $('#regAge').value=data.age??'';$('#regGender').value=data.gender||'';$('#regMrn').value=data.medical_record_number||'';$('#regCare').value=data.care_status||'Belum ditentukan';
    $('#loginSubmit').innerHTML='Aktifkan akun <span aria-hidden="true">→</span>';
    const notice=document.createElement('div');notice.className='sg-invite-login-note';notice.textContent=`Undangan untuk ${data.full_name||'pasien'} · ${data.email||''}`;
    $('#loginTabs').insertAdjacentElement('afterend',notice);
  } catch(error) { console.error(error); toast(error.message||'Undangan tidak dapat diverifikasi.','error'); }
}
submitCloudAuth = async function(email,password) {
  if(loginMode==='register' && sgAdminInviteToken && supabaseClient?.auth?.signUp) {
    const original=supabaseClient.auth.signUp.bind(supabaseClient.auth);
    supabaseClient.auth.signUp=(args)=>original({...args,options:{...(args.options||{}),data:{...((args.options||{}).data||{}),patient_invite_id:sgAdminInviteToken}}});
    try { return await sgBaseSubmitCloudAuth(email,password); }
    finally { supabaseClient.auth.signUp=original; }
  }
  return sgBaseSubmitCloudAuth(email,password);
};

// Block sign-in for archived patient accounts (role and row access are still enforced by RLS).
const sgBaseInitializeCloudSession=initializeCloudSession;
initializeCloudSession=async function(session) {
  const result=await sgBaseInitializeCloudSession(session);
  if(cloudProfile && cloudProfile.is_active===false) {
    await supabaseClient.auth.signOut();
    cloudReady=false;cloudSessionUser=null;cloudProfile=null;cloudActivePatientId=null;cloudActivePatientProfile=null;cloudPatientList=[];
    throw new Error('Akun ini sedang diarsipkan. Hubungi administrator SiGinjal untuk bantuan.');
  }
  return result;
};

// Keep the authenticated administrator on the administrative workspace after a restored session.
sgPreparePatientInvitation();
