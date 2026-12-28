export async function catalog(env, page, authorize) {
  const id = String(env.AVITO_USER_ID)
  if (!/^\d+$/.test(id)) return {error:'account'}
  let token
  try { token = await authorize(env) } catch { return {error:'token'} }
  async function read(path) {
    try {
      const r = await fetch('https://api.avito.ru/core/v1/'+path,{
        headers:{Authorization:'Bearer '+token,Accept:'application/json'},
        redirect:'error',signal:AbortSignal.timeout(12000)
      })
      return {status:r.status, data:r.ok ? await r.json() : null}
    } catch { return {status:0} }
  }
  const profile = await read('accounts/self')
  if (profile.data?.id != null && String(profile.data.id)!==id) return {error:'account'}
  const items = await read('items?per_page=50&page='+page)
  const verified = String(profile.data?.id)===id
  const listings = Array.isArray(items.data?.resources)
    ? items.data.resources.map(({id,title,price,status})=>({id,title,price,status})) : null
  return {id, verified, name:verified ? String(profile.data.name||'').slice(0,90) : '',
    profileStatus:profile.status, itemsStatus:items.status, listings, page}
}
