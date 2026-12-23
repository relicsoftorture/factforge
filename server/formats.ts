import {z} from 'zod';
import {isoSeconds} from './finder.ts';
export const formats=[
 {id:'situational',name:'Situational meme',description:'A recurring phrase introduces a short visual gag or reversal.',pattern:/\bin this town\b|\bin this game\b|\bin this server\b|\bonly in\b/i,hook:'In this little town, every shortcut has a catch',payoff:'The checkpoint sent me straight back home.'},
 {id:'pov-twist',name:'POV • twist',description:'Establish a situation, then reveal the unexpected outcome.',pattern:/\bpov\b|\bwhen you\b/i,hook:'POV: the shortcut looks completely safe',payoff:'Apparently, the floor has other plans.'},
 {id:'expectation',name:'Expectation vs reality',description:'Contrast a promise with the actual outcome.',pattern:/expectation.{0,20}reality|\bvs reality\b|\bwhat i expected\b/i,hook:'The plan: take the shortcut',payoff:'The reality: back to the start.'},
 {id:'reveal',name:'Wait for the reveal',description:'A clear setup followed by a visual payoff.',pattern:/wait (for it|until)|watch (what happens|the end)|plot twist/i,hook:'That checkpoint looks harmless',payoff:'Wait… it was the EXIT button?!'},
 {id:'loop',name:'Looping gag',description:'An ending that connects back to the setup.',pattern:/\bon repeat\b|\bperfect loop\b|\blooped\b|\bagain\?\b/i,hook:'Just one more attempt…',payoff:'Back to exactly where we started.'},
] as const;
export type FormatId=typeof formats[number]['id'];
export const recipe=z.enum(['situational','pov-twist','expectation','reveal','loop']);
export type Reference={id:string;title:string;channel:string;publishedAt:string;views:number};
export function groupFormats(rows:Reference[]){
 const known=formats.map(f=>({id:f.id,name:String(f.name),description:String(f.description),examples:rows.filter(r=>f.pattern.test(r.title)).slice(0,8)})).filter(f=>f.examples.length);
 const phrases=new Map<string,Reference[]>(),generic=new Set(['roblox','minecraft','fortnite','shorts','viral','trending','funny','gaming','game','video','best','official','2026','2027','clip','clips','part','new','the','and','you','this','that','with','what','how','for','from']);
 for(const r of rows.filter(r=>!formats.some(f=>f.pattern.test(r.title)))){
   const words=r.title.toLowerCase().replace(/#\w+/g,' ').match(/[\p{L}\p{N}]+/gu)??[];
   for(const n of [5,4,3])for(let i=0;i+n<=words.length;i++){
     const w=words.slice(i,i+n);if(w.filter(x=>!generic.has(x)&&x.length>2).length<2)continue;
     const phrase=w.join(' ');if(phrase.length>65)continue;
     const hits=phrases.get(phrase)??[];if(!hits.some(x=>x.id===r.id))hits.push(r);phrases.set(phrase,hits);
   }
 }
 const recurring=[...phrases].filter(([,hits])=>new Set(hits.map(x=>x.channel)).size>=3).sort((a,b)=>b[1].length-a[1].length||b[0].length-a[0].length);
 const picked:string[]=[];
 for(const [phrase,hits] of recurring){if(picked.some(x=>x.includes(phrase)||phrase.includes(x)))continue;known.push({id:'situational',name:'Recurring phrase: '+phrase,description:'Repeated wording across recent title examples. Inspect the videos before choosing a visual format.',examples:hits.slice(0,8)});picked.push(phrase);if(picked.length>=3)break;}
 return known;
}
/** Official metadata only; never downloads or labels the exact video/audio format from titles alone. */
export async function searchFormats(key:string,query:string,fetcher:typeof fetch=fetch){
 if(!key)throw Error('Add your free Google API key in Settings to search YouTube references.');
 const api=async(path:string,params:Record<string,string>)=>{
  const r=await fetcher('https://www.googleapis.com/youtube/v3/'+path+'?'+new URLSearchParams(params),{headers:{'x-goog-api-key':key},signal:AbortSignal.timeout(20000),redirect:'error'});
  if(!r.ok)throw Error('YouTube search returned HTTP '+r.status);
  return r.json();
 };
 const result=await api('search',{part:'id',q:query,type:'video',videoDuration:'short',order:'viewCount',publishedAfter:new Date(Date.now()-7*864e5).toISOString(),maxResults:'50',safeSearch:'strict'});
 const ids=[...new Set<string>((result.items??[]).map((i:any)=>i.id?.videoId).filter((x:any)=>typeof x==='string'&&/^[\w-]{11}$/.test(x)))];
 if(!ids.length)return [];
 const details=await api('videos',{part:'snippet,statistics,contentDetails',id:ids.join(',')});
 const rows:Reference[]=(details.items??[]).filter((x:any)=>{const sec=isoSeconds(x.contentDetails?.duration??'');return sec>0&&sec<=180&&typeof x.snippet?.title==='string'}).map((x:any)=>({id:x.id,title:x.snippet.title,channel:x.snippet.channelTitle,publishedAt:x.snippet.publishedAt,views:Number(x.statistics?.viewCount??0)}));
 return groupFormats(rows);
}
