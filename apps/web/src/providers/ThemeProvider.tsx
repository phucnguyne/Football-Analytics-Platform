'use client'

import { createContext, useContext, useLayoutEffect, useMemo, useSyncExternalStore } from 'react'
import { clubThemeColors, parseTeamTheme } from '@/lib/club-stadiums'
import type { TeamTheme } from '@/lib/team-theme'

type Theme = 'dark' | 'light' | 'system'
type ResolvedTheme = 'dark' | 'light'

interface ThemeContextType {
  theme: Theme
  setTheme: (theme: Theme) => void
  resolvedTheme: ResolvedTheme
  teamTheme: TeamTheme | null
  setTeamTheme: (theme: TeamTheme | null) => void
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined)
const preferencesChanged = 'football-theme-preferences-change'
const systemThemeQuery = '(prefers-color-scheme: dark)'

function subscribeToPreferences(onChange: () => void) {
  window.addEventListener(preferencesChanged, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(preferencesChanged, onChange)
    window.removeEventListener('storage', onChange)
  }
}

function readPreferenceCookie(key: string) {
  try {
    const entry = document.cookie.split('; ').find((cookie) => cookie.startsWith(`${key}=`))
    return entry ? decodeURIComponent(entry.slice(key.length + 1)) : null
  } catch {
    return null
  }
}

function readPreference(key: string) {
  try {
    return window.localStorage.getItem(key) ?? readPreferenceCookie(key)
  } catch {
    return readPreferenceCookie(key)
  }
}

function writePreferenceCookie(key: string, value: string | null) {
  if (readPreferenceCookie(key) === value) return
  const secure = window.location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${key}=${encodeURIComponent(value ?? '')}; Path=/; Max-Age=${value === null ? 0 : 31536000}; SameSite=Lax${secure}`
}

function savePreference(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // The cookie still stores the preference when local storage is blocked.
  }
  writePreferenceCookie(key, value)
  window.dispatchEvent(new Event(preferencesChanged))
}

function subscribeToSystemTheme(onChange: () => void) {
  const media = window.matchMedia(systemThemeQuery)
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}

const getSystemTheme = (): ResolvedTheme => window.matchMedia(systemThemeQuery).matches ? 'dark' : 'light'
const subscribeToNothing = () => () => {}
const clubColorProperties = ['--color-primary', '--color-ring', '--color-primary-foreground', '--color-action', '--color-action-foreground', '--club-surface'] as const

export function ThemeProvider({ children, defaultTheme = 'system', storageKey = 'theme', initialMode = null, initialClub = null }: {
  children: React.ReactNode
  defaultTheme?: Theme
  storageKey?: string
  initialMode?: string | null
  initialClub?: string | null
}) {
  const clubStorageKey = `${storageKey}-team`
  const storedTheme = useSyncExternalStore(subscribeToPreferences, () => readPreference(storageKey), () => initialMode)
  const storedTeam = useSyncExternalStore(subscribeToPreferences, () => readPreference(clubStorageKey), () => initialClub)
  const theme = storedTheme === 'system' || storedTheme === 'dark' || storedTheme === 'light'
    ? storedTheme
    : defaultTheme
  const resolvedTheme = useSyncExternalStore<ResolvedTheme>(
    theme === 'system' ? subscribeToSystemTheme : subscribeToNothing,
    () => theme === 'system' ? getSystemTheme() : theme,
    () => theme === 'system' ? 'light' : theme,
  )
  const teamTheme = useMemo(() => parseTeamTheme(storedTeam), [storedTeam])

  useLayoutEffect(() => {
    const root = document.documentElement
    root.classList.remove('light', 'dark')
    root.classList.add(resolvedTheme)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', resolvedTheme === 'dark' ? '#060a13' : '#eef1f6')
  }, [resolvedTheme])

  useLayoutEffect(() => {
    const root = document.documentElement
    const style = root.style
    root.toggleAttribute('data-club-theme', Boolean(teamTheme))
    if (teamTheme) {
      const colors = clubThemeColors(teamTheme, resolvedTheme)
      for (const property of clubColorProperties) style.setProperty(property, colors[property])
    } else {
      for (const property of clubColorProperties) style.removeProperty(property)
    }
  }, [resolvedTheme, teamTheme])

  useLayoutEffect(() => {
    const legacy = readPreference(clubStorageKey)
    if (legacy && parseTeamTheme(legacy)) writePreferenceCookie(clubStorageKey, legacy)
  }, [clubStorageKey, storedTeam])

  return (
    <ThemeContext.Provider value={{
      theme, resolvedTheme, teamTheme,
      setTheme: (next) => savePreference(storageKey, next),
      setTeamTheme: (next) => savePreference(clubStorageKey, next ? JSON.stringify(next) : null),
    }}>
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme() {
  const context = useContext(ThemeContext)
  if (!context) throw new Error('useTheme must be used within ThemeProvider')
  return context
}
