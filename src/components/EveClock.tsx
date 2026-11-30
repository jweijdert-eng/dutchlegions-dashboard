import { useEffect, useState } from 'react'

const pad = (n: number) => String(n).padStart(2, '0')

/** Tikkende EVE-tijd (UTC) met een pulserende "online"-stip, voor onderin de zijbalk. */
export default function EveClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])
  return (
    <div style={{ margin: '0.5rem 0.75rem', padding: '0.55rem 0.7rem', border: '1px solid var(--border)', borderRadius: 10, background: 'rgba(255,255,255,0.025)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: '0.62rem', color: 'var(--text-dim)' }}>
        <span className="dl-pulse" style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--green)', flexShrink: 0 }} />
        Tranquility
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 2 }}>
        <span style={{ fontSize: '0.55rem', letterSpacing: '0.16em', color: 'var(--text-dim)' }}>EVE-TIJD</span>
        <span className="dl-num" style={{ fontSize: '1rem', fontWeight: 600, color: '#eef1ff' }}>
          {pad(now.getUTCHours())}:{pad(now.getUTCMinutes())}:{pad(now.getUTCSeconds())}
        </span>
      </div>
    </div>
  )
}
