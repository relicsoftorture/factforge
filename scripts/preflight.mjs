import {createRequire} from 'node:module';
import {existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const require=createRequire(import.meta.url);
let ff=process.env.FFMPEG_PATH;
if(!ff)try{const file=require('ffmpeg-static');if(file&&existsSync(file))ff=file;}catch{}
try{
 const codecs=execFileSync(ff||'ffmpeg',['-hide_banner','-encoders'],{encoding:'utf8',windowsHide:true});
 if(!codecs.includes('libx264')||!codecs.includes(' aac ')) throw Error('Missing H.264 or AAC encoder');
}catch(e){
 console.error(e.message,'Install FFmpeg with libx264 and AAC, then set FFMPEG_PATH to its executable.');
 process.exit(1);
}
console.log('Video encoders ready.');
