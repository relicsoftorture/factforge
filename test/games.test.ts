import {test} from 'node:test';
import assert from 'node:assert/strict';
import {openDb} from '../server/db.ts';
import {refreshGames,games,matchGame,gameScore,gamingNiche} from '../server/games.ts';
test('Steam rankings exclude non-games, rank demand and movement, match aliases and expire stale charts',async()=>{
 const db=openDb(':memory:');const now=Date.parse('2026-12-22T12:00:00Z');
 const ranks=[{rank:1,appid:730,last_week_rank:1,peak_in_game:1200000},{rank:2,appid:431960,last_week_rank:2,peak_in_game:100000},{rank:3,appid:570,last_week_rank:20,peak_in_game:700000}];
 const fake=(async(input:string)=>{
 const url=new URL(input);
 if(url.hostname==='api.steampowered.com')return Response.json({response:{rollup_date:now/1000,ranks}});
 const id=url.searchParams.get('appids')!;return Response.json({[id]:{success:true,data:{type:'game',name:id==='730'?'Counter-Strike 2':id==='570'?'Dota 2':'Wallpaper Engine'}}});
 }) as typeof fetch;
 const list=await refreshGames(db,now,fake);assert.equal(list.length,2);
 assert.equal(matchGame(list,'CS2 tournament highlights')?.appid,730);
 assert.equal(matchGame(list,'Counter-Strike 2 clip')?.appid,730);
 assert.equal(matchGame(list,'Counter-Strike 20')?.appid,undefined);
 assert.ok(gameScore(3,20,700000)>gameScore(3,3,700000));
 assert.equal(games(db,now+3*864e5).length,0);
 assert.equal(gamingNiche('Gaming'),true);assert.equal(gamingNiche('celebrity news'),false);
 db.close();
});

test('Gaming profile only schedules a ranked, unused moment from an authorized recording',async()=>{
 const {createApp}=await import('../server/app.ts'),{mkdtempSync}=await import('node:fs'),{tmpdir}=await import('node:os'),{join}=await import('node:path');
 const a=await createApp({dataDir:mkdtempSync(join(tmpdir(),'mc-games-')),port:4600,demo:false});
 try{
  const {db}=a,at=new Date().toISOString();
  const channel=db.insert('channels',{name:'Gaming',role:'lab',niche:'Gaming',categories:'["clips"]',export_only:1,created_at:at});
  db.run('INSERT INTO game_charts VALUES(?,?,?,?,?,?,?,?)',730,'Counter-Strike 2',1,1,1e6,90,at,at);
  db.run('INSERT INTO game_charts VALUES(?,?,?,?,?,?,?,?)',570,'Dota 2',2,2,7e5,75,at,at);
  const moment=(title:string,allowed:number,score:number)=>{
   const id=db.insert('sources',{kind:'twitch',ext_id:title,name:title,allowed,created_at:at});
   const vod=db.insert('vods',{source_id:id,ext_id:title,title,created_at:at,published_at:at,dug_at:at,file:'fixture.mp4',seconds:120});
   return db.insert('moments',{vod_id:vod,start:0,peak:5,end:20,score,status:'picked',created_at:at});
  };
  moment('CS2 unauthorized',0,200);moment('Celebrity news',1,300);
  const best=moment('CS2 authorized',1,10),second=moment('Dota 2 authorized',1,50);
  const c=db.get<any>('SELECT * FROM channels WHERE id=?',channel);
  assert.equal(a.engine.vods.pick(c,[],{})?.id,best);
  db.insert('videos',{channel_id:channel,moment_id:best,status:'planned',created_at:at});
  assert.equal(a.engine.vods.pick(c,[],{})?.id,second);
 }finally{await a.app.close();a.db.close();}
});
