import {copyFileSync,existsSync,mkdirSync,rmSync,renameSync} from 'node:fs';
import {join,resolve,sep} from 'node:path';
import type {Db,ChannelRow,MomentRow} from './db.ts';
import {renderFormat,renderClip,wordCaptions,probe,loudness,pickWindow} from './render.ts';
import {quality,digest} from './studio.ts';
import {formats,recipe,type FormatId} from './formats.ts';
import {z} from 'zod';
import type {Word} from './moments.ts';
import {preferences,preference,recordVote} from './feedback.ts';
import {tooSimilar} from './similarity.ts';

export const previewInput=z.strictObject({
 category:z.enum(['memes','screen']).default('memes'),
 format:recipe.default('pov-twist'),asset:z.number().int().positive().nullable().default(null),
 hook:z.string().trim().max(85).default(''),payoff:z.string().trim().max(85).default(''),
 title:z.string().trim().max(100).default(''),length:z.number().min(6).max(25).default(12),
 start:z.number().min(0).nullable().default(null),mute:z.boolean().default(true)
});
export const releaseInput=z.strictObject({channel:z.number().int().positive(),visibility:z.enum(['private','unlisted','public']).default('private'),kids:z.boolean().default(false),synthetic:z.boolean().default(false)});
export type PreviewInput=z.infer<typeof previewInput>;
type Asset={id:number;name:string;file:string;rights:string;duration:number;created_at:string};
type Preview={id:number;category:'memes'|'screen'|'clips';moment_id:number|null;format:FormatId;asset_id:number|null;hook:string;payoff:string;title:string;length:number;start:number|null;mute:number;status:string;note:string|null;digest:string|null;report:string|null;video_id:number|null;created_at:string};
export class PreviewError extends Error{statusCode=409;}
export function previewRows(db:Db){
 return db.all<Preview>('SELECT * FROM previews ORDER BY id DESC LIMIT 100').map(({digest,report,...p})=>({...p,report:report?JSON.parse(report) as {visual?:string|null;warnings:string[];duration:number;width:number;height:number}:null,release:p.video_id?db.get<{status:string;channel_id:number;note:string|null}>('SELECT status,channel_id,note FROM videos WHERE id=?',p.video_id)??null:null}));
}
export const previewAssets=(db:Db)=>db.all<Omit<Asset,'file'>>('SELECT id,name,rights,duration,created_at FROM preview_assets ORDER BY id DESC LIMIT 100');
export function createPreviews(db:Db,dataDir:string,inspect?: (file:string,start:number,length:number)=>Promise<string|null>){
 const root=resolve(dataDir,'previews'),videos=resolve(dataDir,'videos'),assets=resolve(dataDir,'assets');
 mkdirSync(root,{recursive:true});mkdirSync(videos,{recursive:true});
 let running=false;
 const file=(id:number)=>join(root,id+'.mp4');
 const get=(id:number)=>{const p=db.get<Preview>('SELECT * FROM previews WHERE id=?',id);if(!p)throw new PreviewError('Preview no longer exists');return p;};
 const assetOf=(id:number)=>{const asset=db.get<Asset>('SELECT * FROM preview_assets WHERE id=?',id);if(!asset)throw new PreviewError('Recording no longer exists');const path=resolve(assets,asset.file);if(!path.startsWith(assets+sep)||!existsSync(path))throw new PreviewError('Recording file is missing');return {asset,path};};
 async function register(name:string,saved:string,rights:string){
  const info=await probe(join(assets,saved));
  if(!info.width||info.duration<6)throw new PreviewError('A video of at least six seconds is required');
  return db.insert('preview_assets',{name,file:saved,rights,duration:info.duration,created_at:new Date().toISOString()});
 }
 function enqueue(input:PreviewInput){
  const f=formats.find(x=>x.id===input.format)!;
  if(db.get('SELECT id FROM previews WHERE status IN (\'queued\',\'rendering\') LIMIT 1'))throw new PreviewError('Wait for the current preview to finish.');
  if(input.asset){const {asset}=assetOf(input.asset);if(input.start!==null&&input.start+input.length>asset.duration+0.05)throw new PreviewError('The selected clip exceeds the recording duration.');}
  if(input.category==='screen'&&(!input.asset||!input.hook||!input.payoff))throw new PreviewError('Screen commentary requires authorized footage and your original analysis in both captions.');
  const hook=input.hook||f.hook,payoff=input.payoff||f.payoff;
  if(input.asset&&(!input.hook||!input.payoff))throw new PreviewError('Enter original setup and payoff captions for your footage.');
  return db.insert('previews',{category:input.category,format:f.id,asset_id:input.asset,hook,payoff,title:input.title||hook.slice(0,100),length:input.length,start:input.start,mute:Number(input.mute),status:'queued',created_at:new Date().toISOString()});
 }
 function clipSource(id:number){
  const m=db.get<MomentRow & {file:string;source:string;rights:string;url:string|null;seconds:number}>(`SELECT m.*,v.file,v.url,v.seconds,s.name source,s.note rights FROM moments m JOIN vods v ON v.id=m.vod_id JOIN sources s ON s.id=v.source_id WHERE m.id=? AND m.status='picked' AND v.dug_at IS NOT NULL AND s.allowed=1 AND s.kind!='campaign' AND s.campaign_id IS NULL AND v.file IS NOT NULL`,id);
  if(!m)throw new PreviewError('Only evaluated moments from permitted local recordings can be previewed.');
  const source=resolve(dataDir,m.file),root=resolve(dataDir);
  if(![resolve(root,'vods'),resolve(root,'assets')].some(dir=>source.startsWith(dir+sep))||!existsSync(source))throw new PreviewError('Recording is missing.');
  if(m.end-m.start<6||m.end-m.start>59||m.start<0||m.end>m.seconds+0.1)throw new PreviewError('Moment must be 6–59 seconds inside the recording.');
  return {...m,sourcePath:source};
 }
 function enqueueMoment(id?:number){
  if(db.get("SELECT id FROM previews WHERE status IN ('queued','rendering')"))throw new PreviewError('Wait for the current preview to finish.');
  const eligible=db.all<{id:number;feature:string;score:number;heard:number}>(`SELECT m.id,s.kind||':'||s.ext_id feature,m.score,m.words IS NOT NULL heard FROM moments m JOIN vods v ON v.id=m.vod_id JOIN sources s ON s.id=v.source_id WHERE m.status='picked' AND v.dug_at IS NOT NULL AND s.allowed=1 AND s.kind!='campaign' AND s.campaign_id IS NULL AND v.file IS NOT NULL AND (?!=0 OR v.published_at>=?)
    AND NOT EXISTS(SELECT 1 FROM moments other JOIN videos x ON x.moment_id=other.id WHERE other.vod_id=m.vod_id AND other.start<m.end AND other.end>m.start)
    AND NOT EXISTS(SELECT 1 FROM moments other JOIN previews p ON p.moment_id=other.id WHERE other.vod_id=m.vod_id AND other.start<m.end AND other.end>m.start AND (p.status!='rejected' OR ?=0))
    ORDER BY (m.words IS NOT NULL) DESC,m.score DESC,v.published_at DESC,m.id`,id??0,new Date(Date.now()-7*864e5).toISOString(),id??0);
  const votes=new Map(preferences(db).filter(v=>v.category==='clips').map(v=>[v.feature,preference(v)]));
  // Modest tie adjustment, bounded to less than half a point per creator.
  const rank=(m:typeof eligible[number])=>m.score+0.45*(votes.get(m.feature)??0);
  eligible.sort((a,b)=>b.heard-a.heard||rank(b)-rank(a));
  if(id&&!eligible.some(m=>m.id===id))throw new PreviewError('Moment is unavailable or overlaps a previously selected clip.');
  let m:ReturnType<typeof clipSource>|undefined;
  for(const candidate of eligible.filter(x=>!id||x.id===id)){try{m=clipSource(candidate.id);break}catch(e){if(id)throw e;}}
  if(!m)throw new PreviewError('No eligible evaluated recording is available.');
  const headline=(m.title||m.note||m.source+' highlight').slice(0,85);
  return db.insert('previews',{category:'clips',moment_id:m.id,format:'reveal',hook:headline,payoff:'',title:headline,length:m.end-m.start,start:m.start,mute:0,status:'queued',created_at:new Date().toISOString()});
 }
 function recover(){db.run("UPDATE previews SET status='failed',note='Render interrupted. Retry to generate again.' WHERE status IN ('queued','rendering')");}
 async function render(id:number){
  if(running) return;
  if(!db.run("UPDATE previews SET status='rendering',note=NULL WHERE id=? AND status='queued'",id).changes)return;
  running=true;const p=get(id),out=file(id),partial=join(root,id+'.part.mp4');
  try{
   let visual:string|null=null,warning:string|null=null;
   let source:string|undefined,start=0,length=p.asset_id?p.length:12,rights='Original procedural demo generated by FactForge.';
   if(p.asset_id){const {asset,path}=assetOf(p.asset_id);source=path;rights=asset.rights;length=Math.min(p.length,asset.duration);
    start=p.start??(asset.duration<=90&& (await probe(path)).hasAudio ? pickWindow(await loudness(path),Math.ceil(length),[])??0:0);
    start=Math.max(0,Math.min(start,asset.duration-length));
   }
   if(p.moment_id){
    const m=clipSource(p.moment_id);start=p.start!;length=p.length;rights=m.rights||'Creator permission recorded in Streamers.';
    if(start!==m.start||Math.abs(start+length-m.end)>0.001)throw new PreviewError('Moment changed. Reject this preview and generate a new one.');
    if(inspect){
     try{visual=await inspect(m.sourcePath,start,length);}
     catch{warning='Visual check unavailable or inconclusive. Review the action manually.';}
     if(get(id).status!=='rendering')return;
     clipSource(p.moment_id);
    }
    await renderClip({source:m.sourcePath,start,length,headline:p.hook,framing:'Whole picture',captions:wordCaptions(m.words?JSON.parse(m.words):[],start,length),style:0,out:partial,workDir:join(dataDir,'work')});
   }else await renderFormat({source,start,length,hook:p.hook,payoff:p.payoff,mute:source?!!p.mute:false,out:partial,workDir:join(dataDir,'work')});
   const qc=await quality(partial);
   if(get(id).status!=='rendering'){rmSync(partial,{force:true});return;}
   if(p.moment_id)clipSource(p.moment_id);
   renameSync(partial,out);
   db.update('previews',id,{status:'review',digest:qc.hash,report:JSON.stringify({...qc,rights,format:p.format,start,asset:p.asset_id,originalDemo:!source&&!p.moment_id,category:p.category,moment:p.moment_id,visual}),start,length,note:warning});
  }catch(e){rmSync(partial,{force:true});if(get(id).status==='rendering')db.update('previews',id,{status:'failed',note:(e as Error).message});}
  finally{running=false;}
 }
 function decision(id:number,action:'approve'|'reject'|'retry'){
  const p=get(id);
  if(action==='retry'){
   if(p.status!=='failed'||running||db.get("SELECT id FROM previews WHERE status IN ('queued','rendering')"))throw new PreviewError('Cannot retry right now.');
   db.update('previews',id,{status:'queued',note:null});return;
  }
  if(!(action==='approve'?p.status==='review':['review','approved','failed'].includes(p.status)))throw new PreviewError('This preview has already moved on.');
  if(action==='approve'&&p.moment_id)clipSource(p.moment_id);
  if(action==='approve'&&(!p.digest||!existsSync(file(id))))throw new PreviewError('The rendered preview is missing.');
  db.transaction(()=>{recordVote(db,id,action==='approve');db.update('previews',id,{status:action==='approve'?'approved':'rejected'});});
 }
 async function assign(id:number,release:z.infer<typeof releaseInput>){
  const p=get(id);
  if(p.status!=='approved'||p.video_id||!p.digest)throw new PreviewError('Approve the rendered preview first.');

  const c=db.get<ChannelRow>('SELECT * FROM channels WHERE id=?',release.channel);
  if(!c||!c.tokens||!c.yt_id||c.export_only||c.mode==='paused'||c.problem)throw new PreviewError('Choose a linked, active YouTube channel with local export disabled.');
  if(!existsSync(file(id))||await digest(file(id))!==p.digest)throw new PreviewError('Preview changed or disappeared. Generate again.');
  let copied:string|undefined;
  try{return db.transaction(()=>{
   const latest=get(id);if(latest.status!=='approved'||latest.video_id)throw new PreviewError('This preview was already assigned.');
   const target=db.get<ChannelRow>('SELECT * FROM channels WHERE id=?',release.channel);
   if(!target||target.yt_id!==c.yt_id||!target.tokens||target.export_only||target.mode==='paused'||target.problem)throw new PreviewError('The selected channel changed. Select again.');
   if(db.get('SELECT video FROM audit WHERE digest=?',p.digest!))throw new PreviewError('This exact video was already assigned to a channel.');
   const clip=p.moment_id?clipSource(p.moment_id):null;
   if(clip&&(clip.start!==p.start||Math.abs(clip.end-clip.start-p.length)>0.001||db.get('SELECT x.id FROM videos x JOIN moments m ON m.id=x.moment_id WHERE m.vod_id=? AND m.start<? AND m.end>?',clip.vod_id,clip.end,clip.start)))throw new PreviewError('Moment changed or has already been used.');
   const words:Word[]=clip?.words?JSON.parse(clip.words):[];
   const spoken=clip?words.filter(w=>w.start>=clip.start&&w.start<clip.end).map(w=>w.text).join(' '):'';
   if(spoken.split(/\s+/).length>=12&&tooSimilar(spoken,db.all<{text:string}>("SELECT script text FROM videos WHERE category IN ('clips','campaigns') AND status NOT IN ('failed','rejected') AND script!=''")))throw new PreviewError('A substantially matching transcript is already queued or posted.');
   const at=new Date().toISOString(),id2=db.insert('videos',{channel_id:c.id,status:'ready',category:p.category,moment_id:p.moment_id,title:p.title,description:clip?p.hook+'\nFrom '+clip.source+': '+(clip.url??''):p.hook+'\n'+p.payoff,script:clip?spoken:p.hook+' '+p.payoff,tags:'[]',choices:JSON.stringify(clip?{source:clip.source,framing:'Whole picture'}:{format:p.format}),visibility:release.visibility,kids:+release.kids,synthetic:+release.synthetic,publish_at:at,created_at:at});
   copied=join(videos,id2+'.mp4');copyFileSync(file(id),copied);
   db.update('videos',id2,{file:copied});
   db.insert('audit',{video:id2,digest:p.digest!,report:p.report??'{}'});
   db.update('previews',id,{status:'assigned',video_id:id2});return id2;
  });}catch(e){if(copied)rmSync(copied,{force:true});throw e;}
 }
 return {get,file,assetOf,register,enqueue,enqueueMoment,recover,render,decision,assign};
}
