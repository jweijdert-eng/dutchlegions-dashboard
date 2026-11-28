import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { refreshAccessToken, type TokenData } from './sso'
import { fetchSiteSettings } from '../hooks/useSiteSettings'
import { useLocationReporter } from '../hooks/useLocationReporter'

interface AuthContextValue {
  tokens: TokenData[]
  activeTokens: TokenData[]
  selectedCharId: number | null
  setSelectedCharId: (id: number | null) => void
  mainCharId: number | null
  setMainCharId: (id: number | null) => void
  addToken: (token: TokenData) => void
  removeToken: (characterId: number) => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

const STORAGE_KEY = 'eve_tokens'
const MAIN_KEY    = 'eve_main_char'
const EPOCH_KEY   = 'eve_auth_epoch'   // laatste door deze browser bevestigde re-login-epoch

function loadTokens(): TokenData[] {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as TokenData[] }
  catch { return [] }
}

function loadMainCharId(): number | null {
  const v = localStorage.getItem(MAIN_KEY)
  return v ? Number(v) : null
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [tokens, setTokens]                 = useState<TokenData[]>(loadTokens)
  const [mainCharId, setMainCharIdState]    = useState<number | null>(loadMainCharId)
  const [selectedCharId, setSelectedCharId] = useState<number | null>(loadMainCharId)
  const tokensRef = useRef(tokens)
  tokensRef.current = tokens

  const setMainCharId = useCallback((id: number | null) => {
    setMainCharIdState(id)
    if (id !== null) {
      localStorage.setItem(MAIN_KEY, String(id))
      setSelectedCharId(id)
    } else {
      localStorage.removeItem(MAIN_KEY)
    }
  }, [])

  // If selected char is removed, reset to all; also clear main if removed
  useEffect(() => {
    if (selectedCharId && !tokens.find(t => t.characterId === selectedCharId)) {
      setSelectedCharId(null)
    }
    if (mainCharId && !tokens.find(t => t.characterId === mainCharId)) {
      setMainCharIdState(null)
      localStorage.removeItem(MAIN_KEY)
    }
  }, [tokens, selectedCharId, mainCharId])

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tokens))
  }, [tokens])

  // Eén verversing tegelijk: EVE geeft bij elke verversing een nieuwe refresh-token,
  // dus twee rondes door elkaar (interval + terug in beeld) zouden elkaar dwarszitten.
  const refreshing = useRef<Promise<void> | null>(null)
  function doRefresh(): Promise<void> {
    if (refreshing.current) return refreshing.current
    const now = Date.now()
    const needsRefresh = tokensRef.current.filter(t => t.expiresAt - now < 5 * 60 * 1000)
    if (needsRefresh.length === 0) return Promise.resolve()
    refreshing.current = (async () => {
      const refreshed = await Promise.all(
        needsRefresh.map(t => refreshAccessToken(t).catch(() => t))
      )
      const next = tokensRef.current.map(t => refreshed.find(r => r.characterId === t.characterId) ?? t)
      tokensRef.current = next
      setTokens(next)
    })().finally(() => { refreshing.current = null })
    return refreshing.current
  }

  // Zijn er bij het openen verlopen tokens (je was >20 min weg), dan eerst verversen
  // en pas daarna de app tonen. Anders vuurt elke pagina zijn ESI-calls af met
  // verlopen tokens: per character ~13 keer 401, en bij een handvol characters zit
  // je over het ESI-foutbudget en krijgt de hele site een minuut lang 420.
  const [ready, setReady] = useState(() => !loadTokens().some(t => t.expiresAt - Date.now() < 60_000))
  useEffect(() => {
    const vangnet = setTimeout(() => setReady(true), 8000)   // login.eveonline.com hangt? niet eeuwig wachten
    doRefresh().finally(() => { clearTimeout(vangnet); setReady(true) })
    return () => clearTimeout(vangnet)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Terug in het tabblad (na slaapstand of lang op de achtergrond): timers liepen
  // niet, dus de tokens kunnen verlopen zijn. Meteen verversen.
  useEffect(() => {
    const opZicht = () => { if (document.visibilityState === 'visible') doRefresh() }
    document.addEventListener('visibilitychange', opZicht)
    return () => document.removeEventListener('visibilitychange', opZicht)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Geforceerde re-login: de admin kan in Admin → Instellingen een nieuwe
  // "auth_epoch" zetten. Zodra de door de server bekende epoch afwijkt van wat
  // deze browser eerder bevestigde, wissen we de tokens → app toont weer login.
  useEffect(() => {
    fetchSiteSettings().then(s => {
      const serverEpoch = s.auth_epoch ?? ''
      if (!serverEpoch) return                     // admin heeft nooit een re-login getriggerd
      const stored = localStorage.getItem(EPOCH_KEY) ?? ''
      if (serverEpoch === stored) return            // al bevestigd, niets te doen
      localStorage.setItem(EPOCH_KEY, serverEpoch)
      if (tokensRef.current.length > 0) {
        localStorage.removeItem(STORAGE_KEY)
        localStorage.removeItem(MAIN_KEY)
        setTokens([])                               // dwingt loginscherm af
      }
    }).catch(() => { /* netwerk-fout: geen re-login forceren */ })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const id = setInterval(() => { doRefresh() }, 60_000)
    return () => clearInterval(id)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Waar is iedereen: positie van de characters doorgeven (elke 30 s, zie de hook)
  useLocationReporter(tokens)

  // Heartbeat: update last_seen direct bij laden én elke 5 minuten
  useEffect(() => {
    if (!ready) return
    function sendHeartbeat() {
      for (const t of tokensRef.current) {
        if (t.expiresAt < Date.now()) continue
        fetch('/api/checkin.php', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ characterId: t.characterId, name: t.characterName, token: t.accessToken }),
        }).catch(() => {})
      }
    }
    sendHeartbeat()
    const id = setInterval(sendHeartbeat, 5 * 60_000)
    return () => clearInterval(id)
  }, [ready])

  const addToken = useCallback((token: TokenData) => {
    setTokens(prev => [...prev.filter(t => t.characterId !== token.characterId), token])
    // Stempel de huidige re-login-epoch, zodat een verse login niet meteen
    // weer wordt uitgelogd door de force-relogin-check hierboven.
    fetchSiteSettings().then(s => {
      if (s.auth_epoch) localStorage.setItem(EPOCH_KEY, s.auth_epoch)
    }).catch(() => { /* ignore */ })
    fetch('/api/checkin.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ characterId: token.characterId, name: token.characterName, type: 'login', token: token.accessToken }),
    }).catch(() => { /* ignore */ })
  }, [])

  const removeToken = useCallback((characterId: number) => {
    setTokens(prev => prev.filter(t => t.characterId !== characterId))
  }, [])

  const activeTokens = selectedCharId
    ? tokens.filter(t => t.characterId === selectedCharId)
    : tokens

  return (
    <AuthContext.Provider value={{ tokens, activeTokens, selectedCharId, setSelectedCharId, mainCharId, setMainCharId, addToken, removeToken }}>
      {ready ? children : <div style={{ minHeight: '100vh', background: 'var(--bg, #05050e)' }} />}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
