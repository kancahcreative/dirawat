/* Dirawat — extended Nakes workspace. Uses the existing Supabase schema plus the
   additive care-workspace tables documented in supabase-schema.sql. */
'use strict';

var sxPages = [
  'admin-dashboard','admin-patients','admin-monitoring','admin-history','admin-visits',
  'admin-cards','admin-support','admin-education','admin-access','admin-coordination',
  'admin-followups','admin-reports','admin-audit','admin-profile'
];
var sxHistory = { patientId: '', metric: 'count', days: 30 };
var sxSecurityStatus = null;

// The base application may render once before the first Supabase request has
// completed. Keep every collection used by this workspace an array at all times.
function sxEnsureAdminCollections() {
  const collectionNames = [
    'profiles','invitations','visits','entries','supportNotes','communicationCards',
    'careTeam','links','followups','attentionReviews','cardReviews','auditLogs'
  ];
  collectionNames.forEach(name => {
    if (!Array.isArray(sgAdminData[name])) sgAdminData[name] = [];
  });
  return sgAdminData;
}
sxEnsureAdminCollections();

function sxReview(entryId) { return (sgAdminData.attentionReviews || []).find(x => x.daily_entry_id === entryId); }
function sxCardReview(cardId) { return (sgAdminData.cardReviews || []).find(x => x.communication_card_id === cardId); }
function sxFollowupStatus(status) {
  return ({open:'Belum dikerjakan',in_progress:'Sedang dikerjakan',done:'Selesai',cancelled:'Dibatalkan'})[status] || status || '—';
}
function sxPerson(id) { return sgAdminData.profiles.find(p => p.id === id); }
function sxSymptomLabel(key) { return (typeof symptomDefs !== 'undefined' ? symptomDefs.find(x => x[0] === key)?.[1] : null) || key; }
function sxMetricCard(label,value,note,icon) {
  return `<article class="sg-admin-metric"><div class="sg-admin-metric-top"><span>${escapeHtml(label)}</span><span class="stat-icon">${ico(icon||'activity')}</span></div><strong>${value}</strong><small>${escapeHtml(note||'')}</small></article>`;
}
function sxPanel(title,eyebrow,description,body,actions='') {
  return `<section class="sg-admin-panel sx-panel"><div class="sg-admin-panel-head"><div><span class="eyebrow">${escapeHtml(eyebrow||'')}</span><h3>${escapeHtml(title)}</h3><p>${escapeHtml(description||'')}</p></div>${actions}</div>${body}</section>`;
}
function sxPatientLabel(id) {
  const p = sxPerson(id);
  return p ? (p.full_name || 'Tanpa nama') : 'Pasien tidak ditemukan';
}
function sxPatientConditionSummary(id) {
  const p=sxPerson(id); if(!p) return 'Diagnosis belum tersedia';
  const list=[p.primary_condition,...(Array.isArray(p.comorbid_conditions)?p.comorbid_conditions:[])].map(x=>String(x||'').trim()).filter(x=>x&&x!=='Belum ditentukan');
  return list.join(' · ') || 'Diagnosis belum ditentukan';
}
function sxConditionDataSummary(entry) {
  const d=entry?.condition_data||{}; const parts=[];
  if(d.glucose_mg_dl!==null&&d.glucose_mg_dl!==undefined&&d.glucose_mg_dl!=='') parts.push(`Gula darah ${d.glucose_mg_dl} mg/dL${d.glucose_context?` (${d.glucose_context})`:''}`);
  if(d.bp_systolic!==null&&d.bp_systolic!==undefined&&d.bp_systolic!=='' || d.bp_diastolic!==null&&d.bp_diastolic!==undefined&&d.bp_diastolic!=='') parts.push(`Tekanan darah ${d.bp_systolic??'—'}/${d.bp_diastolic??'—'} mmHg`);
  if(d.foot_check) parts.push(`Pemeriksaan kaki: ${d.foot_check}`);
  if(d.other_parameter_label||d.other_parameter_value) parts.push(`${d.other_parameter_label||'Parameter lain'}: ${d.other_parameter_value||'—'}`);
  if(entry?.dialysis_status) parts.push(`Dialisis: ${entry.dialysis_status}`);
  if(entry?.swelling_level) parts.push(`Pembengkakan: ${entry.swelling_level}`);
  return parts.join(' · ') || 'Tidak ada parameter khusus yang diisi';
}
function sxHolisticAspectCount(value={}) {
  const groups=[['physical_general','physical_energy','physical_pain','physical_sleep','physical_nutrition','physical_note'],['emotional_mood','emotional_stress','emotional_coping','emotional_note'],['social_support','social_caregiver','social_connection','social_note'],['spiritual_wellbeing','spiritual_practice','spiritual_support','spiritual_note'],['functional_mobility','functional_selfcare','functional_activity','functional_note'],['environment_safety','environment_access','environment_transport','environment_note'],['care_understanding','care_involvement','care_goals','care_questions']];
  return groups.filter(keys=>keys.some(k=>String(value?.[k]??'').trim()!=='')).length;
}
function sxDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('id-ID',{dateStyle:'medium',timeStyle:'short'});
}
function sxBadge(label,kind='blue') { return `<span class="badge ${kind}"><span class="dot"></span>${escapeHtml(label)}</span>`; }
function sxReviewBadge(entry) {
  const review = sxReview(entry.id);
  if (!review) return sxBadge('Belum ditinjau','gold');
  return review.review_status === 'follow_up' ? sxBadge('Perlu tindak lanjut','red') : sxBadge('Sudah ditinjau','green');
}
function sxCsvCell(value) {
  let s = value === null || value === undefined ? '' : (typeof value === 'object' ? JSON.stringify(value) : String(value));
  return `"${s.replace(/"/g,'""').replace(/\r?\n/g,' ')}"`;
}
function sxDownloadCsv(filename, headers, rows) {
  const csv = '\ufeff' + [headers, ...rows].map(row => row.map(sxCsvCell).join(',')).join('\r\n');
  const blob = new Blob([csv],{type:'text/csv;charset=utf-8;'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href=url; a.download=filename; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  toast(`File ${filename} berhasil disiapkan.`);
}
function sxSafeFilePart(text) { return String(text||'dirawat').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,50)||'dirawat'; }

/* Load all real service data. The additional relations are installed by the
   additive SQL section at the end of supabase-schema.sql. */
loadAdminData = async function(showToast = false) {
  sxEnsureAdminCollections();
  if (!sgIsStaffUser() || !cloudEnabled || !cloudReady) return;
  sgAdminData.loading = true; sgAdminData.error = '';
  try {
    const [profiles,invitations,visits,entries,supportNotes,communicationCards,careTeam,links,followups,attentionReviews,cardReviews,auditLogs] = await Promise.all([
      sgAdminFetchAll('profiles','created_at',false),
      sgAdminFetchAll('patient_invitations','created_at',false),
      sgAdminFetchAll('visit_records','visit_date',false),
      sgAdminFetchAll('daily_entries','entry_date',false),
      sgAdminFetchAll('patient_support_notes','created_at',false),
      sgAdminFetchAll('communication_cards','card_date',false),
      sgAdminFetchAll('patient_care_team','assigned_at',false),
      sgAdminFetchAll('patient_links','created_at',false),
      sgAdminFetchAll('care_followups','due_date',true),
      sgAdminFetchAll('care_attention_reviews','updated_at',false),
      sgAdminFetchAll('communication_card_reviews','updated_at',false),
      sgAdminFetchAll('care_audit_logs','occurred_at',false)
    ]);
    Object.assign(sgAdminData,{profiles,invitations,visits,entries,supportNotes,communicationCards,careTeam,links,followups,attentionReviews,cardReviews,auditLogs,loaded:true});
    if (showToast) toast('Seluruh data pasien, layanan, tindak lanjut, dan aktivitas berhasil diperbarui.');
  } catch(error) {
    console.error('Dirawat workspace load failed:',error);
    sgAdminData.error = error.message || 'Data pusat perawatan gagal dimuat.';
    if (showToast) toast(`${sgAdminData.error} Pastikan SQL pembaruan sudah dijalankan.`,'error');
  } finally {
    sgAdminData.loading = false;
    if (sgIsStaffUser() && currentPage.startsWith('admin-')) renderPage();
  }
};

setupNav = function() {
  if (!sgIsStaffUser()) return sgBaseSetupNav();
  const groups = [
    {title:'Pusat Perawatan',items:[['admin-dashboard','home','Ringkasan'],['admin-patients','users','Seluruh pasien']]},
    {title:'Pemantauan Klinis',items:[['admin-monitoring','clipboard','Catatan harian & pemantauan'],['admin-history','chart','Riwayat & grafik'],['admin-visits','calendar','Pemeriksaan & visit']]},
    {title:'Pendampingan',items:[['admin-cards','message','Kartu komunikasi'],['admin-support','heart','Catatan pendampingan'],['admin-education','book','Panduan & edukasi']]},
    {title:'Koordinasi & Akun',items:[['admin-access','shield','Akun pengguna'],['admin-coordination','users','Penugasan & relasi'],['admin-followups','check','Tindak lanjut'] ]},
    {title:'Laporan & Keamanan',items:[['admin-reports','file','Laporan'],['admin-audit','activity','Audit aktivitas'],['admin-profile','user','Profil & keamanan']]}
  ];
  $('#navMain').innerHTML = groups.map(group=>`<section class="nav-group"><div class="nav-group-title">${escapeHtml(group.title)}</div>${group.items.map(([id,icon,label])=>`<button class="nav-item nav-subitem" data-page="${id}">${ico(icon)}<span>${escapeHtml(label)}</span></button>`).join('')}</section>`).join('');
};
go = function(page) {
  if (!sgIsStaffUser()) return sgBaseGo(page);
  currentPage = sxPages.includes(page) ? page : 'admin-dashboard';
  renderPage();
  $$('.nav-item').forEach(button=>button.classList.toggle('active',button.dataset.page===currentPage));
  const titles = {
    'admin-dashboard':'Ringkasan perawatan','admin-patients':'Seluruh pasien','admin-monitoring':'Catatan harian & pemantauan',
    'admin-history':'Riwayat & grafik','admin-visits':'Pemeriksaan & visit','admin-cards':'Kartu komunikasi',
    'admin-support':'Catatan pendampingan','admin-education':'Panduan & edukasi','admin-access':'Akun pengguna',
    'admin-coordination':'Penugasan & relasi','admin-followups':'Tindak lanjut','admin-reports':'Laporan',
    'admin-audit':'Audit aktivitas','admin-profile':'Profil & keamanan'
  };
  $('#topTitle').textContent = titles[currentPage] || 'Pusat perawatan';
  $('#topCaption').textContent = `${sgIsNakesUser()?'Ruang kerja tenaga kesehatan':'Pusat administrasi'} · data tersimpan di Supabase`;
  $('#sidebar').classList.remove('open'); $('#overlay').classList.remove('show');
  window.scrollTo({top:0,behavior:'smooth'});
};
renderPage = function() {
  if (!sgIsStaffUser()) return sgBaseRenderPage();
  sxEnsureAdminCollections();
  const routes = {
    'admin-dashboard':sxRenderDashboard,
    'admin-patients':renderAdminPatients,
    'admin-monitoring':sxRenderMonitoring,
    'admin-history':sxRenderHistory,
    'admin-visits':renderAdminVisits,
    'admin-cards':sxRenderCards,
    'admin-support':sxRenderSupport,
    'admin-education':sxRenderEducation,
    'admin-access':sxRenderAccounts,
    'admin-coordination':sxRenderCoordination,
    'admin-followups':sxRenderFollowups,
    'admin-reports':sxRenderReports,
    'admin-audit':sxRenderAudit,
    'admin-profile':sxRenderProfile
  };
  $('#pageContent').innerHTML = (routes[currentPage] || sxRenderDashboard)();
  $$('.nav-item').forEach(button=>button.classList.toggle('active',button.dataset.page===currentPage));
};

function sxRenderDashboard() {
  if (sgAdminData.loading && !sgAdminData.loaded) return `${sgAdminConnectionNotice()}<div class="sg-admin-loading"><span class="sg-admin-spinner"></span><b>Memuat pusat perawatan</b><p>Mengambil profil, catatan, pemeriksaan, dan aktivitas dari Supabase.</p></div>`;
  if (sgAdminData.error && !sgAdminData.loaded) return `${sgAdminHead('Pusat layanan','Ringkasan perawatan','Dashboard belum dapat memuat data sumber.',sgAdminButton('refresh','Coba lagi','activity','primary'))}<div class="demo-banner"><div><b>Data belum berhasil dimuat.</b> ${escapeHtml(sgAdminData.error)} Pastikan skema tambahan sudah dijalankan.</div></div>`;
  const patients=sgAdminData.profiles.filter(p=>p.role==='patient');
  const active=patients.filter(sgAdminIsActiveProfile);
  const nakes=sgAdminData.profiles.filter(p=>p.role==='nakes'&&sgAdminIsActiveProfile(p));
  const todayEntries=sgAdminData.entries.filter(e=>e.entry_date===today());
  const scheduled=sgAdminData.visits.filter(v=>v.status==='Terjadwal');
  const flagged=sgAdminData.entries.filter(e=>(e.flags||[]).length>0);
  const unreviewed=flagged.filter(e=>!sxReview(e.id)||sxReview(e.id).review_status==='follow_up');
  const openFollowups=sgAdminData.followups.filter(f=>['open','in_progress'].includes(f.status));
  const dueVisits=scheduled.filter(v=>v.visit_date>=today()).sort((a,b)=>`${a.visit_date} ${a.visit_time||''}`.localeCompare(`${b.visit_date} ${b.visit_time||''}`)).slice(0,6);
  const recentEntries=[...sgAdminData.entries].sort((a,b)=>`${b.entry_date} ${b.created_at||''}`.localeCompare(`${a.entry_date} ${a.created_at||''}`)).slice(0,7);
  const recentPatients=[...patients].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))).slice(0,5);
  const reviewsPanel=unreviewed.slice(0,6).map(e=>`<div class="sx-alert-row"><div class="sx-alert-copy"><b>${escapeHtml(sxPatientLabel(e.patient_id))}</b><span>${escapeHtml((e.flags||[]).join(' · '))}</span><small>${sgAdminDate(e.entry_date)} · ${e.entry_date===today()?'Hari ini':'Catatan pasien'}</small></div><div class="sx-alert-actions">${sxReviewBadge(e)}${sgAdminButton('attention-review','Tinjau','check','quiet',`data-id="${e.id}"`)}${sgAdminButton('followup-from-entry','Buat tindak lanjut','plus','quiet',`data-id="${e.id}"`)}</div></div>`).join('')||sgAdminEmpty('Tidak ada catatan bertanda yang menunggu tinjauan','Catatan dengan tanda perhatian yang dilaporkan pasien akan muncul di sini.');
  const visitsPanel=dueVisits.map(v=>`<div class="sx-list-row"><div><b>${escapeHtml(sxPatientLabel(v.patient_id))}</b><span>${escapeHtml(v.visit_type)} · ${escapeHtml(v.location||'Lokasi belum diisi')}</span></div><div class="sx-row-end"><b>${sgAdminDate(v.visit_date)}</b><small>${sgAdminTime(v.visit_time)}</small></div></div>`).join('')||sgAdminEmpty('Belum ada visit mendatang','Jadwal yang dibuat di modul pemeriksaan akan muncul di sini.');
  const entriesPanel=recentEntries.map(e=>`<div class="sx-list-row"><div><b>${escapeHtml(sxPatientLabel(e.patient_id))}</b><span>${escapeHtml(e.complaint||'Tidak ada keluhan tambahan') .slice(0,110)}</span></div><div class="sx-row-end"><b>${sgAdminDate(e.entry_date)}</b><small>${(e.flags||[]).length?`${e.flags.length} tanda perhatian`:'Catatan harian'}</small></div></div>`).join('')||sgAdminEmpty('Belum ada catatan harian','Data akan muncul setelah pasien menyimpan catatan.');
  const followupsPanel=openFollowups.slice(0,6).map(f=>`<div class="sx-list-row"><div><b>${escapeHtml(f.title)}</b><span>${escapeHtml(sxPatientLabel(f.patient_id))} · ${escapeHtml(sxFollowupStatus(f.status))}</span></div><div class="sx-row-end"><b>${sgAdminDate(f.due_date)}</b><small>${escapeHtml(sxPerson(f.assigned_to)?.full_name||'Belum ditugaskan')}</small></div></div>`).join('')||sgAdminEmpty('Tidak ada tindak lanjut terbuka','Tugas follow-up yang dibuat akan muncul di sini.');
  const actions=`${sgAdminButton('refresh','Perbarui data','activity','quiet')} ${sgAdminButton('admin-pin','Verifikasi PIN','lock','primary')}`;
  return `${sgAdminConnectionNotice()}${sgAdminHead('Pusat perawatan','Ringkasan operasional','Pantau pasien, masukan harian, jadwal visit, perhatian, dan pekerjaan lanjutan dalam satu ruang kerja.',actions)}
    <section class="sg-admin-welcome"><div><span class="sg-admin-kicker">DIRAWAT · PLATFORM PENDAMPINGAN KESEHATAN HOLISTIK</span><h2>Informasi layanan yang perlu ditindaklanjuti.</h2><p>Semua angka berasal dari rekam yang tersimpan. Buka detail pasien untuk melihat sumber dan riwayat lengkapnya.</p></div><div class="sg-admin-welcome-mark">${ico('activity')}</div><div class="sg-admin-welcome-foot"><span>${sgIsNakesUser()?'Tenaga kesehatan':'Administrator'}</span><b>${escapeHtml(currentUser?.name||'Pengguna')}</b></div></section>
    <section class="sg-admin-metrics sx-metrics">${sxMetricCard('Pasien aktif',active.length,`${patients.length-active.length} pasien diarsipkan`,'users')}${sxMetricCard('Tenaga kesehatan',nakes.length,'Akun Nakes aktif','stethoscope')}${sxMetricCard('Catatan hari ini',todayEntries.length,`${sgAdminData.entries.length} catatan tersimpan`,'clipboard')}${sxMetricCard('Visit terjadwal',scheduled.length,`${dueVisits.length} jadwal mendatang ditampilkan`,'calendar')}${sxMetricCard('Tanda perhatian',unreviewed.length,`${flagged.length-unreviewed.length} sudah ditinjau`,'alert')}${sxMetricCard('Tindak lanjut terbuka',openFollowups.length,`${sgAdminData.followups.filter(f=>f.status==='done').length} selesai`,'check') }</section>
    <div class="sg-admin-overview-grid sx-overview"><div class="sg-admin-panel"><div class="sg-admin-panel-head"><div><span class="eyebrow">Perlu ditinjau</span><h3>Catatan bertanda perhatian</h3><p>Tampilkan sesuai tanda yang dilaporkan pasien; ini bukan diagnosis atau triase otomatis.</p></div><button class="text-link" data-page="admin-monitoring">Semua catatan ${ico('chevron')}</button></div>${reviewsPanel}</div><div class="sg-admin-panel"><div class="sg-admin-panel-head"><div><span class="eyebrow">Agenda layanan</span><h3>Visit mendatang</h3><p>Jadwal dari seluruh pasien.</p></div><button class="text-link" data-page="admin-visits">Buka visit ${ico('chevron')}</button></div>${visitsPanel}</div></div>
    <div class="sg-admin-lower-grid sx-lower"><div class="sg-admin-panel"><div class="sg-admin-panel-head"><div><span class="eyebrow">Input pasien</span><h3>Catatan terbaru</h3><p>Perubahan harian yang tersimpan di Dirawat.</p></div><button class="text-link" data-page="admin-monitoring">Semua input ${ico('chevron')}</button></div>${entriesPanel}</div><div class="sg-admin-panel"><div class="sg-admin-panel-head"><div><span class="eyebrow">Koordinasi perawatan</span><h3>Tindak lanjut terbuka</h3><p>Daftar pekerjaan yang perlu diselesaikan.</p></div><button class="text-link" data-page="admin-followups">Kelola ${ico('chevron')}</button></div>${followupsPanel}</div></div>
    ${sxPanel('Pasien terbaru','Pendaftaran','Lima profil pasien yang terakhir dibuat.',recentPatients.map(p=>`<div class="sx-list-row"><div><b>${escapeHtml(p.full_name||'Tanpa nama')}</b><span>${escapeHtml(p.email||'Email tidak tersedia')} · ${escapeHtml(p.medical_record_number||'No. RM belum diisi')}</span></div><div class="sx-row-end"><b>${sgAdminDate(p.created_at)}</b>${sgAdminButton('patient-view','Detail','info','quiet',`data-id="${p.id}"`)}</div></div>`).join('')||sgAdminEmpty('Belum ada pasien','Profil pasien akan muncul setelah pendaftaran.'),'')}
    <p class="footer-note">Tanda perhatian berasal dari pilihan pasien. Pastikan penilaian, tindak lanjut, dan keputusan klinis dilakukan oleh tenaga kesehatan sesuai prosedur layanan.</p>`;
}

function sxRenderMonitoring() {
  const entries=[...sgAdminData.entries].sort((a,b)=>`${b.entry_date} ${b.created_at||''}`.localeCompare(`${a.entry_date} ${a.created_at||''}`));
  const flagged=entries.filter(e=>(e.flags||[]).length);
  const filterPatient=`<select class="sx-filter" data-sx-filter="entry-patient"><option value="">Semua pasien</option>${sgAdminPatientOptions()}</select>`;
  const rows=entries.map(e=>{
    const scores=Object.entries(e.scores||{}); const flagCount=(e.flags||[]).length; const rev=sxReview(e.id);
    const scoreSummary=scores.map(([k,v])=>`${k}: ${v}/10`).join(' · ');
    return `<tr data-sg-row="entries" data-search="${escapeHtml([sxPatientLabel(e.patient_id),sxPatientConditionSummary(e.patient_id),e.entry_date,e.complaint,(e.flags||[]).join(' '),scoreSummary].join(' ').toLowerCase())}" data-patient="${e.patient_id}"><td><b>${sgAdminDate(e.entry_date)}</b><small>${sxDateTime(e.created_at)}</small></td><td><b>${escapeHtml(sxPatientLabel(e.patient_id))}</b><small>${escapeHtml(sxPerson(e.patient_id)?.medical_record_number||'No. RM belum diisi')}</small><small>Diagnosis: ${escapeHtml(sxPatientConditionSummary(e.patient_id))}</small></td><td><span class="sg-admin-score">${scores.length?`${(scores.reduce((n,[,v])=>n+Number(v||0),0)/scores.length).toFixed(1)}<small>/10</small>`:'—'}</span><small>${scores.length} skor terisi</small></td><td>Berat ${e.weight_kg??'—'} kg<small>Cairan ${e.fluid_ml??'—'} ml (jika dipantau) · tidur ${e.sleep_hours??'—'} jam</small></td><td>${flagCount?`<span class="badge red">${flagCount} tanda</span>`:'<span class="muted">Tidak ada tanda</span>'}<small>${escapeHtml(sxConditionDataSummary(e))}</small><small>Holistik: ${sxHolisticAspectCount(e.holistic_assessment||{})}/7 aspek</small></td><td>${sxReviewBadge(e)}</td><td><div class="sg-admin-row-actions">${sgAdminButton('entry-edit','Detail / koreksi','info','quiet',`data-id="${e.id}"`)}${flagCount?sgAdminButton('attention-review',rev?'Perbarui tinjauan':'Tinjau','check','quiet',`data-id="${e.id}"`):''}</div></td></tr>`;
  }).join('');
  return `${sgAdminConnectionNotice()}${sgAdminHead('Pemantauan klinis','Catatan harian & asesmen','Semua masukan harian pasien, termasuk skala gejala, tanda bahaya, checklist, parameter kondisi khusus, asesmen holistik, dan keluhan.',`${sgAdminButton('admin-pin','Verifikasi PIN','lock','quiet')} ${sgAdminButton('entry-new','Tambah catatan','plus','primary')}`)}
    <div class="sg-admin-list-summary"><div><b>${entries.length}</b><span>Total catatan harian</span></div><div><b>${entries.filter(e=>e.entry_date===today()).length}</b><span>Masuk hari ini</span></div><div><b>${flagged.length}</b><span>Memiliki tanda perhatian</span></div><div><b>${flagged.filter(e=>!sxReview(e.id)).length}</b><span>Belum ditinjau</span></div></div>
    <section class="sg-admin-panel"><div class="sg-admin-panel-head"><div><span class="eyebrow">Rekam pemantauan lintas pasien</span><h3>Seluruh catatan</h3><p>Buka tombol detail untuk melihat skala gejala, tanda bahaya, parameter kondisi khusus, asesmen holistik, dan waktu pembaruan.</p></div><div class="sg-admin-search">${ico('search')}<input type="search" placeholder="Cari nama, tanggal, gejala, atau keluhan" data-sg-search="entries"></div></div>
    <div class="sx-toolbar">${filterPatient}<select class="sx-filter" data-sx-filter="entry-flag"><option value="">Semua status tanda</option><option value="flagged">Ada tanda perhatian</option><option value="none">Tidak ada tanda</option></select><select class="sx-filter" data-sx-filter="entry-review"><option value="">Semua status tinjauan</option><option value="unreviewed">Belum ditinjau</option><option value="reviewed">Sudah ditinjau</option><option value="follow_up">Perlu tindak lanjut</option></select></div>
    <div class="sg-admin-table-wrap"><table class="sg-admin-table"><thead><tr><th>Tanggal input</th><th>Pasien</th><th>Skala gejala</th><th>Berat / cairan / tidur</th><th>Tanda yang dilaporkan</th><th>Tinjauan</th><th></th></tr></thead><tbody>${rows||sgAdminTableEmpty(7,'Belum ada catatan harian.')}</tbody></table></div>
    <div class="sg-admin-table-foot">Data pemantauan ditampilkan sesuai nilai yang dimasukkan pasien. Rata-rata skor hanya ringkasan tampilan dan bukan penilaian klinis. Koreksi data memerlukan PIN dan tercatat dalam audit aktivitas.</div></section>`;
}

function sxRenderHistory() {
  const patients=sgAdminData.profiles.filter(p=>p.role==='patient').sort((a,b)=>(a.full_name||'').localeCompare(b.full_name||'','id'));
  const selected=sxHistory.patientId;
  const patient=selected?sxPerson(selected):null;
  const metric=sxHistory.metric;
  const days=sxHistory.days;
  const now=new Date(); const start=new Date(now); start.setDate(start.getDate()-(days-1)); start.setHours(0,0,0,0);
  const rows=sgAdminData.entries.filter(e=>(!selected||e.patient_id===selected)&&new Date(`${e.entry_date}T12:00:00`)>=start).sort((a,b)=>String(a.entry_date).localeCompare(String(b.entry_date)));
  const grouped=new Map();
  if(metric==='count') {
    rows.forEach(e=>grouped.set(e.entry_date,(grouped.get(e.entry_date)||0)+1));
  } else {
    const [kind,key]=metric.split(':');
    rows.forEach(e=>{let raw=kind==='score'?e.scores?.[key]:kind==='vitals'?e[key]:null;if(raw!==null&&raw!==undefined&&raw!==''&&Number.isFinite(Number(raw)))grouped.set(e.entry_date,Number(raw));});
  }
  const points=[...grouped.entries()].sort((a,b)=>a[0].localeCompare(b[0]));
  const labels=metric==='count'?'Jumlah catatan per hari':metric.startsWith('score:')?`Skor gejala · ${sxSymptomLabel(metric.split(':')[1])}`:({weight_kg:'Berat badan (kg)',fluid_ml:'Asupan cairan (ml)',sleep_hours:'Durasi tidur (jam)'}[metric]||metric);
  let chart=sgAdminEmpty('Belum ada data untuk grafik','Pilih pasien dengan catatan pada rentang waktu ini atau perluas periode.');
  if(points.length) {
    const width=840,height=260,left=56,right=22,top=22,bottom=42;
    let values=points.map(p=>p[1]); let min=Math.min(...values),max=Math.max(...values);
    if(metric==='count'||metric.startsWith('score:')) min=0;
    if(min===max){min=Math.max(0,min-1);max=max+1;}
    const pad=(max-min)*.14; if(metric!=='count'&&!metric.startsWith('score:')){min=Math.max(0,min-pad);max+=pad;}
    const x=i=>left+(points.length===1?0:i/(points.length-1))*(width-left-right);
    const y=v=>top+(max-v)/(max-min)*(height-top-bottom);
    const grid=Array.from({length:5},(_,i)=>{const val=max-(max-min)*i/4, yy=y(val);return `<line x1="${left}" y1="${yy}" x2="${width-right}" y2="${yy}" stroke="#e8eee9" stroke-width="1"/><text x="${left-10}" y="${yy+4}" text-anchor="end" fill="#829087" font-size="11">${Number(val.toFixed(1))}</text>`}).join('');
    const poly=points.map((p,i)=>`${x(i)},${y(p[1])}`).join(' ');
    const circles=points.map((p,i)=>`<circle cx="${x(i)}" cy="${y(p[1])}" r="4" fill="#2e7564" stroke="#fff" stroke-width="2"><title>${sgAdminDate(p[0])}: ${p[1]}</title></circle>`).join('');
    const xticks=points.filter((p,i)=>i===0||i===points.length-1||i%Math.max(1,Math.floor(points.length/6))===0).map(p=>{const i=points.indexOf(p);return `<text x="${x(i)}" y="${height-12}" text-anchor="middle" fill="#829087" font-size="10">${new Date(p[0]+'T12:00:00').toLocaleDateString('id-ID',{day:'numeric',month:'short'})}</text>`}).join('');
    chart=`<div class="sx-chart-wrap"><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeHtml(labels)}">${grid}<polyline points="${poly}" fill="none" stroke="#2e7564" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>${circles}${xticks}</svg></div>`;
  }
  const summary=points.length?`<div class="sg-admin-list-summary"><div><b>${points.length}</b><span>Tanggal dengan data</span></div><div><b>${Math.min(...points.map(p=>p[1]))}</b><span>Nilai terendah</span></div><div><b>${Math.max(...points.map(p=>p[1]))}</b><span>Nilai tertinggi</span></div><div><b>${points[points.length-1][1]}</b><span>Nilai terbaru</span></div></div>`:'';
  const metricOptions=[['count','Jumlah catatan'],['score:nyeri','Nyeri'],['score:gatal','Gatal'],['score:sesak','Sesak napas'],['score:lelah','Kelelahan'],['score:kantuk','Mengantuk'],['score:mual','Mual'],['score:makan','Nafsu makan'],['score:sedih','Sedih'],['score:cemas','Cemas'],['score:tidaknyaman','Tidak nyaman'],['weight_kg','Berat badan'],['fluid_ml','Asupan cairan'],['sleep_hours','Durasi tidur']];
  return `${sgAdminConnectionNotice()}${sgAdminHead('Pemantauan longitudinal','Riwayat & grafik','Baca perubahan catatan dari waktu ke waktu. Grafik hanya memvisualisasikan input yang tersimpan dan tidak menentukan kondisi klinis.',sgAdminButton('report-export','Unduh CSV riwayat','download','primary',`data-report="entries"`))}
    <section class="sg-admin-panel"><div class="sg-admin-panel-head"><div><span class="eyebrow">Eksplorasi riwayat</span><h3>Grafik pemantauan</h3><p>Pilih satu pasien untuk melihat nilai per gejala, berat badan, cairan, dan durasi tidur. Pilih semua pasien untuk melihat jumlah catatan.</p></div></div>
    <div class="sx-toolbar"><div class="field sx-field"><label>Pasien</label><select data-sx-history="patient"><option value="">Semua pasien · jumlah catatan</option>${patients.map(p=>`<option value="${p.id}" ${p.id===selected?'selected':''}>${escapeHtml(p.full_name||'Tanpa nama')} · ${escapeHtml(p.medical_record_number||'No. RM')}</option>`).join('')}</select></div><div class="field sx-field"><label>Indikator</label><select data-sx-history="metric" ${!selected?'disabled':''}>${metricOptions.map(([v,l])=>`<option value="${v}" ${v===metric?'selected':''}>${l}</option>`).join('')}</select></div><div class="field sx-field"><label>Periode</label><select data-sx-history="days">${[[7,'7 hari'],[30,'30 hari'],[90,'90 hari'],[365,'1 tahun'],[36500,'Seluruh riwayat']].map(([v,l])=>`<option value="${v}" ${Number(days)===v?'selected':''}>${l}</option>`).join('')}</select></div></div>
    ${patient?`<div class="sx-selected-person"><div><b>${escapeHtml(patient.full_name||'Tanpa nama')}</b><span>${escapeHtml(patient.medical_record_number||'No. RM belum diisi')} · ${escapeHtml(patient.care_status||'Status perawatan belum ditentukan')}</span></div>${sgAdminButton('patient-view','Buka rekam pasien','user','quiet',`data-id="${patient.id}"`)}</div>`:''}
    <div class="sx-chart-heading"><div><h3>${escapeHtml(labels)}</h3><p>${points.length} titik data · ${days===36500?'seluruh riwayat':`${days} hari terakhir`}</p></div></div>${chart}${summary}</section>
    <section class="sg-admin-panel sg-admin-section-gap"><div class="sg-admin-panel-head"><div><span class="eyebrow">Sumber grafik</span><h3>Catatan yang membentuk grafik</h3><p>Tanggal dan nilai asli dapat ditelusuri kembali ke catatan hariannya.</p></div></div><div class="sg-admin-table-wrap"><table class="sg-admin-table"><thead><tr><th>Tanggal</th><th>Pasien</th><th>Indikator</th><th>Nilai</th><th></th></tr></thead><tbody>${rows.length?rows.slice().reverse().map(e=>{const value=metric==='count'?1:metric.startsWith('score:')?e.scores?.[metric.split(':')[1]]:e[metric];return `<tr><td>${sgAdminDate(e.entry_date)}</td><td>${escapeHtml(sxPatientLabel(e.patient_id))}</td><td>${escapeHtml(labels)}</td><td>${value===null||value===undefined?'—':escapeHtml(value)}</td><td>${sgAdminButton('entry-edit','Lihat catatan','info','quiet',`data-id="${e.id}"`)}</td></tr>`}).join(''):sgAdminTableEmpty(5,'Tidak ada data pada pilihan ini.')}</tbody></table></div></section>`;
}

function sxRenderCards() {
  const cards=[...sgAdminData.communicationCards].sort((a,b)=>String(b.card_date).localeCompare(String(a.card_date)));
  const rows=cards.map(c=>{const r=sxCardReview(c.id);return `<tr data-sg-row="cards" data-search="${escapeHtml([c.patient_name,sxPatientLabel(c.patient_id),c.main_concern,c.questions,c.support_needed].join(' ').toLowerCase())}"><td><b>${sgAdminDate(c.card_date)}</b><small>${sxDateTime(c.created_at)}</small></td><td><b>${escapeHtml(c.patient_name||sxPatientLabel(c.patient_id))}</b><small>${escapeHtml(sxPerson(c.patient_id)?.medical_record_number||'')}</small></td><td class="sg-admin-note-cell">${escapeHtml(c.main_concern||'—')}</td><td class="sg-admin-note-cell">${escapeHtml(c.questions||'—')}</td><td class="sg-admin-note-cell">${escapeHtml(c.support_needed||'—')}</td><td>${r?.status==='discussed'?sxBadge('Sudah dibahas','green'):sxBadge('Belum ditandai','gold')}</td><td><div class="sg-admin-row-actions">${sgAdminButton('card-edit','Edit','info','quiet',`data-id="${c.id}"`)}${sgAdminButton('card-review','Status dibahas','check','quiet',`data-id="${c.id}"`)}${sgAdminButton('card-delete','Hapus','trash','quiet',`data-id="${c.id}"`)}</div></td></tr>`;}).join('');
  return `${sgAdminConnectionNotice()}${sgAdminHead('Komunikasi pasien','Kartu komunikasi','Semua hal yang ingin disampaikan pasien: keluhan utama, pertanyaan untuk tenaga kesehatan, dan dukungan yang dibutuhkan.',`${sgAdminButton('admin-pin','Verifikasi PIN','lock','quiet')} ${sgAdminButton('card-new','Tambah kartu','plus','primary')}`)}
    <div class="sg-admin-list-summary"><div><b>${cards.length}</b><span>Total kartu</span></div><div><b>${cards.filter(c=>!sxCardReview(c.id)||sxCardReview(c.id).status!=='discussed').length}</b><span>Belum ditandai dibahas</span></div><div><b>${cards.filter(c=>sxCardReview(c.id)?.status==='discussed').length}</b><span>Sudah dibahas</span></div></div>
    <section class="sg-admin-panel"><div class="sg-admin-panel-head"><div><span class="eyebrow">Persiapan konsultasi</span><h3>Daftar kartu komunikasi</h3><p>Gunakan isi kartu untuk mempersiapkan percakapan. Status “dibahas” adalah penanda administrasi, bukan bukti tindakan klinis.</p></div><div class="sg-admin-search">${ico('search')}<input type="search" data-sg-search="cards" placeholder="Cari pasien atau isi kartu"></div></div><div class="sg-admin-table-wrap"><table class="sg-admin-table"><thead><tr><th>Tanggal</th><th>Pasien</th><th>Keluhan utama</th><th>Pertanyaan</th><th>Dukungan</th><th>Status</th><th></th></tr></thead><tbody>${rows||sgAdminTableEmpty(7,'Belum ada kartu komunikasi tersimpan.')}</tbody></table></div></section>`;
}
function sxRenderSupport() {
  const notes=[...sgAdminData.supportNotes].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));
  const sectionLabels={pendampingan:'Pendampingan',spiritual:'Spiritual dan emosional',dialisis:'Pilihan perawatan',akhir:'Perawatan berfokus kenyamanan'};
  const rows=notes.map(n=>`<tr data-sg-row="notes" data-search="${escapeHtml([sxPatientLabel(n.patient_id),sectionLabels[n.section_key]||n.section_key,n.body,sxPerson(n.author_id)?.full_name].join(' ').toLowerCase())}"><td>${sgAdminDate(n.created_at)}<small>${sxDateTime(n.created_at)}</small></td><td><b>${escapeHtml(sxPatientLabel(n.patient_id))}</b></td><td>${escapeHtml(sectionLabels[n.section_key]||n.section_key)}</td><td>${escapeHtml(sxPerson(n.author_id)?.full_name||'Pengguna')}</td><td class="sg-admin-note-cell">${escapeHtml(n.body)}</td><td><div class="sg-admin-row-actions">${sgAdminButton('support-edit','Edit','info','quiet',`data-id="${n.id}"`)}${sgAdminButton('support-delete','Hapus','trash','quiet',`data-id="${n.id}"`)}</div></td></tr>`).join('');
  return `${sgAdminConnectionNotice()}${sgAdminHead('Pendampingan pasien','Catatan pendampingan','Catatan pendampingan yang tersimpan berdasarkan kebutuhan praktis, spiritual dan emosional, pilihan perawatan dan perawatan berfokus kenyamanan.',`${sgAdminButton('admin-pin','Verifikasi PIN','lock','quiet')} ${sgAdminButton('support-new','Tambah catatan','plus','primary')}`)}
    <section class="sg-admin-panel"><div class="sg-admin-panel-head"><div><span class="eyebrow">Dokumentasi pendampingan</span><h3>Seluruh catatan tim</h3><p>Konten asli, penulis, kategori, dan waktu pencatatan tetap ditampilkan.</p></div><div class="sg-admin-search">${ico('search')}<input type="search" data-sg-search="notes" placeholder="Cari pasien, kategori, atau isi catatan"></div></div><div class="sg-admin-table-wrap"><table class="sg-admin-table"><thead><tr><th>Waktu</th><th>Pasien</th><th>Kategori</th><th>Penulis</th><th>Isi catatan</th><th></th></tr></thead><tbody>${rows||sgAdminTableEmpty(6,'Belum ada catatan pendampingan.')}</tbody></table></div></section>`;
}

function sxRenderEducation() {
  const blocks=[
    {title:'Panduan menggunakan Dirawat',desc:'Kenali alur pencatatan dan penggunaan informasi di website utama.',items:[['Mulai dari catatan harian','Catat gejala dan kondisi yang dirasakan tanpa menunggu semuanya terasa sempurna.'],['Pantau perubahan dari waktu ke waktu','Riwayat membantu menyusun informasi saat konsultasi. Grafik bukan pengganti penilaian klinis.'],['Gunakan panduan gejala','Buka bagian gejala yang relevan dan perhatikan kapan perlu meminta bantuan.'],['Libatkan orang terdekat','Keluarga dapat membantu mencatat informasi dan menyiapkan pertanyaan.']]},
    {title:'Pendampingan',desc:'Dukungan praktis dan emosional untuk pasien dan keluarga.',items:[['Bicarakan kebutuhan pasien','Tanyakan apa yang paling dibutuhkan hari ini, lalu dengarkan tanpa terburu-buru menawarkan solusi.'],['Bagi tugas dengan jelas','Buat kesepakatan sederhana tentang jadwal, transportasi, obat, atau pencatatan.'],['Jaga waktu istirahat pendamping','Pendamping juga membutuhkan dukungan, waktu istirahat, dan tempat bercerita.'],['Bawa catatan ke kunjungan','Ringkasan gejala, pertanyaan, dan perubahan kondisi dapat membantu komunikasi dengan tim kesehatan.']]},
    {title:'Spiritual dan emosional',desc:'Ruang untuk merawat perasaan, harapan, nilai pribadi, serta hubungan dengan orang terdekat.',items:[['Hadir tanpa menghakimi','Beri ruang bagi pasien untuk bercerita, diam, berdoa, atau menyampaikan rasa takutnya.'],['Hormati keyakinan dan pilihan','Dukungan spiritual mengikuti nilai yang dipilih pasien, bukan dipaksakan oleh orang lain.'],['Cari teman berbicara','Orang tepercaya, konselor, rohaniawan, atau tenaga kesehatan dapat menjadi bagian dari dukungan.'],['Perhatikan beban emosi','Kesedihan dan kecemasan yang menetap layak mendapatkan dukungan profesional.']]},
    {title:'Pilihan perawatan',desc:'Informasi untuk menyiapkan percakapan mengenai pilihan perawatan bersama tim kesehatan.',items:[['Tanyakan tujuan perawatan','Diskusikan manfaat yang diharapkan, beban perawatan, dan hal yang paling penting bagi pasien.'],['Pahami pilihan secara individual','Pilihan terapi, obat, rehabilitasi, prosedur, dan perawatan suportif memiliki pertimbangan berbeda untuk setiap orang.'],['Bawa pertanyaan saat konsultasi','Minta penjelasan tentang gejala, aktivitas harian, dukungan keluarga, dan rencana tindak lanjut.'],['Libatkan pasien dalam keputusan','Keputusan sebaiknya mengikuti nilai, tujuan, kondisi, dan preferensi pasien dengan dukungan tim kesehatan.']]},
    {title:'Perawatan berfokus kenyamanan',desc:'Fokus pada kenyamanan, martabat, pilihan pasien, dan dukungan bagi keluarga.',items:[['Utamakan kenyamanan','Bicarakan gejala yang mengganggu dan tujuan perawatan dengan tim paliatif.'],['Hormati keinginan pasien','Beri ruang untuk menyampaikan nilai, harapan, dan siapa yang ingin dilibatkan.'],['Siapkan dukungan keluarga','Diskusikan pembagian peran dan siapa yang dapat dihubungi saat membutuhkan bantuan.'],['Minta panduan dari tim kesehatan','Rencana perawatan perlu disesuaikan dengan kondisi dan pilihan pasien.']]},
    {title:'Panduan mengenali keadaan gawat',desc:'Informasi bantuan pada website utama.',items:[['Cari bantuan medis segera','Jika pasien mengalami sesak napas berat mendadak, tidak sadar, kejang, perdarahan berat, atau kondisi gawat lain, segera cari bantuan medis.'],['Jangan menunggu formulir selesai','Jangan menunggu respons dari website atau menyelesaikan catatan harian terlebih dahulu.']]}
  ];
  return `${sgAdminConnectionNotice()}${sgAdminHead('Referensi layanan','Panduan & edukasi','Materi ini disalin dari bagian panduan, pendampingan, pilihan perawatan, spiritual, dan kenyamanan pada website utama. Baca sebagai bahan percakapan, bukan instruksi klinis personal.','')}
    <div class="sx-education-intro"><b>Gunakan materi sebagai referensi percakapan.</b><p>Informasi umum tidak menggantikan penilaian, diagnosis, atau keputusan perawatan dari tenaga kesehatan yang memahami kondisi pasien.</p></div>
    <div class="sx-education-grid">${blocks.map((b,i)=>`<section class="sg-admin-panel sx-education-card"><div class="sx-edu-number">${String(i+1).padStart(2,'0')}</div><div class="eyebrow">Referensi Dirawat</div><h3>${escapeHtml(b.title)}</h3><p>${escapeHtml(b.desc)}</p><div class="sx-edu-list">${b.items.map(([h,d])=>`<details><summary>${escapeHtml(h)}</summary><p>${escapeHtml(d)}</p></details>`).join('')}</div></section>`).join('')}</div>
    <div class="info-callout section-space">Informasi kontak fasilitas, tim perawatan sesuai kondisi, dan jam layanan pada website utama belum diisi. Dashboard tidak menampilkan nomor kontak yang belum diverifikasi.</div>`;
}

function sxRenderAccounts() {
  const accounts=sgAdminData.profiles.filter(p=>['patient','nakes','family'].includes(p.role)).sort((a,b)=>(a.role||'').localeCompare(b.role||'')||(a.full_name||'').localeCompare(b.full_name||'','id'));
  const invitations=sgAdminData.invitations;
  const rows=accounts.map(p=>`<tr data-sg-row="accounts" data-search="${escapeHtml([p.full_name,p.email,p.role,p.id,p.medical_record_number].join(' ').toLowerCase())}"><td><b>${escapeHtml(p.full_name||'Tanpa nama')}</b><small class="sg-admin-id">UUID: ${escapeHtml(p.id)}</small></td><td><span class="sg-admin-login-id">${escapeHtml(p.email||'Email belum tersedia')}</span><small>Identitas login saat ini</small></td><td>${p.role==='patient'?'Pasien':p.role==='nakes'?'Tenaga kesehatan':'Keluarga'}</td><td>${p.is_active===false?sxBadge('Nonaktif','red'):sxBadge('Aktif','green')}</td><td>${sgAdminDate(p.created_at)}</td><td><div class="sg-admin-row-actions">${sgAdminButton('account-view','Detail','info','primary',`data-id="${p.id}"`)}${sgAdminButton('password-reset','Reset password','mail','quiet',`data-id="${p.id}"`)}${sgIsAdminUser()?`${sgAdminButton('role-edit','Ubah role','edit','quiet',`data-id="${p.id}"`)}${sgAdminButton(p.is_active===false?'user-restore':'user-archive',p.is_active===false?'Aktifkan':'Nonaktifkan','lock','quiet',`data-id="${p.id}"`)}`:''}</div></td></tr>`).join('');
  return `${sgAdminConnectionNotice()}${sgAdminHead('Identitas pengguna','Akun pengguna','Daftar akun pasien, tenaga kesehatan, dan keluarga. Email merupakan username login saat ini; password asli tidak dapat dilihat.',`${sgAdminButton('invite-new','Undang pasien','plus','primary')}`)}
    <div class="sg-admin-list-summary"><div><b>${accounts.filter(p=>p.role==='patient').length}</b><span>Akun pasien</span></div><div><b>${accounts.filter(p=>p.role==='nakes').length}</b><span>Akun Nakes</span></div><div><b>${accounts.filter(p=>p.role==='family').length}</b><span>Akun keluarga</span></div><div><b>${invitations.filter(i=>i.status==='pending').length}</b><span>Undangan menunggu</span></div></div>
    <section class="sg-admin-panel"><div class="sg-admin-panel-head"><div><span class="eyebrow">Direktori pengguna</span><h3>Semua akun aplikasi</h3><p>Nama, email login, UUID akun, role, status, dan tanggal dibuat.</p></div><div class="sg-admin-search">${ico('search')}<input type="search" placeholder="Cari nama, email, UUID, atau No. RM" data-sg-search="accounts"></div></div><div class="sg-admin-table-wrap"><table class="sg-admin-table"><thead><tr><th>Nama akun / ID</th><th>Email login</th><th>Peran</th><th>Status</th><th>Dibuat</th><th></th></tr></thead><tbody>${rows||sgAdminTableEmpty(6,'Belum ada akun.')}</tbody></table></div><div class="sg-admin-table-foot">Kata sandi disimpan oleh Supabase Auth dalam bentuk hash dan tidak bisa dibaca. Tombol reset mengirim tautan ke alamat email akun. Role, email Auth, dan status aktif/nonaktif hanya dapat diubah administrator.</div></section>
    <section class="sg-admin-panel sg-admin-section-gap"><div class="sg-admin-panel-head"><div><span class="eyebrow">Pendaftaran</span><h3>Undangan pasien</h3><p>Status pendaftaran yang dibuat melalui alur undangan email.</p></div></div><div class="sg-admin-table-wrap"><table class="sg-admin-table"><thead><tr><th>Nama</th><th>Email tujuan</th><th>Dibuat</th><th>Status</th><th></th></tr></thead><tbody>${invitations.length?invitations.map(i=>`<tr><td>${escapeHtml(i.full_name)}</td><td>${escapeHtml(i.email)}</td><td>${sgAdminDate(i.created_at)}</td><td>${sgAdminStatus(i.status)}</td><td>${i.status==='pending'?`${sgAdminButton('invite-copy','Salin tautan','copy','quiet',`data-id="${i.id}"`)}${sgAdminButton('invite-cancel','Batalkan','trash','quiet',`data-id="${i.id}"`)}`:'—'}</td></tr>`).join(''):sgAdminTableEmpty(5,'Belum ada undangan.')}</tbody></table></div></section>`;
}

function sxRenderCoordination() {
  const assignments=[...sgAdminData.careTeam].sort((a,b)=>String(b.assigned_at).localeCompare(String(a.assigned_at)));
  const links=[...sgAdminData.links].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at)));
  return `${sgAdminConnectionNotice()}${sgAdminHead('Koordinasi layanan','Penugasan & relasi','Kelola Nakes penanggung jawab utama dan akses akun keluarga. Nakes tetap memiliki hak baca lintas pasien.',`${sgAdminButton('admin-pin','Verifikasi PIN','lock','quiet')} ${sgAdminButton('team-new','Tambah penugasan','plus','primary')}`)}
    <div class="sg-admin-list-summary"><div><b>${assignments.length}</b><span>Total penugasan</span></div><div><b>${assignments.filter(a=>a.active).length}</b><span>Penugasan aktif</span></div><div><b>${links.length}</b><span>Relasi keluarga</span></div><div><b>${links.filter(l=>l.status==='active').length}</b><span>Akses keluarga aktif</span></div></div>
    <section class="sg-admin-panel"><div class="sg-admin-panel-head"><div><span class="eyebrow">Tim perawatan</span><h3>Penugasan tenaga kesehatan</h3><p>Penanggung jawab utama untuk koordinasi. Kebijakan database membatasi satu penugasan aktif pada satu waktu per pasien dan per Nakes.</p></div><div class="sg-admin-search">${ico('search')}<input type="search" placeholder="Cari pasien atau Nakes" data-sg-search="teams"></div></div><div class="sg-admin-table-wrap"><table class="sg-admin-table"><thead><tr><th>Pasien</th><th>No. RM</th><th>Tenaga kesehatan</th><th>Email Nakes</th><th>Ditugaskan</th><th>Status</th><th></th></tr></thead><tbody>${assignments.length?assignments.map(a=>{const n=sxPerson(a.professional_id),p=sxPerson(a.patient_id);return `<tr data-sg-row="teams" data-search="${escapeHtml([p?.full_name,n?.full_name,n?.email].join(' ').toLowerCase())}"><td>${escapeHtml(p?.full_name||'Pasien')}</td><td>${escapeHtml(p?.medical_record_number||'—')}</td><td>${escapeHtml(n?.full_name||'Nakes tidak ditemukan')}</td><td>${escapeHtml(n?.email||'—')}</td><td>${sgAdminDate(a.assigned_at)}</td><td>${a.active?sxBadge('Aktif','green'):sxBadge('Nonaktif','gray')}</td><td><div class="sg-admin-row-actions">${sgAdminButton('team-toggle',a.active?'Nonaktifkan':'Aktifkan','lock','quiet',`data-id="${a.id}"`)}${sgAdminButton('team-delete','Hapus','trash','quiet',`data-id="${a.id}"`)}</div></td></tr>`}).join(''):sgAdminTableEmpty(7,'Belum ada penugasan.')}</tbody></table></div></section>
    <section class="sg-admin-panel sg-admin-section-gap"><div class="sg-admin-panel-head"><div><span class="eyebrow">Akses keluarga</span><h3>Relasi pasien & keluarga</h3><p>Periksa identitas dan persetujuan relasi sebelum mengaktifkan akses.</p></div>${sgAdminButton('link-new','Hubungkan keluarga','plus','primary')}</div><div class="sg-admin-table-wrap"><table class="sg-admin-table"><thead><tr><th>Pasien</th><th>Akun keluarga</th><th>Email</th><th>Hubungan</th><th>Dibuat</th><th>Status</th><th></th></tr></thead><tbody>${links.length?links.map(l=>{const f=sxPerson(l.viewer_id);return `<tr><td>${escapeHtml(sxPatientLabel(l.patient_id))}</td><td>${escapeHtml(f?.full_name||'Keluarga')}</td><td>${escapeHtml(f?.email||'—')}</td><td>${escapeHtml(l.relationship)}</td><td>${sgAdminDate(l.created_at)}</td><td>${sgAdminStatus(l.status)}</td><td><div class="sg-admin-row-actions">${sgAdminButton('link-toggle','Ubah status','edit','quiet',`data-id="${l.id}"`)}${sgAdminButton('link-delete','Hapus','trash','quiet',`data-id="${l.id}"`)}</div></td></tr>`}).join(''):sgAdminTableEmpty(7,'Belum ada relasi keluarga.')}</tbody></table></div></section>`;
}

function sxFollowupModal(id,patientId='',entryId='') {
  const f=id?(sgAdminData.followups||[]).find(x=>x.id===id):null; if(id&&!f)return;
  const assigned=f?.assigned_to||(cloudProfile?.role==='nakes'?cloudSessionUser?.id:'')||'';
  sgAdminModal(`${sgAdminModalHead('Koordinasi perawatan',f?'Perbarui tindak lanjut':'Buat tindak lanjut', 'Catat tugas administratif dan jadwal follow-up. Isi tindakan sesuai arahan tim; formulir ini tidak membuat rekomendasi klinis.')}
    <form id="sxFollowupForm"><input type="hidden" name="id" value="${escapeHtml(f?.id||'')}"><input type="hidden" name="source_entry_id" value="${escapeHtml(entryId||f?.source_entry_id||'')}">
      <div class="field"><label>Pasien</label><select name="patient_id" required>${sgAdminPatientOptions(f?.patient_id||patientId)}</select></div>
      <div class="field"><label>Judul tindak lanjut</label><input name="title" required maxlength="160" value="${escapeHtml(f?.title||'')}" placeholder="Contoh: Hubungi pasien untuk konfirmasi jadwal"></div>
      <div class="field"><label>Rincian / catatan tugas</label><textarea name="details" rows="4" maxlength="4000" placeholder="Catat tindak lanjut yang telah disepakati">${escapeHtml(f?.details||'')}</textarea></div>
      <div class="form-grid"><div class="field"><label>Tenggat</label><input type="date" name="due_date" required value="${escapeHtml(f?.due_date||today())}"></div><div class="field"><label>Status</label><select name="status">${[['open','Belum dikerjakan'],['in_progress','Sedang dikerjakan'],['done','Selesai'],['cancelled','Dibatalkan']].map(([v,l])=>`<option value="${v}" ${f?.status===v?'selected':''}>${l}</option>`).join('')}</select></div></div>
      <div class="field"><label>Penanggung jawab</label><select name="assigned_to"><option value="">Belum ditentukan</option>${sgAdminNakesOptions(assigned)}</select></div>
      <div class="sg-admin-modal-note">Data tugas tersimpan terpisah dari rekam klinis dan dapat ditelusuri di audit aktivitas.</div><div class="form-footer"><button type="button" class="btn secondary" data-sga-close>Batal</button><button type="submit" class="btn">Simpan tindak lanjut</button></div></form>`);
}
function sxRenderFollowups() {
  const rows=[...(sgAdminData.followups||[])].sort((a,b)=>String(a.due_date).localeCompare(String(b.due_date))).map(f=>{
    const overdue=f.status!=='done'&&f.status!=='cancelled'&&f.due_date<today();
    return `<tr data-sg-row="followups" data-search="${escapeHtml([f.title,f.details,sxPatientLabel(f.patient_id),sxPerson(f.assigned_to)?.full_name,sxFollowupStatus(f.status)].join(' ').toLowerCase())}"><td><b>${escapeHtml(f.title)}</b><small>${escapeHtml(f.details||'Tanpa rincian')}</small></td><td><b>${escapeHtml(sxPatientLabel(f.patient_id))}</b><small>${escapeHtml(sxPerson(f.patient_id)?.medical_record_number||'')}</small></td><td>${sgAdminDate(f.due_date)}${overdue?`<small class="sx-overdue">Terlambat</small>`:''}</td><td>${escapeHtml(sxPerson(f.assigned_to)?.full_name||'Belum ditugaskan')}</td><td>${sxBadge(sxFollowupStatus(f.status),f.status==='done'?'green':f.status==='cancelled'?'gray':overdue?'red':'gold')}</td><td><div class="sg-admin-row-actions">${sgAdminButton('followup-edit','Edit','info','quiet',`data-id="${f.id}"`)}${f.status!=='done'?sgAdminButton('followup-done','Selesaikan','check','quiet',`data-id="${f.id}"`):''}${sgAdminButton('followup-delete','Hapus','trash','quiet',`data-id="${f.id}"`)}</div></td></tr>`;
  }).join('');
  const data=sgAdminData.followups||[];
  return `${sgAdminConnectionNotice()}${sgAdminHead('Koordinasi layanan','Tindak lanjut','Daftar tugas follow-up dengan pasien, tenggat, penanggung jawab, dan status penyelesaian.',`${sgAdminButton('admin-pin','Verifikasi PIN','lock','quiet')} ${sgAdminButton('followup-new','Tugas baru','plus','primary')}`)}
    <div class="sg-admin-list-summary"><div><b>${data.filter(x=>x.status==='open').length}</b><span>Belum dikerjakan</span></div><div><b>${data.filter(x=>x.status==='in_progress').length}</b><span>Sedang dikerjakan</span></div><div><b>${data.filter(x=>x.status==='done').length}</b><span>Selesai</span></div><div><b>${data.filter(x=>!['done','cancelled'].includes(x.status)&&x.due_date<today()).length}</b><span>Melewati tenggat</span></div></div>
    <section class="sg-admin-panel"><div class="sg-admin-panel-head"><div><span class="eyebrow">Pekerjaan tim</span><h3>Seluruh tindak lanjut</h3><p>Daftar tugas bersifat administratif. Prioritas klinis harus ditetapkan oleh tenaga kesehatan yang bertanggung jawab.</p></div><div class="sg-admin-search">${ico('search')}<input type="search" data-sg-search="followups" placeholder="Cari tugas, pasien, atau penanggung jawab"></div></div><div class="sg-admin-table-wrap"><table class="sg-admin-table"><thead><tr><th>Tugas</th><th>Pasien</th><th>Tenggat</th><th>Penanggung jawab</th><th>Status</th><th></th></tr></thead><tbody>${rows||sgAdminTableEmpty(6,'Belum ada tindak lanjut.')}</tbody></table></div></section>`;
}

function sxGetReportIdentity() {
  const fallback = { facilityName: '', address: '', phone: '', email: '' };
  try {
    const saved = JSON.parse(localStorage.getItem('siginjal_report_identity_v1') || '{}');
    return { ...fallback, ...(saved && typeof saved === 'object' ? saved : {}) };
  } catch { return fallback; }
}
function sxRenderReports() {
  const reports=[
    ['patients','Direktori pasien','Identitas, No. RM, usia, status perawatan, email login, status akun.','users'],
    ['entries','Catatan harian & asesmen','Seluruh skala gejala, tanda bahaya, checklist, parameter khusus kondisi, asesmen holistik, berat, tidur, dan keluhan.','clipboard'],
    ['visits','Pemeriksaan & visit','Jadwal, status, lokasi, tenaga kesehatan, tanda vital, hasil, dan tindak lanjut.','calendar'],
    ['cards','Kartu komunikasi','Keluhan utama, pertanyaan, dukungan yang dibutuhkan, serta status pembahasan.','message'],
    ['support','Catatan pendampingan','Kategori, isi catatan, penulis, pasien, dan tanggal.','heart'],
    ['accounts','Akun pengguna','Nama, email login, UUID, role, status, dan tanggal dibuat.','shield'],
    ['followups','Tindak lanjut','Judul, rincian, tenggat, penanggung jawab, dan status pekerjaan.','check'],
    ['audit','Audit aktivitas','Aktor, waktu, tabel, operasi, pasien, dan nama kolom yang berubah.','activity']
  ];
  const identity=sxGetReportIdentity();
  return `${sgAdminConnectionNotice()}${sgAdminHead('Pelaporan layanan','Laporan','Susun dokumen laporan layanan dengan kop fasilitas, ringkasan, rincian data, dan kolom pengesahan.','')}
    <section class="sg-admin-panel sx-report-identity"><div class="sg-admin-panel-head"><div><span class="eyebrow">Identitas dokumen</span><h3>Pengaturan kop laporan</h3><p>Isi sesuai identitas fasilitas kesehatan. Informasi ini digunakan pada PDF yang dibuat dari browser/perangkat ini.</p></div><span class="badge ${identity.facilityName?'green':'gold'}">${identity.facilityName?'Kop sudah diisi':'Kop belum diisi'}</span></div>
      <form id="sxReportIdentityForm" class="form-grid"><div class="field full"><label>Nama rumah sakit / fasilitas kesehatan</label><input name="facility_name" maxlength="160" value="${escapeHtml(identity.facilityName)}" placeholder="Contoh: Rumah Sakit ..." required></div><div class="field full"><label>Alamat lengkap</label><textarea name="address" rows="2" maxlength="300" placeholder="Alamat fasilitas kesehatan">${escapeHtml(identity.address)}</textarea></div><div class="field"><label>Telepon</label><input name="phone" maxlength="60" value="${escapeHtml(identity.phone)}" placeholder="Nomor telepon"></div><div class="field"><label>Email / website</label><input name="email" maxlength="120" value="${escapeHtml(identity.email)}" placeholder="Email atau website resmi"></div><div class="field full"><div class="form-footer"><button type="submit" class="btn">Simpan identitas kop</button><button type="button" class="btn secondary" data-sga="report-identity-clear">Hapus identitas tersimpan</button></div></div></form>
      <div class="sg-admin-table-foot">Catatan: pengaturan kop disimpan pada browser/perangkat ini, bukan pada database. Gunakan identitas resmi fasilitas dan pastikan pengesahan mengikuti kebijakan rumah sakit.</div>
    </section>
    <div class="sx-report-intro"><b>Ekspor laporan PDF.</b><p>PDF disusun dengan nomor dokumen otomatis, tanggal terbit, periode data, ringkasan administratif, tabel rincian, serta tempat tanda tangan. Pada dialog cetak, pilih <b>Save as PDF / Simpan sebagai PDF</b>. Data pasien bersifat rahasia; distribusikan sesuai kewenangan.</p></div>
    <div class="sx-report-grid">${reports.map(([key,title,desc,icon])=>`<article class="sg-admin-panel sx-report-card"><div class="stat-icon">${ico(icon)}</div><span class="eyebrow">Laporan Dirawat</span><h3>${escapeHtml(title)}</h3><p>${escapeHtml(desc)}</p><div class="sx-report-actions">${sgAdminButton('report-export','Unduh CSV','download','quiet',`data-report="${key}"`)}${sgAdminButton('report-print','Ekspor PDF','file','primary',`data-report="${key}"`)}</div></article>`).join('')}</div>
    <section class="sg-admin-panel sg-admin-section-gap"><div class="sg-admin-panel-head"><div><span class="eyebrow">Kelengkapan data</span><h3>Jumlah rekam yang tersedia</h3><p>Jumlah dihitung dari hasil pemuatan database saat ini.</p></div></div><div class="sg-admin-list-summary"><div><b>${sgAdminData.profiles.filter(p=>p.role==='patient').length}</b><span>Pasien</span></div><div><b>${sgAdminData.entries.length}</b><span>Catatan harian</span></div><div><b>${sgAdminData.visits.length}</b><span>Visit</span></div><div><b>${sgAdminData.communicationCards.length}</b><span>Kartu komunikasi</span></div></div></section>`;
}

function sxRenderAudit() {
  const logs=sgAdminData.auditLogs||[];
  const rows=logs.map(l=>`<tr data-sg-row="audit" data-search="${escapeHtml([sxPerson(l.actor_id)?.full_name,l.actor_role,l.action,l.table_name,l.record_id,sxPatientLabel(l.patient_id),(l.changed_fields||[]).join(' ')].join(' ').toLowerCase())}"><td>${sxDateTime(l.occurred_at)}</td><td><b>${escapeHtml(sxPerson(l.actor_id)?.full_name||'Akun tidak ditemukan')}</b><small>${escapeHtml(l.actor_role||'Role tidak tercatat')}</small></td><td>${escapeHtml(l.action)}</td><td>${escapeHtml(l.table_name)}</td><td>${escapeHtml(sxPatientLabel(l.patient_id))}</td><td>${escapeHtml((l.changed_fields||[]).join(', ')||'—')}</td></tr>`).join('');
  return `${sgAdminConnectionNotice()}${sgAdminHead('Keamanan & keterlacakan','Audit aktivitas','Riwayat perubahan yang tercatat otomatis oleh database. Audit hanya menyimpan nama kolom yang berubah, bukan nilai klinis lama atau baru.',sgAdminButton('report-export','Unduh audit CSV','download','primary',`data-report="audit"`))}
    <section class="sg-admin-panel"><div class="sg-admin-panel-head"><div><span class="eyebrow">Jejak perubahan</span><h3>Aktivitas terbaru</h3><p>Log tersedia setelah migrasi audit dipasang. Sistem hanya menampilkan aktivitas yang terekam setelah trigger aktif.</p></div><div class="sg-admin-search">${ico('search')}<input type="search" data-sg-search="audit" placeholder="Cari aktor, tabel, operasi, atau pasien"></div></div><div class="sg-admin-table-wrap"><table class="sg-admin-table"><thead><tr><th>Waktu</th><th>Pengguna</th><th>Aksi</th><th>Tabel</th><th>Pasien</th><th>Kolom berubah</th></tr></thead><tbody>${rows||sgAdminTableEmpty(6,'Belum ada aktivitas tercatat setelah audit diaktifkan.')}</tbody></table></div></section>`;
}

async function sxLoadSecurityStatus() {
  try { const {data,error}=await supabaseClient.rpc('get_my_nakes_security_status'); if(error)throw error; sxSecurityStatus=data||null; }
  catch(error) { console.warn('Security status is not available:',error.message); sxSecurityStatus=null; }
}
function sxRenderProfile() {
  const p=cloudProfile||{};
  const hasPin=sxSecurityStatus?.pin_configured;
  const pinVerified=sxSecurityStatus?.pin_verified===true;
  const pinState=hasPin===true?'PIN sudah diatur':hasPin===false?'PIN belum diatur':'Status PIN belum dapat dibaca';
  const grant=pinVerified?'Terverifikasi untuk sesi login ini':'Belum ada verifikasi pada sesi login ini';
  return `${sgAdminConnectionNotice()}${sgAdminHead('Akun pribadi','Profil & keamanan','Periksa identitas sesi, kelola PIN Nakes yang diverifikasi sekali per sesi login, dan mulai proses reset password untuk akun sendiri.','')}
    <section class="sg-admin-panel sx-profile-panel"><div class="sg-admin-detail-person"><span class="sg-admin-avatar">${escapeHtml((p.full_name||currentUser?.name||'N').split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase())}</span><div><h3>${escapeHtml(p.full_name||currentUser?.name||'Tenaga kesehatan')}</h3><p>${sgIsAdminUser()?'Administrator':'Tenaga kesehatan'} · ${sxBadge(p.is_active===false?'Nonaktif':'Aktif',p.is_active===false?'red':'green')}</p></div></div><div class="sg-admin-detail-grid">${sgAdminValue('Nama akun',p.full_name)}${sgAdminValue('Email login',p.email||cloudSessionUser?.email)}${sgAdminValue('Role',p.role)}${sgAdminValue('ID Supabase',p.id)}${sgAdminValue('Status akun',p.is_active===false?'Nonaktif':'Aktif')}${sgAdminValue('Dibuat',sgAdminDate(p.created_at))}${sgAdminValue('Diperbarui',sgAdminDate(p.updated_at))}${sgAdminValue('Koneksi',cloudReady?'Terhubung':'Tidak terhubung')}</div><div class="form-footer">${sgAdminButton('own-profile-edit','Edit profil','edit','primary')}</div></section>
    <div class="sx-security-grid"><section class="sg-admin-panel"><div class="stat-icon">${ico('lock')}</div><h3>PIN Nakes</h3><p>${escapeHtml(pinState)}. PIN tidak pernah ditampilkan kembali; database hanya menyimpan hash.</p><div class="sx-security-state">${sxBadge(pinState,hasPin===true?'green':hasPin===false?'gold':'gray')}<small>${escapeHtml(grant)}</small></div>${sgAdminButton('pin-change',hasPin?'Ganti PIN':'Atur PIN','key','primary')}</section><section class="sg-admin-panel"><div class="stat-icon">${ico('mail')}</div><h3>Password akun</h3><p>Password lama tidak dapat dibaca. Kirim email reset ke alamat login milik akun ini.</p>${sgAdminButton('self-password-reset','Kirim tautan reset','mail','primary')}</section></div>
    <div class="sg-admin-table-foot">Untuk menjaga jejak audit, gunakan akun individual dan jangan membagikan email, password, maupun PIN antarpetugas. Hak akses role dan status akun tetap hanya dapat diubah administrator.</div>`;
}

function sxOpenPinModal() {
  sgAdminModal(`${sgAdminModalHead('Keamanan akun','Atur / ganti PIN Nakes','Gunakan PIN numerik pribadi. Saat mengganti PIN yang sudah ada, masukkan PIN lama untuk verifikasi.')}
    <form id="sxPinForm"><div class="field"><label>PIN saat ini <small>(wajib bila PIN sudah pernah diatur)</small></label><input name="current_pin" type="password" inputmode="numeric" autocomplete="current-password" maxlength="12" placeholder="Kosongkan hanya untuk pengaturan pertama"></div><div class="field"><label>PIN baru</label><input name="new_pin" type="password" inputmode="numeric" autocomplete="new-password" minlength="6" maxlength="12" pattern="[0-9]{6,12}" required placeholder="6–12 angka"></div><div class="field"><label>Ulangi PIN baru</label><input name="confirm_pin" type="password" inputmode="numeric" autocomplete="new-password" minlength="6" maxlength="12" pattern="[0-9]{6,12}" required placeholder="Ketik ulang PIN"></div><div class="sg-admin-modal-note">PIN digunakan untuk konfirmasi perubahan data pasien dan operasional. Jangan gunakan tanggal lahir atau PIN yang sama dengan akun lain.</div><div class="form-footer"><button type="button" class="btn secondary" data-sga-close>Batal</button><button type="submit" class="btn">Simpan PIN</button></div></form>`);
}

function sxAttentionModal(entryId) {
  const e=sgAdminData.entries.find(x=>x.id===entryId); if(!e)return;
  const existing=sxReview(entryId);
  sgAdminModal(`${sgAdminModalHead('Peninjauan catatan pasien','Status tinjauan','Catat bahwa tanda yang dipilih pasien telah ditinjau atau memerlukan follow-up. Ini bukan penilaian tingkat kegawatan otomatis.')}
    <div class="sg-admin-detail-section"><b>${escapeHtml(sxPatientLabel(e.patient_id))}</b><p>${sgAdminDate(e.entry_date)} · ${(e.flags||[]).length} tanda yang dilaporkan</p><p>${escapeHtml((e.flags||[]).join(' · ')||'Tidak ada tanda perhatian')}</p></div>
    <form id="sxReviewForm"><input type="hidden" name="daily_entry_id" value="${escapeHtml(e.id)}"><input type="hidden" name="patient_id" value="${escapeHtml(e.patient_id)}"><div class="field"><label>Status</label><select name="review_status"><option value="reviewed" ${existing?.review_status==='reviewed'?'selected':''}>Sudah ditinjau</option><option value="follow_up" ${existing?.review_status==='follow_up'?'selected':''}>Perlu tindak lanjut</option></select></div><div class="field"><label>Catatan peninjauan</label><textarea name="review_note" maxlength="3000" rows="4">${escapeHtml(existing?.review_note||'')}</textarea></div><div class="form-footer"><button type="button" class="btn secondary" data-sga-close>Batal</button><button type="submit" class="btn">Simpan status</button></div></form>`);
}

function sxCardReviewModal(cardId) {
  const c=sgAdminData.communicationCards.find(x=>x.id===cardId); if(!c)return;
  const r=sxCardReview(cardId);
  sgAdminModal(`${sgAdminModalHead('Kartu komunikasi','Catat pembahasan','Gunakan status ini untuk menandai apakah isi kartu sudah dibahas. Status ini bukan bukti tindakan medis.')}
    <div class="sg-admin-detail-section"><b>${escapeHtml(c.patient_name||sxPatientLabel(c.patient_id))}</b><p>${sgAdminDate(c.card_date)}</p><p>${escapeHtml(c.main_concern||'Tidak ada keluhan utama')}</p></div>
    <form id="sxCardReviewForm"><input type="hidden" name="communication_card_id" value="${escapeHtml(c.id)}"><input type="hidden" name="patient_id" value="${escapeHtml(c.patient_id)}"><div class="field"><label>Status pembahasan</label><select name="status"><option value="received" ${r?.status==='received'?'selected':''}>Diterima / belum dibahas</option><option value="discussed" ${r?.status==='discussed'?'selected':''}>Sudah dibahas</option></select></div><div class="field"><label>Catatan pembahasan (opsional)</label><textarea name="note" maxlength="3000" rows="4">${escapeHtml(r?.note||'')}</textarea></div><div class="form-footer"><button type="button" class="btn secondary" data-sga-close>Batal</button><button type="submit" class="btn">Simpan</button></div></form>`);
}

function sxReportData(type) {
  const profiles=sgAdminData.profiles;
  let headers=[],rows=[];
  if(type==='patients') { headers=['Nama','No RM','Email login','Usia','Jenis kelamin','Diagnosis utama','Kondisi penyerta','Jenis perawatan','Berat kering kg (jika relevan)','Batas cairan ml (jika relevan)','Alamat','Status akun','Dibuat']; rows=profiles.filter(p=>p.role==='patient').map(p=>[p.full_name,p.medical_record_number,p.email,p.age,p.gender,p.primary_condition,(p.comorbid_conditions||[]).join('; '),p.care_status,p.dry_weight_kg,p.fluid_limit_ml,p.address,p.is_active===false?'Nonaktif':'Aktif',p.created_at]); }
  else if(type==='entries') { headers=['Nama pasien','No RM','Tanggal','Skala gejala','Tanda bahaya','Keterangan tanda bahaya','Checklist','Parameter khusus kondisi','Asesmen holistik','Dialisis (bila relevan)','Bengkak (bila relevan)','Berat kg','Cairan ml (jika dipantau)','Tidur jam','Keluhan','Status tinjauan','Catatan tinjauan']; rows=sgAdminData.entries.map(e=>{const r=sxReview(e.id);return [sxPatientLabel(e.patient_id),sxPerson(e.patient_id)?.medical_record_number,e.entry_date,e.scores,e.flags,e.red_flag_note,e.checks,e.condition_data,e.holistic_assessment,e.dialysis_status,e.swelling_level,e.weight_kg,e.fluid_ml,e.sleep_hours,e.complaint,r?.review_status||'Belum ditinjau',r?.review_note||''];}); }
  else if(type==='visits') { headers=['Nama pasien','No RM','Jenis visit','Tanggal','Jam','Status','Lokasi','Nakes','Persiapan','Tanda vital','Catatan','Hasil','Tindak lanjut']; rows=sgAdminData.visits.map(v=>[sxPatientLabel(v.patient_id),sxPerson(v.patient_id)?.medical_record_number,v.visit_type,v.visit_date,v.visit_time,v.status,v.location,v.nakes_name,v.preparation,v.vitals,v.note,v.result,v.followup]); }
  else if(type==='cards') { headers=['Nama pasien','Tanggal','Keluhan utama','Pertanyaan','Dukungan','Status pembahasan','Catatan pembahasan']; rows=sgAdminData.communicationCards.map(c=>{const r=sxCardReview(c.id);return [c.patient_name||sxPatientLabel(c.patient_id),c.card_date,c.main_concern,c.questions,c.support_needed,r?.status||'Belum ditandai',r?.note||''];}); }
  else if(type==='support') { headers=['Nama pasien','Kategori','Penulis','Isi catatan','Dibuat']; rows=sgAdminData.supportNotes.map(n=>[sxPatientLabel(n.patient_id),n.section_key,sxPerson(n.author_id)?.full_name,n.body,n.created_at]); }
  else if(type==='accounts') { headers=['Nama','Email login','UUID','Role','Status','Dibuat']; rows=profiles.filter(p=>['patient','nakes','family'].includes(p.role)).map(p=>[p.full_name,p.email,p.id,p.role,p.is_active===false?'Nonaktif':'Aktif',p.created_at]); }
  else if(type==='followups') { headers=['Judul','Pasien','No RM','Rincian','Tenggat','Status','Penanggung jawab','Dibuat']; rows=(sgAdminData.followups||[]).map(f=>[f.title,sxPatientLabel(f.patient_id),sxPerson(f.patient_id)?.medical_record_number,f.details,f.due_date,sxFollowupStatus(f.status),sxPerson(f.assigned_to)?.full_name,f.created_at]); }
  else if(type==='audit') { headers=['Waktu','Aktor','Role aktor','Aksi','Tabel','ID rekam','Pasien','Kolom berubah']; rows=(sgAdminData.auditLogs||[]).map(l=>[l.occurred_at,sxPerson(l.actor_id)?.full_name,l.actor_role,l.action,l.table_name,l.record_id,sxPatientLabel(l.patient_id),(l.changed_fields||[]).join('; ')]); }
  else return null;
  return {headers,rows};
}
function sxExportReport(type) {
  const data=sxReportData(type); if(!data){toast('Jenis laporan tidak dikenal.','error');return;}
  sxDownloadCsv(`dirawat-${type}-${today()}.csv`,data.headers,data.rows);
}
function sxReportTypeTitle(type) {
  return ({patients:'Direktori Pasien',entries:'Catatan Harian dan Asesmen Holistik',visits:'Pemeriksaan dan Hasil Visit',cards:'Kartu Komunikasi Pasien',support:'Catatan Pendampingan Pasien',accounts:'Direktori Akun Pengguna',followups:'Tindak Lanjut Layanan',audit:'Audit Aktivitas Sistem'})[type]||'Laporan Dirawat';
}
function sxReportCell(value, header='') {
  if(value===null||value===undefined||value==='')return '—';
  if(Array.isArray(value))return value.length?value.map(x=>String(x)).join(' • '):'—';
  if(typeof value==='object') {
    const entries=Object.entries(value);
    if(!entries.length)return '—';
    const labels={nyeri:'Nyeri',gatal:'Gatal',sesak:'Sesak',mual:'Mual',lelah:'Lelah',cemas:'Cemas',sedih:'Sedih',nafsu_makan:'Nafsu makan',tidur:'Tidur',kesejahteraan:'Kesejahteraan',bp:'Tekanan darah',pulse:'Nadi',rr:'Frekuensi napas',temp:'Suhu',spo2:'SpO₂',weight:'Berat badan',done:'Selesai',total:'Total'};
    return entries.map(([k,v])=>`${labels[k]||k.replace(/_/g,' ')}: ${typeof v==='object'?JSON.stringify(v):String(v)}`).join(' • ');
  }
  if(typeof value==='boolean')return value?'Ya':'Tidak';
  if(/tanggal|waktu|dibuat/i.test(header)&&typeof value==='string'&&/^\d{4}-\d{2}-\d{2}/.test(value))return sxDateTime(value);
  return String(value);
}
function sxReportRange(type, rows) {
  const idx={patients:10,entries:2,visits:3,cards:1,support:4,accounts:5,followups:7,audit:0}[type];
  const values=(rows||[]).map(r=>r[idx]).filter(Boolean).map(v=>new Date(v)).filter(d=>!Number.isNaN(d.getTime())).sort((a,b)=>a-b);
  if(!values.length)return 'Mengikuti tanggal yang tersedia pada setiap rekam';
  const date=d=>d.toLocaleDateString('id-ID',{day:'2-digit',month:'long',year:'numeric'});
  return values.length===1||date(values[0])===date(values[values.length-1])?date(values[0]):`${date(values[0])} sampai ${date(values[values.length-1])}`;
}
function sxReportSummary(type) {
  const patients=(sgAdminData.profiles||[]).filter(p=>p.role==='patient');
  const followups=sgAdminData.followups||[];
  const overdue=followups.filter(f=>!['done','cancelled'].includes(f.status)&&f.due_date<today());
  if(type==='patients')return [['Jumlah pasien',patients.length],['Akun aktif',patients.filter(p=>p.is_active!==false).length],['Akun nonaktif',patients.filter(p=>p.is_active===false).length]];
  if(type==='entries')return [['Total catatan',sgAdminData.entries.length],['Catatan dengan tanda perhatian yang dilaporkan',sgAdminData.entries.filter(e=>(e.flags||[]).length>0).length],['Catatan bertanda perlu tindak lanjut',sgAdminData.entries.filter(e=>sxReview(e.id)?.review_status==='follow_up').length]];
  if(type==='visits')return [['Total visit',sgAdminData.visits.length],['Selesai',sgAdminData.visits.filter(v=>v.status==='Selesai').length],['Terjadwal',sgAdminData.visits.filter(v=>v.status==='Terjadwal').length],['Dibatalkan',sgAdminData.visits.filter(v=>v.status==='Dibatalkan').length]];
  if(type==='cards')return [['Total kartu komunikasi',sgAdminData.communicationCards.length],['Sudah dibahas',(sgAdminData.communicationCards||[]).filter(c=>sxCardReview(c.id)?.status==='discussed').length],['Belum ditandai',(sgAdminData.communicationCards||[]).filter(c=>!sxCardReview(c.id)).length]];
  if(type==='support')return [['Total catatan pendampingan',sgAdminData.supportNotes.length],['Praktis',sgAdminData.supportNotes.filter(x=>x.section_key==='pendampingan').length],['Spiritual / emosional',sgAdminData.supportNotes.filter(x=>x.section_key==='spiritual').length],['Pilihan perawatan',sgAdminData.supportNotes.filter(x=>x.section_key==='dialisis').length],['Perawatan berfokus kenyamanan',sgAdminData.supportNotes.filter(x=>x.section_key==='akhir').length]];
  if(type==='accounts')return [['Total akun non-admin',sgAdminData.profiles.filter(p=>['patient','nakes','family'].includes(p.role)).length],['Pasien',sgAdminData.profiles.filter(p=>p.role==='patient').length],['Nakes',sgAdminData.profiles.filter(p=>p.role==='nakes').length],['Keluarga',sgAdminData.profiles.filter(p=>p.role==='family').length]];
  if(type==='followups')return [['Total tindak lanjut',followups.length],['Belum dikerjakan',followups.filter(f=>f.status==='open').length],['Sedang dikerjakan',followups.filter(f=>f.status==='in_progress').length],['Selesai',followups.filter(f=>f.status==='done').length],['Melewati tenggat',overdue.length]];
  if(type==='audit')return [['Total aktivitas tercatat',(sgAdminData.auditLogs||[]).length],['Aktor berbeda',new Set((sgAdminData.auditLogs||[]).map(l=>l.actor_id).filter(Boolean)).size],['Jenis tabel berbeda',new Set((sgAdminData.auditLogs||[]).map(l=>l.table_name).filter(Boolean)).size]];
  return [['Jumlah rekam',0]];
}
function sxReportPurpose(type, count) {
  const purposes={
    patients:'Dokumen ini menyajikan direktori pasien beserta identitas administratif dan status akun yang tercatat pada Dirawat.',
    entries:'Dokumen ini merangkum catatan harian, skala gejala, tanda bahaya yang dilaporkan, parameter khusus kondisi, dan asesmen holistik sebagaimana tercatat. Ringkasan ini bukan penilaian klinis otomatis.',
    visits:'Dokumen ini merangkum jadwal, status, hasil pemeriksaan, tanda vital, dan tindak lanjut visit yang telah dicatat pada sistem.',
    cards:'Dokumen ini merangkum komunikasi pasien yang berisi keluhan utama, pertanyaan, dukungan yang dibutuhkan, serta status pembahasan oleh petugas.',
    support:'Dokumen ini menghimpun catatan pendampingan yang tercatat berdasarkan kategori dukungan praktis, spiritual/emosional, pilihan perawatan, dan perawatan berfokus kenyamanan.',
    accounts:'Dokumen ini menyajikan daftar akun pengguna dan statusnya untuk keperluan administrasi akses Dirawat.',
    followups:'Dokumen ini menyajikan daftar pekerjaan tindak lanjut, tanggal tenggat, penanggung jawab, serta status penyelesaian yang tercatat.',
    audit:'Dokumen ini menyajikan jejak aktivitas yang terekam pada audit sistem. Log ini mencatat jenis operasi dan nama kolom yang berubah, bukan nilai klinis sebelum atau sesudah perubahan.'
  };
  return `${purposes[type]||'Dokumen ini menyajikan data yang tercatat pada sistem Dirawat.'} Jumlah rekam yang disertakan dalam dokumen ini adalah ${count} baris.`;
}
function sxPrintReport(type) {
  const data=sxReportData(type); if(!data){toast('Jenis laporan tidak dikenal.','error');return;}
  if(!data.rows.length){toast('Belum ada data untuk jenis laporan ini.','warn');return;}
  const identity=sxGetReportIdentity();
  const title=sxReportTypeTitle(type);
  const now=new Date();
  const documentNumber=`DRW/${String(type).toUpperCase()}/${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}/${String(now.getHours()).padStart(2,'0')}${String(now.getMinutes()).padStart(2,'0')}${String(now.getSeconds()).padStart(2,'0')}`;
  const author=cloudProfile?.full_name||currentUser?.name||'Petugas Dirawat';
  const role=sgIsAdminUser()?'Administrator':'Tenaga Kesehatan';
  const summary=sxReportSummary(type);
  const summaryMarkup=summary.map(([label,value])=>`<div class="summary-item"><span>${escapeHtml(label)}</span><b>${escapeHtml(value)}</b></div>`).join('');
  const table=`<table class="data-table"><thead><tr><th>No.</th>${data.headers.map(h=>`<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${data.rows.map((row,index)=>`<tr><td class="row-no">${index+1}</td>${row.map((value,i)=>`<td>${escapeHtml(sxReportCell(value,data.headers[i]))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const win=window.open('','_blank');
  if(!win){toast('Popup diblokir. Izinkan popup agar laporan dapat disimpan sebagai PDF.','error');return;}
  const facility=identity.facilityName||'NAMA RUMAH SAKIT / FASILITAS KESEHATAN';
  const address=identity.address||'Alamat fasilitas kesehatan belum diatur';
  const contact=[identity.phone,identity.email].filter(Boolean).join('  |  ')||'Telepon / email fasilitas belum diatur';
  win.document.open();
  win.document.write(`<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)} · Dirawat</title><style>
    *{box-sizing:border-box}html,body{margin:0;padding:0;color:#172e2b;font-family:Arial,Helvetica,sans-serif;font-size:10pt;line-height:1.45;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    @page{size:A4 landscape;margin:14mm 12mm 15mm}
    body{padding:0 0 18mm}.letterhead{display:grid;grid-template-columns:60px 1fr;gap:13px;align-items:center;padding:0 0 12px;border-bottom:3px double #1f514a;margin-bottom:18px}.logo{width:56px;height:56px;border:2px solid #1f514a;color:#1f514a;display:grid;place-items:center;font-size:17px;font-weight:800;letter-spacing:-1px}.facility{text-align:center}.facility h1{margin:0 0 3px;font-size:18px;letter-spacing:.04em;text-transform:uppercase}.facility .address,.facility .contact{font-size:9px;color:#455d57;margin:1px 0}.system-tag{font-size:8px;font-weight:bold;letter-spacing:.13em;color:#52756d;text-transform:uppercase;margin-bottom:3px}
    .document-title{text-align:center;margin:0 0 14px}.document-title h2{font-size:16px;text-transform:uppercase;text-decoration:underline;text-underline-offset:5px;margin:0 0 8px;letter-spacing:.04em}.doc-meta{width:100%;border-collapse:collapse;margin:0 0 12px}.doc-meta td{border:0;padding:2px 5px;font-size:9px;vertical-align:top}.doc-meta td:first-child{width:135px;color:#5b6d66}.section{margin:15px 0}.section h3{font-size:11px;margin:0 0 6px;text-transform:uppercase;letter-spacing:.045em;color:#1f514a;border-bottom:1px solid #aabeb5;padding-bottom:4px}.purpose{font-size:9.5px;margin:0}.summary-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px}.summary-item{border:1px solid #d3ded8;padding:8px 9px;min-height:47px;break-inside:avoid}.summary-item span{display:block;font-size:8px;color:#586d65;margin-bottom:3px}.summary-item b{font-size:13px;color:#1d4942}.data-table{width:100%;border-collapse:collapse;table-layout:auto;font-size:7.8px}.data-table th,.data-table td{border:1px solid #aebeb6;padding:5px;text-align:left;vertical-align:top;overflow-wrap:anywhere;word-break:normal}.data-table th{background:#eaf1ed;color:#193e37;font-size:7.3px;text-transform:uppercase;letter-spacing:.02em}.data-table tr{break-inside:avoid}.data-table thead{display:table-header-group}.data-table .row-no{width:24px;text-align:center}.sign-grid{display:grid;grid-template-columns:1fr 1fr;gap:30px;margin:28px 7% 0;break-inside:avoid}.sign-box{text-align:center;min-height:125px;font-size:9px}.sign-title{margin-bottom:5px}.sign-space{height:68px}.sign-name{display:inline-block;min-width:190px;padding-top:4px;border-top:1px solid #223a34;font-weight:bold}.sign-role{font-size:8px;color:#5e7068;margin-top:3px}.document-note{font-size:8px;color:#586b63;margin-top:18px;border-top:1px solid #cbd7d0;padding-top:7px}.page-footer{position:fixed;bottom:-10mm;left:0;right:0;border-top:1px solid #c9d5ce;padding-top:4px;display:flex;justify-content:space-between;font-size:7px;color:#61736b;background:#fff}.kop-warning{font-size:8px;color:#8b4d29;text-align:center;margin:0 0 7px}.confidential{font-weight:bold;letter-spacing:.08em;text-transform:uppercase;color:#375b53}
    @media screen{body{padding:14mm;background:#f0f3f0}.paper{background:#fff;max-width:1100px;margin:auto;padding:17mm 15mm;box-shadow:0 8px 35px #1a33251a}.page-footer{position:static;margin-top:24px}.toolbar{max-width:1100px;margin:0 auto 12px;text-align:right}.toolbar button{border:0;background:#174f4a;color:white;border-radius:7px;padding:9px 14px;font-weight:bold;cursor:pointer}}
    @media print{.toolbar{display:none}.paper{padding:0}.page-footer{position:fixed}.data-table{font-size:7.4px}}
    </style></head><body><div class="toolbar"><button onclick="window.print()">Cetak / Simpan sebagai PDF</button></div><main class="paper">
    <header class="letterhead"><div class="logo">DR</div><div class="facility"><div class="system-tag">Dirawat · Pendampingan Kesehatan Holistik</div><h1>${escapeHtml(facility)}</h1><p class="address">${escapeHtml(address)}</p><p class="contact">${escapeHtml(contact)}</p></div></header>
    ${identity.facilityName?'':'<p class="kop-warning">KOP FASILITAS BELUM DIATUR — lengkapi identitas fasilitas pada halaman Laporan sebelum dokumen digunakan secara resmi.</p>'}
    <div class="document-title"><h2>Laporan ${escapeHtml(title)}</h2><div class="confidential">Dokumen internal · Informasi pasien bersifat rahasia</div></div>
    <table class="doc-meta"><tbody><tr><td>Nomor dokumen</td><td>: ${escapeHtml(documentNumber)}</td><td>Tanggal diterbitkan</td><td>: ${escapeHtml(now.toLocaleString('id-ID',{dateStyle:'long',timeStyle:'short'}))}</td></tr><tr><td>Periode data</td><td>: ${escapeHtml(sxReportRange(type,data.rows))}</td><td>Disusun oleh</td><td>: ${escapeHtml(author)} (${escapeHtml(role)})</td></tr><tr><td>Sumber data</td><td colspan="3">: Database Dirawat · data yang dapat diakses oleh akun aktif saat dokumen dibuat</td></tr></tbody></table>
    <section class="section"><h3>I. Maksud dan cakupan laporan</h3><p class="purpose">${escapeHtml(sxReportPurpose(type,data.rows.length))}</p></section>
    <section class="section"><h3>II. Ringkasan data</h3><div class="summary-grid">${summaryMarkup}</div></section>
    <section class="section"><h3>III. Rincian data</h3>${table}</section>
    <section class="section"><h3>IV. Catatan dan pengesahan</h3><p class="purpose">Dokumen ini dihasilkan berdasarkan data yang tersimpan pada sistem pada waktu penerbitan. Informasi yang kosong ditampilkan sebagai tanda belum tersedia dan tidak ditafsirkan sebagai kondisi klinis. Penilaian, keputusan, dan tindak lanjut medis tetap menjadi kewenangan tenaga kesehatan yang berwenang.</p>
    <div class="sign-grid"><div class="sign-box"><div class="sign-title">Disusun oleh,</div><div class="sign-space"></div><div class="sign-name">${escapeHtml(author)}</div><div class="sign-role">${escapeHtml(role)}</div></div><div class="sign-box"><div class="sign-title">Mengetahui / Menyetujui,</div><div class="sign-space"></div><div class="sign-name">Nama dan tanda tangan pejabat berwenang</div><div class="sign-role">Jabatan / unit kerja</div></div></div></section>
    <p class="document-note">Dirawat — Platform Pendampingan Kesehatan Holistik. Dokumen ini berisi data pribadi dan/atau informasi kesehatan. Penggunaan, pencetakan, penyimpanan, dan distribusi wajib mengikuti kebijakan kerahasiaan serta tata kelola rekam medis fasilitas kesehatan.</p>
    </main><footer class="page-footer"><span>Nomor: ${escapeHtml(documentNumber)}</span><span>Dirawat · Dokumen internal dan rahasia</span></footer><script>window.addEventListener('load',()=>setTimeout(()=>window.print(),350));<\/script></body></html>`);
  win.document.close();
  toast('Laporan siap. Pada dialog cetak, pilih “Simpan sebagai PDF”.');
}


/* Navigation and filtering events for the expanded workspace. */
document.addEventListener('change',event=>{
  const filter=event.target.closest('[data-sx-filter]');
  if(filter) {
    const key=filter.dataset.sxFilter;
    const values={}; $$('[data-sx-filter]').forEach(el=>values[el.dataset.sxFilter]=el.value);
    $$('[data-sg-row="entries"]').forEach(row=>{
      const searchPass=!values['entry-patient']||row.dataset.patient===values['entry-patient'];
      const hasFlag=row.querySelector('td:nth-child(5) .badge.red')!==null;
      const flagPass=!values['entry-flag']||(values['entry-flag']==='flagged'?hasFlag:!hasFlag);
      const reviewText=row.querySelector('td:nth-child(6)')?.textContent||'';
      const reviewPass=!values['entry-review']||(values['entry-review']==='unreviewed'?reviewText.includes('Belum ditinjau'):values['entry-review']==='reviewed'?reviewText.includes('Sudah ditinjau'):reviewText.includes('Perlu tindak lanjut'));
      const query=$('[data-sg-search=entries]')?.value.trim().toLowerCase()||'';
      const textPass=!query||String(row.dataset.search||'').includes(query);
      row.hidden=!(searchPass&&flagPass&&reviewPass&&textPass);
    });
  }
  const history=event.target.closest('[data-sx-history]');
  if(history) {
    const key=history.dataset.sxHistory;
    if(key==='patient') { sxHistory.patientId=history.value; if(!history.value)sxHistory.metric='count'; else if(sxHistory.metric==='count')sxHistory.metric='score:nyeri'; }
    if(key==='metric')sxHistory.metric=history.value;
    if(key==='days')sxHistory.days=Number(history.value)||30;
    go('admin-history');
  }
});

document.addEventListener('click',async event=>{
  const button=event.target.closest('[data-sga]'); if(!button||!sgIsStaffUser())return;
  if(button.dataset.sga==='report-identity-clear') {
    if(confirm('Hapus identitas kop laporan yang tersimpan pada browser ini?')){localStorage.removeItem('siginjal_report_identity_v1');renderPage();toast('Identitas kop laporan dihapus.');}
    return;
  }
  const action=button.dataset.sga,id=button.dataset.id;
  if(action==='followup-new'){if(await ensureAdminPin())sxFollowupModal(null,button.dataset.patientId||'');return;}
  if(action==='followup-from-entry'){const e=sgAdminData.entries.find(x=>x.id===id);if(e&&await ensureAdminPin())sxFollowupModal(null,e.patient_id,e.id);return;}
  if(action==='followup-edit'){if(await ensureAdminPin())sxFollowupModal(id);return;}
  if(action==='followup-done'){
    if(!(await ensureAdminPin()))return;
    const f=(sgAdminData.followups||[]).find(x=>x.id===id);if(!f)return;
    const {error}=await supabaseClient.from('care_followups').update({status:'done',completed_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq('id',id);
    if(error)toast(error.message,'error');else{await loadAdminData(false);toast('Tindak lanjut ditandai selesai.');}return;
  }
  if(action==='followup-delete'){if(await ensureAdminPin())await sgAdminDelete('care_followups',id,'tindak lanjut');return;}
  if(action==='attention-review'){if(await ensureAdminPin())sxAttentionModal(id);return;}
  if(action==='card-review'){if(await ensureAdminPin())sxCardReviewModal(id);return;}
  if(action==='own-profile-edit'){showOwnProfileEditor();return;}
  if(action==='pin-change'){sxOpenPinModal();return;}
  if(action==='self-password-reset'){const {data:{session}}=await supabaseClient.auth.getSession();if(!session?.user?.email){toast('Email sesi tidak tersedia.','error');return;}if(confirm(`Kirim tautan reset password ke ${session.user.email}?`)){const {error}=await supabaseClient.auth.resetPasswordForEmail(session.user.email,{redirectTo:`${location.origin}${location.pathname}`});if(error)toast(error.message,'error');else toast('Tautan reset password dikirim ke email akun ini.');}return;}
  if(action==='report-export'){sxExportReport(button.dataset.report);return;}
  if(action==='report-print'){sxPrintReport(button.dataset.report);return;}
});

document.addEventListener('submit',async event=>{
  const form=event.target;
  if(!form)return;
  if(form.id==='sxReportIdentityForm') {
    event.preventDefault();event.stopPropagation();
    const d=new FormData(form);
    const identity={facilityName:String(d.get('facility_name')||'').trim(),address:String(d.get('address')||'').trim(),phone:String(d.get('phone')||'').trim(),email:String(d.get('email')||'').trim()};
    if(!identity.facilityName){toast('Nama rumah sakit / fasilitas kesehatan wajib diisi.','error');return;}
    try{localStorage.setItem('siginjal_report_identity_v1',JSON.stringify(identity));renderPage();toast('Identitas kop laporan tersimpan pada perangkat ini.');}
    catch(error){console.error(error);toast('Identitas kop gagal disimpan di browser.','error');}
    return;
  }
  if(form.id==='sxFollowupForm') {
    event.preventDefault();event.stopPropagation();
    if(!(await sgAdminEnsureStaffSession())||!(await ensureAdminPin()))return;
    const button=form.querySelector('button[type="submit"]');if(button)button.disabled=true;
    const data=new FormData(form);const id=String(data.get('id')||'');
    const existingFollowup=(sgAdminData.followups||[]).find(x=>x.id===id);
    const payload={patient_id:data.get('patient_id'),source_entry_id:data.get('source_entry_id')||null,title:String(data.get('title')||'').trim(),details:String(data.get('details')||'').trim(),due_date:data.get('due_date'),status:data.get('status'),assigned_to:data.get('assigned_to')||null,completed_at:data.get('status')==='done'?(existingFollowup?.completed_at||new Date().toISOString()):null,updated_at:new Date().toISOString()};
    if(!payload.title){toast('Judul tindak lanjut wajib diisi.','error');if(button)button.disabled=false;return;}
    try {
      let result;
      if(id)result=await supabaseClient.from('care_followups').update(payload).eq('id',id);
      else result=await supabaseClient.from('care_followups').insert({...payload,created_by:cloudSessionUser.id});
      if(result.error)throw result.error;
      $('#modalRoot').innerHTML='';await loadAdminData(false);toast('Tindak lanjut berhasil disimpan.');
    } catch(error){console.error(error);toast(error.message||'Tindak lanjut gagal disimpan.','error');if(button)button.disabled=false;}
    return;
  }
  if(form.id==='sxReviewForm') {
    event.preventDefault();event.stopPropagation();
    if(!(await sgAdminEnsureStaffSession())||!(await ensureAdminPin()))return;
    const d=new FormData(form);const payload={daily_entry_id:d.get('daily_entry_id'),patient_id:d.get('patient_id'),review_status:d.get('review_status'),review_note:String(d.get('review_note')||'').trim(),reviewed_by:cloudSessionUser.id,updated_at:new Date().toISOString()};
    try{const {error}=await supabaseClient.from('care_attention_reviews').upsert(payload,{onConflict:'daily_entry_id'});if(error)throw error;$('#modalRoot').innerHTML='';await loadAdminData(false);toast('Status tinjauan tersimpan.');}
    catch(error){console.error(error);toast(error.message||'Status tinjauan gagal disimpan.','error');}return;
  }
  if(form.id==='sxCardReviewForm') {
    event.preventDefault();event.stopPropagation();
    if(!(await sgAdminEnsureStaffSession())||!(await ensureAdminPin()))return;
    const d=new FormData(form);const payload={communication_card_id:d.get('communication_card_id'),patient_id:d.get('patient_id'),status:d.get('status'),note:String(d.get('note')||'').trim(),updated_by:cloudSessionUser.id,updated_at:new Date().toISOString()};
    try{const {error}=await supabaseClient.from('communication_card_reviews').upsert(payload,{onConflict:'communication_card_id'});if(error)throw error;$('#modalRoot').innerHTML='';await loadAdminData(false);toast('Status kartu komunikasi diperbarui.');}
    catch(error){console.error(error);toast(error.message||'Status kartu komunikasi gagal disimpan.','error');}return;
  }
  if(form.id==='sxPinForm') {
    event.preventDefault();event.stopPropagation();
    if(!(await sgAdminEnsureStaffSession()))return;
    const d=new FormData(form);const next=String(d.get('new_pin')||'');
    if(!/^\d{6,12}$/.test(next)){toast('PIN harus terdiri dari 6–12 angka.','error');return;}
    if(next!==String(d.get('confirm_pin')||'')){toast('Konfirmasi PIN tidak sama.','error');return;}
    const submit=form.querySelector('button[type="submit"]');if(submit)submit.disabled=true;
    try{const {data,error}=await supabaseClient.rpc('set_my_nakes_pin',{p_new_pin:next,p_current_pin:String(d.get('current_pin')||'')||null});if(error)throw error;if(data!==true)throw new Error('PIN saat ini tidak sesuai atau akun tidak memenuhi syarat.');$('#modalRoot').innerHTML='';await sxLoadSecurityStatus();go('admin-profile');toast('PIN berhasil diperbarui.');}
    catch(error){console.error(error);toast(error.message||'PIN gagal diperbarui.','error');if(submit)submit.disabled=false;}return;
  }
});


/* Extend the patient record view with persisted review state and operational follow-ups. */
const sxBasePatientDetails = openAdminPatientDetails;
openAdminPatientDetails = function(id) {
  sxBasePatientDetails(id);
  const container=$('#modalRoot .sg-admin-patient-detail');
  if(!container)return;
  const entries=sgAdminData.entries.filter(e=>e.patient_id===id && (e.flags||[]).length).sort((a,b)=>String(b.entry_date).localeCompare(String(a.entry_date)));
  const followups=(sgAdminData.followups||[]).filter(f=>f.patient_id===id).sort((a,b)=>String(a.due_date).localeCompare(String(b.due_date)));
  const reviewRows=entries.length?entries.map(e=>`<div class="sx-record-line"><div><b>${sgAdminDate(e.entry_date)}</b><span>${escapeHtml((e.flags||[]).join(' · '))}</span></div><div>${sxReviewBadge(e)}${sgAdminButton('attention-review','Tinjau','check','quiet',`data-id="${e.id}"`)}</div></div>`).join(''):sgAdminEmpty('Tidak ada tanda perhatian','Belum ada tanda perhatian yang dipilih dalam catatan harian pasien.');
  const followupRows=followups.length?followups.map(f=>`<div class="sx-record-line"><div><b>${escapeHtml(f.title)}</b><span>${sgAdminDate(f.due_date)} · ${escapeHtml(sxPerson(f.assigned_to)?.full_name||'Belum ditugaskan')}</span></div><div>${sxBadge(sxFollowupStatus(f.status),f.status==='done'?'green':f.status==='cancelled'?'gray':'gold')}${sgAdminButton('followup-edit','Edit','edit','quiet',`data-id="${f.id}"`)}</div></div>`).join(''):sgAdminEmpty('Belum ada tindak lanjut','Buat tugas lanjutan jika ada rencana yang telah disepakati.');
  container.insertAdjacentHTML('beforeend',`<section class="sg-admin-detail-section"><div class="sg-admin-detail-section-head"><div><h3>Tanda perhatian & tinjauan</h3><p>Status tinjauan tersimpan untuk setiap catatan bertanda.</p></div><span class="sg-admin-count">${entries.length}</span></div>${reviewRows}</section><section class="sg-admin-detail-section"><div class="sg-admin-detail-section-head"><div><h3>Tindak lanjut</h3><p>Daftar tugas follow-up terkait pasien ini.</p></div>${sgAdminButton('followup-new','Tambah','plus','primary',`data-patient-id="${id}"` )}</div>${followupRows}</section>`);
};

/* Keep the expanded data modules refreshed after login and after every write. */
const sxBaseOpenApp = openApp;
openApp = function(role='patient',user) {
  const isStaffOpening = ['admin','nakes'].includes(cloudProfile?.role) || ['admin','nakes'].includes(role);
  if (isStaffOpening) {
    sxEnsureAdminCollections();
    if (cloudEnabled && cloudReady) {
      sgAdminData.loading = true;
      sgAdminData.error = '';
    }
  }
  sxBaseOpenApp(role,user);
  if(sgIsStaffUser()) { sxLoadSecurityStatus().then(()=>{ if(currentPage==='admin-profile')renderPage(); }); }
};
