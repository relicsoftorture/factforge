import type {Db} from './db.ts';
import {formats,type FormatId} from './formats.ts';

type Vote={category:string;feature:string;approved:number;rejected:number};
export function preferences(db:Db){
 return db.all<Vote>(`SELECT category, feature, SUM(vote=1) approved, SUM(vote=-1) rejected
 FROM (SELECT * FROM editorial_votes ORDER BY preview DESC LIMIT 300)
 GROUP BY category,feature ORDER BY category,feature`);
}
// A weak prior keeps a single decision from dominating. Only local editorial votes enter this model.
export function preference(v?:Vote){
 return v ? (v.approved-v.rejected)/(4+v.approved+v.rejected) : 0;
}
export function recommend(db:Db,category:'memes'|'screen',channel?:number){
 const votes=preferences(db).filter(v=>v.category===category);
 const ranked=formats.map(f=>({format:f.id,weight:preference(votes.find(v=>v.feature===f.id))})).sort((a,b)=>b.weight-a.weight);
 const total=votes.reduce((n,v)=>n+v.approved+v.rejected,0);
 // A channel can repeat its strongest observed example after a few comparable public posts.
 // Use the reported metric directly. No predicted scores or pooling across accounts.
 if(channel){
  const rows=db.all<{format:FormatId;title:string;engaged:number}>(`SELECT p.format,v.title,a.engaged FROM video_observations a
   JOIN videos v ON a.video=v.id JOIN previews p ON p.video_id=v.id JOIN channels c ON v.channel_id=c.id
   WHERE v.status='published' AND v.channel_id=? AND c.tokens IS NOT NULL AND c.yt_id=a.owner AND p.category=?
   AND p.asset_id IS NOT NULL AND a.hours=72 AND a.observed>=? ORDER BY a.engaged DESC,v.id DESC`,channel,category,new Date(Date.now()-28*864e5).toISOString());
  if(rows.length>=4&&new Set(rows.map(r=>r.format)).size>=2&&rows[0].engaged>0&&rows[0].engaged>rows[1].engaged){
   const best=rows[0];
   return {format:best.format,reason:'Highest reported engaged views at the 72-hour check on this channel — '+best.title+' ('+best.engaged+'). Try another original take.'};
  }
 }
 if(!total)return {format:'pov-twist' as FormatId,reason:'No editorial history yet. Try a POV twist.'};
 const unseen=ranked.find(r=>!votes.some(v=>v.feature===r.format));
 if(unseen&&(total%4===0||ranked[0].weight<=0))return {format:unseen.format,reason:'Try a format you have not reviewed yet.'};
 return {format:ranked[0].format,reason:'Based on your recent approvals and rejections for this category.'};
}
export function recordVote(db:Db,id:number,yes:boolean){
 const row=db.get<{category:string;feature:string}>(`SELECT p.category,CASE WHEN p.category='clips' THEN s.kind||':'||s.ext_id ELSE p.format END feature
 FROM previews p LEFT JOIN moments m ON p.moment_id=m.id LEFT JOIN vods v ON m.vod_id=v.id LEFT JOIN sources s ON v.source_id=s.id
 WHERE p.id=? AND (p.asset_id IS NOT NULL OR p.moment_id IS NOT NULL) AND p.status IN ('review','approved')`,id);
 if(row?.feature)db.run('INSERT OR REPLACE INTO editorial_votes(preview,category,feature,vote) VALUES(?,?,?,?)',id,row.category,row.feature,yes?1:-1);
}
export function observe(db:Db,id:string,channel:number,owner:string,now:number,engaged:number){
 if(!Number.isSafeInteger(engaged)||engaged<0)return;
 const v=db.get<{id:number;published_at:string}>(`SELECT id,published_at FROM videos WHERE yt_video_id=? AND channel_id=? AND status='published' AND published_at IS NOT NULL`,id,channel);
 if(!v)return;
 const age=(now-Date.parse(v.published_at))/36e5;
 for(const hours of [24,72,168])if(age>=hours&&age<hours+4)
  db.run('INSERT OR IGNORE INTO video_observations(video,owner,hours,engaged,observed) VALUES(?,?,?,?,?)',v.id,owner,hours,engaged,new Date(now).toISOString());
}
