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
