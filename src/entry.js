import { WorkerEntrypoint } from 'cloudflare:workers'
import portal, { avitoToken } from './worker.js'
import { catalog } from './avito-catalog.js'
export default portal

// Only available through an explicit named service binding.
export class AvitoCatalog extends WorkerEntrypoint {
  async fetch(req) {
    const page = Number(new URL(req.url).searchParams.get('page'))
    if (req.method !== 'GET' || !Number.isInteger(page) || page < 1 || page > 100)
      return new Response(null, {status:400})
    const result = await catalog(this.env, page, avitoToken)
    return Response.json(result, {headers:{'Cache-Control':'no-store'}})
  }
}
