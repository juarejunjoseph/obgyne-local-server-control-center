const APP_VERSION = '27.0.0-alpha.28';

document.addEventListener('submit', function (event) {
  event.preventDefault();
  event.stopPropagation();
});



const LAB_GROUPS = {
  Hematology: ['CBC','Platelet Count','Hgb/Hct','Blood Typing with RH','Protime','PTT','Clotting Time','Bleeding Time','ESR','Reticulocyte Count','Ferritin','Peripheral Smear','Malarial Smear'],
  Urinalysis: ['Routine Urinalysis','Urine Ketone','Random Urine Albumin/Creatinine Ratio','24H Urine Protein','Urine Culture and Sensitivity','Semen Analysis','Gram Stain of Vaginal Discharge','KOH of Vaginal Discharges'],
  Fecalysis: ['Routine Fecalysis','Occult Blood','Concentration Method'],
  Endocrine: ['T3','T4','FT3','FT4','TSH','FSH','LH','Estrogen','Progesterone','Prolactin','B-HCG dilution','Serum Pregnancy Test'],
  'SEROLOGY/IMMUNOLOGY': ['Dengue NS1 Ag','Dengue IgG, IgM','Typhidot','H. Pylori','VDRL/RPR','HIV','HBsAg','Anti-HBs','HBsAg titer','Anti-HCV','ASO','C3','CRP','RF/RA ANA','dsDNA'],
  'BLOOD CHEMISTRY': ['FBS','RBS','HbA1c','75g OGTT','BUN','Creatinine','Lipid Profile','Tringlyceride','Cholesterol','Uric Acid','SGOT','SGPT','Alk Phosphate','TPAG','Albumin','Sodium','Potassium','Magnesium','Total Calcium','Ionized Calcium','Amylase','Lipase','Trop I']
};

const LAB_PRESETS = {
  prenatal: { name:'Standard Prenatal Profile', tests:['CBC','Blood Typing with RH','Routine Urinalysis','HBsAg','HIV','VDRL/RPR','FBS'] },
  early: { name:'Early Booking Prenatal Profile', tests:['CBC','Blood Typing with RH','Routine Urinalysis','HBsAg','HIV','VDRL/RPR','Anti-HBs','FBS'] },
  gdm: { name:'2nd-Tri GDM Screen (24–28w)', tests:['CBC','Routine Urinalysis','75g OGTT'] },
  pcos: { name:'PCOS / Gyne Endo Panel', tests:['FSH','LH','Estrogen','Progesterone','Prolactin','TSH','FT3','FT4','FBS'] },
  preop: { name:'Pre-Op / C-Section Prep', tests:['CBC','Blood Typing with RH','Protime','PTT','Bleeding Time','Clotting Time','Routine Urinalysis','BUN','Creatinine','Sodium','Potassium','HBsAg','HIV','VDRL/RPR'] },
  vaginal: { name:'Vaginal Discharge / KOH Panel', tests:['Gram Stain of Vaginal Discharge','KOH of Vaginal Discharges','Routine Urinalysis'] }
};

const RADIOLOGY_GROUP = ['Chest Xray','ECG 12 leads','2 D Echocardiography','CT Scan','MRI'];
const RADIOLOGY_PRESETS = {
  baseline: { name:'Basic Radiology/Cardiology Workup', tests:['Chest Xray','ECG 12 leads'] },
  cardiac: { name:'Cardiac Screening', tests:['ECG 12 leads','2 D Echocardiography'] },
  advanced: { name:'Advanced Imaging', tests:['CT Scan','MRI'] }
};

const SCHEDULE_BUNDLES = {
  prenatal: { name:'Prenatal Wellness Care', rows:[
    {med:'Folic Acid',qty:'1 tablet',directions:'Before breakfast',times:'7:00 AM',am:true,noon:false,pm:false,bed:false},
    {med:'Calcium Carbonate',qty:'1 tablet',directions:'With breakfast and dinner',times:'8:00 AM / 7:00 PM',am:true,noon:false,pm:true,bed:false},
    {med:'Ferrous Sulfate',qty:'1 tablet',directions:'On empty stomach',times:'6:00 AM',am:true,noon:false,pm:false,bed:false},
    {med:'Multivitamins + DHA',qty:'1 capsule',directions:'After dinner',times:'6:00 PM',am:false,noon:false,pm:true,bed:false}
  ]},
  pih: { name:'Hypertensive Pregnancy Guard (PIH)', rows:[
    {med:'Methyldopa 250 mg',qty:'1 tablet',directions:'Three times daily',times:'6:00 AM / 2:00 PM / 10:00 PM',am:true,noon:true,pm:false,bed:true},
    {med:'Low-dose Aspirin 80 mg',qty:'1 tablet',directions:'At bedtime',times:'9:00 PM',am:false,noon:false,pm:false,bed:true},
    {med:'Calcium Carbonate',qty:'1 tablet',directions:'With meals',times:'8:00 AM / 7:00 PM',am:true,noon:false,pm:true,bed:false}
  ]},
  miscarriage: { name:'Threatened Miscarriage Support', rows:[
    {med:'Dydrogesterone 10 mg',qty:'1 tablet',directions:'Three times daily',times:'6:00 AM / 2:00 PM / 10:00 PM',am:true,noon:true,pm:false,bed:true},
    {med:'Progesterone soft capsule 200 mg',qty:'1 capsule',directions:'Deep vaginal insertion at bedtime',times:'10:00 PM',am:false,noon:false,pm:false,bed:true},
    {med:'Isoxuprine HCl 10 mg',qty:'1 tablet',directions:'As directed for cramping',times:'PRN',am:false,noon:false,pm:false,bed:false}
  ]},
  preeclampsia: { name:'Pre-eclampsia Prophylaxis', rows:[
    {med:'Calcium Carbonate',qty:'1 tablet',directions:'Twice daily with meals',times:'8:00 AM / 7:00 PM',am:true,noon:false,pm:true,bed:false},
    {med:'Low-dose Aspirin 80 mg',qty:'1 tablet',directions:'Once daily at bedtime',times:'9:00 PM',am:false,noon:false,pm:false,bed:true}
  ]}
};

const CLINICAL_REVIEW_TEXT = 'This preset is a documentation aid only. Confirm medication, dosage, schedule, laboratory tests, contraindications, allergies, gestational age, and patient-specific clinical requirements before finalizing.';

const TEMPLATES = [
  ['followup', 'Follow-up Check-up'],
  ['lab', 'Lab Request'],
  ['radiology', 'Radiology/Cardiology Request'],
  ['ultrasound', 'Ultrasound Request'],
  ['rx', 'Rx Prescription'],
  ['referral', 'Clinical Referral Letter'],
  ['pap', 'Pap Smear Request'],
  ['certificate', 'Medical Certificate'],
  ['admitting', 'Hospital Admitting Orders'],
  ['fertility', 'Fertility Tracker'],
  ['medschedule', 'Medication Schedule'],
  ['bag', 'Delivery Bag Packing List']
];



const PATIENT_STATUS_OPTIONS = ['', 'High Risk Pregnancy', 'Low Risk Pregnancy', 'Gynecologic Consult'];
const PATIENT_STATUS_COLORS = {
  'High Risk Pregnancy': 'status-high-risk',
  'Low Risk Pregnancy': 'status-low-risk',
  'Gynecologic Consult': 'status-gyne'
};
const DEFAULT_REFERRALS = [
  'Mitzi Banate, MD','Jheimar Francisco, MD','Galicano Birthing Clinic','Aura Lacdao, MD',
  'Rona Simpas, MD','Grace Andrada','Mark Agase, MD','Darwin Totesora, MD',
  'Jifamy Faeldin, MD','Archie Apa-ap, MD','Aldin Inocencio, MD','Maria Concepcion Delgado, MD'
];
const REFERRAL_KEY = 'obgyne_referral_directory_v24.1';
const NOTIFICATION_READ_KEY = 'obgyne_notification_read_v24.1';
const NOTIFICATION_SEEN_KEY = 'obgyne_notification_seen_v24.1';
const STAFF_NOTIFICATION_BASELINE_KEY = 'obgyne_staff_notification_baseline_v1';
const STAFF_NOTIFICATION_ATTENTION_KEY = 'obgyne_staff_notification_attention_v1';

function getReferralDirectory() {
  const saved = readLocal(REFERRAL_KEY, []);
  const merged = Array.from(new Set([...(Array.isArray(saved) ? saved : []), ...DEFAULT_REFERRALS].map(x => String(x || '').trim()).filter(Boolean)));
  return merged.sort((a, b) => a.localeCompare(b));
}
function saveReferralDirectory(list) { writeLocal(REFERRAL_KEY, Array.from(new Set((list || []).map(x => String(x || '').trim()).filter(Boolean))).sort()); }
function addReferralNameFromModal() {
  const input = document.getElementById('m_referredBy');
  const value = input ? input.value.trim() : '';
  if (!value) return toast('Type the referral name first.', 'warning');
  const list = getReferralDirectory();
  if (!list.some(x => x.toLowerCase() === value.toLowerCase())) {
    list.push(value);
    saveReferralDirectory(list);
    toast('Referral name added.', 'success');
  } else {
    toast('Referral name already exists.', 'info');
  }
}
function patientStatusBadge(status) {
  const value = status || 'Uncategorized';
  const cls = PATIENT_STATUS_COLORS[value] || 'status-uncategorized';
  return `<span class="patient-status-badge ${cls}">${esc(value)}</span>`;
}
function normalizePatientStatus(value) {
  return PATIENT_STATUS_OPTIONS.includes(value) ? value : '';
}

let state = {
  loggedIn: false,
  currentUser: getCurrentUser(),
  view: 'patients',
  activePatientId: '',
  activeTemplate: '',
  formData: {},
  search: '',
  patientStatusFilter: 'All',
  reports: null,
  notificationPanelOpen: false,
  historySearch: '',
  editingChartId: '',
  activeFollowUpId: '',
  patientProfileTab: 'info',
  appointmentMonth: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  selectedAppointmentDate: '',
  recordingInitialVisit: false,
  visitSummaryId: '',
  visitSummaryType: '',
  visitSummaryData: {},
  visitSummaryVisit: null,
  activeVisitId: '',
  activeVisitType: ''
};

function render() {
  document.getElementById('app').innerHTML = state.loggedIn ? layout() : loginScreen();
  clinicResumeUpdates();
}

function loginScreen() {
  return `
    <div class="login-page">
      <form class="login-card" onsubmit="event.preventDefault(); login()">
        <div class="login-logo">
          <img src="assets/logo.png" alt="Clinic Logo">
          <div>
            <h1>OB-Gyne Patient Portal</h1>
            <p>Offline-first clinical workspace</p>
          </div>
        </div>
        <div class="field">
          <label for="loginUsername">Username</label>
          <input id="loginUsername" name="username" autocomplete="username" value="" placeholder="Enter username">
        </div>
        <div class="field">
          <label for="loginPassword">Password</label>
          <input id="loginPassword" name="password" type="password" autocomplete="current-password" value="" placeholder="Enter password">
        </div>
        <button type="submit" class="btn btn-primary btn-full">Login</button>
        <p id="loginError" class="status-bad" role="alert"></p>
      </form>
    </div>
  `;
}

function isSameLocalDay(value, reference = new Date()) {
  if (!value) return false;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  return date.getFullYear() === reference.getFullYear() &&
    date.getMonth() === reference.getMonth() &&
    date.getDate() === reference.getDate();
}

function todaySummaryData() {
  const patients = getPatients();
  const charts = getCharts();
  const today = new Date();
  return {
    patientsToday: patients.filter(p => isSameLocalDay(p.updatedAt || p.createdAt, today)).length,
    newPatients: patients.filter(p => isSameLocalDay(p.createdAt, today)).length,
    clinicalRecords: charts.filter(c => isSameLocalDay(c.createdAt || c.updatedAt, today)).length,
    pendingSync: getSyncQueue().length,
    lastSync: clinicLastSync
  };
}

function sidebarTodaySummary() {
  const summary = todaySummaryData();
  return `
    <div class="sidebar-summary">
      <div class="nav-section-title">Today's Summary</div>
      <div class="summary-row"><span>Patients Today</span><b>${summary.patientsToday}</b></div>
      <div class="summary-row"><span>New Patients</span><b>${summary.newPatients}</b></div>
      <div class="summary-row"><span>Clinical Records</span><b>${summary.clinicalRecords}</b></div>
      <div class="summary-row"><span>Pending Sync</span><b data-sync-queue-count>${summary.pendingSync}</b></div>
      <div class="summary-last-sync"><span>Last Sync</span><b>${summary.lastSync ? formatDateTime(summary.lastSync) : 'Not yet synced'}</b></div>
    </div>`;
}

function formatDateTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('en-PH', {
    year: 'numeric', month: 'short', day: '2-digit',
    hour: 'numeric', minute: '2-digit'
  });
}

function layout() {
  const settings = getSettings();
  const queueCount = getSyncQueue().length;
  return `
    <div class="app-layout">
      <aside class="sidebar no-print">
        <div class="brand">
          <img src="assets/logo.png" alt="Logo">
          <div>
            <h2>${esc(settings.doctorName)}</h2>
            <small>${esc(settings.doctorTitle)}</small>
          </div>
        </div>

        <div class="nav-section-title">Main Menu</div>
        <button type="button" class="nav-btn ${state.view === 'patients' ? 'active' : ''}" onclick="goView('patients')">Patient List</button>
        <button type="button" class="nav-btn ${state.view === 'todayPatients' ? 'active' : ''}" onclick="goView('todayPatients')">Today's Patients (Beta)</button>
        <button type="button" class="nav-btn ${state.view === 'inventory' ? 'active' : ''}" onclick="goView('inventory')">Medicine Inventory</button>
        <button type="button" class="nav-btn ${state.view === 'physicalCount' ? 'active' : ''}" onclick="goView('physicalCount')">Physical Count</button>
        <button type="button" class="nav-btn ${state.view === 'dispensing' ? 'active' : ''}" onclick="goView('dispensing')">Medicine Dispensing</button>
        <button type="button" class="nav-btn ${state.view === 'appointments' ? 'active' : ''}" onclick="goView('appointments')">Appointments</button>
        <button type="button" class="nav-btn ${state.view === 'reports' ? 'active' : ''}" onclick="goView('reports')">Record Reports</button>

        ${sidebarTodaySummary()}

      </aside>

      <main class="main">
        <header class="topbar no-print">
          <h1>${screenTitle()}</h1>
          <div class="topbar-tools">
            <span data-notification-controls>${notificationBell()}</span>
            <button type="button" class="notification-bell quick-cloud-refresh" onclick="refreshClinicRecords()" aria-label="Refresh clinic records" title="Refresh clinic records">↻</button>
            <span>${esc((getCurrentUser() || {}).fullName || (getCurrentUser() || {}).username || '')} · <span data-sync-live-status>${esc(clinicStatus())}</span> · v${APP_VERSION}</span>
            <button type="button" class="icon-btn" onclick="openSystemMenu()" aria-label="Open settings and tools" title="Settings and Tools">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.14 12.94c.04-.31.06-.63.06-.94s-.02-.63-.07-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.61-.22l-2.39.96a7.1 7.1 0 0 0-1.63-.95L14.37 2.8a.49.49 0 0 0-.49-.4h-3.84a.49.49 0 0 0-.49.4l-.36 2.51c-.59.24-1.14.56-1.65.95L5.15 5.3a.49.49 0 0 0-.61.22L2.62 8.84a.5.5 0 0 0 .12.64l2.03 1.58c-.05.31-.09.65-.09.97 0 .31.03.62.08.92l-2.02 1.58a.5.5 0 0 0-.12.64l1.92 3.32c.12.22.38.31.61.22l2.38-.96c.51.4 1.07.72 1.66.96l.36 2.5c.04.24.24.41.49.41h3.84c.25 0 .45-.17.49-.41l.36-2.5c.59-.24 1.14-.56 1.65-.95l2.39.95c.23.09.49 0 .61-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.02-1.59ZM12 15.5A3.5 3.5 0 1 1 12 8a3.5 3.5 0 0 1 0 7.5Z"/></svg>
            </button>
          </div>
        </header>
        <section class="content">
          ${contentView()}
        </section>
      </main>
    </div>
    <div id="modalMount"></div>
    <div id="toastMount" class="toast-mount no-print"></div>
  `;
}

// Daily attendance is temporary browser-session state, never patient database data.
function dailyAttendance() {
  try { return JSON.parse(sessionStorage.getItem('obgyne_daily_attendance') || '{}'); }
  catch (_) { return {}; }
}
function saveDailyAttendance(value) {
  try { sessionStorage.setItem('obgyne_daily_attendance', JSON.stringify(value)); }
  catch (_) { /* Storage may be disabled; keep the current session usable. */ }
}
function noteTodayWalkIn(patientId) {
  const day = localDateKey(new Date());
  const attendance = dailyAttendance();
  if (attendance.date !== day) { attendance.date = day; attendance.walkIns = {}; attendance.done = {}; }
  attendance.walkIns = attendance.walkIns || {};
  attendance.walkIns[patientId] = attendance.walkIns[patientId] || new Date().toISOString();
  saveDailyAttendance(attendance);
}
function setTodayPatientDone(patientId, checked) {
  const day = localDateKey(new Date());
  const attendance = dailyAttendance();
  if (attendance.date !== day) { attendance.date = day; attendance.walkIns = {}; attendance.done = {}; }
  attendance.done = attendance.done || {};
  if (checked) attendance.done[patientId] = true;
  else delete attendance.done[patientId];
  saveDailyAttendance(attendance);
  render();
}
function todayPatientRows(day) {
  const patients = getPatients(), rows = new Map();
  const attendance = dailyAttendance();
  const temporaryWalkIns = attendance.date === day ? attendance.walkIns || {} : {};
  appointmentEntries().filter(item => String(item.date).slice(0, 10) === day).forEach(item => {
    rows.set(item.patient.id, { p: item.patient, status: 'Scheduled Today', rank: 0,
      order: item.appointment.createdAt || '' });
  });
  patients.forEach(p => {
    const registered = String(p.recordDate || p.createdAt || '').slice(0, 10) === day;
    const visit = getPatientChartsUnfiltered(p.id).find(chart =>
      isFollowUpChart(chart) && localDateKey(getChartVisitDate(chart)) === day);
    if (!rows.has(p.id) && (registered || visit || temporaryWalkIns[p.id])) {
      rows.set(p.id, { p, status: registered ? 'New Patient' : 'Walk-in Visit', rank: 1,
        order: temporaryWalkIns[p.id] || (visit && visit.createdAt) || p.createdAt || '' });
    }
  });
  return [...rows.values()].sort((a, b) => a.rank - b.rank || String(a.order).localeCompare(String(b.order)));
}
function todayPatientsBetaScreen() {
  const day = localDateKey(new Date());
  const attendance = dailyAttendance();
  const done = attendance.date === day ? attendance.done || {} : {};
  const rows = todayPatientRows(day);
  const table = (list, completed) => '<div class="table-wrap"><table class="data-table"><thead><tr><th>Date</th><th>Patient</th><th>Address</th><th>Status</th><th>Done</th></tr></thead><tbody>' +
    (list.map(r => '<tr tabindex="0" role="link" aria-label="Open patient '+attr(r.p.name)+'" onclick="openPatient(&quot;'+attr(r.p.id)+'&quot;)" onkeydown="if(event.target===this &amp;&amp; (event.key===&quot;Enter&quot; || event.key===&quot; &quot;)){event.preventDefault();this.click()}" style="cursor:pointer"><td>'+formatDate(day)+'</td><td><strong>'+esc(r.p.name)+'</strong></td><td>'+esc(r.p.address || '—')+'</td><td><span class="badge">'+esc(r.status)+'</span></td><td onclick="event.stopPropagation()"><input type="checkbox" aria-label="Completed checkup for '+attr(r.p.name)+'" '+(completed ? 'checked ' : '')+'onchange="setTodayPatientDone(&quot;'+attr(r.p.id)+'&quot;,this.checked)"></td></tr>').join('') || '<tr><td colspan="5">'+(completed ? 'No completed checkups today.' : 'No patients waiting today.')+'</td></tr>') + '</tbody></table></div>';
  return '<div class="card"><div class="section-head"><h2>Today&#39;s Patients (Beta)</h2><button type="button" class="btn" onclick="goView(&quot;todayPatients&quot;)">Refresh list</button></div><p class="muted">'+formatDate(day)+' · '+rows.length+' patients</p>'+table(rows.filter(r => !done[r.p.id]), false)+'<h3>Completed Checkups Today</h3>'+table(rows.filter(r => done[r.p.id]), true)+'<p class="muted">Check Done after the checkup. Completion marks last for this browser session and are cleared for a new day.</p></div>';
}

function screenTitle() {
  if (state.view === 'patients') return 'Patient List';
  if (state.view === 'todayPatients') return "Today's Patients (Beta)";
  if (state.view === 'patientDetail') return 'Patient Profile';
  if (state.view === 'formEditor') return templateTitle(state.activeTemplate);
  if (state.view === 'visitSummary') return 'Visit Summary';
  if (state.view === 'settings') return 'Profile / Settings';
  if (state.view === 'inventory') return 'Medicine Inventory';
  if (state.view === 'physicalCount') return 'Physical Count';
  if (state.view === 'dispensing') return 'Medicine Dispensing';
  if (state.view === 'appointments') return 'Appointment Calendar';
  if (state.view === 'reports') return 'Record Reports';
  return 'OB-Gyne Portal';
}

function contentView() {
  if (state.view === 'patients') return patientListScreen();
  if (state.view === 'todayPatients') return todayPatientsBetaScreen();
  if (state.view === 'patientDetail') return patientDetailScreen();
  if (state.view === 'formEditor') return formEditorScreen();
  if (state.view === 'visitSummary') return visitSummaryScreen();
  if (state.view === 'settings') return isAdministrator() ? settingsScreen() : accessDeniedScreen();
  if (state.view === 'inventory') return renderInventoryScreen();
  if (state.view === 'physicalCount') return renderPhysicalCountScreen();
  if (state.view === 'dispensing') return renderDispensingScreen();
  if (state.view === 'appointments') return appointmentCalendarScreen();
  if (state.view === 'reports') return recordReportsScreen();
  return patientListScreen();
}

async function login() {
  const form = document.querySelector('.login-card');
  const button = form.querySelector('button[type=submit]');
  if (button.disabled) return;
  const errorNode = document.getElementById('loginError');
  errorNode.textContent = '';
  button.disabled = true;
  try {
    const { user } = await clinicRequest('/login', {
      method: 'POST',
      body: { username: val('loginUsername'), password: document.getElementById('loginPassword').value }
    });
    await enterClinic(user);
  } catch (error) {
    errorNode.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

function goView(view) {
  state.view = view;
  render();
  clinicRefresh(true).catch(clinicShowError);
}

function appointmentEntries() {
  const appointments = getAppointments();
  const official = appointments.map(item => ({
    patient: getPatients().find(patient => patient.id === item.patientId),
    date: item.appointmentDate,
    appointment: item
  })).filter(item => item.patient && item.date && item.appointment.status !== 'Cancelled');

  // Backward compatibility: show legacy next-follow-up dates until an official appointment is created.
  const officialPatientIds = new Set(official.map(item => item.patient.id));
  const legacy = getPatients().map(patient => ({
    patient,
    date: getScheduledFollowUpDate(patient.id),
    appointment: { type: 'Follow-up Check-up', status: 'Scheduled', legacy: true }
  })).filter(item => item.date && !officialPatientIds.has(item.patient.id));

  return [...official, ...legacy].sort((a, b) => {
    const dateCompare = String(a.date).localeCompare(String(b.date));
    if (dateCompare) return dateCompare;
    const timeCompare = String(a.appointment.appointmentTime || '').localeCompare(String(b.appointment.appointmentTime || ''));
    if (timeCompare) return timeCompare;
    return String(a.patient.name || '').localeCompare(String(b.patient.name || ''));
  });
}

function changeAppointmentMonth(offset) {
  const current = state.appointmentMonth instanceof Date && !Number.isNaN(state.appointmentMonth.getTime())
    ? state.appointmentMonth
    : new Date();
  state.appointmentMonth = new Date(current.getFullYear(), current.getMonth() + offset, 1);
  state.selectedAppointmentDate = '';
  render();
}

function appointmentToday() {
  const now = new Date();
  state.appointmentMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  state.selectedAppointmentDate = localDateKey(now);
  render();
}

function openAppointmentPatient(patientId) {
  state.activePatientId = patientId;
  state.patientProfileTab = 'info';
  state.view = 'patientDetail';
  render();
}

function selectAppointmentDate(dateKey) {
  state.selectedAppointmentDate = dateKey;
  render();
}

function openSetAppointmentModal(patientId) {
  const patient = getPatients().find(item => item.id === patientId);
  if (!patient) return toast('Patient not found.', 'warning');
  const existing = getAppointments().filter(item => item.patientId === patientId && item.status !== 'Cancelled').sort((a,b) => String(b.appointmentDate).localeCompare(String(a.appointmentDate)))[0];
  document.getElementById('modalMount').innerHTML = `
    <div class="modal-backdrop"><div class="modal appointment-modal"><div class="modal-head"><h2>Set an Appointment</h2><button type="button" class="btn" onclick="closeModal()">×</button></div>
    <div class="modal-body">
      <div class="appointment-patient-summary"><b>${esc(patient.name)}</b><span>${esc(patient.id)} · Age ${esc(patient.age || '-')}</span></div>
      ${modalInput('Date','m_appointmentDate',existing ? existing.appointmentDate : '', 'date')}
      ${modalInput('Time (optional)','m_appointmentTime',existing ? existing.appointmentTime : '')}
      ${modalInput('Reason (optional)','m_appointmentReason',existing ? existing.reason : 'Follow-up Check-up')}
      ${modalTextArea('Remarks','m_appointmentRemarks',existing ? existing.remarks : '')}
    </div><div class="modal-foot"><button type="button" class="btn" onclick="closeModal()">Cancel</button><button type="button" class="btn btn-primary" onclick="saveAppointment('${patient.id}','${existing ? existing.id : ''}')">Set Date</button></div></div></div>`;
}

function saveAppointment(patientId, existingId='') {
  const patient = getPatients().find(item => item.id === patientId);
  if (!patient) return;
  const date = val('m_appointmentDate');
  if (!date) return toast('Appointment date is required.', 'warning');
  const now = new Date().toISOString();
  const existing = existingId ? getAppointments().find(item => item.id === existingId) : null;
  const appointment = {
    id: existingId || createId('APT'), patientId, patientName: patient.name, appointmentDate: date,
    appointmentTime: val('m_appointmentTime'), type: 'Follow-up Check-up', reason: val('m_appointmentReason') || 'Follow-up Check-up',
    status: 'Scheduled', remarks: val('m_appointmentRemarks'), createdAt: existing ? existing.createdAt : now,
    updatedAt: now, createdBy: (getCurrentUser() || {}).username || 'admin', syncStatus: 'pending'
  };
  const appointments = getAppointments();
  const index = appointments.findIndex(item => item.id === appointment.id);
  if (index >= 0) appointments[index] = appointment; else appointments.unshift(appointment);
  saveAppointments(appointments);
  addToSyncQueue({ type:'appointment', action:'save', data:appointment });
  closeModal();
  render();
  toast(`Appointment set for ${formatDate(date)}.`, 'success');
}

function appointmentCalendarScreen() {
  const monthDate = state.appointmentMonth instanceof Date && !Number.isNaN(state.appointmentMonth.getTime())
    ? state.appointmentMonth
    : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const year = monthDate.getFullYear();
  const month = monthDate.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const previousMonthDays = new Date(year, month, 0).getDate();
  const entries = appointmentEntries();
  const byDate = new Map();
  entries.forEach(item => {
    if (!byDate.has(item.date)) byDate.set(item.date, []);
    byDate.get(item.date).push(item.patient);
  });
  const todayKey = localDateKey(new Date());
  const cells = [];
  for (let i = 0; i < 42; i += 1) {
    let cellDate;
    let dayNumber;
    let outside = false;
    if (i < firstDay) {
      dayNumber = previousMonthDays - firstDay + i + 1;
      cellDate = new Date(year, month - 1, dayNumber);
      outside = true;
    } else if (i >= firstDay + daysInMonth) {
      dayNumber = i - (firstDay + daysInMonth) + 1;
      cellDate = new Date(year, month + 1, dayNumber);
      outside = true;
    } else {
      dayNumber = i - firstDay + 1;
      cellDate = new Date(year, month, dayNumber);
    }
    const key = localDateKey(cellDate);
    const patients = outside ? [] : (byDate.get(key) || []);
    const visiblePatients = patients.slice(0, 3);
    const more = Math.max(0, patients.length - visiblePatients.length);
    cells.push(`<button type="button" class="appointment-day ${outside ? 'outside' : ''} ${key === todayKey ? 'today' : ''} ${state.selectedAppointmentDate === key ? 'selected' : ''}" ${outside ? 'disabled' : `onclick="selectAppointmentDate('${attr(key)}')"`}>
      <div class="appointment-date-number">${dayNumber}</div>
      <div class="appointment-day-patients">${visiblePatients.map(patient => `<span class="appointment-patient-name">${esc(patient.name)}</span>`).join('')}${more ? `<span class="appointment-more">+${more} more</span>` : ''}</div>
    </button>`);
  }
  const monthLabel = monthDate.toLocaleDateString('en-PH', { month:'long', year:'numeric' });
  const selectedPatients = state.selectedAppointmentDate ? (byDate.get(state.selectedAppointmentDate) || []) : [];
  const selectedDateLabel = state.selectedAppointmentDate ? new Date(`${state.selectedAppointmentDate}T00:00:00`).toLocaleDateString('en-PH',{month:'long',day:'numeric',year:'numeric'}) : '';
  const dayPanel = state.selectedAppointmentDate ? `<aside class="appointment-day-panel"><div class="appointment-day-panel-head"><h3>${esc(selectedDateLabel)}</h3><span>${selectedPatients.length} patient${selectedPatients.length===1?'':'s'}</span></div>${selectedPatients.length ? `<div class="appointment-day-list">${selectedPatients.map(patient=>`<button type="button" class="appointment-day-list-item" onclick="openAppointmentPatient('${attr(patient.id)}')"><b>${esc(patient.name)}</b><small>${esc(patient.id)} · Age ${esc(patient.age || '-')}</small></button>`).join('')}</div>` : '<div class="empty-message">No follow-up patients scheduled for this date.</div>'}</aside>` : '';
  return `<div class="appointment-calendar-screen">
    <div class="appointment-calendar-toolbar">
      <div class="appointment-calendar-nav">
        <button type="button" class="btn" onclick="changeAppointmentMonth(-1)" aria-label="Previous month">←</button>
        <button type="button" class="btn" onclick="appointmentToday()">Today</button>
        <button type="button" class="btn" onclick="changeAppointmentMonth(1)" aria-label="Next month">→</button>
      </div>
      <h2>${esc(monthLabel)}</h2>
    </div>
    <div class="appointment-calendar-layout"><div class="appointment-calendar-main"><div class="appointment-weekdays">${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(day => `<div>${day}</div>`).join('')}</div><div class="appointment-month-grid">${cells.join('')}</div></div>${dayPanel}</div>
  </div>`;
}

function recordInitialVisit(id) {
  const patient = getPatients().find(item => item.id === id);
  if (!patient) return toast('Patient not found.', 'warning');
  if (getInitialVisitContext(id)) return toast('Initial Visit has already been recorded.', 'info');
  state.recordingInitialVisit = true;
  openPatientModal(id, true);
}

function startFollowUpCheckup() {
  const patient = activePatient();
  if (!patient) return;
  const availability = getFollowUpAvailability(patient);
  if (availability.existing) {
    state.activeFollowUpId = availability.existing.id;
    loadChart(availability.existing.id);
    return;
  }
  if (!availability.available) {
    toast(availability.message || 'Follow-up Check-up is not available yet.', 'info');
    return;
  }
  noteTodayWalkIn(patient.id);
  state.activeFollowUpId = '';
  startForm('followup');
}

function openFollowUpVisit(id) {
  const visit = normalizeChartRecordForDisplay(getCharts().find(chart => chart.id === id));
  if (!visit) return toast('Follow-up visit was not found.', 'warning');
  state.activePatientId = visit.patientId;
  state.activeFollowUpId = visit.id;
  loadChart(visit.id);
}

function startFormForFollowUp(type, followUpId) {
  const p = activePatient();
  if (!p) return;
  const visit = normalizeChartRecordForDisplay(getCharts().find(chart => chart.id === followUpId));
  if (!visit || visit.patientId !== p.id) {
    return toast('Open or create a Follow-up Check-up first.', 'warning');
  }
  state.activeFollowUpId = visit.id;
  startForm(type);
}

function localDateKey(value) {
  const d = value ? new Date(value) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function findFollowUpForDate(patientId, value) {
  const dayKey = localDateKey(value);
  return getCharts()
    .map(normalizeChartRecordForDisplay)
    .filter(chart => chart.patientId === patientId && (chart.type === 'followup' || chart.documentType === 'followup'))
    .filter(chart => localDateKey((chart.data && chart.data.checkupDate) || chart.createdAt || chart.updatedAt) === dayKey)
    .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0))[0] || null;
}

function getChartFollowUpId(chart) {
  return chart.followUpId || (chart.data && chart.data.followUpId) || '';
}

function isFollowUpChart(chart) {
  return !!chart && (chart.type === 'followup' || chart.documentType === 'followup');
}

function getChartVisitId(chart) {
  return (chart && (chart.visitId || (chart.data && chart.data.visitId))) || '';
}

function getChartVisitType(chart) {
  return (chart && (chart.visitType || (chart.data && chart.data.visitType))) || '';
}

function getChartVisitDate(chart) {
  return (chart && (chart.visitDate || (chart.data && chart.data.visitDate))) ||
    (chart && chart.data && chart.data.checkupDate) ||
    (chart && (chart.createdAt || chart.updatedAt)) || '';
}

function getPatientChartsUnfiltered(patientId) {
  return getCharts()
    .map(normalizeChartRecordForDisplay)
    .filter(chart => chart.patientId === patientId)
    .sort((a, b) => new Date(a.createdAt || a.updatedAt || 0) - new Date(b.createdAt || b.updatedAt || 0));
}

function getInitialVisitContext(patientId) {
  const documents = getPatientChartsUnfiltered(patientId).filter(chart => !isFollowUpChart(chart));
  const explicit = documents.find(chart => getChartVisitType(chart) === 'initial');
  const first = explicit || documents[0];
  if (!first) return null;
  const date = localDateKey(getChartVisitDate(first));
  return {
    id: getChartVisitId(first) || `INITIAL-${patientId}-${date}`,
    type: 'initial',
    date,
    label: `Initial Visit — ${formatDate(date)}`
  };
}

function getLatestFollowUpRecord(patientId) {
  return getPatientChartsUnfiltered(patientId)
    .filter(isFollowUpChart)
    .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0))[0] || null;
}

function getScheduledFollowUpDate(patientId) {
  const charts = getPatientChartsUnfiltered(patientId)
    .slice()
    .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0));
  for (const chart of charts) {
    const data = chart.data || {};
    const value = data.nextFollowUp || data.nextAppointment || '';
    if (value && localDateKey(value)) return localDateKey(value);
  }
  return '';
}

function getFollowUpAvailability(patient) {
  const today = localDateKey(new Date());
  const existing = findFollowUpForDate(patient.id, today);
  if (existing) return { available: true, existing, message: '' };

  const initialVisit = getInitialVisitContext(patient.id);
  if (!initialVisit) {
    return {
      available: false,
      existing: null,
      message: 'This is the patient’s initial visit. Clinical Documents are available now; Follow-up Check-up becomes available after the initial visit is recorded.'
    };
  }

  const scheduledDate = getScheduledFollowUpDate(patient.id);
  if (today > initialVisit.date) {
    return { available: true, existing: null, scheduledDate, message: scheduledDate && today >= scheduledDate
      ? 'Follow-up is due. You may record today’s visit.'
      : 'A return visit can now be recorded as a Follow-up Check-up, even without an appointment.' };
  }

  return {
    available: false,
    existing: null,
    message: ''
  };
}

function getCurrentVisitContext(patient) {
  const today = localDateKey(new Date());
  const todayFollowUp = findFollowUpForDate(patient.id, today);
  if (todayFollowUp) {
    return {
      id: todayFollowUp.id,
      type: 'followup',
      date: localDateKey((todayFollowUp.data && todayFollowUp.data.checkupDate) || todayFollowUp.createdAt || todayFollowUp.updatedAt),
      label: `Follow-up Check-up — ${formatDate((todayFollowUp.data && todayFollowUp.data.checkupDate) || today)}`,
      record: todayFollowUp
    };
  }

  const initialVisit = getInitialVisitContext(patient.id);
  if (!initialVisit) {
    return {
      id: `INITIAL-${patient.id}-${today}`,
      type: 'initial',
      date: today,
      label: `Initial Visit — ${formatDate(today)}`
    };
  }

  if (initialVisit.date === today) return initialVisit;
  return {
    id: `VISIT-${patient.id}-${today}`,
    type: 'unscheduled',
    date: today,
    label: `Unscheduled Visit — ${formatDate(today)}`
  };
}

function startClinicalDocument(type) {
  const patient = activePatient();
  if (!patient) return;
  const todayFollowUp = findFollowUpForDate(patient.id, new Date().toISOString());
  state.activeFollowUpId = todayFollowUp ? todayFollowUp.id : '';
  startForm(type);
}


let patientListSearchTimer = null;
function handlePatientListSearchInput(value) {
  state.patientListSearch = value;
  clearTimeout(patientListSearchTimer);
  patientListSearchTimer = setTimeout(() => {
    render();
    requestAnimationFrame(() => {
      const el = document.querySelector('[data-patient-list-search]');
      if (el) {
        el.focus();
        try { el.setSelectionRange(el.value.length, el.value.length); } catch (_) {}
      }
    });
  }, 120);
}

function patientListScreen() {
  const patients = getPatients();
  const query = String(state.patientListSearch || '').trim().toLowerCase();
  const sortField = state.patientListSortField || 'name';
  const sortDir = state.patientListSortDir === 'desc' ? 'desc' : 'asc';

  const filtered = patients.filter(p => {
    if (!query) return true;
    return [
      p.name, p.patientName, p.fullName, p.patientId, p.id,
      p.age, p.sex, p.contact, p.address, p.referredBy,
      p.patientStatus, p.status
    ].map(v => String(v || '').toLowerCase()).join(' ').includes(query);
  });

  const valueFor = (p, field) => {
    if (field === 'date') {
      const raw = p.recordDate || p.createdAt || p.dateCreated || p.registrationDate || p.date;
      const d = raw ? new Date(raw) : null;
      return d && !Number.isNaN(d.getTime()) ? d.getTime() : 0;
    }
    if (field === 'age') return Number(p.age) || 0;
    if (field === 'status') return String(p.patientStatus || p.status || '').toLowerCase();
    if (field === 'referredBy') return String(p.referredBy || '').toLowerCase();
    if (field === 'sex') return String(p.sex || '').toLowerCase();
    return String(p.name || p.patientName || p.fullName || '').toLowerCase();
  };

  filtered.sort((a,b) => {
    const av = valueFor(a, sortField), bv = valueFor(b, sortField);
    if (av < bv) return sortDir === 'asc' ? -1 : 1;
    if (av > bv) return sortDir === 'asc' ? 1 : -1;
    return 0;
  });

  const arrow = field => state.patientListSortField === field
    ? (state.patientListSortDir === 'desc' ? ' ↓' : ' ↑') : '';

  const statusLabel = p => p.patientStatus || p.status || '-';
  const statusClass = p => {
    const s = String(statusLabel(p)).toLowerCase();
    if (s.includes('high risk')) return 'status-high-risk';
    if (s.includes('low risk')) return 'status-low-risk';
    if (s.includes('gynecologic')) return 'status-gyne';
    return 'status-neutral';
  };

  const syncState = p => {
    const s = String(p.syncStatus || p.sync || '').toLowerCase();
    if (s.includes('error') || s.includes('fail')) return ['sync-error-dot', 'Sync Error'];
    if (s.includes('pending') || s.includes('queue')) return ['sync-pending-dot', 'Pending Sync'];
    return ['sync-ok-dot', 'Synced'];
  };

  const shortDate = p => {
    const raw = p.recordDate || p.createdAt || p.dateCreated || p.registrationDate || p.date;
    const d = raw ? new Date(raw) : null;
    return d && !Number.isNaN(d.getTime())
      ? `${d.getMonth()+1}/${d.getDate()}/${String(d.getFullYear()).slice(-2)}`
      : '-';
  };

  const rows = filtered.map((p, i) => {
    const [syncCls, syncLabel] = syncState(p);
    return `<tr class="patient-row" onclick="openPatient('${attr(p.id)}')">
      <td class="patient-no">${i + 1}</td>
      <td class="patient-date">${esc(shortDate(p))}</td>
      <td class="patient-name-cell">
        <strong>${esc(p.name || p.patientName || p.fullName || '-')}</strong>
        <span class="patient-sync-inline ${syncCls}" data-sync-patient-id="${attr(p.id)}" title="${esc(syncLabel)}"></span>
      </td>
      <td>${esc(p.age || '-')}</td>
      <td>${esc(p.sex || '-')}</td>
      <td>${esc(p.contact || '-')}</td>
      <td>${esc(p.address || '-')}</td>
      <td>${esc(p.referredBy || '-')}</td>
      <td><span class="patient-status-dot ${statusClass(p)}" title="${esc(statusLabel(p))}"></span><span class="sr-only">${esc(statusLabel(p))}</span></td>
    </tr>`;
  }).join('');

  return `<div class="patient-list-page">
    <div class="patient-list-header">
      <h1>Patient List</h1>
      <button type="button" class="btn btn-primary patient-record-top-btn" onclick="openPatientModal(); return false;">Record Patient</button>
    </div>

    <div class="card patient-list-card">
      <div class="patient-list-toolbar">
        <input type="search" data-patient-list-search value="${attr(state.patientListSearch || '')}" placeholder="Search patient, ID, referral..." oninput="handlePatientListSearchInput(this.value)">
        <button type="button" class="btn" onclick="clearPatientListFilters()">Clear Filters</button>
      </div>

      <div class="table-wrap">
        <table class="table patient-list-table">
          <thead><tr>
            <th class="patient-no-col">No.</th>
            <th class="patient-date-col"><button type="button" class="table-sort-btn" onclick="setPatientListSort('date')">Date${arrow('date')}</button></th>
            <th><button type="button" class="table-sort-btn" onclick="setPatientListSort('name')">Patient Name${arrow('name')}</button></th>
            <th><button type="button" class="table-sort-btn" onclick="setPatientListSort('age')">Age${arrow('age')}</button></th>
            <th><button type="button" class="table-sort-btn" onclick="setPatientListSort('sex')">Sex${arrow('sex')}</button></th>
            <th>Contact</th><th>Address</th>
            <th><button type="button" class="table-sort-btn" onclick="setPatientListSort('referredBy')">Referred By${arrow('referredBy')}</button></th>
            <th><button type="button" class="table-sort-btn" onclick="setPatientListSort('status')">Status${arrow('status')}</button></th>
          </tr></thead>
          <tbody>${rows || `<tr><td colspan="9" class="empty-message">No patient records found.</td></tr>`}</tbody>
        </table>
      </div>
    </div>
  </div>`;
}

function refreshPatientListRows() {
  const currentBody = document.querySelector('.patient-list-page tbody');
  if (!currentBody) return false;
  const template = document.createElement('template');
  template.innerHTML = patientListScreen();
  const incomingBody = template.content.querySelector('tbody');
  if (!incomingBody) return false;
  // Preserve the search input, caret, sort controls and table scroll position.
  currentBody.replaceChildren(...incomingBody.childNodes);
  const summary = document.querySelector('.sidebar-summary');
  if (summary) summary.outerHTML = sidebarTodaySummary();
  updateQueueIndicators();
  const bell = document.querySelector('[data-notification-controls]');
  if (bell && !state.notificationPanelOpen) bell.innerHTML = notificationBell();
  return true;
}

function setPatientListSort(field) {
  if (state.patientListSortField === field) {
    state.patientListSortDir = state.patientListSortDir === 'asc' ? 'desc' : 'asc';
  } else {
    state.patientListSortField = field;
    state.patientListSortDir = 'asc';
  }
  render();
}

function clearPatientListFilters() {
  state.patientListSearch = '';
  state.patientListSortField = 'name';
  state.patientListSortDir = 'asc';
  render();
}

function filteredPatients() {
  const q = state.search.toLowerCase().trim();
  return getPatients().filter(p => {
    if (state.patientStatusFilter && state.patientStatusFilter !== 'All' && p.patientStatus !== state.patientStatusFilter) return false;
    const hay = [p.name, p.contact, p.address, p.referredBy, p.civilStatus, p.patientStatus].join(' ').toLowerCase();
    return hay.includes(q);
  });
}

function openPatient(id) {
  state.activePatientId = id;
  state.patientProfileTab = 'info';
  state.view = 'patientDetail';
  render();
  clinicRefresh(true).catch(clinicShowError);
}

function setPatientProfileTab(tab) {
  state.patientProfileTab = tab === 'history' ? 'history' : 'info';
  render();
}

function activePatient() {
  return getPatients().find(p => p.id === state.activePatientId) || null;
}

function getNextOfficialAppointment(patientId) {
  const today = localDateKey(new Date());
  return getAppointments()
    .filter(item => item.patientId === patientId && item.status !== 'Cancelled' && item.appointmentDate >= today)
    .sort((a,b) => String(a.appointmentDate).localeCompare(String(b.appointmentDate)) || String(a.appointmentTime || '').localeCompare(String(b.appointmentTime || '')))[0] || null;
}

function patientDetailScreen() {
  const p = activePatient();
  if (!p) return `<div class="card">Patient not found. <button type="button" class="btn" onclick="goView('patients')">Back</button></div>`;
  const patientCharts = getPatientCharts(p.id);
  const followUpState = getFollowUpAvailability(p);
  const currentVisit = getCurrentVisitContext(p);
  const activeTab = state.patientProfileTab === 'history' ? 'history' : 'info';
  const followUpControl = followUpState.existing
      ? `<button type="button" class="btn btn-success followup-main-btn" onclick="startFollowUpCheckup()">Open Today’s Follow-up Check-up</button>`
      : followUpState.available
        ? `<button type="button" class="btn btn-success followup-main-btn" onclick="startFollowUpCheckup()">Start Follow-up Check-up</button>`
        : '';
  return `
    <div class="toolbar">
      <div class="toolbar-left">
        <button type="button" class="btn" onclick="goView('patients')">← Back to Patient List</button>
        <button type="button" class="btn btn-primary" onclick="openPatientModal('${p.id}')">Edit Patient</button>
      </div>
      <div class="toolbar-right">
        <button type="button" class="btn btn-danger" onclick="deletePatient('${p.id}')">Delete Patient</button>
      </div>
    </div>

    <div class="patient-detail-tabs">
      <button type="button" class="patient-detail-tab ${activeTab === 'info' ? 'active' : ''}" onclick="setPatientProfileTab('info')">Patient Information</button>
      <button type="button" class="patient-detail-tab ${activeTab === 'history' ? 'active' : ''}" onclick="setPatientProfileTab('history')">Patient Chart History</button>
    </div>

    ${activeTab === 'info' ? `
      <div class="patient-profile-grid">
        <div class="card patient-summary-card">
          <div class="patient-summary-head">
            <div><h2>${esc(p.name)}</h2><div class="muted patient-id-line">${esc(p.id)}</div></div>
            <div>${patientStatusBadge(p.patientStatus)}</div>
          </div>
          <div class="patient-summary-meta">
            <span><b>Age:</b> ${esc(p.age || '-')}</span>
            <span><b>Sex:</b> ${esc(p.sex || '-')}</span>
            <span><b>Civil Status:</b> ${esc(p.civilStatus || '-')}</span>
            <span><b>Contact:</b> ${esc(p.contact || '-')}</span>
          </div>
          <div class="patient-summary-lines">
            <div><b>Address:</b> ${esc(p.address || '-')}</div>
            <div><b>Referred By:</b> ${esc(p.referredBy || '-')}</div>
          </div>
          <details class="patient-more-details">
            <summary>Show additional patient details</summary>
            <div class="info-list compact-info-list">
              ${info('Weight', p.weight)}${info('BP', p.bp)}${info('BMI', p.bmi)}${info('Occupation', p.occupation)}
              ${info('Chief Complaint', p.chiefComplaint)}${info('History of Present Illness', p.hpi)}
              ${info('Past Medical History', (p.pmh || []).join(', '))}${info('OB-GYN History', obgynSummary(p))}${info('OB Score', `G${(p.obScore||{}).g||'-'} P${(p.obScore||{}).p||'-'}`)}
              ${info('Family History', familyHistorySummary(p))}${info('Personal / Social History', socialHistorySummary(p))}${info('Physical Exam', p.physicalExam)}
              ${info('Diagnosis', p.diagnosis)}${info('Plan / Advice / Follow-up', p.plan)}
            </div>
          </details>
        </div>

        <aside class="card form-menu visit-gate-card">
          ${followUpControl}
          <button type="button" class="btn btn-outline appointment-profile-btn" onclick="openSetAppointmentModal('${p.id}')">Set an Appointment</button>
          <div class="visit-gate-note">
            ${followUpState.available || followUpState.existing ? `<b>Follow-up visit</b>` : ''}
            ${(() => { const appt=getNextOfficialAppointment(p.id); return appt ? `<div class="next-appointment-note"><b>Next appointment:</b> ${esc(formatDate(appt.appointmentDate))}${appt.appointmentTime ? ` · ${esc(appt.appointmentTime)}` : ''}</div>` : ''; })()}
          </div>
          <h3 class="section-title">Clinical Documents</h3>
          <div class="active-visit-label">Current folder: ${esc(currentVisit.label)}</div>
          ${TEMPLATES.filter(t => t[0] !== 'followup').map(t => `<button type="button" class="btn" onclick="startClinicalDocument('${t[0]}')">${t[1]}</button>`).join('')}
        </aside>
      </div>
    ` : `
      <div class="card patient-chart-section patient-chart-section-tab">
        <div class="patient-chart-heading">
          <h3 class="section-title">Patient Chart History (${patientCharts.length})</h3>
          <input class="patient-chart-search" name="patientChartSearch" placeholder="Search this patient's chart history" value="${attr(state.historySearch)}" oninput="state.historySearch=this.value; render();">
        </div>
        ${patientChartTable(patientCharts)}
      </div>
    `}
  `;
}

function getPatientCharts(patientId) {
  const query = state.historySearch.toLowerCase().trim();
  return getCharts()
    .map(normalizeChartRecordForDisplay)
    .filter(chart => chart.patientId === patientId)
    .filter(chart => [getChartDocumentType(chart), getChartTitle(chart), chart.patientName].join(' ').toLowerCase().includes(query))
    .sort((a, b) => new Date(b.createdAt || b.updatedAt || 0) - new Date(a.createdAt || a.updatedAt || 0));
}

function patientChartTable(charts) {
  if (!Array.isArray(charts) || !charts.length) {
    return `<div class="empty-message">No clinical documents or visit records have been saved for this patient.</div>`;
  }

  const blocks = [];
  const normalized = charts.map(normalizeChartRecordForDisplay).filter(Boolean);

  // IMPORTANT:
  // A clinical document saved under a visit carries visitType='initial' or
  // visitType='followup'. That does NOT make the document itself a visit
  // container. Only records whose own type/documentType identifies the visit
  // are containers. This keeps Lab/RX/Ultrasound/etc. visible inside folders.
  const isInitialVisit = chart => {
    const type = String(chart.type || '').toLowerCase();
    const documentType = String(chart.documentType || '').toLowerCase();
    return type === 'initialvisit' || documentType === 'initialvisit';
  };

  const isFollowUpVisit = chart => {
    const type = String(chart.type || '').toLowerCase();
    const documentType = String(chart.documentType || '').toLowerCase();
    return type === 'followup' || documentType === 'followup';
  };

  const initialRaw = normalized.filter(isInitialVisit);
  const followUps = normalized.filter(isFollowUpVisit);

  // Everything else is a Clinical Document, even when it carries a
  // visitType='initial' or visitType='followup'.
  const clinicalDocs = normalized.filter(chart => !isInitialVisit(chart) && !isFollowUpVisit(chart));

  // Older builds can contain multiple Initial Visit snapshots for the same
  // patient/date. Show one folder and keep the latest snapshot for Open Visit.
  const initialMap = new Map();
  initialRaw.forEach(v => {
    const date = localDateKey(getChartVisitDate(v));
    const key = `${v.patientId || ''}|${date || 'nodate'}`;
    const existing = initialMap.get(key);
    if (!existing) {
      initialMap.set(key, v);
    } else {
      const existingTime = new Date(existing.updatedAt || existing.createdAt || 0).getTime();
      const candidateTime = new Date(v.updatedAt || v.createdAt || 0).getTime();
      if (candidateTime > existingTime) initialMap.set(key, v);
    }
  });
  const initialVisits = Array.from(initialMap.values());

  function actionButton(label, onclick, cls='btn') {
    return `<button type="button" class="${cls}" onclick="${onclick}">${esc(label)}</button>`;
  }

  // Only clinical-document rows appear in the table.
  function documentsTable(items) {
    if (!items.length) {
      return `<div class="empty-inline">No attached clinical documents for this visit.</div>`;
    }

    return `<div class="table-wrap nested-chart-table"><table class="table">
      <thead><tr><th>Date</th><th>Document Type</th><th>Title</th><th>Sync</th><th>Actions</th></tr></thead>
      <tbody>${items.map(chart => `<tr>
        <td>${formatDate(getChartVisitDate(chart) || chart.createdAt || chart.updatedAt)}</td>
        <td>${esc(getChartDocumentType(chart) || chart.documentType || 'Clinical Document')}</td>
        <td>${esc(getChartTitle(chart) || chart.title || '')}</td>
        <td>${syncBadge(chart.syncStatus)}</td>
        <td class="action-cell">
          ${actionButton('View / Print', `loadChart('${attr(chart.id)}')`)}
          ${actionButton('Delete', `deleteChart('${attr(chart.id)}')`, 'btn btn-danger')}
        </td>
      </tr>`).join('')}</tbody>
    </table></div>`;
  }

  const consumed = new Set();

  // INITIAL VISIT FOLDER
  initialVisits.forEach(initialVisit => {
    const date = localDateKey(getChartVisitDate(initialVisit));
    const visitId = getChartVisitId(initialVisit) || initialVisit.id;

    const attached = clinicalDocs.filter(doc => {
      const docVisitId = getChartVisitId(doc);
      const docDate = localDateKey(getChartVisitDate(doc));
      // Prefer explicit visitId. For legacy records, fall back to same-day
      // grouping when they are not attached to another explicit follow-up.
      const linked = !!docVisitId && docVisitId === visitId;
      const legacySameDay = !docVisitId &&
        !getChartFollowUpId(doc) &&
        date &&
        docDate === date;
      if (linked || legacySameDay) consumed.add(doc.id);
      return linked || legacySameDay;
    });

    blocks.push({
      date,
      html: `<div class="visit-card">
        <div class="visit-head">
          <div>
            <h4>Initial Visit — ${esc(formatDate(date))}</h4>
            <p>Clinical documents created during the patient's first clinic visit.</p>
            <small>${attached.length} clinical ${attached.length === 1 ? 'record' : 'records'}</small>
          </div>
          <div class="visit-actions">
            <button type="button" class="btn" onclick="openVisitRecord('${attr(initialVisit.id)}')">Open Visit</button>
            <button type="button" class="btn btn-primary" onclick="printVisitSummary('${attr(initialVisit.id)}')">View / Print Summary</button>
            <button type="button" class="btn btn-danger" onclick="deleteVisitRecord('${attr(initialVisit.id)}')">Delete Record</button>
          </div>
        </div>
        <details class="visit-add-docs">
          <summary>Add Clinical Document to this Initial Visit</summary>
          <div class="visit-doc-buttons">
            ${TEMPLATES.filter(t => t[0] !== 'followup').map(t => `<button type="button" class="btn btn-small" onclick="startFormForVisit('${attr(t[0])}','${attr(initialVisit.id)}','initial')">${esc(t[1])}</button>`).join('')}
          </div>
        </details>
        ${documentsTable(attached)}
      </div>`
    });
  });

  // FOLLOW-UP FOLDERS
  followUps.forEach(followUp => {
    const date = localDateKey(getChartVisitDate(followUp));
    const attached = clinicalDocs.filter(doc => {
      const linked = getChartFollowUpId(doc) === followUp.id || getChartVisitId(doc) === followUp.id;
      const legacySameDay = !getChartFollowUpId(doc) &&
        !getChartVisitId(doc) &&
        localDateKey(getChartVisitDate(doc)) === date;
      if (linked) consumed.add(doc.id);
      return linked || legacySameDay;
    });

    blocks.push({
      date,
      html: `<div class="visit-card">
        <div class="visit-head">
          <div>
            <h4>Follow-up Check-up — ${esc(formatDate(date))}</h4>
            <p>Patient follow-up visit.</p>
            <small>${attached.length} ${attached.length === 1 ? 'attached record' : 'attached records'}</small>
          </div>
          <div class="visit-actions">
            <button type="button" class="btn" onclick="openFollowUpVisit('${attr(followUp.id)}')">Open Visit</button>
            <button type="button" class="btn btn-primary" onclick="printFollowUpSummary('${attr(followUp.id)}')">View / Print Summary</button>
            <button type="button" class="btn btn-danger" onclick="deleteChart('${attr(followUp.id)}')">Delete Record</button>
          </div>
        </div>
        <details class="visit-add-docs">
          <summary>Add Clinical Document to this Follow-up Check-up</summary>
          <div class="visit-doc-buttons">
            ${TEMPLATES.filter(t => t[0] !== 'followup').map(t => `<button type="button" class="btn btn-small" onclick="startFormForFollowUp('${attr(t[0])}','${attr(followUp.id)}')">${esc(t[1])}</button>`).join('')}
          </div>
        </details>
        ${documentsTable(attached)}
      </div>`
    });
  });

  // Remaining documents with no explicit visit link are grouped by date as
  // Unscheduled Visit, preserving the current behavior for legacy records.
  const remainingDocs = clinicalDocs.filter(doc => !consumed.has(doc.id));
  const byDate = new Map();
  remainingDocs.forEach(doc => {
    const date = localDateKey(getChartVisitDate(doc));
    if (!date) return;
    if (!byDate.has(date)) byDate.set(date, []);
    byDate.get(date).push(doc);
  });

  byDate.forEach((items, date) => {
    const groupId = `UNSCHEDULED-${date}`;
    blocks.push({
      date,
      html: `<div class="visit-card">
        <div class="visit-head">
          <div>
            <h4>Unscheduled Visit — ${esc(formatDate(date))}</h4>
            <p>Clinical encounter recorded without a scheduled appointment.</p>
            <small>${items.length} ${items.length === 1 ? 'clinical record' : 'clinical records'}</small>
          </div>
          <div class="visit-actions">
            <button type="button" class="btn" onclick="openUnscheduledVisit('${attr(groupId)}','${attr(date)}')">Open Visit</button>
            <button type="button" class="btn btn-primary" onclick="printUnscheduledSummary('${attr(groupId)}','${attr(date)}')">View / Print Summary</button>
            <button type="button" class="btn btn-danger" onclick="deleteUnscheduledVisit('${attr(groupId)}','${attr(date)}')">Delete Record</button>
          </div>
        </div>
        ${documentsTable(items)}
      </div>`
    });
  });

  blocks.sort((a,b) => String(b.date).localeCompare(String(a.date)));
  return `<div class="visit-history-list">${blocks.map(block => block.html).join('')}</div>`;
}

function openVisitRecord(visitId) {
  const visit = normalizeChartRecordForDisplay(getCharts().find(c => c.id === visitId));
  if (!visit) return toast('Initial Visit record was not found.', 'warning');
  state.activePatientId = visit.patientId;
  state.visitSummaryVisit = visit;
  state.visitSummaryData = JSON.parse(JSON.stringify(visit.data || {}));
  state.view = 'visitSummary';
  render();
}

function visitSummaryScreen() {
  const p = activePatient();
  const visit = state.visitSummaryVisit || {};
  const data = state.visitSummaryData || {};
  const snap = data.patientSnapshot || p || {};
  const family = snap.familyHistory || {};
  const score = snap.obScore || {};
  if (!p) return `<div class="card">Patient not found.</div>`;
  return `<div class="toolbar">
    <div class="toolbar-left"><button type="button" class="btn" onclick="state.view='patientDetail'; state.patientProfileTab='history'; render();">← Back to Patient Chart History</button></div>
    <div class="toolbar-right"><button type="button" class="btn btn-primary" onclick="printVisitSummary('${attr(visit.id)}')">View / Print Summary</button></div>
  </div>
  <div class="card visit-summary-card">
    <h2 style="margin-top:0;">${esc(visit.visitType === 'initial' ? 'Initial Visit' : 'Unscheduled Visit')} — ${esc(formatDate(visit.visitDate))}</h2>
    <div class="patient-summary-meta">
      <span><b>Patient:</b> ${esc(snap.name || p.name)}</span>
      <span><b>Age:</b> ${esc(snap.age || p.age || '-')}</span>
      <span><b>Sex:</b> ${esc(snap.sex || p.sex || '-')}</span>
      <span><b>Contact:</b> ${esc(snap.contact || p.contact || '-')}</span>
    </div>
    <div class="info-list compact-info-list">
      ${info('Address', snap.address || p.address)}
      ${info('Weight', snap.weight)}
      ${info('BP', snap.bp)}
      ${info('BMI', snap.bmi)}
      ${info('Chief Complaint', snap.chiefComplaint)}
      ${info('History of Present Illness', snap.hpi)}
      ${info('Past Medical History', (snap.pmh || []).join(', '))}
      ${info('OB-GYN History', obgynSummary(snap))}
      ${info('OB Score', `G${score.g || '-'} P${score.p || '-'}${score.fpal ? ` FPAL ${score.fpal}` : ''}`)}
      ${info('Family History', familyHistorySummary(snap))}
      ${info('Personal / Social History', socialHistorySummary(snap))}
      ${info('Physical Examination', snap.physicalExam)}
      ${info('Diagnosis', snap.diagnosis)}
      ${info('Plan / Advice / Follow-up', snap.plan)}
    </div>
  </div>`;
}

function printVisitSummary(visitId) {
  const visit = normalizeChartRecordForDisplay(getCharts().find(c => c.id === visitId));
  if (!visit) return toast('Visit record was not found.', 'warning');
  const patient = getPatients().find(p => p.id === visit.patientId);
  if (!patient) return toast('Patient was not found.', 'warning');
  const snap = (visit.data && visit.data.patientSnapshot) || patient;
  directPrintClinicalDocument(snap, 'initialVisit', Object.assign({}, visit.data || {}, {
    patientSnapshot: snap,
    visitDate: visit.visitDate,
    visitType: visit.visitType || 'initial'
  }));
}

function startFormForVisit(type, visitId, visitType) {
  const p = activePatient();
  if (!p) return;
  const visit = normalizeChartRecordForDisplay(getCharts().find(c => c.id === visitId));
  if (!visit || visit.patientId !== p.id) return toast('Visit was not found.', 'warning');
  state.activeFollowUpId = '';
  state.activeVisitId = visit.id;
  state.activeVisitType = visitType || 'initial';
  startForm(type);
}

function openUnscheduledVisit(groupId, date) {
  const p = activePatient();
  if (!p) return;
  state.visitSummaryVisit = { id: groupId, patientId: p.id, visitType: 'unscheduled', visitDate: date, data: { patientSnapshot: p } };
  state.visitSummaryData = state.visitSummaryVisit.data;
  state.view = 'visitSummary';
  render();
}

function printUnscheduledSummary(groupId, date) {
  const p = activePatient();
  if (!p) return;
  directPrintClinicalDocument(p, 'initialVisit', { patientSnapshot:p, visitDate:date, visitType:'unscheduled' });
}

function deleteVisitRecord(visitId) {
  const visit = normalizeChartRecordForDisplay(getCharts().find(c => c.id === visitId));
  if (!visit) return toast('Visit record was not found.', 'warning');
  const attached = getCharts().filter(c => {
    const n = normalizeChartRecordForDisplay(c);
    return n.patientId === visit.patientId && n.id !== visit.id &&
      (getChartVisitId(n) === (getChartVisitId(visit) || visit.id) || getChartFollowUpId(n) === visit.id);
  });
  if (!confirm('Delete this visit record and its attached clinical documents? This does not delete the patient master record.')) return;
  const removeIds = new Set([visit.id, ...attached.map(c => c.id)]);
  saveCharts(getCharts().filter(c => !removeIds.has(c.id)));
  removeIds.forEach(id => addToSyncQueue({ type:'chart_delete', action:'delete', data:{id, patientId:visit.patientId, deletedAt:new Date().toISOString()} }));
  state.view='patientDetail';
  state.patientProfileTab='history';
  render();
  toast('Visit and attached records deleted.', 'success');
}

function deleteUnscheduledVisit(groupId, date) {
  const p = activePatient();
  if (!p) return;
  const docs = getCharts().filter(c => c.patientId === p.id && localDateKey(getChartVisitDate(normalizeChartRecordForDisplay(c))) === date && !isFollowUpChart(c));
  if (!confirm('Delete this unscheduled visit and its clinical documents?')) return;
  const ids = new Set(docs.map(c=>c.id));
  saveCharts(getCharts().filter(c=>!ids.has(c.id)));
  ids.forEach(id=>addToSyncQueue({type:'chart_delete',action:'delete',data:{id,patientId:p.id,deletedAt:new Date().toISOString()}}));
  render();
  toast('Unscheduled visit records deleted.', 'success');
}


function stripHtml(html) {
  const div = document.createElement('div');
  div.innerHTML = String(html || '');
  return (div.textContent || div.innerText || '').replace(/\s+/g, ' ').trim();
}

function printFollowUpSummary(id) {
  const followUp = normalizeChartRecordForDisplay(getCharts().find(chart => chart.id === id));
  if (!followUp) return;
  const patient = getPatients().find(p => p.id === followUp.patientId);
  if (!patient) return;
  const dayKey = localDateKey((followUp.data && followUp.data.checkupDate) || followUp.createdAt || followUp.updatedAt);
  const attached = getCharts()
    .map(normalizeChartRecordForDisplay)
    .filter(chart => chart.patientId === followUp.patientId && chart.id !== followUp.id)
    .filter(chart => getChartFollowUpId(chart) === followUp.id || (!getChartFollowUpId(chart) && localDateKey(chart.createdAt || chart.updatedAt) === dayKey));
  const data = Object.assign({}, followUp.data || {}, { attachedRecords: attached });
  directPrintClinicalDocument(patient, 'followup', data);
}

function normalizeChartRecordForDisplay(source) {
  const chart = Object.assign({}, source || {});
  const candidates = [chart.title, chart.documentType, chart.type, chart.patientName];
  for (const candidate of candidates) {
    if (typeof candidate !== 'string' || !candidate.trim().startsWith('{')) continue;
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && parsed.id) {
        const data = parsed.data || chart.data || {};
        return Object.assign({}, chart, parsed, {
          data,
          type: parsed.type || parsed.documentType || chart.type || chart.documentType || '',
          documentType: parsed.documentType || parsed.type || chart.documentType || chart.type || '',
          patientName: parsed.patientName || chart.patientName || '',
          title: parsed.title || chart.title || '',
          followUpId: parsed.followUpId || data.followUpId || chart.followUpId || '',
          visitId: parsed.visitId || data.visitId || chart.visitId || '',
          visitType: parsed.visitType || data.visitType || chart.visitType || '',
          visitDate: parsed.visitDate || data.visitDate || chart.visitDate || ''
        });
      }
    } catch (error) {}
  }
  if (!chart.data) chart.data = {};
  if (!chart.followUpId) chart.followUpId = chart.data.followUpId || '';
  if (!chart.visitId) chart.visitId = chart.data.visitId || '';
  if (!chart.visitType) chart.visitType = chart.data.visitType || '';
  if (!chart.visitDate) chart.visitDate = chart.data.visitDate || '';
  return chart;
}

function getChartDocumentType(chart) {
  const raw = chart.documentType || chart.type || '';
  const key = String(raw).toLowerCase();
  const match = TEMPLATES.find(t => t[0] === key);
  if (match) return match[1];
  if (raw && !String(raw).trim().startsWith('{') && !String(raw).includes(' - ')) return String(raw);
  return templateTitle(chart.type || chart.documentType || '');
}

function getChartTitle(chart) {
  const raw = chart.title || '';
  if (raw && !String(raw).trim().startsWith('{')) return String(raw);
  return `${getChartDocumentType(chart)} - ${chart.patientName || 'Patient'}`;
}

function info(label, value) {
  return `<div class="info-label">${esc(label)}</div><div class="info-value">${esc(value || '-')}</div>`;
}

function startForm(type) {
  state.activeTemplate = type;
  state.formData = getDefaultFormData(type);
  state.editingChartId = '';
  state.view = 'formEditor';
  render();
}

function formEditorScreen() {
  const p = activePatient();
  if (!p) return `<div class="card">Select patient first.</div>`;
  const selectedFollowUp = state.activeTemplate === 'followup' ? null : normalizeChartRecordForDisplay(getCharts().find(chart => chart.id === state.activeFollowUpId));
  const visitContext = state.activeTemplate === 'followup'
    ? null
    : (selectedFollowUp && selectedFollowUp.patientId === p.id
      ? { id:selectedFollowUp.id, type:'followup', date:localDateKey(getChartVisitDate(selectedFollowUp)), label:`Follow-up Check-up — ${formatDate(getChartVisitDate(selectedFollowUp))}`, record:selectedFollowUp }
      : getCurrentVisitContext(p));
  return `
    <div class="toolbar">
      <div class="toolbar-left"><button type="button" class="btn" onclick="goView('patientDetail')">← Back to Patient Profile</button></div>
      <div class="toolbar-right"><button type="button" class="btn btn-success" onclick="saveChart()">Save to Chart History</button><button type="button" class="btn btn-primary" onclick="openPrintPreview()">Print Report</button></div>
    </div>
    <div class="card">
      <h2 style="margin-top:0;">${templateTitle(state.activeTemplate)}</h2>
      <p><b>Patient:</b> ${esc(p.name)} | <b>Age:</b> ${esc(p.age)}</p>
      ${visitContext ? `<div class="active-visit-banner"><b>Saving under:</b> ${esc(visitContext.label)}</div>` : ''}
      ${templateForm(state.activeTemplate)}
    </div>`;
}

function templateTitle(type) {
  if (type === 'initialVisit' || type === 'initial') return 'Initial Visit';
  return (TEMPLATES.find(t => t[0] === type) || [type, type])[1];
}

function getDefaultFormData(type) {
  if (type === 'followup') return { checkupDate: new Date().toISOString().slice(0,10), reason:'', bp:'', weight:'', notesHtml:'<p>Patient came in for follow-up check-up.</p><p><b>Subjective:</b></p><ul><li></li></ul><p><b>Objective:</b></p><ul><li></li></ul><p><b>Assessment:</b></p><p><br></p>', plan:'', nextFollowUp:'', reviewedBy:'', reviewedAt:'' };
  if (type === 'lab') return { checkupDate:new Date().toISOString().slice(0,10), selectedPreset:'', presetName:'', presetVersion:1, reviewedBy:'', reviewedAt:'', others:'' };
  if (type === 'ultrasound') return { requestDate:new Date().toISOString().slice(0,10), scanTypes:[], forText:'', chiefComplaint:'', lmp:'', diagnosis:'', reviewedBy:'', reviewedAt:'' };
  if (type === 'radiology') return { requestDate:new Date().toISOString().slice(0,10), selectedPreset:'', presetName:'', presetVersion:1, reviewedBy:'', reviewedAt:'', others:'' };
  if (type === 'rx') return { drugs: [], rxSelected:'', rxEditor:{medication:'',dosage:'',qty:'',sig:'',time:''}, nextAppointment:'', selectedPreset:'', presetVersion:1, reviewedBy:'', reviewedAt:'' };
  if (type === 'medschedule') return { schedule: [], nextAppointment:'', selectedPreset:'', presetVersion:1, reviewedBy:'', reviewedAt:'' };
  if (type === 'fertility') return { cycleStart:'', cycleLength:'28', cycleMarks:{}, activeMarker:'menses', notes:'Faith in God includes faith in His timing.', selectedPreset:'', presetVersion:1, reviewedBy:'', reviewedAt:'' };
  if (type === 'referral') return { physician:'', context:'Respectfully referring this patient for further evaluation and management.', diagnosis:'', remarks:'Thank you very much.' , reviewedBy:'', reviewedAt:'' };
  if (type === 'admitting') return { admittingDate:new Date().toISOString().slice(0,10), diagnosis:'', admittingOrders:'', ordersInstructions:'', reviewedBy:'', reviewedAt:'' };
  return { reviewedBy:'', reviewedAt:'' };
}

function followUpForm() {
  const d = state.formData || {};
  return `
    <div class="form-grid">
      <div class="field"><label>Date of Check-up</label><input type="date" value="${attr(d.checkupDate || new Date().toISOString().slice(0,10))}" oninput="state.formData.checkupDate=this.value"></div>
      <div class="field"><label>Chief Complaint / Reason for Visit</label><input value="${attr(d.reason || '')}" oninput="state.formData.reason=this.value"></div>
      <div class="followup-vitals">
        <div class="field"><label>BP</label><input value="${attr(d.bp || '')}" placeholder="e.g. 120/80 mmHg" oninput="state.formData.bp=this.value"></div>
        <div class="field"><label>Weight</label><input value="${attr(d.weight || '')}" placeholder="e.g. 60 kg" oninput="state.formData.weight=this.value"></div>
      </div>
      <div class="field"><label>Next Follow-up Date</label><input type="date" value="${attr(d.nextFollowUp || '')}" oninput="state.formData.nextFollowUp=this.value"></div>
    </div>
    <div class="field">
      <label>Follow-up Notes</label>
      <div class="rich-toolbar">
        <button type="button" class="btn btn-small" onclick="formatFollowUp('bold')"><b>B</b></button>
        <button type="button" class="btn btn-small" onclick="formatFollowUp('italic')"><i>I</i></button>
        <button type="button" class="btn btn-small" onclick="formatFollowUp('underline')"><u>U</u></button>
        <button type="button" class="btn btn-small" onclick="formatFollowUp('insertUnorderedList')">• List</button>
        <button type="button" class="btn btn-small" onclick="formatFollowUp('insertOrderedList')">1. List</button>
        <button type="button" class="btn btn-small" onclick="formatFollowUp('justifyLeft')">Left</button>
        <button type="button" class="btn btn-small" onclick="formatFollowUp('justifyCenter')">Center</button>
        <button type="button" class="btn btn-small" onclick="formatFollowUp('justifyRight')">Right</button>
        <button type="button" class="btn btn-small" onclick="formatFollowUp('undo')">Undo</button>
        <button type="button" class="btn btn-small" onclick="formatFollowUp('redo')">Redo</button>
        <button type="button" class="btn btn-small" onclick="clearFollowUpFormatting()">Clear</button>
      </div>
      <div id="followUpEditor" class="rich-editor" contenteditable="true" oninput="state.formData.notesHtml=this.innerHTML">${sanitizeRichText(d.notesHtml || '')}</div>
    </div>
    <div class="field"><label>Plan / Recommendation</label><textarea oninput="state.formData.plan=this.value">${esc(d.plan || '')}</textarea></div>
  `;
}

function formatFollowUp(command) {
  const editor = document.getElementById('followUpEditor');
  if (editor) editor.focus();
  document.execCommand(command, false, null);
  if (editor) state.formData.notesHtml = editor.innerHTML;
}

function clearFollowUpFormatting() {
  const editor = document.getElementById('followUpEditor');
  if (!editor) return;
  editor.innerHTML = esc(editor.innerText || '').replace(/\n/g, '<br>');
  state.formData.notesHtml = editor.innerHTML;
}

function sanitizeRichText(html) {
  const allowedTags = new Set(['P','DIV','BR','B','STRONG','I','EM','U','UL','OL','LI','SPAN','H3','H4']);
  const wrapper = document.createElement('div');
  wrapper.innerHTML = String(html || '');
  wrapper.querySelectorAll('script,style,iframe,object,embed').forEach(node => node.remove());
  wrapper.querySelectorAll('*').forEach(node => {
    if (!allowedTags.has(node.tagName)) {
      const span = document.createElement('span');
      span.innerHTML = node.innerHTML;
      node.replaceWith(span);
      return;
    }
    Array.from(node.attributes).forEach(attr => {
      const name = attr.name.toLowerCase();
      if (name === 'style') {
        const align = /text-align\s*:\s*(left|center|right)/i.exec(attr.value || '');
        if (align) node.setAttribute('style', `text-align:${align[1].toLowerCase()}`);
        else node.removeAttribute('style');
      } else {
        node.removeAttribute(attr.name);
      }
    });
  });
  return wrapper.innerHTML;
}

function templateForm(type) {
  if (type === 'followup') return followUpForm();
  if (type === 'lab') return `
    <div class="field lab-checkup-date"><label>Date</label><input type="date" value="${attr(state.formData.checkupDate || new Date().toISOString().slice(0,10))}" oninput="state.formData.checkupDate=this.value"></div>
    <div class="preset-panel">
      <h3 class="section-title">Laboratory Presets</h3>
      <div class="preset-buttons">${Object.entries(LAB_PRESETS).map(([id,p]) => `<button type="button" class="btn" onclick="applyLabPreset('${id}')">${esc(p.name)}</button>`).join('')}<button type="button" class="btn btn-danger" onclick="clearLabTests()">Clear All Tests</button></div>
      <div class="preset-summary"><b>Selected Tests:</b> ${countLabSelections()} ${state.formData.presetName ? `· <b>Preset:</b> ${esc(state.formData.presetName)}` : ''}</div>
    </div>
    ${groupedChecks(LAB_GROUPS)}
  `;
  if (type === 'ultrasound') return `${dateField('Date','requestDate')}${checkList('scanTypes', ['Transvaginal','Transrectal','Pelvic','Doppler','Whole Abdomen','KUB','Breast'])}${field('For','forText')}${field('Chief Complaint','chiefComplaint')}${dateField('LMP','lmp')}${textArea('Diagnosis','diagnosis')}`;
  if (type === 'radiology') return `<div class="field"><label>Date</label><input type="date" value="${attr(state.formData.requestDate || new Date().toISOString().slice(0,10))}" oninput="state.formData.requestDate=this.value"></div><div class="preset-panel"><h3 class="section-title">Radiology/Cardiology Presets</h3><div class="preset-buttons">${Object.entries(RADIOLOGY_PRESETS).map(([id,p])=>`<button type="button" class="btn" onclick="applyRadiologyPreset('${id}')">${esc(p.name)}</button>`).join('')}<button type="button" class="btn btn-danger" onclick="clearRadiologyTests()">Clear All Tests</button></div></div>${checkList('checks_RadiologyCardiology', RADIOLOGY_GROUP)}${textArea('Others','others')}`;
  if (type === 'rx') return rxPresetEditor();
  if (type === 'referral') return `${field('To:','physician')}${textArea('Referral Context','context')}${textArea('Diagnosis','diagnosis')}${textArea('Remarks','remarks')}`;
  if (type === 'pap') return `<div class="form-grid-3">${field('OB Score','obScore')}${field('Menarche','menarche')}${field('Cycle','cycle')}</div><div class="form-grid-3">${field('Flow','flow')}${dateField('LMP','lmp')}${field('Age at Menopause','ageAtMenopause')}</div>${textArea('Present Gynecological Abnormality','abnormality')}${textArea('Clinical Diagnosis','diagnosis')}`;
  if (type === 'certificate') return `${textArea('Reason for Consultation','reason')}${textArea('Physical Examination','exam')}${textArea('Impression','impression')}${textArea('Recommendation/s','recommendation')}`;
  if (type === 'admitting') return `<div class="field admitting-date-field"><label>Date</label><input type="date" value="${attr(state.formData.admittingDate || new Date().toISOString().slice(0,10))}" oninput="state.formData.admittingDate=this.value"></div>${textArea('Diagnosis','diagnosis')}<div class="admitting-orders-editor">
  <label>Orders / Instructions</label>
  <div class="rich-toolbar">
    <button type="button" class="btn btn-small" onclick="execAdmitCmd('bold')"><b>B</b></button>
    <button type="button" class="btn btn-small" onclick="execAdmitCmd('italic')"><i>I</i></button>
    <button type="button" class="btn btn-small" onclick="execAdmitCmd('underline')"><u>U</u></button>
    <button type="button" class="btn btn-small" onclick="execAdmitCmd('insertUnorderedList')">• List</button>
    <button type="button" class="btn btn-small" onclick="execAdmitCmd('insertOrderedList')">1. List</button>
    <button type="button" class="btn btn-small" onclick="execAdmitCmd('justifyLeft')">Left</button>
    <button type="button" class="btn btn-small" onclick="execAdmitCmd('justifyCenter')">Center</button>
    <button type="button" class="btn btn-small" onclick="execAdmitCmd('justifyRight')">Right</button>
    <button type="button" class="btn btn-small" onclick="execAdmitCmd('undo')">Undo</button>
    <button type="button" class="btn btn-small" onclick="execAdmitCmd('redo')">Redo</button>
    <button type="button" class="btn btn-small" onclick="clearAdmitEditor()">Clear</button>
  </div>
  <div id="admittingOrdersEditor" class="rich-editor" contenteditable="true"
    oninput="updateAdmittingOrdersFromEditor(this.innerHTML)"
    onblur="updateAdmittingOrdersFromEditor(this.innerHTML)">${admittingOrdersEditorHtml()}</div>
</div>`;
  if (type === 'fertility') return fertilityEditor();
  if (type === 'medschedule') return medicationScheduleEditor();
  if (type === 'bag') return `<h3 class="section-title">For Baby</h3>${checkList('babyItems',['receiving blanket with hood','wide lampin/planela','baby clothes','bonnets/kalo','booties/mittens','small baby wash','small alcohol','small baby wipes','small cotton balls','newborn diaper'])}<h3 class="section-title">For Mother</h3>${checkList('motherItems',['adult diaper','maternity/overnight napkin','mother prenatal booklet','PhilHealth MDR or ID'])}`;
  return '';
}

function applyLabPreset(id) {
  const preset=LAB_PRESETS[id]; if(!preset) return;
  Object.keys(LAB_GROUPS).forEach(group=>{ state.formData['checks_'+group]=state.formData['checks_'+group]||[]; });
  preset.tests.forEach(test=>{ for (const [group,items] of Object.entries(LAB_GROUPS)) if(items.includes(test) && !state.formData['checks_'+group].includes(test)) state.formData['checks_'+group].push(test); });
  state.formData.selectedPreset=id; state.formData.presetName=preset.name; state.formData.presetVersion=1; state.formData.manuallyModified=false; render();
}
function clearLabTests(){ Object.keys(LAB_GROUPS).forEach(g=>state.formData['checks_'+g]=[]); state.formData.selectedPreset=''; state.formData.presetName=''; state.formData.manuallyModified=true; render(); }
function countLabSelections(){ return Object.keys(LAB_GROUPS).reduce((n,g)=>n+(state.formData['checks_'+g]||[]).length,0); }
function applyRadiologyPreset(id){ const preset=RADIOLOGY_PRESETS[id]; if(!preset)return; state.formData.checks_RadiologyCardiology=state.formData.checks_RadiologyCardiology||[]; preset.tests.forEach(t=>{if(!state.formData.checks_RadiologyCardiology.includes(t))state.formData.checks_RadiologyCardiology.push(t);}); state.formData.selectedPreset=id; state.formData.presetName=preset.name; state.formData.presetVersion=1; state.formData.manuallyModified=false; render(); }
function clearRadiologyTests(){ state.formData.checks_RadiologyCardiology=[]; state.formData.selectedPreset=''; state.formData.presetName=''; state.formData.manuallyModified=true; render(); }

const RX_DIRECTION_SUGGESTIONS = [
  '1 tablet once a day',
  '1 tablet 2x a day',
  '1 tablet 3x a day',
  '1 tablet 4x a day',
  '1 capsule once a day',
  '1 capsule 2x a day',
  '1 capsule 3x a day',
  'Take as needed',
  '1 tablet once a day at bedtime'
];
const RX_TIME_CHOICES = ['5 AM','6 AM','7 AM','8 AM','9 AM','10 AM','11 AM','12 NN','1 PM','2 PM','3 PM','4 PM','5 PM','6 PM','7 PM','8 PM','9 PM','10 PM','11 PM','12 MN'];
function normalizeRxTimeLabel(v){ const s=String(v||'').trim().toUpperCase().replace(/\s+/g,' '); if(!s)return ''; if(s==='12 PM'||s==='12 NOON'||s==='NOON')return '12 NN'; if(s==='12 AM'||s==='MIDNIGHT')return '12 MN'; return s.replace(/(\d)(AM|PM)$/,'$1 $2'); }
function parseRxTimes(value){ if(Array.isArray(value)) return [...new Set(value.map(normalizeRxTimeLabel).filter(Boolean))]; return [...new Set(String(value||'').split(/[,;|\n]+/).map(normalizeRxTimeLabel).filter(Boolean))]; }
function rxTimesText(value){ return parseRxTimes(value).join(', '); }
function suggestedTimesForDirection(sig){ const s=String(sig||'').toLowerCase(); if(/4\s*x|4\s*times/.test(s)) return ['6 AM','12 NN','6 PM','10 PM']; if(/3\s*x|3\s*times/.test(s)) return ['6 AM','1 PM','8 PM']; if(/2\s*x|twice/.test(s)) return ['6 AM','8 PM']; if(/bedtime/.test(s)) return ['8 PM']; if(/once\s+a\s+day|once\s+daily/.test(s)) return ['6 AM']; return []; }
function applyRxDirection(value){ updateRxEditor('sig', value); const suggested=suggestedTimesForDirection(value); if(suggested.length){ state.formData.rxEditor.times=suggested; state.formData.rxEditor.time=suggested.join(', '); } render(); }
function getRxDirectionOptions(medicine) {
  const specific = medicine && Array.isArray(medicine.defaultSigOptions) ? medicine.defaultSigOptions : [];
  const legacy = medicine ? String(medicine.sig || '').split(/\r?\n/).map(v=>v.trim()).filter(Boolean) : [];
  const saved = [...new Set([...specific, ...legacy].map(v=>String(v||'').trim()).filter(Boolean))];
  return saved.length ? saved : RX_DIRECTION_SUGGESTIONS.slice();
}

function showRxDirectionSuggestions() {
  const box = document.getElementById('rxDirectionSuggestionsBox');
  if (!box) return;
  box.classList.add('open');
  filterRxDirectionSuggestions(document.querySelector('[name="rxSig"]')?.value || '');
}

function hideRxDirectionSuggestions(delay=160) {
  const box = document.getElementById('rxDirectionSuggestionsBox');
  if (!box) return;
  clearTimeout(window.__rxDirectionHideTimer);
  window.__rxDirectionHideTimer=setTimeout(()=>box.classList.remove('open'),delay);
}

function filterRxDirectionSuggestions(query) {
  const box=document.getElementById('rxDirectionSuggestionsBox');
  if(!box) return;
  const medicine=getRxMedicine((state.formData.rxEditor||{}).medicineId);
  const options=getRxDirectionOptions(medicine);
  const q=String(query||'').trim().toLowerCase();
  const matches=options.filter(v=>!q || v.toLowerCase().includes(q));
  box.innerHTML = matches.length
    ? `<div class="rx-direction-suggestion-title">Suggested Directions</div>${matches.map(v=>`<button type="button" class="rx-direction-suggestion" data-value="${attr(v)}" onmousedown="event.preventDefault(); selectRxDirectionSuggestion(this.dataset.value)">${esc(v)}</button>`).join('')}`
    : `<div class="rx-direction-empty">No matching saved direction. Continue typing to enter a custom direction.</div>`;
}

function selectRxDirectionSuggestion(value) {
  const input=document.querySelector('[name="rxSig"]');
  if(input) input.value=value;
  updateRxEditor('sig',value);
  const suggested=suggestedTimesForDirection(value);
  if(suggested.length){
    state.formData.rxEditor.times=suggested;
    state.formData.rxEditor.time=suggested.join(', ');
    const timeBtn=document.querySelector('.rx-time-button');
    if(timeBtn) timeBtn.textContent=suggested.join(' · ');
  }
  const box=document.getElementById('rxDirectionSuggestionsBox');
  if(box) box.classList.remove('open');
  if(input){
    input.focus();
    try{ input.setSelectionRange(input.value.length,input.value.length); }catch(_){ }
  }
}

function handleRxDirectionInput(value) {
  updateRxEditor('sig',value);
  showRxDirectionSuggestions();
  filterRxDirectionSuggestions(value);
}

// Backward-compatible helper name.
function selectRxDirection(value){ selectRxDirectionSuggestion(value); }

function rxPresetEditor(){
  const e=state.formData.rxEditor||{};
  const library=medicationLibraryForRx();
  const cats=[...new Set(library.map(x=>x.category))];
  const times=parseRxTimes(e.times||e.time);
  return `<div class="preset-panel"><h3 class="section-title">Medication Library</h3><div class="form-grid rx-medication-library-single"><div class="field"><label>Categorized Medication Selector</label><select name="rxSelector" onchange="loadRxMedication(this.value)"><option value="">Select medication</option>${cats.map(c=>`<optgroup label="${attr(c)}">${library.filter(x=>x.category===c).map(x=>`<option value="${x.id}">${esc(x.medication)} ${esc(x.dosage)} · ${esc(x.inventoryTrackingEnabled ? `${x.stock.usable} ${x.unit} · ${x.status}` : 'Not Tracked')}</option>`).join('')}</optgroup>`).join('')}</select></div></div></div>
  ${e.medicineId ? rxStockNotice(e.medicineId) : ''}
  <div class="card subcard"><h3 class="section-title">Active Drug Formula Editor</h3><div class="rx-editor-grid">
    <input name="rxMedication" placeholder="Medication" value="${attr(e.medication||'')}" oninput="updateRxEditor('medication',this.value)">
    <input name="rxDosage" placeholder="Dosage" value="${attr(e.dosage||'')}" oninput="updateRxEditor('dosage',this.value)">
    <input class="rx-qty-input" name="rxQty" inputmode="numeric" placeholder="Qty" value="${attr(e.qty||'')}" oninput="updateRxEditor('qty',this.value)">
    <div class="rx-direction-field" onmouseenter="showRxDirectionSuggestions()" onmouseleave="hideRxDirectionSuggestions()">
      <input name="rxSig" placeholder="Directions" value="${attr(e.sig||'')}" autocomplete="off" onfocus="showRxDirectionSuggestions()" oninput="handleRxDirectionInput(this.value)" onblur="hideRxDirectionSuggestions()">
      <div id="rxDirectionSuggestionsBox" class="rx-direction-suggestions" aria-label="Suggested Directions"></div>
    </div>
    <div class="rx-time-field"><button type="button" class="btn rx-time-button" onclick="openRxTimePicker()">${times.length ? esc(times.join(' · ')) : 'Select Time'}</button></div>
    <button type="button" class="btn btn-primary rx-add-button" onclick="addRxEditorDrug()">Add to Prescription</button>
  </div></div>
  <h3 class="section-title">Active Prescription Pad</h3><div id="drugRows">${drugRows()}</div>${dateField('Next Appointment','nextAppointment')}`;
}
function rxStockNotice(id){ const x=getRxMedicine(id); if(!x)return ''; const text=x.inventoryTrackingEnabled?`Clinic usable stock: ${x.stock.usable} ${x.unit}(s) · ${x.status}`:'Clinic stock: Not Tracked'; const warning=x.status==='Out of Stock'||x.status.includes('Only')?'<div class="status-bad"><b>Out of Stock in Clinic.</b> This medicine may still be prescribed, and the patient may obtain it from an external pharmacy.</div>':''; return `<div class="card subcard"><b>${esc(text)}</b>${warning}</div>`; }
function loadRxMedication(id){ const x=getRxMedicine(id); if(!x)return; const options=getRxDirectionOptions(x); const sig=(options[0]||x.sig||'1 tablet once a day'); const configuredTimes=parseRxTimes(x.defaultTimes&&x.defaultTimes.length?x.defaultTimes:x.time); const finalTimes=configuredTimes.length?configuredTimes:suggestedTimesForDirection(sig); state.formData.rxSelected=id; state.formData.rxEditor={medicineId:x.medicineId,medication:x.medication,dosage:x.dosage,qty:x.qty,sig,time:finalTimes.join(', '),times:finalTimes,clinicStockAtPrescriptionTime:x.stock.usable,clinicStockStatusAtPrescriptionTime:x.status}; render(); }
function updateRxEditor(k,v){ state.formData.rxEditor=state.formData.rxEditor||{}; state.formData.rxEditor[k]=v; if(k==='time') state.formData.rxEditor.times=parseRxTimes(v); }
function openRxTimePicker(){ const current=parseRxTimes((state.formData.rxEditor||{}).times||(state.formData.rxEditor||{}).time); document.getElementById('modalMount').innerHTML=`<div class="modal-backdrop rx-time-backdrop" onclick="if(event.target===this) closeRxTimePicker()"><div class="modal rx-time-modal"><div class="modal-head"><h2>Select Medication Time</h2><button type="button" class="btn" onclick="closeRxTimePicker()">×</button></div><div class="modal-body"><p class="rx-time-help">Select every specific time the medicine should be taken.</p><h3 class="section-title">AM / Morning</h3><div class="rx-time-choice-grid">${RX_TIME_CHOICES.filter(t=>t.includes('AM')||t==='12 NN').map(t=>`<button type="button" class="rx-time-choice ${current.includes(t)?'selected':''}" data-time="${attr(t)}" onclick="toggleRxTimeChoice(this)">${current.includes(t)?'✓ ':''}${esc(t)}</button>`).join('')}</div><h3 class="section-title">PM / Evening</h3><div class="rx-time-choice-grid">${RX_TIME_CHOICES.filter(t=>t.includes('PM')||t==='12 MN').map(t=>`<button type="button" class="rx-time-choice ${current.includes(t)?'selected':''}" data-time="${attr(t)}" onclick="toggleRxTimeChoice(this)">${current.includes(t)?'✓ ':''}${esc(t)}</button>`).join('')}</div></div><div class="modal-foot"><button type="button" class="btn" onclick="clearRxTimeChoices()">Clear</button><button type="button" class="btn btn-primary" onclick="saveRxTimeChoices()">Done</button></div></div></div>`; }
function toggleRxTimeChoice(btn){ const selected=btn.classList.toggle('selected'); btn.textContent=(selected?'✓ ':'')+btn.dataset.time; }
function clearRxTimeChoices(){ document.querySelectorAll('.rx-time-choice.selected').forEach(b=>{b.classList.remove('selected');b.textContent=b.dataset.time;}); }
function saveRxTimeChoices(){ const times=Array.from(document.querySelectorAll('.rx-time-choice.selected')).map(b=>b.dataset.time); state.formData.rxEditor=state.formData.rxEditor||{}; state.formData.rxEditor.times=times; state.formData.rxEditor.time=times.join(', '); closeModal(); render(); }
function closeRxTimePicker(){ closeModal(); }
function addRxEditorDrug(){ const e=state.formData.rxEditor||{}; if(!e.medication)return alert('Select or enter a medication first.'); const times=parseRxTimes(e.times||e.time); const item={...e,times,time:times.join(', ')}; state.formData.drugs=state.formData.drugs||[]; const i=state.formData.drugs.findIndex(d=>String(d.medicineId||d.medication).toLowerCase()===String(e.medicineId||e.medication).toLowerCase()); if(i>=0){ if(confirm('This medication already exists. Replace it?')) state.formData.drugs[i]=item; else state.formData.drugs.push(item); } else state.formData.drugs.push(item); state.formData.manuallyModified=true; state.formData.rxEditor={medicineId:'',medication:'',dosage:'',qty:'',sig:'',time:'',times:[]}; render(); }
function directAddRx(id){ const x=getRxMedicine(id); if(!x)return; const options=getRxDirectionOptions(x); const sig=(options[0]||x.sig||'1 tablet once a day'); const configuredTimes=parseRxTimes(x.defaultTimes&&x.defaultTimes.length?x.defaultTimes:x.time); const times=configuredTimes.length?configuredTimes:suggestedTimesForDirection(sig); state.formData.drugs=state.formData.drugs||[]; if(!state.formData.drugs.some(d=>d.medicineId===x.medicineId)) state.formData.drugs.push({medicineId:x.medicineId,medication:x.medication,dosage:x.dosage,qty:x.qty,sig,time:times.join(', '),times,clinicStockAtPrescriptionTime:x.stock.usable,clinicStockStatusAtPrescriptionTime:x.status}); state.formData.manuallyModified=true; render(); }

function fertilityEditor(){
  const marks=state.formData.cycleMarks||{};
  return `<div class="preset-panel"><h3 class="section-title">Cycle Pathway Presets</h3><div class="preset-buttons"><button type="button" class="btn" onclick="applyFertilityPreset('standard')">Standard Fertile Tracker</button><button type="button" class="btn" onclick="applyFertilityPreset('conception')">Conception & Intercourse Planner</button><button type="button" class="btn" onclick="applyFertilityPreset('miscarriage')">Threatened Miscarriage Support</button><button type="button" class="btn btn-danger" onclick="clearFertilityCalendar()">Clear Calendar</button></div></div>
  <div class="form-grid">${dateField('Cycle Start Date','cycleStart')}${field('Cycle Length','cycleLength','28')}</div>
  <div class="marker-toolbar"><b>Active stamp:</b>${[['menses','🩸 Menstrual'],['heart','❤️ Fertility'],['pill','💊 Hormone'],['erase','✕ Eraser']].map(([k,l])=>`<button type="button" class="btn ${state.formData.activeMarker===k?'btn-primary':''}" onclick="setCycleMarker('${k}')">${l}</button>`).join('')}</div>
  <div class="cycle-editor-grid">${Array.from({length:28},(_,i)=>{const d=i+1;const a=marks[d]||[];return `<button type="button" class="cycle-cell" onclick="toggleCycleDay(${d})"><b>Day ${d}</b><span>${a.map(markerIcon).join(' ')}</span></button>`}).join('')}</div>
  ${textArea('Notes','notes')}`;
}
function markerIcon(k){ return k==='menses'?'🩸':k==='heart'?'❤️':k==='pill'?'💊':''; }
function setCycleMarker(k){ state.formData.activeMarker=k; render(); }
function toggleCycleDay(day){ state.formData.cycleMarks=state.formData.cycleMarks||{}; const a=state.formData.cycleMarks[day]||[]; const k=state.formData.activeMarker||'menses'; if(k==='erase') state.formData.cycleMarks[day]=[]; else { const i=a.indexOf(k); if(i>=0)a.splice(i,1); else a.push(k); state.formData.cycleMarks[day]=a; } state.formData.manuallyModified=true; render(); }
function applyFertilityPreset(type){ const m={}; for(let d=1;d<=5;d++)m[d]=['menses']; if(type==='conception') [10,12,14,16,18,20].forEach(d=>(m[d]=m[d]||[]).push('heart')); if(type==='miscarriage') for(let d=16;d<=25;d++)(m[d]=m[d]||[]).push('pill'); state.formData.cycleMarks=m; state.formData.selectedPreset=type; state.formData.presetName=type==='standard'?'Standard Fertile Tracker':type==='conception'?'Conception & Intercourse Planner':'Threatened Miscarriage Support'; state.formData.presetVersion=1; render(); }
function clearFertilityCalendar(){ state.formData.cycleMarks={}; state.formData.selectedPreset=''; state.formData.presetName=''; render(); }

function medicationScheduleEditor(){
  return `<div class="preset-panel"><h3 class="section-title">Therapy Bundles</h3><div class="preset-buttons">${Object.entries(SCHEDULE_BUNDLES).map(([id,b])=>`<button type="button" class="btn" onclick="applyScheduleBundle('${id}')">${esc(b.name)}</button>`).join('')}<button type="button" class="btn btn-danger" onclick="clearScheduleGrid()">Clear Entire Schedule Grid</button></div></div><h3 class="section-title">Medication Schedule</h3><div id="scheduleRows">${scheduleRows()}</div><button type="button" class="btn" onclick="addScheduleRow()">+ Add Medicine</button>${dateField('Next Appointment','nextAppointment')}`;
}
function applyScheduleBundle(id){ const b=SCHEDULE_BUNDLES[id]; if(!b)return; state.formData.schedule=JSON.parse(JSON.stringify(b.rows)); state.formData.selectedPreset=id; state.formData.presetName=b.name; state.formData.presetVersion=1; state.formData.manuallyModified=false; render(); }
function clearScheduleGrid(){ state.formData.schedule=[]; state.formData.selectedPreset=''; state.formData.presetName=''; state.formData.manuallyModified=true; render(); }

function groupedChecks(groups) {
  return Object.entries(groups).map(([name, items]) => `<h3 class="section-title">${name}</h3>${checkList('checks_' + name, items)}`).join('');
}

function field(label, key, placeholder = '') {
  return `<div class="field"><label>${esc(label)}</label><input name="${attr(key)}" value="${attr(state.formData[key] || '')}" placeholder="${attr(placeholder)}" oninput="setFormValue('${key}', this.value)"></div>`;
}

function dateField(label, key) {
  return `<div class="field"><label>${esc(label)}</label><input name="${attr(key)}" type="date" value="${attr(state.formData[key] || '')}" oninput="setFormValue('${key}', this.value)"></div>`;
}

function textArea(label, key) {
  return `<div class="field"><label>${esc(label)}</label><textarea name="${attr(key)}" oninput="setFormValue('${key}', this.value)">${esc(state.formData[key] || '')}</textarea></div>`;
}

function checkList(key, items) {
  const selected = state.formData[key] || [];
  return `<div class="check-grid">${items.map(item => `
    <label class="check-item"><input name="${attr(key)}" type="checkbox" ${selected.includes(item) ? 'checked' : ''} onchange="toggleFormCheck('${key}', '${attr(item)}', this.checked)"> ${esc(item)}</label>
  `).join('')}</div>`;
}

function setFormValue(key, value) {
  state.formData[key] = value;
}

function toggleFormCheck(key, item, checked) {
  const list = state.formData[key] || [];
  if (checked && !list.includes(item)) list.push(item);
  if (!checked) {
    const idx = list.indexOf(item);
    if (idx >= 0) list.splice(idx, 1);
  }
  state.formData[key] = list;
}

function drugRows() {
  const rows = state.formData.drugs || [];
  return rows.map((r, i) => `
    <div class="line-row">
      <input name="drugMedication" placeholder="Medication" value="${attr(r.medication || '')}" oninput="updateDrug(${i}, 'medication', this.value)">
      <input name="drugDosage" placeholder="Dosage" value="${attr(r.dosage || '')}" oninput="updateDrug(${i}, 'dosage', this.value)">
      <input name="drugQty" placeholder="Qty" value="${attr(r.qty || '')}" oninput="updateDrug(${i}, 'qty', this.value)">
      <input name="drugSig" placeholder="Directions" value="${attr(r.sig || '')}" oninput="updateDrug(${i}, 'sig', this.value)">
      <input name="drugTime" placeholder="Time" value="${attr(r.time || '')}" oninput="updateDrug(${i}, 'time', this.value)">
      <button type="button" class="btn btn-danger" onclick="removeDrug(${i})">×</button>
    </div>
  `).join('');
}

function addDrugRow() {
  state.formData.drugs = state.formData.drugs || [];
  state.formData.drugs.push({ medication: '', dosage: '', qty: '', sig: '', time: '' });
  render();
}

function updateDrug(i, key, value) {
  state.formData.drugs[i][key] = value;
}

function removeDrug(i) {
  state.formData.drugs.splice(i, 1);
  if (!state.formData.drugs.length) state.formData.drugs.push({ medication: '', dosage: '', qty: '', sig: '', time: '' });
  render();
}

function scheduleRows() {
  const rows = state.formData.schedule || [];
  return rows.map((r, i) => `
    <div class="line-row schedule-row">
      <input name="scheduleMed" placeholder="Medicine" value="${attr(r.med || '')}" oninput="updateSchedule(${i}, 'med', this.value)">
      <input name="scheduleQty" placeholder="Qty" value="${attr(r.qty || '')}" oninput="updateSchedule(${i}, 'qty', this.value)">
      <input name="scheduleDirections" placeholder="Directions" value="${attr(r.directions || '')}" oninput="updateSchedule(${i}, 'directions', this.value)">
      <input name="scheduleTimes" placeholder="Exact time/s" value="${attr(r.times || '')}" oninput="updateSchedule(${i}, 'times', this.value)">
      ${['am','noon','pm','bed'].map(k => `<label class="check-item compact"><input type="checkbox" ${r[k] ? 'checked' : ''} onchange="updateSchedule(${i}, '${k}', this.checked)">${k.toUpperCase()}</label>`).join('')}
      <button type="button" class="btn btn-danger" onclick="removeSchedule(${i})">×</button>
    </div>
  `).join('');
}

function addScheduleRow() {
  state.formData.schedule = state.formData.schedule || [];
  state.formData.schedule.push({ med: '', qty: '', directions: '', times: '', am: false, noon: false, pm: false, bed: false });
  render();
}

function updateSchedule(i, key, value) {
  state.formData.schedule[i][key] = value;
}

function removeSchedule(i) {
  state.formData.schedule.splice(i, 1);
  if (!state.formData.schedule.length) state.formData.schedule.push({ med: '', qty: '', directions: '', times: '', am: false, noon: false, pm: false, bed: false });
  render();
}

function confirmClinicalReview(){
  if (!['lab','rx','fertility','medschedule'].includes(state.activeTemplate)) return true;
  const ok=confirm('CLINICAL REVIEW REQUIRED\n\n'+CLINICAL_REVIEW_TEXT+'\n\nClick OK only after physician review.');
  if(ok){ state.formData.reviewedBy=getSettings().doctorName; state.formData.reviewedAt=new Date().toISOString(); }
  return ok;
}

function buildChartTitle(type, patient, data) {
  if (type === 'report') { return ''; }
  if (type === 'initialVisit') { return `Initial Visit - ${formatDate((data && data.visitDate) || new Date().toISOString())} - ${patient.name}`; }
  if (type === 'initialVisit') {
    if (data.patientSnapshot) {
      const snap = data.patientSnapshot;
      data.visitDate = data.visitDate || data.createdAt || new Date().toISOString();
      data.patientSnapshot = snap;
    }
  }
  if (type === 'followup') {
    return `Follow-up Check-up - ${formatDate((data && data.checkupDate) || new Date().toISOString())} - ${patient.name}`;
  }
  return templateTitle(type) + ' - ' + patient.name;
}

function saveChart() {
  if (['lab','rx','fertility','medschedule'].includes(state.activeTemplate)) { state.formData.reviewedBy=getSettings().doctorName; state.formData.reviewedAt=new Date().toISOString(); }
  const p = activePatient();
  if (!p) return;
  const charts = getCharts();
  const existingChart = state.editingChartId ? charts.find(c => c.id === state.editingChartId) : null;
  const existingNormalized = existingChart ? normalizeChartRecordForDisplay(existingChart) : null;
  const nowIso = new Date().toISOString();
  const chartId = state.editingChartId || createId(state.activeTemplate === 'followup' ? 'FUP' : 'CHART');
  const selectedFollowUp = state.activeFollowUpId ? normalizeChartRecordForDisplay(charts.find(c => c.id === state.activeFollowUpId)) : null;

  let visitContext;
  if (state.activeTemplate === 'followup') {
    const date = localDateKey((state.formData && state.formData.checkupDate) || nowIso);
    visitContext = { id: chartId, type: 'followup', date, label: `Follow-up Check-up — ${formatDate(date)}` };
  } else if (existingNormalized) {
    const existingDate = localDateKey(getChartVisitDate(existingNormalized));
    const initialContext = getInitialVisitContext(p.id);
    const existingType = getChartVisitType(existingNormalized) ||
      (getChartFollowUpId(existingNormalized) ? 'followup' : (initialContext && existingDate === initialContext.date ? 'initial' : 'unscheduled'));
    visitContext = {
      id: getChartVisitId(existingNormalized) || (existingType === 'initial' ? `INITIAL-${p.id}-${existingDate}` : `VISIT-${p.id}-${existingDate}`),
      type: existingType,
      date: existingDate,
      label: ''
    };
  } else if (selectedFollowUp && selectedFollowUp.patientId === p.id) {
    visitContext = { id:selectedFollowUp.id, type:'followup', date:localDateKey(getChartVisitDate(selectedFollowUp)), label:'' };
  } else {
    visitContext = getCurrentVisitContext(p);
  }

  const formSnapshot = JSON.parse(JSON.stringify(state.formData));
  formSnapshot.visitId = visitContext.id;
  formSnapshot.visitType = visitContext.type;
  formSnapshot.visitDate = visitContext.date;
  formSnapshot.followUpId = visitContext.type === 'followup' ? visitContext.id : '';

  const chart = {
    id: chartId,
    patientId: p.id,
    patientName: p.name,
    type: state.activeTemplate,
    documentType: state.activeTemplate,
    title: buildChartTitle(state.activeTemplate, p, formSnapshot),
    data: formSnapshot,
    followUpId: visitContext.type === 'followup' ? visitContext.id : '',
    visitId: visitContext.id,
    visitType: visitContext.type,
    visitDate: visitContext.date,
    createdAt: existingChart ? (existingChart.createdAt || nowIso) : nowIso,
    updatedAt: nowIso,
    syncStatus: 'pending',
    presetId: state.formData.selectedPreset || '',
    presetName: state.formData.presetName || '',
    presetVersion: state.formData.presetVersion || 1,
    manuallyModified: !!state.formData.manuallyModified,
    reviewedBy: state.formData.reviewedBy || getSettings().doctorName,
    reviewedAt: state.formData.reviewedAt || nowIso
  };

  const idx = charts.findIndex(c => c.id === chart.id);
  if (idx >= 0) charts[idx] = chart; else charts.unshift(chart);
  saveCharts(charts);
  addToSyncQueue({ type: 'chart', action: 'save', data: chart });

  state.activeFollowUpId = visitContext.type === 'followup' ? visitContext.id : '';
  state.patientProfileTab = 'history';
  state.view = 'patientDetail';
  state.editingChartId = '';
  render();
  clinicFlush().then(() => {
    if (!clinicQueue.length) toast('Clinical record saved.', 'success');
  }).catch(clinicShowError);
}


function historyScreen() {
  const q = state.historySearch.toLowerCase().trim();
  const charts = getCharts().map(normalizeChartRecordForDisplay).filter(c => [c.patientName, getChartTitle(c), getChartDocumentType(c)].join(' ').toLowerCase().includes(q));
  return `
    <div class="toolbar">
      <div class="toolbar-left">
        <input style="width:320px" name="historySearch" placeholder="Search chart history" value="${attr(state.historySearch)}" oninput="state.historySearch=this.value; render();">
      </div>
    </div>
    <div class="table-wrap">
      <table class="table">
        <thead><tr><th>Date</th><th>Patient</th><th>Document Type</th><th>Title</th><th>Actions</th></tr></thead>
        <tbody>
          ${charts.length ? charts.map(c => `
            <tr>
              <td>${formatDate(c.createdAt)}</td>
              <td>${esc(c.patientName)}</td>
              <td>${esc(getChartDocumentType(c))}</td>
              <td>${esc(getChartTitle(c))}</td>
              <td>
                <button type="button" class="btn" onclick="loadChart('${c.id}')">View / Print</button>
                <button type="button" class="btn btn-danger" onclick="deleteChart('${c.id}')">Delete Record</button>
              </td>
            </tr>
          `).join('') : `<tr><td colspan="5">No chart history yet.</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
}

function loadChart(id) {
  const c = normalizeChartRecordForDisplay(getCharts().find(x => x.id === id));
  if (!c) return;
  state.activePatientId = c.patientId;
  state.activeTemplate = c.type;
  state.activeFollowUpId = (c.type === 'followup' || c.documentType === 'followup') ? c.id : getChartFollowUpId(c);
  state.formData = normalizeFormData(c.type, JSON.parse(JSON.stringify(c.data || {})));
  state.editingChartId = c.id;
  state.view = 'formEditor';
  render();
}

function deleteChart(id) {
  const chart = getCharts().find(c => c.id === id);
  if (!chart) return alert('Clinical record was not found.');

  const confirmed = confirm(
    'Delete this clinical record?\n\n' +
    'This will permanently remove the record from the patient\'s chart history.\n\n' +
    'This action cannot be undone.'
  );
  if (!confirmed) return;

  saveCharts(getCharts().filter(c => c.id !== id));
  addToSyncQueue({
    type: 'chart_delete',
    action: 'delete',
    data: { id: chart.id, patientId: chart.patientId, deletedAt: new Date().toISOString() }
  });
  render();
}

function accessDeniedScreen() {
  return `<div class="card"><h2 class="section-title">Access Restricted</h2><p>This area is available to Administrator accounts only.</p><button type="button" class="btn" onclick="goView('patients')">Return to Patient List</button></div>`;
}


function notificationSettingsSection() {
  const n = getNotificationSettings();
  return `<h3 class="section-title">Notification Settings</h3>
  <div class="settings-box notification-settings-box">
    <p class="muted">Quiet assistant notifications. Toasts appear only for important alerts and are stored in the bell.</p>
    <div class="check-grid">
      <label class="check-item"><input id="notif_toast" type="checkbox" ${n.toastAlerts ? 'checked' : ''}> Show toast alerts</label>
      <label class="check-item"><input id="notif_daily" type="checkbox" ${n.dailySummary ? 'checked' : ''}> Show daily summary once per day</label>
      <label class="check-item"><input id="notif_followup" type="checkbox" ${n.followupReminders ? 'checked' : ''}> Follow-up reminders</label>
      <label class="check-item"><input id="notif_highrisk" type="checkbox" ${n.highRiskAlerts ? 'checked' : ''}> High-risk patient alerts</label>
      <label class="check-item"><input id="notif_lowstock" type="checkbox" ${n.lowStockAlerts ? 'checked' : ''}> Low-stock medicine alerts</label>
      <label class="check-item"><input id="notif_sound" type="checkbox" ${n.sound ? 'checked' : ''}> Sound alerts</label>
    </div>
    <div class="field" style="max-width:260px"><label>Toast Duration</label><select id="notif_duration"><option value="3000" ${n.toastDuration==3000?'selected':''}>3 seconds</option><option value="5000" ${n.toastDuration==5000?'selected':''}>5 seconds</option><option value="8000" ${n.toastDuration==8000?'selected':''}>8 seconds</option></select></div>
    <button type="button" class="btn btn-primary" onclick="saveNotificationSettingsFromForm()">Save Notification Settings</button>
  </div>`;
}

function settingsScreen() {
  return `<div class="card"><h2>Clinic server</h2>
    <p>${esc(location.origin)}</p>
    <p>Manage accounts, backups and cloud transfers in Server Control Center on the host.</p>
    <button type="button" class="btn btn-secondary" onclick="refreshClinicRecords()">Refresh clinic records</button>
  </div>`;
}

function getNotificationSettings() {
  const s = getSettings();
  return Object.assign({ toastAlerts: true, dailySummary: true, followupReminders: true, highRiskAlerts: true, lowStockAlerts: true, sound: false, toastDuration: 5000 }, s.notificationSettings || {});
}
function saveNotificationSettingsFromForm() {
  const current = getSettings();
  saveSettings(Object.assign({}, current, { notificationSettings: {
    toastAlerts: !!document.getElementById('notif_toast')?.checked,
    dailySummary: !!document.getElementById('notif_daily')?.checked,
    followupReminders: !!document.getElementById('notif_followup')?.checked,
    highRiskAlerts: !!document.getElementById('notif_highrisk')?.checked,
    lowStockAlerts: !!document.getElementById('notif_lowstock')?.checked,
    sound: !!document.getElementById('notif_sound')?.checked,
    toastDuration: Number(document.getElementById('notif_duration')?.value || 5000)
  }}));
  toast('Notification settings saved.', 'success');
  render();
}
function toast(message, type = 'info', title = '') {
  const ns = getNotificationSettings();
  if (!ns.toastAlerts && type !== 'error') return;
  const mount = document.getElementById('toastMount');
  if (!mount) return;
  const id = 'toast-' + Date.now() + '-' + Math.random().toString(16).slice(2);
  const icon = type === 'success' ? '✓' : type === 'warning' ? '!' : type === 'error' ? '×' : 'i';
  mount.insertAdjacentHTML('beforeend', `<div id="${id}" class="toast toast-${type}"><div class="toast-icon">${icon}</div><div><b>${esc(title || toastTitle(type))}</b><p>${esc(message)}</p></div><button type="button" onclick="document.getElementById('${id}')?.remove()">×</button></div>`);
  setTimeout(() => document.getElementById(id)?.remove(), ns.toastDuration || 5000);
}
function toastTitle(type) { return type === 'success' ? 'Done' : type === 'warning' ? 'Attention' : type === 'error' ? 'Needs review' : 'Notification'; }
function notificationBell() {
  const notifications = buildNotifications();
  const unread = notifications.filter(n => !getReadNotificationIds().includes(n.id)).length;
  return `<button type="button" class="notification-bell" onclick="toggleNotificationPanel(event)" title="Notifications">🔔${unread ? `<span>${unread}</span>` : ''}</button>${state.notificationPanelOpen ? notificationPanel(notifications) : ''}`;
}
function getReadNotificationIds() { return readLocal(NOTIFICATION_READ_KEY, []); }
function saveReadNotificationIds(ids) { writeLocal(NOTIFICATION_READ_KEY, ids); }
function markAllNotificationsRead() { saveReadNotificationIds(buildNotifications().map(n => n.id)); state.notificationPanelOpen = false; render(); }
function toggleNotificationPanel(event) { if (event) event.stopPropagation(); state.notificationPanelOpen = !state.notificationPanelOpen; render(); }
function isStaffNotificationUser() {
  try {
    const user = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
    return !!user && String(user.role || '').toLowerCase() === 'staff';
  } catch (error) {
    return false;
  }
}

function getStaffNotificationBaseline() {
  let value = readLocal(STAFF_NOTIFICATION_BASELINE_KEY, null);
  if (!value) {
    value = new Date().toISOString();
    writeLocal(STAFF_NOTIFICATION_BASELINE_KEY, value);
  }
  return value;
}

function buildStaffRecordNotifications() {
  if (!isStaffNotificationUser()) return [];
  const baseline = new Date(getStaffNotificationBaseline()).getTime();
  if (!Number.isFinite(baseline)) return [];

  const items = [];
  getPatients().forEach(p => {
    const created = new Date(p.createdAt || '').getTime();
    if (!Number.isFinite(created) || created <= baseline) return;
    items.push({
      id: 'staff-new-patient-' + p.id + '-' + String(p.createdAt || ''),
      priority: 'info',
      title: 'New Patient Record',
      message: `${p.name || 'Patient'} was added and is ready for staff review.`,
      patientId: p.id,
      eventTime: p.createdAt || p.updatedAt || ''
    });
  });

  getCharts().map(normalizeChartRecordForDisplay).forEach(chart => {
    const stamp = chart.updatedAt || chart.createdAt || '';
    const changed = new Date(stamp).getTime();
    if (!Number.isFinite(changed) || changed <= baseline) return;
    const docType = getChartDocumentType(chart) || chart.type || 'Clinical record';
    items.push({
      id: 'staff-chart-' + chart.id + '-' + stamp,
      priority: 'warning',
      title: 'Clinical Record Saved',
      message: `${chart.patientName || 'Patient'} · ${templateTitle(docType)} is ready for review/printing.`,
      patientId: chart.patientId,
      chartId: chart.id,
      eventTime: stamp
    });
  });

  return items.sort((a,b) => new Date(b.eventTime || 0) - new Date(a.eventTime || 0)).slice(0, 30);
}

function buildAdminNewPatientNotifications() {
  const user = getCurrentUser() || {};
  const key = 'obgyne_admin_patient_alerts_v1_' + (user.id || user.username || 'admin');
  const patients = getPatients();
  const stored = readLocal(key, null);
  if (!stored || !Array.isArray(stored.knownIds) || !Array.isArray(stored.items)) {
    writeLocal(key, { startedAt: new Date().toISOString(), knownIds: patients.map(patient => patient.id), items: [] });
    return [];
  }
  const known = new Set(stored.knownIds);
  const unseen = patients.filter(patient => patient.id && !known.has(patient.id));
  // Initial downloads on a new device must not announce historical patients.
  const startedAt = Date.parse(stored.startedAt || 0);
  const added = unseen.filter(patient => !patient.createdAt || Date.parse(patient.createdAt) >= startedAt);
  unseen.forEach(patient => known.add(patient.id));
  const activeIds = new Set(patients.map(patient => patient.id));
  const items = [...added.map(patient => ({
    id: 'admin-new-patient-' + patient.id, priority: 'info', title: 'New Patient',
    message: `${patient.name || 'Patient'} was added to the patient list.`,
    patientId: patient.id, eventTime: patient.createdAt || new Date().toISOString()
  })), ...stored.items].filter(item => activeIds.has(item.patientId)).slice(0, 100);
  writeLocal(key, { startedAt: stored.startedAt || new Date().toISOString(), knownIds: Array.from(known), items });
  return items;
}

function buildNotifications() {
  if (typeof isAdministrator === 'function' && isAdministrator()) return buildAdminNewPatientNotifications();
  const settings = getNotificationSettings();
  const items = [];
  const today = new Date();
  const todayKey = today.toISOString().slice(0, 10);
  const charts = getCharts().map(normalizeChartRecordForDisplay);
  const patients = getPatients();

  items.push(...buildStaffRecordNotifications());

  if (settings.highRiskAlerts) {
    patients.filter(p => p.patientStatus === 'High Risk Pregnancy').forEach(p => items.push({ id:'highrisk-'+p.id, priority:'critical', title:'High Risk Pregnancy', message:`${p.name} needs closer monitoring.`, patientId:p.id }));
  }
  if (settings.followupReminders) {
    charts.filter(c => (c.type === 'followup' || c.documentType === 'followup') && c.data && c.data.nextFollowUp).forEach(c => {
      const d = new Date(c.data.nextFollowUp + 'T00:00:00'); if (Number.isNaN(d.getTime())) return;
      const diff = Math.floor((d - new Date(todayKey + 'T00:00:00')) / 86400000);
      if (diff < 0) items.push({ id:'overdue-'+c.id, priority:'critical', title:'Overdue Follow-up', message:`${c.patientName} missed follow-up on ${formatDate(c.data.nextFollowUp)}.`, patientId:c.patientId });
      else if (diff === 0) items.push({ id:'today-'+c.id, priority:'warning', title:'Follow-up Today', message:`${c.patientName} has a follow-up today.`, patientId:c.patientId });
      else if (diff <= 7) items.push({ id:'soon-'+c.id, priority:'info', title:'Upcoming Follow-up', message:`${c.patientName} follow-up on ${formatDate(c.data.nextFollowUp)}.`, patientId:c.patientId });
    });
  }
  if (settings.lowStockAlerts && typeof invCollection === 'function' && typeof medicineStock === 'function') {
    (invCollection('MedicationLibrary') || []).filter(m => m.inventoryTrackingEnabled).forEach(m => {
      const medId = m.medicineId || m.id;
      const stock = medicineStock(medId);
      const threshold = Number(m.lowStockThreshold || 0);
      const name = [m.genericName, m.strength, m.dosageForm].filter(Boolean).join(' ');
      if (stock.usable <= 0) items.push({ id:'outstock-'+medId, priority:'critical', title:'Out of Stock', message:`${name} has 0 ${m.unit || 'piece'} left. Please restock.` });
      else if (threshold && stock.usable <= threshold) items.push({ id:'lowstock-'+medId, priority:'warning', title:'Low Stock', message:`${name} has ${stock.usable} ${m.unit || 'piece'} left. Please restock soon.` });
    });
  }
  return items.slice(0, 50);
}

function showPersistentStaffRecordAttention(items) {
  if (!isStaffNotificationUser() || !Array.isArray(items) || !items.length) return;
  const mount = document.getElementById('toastMount');
  if (!mount) return;
  const seen = readLocal(STAFF_NOTIFICATION_ATTENTION_KEY, []);
  const unseen = items.filter(item => !seen.includes(item.id));
  if (!unseen.length) return;

  const latest = unseen[0];
  const id = 'staff-attention-' + Date.now();
  mount.insertAdjacentHTML('beforeend',
    `<div id="${id}" class="toast toast-warning">
      <div class="toast-icon">🔔</div>
      <div><b>New Staff Notification</b><p>${esc(latest.message)}${unseen.length > 1 ? ` (+${unseen.length - 1} more)` : ''}</p></div>
      <button type="button" onclick="state.notificationPanelOpen=true; render()">View</button>
      <button type="button" onclick="document.getElementById('${id}')?.remove()">×</button>
    </div>`
  );
  writeLocal(STAFF_NOTIFICATION_ATTENTION_KEY, seen.concat(unseen.map(item => item.id)).slice(-200));
}

function openNotificationTarget(notificationId) {
  const item = buildNotifications().find(n => n.id === notificationId);
  if (!item) return;

  state.notificationPanelOpen = false;

  if (item.chartId) {
    const chart = getCharts().find(c => c.id === item.chartId);
    if (chart) {
      loadChart(item.chartId);
      return;
    }
  }

  if (item.patientId) {
    openPatient(item.patientId);
    return;
  }

  render();
}

function notificationActionLabel(item) {
  if (item && item.chartId) {
    const chart = getCharts().find(c => c.id === item.chartId);
    const type = chart ? (getChartDocumentType(normalizeChartRecordForDisplay(chart)) || chart.type || 'Clinical Record') : 'Clinical Record';
    return 'Open ' + templateTitle(type);
  }
  return item && item.patientId ? 'Open Patient' : 'Open';
}

function notificationPanel(items) {
  const readIds = getReadNotificationIds();
  return `<div class="notification-panel" onclick="event.stopPropagation()"><div class="notification-head"><b>Notifications</b><button type="button" class="btn" onclick="markAllNotificationsRead()">Mark all read</button></div>${items.length ? items.map(n => `<div class="notification-item ${n.priority} ${readIds.includes(n.id)?'notification-read':''}"><b>${esc(n.title)}</b><p>${esc(n.message)}</p>${(n.chartId || n.patientId) ? `<button type="button" class="btn btn-small" onclick="openNotificationTarget('${attr(n.id)}')">${esc(notificationActionLabel(n))}</button>` : ''}</div>`).join('') : '<div class="notification-empty">No important alerts.</div>'}</div>`;
}
function showDailyNotificationSummary() {
  const ns = getNotificationSettings();
  if (!ns.dailySummary) return;
  const today = new Date().toISOString().slice(0,10);
  const seen = readLocal(NOTIFICATION_SEEN_KEY, {});
  if (seen[today]) return;
  const n = buildNotifications();
  const followups = n.filter(x => x.title.includes('Follow-up') || x.title.includes('Overdue')).length;
  const high = n.filter(x => x.title === 'High Risk Pregnancy').length;
  const stock = n.filter(x => x.title.includes('Stock')).length;
  toast(`${followups} follow-up reminders · ${high} high-risk patients · ${stock} stock alerts`, 'info', 'Today’s Clinic Summary');
  seen[today] = true; writeLocal(NOTIFICATION_SEEN_KEY, seen);
}

function recordReportsScreen() {
  const today = new Date().toISOString().slice(0,10);
  const from = state.reportFrom || today.slice(0,8) + '01';
  const to = state.reportTo || today;
  const type = state.reportType || 'referrals';
  return `<div class="card reports-card"><h2 class="section-title">Record Reports</h2><div class="form-grid-3"><div class="field"><label>Report Type</label><select id="reportType"><option value="referrals" ${type==='referrals'?'selected':''}>Referral Names Report</option><option value="patientStatus" ${type==='patientStatus'?'selected':''}>Patient Status Report</option><option value="newPatients" ${type==='newPatients'?'selected':''}>New Patients Report</option><option value="followups" ${type==='followups'?'selected':''}>Follow-up Check-up Report</option><option value="highRisk" ${type==='highRisk'?'selected':''}>High Risk Pregnancy Monitoring</option></select></div><div class="field"><label>Date From</label><input id="reportFrom" type="date" value="${attr(from)}"></div><div class="field"><label>Date To</label><input id="reportTo" type="date" value="${attr(to)}"></div></div><div class="toolbar"><button type="button" class="btn btn-primary" onclick="generateRecordReport()">Generate Report</button>${state.reports ? '<button type="button" class="btn" onclick="printRecordReport()">Print Report / Save as PDF</button>' : ''}</div>${state.reports ? renderReportResults(state.reports) : '<div class="empty-message">Choose a report type and date range, then click Generate Report.</div>'}</div>`;
}
function inDateRange(value, from, to) { const d = String(value || '').slice(0,10); return d && d >= from && d <= to; }
function generateRecordReport() {
  const type = val('reportType'), from = val('reportFrom'), to = val('reportTo');
  state.reportType = type; state.reportFrom = from; state.reportTo = to;
  const patients = getPatients().filter(p => inDateRange(p.createdAt || p.updatedAt, from, to));
  const charts = getCharts().map(normalizeChartRecordForDisplay).filter(c => inDateRange((c.data && c.data.checkupDate) || c.createdAt || c.updatedAt, from, to));
  let title = 'Record Report', rows = [], summary = [];
  if (type === 'referrals') { title = 'Referral Names Report'; rows = patients.map(p => ({ date: formatDate(p.createdAt), patient: p.name, age: p.age, contact: p.contact, address: p.address, referredBy: p.referredBy || 'Not indicated', status: p.patientStatus || 'Uncategorized' })); summary = Object.entries(rows.reduce((a,r)=>{a[r.referredBy]=(a[r.referredBy]||0)+1;return a;},{})).map(([name,count])=>({name,count})); }
  if (type === 'patientStatus') { title = 'Patient Status Report'; rows = patients.map(p => ({ date: formatDate(p.createdAt), patient: p.name, age: p.age, contact: p.contact, address: p.address, referredBy: p.referredBy || '-', status: p.patientStatus || 'Uncategorized' })); summary = Object.entries(rows.reduce((a,r)=>{a[r.status]=(a[r.status]||0)+1;return a;},{})).map(([name,count])=>({name,count})); }
  if (type === 'newPatients') { title = 'New Patients Report'; rows = patients.map(p => ({ date: formatDate(p.createdAt), patient: p.name, age: p.age, contact: p.contact, address: p.address, referredBy: p.referredBy || '-', status: p.patientStatus || 'Uncategorized' })); }
  if (type === 'followups') { title = 'Follow-up Check-up Report'; rows = charts.filter(c => c.type==='followup'||c.documentType==='followup').map(c => ({ date: formatDate((c.data&&c.data.checkupDate)||c.createdAt), patient: c.patientName, reason: (c.data&&c.data.reason)||'', assessment: (c.data&&c.data.assessment)||'', plan: (c.data&&c.data.plan)||'', nextFollowUp: formatDate(c.data&&c.data.nextFollowUp) })); }
  if (type === 'highRisk') { title = 'High Risk Pregnancy Monitoring Report'; rows = getPatients().filter(p => p.patientStatus === 'High Risk Pregnancy').map(p => ({ patient: p.name, age: p.age, contact: p.contact, address: p.address, referredBy: p.referredBy || '-', lastVisit: latestVisitDate(p.id), status: p.patientStatus })); }
  state.reports = { title, from, to, rows, summary, type, generatedAt: new Date().toISOString() };
  render();
  toast('Report generated.', 'success');
}
function latestVisitDate(patientId) { const charts = getPatientCharts(patientId); return charts.length ? formatDate(charts[0].createdAt || charts[0].updatedAt) : '-'; }
function renderReportResults(report) {
  return `<div id="recordReportPreview" class="report-preview"><h2>${esc(report.title)}</h2><p><b>Date Covered:</b> ${formatDate(report.from)} to ${formatDate(report.to)}</p><p><b>Total Records:</b> ${report.rows.length}</p>${report.summary && report.summary.length ? `<h3>Summary</h3><table class="table"><thead><tr><th>Name / Category</th><th>Total</th></tr></thead><tbody>${report.summary.map(r=>`<tr><td>${esc(r.name)}</td><td>${r.count}</td></tr>`).join('')}</tbody></table>` : ''}<h3>Detailed List</h3>${reportTable(report)}</div>`;
}
function reportTable(report) {
  if (!report.rows.length) return '<div class="empty-message">No records found for the selected date range.</div>';
  const keys = Object.keys(report.rows[0]);
  return `<div class="table-wrap"><table class="table"><thead><tr>${keys.map(k=>`<th>${esc(labelize(k))}</th>`).join('')}</tr></thead><tbody>${report.rows.map(row=>`<tr>${keys.map(k=>`<td>${esc(row[k] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
function labelize(key) { return String(key).replace(/([A-Z])/g,' $1').replace(/^./, c => c.toUpperCase()); }
function printRecordReport() {
  if (!state.reports) return;
  const s = getSettings();
  const html = `<div class="print-page">${printDocument({name:'Record Report', age:'', address:''}, 'report', {}) .replace('<div class="print-title">RECORD REPORT</div>', `<div class="print-title">${esc(state.reports.title)}</div>${renderReportResults(state.reports)}`)}</div>`;
  const w = window.open('', '_blank');
  w.document.write(`<!doctype html><html><head><title>${esc(state.reports.title)}</title><style>${getPrintFrameCss()} .report-preview .table{width:100%;border-collapse:collapse;font-size:8px}.report-preview .table th,.report-preview .table td{border:1px solid #111;padding:4px}.report-preview h2{display:none}.report-preview h3{font-size:10px;margin:8px 0 4px}.report-preview p{margin:3px 0}</style></head><body>${html}</body></html>`); w.document.close(); setTimeout(()=>w.print(),300);
}

function openSystemMenu() {
  openModal('Settings and Tools', `
    <div class="toolbar">
      <button type="button" class="btn btn-secondary" onclick="closeModal(); goView('settings')">Clinic server</button>
      <button type="button" class="btn btn-secondary" onclick="closeModal(); refreshClinicRecords()">Refresh clinic records</button>
      ${getSyncQueue().length ? '<button type="button" class="btn btn-danger" onclick="discardClinicChanges()">Discard pending changes</button>' : ''}
      <button type="button" class="btn btn-secondary" onclick="logout()">Sign out</button>
    </div>`);
}

function openPatientModal(id = '', initialVisit = false) {
  const p = id ? getPatients().find(x => x.id === id) : {};
  const pmh = p.pmh || [];
  const ob = p.obgyn || {};
  const obScore = p.obScore || {};
  const fh = p.familyHistory || {};
  const social = p.personalSocial || {};
  const familyConditions = ['Hypertension','Diabetes','Bronchial Asthma','Heart Disease','Thyroid Disease','Cancer'];
  document.getElementById('modalMount').innerHTML = `
    <div class="modal-backdrop"><div class="modal"><div class="modal-head"><h2>${initialVisit ? 'Record Initial Visit' : (id ? 'Edit Patient' : 'Record Patient')}</h2><button type="button" class="btn" onclick="closeModal()">×</button></div>
    <div class="modal-body">
      <div class="form-grid-4">${modalInput('Name','m_name',p.name)}${modalInput('Age','m_age',p.age,'number')}${modalSelect('Sex','m_sex',p.sex,['','Female','Male'])}${modalInput('Date','m_recordDate',p.recordDate || (p.createdAt ? new Date(p.createdAt).toISOString().slice(0,10) : new Date().toISOString().slice(0,10)),'date')}</div>
      <div class="form-grid-3">${modalInput('Civil Status','m_civilStatus',p.civilStatus)}${modalInput('Contact Number/s','m_contact',p.contact)}${modalSelect('Patient Status','m_patientStatus',p.patientStatus||'',PATIENT_STATUS_OPTIONS)}</div>
      <div class="form-grid">${referralInput(p.referredBy)}${modalInput('Address','m_address',p.address)}</div>
      <div class="form-grid-4">${modalInput('Weight','m_weight',p.weight)}${modalInput('BP','m_bp',p.bp)}${modalInput('BMI','m_bmi',p.bmi)}</div>
      ${modalTextArea('Chief Complaint','m_chiefComplaint',p.chiefComplaint)}${modalTextArea('History of Present Illness','m_hpi',p.hpi)}
      <h3 class="section-title">Past Medical History</h3><div class="check-grid">${['Hypertension','Diabetes','Bronchial Asthma','Heart Disease','Thyroid Disease','Allergy to food or drugs'].map(x=>`<label class="check-item"><input class="m_pmh" type="checkbox" value="${attr(x)}" ${pmh.includes(x)?'checked':''}> ${esc(x)}</label>`).join('')}</div>
      <div class="clinical-entry-stack">
        <fieldset class="clinical-entry-box obgyn-history-box"><legend>OB-GYN History</legend>
          <div class="obgyn-two-column">
            <div class="obgyn-column">
              <div class="entry-row"><label>Menarche</label><input id="m_ob_menarche" type="number" min="0" value="${attr(ob.menarche||'')}"><span>years old</span></div>
              <div class="entry-row"><label>Interval</label><div class="radio-group"><label class="radio-inline"><input type="radio" name="m_ob_interval" value="Regular" ${ob.interval==='Regular'?'checked':''}> Regular</label><label class="radio-inline"><input type="radio" name="m_ob_interval" value="Irregular" ${ob.interval==='Irregular'?'checked':''}> Irregular</label></div></div>
              <div class="entry-row"><label>Duration</label><input id="m_ob_duration" type="number" min="0" value="${attr(ob.duration||'')}"><span>days</span></div>
              <div class="entry-row"><label>Amount</label><input id="m_ob_amount" type="number" min="0" value="${attr(ob.amount||'')}"><span>pads/day</span></div>
              <div class="entry-row"><label>Dysmenorrhea</label><div class="radio-group"><label class="radio-inline"><input type="radio" name="m_ob_dysmenorrhea" value="+" ${ob.dysmenorrhea==='+'?'checked':''}> +</label><label class="radio-inline"><input type="radio" name="m_ob_dysmenorrhea" value="-" ${ob.dysmenorrhea==='-'?'checked':''}> -</label></div></div>
            </div>
            <div class="obgyn-column obgyn-column-right">
              ${modalInput('Coitarche','m_ob_coitarche',ob.coitarche)}
              <div class="field"><label>Family planning method</label><textarea id="m_ob_familyPlanning" name="m_ob_familyPlanning" rows="2">${esc(ob.familyPlanning||'')}</textarea></div>
              ${modalInput('LMP','m_ob_lmp',ob.lmp,'date')}
            </div>
          </div>
        </fieldset>
        <fieldset class="clinical-entry-box ob-score-box"><legend>OB SCORE</legend><div class="ob-score-row">${modalInput('G','m_ob_g',obScore.g,'number')}${modalInput('P','m_ob_p',obScore.p,'number')}${modalInput('FPAL','m_ob_fpal',obScore.fpal)}</div></fieldset>
        <div class="history-pair-grid">
          <fieldset class="clinical-entry-box family-history-box"><legend>FAMILY HISTORY</legend>${familyConditions.map(c=>{const item=fh[c]||{};return `<label class="check-item"><input class="m_family_condition" data-condition="${attr(c)}" type="checkbox" ${item.checked?'checked':''}> ${esc(c)}</label>`}).join('')}<div class="field family-shared-remarks"><label>Remarks</label><textarea id="m_family_remarks" rows="3">${esc(fh.remarks||Object.entries(fh).filter(([k,v])=>k!=='remarks'&&v&&v.remarks).map(([k,v])=>`${k}: ${v.remarks}`).join('; '))}</textarea></div></fieldset>
          <fieldset class="clinical-entry-box social-history-box"><legend>PERSONAL / SOCIAL HISTORY</legend><div class="social-history-fields">${modalInput('Occupation','m_occupation',p.occupation)}${modalInput("Partner's Occupation",'m_partnerOccupation',social.partnerOccupation)}${modalInput('Educational Attainment','m_educationalAttainment',social.educationalAttainment)}</div><div class="social-history-checks"><label class="check-item"><input id="m_social_smoker" type="checkbox" ${social.smoker?'checked':''}> Smoker</label><label class="check-item"><input id="m_social_alcohol" type="checkbox" ${social.alcohol?'checked':''}> Alcoholic beverage drinker</label><label class="check-item"><input id="m_social_drugs" type="checkbox" ${social.drugUser?'checked':''}> Drug user</label></div></fieldset>
        </div>
      </div>
      <div class="form-grid">${modalTextArea('Physical Examination','m_physicalExam',p.physicalExam)}${modalTextArea('Diagnosis','m_diagnosis',p.diagnosis)}</div>${modalTextArea('Plan / Advice / Follow-up','m_plan',p.plan)}
    </div><div class="modal-foot"><button type="button" class="btn" onclick="closeModal()">Cancel</button><button type="button" class="btn btn-primary" onclick="savePatient('${id}', ${initialVisit ? 'true' : 'false'})">${initialVisit ? 'Save Initial Visit' : 'Save Patient'}</button></div></div></div>`;
}

function modalInput(label, id, value = '', type = 'text') {
  return `<div class="field"><label>${esc(label)}</label><input id="${id}" name="${id}" type="${type}" value="${attr(value || '')}"></div>`;
}
function modalSelect(label, id, value = '', options = []) {
  return `<div class="field"><label>${esc(label)}</label><select id="${id}" name="${id}">${options.map(o => `<option value="${attr(o)}" ${o === value ? 'selected' : ''}>${esc(o || 'Select')}</option>`).join('')}</select></div>`;
}
function referralInput(value = '') {
  const referrals = getReferralDirectory();
  return `<div class="field"><label>Referred By</label><div class="inline-field-action"><input id="m_referredBy" name="m_referredBy" list="referralDirectoryList" value="${attr(value || '')}" placeholder="Search referral name"><button type="button" class="btn" onclick="addReferralNameFromModal()">+ Add Referral Name</button></div><datalist id="referralDirectoryList">${referrals.map(name => `<option value="${attr(name)}"></option>`).join('')}</datalist></div>`;
}
function modalTextArea(label, id, value = '') {
  return `<div class="field"><label>${esc(label)}</label><textarea id="${id}" name="${id}">${esc(value || '')}</textarea></div>`;
}
function closeModal() {
  document.body.classList.remove('print-preview-open');
  document.getElementById('modalMount').innerHTML = '';
  clinicResumeUpdates();
}

function checkedRadio(name) { const el=document.querySelector(`input[name="${name}"]:checked`); return el ? el.value : ''; }
function collectFamilyHistory() { const out={}; document.querySelectorAll('.m_family_condition').forEach(cb=>{out[cb.dataset.condition]={checked:cb.checked,remarks:''};}); out.remarks=val('m_family_remarks'); return out; }
function obgynSummary(p) { const o=p.obgyn||{}; const parts=[]; if(o.menarche)parts.push(`Menarche: ${o.menarche} years old`); if(o.interval)parts.push(`Interval: ${o.interval}`); if(o.duration)parts.push(`Duration: ${o.duration} days`); if(o.amount)parts.push(`Amount: ${o.amount} pads/day`); if(o.dysmenorrhea)parts.push(`Dysmenorrhea: ${o.dysmenorrhea}`); if(o.coitarche)parts.push(`Coitarche: ${o.coitarche}`); if(o.familyPlanning)parts.push(`Family planning: ${o.familyPlanning}`); if(o.lmp)parts.push(`LMP: ${formatDate(o.lmp)}`); return parts.join(' · ') || p.obgynHistory || ''; }
function familyHistorySummary(p) { const fh=p.familyHistory||{}; const parts=Object.entries(fh).filter(([k,v])=>k!=='remarks'&&v&&v.checked).map(([k])=>k); const remarks=fh.remarks||''; return [parts.join(', '),remarks?`Remarks: ${remarks}`:''].filter(Boolean).join(' · ') || p.familySocial || ''; }
function socialHistorySummary(p) { const s=p.personalSocial||{}; return [s.occupation ? `Occupation: ${s.occupation}` : (p.occupation ? `Occupation: ${p.occupation}` : ''), s.partnerOccupation ? `Partner's Occupation: ${s.partnerOccupation}` : '', s.educationalAttainment ? `Educational Attainment: ${s.educationalAttainment}` : '', s.smoker?'Smoker':'',s.alcohol?'Alcoholic beverage drinker':'',s.drugUser?'Drug user':''].filter(Boolean).join(', '); }

function savePatient(id = '', initialVisit = false) {
  const patients = getPatients();
  const nowIso = new Date().toISOString();
  const existingPatient = id ? patients.find(p => p.id === id) : null;
  const patient = {
    id: id || createId('PAT'),
    createdAt: existingPatient && existingPatient.createdAt ? existingPatient.createdAt : new Date().toISOString(),
    recordDate: val('m_recordDate') || (existingPatient && existingPatient.recordDate) || localDateKey(nowIso),
    name: val('m_name'),
    age: val('m_age'),
    sex: val('m_sex'),
    civilStatus: val('m_civilStatus'),
    contact: val('m_contact'),
    patientStatus: normalizePatientStatus(val('m_patientStatus')),
    referredBy: val('m_referredBy'),
    address: val('m_address'),
    weight: val('m_weight'),
    bp: val('m_bp'),
    bmi: val('m_bmi'),
    occupation: val('m_occupation'),
    chiefComplaint: val('m_chiefComplaint'),
    hpi: val('m_hpi'),
    pmh: Array.from(document.querySelectorAll('.m_pmh:checked')).map(x => x.value),
    obgyn: { menarche:val('m_ob_menarche'), interval:checkedRadio('m_ob_interval'), duration:val('m_ob_duration'), amount:val('m_ob_amount'), dysmenorrhea:checkedRadio('m_ob_dysmenorrhea'), coitarche:val('m_ob_coitarche'), familyPlanning:val('m_ob_familyPlanning'), lmp:val('m_ob_lmp') },
    obScore: { g:val('m_ob_g'), p:val('m_ob_p'), fpal:val('m_ob_fpal') },
    familyHistory: collectFamilyHistory(),
    personalSocial: { occupation:val('m_occupation'), smoker:document.getElementById('m_social_smoker').checked, alcohol:document.getElementById('m_social_alcohol').checked, drugUser:document.getElementById('m_social_drugs').checked, partnerOccupation:val('m_partnerOccupation'), educationalAttainment:val('m_educationalAttainment') },
    obgynHistory: existingPatient ? (existingPatient.obgynHistory || '') : '',
    familySocial: existingPatient ? (existingPatient.familySocial || '') : '',
    physicalExam: val('m_physicalExam'),
    diagnosis: val('m_diagnosis'),
    plan: val('m_plan'),
    updatedAt: new Date().toISOString(),
    syncStatus: 'pending'
  };

  patient.obgynHistory = obgynSummary(patient);
  patient.familySocial = [familyHistorySummary(patient), socialHistorySummary(patient)].filter(Boolean).join(' · ');

  if (!patient.name) return alert('Patient name is required.');

  const idx = patients.findIndex(p => p.id === patient.id);
  if (idx >= 0) patients[idx] = patient; else patients.unshift(patient);
  if (patient.referredBy) { const refs = getReferralDirectory(); if (!refs.some(x => x.toLowerCase() === patient.referredBy.toLowerCase())) { refs.push(patient.referredBy); saveReferralDirectory(refs); } }
  savePatients(patients);

  addToSyncQueue({ type: 'patient', action: 'save', data: patient });

  if (initialVisit || !getInitialVisitContext(patient.id)) {
    const visitDate = patient.recordDate || localDateKey(nowIso);
    const chartRows = getCharts();
    const existingInitialIndex = chartRows.findIndex(c => c.patientId === patient.id && (c.type === 'initialVisit' || c.documentType === 'initialVisit'));
    const initialChart = {
      id: existingInitialIndex >= 0 ? chartRows[existingInitialIndex].id : createId('VISIT'),
      patientId: patient.id, patientName: patient.name, type: 'initialVisit', documentType: 'initialVisit',
      title: `Initial Visit - ${formatDate(visitDate)} - ${patient.name}`,
      data: { patientSnapshot: JSON.parse(JSON.stringify(patient)), visitId: `INITIAL-${patient.id}-${visitDate}`, visitType: 'initial', visitDate },
      visitId: `INITIAL-${patient.id}-${visitDate}`, visitType: 'initial', visitDate, followUpId: '',
      createdAt: existingInitialIndex >= 0 ? (chartRows[existingInitialIndex].createdAt || nowIso) : nowIso,
      updatedAt: nowIso, syncStatus: 'pending', presetId:'', presetName:'', presetVersion:1, manuallyModified:false,
      reviewedBy: getSettings().doctorName, reviewedAt: nowIso
    };
    if(existingInitialIndex >= 0) chartRows[existingInitialIndex]=initialChart; else chartRows.unshift(initialChart);
    saveCharts(chartRows);
    addToSyncQueue({ type:'chart', action:'save', data:initialChart });
  }

  state.activePatientId = patient.id;
  state.view = 'patientDetail';
  closeModal();
  state.recordingInitialVisit = false;
  render();
  
  if (patient.patientStatus === 'High Risk Pregnancy') toast(`${patient.name} is marked as High Risk Pregnancy.`, 'warning');
}

async function deletePatient(id) {
  const patient = getPatients().find(p => p.id === id);
  if (!patient) return toast('This patient is no longer available. Refresh the patient list.', 'warning');
  if (!isAdministrator()) return toast('Only the doctor or administrator can delete a patient. Please sign in with that account.', 'warning');
  document.getElementById('modalMount').innerHTML = `<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true" aria-labelledby="delete-patient-title"><div class="modal-head"><h2 id="delete-patient-title">Delete Patient</h2></div><div class="modal-body"><p>Delete ${esc(patient.name)} and all related clinic records? This cannot be undone from the patient list.</p></div><div class="modal-foot"><button type="button" class="btn" onclick="closeModal()">Cancel</button><button type="button" id="confirm-patient-delete" class="btn btn-danger">Delete Patient</button></div></div></div>`;
  document.getElementById('confirm-patient-delete').onclick = () => confirmDeletePatient(id);
}

async function confirmDeletePatient(id) {
  if (!isAdministrator()) return toast('Only the doctor or administrator can delete a patient.', 'warning');
  const patient = getPatients().find(p => p.id === id);
  if (!patient) return;
  const button = document.getElementById('confirm-patient-delete');
  if (button?.disabled) return;
  if (button) { button.disabled = true; button.textContent = 'Deleting…'; }
  try {
    if (clinicConflict) throw new Error('Resolve the pending record conflict before deleting this patient.');
    if (!clinicQueue.some(record => record.type === 'patient_delete' && record.data?.id === id)) {
      addToSyncQueue({ type: 'patient_delete', action: 'delete', data: { id, name: patient.name } });
    }
    await clinicFlush();
    if (clinicQueue.some(record => record.type === 'patient_delete' && record.data?.id === id)) {
      throw new Error('The deletion has not been saved. Keep this page open and retry.');
    }
    savePatients(getPatients().filter(p => p.id !== id));
    saveCharts(getCharts().filter(c => c.patientId !== id));
    saveAppointments(getAppointments().filter(a => a.patientId !== id));
    closeModal();
    state.activePatientId = '';
    state.view = 'patients';
    render();
    toast('Patient and related clinic records deleted.', 'success');
  } catch (error) {
    clinicShowError(error);
    if (button) { button.disabled = false; button.textContent = 'Retry deletion'; }
  }
}

function openPrintPreview() {
  const p = activePatient();
  if (!p) return;
  if (['lab','rx','fertility','medschedule'].includes(state.activeTemplate)) {
    state.formData.reviewedBy=getSettings().doctorName;
    state.formData.reviewedAt=new Date().toISOString();
  }
  directPrintClinicalDocument(p, state.activeTemplate, state.formData);
}

function directPrintClinicalDocument(patient, type, data) {
  const printWindow = window.open('', '_blank', 'width=760,height=920,noopener=no');
  if (!printWindow) {
    alert('The browser blocked the print window. Please allow pop-ups for this portal and try again.');
    return;
  }
  const logoUrl = new URL('assets/logo.png', document.baseURI).href;
  const reportHtml = printDocument(patient, type, data)
    .replaceAll('assets/logo.png', logoUrl);
  printWindow.document.open();
  printWindow.document.write(`<!doctype html>
  <html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${esc(templateTitle(type))} - ${esc(patient.name || 'Clinical Report')}</title>
  <style>${getPrintFrameCss()}</style></head><body>${reportHtml}
  <script>(async function(){try{if(document.fonts&&document.fonts.ready)await document.fonts.ready;await Promise.all(Array.from(document.images).map(function(img){if(img.complete)return Promise.resolve();return new Promise(function(resolve){img.onload=resolve;img.onerror=resolve;});}));}catch(e){}setTimeout(function(){window.focus();window.print();},120);})();<\/script>
  </body></html>`);
  printWindow.document.close();
  printWindow.addEventListener('afterprint', function(){ setTimeout(function(){ try{printWindow.close();}catch(e){} }, 150); });
}

function printFinalReport() {
  const printArea = document.querySelector('.print-page');
  if (!printArea) {
    alert('Printable report not found. Please reopen Print Preview.');
    return;
  }

  const printWindow = window.open('', '_blank', 'width=760,height=920,noopener=no');
  if (!printWindow) {
    alert('The browser blocked the print window. Allow pop-ups for this site, then click Print Now again.');
    return;
  }

  const logoUrl = new URL('assets/logo.png', document.baseURI).href;
  const reportHtml = printArea.outerHTML.replaceAll('assets/logo.png', logoUrl);

  printWindow.document.open();
  printWindow.document.write(`<!doctype html>
  <html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${templateTitle(state.activeTemplate)} - ${activePatient() ? activePatient().name : 'Clinical Report'}</title>
    <style>${getPrintFrameCss()}</style>
  </head>
  <body>
    ${reportHtml}
    <script>
      (async function () {
        try {
          if (document.fonts && document.fonts.ready) await document.fonts.ready;
          await Promise.all(Array.from(document.images).map(function (img) {
            if (img.complete) return Promise.resolve();
            return new Promise(function (resolve) {
              img.addEventListener('load', resolve, { once: true });
              img.addEventListener('error', resolve, { once: true });
            });
          }));
        } catch (e) {}
        setTimeout(function () {
          window.focus();
          window.print();
        }, 500);
      })();
    <\/script>
  </body>
  </html>`);
  printWindow.document.close();

  printWindow.addEventListener('afterprint', function () {
    setTimeout(function () {
      try { printWindow.close(); } catch (e) {}
    }, 500);
  }, { once: true });
}
function getPrintFrameCss(){ return `
.signature{position:relative;max-width:100%;break-inside:avoid;page-break-inside:avoid}.signature.signature-with-esign{margin-top:16px;padding-top:72px}.signature-image{position:absolute!important;left:50%;top:0;width:225px;height:119px;object-fit:contain;transform:translateX(-50%);z-index:2;pointer-events:none}

.radiology-print-section{font-size:12pt;line-height:1.35;}
.radiology-print-checklist{margin-top:8px;}
.radiology-print-checklist>div{margin:4px 0;}
.radiology-print-others{margin-top:10px;}
@page{size:5.5in 8.5in;margin:.24in}*{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff;color:#000;font-family:Arial,sans-serif;font-size:9pt}.print-page{width:100%;min-height:0;margin:0;padding:0;border:0;position:relative;isolation:isolate}.print-page>*:not(.print-watermark){position:relative;z-index:1}.print-watermark{position:absolute;z-index:0;left:50%;top:185px;transform:translateX(-50%);width:310px;height:310px;object-fit:contain;opacity:.075;pointer-events:none;user-select:none}.print-header{border-bottom:2px solid #111;padding-bottom:8px;margin-bottom:8px}.print-doctor-block{text-align:center;line-height:1.02;margin:0 0 9px;overflow:visible}.print-doctor{font-family:"Arial Narrow",Arial,sans-serif;font-size:20pt;font-weight:900;letter-spacing:-.45pt;white-space:nowrap;color:#000;margin:0;line-height:.98;width:100%;text-align:center}.print-qualification,.print-services{font-size:14pt;font-weight:400;margin:0;padding:0;line-height:1.02;white-space:nowrap}.print-header-grid{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(0,.85fr);gap:18px;align-items:start}.print-clinic,.print-affiliations{font-size:9pt;line-height:1.08;white-space:normal;overflow-wrap:anywhere}.print-clinic b,.print-affiliations b{font-size:10pt;font-weight:700;font-style:normal}.print-clinic-name{font-weight:700;font-style:normal}.print-clinic-schedule{font-weight:400;font-style:italic}.print-affiliations .print-header-row{font-weight:400;font-style:normal}.print-affiliations{justify-self:end;width:max-content;max-width:100%;text-align:left}.print-header-row{margin:0;padding:0}.print-center,.print-logo{display:none!important}.print-title{text-align:center;font-size:14px;font-weight:bold;text-transform:uppercase;margin:10px 0}.print-patient-grid{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(0,1fr) minmax(0,.55fr);gap:10px;align-items:end}.print-patient-field{display:flex;align-items:flex-end;gap:5px;white-space:nowrap}.print-address-row{display:flex;align-items:flex-end;gap:5px;margin-top:5px}.print-line{border-bottom:1px solid #111;display:inline-block;min-width:64px;flex:1;padding:0 3px}.print-section{margin:7px 0;line-height:1.35;font-size:12pt}.print-spacer-3{height:3.9em}.print-spacer-4{height:5.2em}.preserve-lines{white-space:pre-wrap;overflow-wrap:anywhere}.print-table{width:100%;border-collapse:collapse;font-size:12pt}.print-table th,.print-table td{border:1px solid #111;padding:6px;vertical-align:top;font-size:12pt;line-height:1.25}.signature{width:295px;margin-left:auto;margin-right:4px;margin-top:50px;text-align:center;font-size:10pt;line-height:1.15}.signature-line{border-top:1px solid #111;padding-top:4px;font-size:11pt;font-weight:700;letter-spacing:-.15pt;white-space:nowrap}.cycle-print-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:3px}.cycle-print-cell{border:1px solid #111;min-height:38px;padding:4px;font-size:12pt;line-height:1.2}.print-legend{margin-top:8px;border:1px solid #111;padding:6px;font-size:12pt;line-height:1.25;display:grid;gap:4px}.followup-print-vitals{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:5px 0 7px}.followup-print-vitals>div{border-bottom:1px solid #111;padding-bottom:2px}.followup-print-notes{border:1px solid #111;min-height:120px;padding:7px;margin:4px 0 8px;line-height:1.35}.admitting-gap{margin-top:1em}.followup-print-notes ul,.followup-print-notes ol{margin:4px 0 4px 18px;padding:0}.rx-print-table{table-layout:fixed;font-size:10.5pt}.rx-print-table th{font-size:10.5pt;text-align:center;padding:7px 6px}.rx-print-table td{font-size:10.5pt;line-height:1.3;padding:10px 8px;min-height:58px}.rx-print-medication{width:35%;font-weight:700}.rx-print-medication small{display:block;font-size:9.5pt;font-weight:400;margin-top:3px}.rx-print-qty{width:10%;text-align:center}.rx-print-directions{width:40%}.rx-print-time{width:15%;text-align:center;font-weight:700;vertical-align:middle}.rx-print-time-line{display:block;white-space:nowrap;line-height:1.45;margin:1px 0}button,input,textarea,select,.no-print{display:none!important}`; }

window.addEventListener('afterprint', function () {
  // Keep the preview open after printing, but guarantee that only the final report is printable.
  document.body.classList.add('print-preview-open');
});

function cleanPrintCredential(value, settings) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const username = String(settings && settings.username || '').trim().toLowerCase();
  const lower = raw.toLowerCase();
  if (lower === 'admin' || (username && lower === username) || lower === 'clinic2026') return '';
  return raw;
}

function printDocumentDate(type, data) {
  const d = data || {};
  const candidate = d.visitDate || d.checkupDate || d.requestDate || d.prescriptionDate || d.date || d.createdAt || d.updatedAt || '';
  return candidate ? formatDate(candidate) : formatDate(new Date().toISOString());
}

function printDocument(p, type, data) {
  const s = getSettings();
  return `
    <div class="print-page">
      <img class="print-watermark" src="assets/logo.png" alt="">
      <div class="print-header">
        <div class="print-doctor-block">
          <div class="print-doctor">${esc(s.doctorName)}</div>
          <div class="print-qualification">${esc(s.qualification)}</div>
          <div class="print-services">${esc(s.services)}</div>
        </div>
        <div class="print-header-grid">
          <div class="print-clinic">
            <div class="print-header-row"><b>Clinic:</b></div>
            ${clinicPrintRows(s)}
          </div>
          <div class="print-affiliations">
            <div class="print-header-row"><b>Affiliations:</b></div>
            ${affiliationPrintRows(s.affiliations)}
          </div>
        </div>
      </div>
      <div class="print-section print-patient-details">
        <div class="print-patient-grid">
          <div class="print-patient-field"><b>Patient:</b><span class="print-line">${esc(p.name)}</span></div>
          <div class="print-patient-field"><b>Date:</b><span class="print-line">${esc(printDocumentDate(type, data))}</span></div>
          <div class="print-patient-field"><b>Age:</b><span class="print-line">${esc(p.age)}</span></div>
        </div>
        <div class="print-address-row"><b>Address:</b><span class="print-line">${esc(p.address)}</span></div>
      </div>
      ${type === 'rx' ? '' : `<div class="print-title">${esc(templateTitle(type))}</div>`}
      ${printBody(type, normalizeFormData(type, data), p)}
      <div class="signature${type === 'certificate' ? '' : ' signature-with-esign'}">
        ${type === 'certificate' ? '' : '<img class="signature-image" src="assets/doctor-signature.png" alt="Doctor signature">'}
        <div class="signature-line">${esc(s.doctorName)}</div>
        <div>License No.: ${esc(s.licenseNo)}</div>
        <div>PTR No.: ${esc(cleanPrintCredential(s.ptrNo, s) || "__________")}</div>
        <div>S2 No.: ${esc(cleanPrintCredential(s.s2No, s) || "__________")}</div>
      </div>
    </div>`;
}

function clinicPrintRows(settings) {
  return [settings.clinic1, settings.clinic2, settings.clinic3].filter(Boolean).map(value => {
    const parts = String(value).split('|');
    const clinic = (parts.shift() || '').trim();
    const schedule = parts.join('|').trim();
    return `<div class="print-header-row print-clinic-name">${esc(clinic)}</div>${schedule ? `<div class="print-header-row print-clinic-schedule">| ${esc(schedule)}</div>` : ''}`;
  }).join('');
}

function affiliationPrintRows(value) {
  return String(value || '').split(';').map(item => item.trim()).filter(Boolean).map(item => `<div class="print-header-row">${esc(item)}</div>`).join('');
}

function normalizeFormData(type, rawData) {
  const data = Object.assign({}, rawData || {});
  if (type === 'ultrasound' && !data.diagnosis && data.reason) data.diagnosis = data.reason;
  if (type === 'pap' && !data.ageAtMenopause && data.menopausal) data.ageAtMenopause = data.menopausal;
  if (type === 'initialVisit') {
    if (data.patientSnapshot) {
      const snap = data.patientSnapshot;
      data.visitDate = data.visitDate || data.createdAt || new Date().toISOString();
      data.patientSnapshot = snap;
    }
  }
  if (type === 'followup') {
    if (data.bp == null) data.bp = '';
    if (data.weight == null) data.weight = '';
  }
  return data;
}

function escMultiline(value) {
  return esc(value || '').replace(/\r?\n/g, '<br>');
}

function cleanRxPrintDosage(value){ let s=String(value||'').trim(); if(!s)return ''; s=s.replace(/\b(tablet|tablets|capsule|capsules|oral|injectable|injection|syrup|vial|ampule|ampoule|cream|ointment|suppository|vaginal|intramuscular|intravenous|subcutaneous)\b/ig,'').replace(/\s{2,}/g,' ').replace(/^[,;\- ]+|[,;\- ]+$/g,'').trim(); return s; }


function admittingOrdersEditorHtml() {
  const existing = String(
    (state.formData && state.formData.admittingOrders) ||
    (state.formData && state.formData.ordersInstructions) ||
    ''
  ).trim();
  if (existing) return existing;
  return '<p><b>Diet Instructions</b></p><p><b>Venoclysis</b></p><p><b>Medication</b></p><p><b>Special Orders</b></p>';
}

function updateAdmittingOrdersFromEditor(html) {
  state.formData = state.formData || {};
  state.formData.admittingOrders = html;
  state.formData.ordersInstructions = html;
}

function execAdmitCmd(cmd, value=null) {
  const editor=document.getElementById('admittingOrdersEditor');
  if(editor) editor.focus();
  document.execCommand(cmd,false,value);
  if(editor) updateAdmittingOrdersFromEditor(editor.innerHTML);
}

function clearAdmitEditor() {
  const editor=document.getElementById('admittingOrdersEditor');
  if(!editor) return;
  editor.innerHTML='<p><b>Diet Instructions</b></p><p><b>Venoclysis</b></p><p><b>Medication</b></p><p><b>Special Orders</b></p>';
  updateAdmittingOrdersFromEditor(editor.innerHTML);
}

function printBody(type, data, p) {
  if (type === 'report') return '';
  if (type === 'initialVisit') {
    const snap = data && data.patientSnapshot ? data.patientSnapshot : (p || {});
    const score = snap.obScore || {};
    const family = snap.familyHistory || {};
    const social = snap.personalSocialHistory || snap.socialHistory || {};
    const familyText = Array.isArray(family.selected)
      ? family.selected.map(v => {
          const item = typeof v === 'string' ? v : (v.label || v.name || '');
          const rem = typeof v === 'object' ? String(v.remarks || '').trim() : '';
          return item + (rem ? ` — ${rem}` : '');
        }).filter(Boolean).join(' · ')
      : String(snap.familyHistoryText || snap.familyHistory || '');
    const socialText = [
      snap.occupation ? `Occupation: ${snap.occupation}` : '',
      snap.partnerOccupation ? `Partner's Occupation: ${snap.partnerOccupation}` : '',
      snap.educationalAttainment ? `Educational Attainment: ${snap.educationalAttainment}` : '',
      snap.smoker ? 'Smoker' : '',
      snap.alcoholicBeverageDrinker ? 'Alcoholic beverage drinker' : '',
      snap.drugUser ? 'Drug user' : ''
    ].filter(Boolean).join(' · ');
    const obgynText = [
      snap.menarche ? `Menarche: ${snap.menarche}` : '',
      snap.interval ? `Interval: ${snap.interval}` : '',
      snap.duration ? `Duration: ${snap.duration}` : '',
      snap.amount ? `Amount: ${snap.amount}` : '',
      snap.dysmenorrhea ? `Dysmenorrhea: ${snap.dysmenorrhea}` : '',
      snap.coitarche ? `Coitarche: ${snap.coitarche}` : '',
      snap.familyPlanningMethod ? `Family Planning Method: ${snap.familyPlanningMethod}` : '',
      snap.lmp ? `LMP: ${formatDate(snap.lmp)}` : ''
    ].filter(Boolean).join(' · ');
    const obScoreText = [
      score.g !== undefined && score.g !== '' ? `G${score.g}` : '',
      score.p !== undefined && score.p !== '' ? `P${score.p}` : '',
      score.fpal ? `FPAL ${score.fpal}` : ''
    ].filter(Boolean).join(' ');
    const rows = [
      ['Weight', snap.weight],
      ['BP', snap.bp],
      ['BMI', snap.bmi],
      ['Occupation', snap.occupation],
      ['Chief Complaint', snap.chiefComplaint],
      ['History of Present Illness', snap.hpi],
      ['Past Medical History', Array.isArray(snap.pmh) ? snap.pmh.join(', ') : snap.pmh],
      ['OB-GYN History', obgynText],
      ['OB Score', obScoreText],
      ['Family History', familyText],
      ['Personal / Social History', socialText],
      ['Physical Examination', snap.physicalExam || snap.exam],
      ['Diagnosis', snap.diagnosis],
      ['Plan / Advice / Follow-up', snap.plan || snap.followUpPlan]
    ].filter(row => String(row[1] == null ? '' : row[1]).trim() !== '');
    return `<div class="print-section initial-visit-record">
      <div class="initial-visit-title">INITIAL VISIT</div>
      <table class="initial-visit-summary-table">
        <tbody>${rows.map(row => `<tr><th>${esc(row[0])}</th><td class="preserve-lines">${escMultiline(String(row[1]))}</td></tr>`).join('')}</tbody>
      </table>
    </div>`;
  }
  if (type === 'followup') {
    const attached = data.attachedRecords || [];
    return `<div class="print-section"><div><b>Reason for Visit:</b> ${esc(data.reason || '')}</div><div class="followup-print-vitals"><div><b>BP:</b> ${esc(data.bp || '')}</div><div><b>Weight:</b> ${esc(data.weight || '')}</div></div><div><b>Follow-up Notes:</b></div><div class="followup-print-notes">${sanitizeRichText(data.notesHtml || '')}</div><div><b>Plan / Recommendation:</b></div><div class="preserve-lines">${escMultiline(data.plan || '')}</div><div><b>Next Follow-up:</b> ${formatDate(data.nextFollowUp)}</div>${attached.length ? `<div class="print-section"><b>Attached Records for this Visit:</b><ul>${attached.map(item => `<li>${esc(getChartDocumentType(item))} — ${esc(getChartTitle(item))}</li>`).join('')}</ul></div>` : ''}</div>`;
  }
  if (type === 'lab') {
    const checkupDate = data.checkupDate ? formatDate(data.checkupDate) : '';
    return `${checkupDate ? `<div class="print-section lab-checkup-date-print"><b>Date:</b> ${esc(checkupDate)}</div>` : ''}` + Object.keys(LAB_GROUPS).map(group => {
      const selected = data['checks_' + group] || [];
      if (!selected.length) return '';
      return `<div class="print-section"><b>${esc(group)}</b><div class="lab-print-category-grid">${selected.map(item => `<div>☑ ${esc(item)}</div>`).join('')}</div></div>`;
    }).join('');
  }
  if (type === 'ultrasound') return `<div class="print-section">${data.requestDate ? `<div><b>Date:</b> ${esc(formatDate(data.requestDate))}</div>` : ''}<div><b>Scan Type/s:</b> ${listChecks(data.scanTypes, true)}</div><div><b>For:</b> ${esc(data.forText || '')}</div><div class="print-spacer-3"></div><div><b>Chief Complaint:</b> ${esc(data.chiefComplaint || '')}</div><div><b>LMP:</b> ${formatDate(data.lmp)}</div><div><b>Diagnosis:</b> ${esc(data.diagnosis || '')}</div><div class="print-spacer-4"></div></div>`;
  if (type === 'radiology') {
    const requestDate = data.requestDate ? formatDate(data.requestDate) : '';
    const selected = Array.isArray(data.checks_RadiologyCardiology) ? data.checks_RadiologyCardiology : [];
    const others = String(data.others || '').trim();
    const selectedHtml = selected.length
      ? `<div class="radiology-print-checklist">${selected.map(item => `<div>☑ ${esc(item)}</div>`).join('')}</div>`
      : '';
    const othersHtml = others
      ? `<div class="radiology-print-others preserve-lines">${escMultiline(others)}</div>`
      : '';
    return `<div class="print-section radiology-print-section">
      ${requestDate ? `<div><b>Date:</b> ${esc(requestDate)}</div>` : ''}
      <div style="margin-top:8px"><b>REQUEST FOR</b></div>
      ${selectedHtml}
      ${othersHtml}
    </div>`;
  }
  if (type === 'rx') return `<div style="font-size:46px;font-family:serif;line-height:1;margin:2px 0 6px;">Rx</div><table class="print-table rx-print-table"><colgroup><col style="width:35%"><col style="width:10%"><col style="width:40%"><col style="width:15%"></colgroup><thead><tr><th>MEDICATION</th><th>QTY</th><th>DIRECTIONS</th><th>TIME</th></tr></thead><tbody>${(data.drugs || []).map(r => `<tr><td class="rx-print-medication">${esc(r.medication)}${cleanRxPrintDosage(r.dosage) ? `<small>${esc(cleanRxPrintDosage(r.dosage))}</small>` : ''}</td><td class="rx-print-qty">${esc(r.qty)}</td><td class="rx-print-directions">${esc(r.sig)}</td><td class="rx-print-time">${parseRxTimes(r.times||r.time).map(t=>`<div class="rx-print-time-line">${esc(t)}</div>`).join('')}</td></tr>`).join('')}</tbody></table><p><b>Next appointment:</b> ${formatDate(data.nextAppointment)}</p>`;
  if (type === 'referral') return `<div class="print-section"><p><b>To:</b> ${esc(data.physician || '____________')}</p><p class="preserve-lines">${escMultiline(data.context || 'Respectfully referring this patient for further evaluation and management.')}</p><p><b>Diagnosis:</b> ${esc(data.diagnosis || '')}</p><div style="height:3em;"></div><p class="preserve-lines">${escMultiline(data.remarks || 'Thank you very much.')}</p></div>`;
  if (type === 'pap') return `<div class="print-section"><div><b>OB Score:</b> ${esc(data.obScore || '')}</div><div><b>Menarche:</b> ${esc(data.menarche || '')}</div><div><b>Cycle:</b> ${esc(data.cycle || '')}</div><div><b>Flow:</b> ${esc(data.flow || '')}</div><div><b>LMP:</b> ${formatDate(data.lmp)}</div><div><b>Age at Menopause:</b> ${esc(data.ageAtMenopause || '')}</div><div><b>Abnormality:</b> <span class="preserve-lines">${escMultiline(data.abnormality || '')}</span></div><div class="print-spacer-4"></div><div><b>Clinical Diagnosis:</b> <span class="preserve-lines">${escMultiline(data.diagnosis || '')}</span></div></div>`;
  if (type === 'certificate') return `<div class="print-section"><p>To Whom It May Concern,</p><p>This is to certify that <b>${esc(p.name)}</b>, ${esc(p.age)} years old, residing at ${esc(p.address)}, has consulted this clinic.</p><p><b>Reason:</b> ${esc(data.reason || '')}</p><p><b>Physical Examination:</b> ${esc(data.exam || '')}</p><p><b>Impression:</b> ${esc(data.impression || '')}</p><p><b>Recommendation/s:</b> ${esc(data.recommendation || '')}</p><p><i>This document is issued upon request and cannot be used for medico-legal purposes unless validated by the physician.</i></p></div>`;
  if (type === 'admitting') {
    const ordersHtml = String(data.admittingOrders || data.ordersInstructions || '').trim();
    const admittingDate = data.admittingDate || data.date || data.createdAt || '';
    return `<div class="print-section admitting-print">
      ${admittingDate ? `<div class="admitting-date"><b>Date:</b> ${esc(formatDate(admittingDate))}</div>` : ''}
      ${data.diagnosis ? `<div class="admitting-diagnosis"><b>Diagnosis:</b> ${escMultiline(String(data.diagnosis))}</div>` : ''}
      <div class="admitting-orders-print preserve-html">${ordersHtml || ''}</div>
    </div>`;
  }
  if (type === 'fertility') return fertilityPrint(data);
  if (type === 'medschedule') return `<table class="print-table"><thead><tr><th>Medication</th><th>Qty</th><th>Directions</th><th>Exact Time/s</th><th>AM</th><th>Noon</th><th>PM</th><th>Bedtime</th></tr></thead><tbody>${(data.schedule || []).map(r => `<tr><td>${esc(r.med)}</td><td>${esc(r.qty)}</td><td>${esc(r.directions)}</td><td>${esc(r.times||'')}</td><td>${r.am ? '✓' : ''}</td><td>${r.noon ? '✓' : ''}</td><td>${r.pm ? '✓' : ''}</td><td>${r.bed ? '✓' : ''}</td></tr>`).join('')}</tbody></table><p><b>Next appointment:</b> ${formatDate(data.nextAppointment)}</p>`;
  if (type === 'bag') return `<table class="print-table"><thead><tr><th>For Baby</th><th>For Mother</th></tr></thead><tbody><tr><td>${listBullets(data.babyItems)}</td><td>${listBullets(data.motherItems)}</td></tr></tbody></table>`;
  return '';
}

function fertilityPrint(data) {
  const marks=data.cycleMarks||{}; let cells='';
  for(let d=1;d<=28;d++) cells+=`<div class="cycle-print-cell"><b>Day ${d}</b><br>${(marks[d]||[]).map(markerIcon).join(' ')}</div>`;
  return `<div class="cycle-print-grid">${cells}</div><div class="print-legend"><div>🩸 <b>Menstrual Bleeding Phase:</b> Focus on rest, hydration, and cellular nutrition.</div><div>❤️ <b>High Conception Potential Window:</b> Peak fertile days around ovulation to achieve pregnancy.</div><div>💊 <b>Hormone Support Phase:</b> Supplementary progesterone or Duphaston therapy as prescribed.</div></div><p>${esc(data.notes||'')}</p>`;
}

function listChecks(arr, hideEmpty = false) { return arr && arr.length ? arr.map(x => '☑ ' + esc(x)).join(' &nbsp; ') : (hideEmpty ? '' : '____________________________'); }
function listBullets(arr) { return arr && arr.length ? arr.map(x => '○ ' + esc(x)).join('<br>') : '____________________________'; }

function gestationCalc(lmp) {
  if (!lmp) return { edc: '', aog: '' };
  const start = new Date(lmp + 'T00:00:00');
  const now = new Date();
  const edc = new Date(start);
  edc.setDate(edc.getDate() + 280);
  const diff = Math.max(0, Math.floor((now - start) / 86400000));
  return { edc: edc.toISOString().slice(0, 10), aog: Math.floor(diff / 7) + 'w ' + (diff % 7) + 'd' };
}

function repairLocalChartRecords() {
  const charts = getCharts();
  let changed = false;
  const repaired = charts.map(original => {
    const normalized = normalizeChartRecordForDisplay(original);
    if (JSON.stringify(normalized) !== JSON.stringify(original)) changed = true;
    return normalized;
  });
  if (changed) saveCharts(repaired);
}

function syncBadge(status) {
  if (status === 'synced') return '<span class="status-ok">Synced</span>';
  return '<span class="status-pending">Pending</span>';
}

function formatDate(v) {
  if (!v) return '';
  const d = new Date(v);
  if (isNaN(d)) return v;
  return d.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: '2-digit' });
}

function val(id) { const el = document.getElementById(id); return el ? el.value.trim() : ''; }
function esc(value) { return String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;'); }
function attr(value) { return esc(value); }

render();
restoreClinicSession();
