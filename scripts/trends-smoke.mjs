import {createApp} from '../server/app.ts';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dataDir=mkdtempSync(join(tmpdir(),'factforge-trends-'));
const {app,engine,db,settings}=await createApp({dataDir,port:4600,demo:false});
try{
 settings.save({autopilot:true});
 db.insert('channels',{name:'Live lab',role:'lab',niche:'Global',mode:'review',export_only:1,per_day:1,categories:'["trends"]',created_at:new Date().toISOString()});
 await engine.runJob('trends');
 console.table(db.all('select topic,score,traffic,regions,angle from trends join research on trend=trends.id order by score desc,traffic desc limit 15'));
 console.table(db.all('select title,publish_at,status from videos order by publish_at'));
 console.log(engine.schedule().find(j=>j.name==='trends'));
 console.log(db.all('select message from events'));
 if(!db.get('select id from trends limit 1'))process.exitCode=1;
}finally{await app.close();db.close();rmSync(dataDir,{recursive:true,force:true});}
