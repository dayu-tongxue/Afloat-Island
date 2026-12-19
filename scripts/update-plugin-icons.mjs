import fs from 'node:fs';
const read=f=>JSON.parse(fs.readFileSync(f,'utf8').replace(/^\ufeff/,''));const write=(f,p)=>fs.writeFileSync(f,JSON.stringify(p,null,2));
for(const [id,output] of [['afloat-tools.link-collector','Afloat-Link-Collector-1.0.17.island-plugin'],['afloat-tools.network-traffic','afloat-tools.network-traffic-1.1.1.island-plugin']]){
 const folder=`plugins/${id}`;
 const manifest=read(`${folder}/manifest.json`);
 manifest.entryHtml=fs.readFileSync(`${folder}/index.html`,'utf8');
 manifest.iconPng=fs.readFileSync(`${folder}/icon.png`).toString('base64');
 write(`release-resources/${output}`,manifest);
}
for(const version of ['1.0.14','1.0.15']){const path=`release-resources/Afloat-Link-Collector-${version}.island-plugin`;const old=read(path);old.iconPng=fs.readFileSync('plugins/afloat-tools.link-collector/icon.png').toString('base64');write(path,old);}
