import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseFeed,editor} from '../server/studio.ts';
import {createApp} from '../server/app.ts';

test('20 isolated local profiles, durable timers and safe manual drafts',async()=>{
 const opts={dataDir:mkdtempSync(join(tmpdir(),'mc-test-')),port:4600,demo:false};
 const a=await createApp(opts);
 const post=(url:string,payload:object)=>a.app.inject({method:'POST',url:'/api/'+url,headers:{host:'localhost:4600','content-type':'application/json'},payload});
 for(let i=0;i<20;i++) assert.equal((await post('channels',{name:'Test '+i,export_only:true,niche:'Global'})).statusCode,200);
 assert.equal((await post('channels',{})).statusCode,409);
 assert.equal(a.db.all('select distinct color from channels').length,20);
 const brief={channel:1,topic:'Example story',angle:'How it works',source:'https://example.org/',evidence:'A verified note supplied by the editor.'};
 assert.equal((await post('brief',brief)).statusCode,409);
 await post('settings',{autopilot:true});
 assert.equal((await post('brief',brief)).statusCode,200);
 assert.equal((await post('brief',brief)).statusCode,409);
 assert.equal(a.db.get<{local_only:number}>('select local_only from videos')?.local_only,1);
 await post('automation',{name:'produce',enabled:false,minutes:17});
 await a.app.close();a.db.close();
 const b=await createApp(opts);
 assert.equal(b.engine.enabled('produce'),false);
 assert.equal(b.engine.schedule().find(j=>j.name==='produce')!.minutes,17);
 assert.equal(b.db.all('select * from channels').length,20);
 await b.engine.publishDue();
 assert.equal(b.db.all("select * from videos where status='planned'").length,1);
 await b.app.close(); b.db.close();
});
test('feed extracts dates, source links and Google metadata without entities',()=>{
 const feed='<rss><channel><item><title>Topic</title><pubDate>2026-12-10</pubDate><ht:news_item><ht:news_item_url>https://example.org/a</ht:news_item_url><ht:news_item_title>Angle</ht:news_item_title></ht:news_item></item></channel></rss>';
 assert.equal(parseFeed(feed)[0].angle,'Angle');
 assert.equal(parseFeed(feed.replace('https:','javascript:')).length,0);
 assert.throws(()=>parseFeed('<!DOCTYPE x>'+feed));
});
test('invalid quote, missing checks and low credibility fail closed',async()=>{
 const fake=editor({ask:async()=>JSON.stringify({checks:[{index:0,supported:true,source:0,quote:'A made up quotation',reason:'ok'}],hooks:[{line:'Is it really?',scores:[10,10,10,10,10,10,1]}]})});
 assert.equal((await fake.hooks('test',[])).length,0);
 assert.deepEqual((await fake.verify(['a','b'],[{text:'unrelated',title:'source',url:'test'}])).map(x=>x.supported),[false,false]);
});

test('release choices are validated, default private and survive approval',async()=>{
 const a=await createApp({dataDir:mkdtempSync(join(tmpdir(),'mc-release-')),port:4600,demo:false});
 const post=(url:string,payload:object)=>a.app.inject({method:'POST',url:'/api/'+url,headers:{host:'localhost:4600','content-type':'application/json'},payload});
 assert.equal(a.settings.get().autoShorts,false);
 await post('channels',{name:'Release',export_only:false});
 for(const visibility of ['private','public']){
   const id=a.db.insert('videos',{channel_id:1,status:'review',created_at:new Date().toISOString()});
   const path='videos/'+id+'/approve';
   assert.equal((await post(path,{visibility:'bad'})).statusCode,400);
   const r=await post(path,visibility==='private'?{}:{visibility,kids:true,synthetic:false});
   assert.equal(r.statusCode,200,r.body);
   const v=a.db.get<{visibility:string;kids:number;synthetic:number}>('select * from videos where id=?',id)!;
   assert.equal(v.visibility,visibility);
   assert.equal(v.kids,Number(visibility==='public'));
   assert.equal(v.synthetic,Number(visibility==='private'));
 }
 await a.app.close();a.db.close();
});

test('RSS ranks real demand, selects relevant headlines, refreshes observations and tolerates partial downtime',async()=>{
 const {discover,trendScore}=await import('../server/studio.ts'), {openDb}=await import('../server/db.ts');
 const db=openDb(':memory:'),now=Date.parse('2026-12-22T21:00:00Z');
 const news=(title:string,url:string)=>`<ht:news_item><ht:news_item_title>${title}</ht:news_item_title><ht:news_item_url>https://example.org/${url}</ht:news_item_url></ht:news_item>`;
 const item=(t:string,traffic:string,headlines:string)=>`<item><title>${t}</title><ht:approx_traffic>${traffic}</ht:approx_traffic><pubDate>2026-12-22T20:00:00Z</pubDate>${headlines}</item>`;
 const xml='<rss><channel>'+item('full moon','200K+',news('Unrelated gossip','gossip')+news('Full moon &amp; eclipse','moon'))+item('football','200+',news('Football scores','football'))+item('misleading','999K+',news('Random unrelated article','random'))+'</channel></rss>';
 const list=parseFeed(xml);assert.equal(list[0].angle,'Full moon & eclipse');assert.equal(list[0].traffic,200000);assert.ok(trendScore(list[0],now)>trendScore(list[1],now));
 const fake=(async(url:string)=>url.includes('geo=US')?new Response(xml):new Response('',{status:503})) as typeof fetch;
 const r=await discover(db,['Global'],[],now,fake);assert.equal(r.count,2);assert.equal(r.available,1);
 const again=await discover(db,['Global'],[],now+3600000,fake);assert.equal(again.count,0);assert.equal(again.updated,2);
 assert.equal(db.all('SELECT * FROM trends').length,2);
 await assert.rejects(discover(db,['Global'],[],now,(async()=>new Response('',{status:503})) as typeof fetch),/All trend feeds/);
 db.close();
});
