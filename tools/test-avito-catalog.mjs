import assert from 'node:assert/strict'
import {catalog} from '../src/avito-catalog.js'
const run=()=>catalog({AVITO_USER_ID:'42'},1,async()=>'test')
global.fetch=async()=>Response.json({id:43})
assert.equal((await run()).error,'account')
global.fetch=async url=>url.includes('self')?Response.json({id:42,name:'demo',phone:'private'}):Response.json({resources:[{id:1,title:'test',private:'private'}]})
const r=await run()
assert.equal(r.verified,true)
assert.equal(r.listings.length,1)
assert(!JSON.stringify(r).includes('private'))
global.fetch=async()=>new Response(null,{status:403})
assert.equal((await run()).listings,null)
global.fetch=async (url,opts)=>{
 assert.equal(opts.redirect,'manual')
 if(url.includes('self'))return Response.json({id:42})
 return url.includes('items/?')?Response.json({resources:[]}):new Response(null,{status:301})
}
assert.deepEqual((await run()).listings,[])
