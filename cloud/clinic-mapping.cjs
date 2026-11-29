'use strict';
const nullable = value => {
  const v = value == null ? '' : String(value).trim();
  return v ? v : null;
};

const numberOrNull = value => {
  if (value === '' || value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

const dateOnly = value => {
  const v = value == null ? '' : String(value);
  const m = v.match(/^\d{4}-\d{2}-\d{2}/);
  return m ? m[0] : null;
};

const timestamp = value => {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

function mapPatient(p) {
  return {
    id: p.id,
    record_date: dateOnly(p.recordDate) || dateOnly(p.createdAt),
    name: p.name || 'Unnamed Patient',
    age: numberOrNull(p.age),
    sex: nullable(p.sex),
    civil_status: nullable(p.civilStatus),
    contact: p.contact == null ? null : String(p.contact),
    patient_status: nullable(p.patientStatus),
    referred_by: nullable(p.referredBy),
    address: nullable(p.address),
    weight: numberOrNull(p.weight),
    bp: nullable(p.bp),
    bmi: nullable(p.bmi),
    occupation: nullable(p.occupation),
    chief_complaint: nullable(p.chiefComplaint),
    hpi: nullable(p.hpi),
    pmh: Array.isArray(p.pmh) ? p.pmh : [],
    obgyn: p.obgyn || {},
    ob_score: p.obScore || {},
    family_history: p.familyHistory || {},
    personal_social: p.personalSocial || {},
    obgyn_history: nullable(p.obgynHistory),
    family_social: nullable(p.familySocial),
    physical_exam: nullable(p.physicalExam),
    diagnosis: nullable(p.diagnosis),
    plan: nullable(p.plan),
    created_at: timestamp(p.createdAt) || new Date().toISOString(),
    updated_at: timestamp(p.updatedAt) || new Date().toISOString()
  };
}

function mapAppointment(a) {
  return {
    id: a.id,
    patient_id: a.patientId,
    appointment_date: dateOnly(a.appointmentDate),
    appointment_time: nullable(a.appointmentTime),
    status: a.status || 'Scheduled',
    reason: nullable(a.reason || a.type),
    notes: nullable(a.remarks || a.notes),
    created_by: nullable(a.createdBy),
    created_at: timestamp(a.createdAt) || new Date().toISOString(),
    updated_at: timestamp(a.updatedAt) || new Date().toISOString()
  };
}

function mapVisitFromChart(chart) {
  const data = chart.data || {};
  const visitId = chart.visitId || data.visitId;
  if (!visitId || !chart.patientId) return null;
  const rawType = chart.visitType || data.visitType || '';
  const visitType = rawType === 'initial' || chart.type === 'initialVisit'
    ? 'initial'
    : rawType === 'followup' || chart.type === 'followup'
      ? 'followup'
      : 'visit';
  return {
    id: visitId,
    patient_id: chart.patientId,
    visit_type: visitType,
    visit_date: dateOnly(chart.visitDate) || dateOnly(data.visitDate) || dateOnly(data.checkupDate) || dateOnly(chart.createdAt) || dateOnly(new Date().toISOString()),
    // Store the complete visit chart in the existing JSONB column so the
    // receiving browser can reconstruct follow-ups without losing notes.
    // Keep legacy initial-visit snapshot fields for older consumers.
    patient_snapshot: {
      ...(chart.type === 'initialVisit' ? (data.patientSnapshot || data || {}) : {}),
      __obgyneChart: {
        id: chart.id,
        type: chart.type,
        documentType: chart.documentType || chart.type,
        title: chart.title || '',
        data,
        patientName: chart.patientName || '',
        visitId: chart.visitId || data.visitId || '',
        followUpId: chart.followUpId || data.followUpId || '',
        visitType: chart.visitType || data.visitType || '',
        visitDate: chart.visitDate || data.visitDate || '',
        createdAt: chart.createdAt || '',
        updatedAt: chart.updatedAt || ''
      }
    },
    follow_up_id: nullable(chart.followUpId || data.followUpId),
    status: 'Active',
    created_by: null,
    created_at: timestamp(chart.createdAt) || new Date().toISOString(),
    updated_at: timestamp(chart.updatedAt) || new Date().toISOString()
  };
}

function mapClinicalDocument(chart) {
  const data = chart.data || {};
  return {
    id: chart.id,
    patient_id: chart.patientId,
    visit_id: nullable(chart.visitId || data.visitId),
    follow_up_id: nullable(chart.followUpId || data.followUpId),
    document_type: chart.documentType || chart.type || 'document',
    title: chart.title || '',
    document_date: dateOnly(data.admittingDate) || dateOnly(data.requestDate) || dateOnly(data.checkupDate) || dateOnly(chart.visitDate) || dateOnly(data.visitDate) || dateOnly(chart.createdAt),
    data,
    reviewed_by: nullable(chart.reviewedBy || data.reviewedBy),
    reviewed_at: timestamp(chart.reviewedAt || data.reviewedAt),
    created_by: null,
    created_at: timestamp(chart.createdAt) || new Date().toISOString(),
    updated_at: timestamp(chart.updatedAt) || new Date().toISOString()
  };
}


const inventoryMappings = {"MedicationLibrary": {"table": "medications", "fields": {"medicineId": "id", "sourceRxCatalogId": "source_rx_catalog_id", "genericName": "generic_name", "brandName": "brand_name", "strength": "strength", "dosageForm": "dosage_form", "route": "route", "category": "category", "packagingType": "packaging_type", "unit": "unit", "unitsPerPackage": "units_per_package", "manufacturer": "manufacturer", "defaultSupplier": "default_supplier", "barcode": "barcode", "description": "description", "defaultSig": "default_sig", "defaultTimes": "default_times", "defaultFrequency": "default_frequency", "defaultDuration": "default_duration", "storageInstructions": "storage_instructions", "inventoryTrackingEnabled": "inventory_tracking_enabled", "lowStockThreshold": "low_stock_threshold", "reorderQuantity": "reorder_quantity", "maximumStock": "maximum_stock", "expiryWarningDays": "expiry_warning_days", "status": "status", "createdBy": "created_by", "updatedBy": "updated_by", "createdAt": "created_at", "updatedAt": "updated_at", "syncedAt": "updated_at"}}, "MedicineBatches": {"table": "medicine_batches", "fields": {"batchId": "id", "medicineId": "medicine_id", "batchNumber": "batch_number", "supplier": "supplier", "invoiceNumber": "invoice_number", "purchaseOrderNumber": "purchase_order_number", "deliveryDate": "delivery_date", "manufacturingDate": "manufacturing_date", "expirationDate": "expiration_date", "packageQuantity": "package_quantity", "unitsPerPackage": "units_per_package", "quantityReceived": "quantity_received", "physicalQuantity": "physical_quantity", "usableQuantity": "usable_quantity", "quarantinedQuantity": "quarantined_quantity", "pendingDisposalQuantity": "pending_disposal_quantity", "writtenOffQuantity": "written_off_quantity", "unitCost": "unit_cost", "totalCost": "total_cost", "storageLocation": "storage_location", "status": "status", "createdBy": "created_by", "createdAt": "created_at", "updatedAt": "updated_at", "syncedAt": "updated_at"}}, "PhysicalCountSessions": {"table": "physical_count_sessions", "fields": {"countSessionId": "id", "countTitle": "count_title", "countType": "count_type", "scope": "scope", "countDate": "count_date", "startTime": "start_time", "endTime": "end_time", "storageLocation": "storage_location", "leadAuditor": "lead_auditor", "countedBy": "counted_by", "verifiedBy": "verified_by", "approvedBy": "approved_by", "referenceCode": "reference_code", "blindCountEnabled": "blind_count_enabled", "status": "status", "notes": "notes", "reconciledAt": "reconciled_at", "reconciledBy": "reconciled_by", "doctorRemarks": "doctor_remarks", "correctionStatus": "correction_status", "correctionDate": "correction_date", "correctionNotes": "correction_notes", "createdBy": "created_by", "createdAt": "created_at", "updatedAt": "updated_at", "syncedAt": "updated_at"}}, "PhysicalCountItems": {"table": "physical_count_items", "fields": {"countItemId": "id", "countSessionId": "count_session_id", "medicineId": "medicine_id", "batchId": "batch_id", "systemQuantity": "system_quantity", "firstPhysicalCount": "first_physical_count", "recountQuantity": "recount_quantity", "finalAcceptedCount": "final_accepted_count", "difference": "difference", "classification": "classification", "recountRequired": "recount_required", "verificationStatus": "verification_status", "boxesCounted": "boxes_counted", "loosePiecesCounted": "loose_pieces_counted", "unitsPerPackage": "units_per_package", "notes": "notes", "recordJSON": "record_json", "status": "status", "reconciledAt": "reconciled_at", "reconciledBy": "reconciled_by", "reconciliationRemarks": "reconciliation_remarks", "isDuplicate": "is_duplicate", "syncedAt": "updated_at"}}, "MedicineAdjustments": {"table": "inventory_adjustments", "fields": {"adjustmentId": "id", "countSessionId": "count_session_id", "medicineId": "medicine_id", "batchId": "batch_id", "batchNumber": "batch_number", "systemQuantity": "system_quantity", "physicalCount": "physical_count", "difference": "difference", "adjustmentDirection": "adjustment_direction", "adjustmentQuantity": "adjustment_quantity", "adjustmentClassification": "adjustment_classification", "auditorName": "auditor_name", "verifiedBy": "verified_by", "approvedBy": "approved_by", "auditReferenceCode": "audit_reference_code", "justification": "justification", "correctionOfAdjustmentId": "correction_of_adjustment_id", "adjustmentDate": "adjustment_date", "status": "status", "createdBy": "created_by", "createdAt": "created_at", "syncedAt": "created_at"}}, "MedicineLedger": {"table": "inventory_transactions", "fields": {"ledgerId": "id", "transactionType": "transaction_type", "medicineId": "medicine_id", "batchId": "batch_id", "patientId": "patient_id", "referenceNumber": "reference_number", "quantityIn": "quantity_in", "quantityOut": "quantity_out", "physicalStockEffect": "physical_stock_effect", "usableStockEffect": "usable_stock_effect", "runningPhysicalBalance": "running_physical_balance", "runningUsableBalance": "running_usable_balance", "responsibleUser": "responsible_user", "auditor": "approved_by", "reason": "reason", "status": "status", "syncedAt": "transaction_date"}}, "InventoryAuditLog": {"table": "audit_events", "fields": {"auditLogId": "id", "dateTime": "event_time", "user": "user_name", "action": "action", "recordType": "record_type", "recordId": "record_id", "previousValue": "previous_value", "newValue": "new_value", "reason": "reason", "sessionInformation": "device_information", "status": "status", "syncedAt": "event_time"}}};
async function clinicOperations(event, client) {
  const data = event.data || {};
  const op = (table, row, mode = 'upsert', key = 'id') => ({table, row, mode, key});
  const dependencies = async patientId => {
    if (!patientId) throw new Error('A patient reference is required before uploading this record.');
    const result = await client.query("SELECT data FROM clinic_records WHERE record_type = 'patient' AND record_id = $1 AND deleted_at IS NULL", [patientId]);
    return result.rows.length ? [op('patients', mapPatient(result.rows[0].data), 'insert_only')] : [];
  };
  if (event.record_type === 'inventory_record') {
    const collection = data.collection || event.record_id.split(':')[0];
    const mapping = inventoryMappings[collection];
    if (!mapping) throw new Error('Unsupported inventory collection; record remains pending.');
    const record = data.record || {};
    const row = {};
    for (const [local, column] of Object.entries(mapping.fields)) {
      if (local === 'syncedAt' || local === 'syncStatus' || record[local] === undefined) continue;
      let value = record[local];
      if (column === 'record_json' && typeof value === 'string') value = JSON.parse(value || '{}');
      if (value === '' && /(_id|_date|_at|_time)$/.test(column)) value = null;
      row[column] = value;
    }
    row.id ||= event.record_id.slice(collection.length + 1);
    if (collection === 'MedicineLedger') row.transaction_date ||= record.syncedAt || new Date().toISOString();
    return [op(mapping.table, event.operation === 'delete' ? {id:row.id} : row, event.operation === 'delete' ? 'delete' : 'upsert')];
  }
  if (event.operation === 'delete') {
    if (event.record_type === 'chart') {
      const isVisit = data.type === 'initialVisit' || data.type === 'followup';
      return [op(isVisit ? 'visits' : 'clinical_documents', {id:isVisit ? (data.visitId || data.data?.visitId || event.record_id) : event.record_id}, 'delete')];
    }
    const tables = {patient:['patients'], appointment:['appointments']};
    if (!tables[event.record_type]) throw new Error('This record type cannot yet be deleted from the online clinic tables.');
    return tables[event.record_type].map(table => op(table, {id:event.record_id}, 'delete'));
  }
  if (event.record_type === 'patient') return [op('patients',mapPatient({...data,id:event.record_id}))];
  if (event.record_type === 'appointment') return [...await dependencies(data.patientId),op('appointments',mapAppointment({...data,id:event.record_id}))];
  if (event.record_type === 'clinic_setting') return [op('clinic_settings',{key:data.sourceKey || event.record_id.replace(/^supabase:/,''),value:data.value,updated_at:timestamp(data.updatedAt)||new Date().toISOString()},'upsert','key')];
  if (event.record_type === 'chart') {
    const chart = {...data,id:event.record_id};
    const before = await dependencies(chart.patientId);
    if (chart.type === 'initialVisit' || chart.type === 'followup') {
      chart.visitId ||= chart.data?.visitId || chart.id;
      return [...before,op('visits',mapVisitFromChart(chart))];
    }
    const visit = mapVisitFromChart(chart);
    return [...before,...(visit ? [op('visits',visit,'insert_only')] : []),op('clinical_documents',mapClinicalDocument(chart))];
  }
  throw new Error('This record type is not supported by direct clinic upload. It remains pending.');
}
module.exports = {clinicOperations,mapPatient,mapAppointment,mapVisitFromChart,mapClinicalDocument};
