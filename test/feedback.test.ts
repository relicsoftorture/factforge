import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDb} from '../server/db.ts';
import {observe,preferences,recordVote,recommend} from '../server/feedback.ts';
import {frames,describe,sceneChanges} from '../server/vision.ts';
import {ffmpeg} from '../server/render.ts';

test('review corrections replace votes and demos never teach',()=>{
 const db=openDb(':memory:');
 try{
  const asset=db.insert('preview_assets',{name:'own',file:'x',duration:20,rights:'own',created_at:'x'});
  const preview=(asset_id:number|null)=>db.insert('previews',{format:'loop',asset_id,hook:'a',payoff:'b',title:'c',length:12,mute:1,status:'review',created_at:'x'});
  recordVote(db,preview(null),true);assert.equal(preferences(db).length,0);
  const id=preview(asset);recordVote(db,id,true);
  assert.equal(recommend(db,'memes').format,'loop');assert.equal(recommend(db,'screen').format,'pov-twist');
  recordVote(db,id,false);assert.equal(preferences(db)[0].approved,0);assert.equal(preferences(db)[0].rejected,1);
  assert.notEqual(recommend(db,'memes').format,'loop');
 }finally{db.close();}
});
test('audience example is channel-specific, age-matched and stable across repeated syncs',()=>{
 const db=openDb(':memory:'),now=Date.now(),at=new Date(now-73*36e5).toISOString();
 try{
  const c=db.insert('channels',{name:'First',tokens:'fixture',yt_id:'UC1',created_at:at});
  const asset=db.insert('preview_assets',{name:'own',file:'x',duration:20,rights:'own',created_at:at});
  for(let i=0;i<4;i++){
   const id=db.insert('videos',{channel_id:c,yt_video_id:'v'+i,category:'memes',title:'test '+i,created_at:at,published_at:at,status:'published'});
   db.insert('previews',{video_id:id,asset_id:asset,format:i===3?'loop':'reveal',hook:'a',payoff:'b',title:'c',length:12,mute:1,status:'assigned',created_at:at});
   observe(db,'v'+i,c,'UC1',now-5*36e5,900);observe(db,'v'+i,c,'UC1',now,i+1);observe(db,'v'+i,c,'UC1',now+1000,10);
  }
  assert.equal(db.all('SELECT * FROM video_observations').length,4);
  assert.equal(recommend(db,'memes',c).format,'loop');
  assert.equal(recommend(db,'memes',c+1).format,'pov-twist');
  db.update('channels',c,{yt_id:'UC2'});assert.equal(recommend(db,'memes',c).format,'pov-twist');
 }finally{db.close();}
});
test('real FFmpeg extracts local frames and detects a cut; visual model is mocked',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'ff-vision-')),file=join(dir,'sample.mp4');
 try{
  await ffmpeg(['-f','lavfi','-i','color=black:s=160x90:r=2:d=6','-f','lavfi','-i','color=white:s=160x90:r=2:d=6','-filter_complex','[0:v][1:v]concat=n=2:v=1:a=0','-g','2',file]);
  const images=await frames(file,0,12);
  assert.equal(images.length,4);assert.notEqual(images[0],images[3]);
  assert.ok((await sceneChanges(file,12)).some(t=>Math.abs(t-6)<1));
  const fake:typeof fetch=async(_url,init)=>{
   assert.equal(JSON.parse(String(init?.body)).messages[1].images.length,4);
   return Response.json({message:{content:JSON.stringify({clear:true,scene:'Black becomes white',hook:'Dark',payoff:'Light',title:'A change'})}});
  };
  await assert.rejects(describe('https://example.com','local',images,'loop',fake),/loopback/);
  const r=await describe('http://127.0.0.1:11434','local',images,'loop',fake);assert.equal(r.title,'A change');
 }finally{rmSync(dir,{recursive:true,force:true});}
});
