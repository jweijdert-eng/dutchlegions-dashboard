import { useEffect, useRef, useState } from 'react'

/**
 * Laat een getal soepel naar zijn nieuwe waarde oplopen (ease-out, ~1,4 s).
 * Bij "minder beweging" springt het meteen naar de eindwaarde.
 */
export function useCountUp(target: number, duration = 1400): number {
  const [value, setValue] = useState(0)
  const from = useRef(0)
  const current = useRef(0)

  useEffect(() => {
    if (!Number.isFinite(target)) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduce) { current.current = target; setValue(target); return }
    from.current = current.current
    const start = performance.now()
    let raf = 0
    const step = (ts: number) => {
      const k = Math.min(1, (ts - start) / duration)
      const e = 1 - Math.pow(1 - k, 3)
      const v = from.current + (target - from.current) * e
      current.current = v
      setValue(v)
      if (k < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [target, duration])

  return value
}
