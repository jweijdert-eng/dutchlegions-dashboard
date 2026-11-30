import { useEffect, useRef, useState } from 'react'
import { getKillmailDetail, resolveNames, type Killmail } from '../api/esi'

const CORP_ID = 98652891   // Dutch Legions
const MAX = 8
const POLL_MS = 3 * 60_000

const KLEUR = { corp: '#5fe08f', vriend: '#8fb4ff', vijand: '#ff7b7b' }

interface ZkbKill { killmail_id: number; zkb?: { hash: string; totalValue?: number } }
interface Item { km: Killmail; value: number; loss: boolean; nieuw: boolean }

function fmtISK(v: number) {
  if (v >= 1e9) return `${(v / 1e9).toFixed(2).replace('.', ',')}B`
  if (v >= 1e6) return `${Math.round(v / 1e6)}M`
  if (v >= 1e3) return `${Math.round(v / 1e3)}K`
  return `${Math.round(v)}`
}
function ago(iso: string) {
  const s = Math.max(0, (Date.now() - +new Date(iso)) / 1000)
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min`
  if (s < 86400) return `${Math.round(s / 3600)} u`
  return `${Math.round(s / 86400)} d`
}

/** Kleur van een piloot: groen = eigen corp, blauw = vocht aan onze kant, rood = vijand. */
function kleur(corpId: number | undefined, onzeKant: boolean) {
  if (corpId === CORP_ID) return KLEUR.corp
  return onzeKant ? KLEUR.vriend : KLEUR.vijand
}

/** Live corp-killfeed voor het dashboard: nieuwste kills/verliezen, nieuwe regels schuiven naar binnen. */
export default function DashKillFeed() {
  const [items, setItems] = useState<Item[]>([])
  const [names, setNames] = useState<Map<number, string>>(new Map())
  const [loading, setLoading] = useState(true)
  const seen = useRef<Map<number, Item>>(new Map())
  const eerste = useRef(true)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const list: ZkbKill[] = await fetch(`/api/zkill.php?feed=1&type=corporationID&id=${CORP_ID}`).then(r => r.json())
        if (!Array.isArray(list)) return
        const recent = list.filter(k => k.zkb?.hash).slice(0, MAX)
        const out: Item[] = []
        for (const k of recent) {
          const known = seen.current.get(k.killmail_id)
          if (known) { out.push({ ...known, nieuw: false }); continue }
          const km = await getKillmailDetail(k.killmail_id, k.zkb!.hash)
          if (!km) continue
          const it: Item = { km, value: k.zkb!.totalValue ?? 0, loss: km.victim.corporation_id === CORP_ID, nieuw: !eerste.current }
          seen.current.set(k.killmail_id, it)
          out.push(it)
        }
        if (cancelled) return
        const ids = new Set<number>()
        for (const it of out) {
          ids.add(it.km.victim.ship_type_id)
          ids.add(it.km.solar_system_id)
          if (it.km.victim.character_id) ids.add(it.km.victim.character_id)
          const fb = it.km.attackers.find(a => a.final_blow)
          if (fb?.character_id) ids.add(fb.character_id)
          if (fb?.ship_type_id) ids.add(fb.ship_type_id)
        }
        const nm = await resolveNames([...ids]).catch(() => new Map<number, string>())
        if (cancelled) return
        setNames(nm)
        setItems(out)
        eerste.current = false
      } catch { /* volgende ronde opnieuw */ }
      finally { if (!cancelled) setLoading(false) }
    }
    load()
    const t = setInterval(load, POLL_MS)
    return () => { cancelled = true; clearInterval(t) }
  }, [])

  const naam = (id?: number) => (id ? names.get(id) ?? '…' : '—')

  return (
    <div className="dl-card" style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', overflow: 'hidden' }}>
      <div style={{ flexShrink: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.55rem 0.875rem', borderBottom: '1px solid var(--border)', background: 'var(--surface2)' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.6rem', fontWeight: 700, color: 'var(--text-dim)', letterSpacing: '0.15em' }}>
          <span className="dl-pulse" style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--green)' }} />
          LIVE KILLFEED
        </span>
        <span style={{ display: 'flex', gap: 10, fontSize: '0.58rem' }}>
          <span style={{ color: KLEUR.corp }}>● corp</span>
          <span style={{ color: KLEUR.vriend }}>● bondgenoot</span>
          <span style={{ color: KLEUR.vijand }}>● vijand</span>
        </span>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: '0.5rem 0.6rem', display: 'flex', flexDirection: 'column', gap: 6 }}>
        {loading && items.length === 0 && <div style={{ fontSize: '0.65rem', color: 'var(--text-dim)', padding: '1rem', textAlign: 'center' }}>Kills laden…</div>}
        {!loading && items.length === 0 && <div style={{ fontSize: '0.65rem', color: 'var(--text-dim)', padding: '1rem', textAlign: 'center' }}>Geen recente killmails.</div>}
        {items.map((it, i) => {
          const v = it.km.victim
          const fb = it.km.attackers.find(a => a.final_blow)
          const t = it.km.killmail_time
          return (
            <a key={it.km.killmail_id} href={`https://zkillboard.com/kill/${it.km.killmail_id}/`} target="_blank" rel="noreferrer"
              className={it.nieuw || loading ? 'dl-feed-in' : 'dl-rise'}
              style={{ animationDelay: it.nieuw ? '0s' : `${i * 0.06}s`, display: 'flex', alignItems: 'center', gap: 10, padding: '6px 8px', borderRadius: 10, border: '1px solid var(--border)', textDecoration: 'none', color: 'inherit' }}>
              <span style={{ position: 'relative', flexShrink: 0, width: 38, height: 38 }}>
                <img src={`https://images.evetech.net/types/${v.ship_type_id}/render?size=64`} width={38} height={38} alt=""
                  style={{ display: 'block', borderRadius: 7, border: '1px solid #23264a' }} />
                {v.character_id && (
                  <img src={`https://images.evetech.net/characters/${v.character_id}/portrait?size=32`} width={20} height={20} alt=""
                    style={{ position: 'absolute', right: -5, bottom: -5, borderRadius: '50%', border: '2px solid #0c0d1f' }} />
                )}
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: '0.7rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  <span style={{ fontWeight: 700, color: kleur(v.corporation_id, it.loss) }}>{naam(v.character_id)}</span>
                  <span style={{ color: 'var(--text-dim)' }}> · {naam(v.ship_type_id)}</span>
                </span>
                {fb && (
                  <span style={{ display: 'block', fontSize: '0.6rem', color: 'var(--text-dim)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    door <span style={{ fontWeight: 700, color: kleur(fb.corporation_id, !it.loss) }}>{fb.character_id ? naam(fb.character_id) : 'NPC / structuur'}</span>
                    {fb.ship_type_id ? ` (${naam(fb.ship_type_id)})` : ''}
                  </span>
                )}
                <span style={{ display: 'block', fontSize: '0.58rem', color: 'var(--text-dim)' }}>
                  {naam(it.km.solar_system_id)} · {t.slice(11, 16)} EVE · {ago(t)} geleden
                </span>
              </span>
              <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 3, flexShrink: 0 }}>
                <span style={{ fontSize: '0.52rem', fontWeight: 800, letterSpacing: '0.08em', padding: '2px 6px', borderRadius: 5,
                  background: it.loss ? 'rgba(224,85,85,0.16)' : 'rgba(62,207,110,0.14)', color: it.loss ? '#ff9a9a' : '#7ff0a8' }}>
                  {it.loss ? 'VERLIES' : 'KILL'}
                </span>
                <span className="dl-num" style={{ fontSize: '0.72rem', fontWeight: 600, color: '#eef1ff' }}>{fmtISK(it.value)}</span>
              </span>
            </a>
          )
        })}
      </div>
    </div>
  )
}
