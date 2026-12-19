import fs from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('.',import.meta.url));
for(const id of ['afloat-tools.network-traffic','afloat-tools.link-collector']){
 const dir=join(root,id);
 const m=JSON.parse(fs.readFileSync(join(dir,'manifest.json'),'utf8'));
 if(m.id!==id||!/^\d+\.\d+\.\d+$/.test(m.version))throw Error(id);
 m.entryHtml=fs.readFileSync(join(dir,'index.html'),'utf8');
 m.iconPng=fs.readFileSync(join(dir,'icon.png')).toString('base64');
 fs.mkdirSync(join(root,'output'),{recursive:true});
 fs.writeFileSync(join(root,'output',id+'-'+m.version+'.island-plugin'),JSON.stringify(m,null,2));
}
