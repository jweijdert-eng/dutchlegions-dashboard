// ESI-foutbudget: gaat er bij het openen met verlopen tokens nog iets met een verlopen
// token naar ESI, en remt de app zelf als de foutteller laag staat?
import { chromium } from 'playwright-core'
const APP = process.env.APP || 'http://localhost:8081'
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
const jwt = (id, naam, expSec) => 'x.' + b64u({
  scp: ['esi-location.read_location.v1', 'esi-location.read_ship_type.v1', 'esi-wallet.read_character_wallet.v1'],
  exp: expSec, name: naam, sub: `CHARACTER:EVE:${id}`, azp: 'test',
}) + '.y'
const decodeExp = (auth) => { try { return JSON.parse(Buffer.from(auth.slice(7).split('.')[1], 'base64url').toString()).exp * 1000 } catch { return null } }

const N = 8
const verlopen = Math.floor(Date.now() / 1000) - 3600
const TOKENS = Array.from({ length: N }, (_, i) => ({
  accessToken: jwt(90000001 + i, `Alt ${i}`, verlopen), refreshToken: `r${i}`,
  expiresAt: verlopen * 1000, characterId: 90000001 + i, characterName: `Alt ${i}`,
}))

async function run(laagBudget, walletVol = false) {
  const b = await chromium.launch({ channel: 'msedge', headless: true })
  const ctx = await b.newContext({ viewport: { width: 1500, height: 1000 } })
  await ctx.addInitScript(({ toks }) => { if (!sessionStorage.getItem('init')) { sessionStorage.setItem('init', '1'); localStorage.setItem('eve_tokens', JSON.stringify(toks)) } }, { toks: TOKENS })
  await ctx.route('**/api/*.php*', r => r.fulfill({ status: 200, headers: { 'content-type': 'application/json' }, body: '{}' }))
  let refreshes = 0
  await ctx.route('**login.eveonline.com/v2/oauth/token', async r => {
    refreshes++
    const rt = new URLSearchParams(r.request().postData() ?? '').get('refresh_token')
    const i = Number(rt.slice(1))
    await new Promise(res => setTimeout(res, 400))
    r.fulfill({ status: 200, headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      access_token: jwt(90000001 + i, `Alt ${i}`, Math.floor(Date.now() / 1000) + 1200), refresh_token: `r${i}`, expires_in: 1200 }) })
  })
  const esi = []
  let eersteLaag = true
  await ctx.route('**esi.evetech.net/**', r => {
    const auth = r.request().headers()['authorization']
    const exp = auth ? decodeExp(auth) : null
    esi.push({ t: Date.now(), expired: exp !== null && exp < Date.now(), url: r.request().url() })
    // Zelfde CORS als de echte ESI, anders ziet de browser de foutteller niet.
    const h = { 'content-type': 'application/json', 'cache-control': 'max-age=5', 'x-esi-error-limit-remain': '90', 'x-esi-error-limit-reset': '30',
      'access-control-allow-origin': '*', 'access-control-expose-headers': 'Retry-After, X-Esi-Error-Limit-Remain, X-Esi-Error-Limit-Reset, X-Pages' }
    if (laagBudget && eersteLaag && auth) { eersteLaag = false; h['x-esi-error-limit-remain'] = '5'; h['x-esi-error-limit-reset'] = '3' }
    if (exp !== null && exp < Date.now()) return r.fulfill({ status: 401, headers: h, body: '{"error":"expired"}' })
    if (walletVol && r.request().url().includes('/wallet/')) return r.fulfill({ status: 429, headers: { ...h, 'retry-after': '60', 'x-ratelimit-group': 'char-wallet' }, body: '{"error":"rate limited"}' })
    r.fulfill({ status: 200, headers: h, body: r.request().url().includes('/wallet/?') ? '1000000' : '[]' })
  })
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message))
  const t0 = Date.now()
  await p.goto(`${APP}/`, { waitUntil: 'domcontentloaded' })
  await p.waitForTimeout(laagBudget ? 7000 : 4000)
  await b.close()
  return { t0, esi, refreshes, errs }
}

const a = await run(false)
console.log(`Openen met ${N} verlopen tokens:`)
console.log('  token-verversingen:', a.refreshes, a.refreshes === N ? 'OK' : 'FOUT')
console.log('  ESI-calls totaal:', a.esi.length)
console.log('  ESI-calls met verlopen token:', a.esi.filter(e => e.expired).length, a.esi.filter(e => e.expired).length === 0 ? 'OK' : 'FOUT')
console.log('  JS-fouten:', a.errs.length ? a.errs : 'geen')

const c = await run(true)
const geauth = c.esi.filter(e => !e.url.includes('/universe/') )
const eerste = geauth[0]?.t ?? 0
const gat = geauth.length > 1 ? Math.max(...geauth.slice(1).map((e, i) => e.t - geauth[i].t)) : 0
console.log('Foutteller laag (5 over, reset 3 s):')
console.log('  ESI-calls:', c.esi.length, '— grootste pauze tussen calls:', gat, 'ms', gat >= 2500 ? 'OK (app remde)' : 'FOUT (geen rem)')
console.log('  calls binnen 2 s na de lage teller:', geauth.filter(e => e.t > eerste && e.t - eerste < 2000).length)
console.log('  JS-fouten:', c.errs.length ? c.errs : 'geen')

const w = await run(false, true)
const wallet = w.esi.filter(e => e.url.includes('/wallet/'))
const rest = w.esi.filter(e => !e.url.includes('/wallet/'))
const laatsteRest = rest.length ? Math.max(...rest.map(e => e.t)) - w.t0 : 0
console.log('Wallet-bucket vol (429, Retry-After 60):')
const herhaald = wallet.length - new Set(wallet.map(e => e.url)).size
console.log('  wallet-calls:', wallet.length, '— waarvan herhaald:', herhaald, herhaald === 0 ? 'OK (geen retry op 429)' : 'FOUT')
console.log('  andere ESI-calls:', rest.length, '— laatste na', laatsteRest, 'ms', rest.length > 20 && laatsteRest < 3500 ? 'OK (site loopt door)' : 'FOUT')
