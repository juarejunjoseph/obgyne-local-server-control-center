const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('clinic/app.js', 'utf8');
function fixture() {
 const store = new Map();
 const c = { sessionStorage: { getItem:k=>store.get(k), setItem:(k,v)=>store.set(k,v) },
 localDateKey:v=>new Date(v).toISOString().slice(0,10), render:()=>{},
 getPatients:()=>[{id:'new',name:'New',createdAt:new Date().toISOString()}, {id:'walk',name:'Walk'}, {id:'scheduled',name:'Scheduled'}],
 appointmentEntries:()=>[{date:new Date().toISOString().slice(0,10), patient:{id:'scheduled',name:'Scheduled'},appointment:{createdAt:'2026-01-01'}}],
 getPatientChartsUnfiltered:()=>[], isFollowUpChart:()=>false, getChartVisitDate:()=>'',
 attr:String, esc:String, formatDate:String };
 vm.createContext(c);
 vm.runInContext(source.slice(source.indexOf('function dailyAttendance()'),source.indexOf('function screenTitle()')),c);
 return c;
}
test('daily list prioritizes scheduled patients and deduplicates walk-ins',()=>{
 const c=fixture(); const day=new Date().toISOString().slice(0,10);
 c.noteTodayWalkIn('walk'); c.noteTodayWalkIn('scheduled');
 const rows=c.todayPatientRows(day);
 assert.equal(rows.length,3); assert.equal(rows[0].p.id,'scheduled');
 assert.equal(rows.find(r=>r.p.id==='new').status,'New Patient');
 assert.equal(rows.find(r=>r.p.id==='walk').status,'Walk-in Visit');
});
test('completion is session-only, reversible, and reset for a new day',()=>{
 const c=fixture(); c.setTodayPatientDone('scheduled',true);
 assert.equal(c.dailyAttendance().done.scheduled,true);
 assert.match(c.todayPatientsBetaScreen(),/Completed Checkups Today/);
 assert.match(c.todayPatientsBetaScreen(),/onclick="openPatient/);
 c.setTodayPatientDone('scheduled',false); assert.equal(c.dailyAttendance().done.scheduled,undefined);
 c.saveDailyAttendance({date:'2000-01-01',done:{scheduled:true}});
 c.setTodayPatientDone('new',true); assert.equal(c.dailyAttendance().done.scheduled,undefined);
});
test('printing includes signature except Medical Certificate',()=>{
 const start=source.indexOf('function printDocument(');
 const end=source.indexOf('function clinicPrintRows(',start);
 const c={getSettings:()=>({}),esc:String,clinicPrintRows:()=>'',affiliationPrintRows:()=>'',printDocumentDate:()=>'',templateTitle:String,printBody:()=>'',normalizeFormData:(_,d)=>d,cleanPrintCredential:()=>''};
 vm.createContext(c); vm.runInContext(source.slice(start,end),c);
 assert.match(c.printDocument({},'rx',{}),/assets\/doctor-signature.png/);
 assert.doesNotMatch(c.printDocument({},'certificate',{}),/signature-image|signature-with-esign/);
});
function deletionFixture(admin=true, failure=false) {
 let patients=[{id:'p',name:'Fictional'}],charts=[{patientId:'p'}],appointments=[{patientId:'p'}];
 const messages=[],button={disabled:false},mount={};
 const c={isAdministrator:()=>admin,getPatients:()=>patients,getCharts:()=>charts,getAppointments:()=>appointments,
 savePatients:v=>patients=v,saveCharts:v=>charts=v,saveAppointments:v=>appointments=v,
 document:{getElementById:id=>id==='modalMount'?mount:button},esc:String,toast:m=>messages.push(m),
 clinicQueue:[],clinicConflict:false,state:{},closeModal(){},render(){},clinicShowError:e=>messages.push(e.message)};
 c.addToSyncQueue=record=>c.clinicQueue.push(record);
 c.clinicFlush=async()=>{assert.equal(patients.length,1);if(failure)throw Error('Connection unavailable');c.clinicQueue=[];};
 vm.createContext(c);vm.runInContext(source.slice(source.indexOf('async function deletePatient('),source.indexOf('function openPrintPreview()')),c);
 return {c,button,mount,messages,patients:()=>patients,charts:()=>charts,appointments:()=>appointments};
}
test('staff deletion explains required permission without queuing changes',async()=>{
 const f=deletionFixture(false);await f.c.deletePatient('p');assert.match(f.messages[0],/doctor or administrator/);assert.equal(f.c.clinicQueue.length,0);assert.equal(f.patients().length,1);
});
test('deletion opens confirmation and removes records only after server acknowledgement',async()=>{
 const f=deletionFixture();await f.c.deletePatient('p');assert.match(f.mount.innerHTML,/Delete Patient/);assert.equal(f.patients().length,1);
 await f.c.confirmDeletePatient('p');assert.equal(f.patients().length,0);assert.equal(f.charts().length,0);assert.equal(f.appointments().length,0);assert.equal(f.c.state.view,'patients');
});
test('failed deletion retains patient and retry does not duplicate queued deletion',async()=>{
 const f=deletionFixture(true,true);await f.c.confirmDeletePatient('p');await f.c.confirmDeletePatient('p');
 assert.equal(f.patients().length,1);assert.equal(f.c.clinicQueue.length,1);assert.equal(f.button.disabled,false);assert.equal(f.button.textContent,'Retry deletion');assert.match(f.messages[0],/Connection unavailable/);
});
