const DB_KEYS = {
  session: 'obgyne_session_v3',
  settings: 'obgyne_settings_v3',
  patients: 'obgyne_patients_v3',
  charts: 'obgyne_charts_v3',
  appointments: 'obgyne_appointments_v1'
};

const DEFAULT_SETTINGS = {
  doctorName: 'RUPHIL MAY A. DUEÑAS, MD, FPOGS',
  doctorTitle: 'Obstetrician-Gynecologist',
  qualification: 'Fellow, Philippine Obstetrical and Gynecological Society',
  services: 'Prenatal Check up, Gyne Check up, Vaccination, Papsmear',
  clinic1: 'MEDICUS DIAGNOSTIC CENTER, Rizal St. | Mon, Tue, Thu, Fri 9:00AM-12:00NN',
  clinic2: 'EHEADZ HEALTHLINK La Hacienda Bldg. | Wed and Sat 9:00AM-12:00NN',
  clinic3: 'ST. ANTHONY HOSPITAL OPD CLUSTER 1 | Thu by appointment',
  affiliations: 'Capiz Doctors Hospital; Capiz Emmanuel Hospital; St. Anthony Hospital',
  licenseNo: '0104969',
  ptrNo: '__________',
  s2No: '__________'
};

const clinicMemory = new Map();

function readLocal(key, fallback) {
  return structuredClone(clinicMemory.has(key) ? clinicMemory.get(key) : fallback);
}

function writeLocal(key, value) {
  clinicMemory.set(key, structuredClone(value));
}

function getSettings() {
  return Object.assign({}, DEFAULT_SETTINGS, readLocal(DB_KEYS.settings, {}));
}

function saveSettings(settings) {
  writeLocal(DB_KEYS.settings, Object.assign({}, getSettings(), settings));
}

function getPatients() {
  return readLocal(DB_KEYS.patients, []);
}

function savePatients(patients) {
  writeLocal(DB_KEYS.patients, patients);
}

function getCharts() {
  return readLocal(DB_KEYS.charts, []);
}

function saveCharts(charts) {
  writeLocal(DB_KEYS.charts, charts);
}

function getAppointments() {
  return readLocal(DB_KEYS.appointments, []);
}

function saveAppointments(appointments) {
  writeLocal(DB_KEYS.appointments, appointments);
}

function createId(prefix) {
  const random = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
  return prefix + '-' + random;
}
