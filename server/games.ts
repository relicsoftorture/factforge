import {z} from 'zod';
import type {Db} from './db.ts';

const charts='https://api.steampowered.com/ISteamChartsService/GetMostPlayedGames/v1/';
const row=z.object({rank:z.number().int().positive(),appid:z.number().int().positive(),last_week_rank:z.number().int().nonnegative(),peak_in_game:z.number().int().nonnegative()});
const payload=z.object({response:z.object({rollup_date:z.number().positive(),ranks:z.array(row).max(200)})});
const info=z.object({success:z.boolean(),data:z.object({type:z.string(),name:z.string().min(1).max(200),genres:z.array(z.object({description:z.string()})).optional()}).optional()});
export interface Game { appid:number; name:string; rank:number; prior_rank:number; peak:number; score:number; chart_at:string; checked_at:string }
const auxiliary=/wallpaper engine|lossless scaling|3dmark|fps monitor|soundpad|aimlabs/i;
export function gameScore(rank:number,prior:number,peak:number){
  return Math.round(100*(.6*Math.min(1,Math.log10(Math.max(1,peak))/6.2)+.25*Math.max(0,1-(rank-1)/100)+.15*Math.min(1,Math.max(0,prior-rank)/20)));
}
export function games(db:Db,now=Date.now()):Game[]{
  return db.all<Game>('SELECT * FROM game_charts WHERE chart_at>=? AND checked_at>=? ORDER BY score DESC,rank ASC',new Date(now-14*864e5).toISOString(),new Date(now-2*864e5).toISOString());
}
export async function refreshGames(db:Db,now:number,fetcher:typeof fetch=fetch){
  const read=async(url:string)=>{
    const r=await fetcher(url,{signal:AbortSignal.timeout(15000),redirect:'error'});
    if(!r.ok)throw Error('Steam responded '+r.status);
    return r.json();
  };
  const {response:{rollup_date,ranks}}=payload.parse(await read(charts));
  const chartAt=new Date(rollup_date*1000).toISOString(),checked=new Date(now).toISOString();
  if(rollup_date*1000<now-14*864e5||rollup_date*1000>now+864e5)throw Error('Steam chart is stale or invalid');
  const top=ranks.sort((a,b)=>a.rank-b.rank).slice(0,20);
  let count=0;
  // Constrain the number of store requests and cache verified app names.
  for(let i=0;i<top.length;i+=3){
    await Promise.all(top.slice(i,i+3).map(async r=>{
      try{
        let name=db.get<{name:string}>('SELECT name FROM game_charts WHERE appid=?',r.appid)?.name;
        if(!name){
          const res=info.parse((await read('https://store.steampowered.com/api/appdetails?appids='+r.appid+'&filters=basic'))[r.appid]);
          if(!res.success||res.data?.type!=='game'||auxiliary.test(res.data.name)||res.data.genres?.some(x=>/^(utilities|design & illustration|animation & modeling|video production)$/i.test(x.description)))return;
          name=res.data.name;
        }
        db.run(`INSERT INTO game_charts VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(appid) DO UPDATE SET name=excluded.name,rank=excluded.rank,prior_rank=excluded.prior_rank,peak=excluded.peak,score=excluded.score,chart_at=excluded.chart_at,checked_at=excluded.checked_at`,r.appid,name,r.rank,r.last_week_rank,r.peak_in_game,gameScore(r.rank,r.last_week_rank,r.peak_in_game),chartAt,checked);
        count++;
      }catch(e){db.log('warn','Steam app '+r.appid+' metadata unavailable: '+String(e).slice(0,150));}
    }));
  }
  if(!count)throw Error('No playable games resolved from Steam');
  db.run('DELETE FROM game_charts WHERE checked_at != ?',checked);
  db.log('info',count+' games ranked from Steam weekly chart.');
  return games(db,now);
}
const aliases:Record<number,string[]>={730:['cs2','counter strike 2'],570:['dota 2'],578080:['pubg','pubg battlegrounds'],1172470:['apex legends'],252490:['rust'],271590:['gta v','gta 5','grand theft auto v'],1091500:['cyberpunk 2077'],2694490:['path of exile 2','poe2']};
const normalize=(v:string)=>' '+v.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,' ').trim()+' ';
export function matchGame(list:Game[],title:string):Game|undefined{
  const text=normalize(title);
  return list.find(g=>[g.name,...aliases[g.appid]??[]].some(n=>text.includes(normalize(n))));
}
export const gamingNiche=(n:string)=>/^(gaming|games|trending games)$/i.test(n.trim());
