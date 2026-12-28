export async function catalog(env, page, authorize) {
  const id = String(env.AVITO_USER_ID)
  if (!/^\d+$/.test(id)) return {error:'account'}
  let token
  try { token = await authorize(env) } catch { return {error:'token'} }
  async function read(path) {
    try {
      const r = await fetch('https://api.avito.ru/core/v1/'+path,{
        headers:{Authorization:'Bearer '+token,Accept:'application/json'},
        redirect:'manual',signal:AbortSignal.timeout(12000)
      })
      if (!r.ok) return {status:r.status}
      try {return {status:r.status, data:JSON.parse((await r.text()).replace(/^\uFEFF/,''))}}
      catch {return {status:'invalid-json-'+r.status}}
    } catch (e) { return {status:e?.name==='TimeoutError'?'timeout':'network'} }
  }
  let profile = await read('accounts/self')
  if ([301,302,307,308,404].includes(profile.status)) profile=await read('accounts/self/')
  if (profile.data?.id != null && String(profile.data.id)!==id) return {error:'account'}
  let items = await read('items?per_page=50&page='+page)
  if ([301,302,307,308,404].includes(items.status)) items=await read('items/?per_page=50&page='+page)
  const verified = String(profile.data?.id)===id
  const listings = Array.isArray(items.data?.resources)
    ? items.data.resources.map(({id,title,price,status})=>({id,title,price,status})) : null
  return {id, verified, name:verified ? String(profile.data.name||'').slice(0,90) : '',
    profileStatus:profile.status, itemsStatus:items.status, listings, page}
}
