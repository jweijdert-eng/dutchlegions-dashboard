// Schermafdrukken van het nieuwe jasje (startpagina + een paar menu-pagina's).
import { chromium } from 'playwright-core'
import fs from 'fs'
const APP = 'http://localhost:8081'
const SHOT = new URL('../.verify-shots/', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'); fs.mkdirSync(SHOT, { recursive: true })
const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
const CHAR = 1831618559
const JWT = 'x.' + b64u({ scp: [], exp: Math.floor(Date.now() / 1000) + 7200, name: 'Test', sub: 'CHARACTER:EVE:' + CHAR }) + '.y'
const json = (r, body) => r.fulfill({ status: 200, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify(body) })

const zk = await fetch('https://zkillboard.com/api/corporationID/98652891/', { headers: { 'User-Agent': 'dashboard-verify/1.0' } }).then(r => r.json()).catch(() => [])

const b = await chromium.launch({ channel: 'msedge', headless: true })
const ctx = await b.newContext({ viewport: { width: 1600, height: 1000 } })
await ctx.addInitScript(({ jwt, id }) => localStorage.setItem('eve_tokens', JSON.stringify([{ accessToken: jwt, refreshToken: 'f', expiresAt: Date.now() + 7200000, characterId: id, characterName: 'brandweer denhelder' }])), { jwt: JWT, id: CHAR })
await ctx.route('**/api/*.php*', r => json(r, {}))
await ctx.route('**/api/roles.php*', r => json(r, { me: 'admin' }))
await ctx.route('**/api/zkill.php*', r => json(r, zk))
await ctx.route('**esi.evetech.net/**', async r => {
  const u = r.request().url()
  if (/\/killmails\/|\/universe\/names|\/characters\/affiliation|\/corporations\/\d+\/\?|\/alliances\/\d+\/\?/.test(u)) return r.continue()
  if (/\/characters\/\d+\/wallet\/\?/.test(u)) return json(r, 18420000000)
  if (/\/characters\/\d+\/\?/.test(u)) return json(r, { name: 'brandweer denhelder', corporation_id: 98652891, alliance_id: 99009163, birthday: '2010-09-29T17:04:00Z', security_status: 0.4 })
  if (/\/status\//.test(u)) return json(r, { players: 21432, server_version: '1', start_time: new Date().toISOString() })
  return json(r, [])
})
ctx.on('weberror', e => console.log('PAGINAFOUT:', e.error().message))

for (const [route, naam, wacht] of [['/', 'jasje-dashboard', 3500], ['/market', 'jasje-market', 2500], ['/sov-timer', 'jasje-sov', 2500], ['/settings', 'jasje-settings', 2000]]) {
  const p = await ctx.newPage()
  p.on('pageerror', e => console.log('PAGINAFOUT', route, e.message))
  await p.goto(APP + route, { waitUntil: 'domcontentloaded' }).catch(() => {})
  await p.waitForTimeout(wacht)
  if (route === '/') await p.waitForSelector('text=LIVE KILLFEED', { timeout: 8000 }).catch(() => console.log('killfeed niet gevonden'))
  if (route === '/') { await p.waitForTimeout(6000); await p.evaluate(() => document.querySelector('.dl-agenda-row')?.scrollIntoView({ block: 'center' })); await p.waitForTimeout(800) }
  await p.screenshot({ path: `${SHOT}${naam}.png`, fullPage: route === '/' })
  await p.close()
  console.log('geschoten:', naam)
}
await b.close()
