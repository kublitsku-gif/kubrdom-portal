import {livePresets} from './worker.mjs'
import {bundle} from './web-build.mjs'
import assert from 'node:assert/strict'
const source=bundle()
const {default:app}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
const get=path=>app.fetch(new Request('https://example.org'+path),{})
for(const path of ['/','/zvonilka','/ui.css','/device.js','/app.js','/manifest.webmanifest','/icon.png','/small.png','/version']){
 const r=await get(path)
 assert.equal(r.status,200)
 assert.equal(r.headers.get('cache-control'),'no-store')
 assert((await r.arrayBuffer()).byteLength>10)
}
const client=await (await get('/app.js')).text()
assert.ok(client.includes("live:'GPT-Live 1.2'"))
assert.ok(client.includes('const livePresets='+JSON.stringify(livePresets)))
new Function(client)
assert.ok(client.includes("liveVersion:'1.2'"))
for(const path of ['/worker.mjs','/device.sha256','/web-build.mjs'])assert.equal((await get(path)).status,404)
assert.equal((await app.fetch(new Request('https://example.org/status',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}),{})).status,403)
console.log('PASS web bundle and access checks')
