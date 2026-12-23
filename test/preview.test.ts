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
  const v=a.db.get<{channel_id:number;status:string;visibility:string;category:string}>('select * from videos');
  assert.equal(v?.channel_id,c);assert.equal(v?.status,'ready');assert.equal(v?.visibility,'private');assert.equal(v?.category,'memes');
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


test('radar retains raw counts from successive observations; rotates and expires',async()=>{
 const {openDb}=await import('../server/db.ts'),{scanFormats,radar,nextRadarQuery,radarQueries}=await import('../server/formats.ts');
 const db=openDb(':memory:');let views=500,requests=0;
 const fake=(async(input:string)=>{requests++;const path=new URL(input).pathname;return Response.json(path.endsWith('/search')?{items:[{id:{videoId:'aaaaaaaaaaa'}}]}:{items:[{id:'aaaaaaaaaaa',snippet:{title:'In this town: funny clip',channelTitle:'Creator',publishedAt:'2026-12-22'},contentDetails:{duration:'PT20S'},statistics:{viewCount:String(views)}}]});}) as typeof fetch;
 try{
  const time=Date.parse('2026-12-23T12:00:00Z');
  assert.equal(nextRadarQuery(db),radarQueries[0]);
  const first=await scanFormats(db,'fixture',radarQueries[0],time,fake);
  assert.equal(first.results[0].examples[0].views,500);
  assert.equal(first.results[0].examples[0].previous,null);
  assert.equal(nextRadarQuery(db),radarQueries[1]);
  await scanFormats(db,'fixture',radarQueries[0],time+60000,fake);assert.equal(requests,2);
  views=700;const second=await scanFormats(db,'fixture',radarQueries[0],time+3600000,fake);
  assert.equal(second.results[0].examples[0].previous?.views,500);
  assert.equal(second.results[0].examples[0].views,700);
  assert.equal(radar(db,time+9*864e5).length,0);
 }finally{db.close();}
});

test('streamer preview reserves overlapping cuts and revocation prevents release',async()=>{
 const {mkdirSync}=await import('node:fs');
 const dataDir=mkdtempSync(join(tmpdir(),'mc-moments-')),a=await createApp({dataDir,port:4600,demo:false});
 try{
  const {db,previews}=a,at=new Date().toISOString();
  mkdirSync(join(dataDir,'vods'),{recursive:true});writeFileSync(join(dataDir,'vods','owned.mp4'),'fixture');
  const src=db.insert('sources',{kind:'twitch',ext_id:'streamer',name:'Creator',allowed:1,note:'Permission fixture',created_at:at});
  const vod=db.insert('vods',{source_id:src,ext_id:'session',title:'Funny session',seconds:120,published_at:at,dug_at:at,file:'vods/owned.mp4',created_at:at});
  const moment=(start:number,end:number,score:number)=>db.insert('moments',{vod_id:vod,start,end,peak:start+1,score,status:'picked',created_at:at});
  const one=moment(10,30,9),overlap=moment(20,40,8);moment(60,80,5);
  const id=previews.enqueueMoment();assert.equal(previews.get(id).moment_id,one);
  assert.equal(db.all('SELECT * FROM videos').length,0);
  db.update('previews',id,{status:'review'});
  assert.throws(()=>previews.enqueueMoment(overlap),/overlap/);
  a.engine.vods.change(src,{allowed:false});
  assert.equal(previews.get(id).status,'rejected');assert.throws(()=>previews.enqueueMoment(),/No eligible/);
  assert.throws(()=>previews.enqueue(previewInput.parse({category:'screen'})),/authorized footage/);
 }finally{await a.app.close();a.db.close();rmSync(dataDir,{recursive:true,force:true});}
});
