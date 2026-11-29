/* Medicine Dispensing Module v25.7.0
 * Separate workflow for releasing medicines against saved RX prescriptions.
 * Uses the shared Patient Registry, RX chart records, Medication Library,
 * Medicine Batches, Medicine Dispensing records, ledger, audit, and sync queue.
 */

const dispensingState = {
  query: '',
  selectedPatientId: '',
  view: 'queue',
  editingItemId: ''
};

function dispensingTodayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

function numericQty(value) {
  const match = String(value == null ? '' : value).replace(/,/g,'').match(/\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : 0;
}

function rxPrescriptionItems() {
  const patients = getPatients();
  const patientMap = new Map(patients.map(p => [p.id, p]));
  const charts = getCharts().filter(c => (c.type || c.documentType) === 'rx' && c.patientId);
  const rows = [];
  charts.forEach(chart => {
    const patient = patientMap.get(chart.patientId);
    if (!patient) return;
    const drugs = Array.isArray(chart.data && chart.data.drugs) ? chart.data.drugs : [];
    drugs.forEach((drug, index) => {
      const prescribedQty = numericQty(drug.qty);
      if (prescribedQty <= 0) return;
      const prescriptionItemId = `${chart.id}-ITEM-${index + 1}`;
      rows.push({
        patientId: patient.id,
        patientName: patient.name,
        age: patient.age || '',
        prescriptionId: chart.id,
        prescriptionItemId,
        prescriptionDate: chart.visitDate || chart.createdAt || chart.updatedAt || '',
        prescribedBy: chart.reviewedBy || (chart.data && chart.data.reviewedBy) || getSettings().doctorName,
        medicineId: drug.medicineId || '',
        medication: drug.medication || '',
        dosage: drug.dosage || '',
        sig: drug.sig || '',
        prescribedQty,
        unit: ((inventoryMedicines().find(m => m.medicineId === drug.medicineId) || {}).unit || 'unit').toLowerCase()
      });
    });
  });
  return rows.sort((a,b) => String(b.prescriptionDate).localeCompare(String(a.prescriptionDate)));
}

function postedDispensesForItem(item) {
  return invCollection('MedicineDispensing').filter(d =>
    d.status !== 'Reversed' &&
    d.patientId === item.patientId &&
    (d.prescriptionItemId === item.prescriptionItemId ||
      (!d.prescriptionItemId && d.prescriptionId === item.prescriptionId && d.medicineId === item.medicineId))
  );
}

function dispensingBalance(item) {
  const dispensed = postedDispensesForItem(item).reduce((sum, d) => sum + Number(d.quantityDispensed || 0), 0);
  return { dispensed, remaining: Math.max(0, Number(item.prescribedQty || 0) - dispensed) };
}

function dispensingPatients() {
  const grouped = new Map();
  rxPrescriptionItems().forEach(item => {
    if (!grouped.has(item.patientId)) grouped.set(item.patientId, {
      id: item.patientId, name: item.patientName, age: item.age, items: []
    });
    grouped.get(item.patientId).items.push(item);
  });
  return Array.from(grouped.values()).sort((a,b) => a.name.localeCompare(b.name));
}

function compatibleMedicines(item) {
  const medicines = inventoryMedicines().filter(m => m.status !== 'Inactive');
  const exact = medicines.find(m => m.medicineId === item.medicineId);
  if (!exact) return [];
  const normalize = v => String(v || '').trim().toLowerCase();
  return medicines.filter(m =>
    normalize(m.genericName) === normalize(exact.genericName) &&
    normalize(m.strength) === normalize(exact.strength) &&
    normalize(m.dosageForm) === normalize(exact.dosageForm) &&
    normalize(m.route) === normalize(exact.route)
  );
}

function usableBatchesForMedicine(medicineId) {
  return activeBatchesForMedicine(medicineId, true)
    .filter(b => batchUsableQuantity(b) > 0)
    .sort((a,b) => String(a.expirationDate || '9999').localeCompare(String(b.expirationDate || '9999')));
}

function medicineAvailableQty(medicineId) {
  return usableBatchesForMedicine(medicineId).reduce((sum,b) => sum + batchUsableQuantity(b), 0);
}

function dispensingPatientById(id) {
  return dispensingPatients().find(p => p.id === id) || dispensingPatients()[0] || null;
}

function renderDispensingScreen() {
  const patients = dispensingPatients();
  if (!dispensingState.selectedPatientId && patients[0]) dispensingState.selectedPatientId = patients[0].id;
  const q = dispensingState.query.trim().toLowerCase();
  const filtered = patients.filter(p => !q || p.name.toLowerCase().includes(q) || p.id.toLowerCase().includes(q));
  const selected = dispensingPatientById(dispensingState.selectedPatientId);
  return `<div class="dispensing-page">
    <div class="dispensing-toolbar">
      <div><h2>Medicine Dispensing</h2></div>
      <button type="button" class="btn" onclick="showDispensingReport()">Today's Report</button>
    </div>
    ${dispensingState.view === 'report' ? renderDispensingReport() : `
    <div class="dispensing-layout">
      <aside class="dispensing-queue">
        <div class="dispensing-search"><input aria-label="Search patient" placeholder="Search patient or ID" value="${attr(dispensingState.query)}" oninput="dispensingState.query=this.value;render()"></div>
        <div class="dispensing-patient-list">
          ${filtered.length ? filtered.map(p => {
            const awaiting = p.items.filter(i => dispensingBalance(i).remaining > 0).length;
            return `<button type="button" class="dispensing-patient ${selected && selected.id===p.id?'active':''}" onclick="selectDispensingPatient('${attr(p.id)}')">
              <span><b>${esc(p.name)}</b><small>${esc(p.id)} · Age ${esc(p.age)}</small></span>
              ${awaiting ? `<em>${awaiting}</em>` : '<em class="done">✓</em>'}
            </button>`;
          }).join('') : '<div class="empty-state">No prescribed patients found.</div>'}
        </div>
      </aside>
      <section class="dispensing-main">${selected ? renderDispensingPatient(selected) : '<div class="empty-state">Select a patient with a saved RX prescription.</div>'}</section>
    </div>`}
  </div>`;
}

function selectDispensingPatient(id) {
  dispensingState.selectedPatientId = id;
  dispensingState.view = 'queue';
  dispensingState.editingItemId = '';
  render();
}

function showDispensingReport() { dispensingState.view = 'report'; render(); }
function backToDispensingQueue() { dispensingState.view = 'queue'; render(); }

function renderDispensingPatient(patient) {
  const total = patient.items.length;
  const complete = patient.items.filter(i => dispensingBalance(i).remaining <= 0).length;
  const awaiting = total - complete;
  return `<div class="dispensing-patient-head">
    <div><h2>${esc(patient.name)}</h2><p>${esc(patient.id)} · Age ${esc(patient.age)}</p></div>
    <div class="dispensing-head-actions">
      <div class="dispensing-summary"><span><b>${total}</b> Medicines</span><span><b>${complete}</b> Complete</span><span><b>${awaiting}</b> Awaiting</span></div>
      <button type="button" class="btn btn-primary" onclick="dispenseAvailableForPatient('${attr(patient.id)}')" ${awaiting?'':'disabled'}>DISPENSE</button>
      <button type="button" class="btn dispensing-print-btn ${isDispensingPrintMarked(patient.id)?'printed':''}" onclick="printPatientMedicineDispense('${attr(patient.id)}')">${isDispensingPrintMarked(patient.id)?'PRINTED':'PRINT'}</button>
    </div>
  </div>
  ${awaiting===0 && total ? '<div class="dispensing-confirm">✓ All prescribed medicines have been dispensed for this patient.</div>' : ''}
  <div class="table-wrap dispensing-table-wrap"><table class="data-table dispensing-table">
    <thead><tr><th>Medicine</th><th>Ordered</th><th>Dispensed</th><th>Remaining</th><th>Clinic Stock</th></tr></thead>
    <tbody>${patient.items.map(renderDispensingItemRow).join('')}</tbody>
  </table></div>`;
}

function renderDispensingItemRow(item) {
  const balance = dispensingBalance(item);
  const options = compatibleMedicines(item);
  const available = options.reduce((sum,m) => sum + medicineAvailableQty(m.medicineId), 0);
  const editing = dispensingState.editingItemId === item.prescriptionItemId;
  return `<tr>
    <td><b>${esc(item.medication)}</b>${item.dosage?`<small>${esc(item.dosage)}</small>`:''}</td>
    <td class="center">${item.prescribedQty}<small>${esc(pluralUnit(item.unit,item.prescribedQty))}</small></td>
    <td class="center"><span class="dispensed-cell">${balance.dispensed}${balance.remaining>0?`<button type="button" class="icon-btn mini" title="Dispense or adjust" aria-label="Dispense or adjust" onclick="toggleDispensingEditor('${attr(item.prescriptionItemId)}')">${editing?'×':'✎'}</button>`:''}</span></td>
    <td class="center"><b class="${balance.remaining===0?'status-ok':''}">${balance.remaining}</b></td>
    <td class="center">${available}<small>${esc(pluralUnit(item.unit,available))}</small></td>
  </tr>
  ${editing ? `<tr class="dispensing-editor-row"><td colspan="5">${renderDispensingEditor(item, options, balance.remaining)}</td></tr>` : ''}`;
}

function pluralUnit(unit, qty) {
  const base = unit || 'unit';
  return Number(qty) === 1 ? base : `${base}s`;
}

function toggleDispensingEditor(itemId) {
  dispensingState.editingItemId = dispensingState.editingItemId === itemId ? '' : itemId;
  render();
}

function renderDispensingEditor(item, options, remaining) {
  const availableOptions = options.filter(m => medicineAvailableQty(m.medicineId) > 0);
  if (!availableOptions.length) return `<div class="dispensing-no-stock">No compatible usable clinic stock is available. The prescription remains unchanged.</div>`;
  const first = availableOptions[0];
  const batches = usableBatchesForMedicine(first.medicineId);
  return `<div class="dispensing-inline-form">
    <div class="field"><label>Brand / Formulation</label><select id="dsp_medicine" onchange="refreshDispensingBatchOptions(this.value)">${availableOptions.map(m=>`<option value="${attr(m.medicineId)}">${esc([m.genericName,m.brandName?`(${m.brandName})`:'',m.strength].filter(Boolean).join(' '))} · ${medicineAvailableQty(m.medicineId)} available</option>`).join('')}</select></div>
    <div class="field"><label>Batch (FEFO)</label><select id="dsp_batch">${batches.map(b=>`<option value="${attr(b.batchId)}">${esc(b.batchNumber||b.batchId)} · Exp ${esc(formatDate(b.expirationDate))} · ${batchUsableQuantity(b)} available</option>`).join('')}</select></div>
    <div class="field"><label>Quantity</label><input id="dsp_qty" type="number" min="1" max="${remaining}" value="${Math.min(remaining, medicineAvailableQty(first.medicineId))}"></div>
    <div class="field grow"><label>Remarks</label><input id="dsp_remarks" placeholder="Optional remarks"></div>
    <button type="button" class="btn btn-primary" onclick="confirmPrescriptionDispense('${attr(item.prescriptionItemId)}')">✓</button>
  </div>`;
}

function refreshDispensingBatchOptions(medicineId) {
  const select = document.getElementById('dsp_batch');
  if (!select) return;
  const batches = usableBatchesForMedicine(medicineId);
  select.innerHTML = batches.map(b=>`<option value="${attr(b.batchId)}">${esc(b.batchNumber||b.batchId)} · Exp ${esc(formatDate(b.expirationDate))} · ${batchUsableQuantity(b)} available</option>`).join('');
  const qty = document.getElementById('dsp_qty');
  const item = rxPrescriptionItems().find(i => i.prescriptionItemId === dispensingState.editingItemId);
  if (qty && item) qty.value = Math.min(dispensingBalance(item).remaining, medicineAvailableQty(medicineId));
}

function confirmPrescriptionDispense(itemId) {
  const item = rxPrescriptionItems().find(i => i.prescriptionItemId === itemId);
  if (!item) return invToast('Prescription item was not found.','error');
  const medicineId = invVal('dsp_medicine');
  const batchId = invVal('dsp_batch');
  const qty = Number(invVal('dsp_qty'));
  const remaining = dispensingBalance(item).remaining;
  if (!medicineId || !batchId) return invToast('Select a medicine and valid batch.','error');
  if (!Number.isFinite(qty) || qty <= 0 || qty > remaining) return invToast(`Quantity must be between 1 and ${remaining}.`,'error');
  postPrescriptionDispensing(item, medicineId, batchId, qty, invVal('dsp_remarks'));
}

function postPrescriptionDispensing(item, medicineId, batchId, qty, remarks) {
  const batches = inventoryBatches();
  const bi = batches.findIndex(b => b.batchId === batchId && b.medicineId === medicineId);
  if (bi < 0) return invToast('Selected batch was not found.','error');
  const usable = batchUsableQuantity(batches[bi]);
  if (qty > usable) return invToast(`Only ${usable} usable unit(s) remain in this batch.`,'error');
  const medicine = inventoryMedicines().find(m => m.medicineId === medicineId) || {};
  const now = new Date().toISOString();
  batches[bi].physicalQuantity = Number(batches[bi].physicalQuantity || 0) - qty;
  batches[bi].updatedAt = now;
  batches[bi].syncStatus = 'pending';
  saveInvCollection('MedicineBatches', batches);
  queueInventoryRecord('MedicineBatches', batches[bi]);
  const rec = {
    dispensingId: invNextId('DSP',invCollection('MedicineDispensing'),'dispensingId'),
    patientId:item.patientId, patientName:item.patientName,
    consultationId:'', prescriptionId:item.prescriptionId, prescriptionItemId:item.prescriptionItemId,
    medicineId, medicineName:[medicine.genericName,medicine.brandName?`(${medicine.brandName})`:'',medicine.strength].filter(Boolean).join(' '),
    prescribedMedicineId:item.medicineId, prescribedMedicineName:item.medication,
    batchId, batchNumber:batches[bi].batchNumber, batchExpiration:batches[bi].expirationDate,
    quantityPrescribed:item.prescribedQty, quantityDispensed:qty, unit:medicine.unit || item.unit || 'unit',
    dosageInstructions:item.dosage || item.sig || '', frequency:'', duration:'',
    prescribedBy:item.prescribedBy, dispensedBy:(getCurrentUser()||{}).fullName || (getCurrentUser()||{}).username || getSettings().doctorName,
    dispensingDate:now, remarks:remarks || '', status:'Posted', createdAt:now, syncStatus:'pending'
  };
  const rows = invCollection('MedicineDispensing'); rows.unshift(rec); saveInvCollection('MedicineDispensing',rows); queueInventoryRecord('MedicineDispensing',rec);
  addLedger({transactionId:rec.dispensingId,transactionType:'Clinic Dispensing',medicineId,batchId,patientId:rec.patientId,quantityOut:qty,usableStockEffect:-qty,physicalStockEffect:-qty,reason:rec.remarks || `Dispensed against ${item.prescriptionId}`,status:'Posted'});
  inventoryAudit('Dispensing posted','MedicineDispensing',rec.dispensingId,null,rec);
  dispensingState.editingItemId='';
  render(); invToast('Medicine successfully dispensed.','success'); autoUploadInventory();
}

function dispenseAvailableForPatient(patientId) {
  const patient = dispensingPatientById(patientId);
  if (!patient) return;
  const plan=[];
  patient.items.forEach(item => {
    let remaining = dispensingBalance(item).remaining;
    if (remaining <= 0) return;
    const options = compatibleMedicines(item).filter(m => medicineAvailableQty(m.medicineId)>0);
    for (const medicine of options) {
      for (const batch of usableBatchesForMedicine(medicine.medicineId)) {
        if (remaining <= 0) break;
        const qty = Math.min(remaining,batchUsableQuantity(batch));
        if (qty>0) { plan.push({item,medicineId:medicine.medicineId,batchId:batch.batchId,qty}); remaining-=qty; }
      }
      if (remaining<=0) break;
    }
  });
  if (!plan.length) return invToast('No compatible usable stock is available for this patient.','error');
  if (!confirm(`Dispense ${plan.reduce((s,x)=>s+x.qty,0)} total unit(s) from available FEFO batches?`)) return;
  plan.forEach(x => postPrescriptionDispensingSilent(x.item,x.medicineId,x.batchId,x.qty));
  render(); invToast('Available medicines were dispensed. Any unavailable balance remains in the queue.','success'); autoUploadInventory();
}

function postPrescriptionDispensingSilent(item,medicineId,batchId,qty) {
  const batches=inventoryBatches(); const bi=batches.findIndex(b=>b.batchId===batchId&&b.medicineId===medicineId); if(bi<0||qty<=0||qty>batchUsableQuantity(batches[bi]))return false;
  const medicine=inventoryMedicines().find(m=>m.medicineId===medicineId)||{}; const now=new Date().toISOString();
  batches[bi].physicalQuantity=Number(batches[bi].physicalQuantity||0)-qty; batches[bi].updatedAt=now; batches[bi].syncStatus='pending'; saveInvCollection('MedicineBatches',batches); queueInventoryRecord('MedicineBatches',batches[bi]);
  const rec={dispensingId:invNextId('DSP',invCollection('MedicineDispensing'),'dispensingId'),patientId:item.patientId,patientName:item.patientName,consultationId:'',prescriptionId:item.prescriptionId,prescriptionItemId:item.prescriptionItemId,medicineId,medicineName:[medicine.genericName,medicine.brandName?`(${medicine.brandName})`:'',medicine.strength].filter(Boolean).join(' '),prescribedMedicineId:item.medicineId,prescribedMedicineName:item.medication,batchId,batchNumber:batches[bi].batchNumber,batchExpiration:batches[bi].expirationDate,quantityPrescribed:item.prescribedQty,quantityDispensed:qty,unit:medicine.unit||item.unit||'unit',dosageInstructions:item.dosage||item.sig||'',frequency:'',duration:'',prescribedBy:item.prescribedBy,dispensedBy:(getCurrentUser()||{}).fullName||(getCurrentUser()||{}).username||getSettings().doctorName,dispensingDate:now,remarks:'Dispense Available',status:'Posted',createdAt:now,syncStatus:'pending'};
  const rows=invCollection('MedicineDispensing');rows.unshift(rec);saveInvCollection('MedicineDispensing',rows);queueInventoryRecord('MedicineDispensing',rec);addLedger({transactionId:rec.dispensingId,transactionType:'Clinic Dispensing',medicineId,batchId,patientId:rec.patientId,quantityOut:qty,usableStockEffect:-qty,physicalStockEffect:-qty,reason:`Dispensed against ${item.prescriptionId}`,status:'Posted'});inventoryAudit('Dispensing posted','MedicineDispensing',rec.dispensingId,null,rec);return true;
}


function dispensingPrintKey(patientId) {
  return `obgyne_dispensing_printed_${dispensingTodayKey()}_${patientId}`;
}

function isDispensingPrintMarked(patientId) {
  try { return readLocal(dispensingPrintKey(patientId), false); }
  catch (e) { return false; }
}

function markDispensingPrinted(patientId) {
  try { writeLocal(dispensingPrintKey(patientId), true); }
  catch (e) {}
}

function printPatientMedicineDispense(patientId) {
  const patient = dispensingPatientById(patientId);
  if (!patient) return invToast('Patient dispensing record was not found.','error');
  const p = getPatients().find(x => x.id === patient.id) || patient;
  const s = getSettings();
  const rows = patient.items.map(item => {
    const balance = dispensingBalance(item);
    return `<tr><td>${esc(item.medication)}${item.dosage ? `<br><small>${esc(item.dosage)}</small>` : ''}</td><td>${Number(item.prescribedQty || 0)} ${esc(pluralUnit(item.unit, Number(item.prescribedQty || 0)))}</td><td>${balance.dispensed}</td><td>${balance.remaining}</td></tr>`;
  }).join('');
  const reportHtml = `<div class="print-page">
    <div class="print-header">
      <div class="print-doctor-block">
        <div class="print-doctor">${esc(s.doctorName)}</div>
        <div class="print-qualification">${esc(s.qualification)}</div>
        <div class="print-services">${esc(s.services)}</div>
      </div>
      <div class="print-header-grid">
        <div class="print-clinic"><div class="print-header-row"><b>Clinic:</b></div>${clinicPrintRows(s)}</div>
        <div class="print-center"><img class="print-logo" src="${new URL('assets/logo.png', document.baseURI).href}" alt="Logo"></div>
        <div class="print-affiliations"><div class="print-header-row"><b>Affiliations:</b></div>${affiliationPrintRows(s.affiliations)}</div>
      </div>
    </div>
    <div class="print-section print-patient-details">
      <div class="print-patient-grid">
        <div class="print-patient-field"><b>Patient:</b><span class="print-line">${esc(patient.name)}</span></div>
        <div class="print-patient-field"><b>Date:</b><span class="print-line">${formatDate(new Date().toISOString())}</span></div>
        <div class="print-patient-field"><b>Age:</b><span class="print-line">${esc(patient.age)}</span></div>
      </div>
      <div class="print-address-row"><b>Address:</b><span class="print-line">${esc(p.address || '')}</span></div>
    </div>
    <div class="print-title">MEDICINE DISPENSE</div>
    <div style="font-size:46px;font-family:serif;margin:2px 0 8px">Rx</div>
    <table class="print-table"><thead><tr><th>Medication</th><th>Ordered</th><th>Dispensed</th><th>Remaining</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="signature"><div class="signature-line">${esc(s.doctorName)}</div><div>License No.: ${esc(s.licenseNo)}</div><div>PTR No.: ${esc(s.ptrNo)}</div><div>S2 No.: ${esc(s.s2No)}</div></div>
  </div>`;
  const printWindow = window.open('', '_blank', 'width=760,height=920,noopener=no');
  if (!printWindow) return invToast('The browser blocked the print window. Allow pop-ups and try again.','error');
  printWindow.document.open();
  printWindow.document.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Medicine Dispense - ${esc(patient.name)}</title><style>${getPrintFrameCss()}</style></head><body>${reportHtml}<script>(async function(){try{if(document.fonts&&document.fonts.ready)await document.fonts.ready;await Promise.all(Array.from(document.images).map(function(img){if(img.complete)return Promise.resolve();return new Promise(function(resolve){img.addEventListener('load',resolve,{once:true});img.addEventListener('error',resolve,{once:true});});}));}catch(e){}setTimeout(function(){window.focus();window.print();},500);})();<\/script></body></html>`);
  printWindow.document.close();
  markDispensingPrinted(patient.id);
  render();
}

function renderDispensingReport() {
  const today=dispensingTodayKey();
  const rows=invCollection('MedicineDispensing').filter(d=>d.status!=='Reversed'&&String(d.dispensingDate||d.createdAt||'').slice(0,10)===today).sort((a,b)=>String(a.patientName).localeCompare(String(b.patientName)));
  const patients=new Set(rows.map(r=>r.patientId)).size;
  return `<div class="dispensing-report">
    <div class="dispensing-report-head"><div><button type="button" class="btn" onclick="backToDispensingQueue()">← Back to Queue</button><h2>Today's Dispensing Report</h2><p>${esc(new Date().toLocaleDateString('en-PH',{year:'numeric',month:'long',day:'numeric'}))}</p></div><div><span><b>${rows.length}</b> Items Dispensed</span><span><b>${patients}</b> Patients Served</span><button type="button" class="btn btn-primary" onclick="printDispensingDailyReport()">Print</button></div></div>
    ${rows.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Date / Time</th><th>Patient</th><th>Prescribed Medicine</th><th>Brand / Formulation Dispensed</th><th>Batch</th><th>Qty</th><th>Dispensed By</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(formatDateTime(r.dispensingDate))}</td><td>${esc(r.patientName)}</td><td>${esc(r.prescribedMedicineName||r.medicineName||'')}</td><td>${esc(r.medicineName||'')}</td><td>${esc(r.batchNumber||'')}</td><td>${Number(r.quantityDispensed||0)} ${esc(pluralUnit(r.unit,Number(r.quantityDispensed||0)))}</td><td>${esc(r.dispensedBy||'')}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty-state">Nothing has been dispensed today.</div>'}
  </div>`;
}

function printDispensingDailyReport() {
  const today=dispensingTodayKey();
  const rows=invCollection('MedicineDispensing').filter(d=>d.status!=='Reversed'&&String(d.dispensingDate||d.createdAt||'').slice(0,10)===today).sort((a,b)=>String(a.patientName).localeCompare(String(b.patientName)));
  const body=`<h2>Daily Medicine Dispensing Report</h2><p>${esc(new Date().toLocaleDateString('en-PH',{year:'numeric',month:'long',day:'numeric'}))}</p><table><thead><tr><th>Date / Time</th><th>Patient</th><th>Prescribed Medicine</th><th>Dispensed Medicine</th><th>Batch</th><th>Qty</th><th>Dispensed By</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(formatDateTime(r.dispensingDate))}</td><td>${esc(r.patientName)}</td><td>${esc(r.prescribedMedicineName||r.medicineName||'')}</td><td>${esc(r.medicineName||'')}</td><td>${esc(r.batchNumber||'')}</td><td>${Number(r.quantityDispensed||0)} ${esc(r.unit||'unit')}</td><td>${esc(r.dispensedBy||'')}</td></tr>`).join('')}</tbody></table>`;
  printInventoryHtml('Daily Medicine Dispensing Report',body);
}
