import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server/app.ts';
import {digest} from '../server/studio.ts';
import {previewInput} from '../server/preview.ts';
import {groupFormats,searchFormats} from '../server/formats.ts';

test('format references only match observed titles, and no credentials are needed to group them',()=>{
 const rows=[{id:'a',title:'POV: the floor disappears',channel:'one',publishedAt:'2026-12-12',views:123},{id:'b',title:'Random update',channel:'two',publishedAt:'2026-12-12',views:999}];
 assert.deepEqual(groupFormats(rows).map(r=>[r.id,r.examples.length]),[['pov-twist',1]]);
});
test('unassigned preview, explicit approval, channel eligibility and one-time assignment',async()=>{
 const dataDir=mkdtempSync(join(tmpdir(),'mc-previews-')),a=await createApp({dataDir,port:4600,demo:false});
 const post=(path:string,payload:object)=>a.app.inject({method:'POST',url:'/api/'+path,headers:{host:'localhost:4600','content-type':'application/json'},payload});
 try{
  const c=a.db.insert('channels',{name:'Linked',tokens:'fixture',yt_id:'UCfixture',mode:'review',created_at:new Date().toISOString()});
  const local=a.db.insert('channels',{name:'Local',export_only:1,created_at:new Date().toISOString()});
  const id=a.previews.enqueue(previewInput.parse({}));
  assert.equal(a.db.all('select * from videos').length,0);
  assert.equal((await post('format/'+id+'/assign',{channel:c})).statusCode,409);
  assert.equal((await post('format/'+id+'/decision',{action:'approve'})).statusCode,409);
  const file=a.previews.file(id);writeFileSync(file,'fixture media');
  a.db.update('previews',id,{status:'review',digest:await digest(file),report:'{}'});
  assert.equal((await post('format/'+id+'/decision',{action:'approve'})).statusCode,200);
  assert.equal(a.db.all('select * from videos').length,0);
  assert.equal((await post('format/'+id+'/assign',{channel:local})).statusCode,409);
  writeFileSync(file,'changed');assert.equal((await post('format/'+id+'/assign',{channel:c})).statusCode,409);
  writeFileSync(file,'fixture media');
  const r=await post('format/'+id+'/assign',{channel:c});assert.equal(r.statusCode,200,r.body);
  const v=a.db.get<{channel_id:number;status:string;visibility:string}>('select * from videos');
  assert.equal(v?.channel_id,c);assert.equal(v?.status,'ready');assert.equal(v?.visibility,'private');
  assert.equal((await post('format/'+id+'/assign',{channel:c})).statusCode,409);
  const rejected=a.previews.enqueue(previewInput.parse({}));a.db.update('previews',rejected,{status:'review'});
  assert.equal((await post('format/'+rejected+'/decision',{action:'reject'})).statusCode,200);
  assert.equal((await post('format/'+rejected+'/assign',{channel:c})).statusCode,409);
  assert.equal(a.db.all('select * from videos').length,1);
 }finally{await a.app.close();a.db.close();rmSync(dataDir,{recursive:true,force:true});}
});

test('unseen recurring wording is surfaced across distinct channels',()=>{
 const rows=Array.from({length:3},(_,i)=>({id:String(i),title:'Midnight elevator challenge '+i,channel:'channel '+i,publishedAt:'2026-12-22',views:100}));
 assert.ok(groupFormats(rows).some(f=>f.name.includes('midnight elevator challenge')));
 assert.equal(groupFormats(rows.map(x=>({...x,channel:'same'}))).length,0);
});
