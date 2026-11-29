'use client'

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { DesignLabel } from '@/components/home/DesignScoreCard'
import { Radar } from '@/components/home/DesignCharts'
import { PlayerPhoto } from '@/components/players/PlayerPhoto'
import { PlayerFormTrend } from '@/components/players/PlayerFormTrend'
import { CompetitionSelector } from '@/components/seasons/CompetitionSelector'
import { TeamCrest } from '@/components/teams/TeamCrest'
import { DataExport } from '@/components/ui/DataExport'
import { DesignSelect } from '@/components/ui/DesignSelect'
import { ChartSkeleton } from '@/components/ui/Skeleton'
import { usePlayer } from '@/hooks/usePlayers'
import { useTeams } from '@/hooks/useTeams'
import { defaultCompetition } from '@/lib/competition-seasons'
import { cn } from '@/lib/utils'

interface Selection {
  playerId?: number
  teamId?: number
  competition: string
  player?: Person
}

interface Person {
  id: number
  name: string
  position?: string | null
  shirtNumber?: number | null
  photo?: string | null
  team?: { id: number; name: string; shortName?: string; crest?: string | null } | null
}

const metrics = [
  ['matchesPlayed', 'Appearances', 38], ['minutesPlayed', 'Minutes', 3420],
  ['goals', 'Goals', 30], ['assists', 'Assists', 20], ['xG', 'xG', 1], ['xA', 'xA', .6],
  ['shotsPer90', 'Shots / 90', 5], ['passCompletion', 'Pass %', 100], ['progressivePasses', 'Prog. passes / 90', 10],
  ['dribblesSuccess', 'Dribbles %', 100], ['tacklesPer90', 'Tackles / 90', 5],
  ['interceptions', 'Interceptions / 90', 4], ['savesPer90', 'Saves / 90', 5], ['savePercentage', 'Save %', 100],
] as const

type MetricKey = (typeof metrics)[number][0]
type ComparedPerson = Person & { stats?: Partial<Record<MetricKey, number | null>> | null }
interface Comparison {
  player1: ComparedPerson
  player2: ComparedPerson
  statsSource?: string | null
  statsSeason?: number | null
  verdict?: { headline: string; bullets: string[] } | null
}

const tones = { A: 'var(--accent)', B: 'var(--info)' } as const

function PlayerPicker({ side, selection, selected, onChange }: {
  side: 'A' | 'B'; selection: Selection; selected?: Person; onChange: (selection: Selection) => void
}) {
  const t = useTranslations('Compare')
  const label = t(side === 'A' ? 'playerA' : 'playerB')
  const { data: teams, isError: teamsError } = useTeams(selection.competition)
  const { data: profile } = usePlayer(selected || selection.player || !selection.playerId ? '' : String(selection.playerId))
  const [search, setSearch] = useState('')
  const [term, setTerm] = useState('')
  const [open, setOpen] = useState(false)
  const player = selected ?? selection.player ?? profile
  const team = selected?.team ?? selection.player?.team ?? teams?.find((club) => Number(club.id) === selection.teamId)
  const color = tones[side]
  const queryEnabled = !selection.playerId && (term.length >= 2 || !!selection.teamId)
  const { data, isError } = useQuery<{ players: Person[] }>({
    queryKey: ['compare-roster', selection.competition, selection.teamId, term],
    enabled: queryEnabled, staleTime: 60_000, retry: false,
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ query: term, limit: '8' })
      if (selection.teamId) {
        params.set('teamId', String(selection.teamId))
        params.set('competition', selection.competition)
      }
      const response = await fetch(`/api/persons?${params}`, { signal })
      if (!response.ok) throw new Error('Could not load players')
      return response.json()
    },
  })

  useEffect(() => {
    const timer = setTimeout(() => setTerm(search.trim()), 250)
    return () => clearTimeout(timer)
  }, [search])

  function update(next: Selection) {
    onChange(next)
    setSearch('')
    setTerm('')
    setOpen(false)
  }

  return (
    <section className="min-w-0 border border-design-line bg-design-panel" style={{ borderTop: `3px solid ${color}` }}>
      <div className="flex items-center justify-between gap-3 px-4 pt-3">
        <span className={cn('font-mono text-[10px] font-bold tracking-widest uppercase', side === 'A' ? 'text-design-accent-text' : 'text-design-info')}>{label}</span>
        {selection.playerId && (
          <button type="button" onClick={() => update({ ...selection, playerId: undefined, player: undefined })}
            className="font-mono text-[10px] text-design-mute uppercase hover:text-design-fg">{t('clear')}</button>
        )}
      </div>
      {selection.playerId ? (
        <div className="flex items-center gap-4 p-4">
          {player ? (
            <>
              <PlayerPhoto playerId={selection.playerId} name={player.name} photo={player.photo} className="size-16 shrink-0 rounded-full border border-design-line" />
              <div className="min-w-0">
                <Link href={`/players/${selection.playerId}`} className="block truncate text-xl font-black uppercase italic hover:text-design-accent-text">{player.name}</Link>
                <p className="text-sm text-design-mute">{player.position?.replaceAll('_', ' ')}</p>
                {team && <p className="mt-1 flex items-center gap-1.5 text-xs"><TeamCrest team={team} size={16} />{team.shortName || team.name}</p>}
              </div>
            </>
          ) : <Link href={`/players/${selection.playerId}`} className="font-mono text-sm text-design-mute">#{selection.playerId}</Link>}
        </div>
      ) : (
        <div className="relative space-y-2 p-4" onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
        }} onKeyDown={(event) => {
          if (event.key === 'Escape') setOpen(false)
        }}>
          <div className="grid gap-2 sm:grid-cols-[1fr_1.25fr]">
            <CompetitionSelector design label={t(side === 'A' ? 'competitionA' : 'competitionB')} value={selection.competition}
              onChange={(competition) => update({ competition })} />
            <DesignSelect label={t('clubContext')} aria-label={t(side === 'A' ? 'clubA' : 'clubB')}
              value={selection.teamId ?? ''} onChange={(event) => update({ ...selection, teamId: Number(event.target.value) || undefined })}>
              <option value="">{t('allClubs')}</option>
              {selection.teamId && !teams?.some((club) => Number(club.id) === selection.teamId) &&
                <option value={selection.teamId}>#{selection.teamId}</option>}
              {teams?.map((club) => <option key={club.id} value={club.id}>{club.name}</option>)}
            </DesignSelect>
          </div>
          <input type="search" value={search} placeholder={t('search')} aria-label={t(side === 'A' ? 'searchA' : 'searchB')}
            onFocus={() => setOpen(true)} onChange={(event) => {
              setSearch(event.target.value)
              setOpen(true)
            }} className="h-11 w-full border border-design-line bg-design-panel px-3 text-sm placeholder:text-design-mute focus:border-design-accent-text" />
          {open && queryEnabled && !!data?.players.length && (
            <ul className="absolute inset-x-4 top-full z-20 -mt-2 max-h-72 overflow-y-auto border border-design-line bg-design-panel shadow-2xl">
              {data.players.map((choice) => (
                <li key={choice.id}>
                  <button type="button" onClick={() => update({ ...selection, teamId: selection.teamId ?? choice.team?.id, playerId: choice.id, player: choice })}
                    className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-design-panel2 focus-visible:bg-design-panel2">
                    <PlayerPhoto playerId={choice.id} name={choice.name} photo={choice.photo} className="size-7 shrink-0 rounded-full" />
                    <span className="min-w-0 flex-1 truncate font-semibold">{choice.name}</span>
                    <span className="shrink-0 text-xs text-design-mute">{choice.team?.shortName}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {(teamsError || isError) && <p role="alert" className="text-xs text-design-live">{t('unavailable')}</p>}
          {open && queryEnabled && data?.players.length === 0 && <p className="text-xs text-design-mute">{t('noMatches')}</p>}
        </div>
      )}
    </section>
  )
}

interface Props {
  initialPlayer1Id?: number
  initialPlayer2Id?: number
  initialPlayer1TeamId?: number
  initialPlayer2TeamId?: number
  initialCompetition1?: string
  initialCompetition2?: string
}

const metricNumber = (value: number | null | undefined) => typeof value === 'number' && Number.isFinite(value) ? value : null
const resultPanel = 'min-w-0 overflow-hidden rounded-xl border border-design-line bg-design-panel'
const resultHeading = 'flex items-center gap-2 text-sm font-bold before:h-3.5 before:w-1 before:rounded-full before:bg-design-accent'

export function PlayerComparisonDashboard(props: Props) {
  const t = useTranslations('Compare')
  const pathname = usePathname()
  const [a, setA] = useState<Selection>({ playerId: props.initialPlayer1Id, teamId: props.initialPlayer1TeamId, competition: props.initialCompetition1 ?? defaultCompetition.code })
  const [b, setB] = useState<Selection>({ playerId: props.initialPlayer2Id, teamId: props.initialPlayer2TeamId, competition: props.initialCompetition2 ?? defaultCompetition.code })
  const same = !!a.playerId && a.playerId === b.playerId
  const { data, isLoading, isError } = useQuery<Comparison>({
    queryKey: ['player-comparison', a.playerId, b.playerId, a.teamId, b.teamId, a.competition, b.competition],
    enabled: !!a.playerId && !!b.playerId && !same, retry: false,
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ p1: String(a.playerId), p2: String(b.playerId) })
      if (a.teamId) { params.set('p1TeamId', String(a.teamId)); params.set('p1Competition', a.competition) }
      if (b.teamId) { params.set('p2TeamId', String(b.teamId)); params.set('p2Competition', b.competition) }
      const response = await fetch(`/api/persons/compare?${params}`, { signal })
      if (!response.ok) throw new Error('Unable to compare players')
      return response.json()
    },
  })

  function change(side: '1' | '2', next: Selection) {
    (side === '1' ? setA : setB)(next)
    if (pathname !== '/players/compare') return
    const params = new URLSearchParams(window.location.search)
    for (const [suffix, value] of [['', next.playerId], ['TeamId', next.teamId], ['Competition', next.competition]] as const) {
      const key = `p${side}${suffix}`
      if (value) params.set(key, String(value))
      else params.delete(key)
    }
    window.history.replaceState(null, '', `${pathname}?${params}`)
  }

  const rows = metrics.map(([key, label, max]) => ({
    label, max, left: metricNumber(data?.player1.stats?.[key]), right: metricNumber(data?.player2.stats?.[key]),
  })).filter(({ left, right }) => left !== null || right !== null)
  const radar = rows.filter(({ left, right, label }) => left !== null && right !== null
    && !['Appearances', 'Minutes', 'Goals', 'Assists'].includes(label)).slice(0, 6)
  const appearancesA = metricNumber(data?.player1.stats?.matchesPlayed)
  const appearancesB = metricNumber(data?.player2.stats?.matchesPlayed)

  return (
    <div className="design-reference space-y-6 text-design-fg">
      <div data-reveal-grid className="relative grid gap-3 md:grid-cols-2">
        <PlayerPicker side="A" selection={a} selected={data?.player1} onChange={(next) => change('1', next)} />
        <span className="pointer-events-none absolute top-1/2 left-1/2 z-10 hidden -translate-1/2 bg-design-bg px-2 py-1 text-xl font-black italic md:block" aria-hidden="true">VS</span>
        <PlayerPicker side="B" selection={b} selected={data?.player2} onChange={(next) => change('2', next)} />
      </div>

      {!a.playerId || !b.playerId || same ? (
        <div className="relative isolate border border-design-line bg-design-panel px-5 py-12 text-center">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[repeating-linear-gradient(-45deg,var(--line)_0_1px,transparent_1px_16px)] opacity-40" />
          <Search className="mx-auto mb-3 size-6 text-design-accent-text" aria-hidden="true" />
          <h2 className="text-xl font-black uppercase italic">{t(same ? 'differentPlayers' : 'selectTwo')}</h2>
          <p className="mt-2 text-sm text-design-mute">{t('choose')}</p>
        </div>
      ) : isLoading ? <ChartSkeleton className="h-72" />
        : isError || !data ? <p role="alert" className="border border-design-live/30 bg-design-panel p-5 text-sm text-design-live">{t('unavailable')}</p>
          : (
            <>
              {(data.statsSource || data.statsSeason) && (
                <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] tracking-widest uppercase text-design-mute">
                  {data.statsSource && <DesignLabel kind="recorded">{data.statsSource}</DesignLabel>}
                  {data.statsSeason && <span>{data.statsSeason}/{String(data.statsSeason + 1).slice(-2)}</span>}
                  {appearancesA !== null && appearancesB !== null && <span>{t('coverage', { a: appearancesA, b: appearancesB })}</span>}
                </div>
              )}
              <div data-reveal-grid className="grid items-start gap-4 lg:grid-cols-[1fr_1.3fr]">
                <section className={resultPanel}>
                  <div className="flex items-center justify-between gap-2 border-b border-design-line px-5 py-4">
                    <h2 className={resultHeading}>{t('radarTitle')}</h2>
                    {radar.length >= 3 && <DesignLabel kind="model">{t('normalized')}</DesignLabel>}
                  </div>
                  <div className="p-4">
                    {radar.length >= 3 ? (
                      <>
                        <Radar labels={radar.map(({ label }) => label)} series={([
                          ['left', data.player1.name, tones.A], ['right', data.player2.name, tones.B],
                        ] as const).map(([side, name, color]) => ({
                          name, color, data: radar.map((row) => Math.min(100, (row[side] ?? 0) / row.max * 100)),
                        }))} />
                        <p className="mt-2 flex flex-wrap justify-center gap-5 text-xs">
                          <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-design-accent" />{data.player1.name}</span>
                          <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-design-info" />{data.player2.name}</span>
                        </p>
                      </>
                    ) : <p className="py-8 text-center text-sm text-design-mute">{t('chartUnavailable')}</p>}
                  </div>
                </section>
                <section className={resultPanel}>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-design-line px-5 py-4">
                    <h2 className={resultHeading}>{t('sideBySide')}</h2>
                    {!!rows.length && <DataExport compact filename={`compare-${a.playerId}-${b.playerId}`} title={t('title')}
                      columns={[t('metric'), data.player1.name, data.player2.name]} rows={rows.map(({ label, left, right }) => [label, left, right])} />}
                  </div>
                  {rows.length === 0 ? <p className="p-4 text-sm text-design-mute">{t('noMetrics')}</p> : <table className="w-full text-sm">
                    <thead><tr className="font-mono text-[10px] tracking-widest text-design-mute uppercase">
                      <th scope="col" className="max-w-32 px-3 py-2 text-left font-medium text-design-accent-text">{data.player1.name}</th>
                      <th scope="col" className="font-medium">{t('metric')}</th>
                      <th scope="col" className="max-w-32 px-3 py-2 text-right font-medium text-design-info">{data.player2.name}</th>
                    </tr></thead>
                    <tbody className="font-mono tabular-nums">
                      {rows.map(({ label, left, right }) => (
                        <tr key={label} className="border-t border-design-line">
                          <td className={cn('px-4 py-2 font-bold text-design-mute', left != null && right != null && left > right && 'text-design-accent-text')}>
                            {left ?? '—'}{left != null && right != null && left > right && <span aria-hidden="true"> ◀</span>}
                          </td>
                          <th scope="row" className="text-center font-sans text-xs font-normal text-design-mute">{label}</th>
                          <td className={cn('px-4 py-2 text-right font-bold text-design-mute', left != null && right != null && right > left && 'text-design-info')}>
                            {left != null && right != null && right > left && <span aria-hidden="true">▶ </span>}{right ?? '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>}
                </section>
              </div>
              <div data-reveal-grid className="grid gap-4 md:grid-cols-2">
                {[data.player1, data.player2].map((player, index) => (
                  <section key={player.id} className={resultPanel}>
                    <div className="border-b border-design-line px-5 py-4">
                      <h2 className={resultHeading}>{t('playerForm', { name: player.name })}</h2>
                    </div>
                    <PlayerFormTrend playerId={player.id} compact />
                    <div className={cn('h-0.5', index === 0 ? 'bg-design-accent' : 'bg-design-info')} aria-hidden="true" />
                  </section>
                ))}
              </div>
              {data.verdict && (
                <section className="border border-design-line bg-design-panel p-4 text-sm">
                  <h2 className="font-bold text-design-accent-text">{data.verdict.headline}</h2>
                  <ul className="mt-2 list-disc space-y-1 pl-5">{data.verdict.bullets.map((item, index) => <li key={index}>{item}</li>)}</ul>
                </section>
              )}
            </>
          )}
    </div>
  )
}
