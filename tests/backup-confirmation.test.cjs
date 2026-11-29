const test=require('node:test');
const assert=require('node:assert/strict');
const {createCloudSync}=require('../cloud/sync.cjs');
const projectUrl='https://abcdefghijklmnopqrst.supabase.co';
function fixture(revision){
 let acknowledged=false, reads=0;
 const client={release(){},async query(sql){
  if(sql.includes('pg_try_advisory_lock'))return {rows:[{acquired:true}]};
  if(sql.includes('count(*) FILTER'))return {rows:[{pending:acknowledged?0:1,conflicts:0,projectUrl}]};
  if(sql.includes('SELECT direct_tables_seeded'))return {rows:[{direct_tables_seeded:true}]};
  if(sql.includes('max(sequence)'))return {rows:[{sequence:'1'}]};
  if(sql.includes('WITH first_pending'))return {rows:acknowledged?[]:[{event_id:'11111111-1111-4111-8111-111111111111',record_type:'patient',record_id:'test',operation:'upsert',payload:{id:'test',name:'Fictional'},expected_version:'0'}]};
  if(sql.includes('UPDATE clinic_outbox SET uploaded_at')){assert.equal(reads,2);acknowledged=true;}
  return {rows:[]};
 }};
 const pool={query:async()=>({rows:[]}),connect:async()=>client};
 const sync=createCloudSync({pool,fetchImpl:async url=>{
  if(url.endsWith('obgyne_clinic_sync_apply'))return {ok:true,json:async()=>[{event_id:'11111111-1111-4111-8111-111111111111',status:'applied',version:'2'}]};
  reads++;
  if(revision==='offline')throw Error('offline');
  return {ok:true,json:async()=>({revision,mode:'clinic_tables'})};
 }});
 return {sync,acknowledged:()=>acknowledged};
}
for(const revision of ['1','offline'])test(`unconfirmed backup (${revision}) remains queued`,async()=>{
 const f=fixture(revision);const result=await f.sync.upload({projectUrl,apiKey:'sb_secret_fictional'});
 assert.equal(result.ok,false);assert.equal(result.pending,1);assert.equal(f.acknowledged(),false);
});
test('committed cloud revision is read before acknowledging backup',async()=>{
 const f=fixture('2');const result=await f.sync.upload({projectUrl,apiKey:'sb_secret_fictional'});
 assert.equal(result.ok,true);assert.equal(result.uploaded,1);assert.equal(result.pending,0);assert.equal(f.acknowledged(),true);
});
