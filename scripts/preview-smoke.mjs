import {createApp} from '../server/app.ts';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const dataDir=mkdtempSync(join(tmpdir(),'factforge-preview-'));
const {app,db,previews}=await createApp({dataDir,port:4600,demo:false});
const post=(path,payload)=>app.inject({method:'POST',url:'/api/'+path,headers:{host:'localhost:4600','content-type':'application/json'},payload});
try {
 const id=previews.enqueue((await import('../server/preview.ts')).previewInput.parse({}));
 await previews.render(id);
 assert.equal(previews.get(id).status,'review',previews.get(id).note);
 assert.equal(db.all('select * from videos').length,0);
 assert.equal((await post('format/'+id+'/decision',{action:'approve'})).statusCode,200);
 assert.equal(db.all('select * from videos').length,0);
 console.log('Approved local MP4:',previews.file(id),previews.get(id).report);
}finally{await app.close();db.close();}
