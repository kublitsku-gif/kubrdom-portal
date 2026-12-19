import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {livePresets} from './worker.mjs'
export function bundle(){
 const types={'index.html':'text/html','app.js':'text/javascript','device.js':'text/javascript','ui.css':'text/css','manifest.webmanifest':'application/manifest+json','icon.png':'image/png','small.png':'image/png'}
 const files={}
 for(const [name,type] of Object.entries(types))files['/'+name]=[type,readFileSync(new URL('./web/'+name,import.meta.url),type==='image/png'?'base64':'utf8')]
 files['/app.js'][1]='const livePresets='+JSON.stringify(livePresets)+';\n'+files['/app.js'][1]
 const version=createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0,16)
 files['/version']=['text/plain',version]
 files['/device.js'][1]='window.webVersion='+JSON.stringify(version)+';\n'+files['/device.js'][1]
 const worker=readFileSync(new URL('./worker.mjs',import.meta.url),'utf8')
 return worker.replace('const siteFiles={}',()=> 'const siteFiles='+JSON.stringify(files))
}
