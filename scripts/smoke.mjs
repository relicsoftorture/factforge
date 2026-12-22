import {createApp} from '../server/app.ts';
import {resolve} from 'node:path';
import {mkdirSync} from 'node:fs';
import {strict as assert} from 'node:assert';
const dataDir=resolve(process.env.DATA_DIR??'data','check-'+Date.now());
mkdirSync(dataDir,{recursive:true});
const {engine,db,app}=await createApp({dataDir,port:4600,demo:false});
async function post(url,payload){
 const r=await app.inject({method:'POST',url:'/api/'+url,headers:{host:'localhost:4600','content-type':'application/json'},payload});
 assert.equal(r.statusCode,200,r.body);return r.json();
}
await post('settings',{autopilot:true});
const {id:channel}=await post('channels',{name:'Proof',export_only:true,niche:'Global'});
const {id}=await post('brief',{channel,topic:'The missing square',angle:'Mental math',source:'https://en.wikipedia.org/wiki/Difference_of_two_squares',evidence:'99 × 101 = (100−1)(100+1) = 10000−1 = 9999.',script:'Can you multiply ninety-nine by a hundred and one in your head?\nBoth numbers are just one away from a hundred.\nSquare a hundred, then subtract one squared.\nTen thousand minus one. Nine thousand nine hundred and ninety-nine.'});
await engine.produceOne();
const row=db.get('SELECT * FROM videos WHERE id=?',id);
assert.equal(row.status,'review',row.note);
await post('videos/'+id+'/approve',{});
await engine.publishDue();
assert.equal(db.get('select status from videos where id=?',id).status,'exported');
console.log(row.file,db.get('select report from audit where video=?',id));
await app.close();db.close();
