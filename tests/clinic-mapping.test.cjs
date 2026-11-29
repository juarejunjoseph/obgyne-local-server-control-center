const test = require('node:test');
const assert = require('node:assert/strict');
const {clinicOperations} = require('../cloud/clinic-mapping.cjs');
const client = {query: async () => ({rows:[{data:{id:'p1',name:'Fictional Patient'}}]})};
const event = (record_type, data, operation='upsert', record_id='r1') => ({record_type,data,operation,record_id});
test('follow-up preserves complete chart notes in visits and inserts patient dependency', async () => {
 const data={type:'followup',patientId:'p1',data:{notesHtml:'<p>Follow-up notes</p>',plan:'Review',checkupDate:'2026-11-29'}};
 const ops=await clinicOperations(event('chart',data),client);
 assert.equal(ops[0].table,'patients'); assert.equal(ops[0].mode,'insert_only');
 assert.equal(ops[1].table,'visits'); assert.equal(ops[1].row.id,'r1');
 assert.deepEqual(ops[1].row.patient_snapshot.__obgyneChart.data,data.data);
 assert.equal(ops[1].row.visit_date,'2026-11-29');
});
test('clinical document retains its data and does not overwrite its visit', async () => {
 const data={type:'prescription',patientId:'p1',visitId:'v1',data:{medicines:[{name:'Fictional'}]}};
 const ops=await clinicOperations(event('chart',data),client);
 assert.equal(ops[1].table,'visits'); assert.equal(ops[1].mode,'insert_only');
 assert.equal(ops[2].table,'clinical_documents'); assert.equal(ops[2].row.visit_id,'v1');
 assert.deepEqual(ops[2].row.data,data.data);
});
test('deletions target the original clinic IDs', async () => {
 const ops=await clinicOperations(event('chart',{type:'followup',visitId:'v1'},'delete'),client);
 assert.deepEqual(ops,[{table:'visits',row:{id:'v1'},mode:'delete',key:'id'}]);
 const patient=await clinicOperations(event('patient',{},'delete','p1'),client);
 assert.equal(patient[0].table,'patients'); assert.equal(patient[0].row.id,'p1');
});
test('appointments and settings map to actual clinic tables', async () => {
 const ops=await clinicOperations(event('appointment',{patientId:'p1',appointmentDate:'2026-11-29'}),client);
 assert.equal(ops[1].table,'appointments'); assert.equal(ops[1].row.appointment_date,'2026-11-29');
 const settings=await clinicOperations(event('clinic_setting',{value:{available:true}},'upsert','supabase:doctor'),client);
 assert.equal(settings[0].key,'key'); assert.equal(settings[0].row.key,'doctor');
});
test('medication maps fields and unknown collections stay unsupported', async () => {
 const ops=await clinicOperations(event('inventory_record',{collection:'MedicationLibrary',record:{medicineId:'m1',genericName:'Fictional',strength:'200 mg'}}),client);
 assert.equal(ops[0].table,'medications'); assert.equal(ops[0].row.generic_name,'Fictional');
 await assert.rejects(clinicOperations(event('inventory_record',{collection:'Unknown'}),client),/Unsupported/);
});
