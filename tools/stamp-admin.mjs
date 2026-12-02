// Keep /admin.js for the live-update HEAD probe, but load an immutable filename
// in HTML so a browser/proxy cannot reuse an older cached interface after deploy.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
const dist=new URL('../dist/',import.meta.url);
const bundle=fs.readFileSync(new URL('admin.js',dist));
const sha256=createHash('sha256').update(bundle).digest('hex');
const version=sha256.slice(0,16);
const name='admin.'+version+'.js';
const source=fs.readFileSync(new URL('../public/admin.html',import.meta.url),'utf8');
const script='<script src="admin.js"></script>';
if(!source.includes(script))throw new Error('Admin script reference is missing');
const packed=gzipSync(bundle,{level:9});
const partSize=8*1024;
const partCount=Math.ceil(packed.length/partSize);
const partDir=new URL('admin-parts/'+version+'/',dist);
fs.mkdirSync(partDir,{recursive:true});
for(let part=0;part<partCount;part++){
  fs.writeFileSync(new URL(part+'.bin',partDir),packed.subarray(part*partSize,(part+1)*partSize));
}
const bootstrap=fs.readFileSync(new URL('../public/admin-bootstrap.js',import.meta.url));
const bootName='admin-bootstrap.'+createHash('sha256').update(bootstrap).digest('hex').slice(0,16)+'.js';
const entry='<script src="/'+bootName+'" data-bundle="/'+name+'" data-parts="'+partCount+'" data-sha256="'+sha256+'"></script>';
fs.writeFileSync(new URL(bootName,dist),bootstrap);
fs.writeFileSync(new URL(name,dist),bundle);
const admin=source.replace(script,entry);
fs.writeFileSync(new URL('admin.html',dist),admin);
// /crm — та же панель отдельным приложением на рабочем столе (src/crm-app.js):
// свой манифест, заголовок и иконка, чтобы Android поставил её второй иконкой.
const swaps=[
  ['href="/manifest.webmanifest"','href="/crm.webmanifest"'],
  ['<title>КубрДом — Портал</title>','<title>КубрДом CRM</title>'],
  ['content="#46606e"','content="#2980b9"'],
  ['href="/kubrdom-icon-180.png"','href="/kubrdom-crm-180.png"'],
  ['content="КубрДом"','content="CRM"'],
];
let crm=admin;
for(const [a,b] of swaps){ if(!crm.includes(a))throw new Error('crm.html: no '+a); crm=crm.replace(a,b); }
fs.writeFileSync(new URL('crm.html',dist),crm);
console.log('Admin entry: '+name+' ('+partCount+' recovery parts)');
