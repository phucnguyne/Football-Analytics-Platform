'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useFormatter, useTranslations } from 'next-intl'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Radar } from '@/components/home/DesignCharts'
import { PlayerPhoto } from '@/components/players/PlayerPhoto'
import { PlayerFormTrend } from '@/components/players/PlayerFormTrend'
import { CompetitionSelector } from '@/components/seasons/CompetitionSelector'
import { TeamCrest } from '@/components/teams/TeamCrest'
import { DataExport } from '@/components/ui/DataExport'
import { DesignSelect } from '@/components/ui/DesignSelect'
import { ChartSkeleton } from '@/components/ui/Skeleton'
import { useTeams } from '@/hooks/useTeams'
import { defaultCompetition } from '@/lib/competition-seasons'
import { isGoalkeeper, normalizeRadarMetric, playerMetricValue, playerRadarMetrics, playerTableMetrics, type PlayerMetricValues } from '@/lib/player-metrics'
import { matchesPlayerPosition, playerPositionGroup, type PlayerPositionGroup } from '@/lib/player-position'
import { MAX_SEARCH_LENGTH, MIN_SEARCH_LENGTH, searchPlayerNames } from '@/lib/search'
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
  section?: string | null
  positionGroup?: PlayerPositionGroup | null
  shirtNumber?: number | null
  photo?: string | null
  team?: { id: number; name: string; shortName?: string; crest?: string | null } | null
}

type ComparedPerson = Person & {
  stats?: (PlayerMetricValues & { metricMatches?: Record<string, number> }) | null
  statsContext?: { source: string; season: number; competition: string; coverage: 'matches' | 'season'; exportedAt?: string } | null
}
interface Comparison {
  player1: ComparedPerson
  player2: ComparedPerson
  comparable: boolean
  verdict?: { headline: string; bullets: string[] } | null
}

const tones = { A: 'var(--accent)', B: 'var(--info)' } as const

function comparisonPosition(player?: Person) {
  return player?.positionGroup === undefined
    ? playerPositionGroup(player?.position, player?.section)
    : player.positionGroup
}

function useSelectedPerson(selection: Selection, compared: ComparedPerson | undefined, loadProfile: boolean) {
  const selected = compared ?? selection.player
  const { data, isLoading } = useQuery<Person & { currentTeam?: Person['team'] }>({
    queryKey: ['compare-player', selection.playerId],
    enabled: !!selection.playerId && !selected && loadProfile,
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async ({ signal }) => {
      const response = await fetch(`/api/persons/${selection.playerId}?view=identity`, { signal })
      if (!response.ok) throw new Error('Could not load player identity')
      return response.json()
    },
  })
  const player = selected ?? (data && { ...data, team: data.team ?? data.currentTeam })
  return { player, isLoading }
}

function PlayerPicker({ side, selection, player, otherId, otherPosition, loadingPosition, onChange }: {
  side: 'A' | 'B'
  selection: Selection
  player?: Person
  otherId?: number
  otherPosition: PlayerPositionGroup | null
  loadingPosition: boolean
  onChange: (selection: Selection) => void
}) {
  const t = useTranslations('Compare')
  const label = t(side === 'A' ? 'playerA' : 'playerB')
  const { data: teams, isError: teamsError } = useTeams(selection.competition)
  const [search, setSearch] = useState('')
  const [term, setTerm] = useState('')
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const listId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const clearRef = useRef<HTMLButtonElement>(null)
  const team = player?.team ?? teams?.find((club) => Number(club.id) === selection.teamId)
  const color = tones[side]
  const searchText = search.trim()
  const hasTeam = !!selection.teamId
  const positionFilter = otherPosition ? (otherPosition === 'GOALKEEPER' ? 'GOALKEEPER' : 'OUTFIELD') : undefined
  const canSearch = !otherId || !!positionFilter
  const showSearch = canSearch && open && (hasTeam || searchText.length >= MIN_SEARCH_LENGTH)
  const positionLabel = positionFilter ? t('positionName', { position: positionFilter }) : ''
  const selectedPosition = comparisonPosition(player)
  const positionHintId = otherId ? `${listId}-position` : undefined
  const waiting = !hasTeam && searchText !== term
  const query = hasTeam ? '' : term
  const { data, isError, isFetching, refetch } = useQuery<{ players: Person[] }>({
    queryKey: ['compare-roster', selection.competition, selection.teamId, query, positionFilter],
    enabled: !selection.playerId && showSearch && !waiting, staleTime: 5 * 60_000, retry: false,
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ query, limit: hasTeam ? '100' : '15', competition: selection.competition })
      if (selection.teamId) params.set('teamId', String(selection.teamId))
      if (positionFilter) params.set('position', positionFilter)
      const response = await fetch(`/api/persons?${params}`, { signal })
      if (!response.ok) throw new Error('Could not load players')
      return response.json()
    },
  })

  useEffect(() => {
    if (hasTeam) return
    const timer = setTimeout(() => setTerm(searchText), 200)
    return () => clearTimeout(timer)
  }, [hasTeam, searchText])

  const matches = showSearch && !waiting && data ? (hasTeam ? searchPlayerNames(data.players, searchText) : data.players) : []
  const options = matches.filter((choice) => choice.id !== otherId &&
    matchesPlayerPosition(comparisonPosition(choice), positionFilter))
  const activeOption = options[activeIndex]
  const activeId = activeOption ? `${listId}-${activeOption.id}` : undefined
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' })
  }, [activeId])

  function selectPlayer(choice: Person) {
    onChange({ ...selection, playerId: choice.id, player: choice })
    setSearch('')
    setTerm('')
    setOpen(false)
    setActiveIndex(-1)
    requestAnimationFrame(() => clearRef.current?.focus())
  }

  function changeFilters(next: Selection) {
    onChange(next)
    setActiveIndex(-1)
    setOpen(!!next.teamId || searchText.length >= MIN_SEARCH_LENGTH)
  }

  return (
    <section className={cn('relative min-w-0 border border-design-line bg-design-panel', open && 'z-30')} style={{ borderTop: `3px solid ${color}` }}>
      <div className="flex items-center justify-between gap-3 px-4 pt-3">
        <span className={cn('font-mono text-[10px] font-bold tracking-widest uppercase', side === 'A' ? 'text-design-accent-text' : 'text-design-info')}>{label}</span>
        {selection.playerId && (
          <button ref={clearRef} type="button" onClick={() => {
            onChange({ ...selection, playerId: undefined, player: undefined })
            requestAnimationFrame(() => inputRef.current?.focus())
          }}
            className="font-mono text-[10px] text-design-mute uppercase hover:text-design-fg">{t('clear')}</button>
        )}
      </div>
      {selection.playerId ? (
        <div className="flex items-center gap-4 p-4">
          <PlayerPhoto playerId={selection.playerId} teamId={selection.teamId ?? player?.team?.id}
            name={player?.name ?? label} photo={player?.photo} loading="eager"
            className="size-16 shrink-0 rounded-full border border-design-line" />
          {player ? (
            <div className="min-w-0">
              <Link href={`/players/${selection.playerId}`} className="block truncate text-xl font-black uppercase italic hover:text-design-accent-text">{player.name}</Link>
              {selectedPosition && <p className="text-sm text-design-mute first-letter:uppercase">{t('positionName', { position: selectedPosition })}</p>}
              {team && <p className="mt-1 flex items-center gap-1.5 text-xs"><TeamCrest team={team} size={16} />{team.shortName || team.name}</p>}
            </div>
          ) : <Link href={`/players/${selection.playerId}`} className="font-mono text-sm text-design-mute">#{selection.playerId}</Link>}
        </div>
      ) : (
        <div className="space-y-2 p-4" onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            setOpen(false)
            setActiveIndex(-1)
          }
        }}>
          <div className="grid gap-2 sm:grid-cols-[1fr_1.25fr]">
            <CompetitionSelector design label={t(side === 'A' ? 'competitionA' : 'competitionB')} value={selection.competition}
              onChange={(competition) => changeFilters({ competition })} />
            <DesignSelect label={t('clubContext')} aria-label={t(side === 'A' ? 'clubA' : 'clubB')}
              value={selection.teamId ?? ''} onChange={(event) => {
                const teamId = Number(event.target.value) || undefined
                changeFilters({ ...selection, teamId })
              }}>
              <option value="">{t('allClubs')}</option>
              {selection.teamId && !teams?.some((club) => Number(club.id) === selection.teamId) &&
                <option value={selection.teamId}>#{selection.teamId}</option>}
              {teams?.map((club) => <option key={club.id} value={club.id}>{club.name}</option>)}
            </DesignSelect>
          </div>
          <div className="relative">
            <input ref={inputRef} type="search" role="combobox" autoComplete="off" maxLength={MAX_SEARCH_LENGTH}
              aria-autocomplete="list" aria-expanded={options.length > 0} aria-controls={options.length ? listId : undefined}
              aria-describedby={positionHintId} disabled={!canSearch}
              aria-activedescendant={activeId} value={search} placeholder={t('search')} aria-label={t(side === 'A' ? 'searchA' : 'searchB')}
              onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onChange={(event) => {
                setSearch(event.target.value)
                setActiveIndex(-1)
                setOpen(true)
              }} onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return
                if (event.key === 'Escape' && open) {
                  event.preventDefault()
                  setOpen(false)
                  setActiveIndex(-1)
                } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault()
                  setOpen(true)
                  if (options.length) {
                    const step = event.key === 'ArrowDown' ? 1 : -1
                    setActiveIndex(activeIndex < 0 ? (step === 1 ? 0 : options.length - 1) :
                      (activeIndex + step + options.length) % options.length)
                  }
                } else if (event.key === 'Enter' && options.length) {
                  event.preventDefault()
                  selectPlayer(activeOption ?? options[0])
                }
              }} className="h-11 w-full border border-design-line bg-design-panel px-3 text-sm placeholder:text-design-mute focus:border-design-accent-text disabled:opacity-60" />
            {!!options.length && (
              <ul id={listId} role="listbox" aria-label={label}
                className="absolute inset-x-0 top-full z-10 max-h-64 overflow-y-auto overscroll-contain border border-design-line bg-design-panel shadow-xl">
                {options.map((choice) => (
                  <li key={choice.id} role="presentation">
                    <button id={`${listId}-${choice.id}`} type="button" role="option" tabIndex={-1}
                      aria-selected={choice.id === activeOption?.id} onMouseDown={(event) => event.preventDefault()}
                      onClick={() => selectPlayer(choice)}
                      className={cn('flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-design-panel2',
                        choice.id === activeOption?.id && 'bg-design-panel2')}>
                      <PlayerPhoto playerId={choice.id} name={choice.name} photo={choice.photo} className="size-7 shrink-0 rounded-full" />
                      <span className="min-w-0 flex-1 truncate font-semibold">{choice.name}</span>
                      <span className="max-w-[40%] shrink-0 truncate text-xs text-design-mute">{choice.team?.shortName || choice.team?.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {otherId && <p id={positionHintId} role="status" className="text-xs text-design-mute">
            {positionLabel ? t('positionFilter', { position: positionLabel }) : t(loadingPosition ? 'positionLoading' : 'positionUnavailable')}
          </p>}
          {teamsError && <p className="text-xs text-design-mute">{t('clubsUnavailable')}</p>}
          {canSearch && open && !hasTeam && searchText.length > 0 && searchText.length < MIN_SEARCH_LENGTH && (
            <p role="status" className="text-xs text-design-mute">{t('searchMinimum', { count: MIN_SEARCH_LENGTH })}</p>
          )}
          {showSearch && !options.length && (
            waiting || isFetching ? <p role="status" className="text-xs text-design-mute">{t('searching')}</p>
              : isError ? <p role="alert" className="text-xs text-design-live">{t('searchError')}{' '}
                <button type="button" className="underline" onClick={() => void refetch()}>{t('retrySearch')}</button>
              </p> : data && <p role="status" className="text-xs text-design-mute">
                {positionLabel ? t('noPositionMatches', { position: positionLabel }) : t(hasTeam ? 'noMatches' : 'noCompetitionMatches')}
              </p>
          )}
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

const resultPanel = 'min-w-0 overflow-hidden rounded-xl border border-design-line bg-design-panel'
const resultHeading = 'flex items-center gap-2 text-sm font-bold before:h-3.5 before:w-1 before:rounded-full before:bg-design-accent'

function StatsContext({ person }: { person: ComparedPerson }) {
  const t = useTranslations('Compare')
  const player = useTranslations('Player')
  const format = useFormatter()
  const context = person.statsContext
  if (!context) return null
  const appearances = person.stats?.matchesPlayed
  return (
    <span className="mt-1 block font-sans text-xs font-normal normal-case tracking-normal text-design-mute">
      {context.competition} · {context.season}/{String(context.season + 1).slice(-2)}<br />
      {context.source}{typeof appearances === 'number' ? ` · ${t('recordedMatches', { count: appearances })}` : ''}
      {context.exportedAt ? <><br />{player('statsAsOf', {
        date: format.dateTime(new Date(context.exportedAt), { dateStyle: 'medium', timeZone: 'UTC' }),
      })}</> : null}
    </span>
  )
}

function ComparisonRadar({ player1, player2, comparable }: Comparison) {
  const t = useTranslations('Compare')
  const metric = useTranslations('PlayerMetrics')
  const goalkeepers = [isGoalkeeper(player1.position), isGoalkeeper(player2.position)] as const
  const shared = !comparable || goalkeepers[0] !== goalkeepers[1] ? [] : playerRadarMetrics(goalkeepers[0]).flatMap((key) => {
    const left = playerMetricValue(player1.stats, key)
    const right = playerMetricValue(player2.stats, key)
    return left === null || right === null ? [] : [{ key, left, right }]
  }).slice(0, 8)

  return (
    <section className={resultPanel}>
      <div className="flex items-center justify-between gap-2 border-b border-design-line px-5 py-4">
        <h2 className={resultHeading}>{t('radarTitle')}</h2>
        {shared.length >= 3 && <span className="text-xs text-design-mute">{t('normalized')}</span>}
      </div>
      <div className="p-4">
        {shared.length >= 3 ? (
          <>
            <Radar labels={shared.map(({ key }) => metric(key))} series={([
              ['left', player1.name, tones.A], ['right', player2.name, tones.B],
            ] as const).map(([side, name, color]) => ({
              name, color, data: shared.map((row) => normalizeRadarMetric(row.key, row[side])),
            }))} />
            <p className="mt-2 flex flex-wrap justify-center gap-5 text-xs">
              <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-design-accent" />{player1.name}</span>
              <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-design-info" />{player2.name}</span>
            </p>
          </>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1">
            {[player1, player2].map((player, index) => {
              const goalkeeper = goalkeepers[index]
              const axes = playerRadarMetrics(goalkeeper).flatMap((key) => {
                const value = playerMetricValue(player.stats, key)
                return value === null ? [] : [{ key, value }]
              }).slice(0, 8)
              return (
                <section key={player.id} className="min-w-0 rounded-lg border border-design-line p-3">
                  <h3 className="text-sm font-semibold" style={{ color: index === 0 ? 'var(--accent-text)' : tones.B }}>{player.name}</h3>
                  <p className="text-xs text-design-mute">{metric(goalkeeper ? 'goalkeeper' : 'outfield')}</p>
                  {axes.length >= 3 ? <Radar labels={axes.map(({ key }) => metric(key))} series={[{
                    name: player.name, color: index === 0 ? tones.A : tones.B,
                    data: axes.map(({ key, value }) => normalizeRadarMetric(key, value)),
                  }]} /> : <p className="py-4 text-xs text-design-mute">{t('playerRadarUnavailable')}</p>}
                </section>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}

export function PlayerComparisonDashboard(props: Props) {
  const t = useTranslations('Compare')
  const metric = useTranslations('PlayerMetrics')
  const pathname = usePathname()
  const [a, setA] = useState<Selection>({ playerId: props.initialPlayer1Id, teamId: props.initialPlayer1TeamId, competition: props.initialCompetition1 ?? defaultCompetition.code })
  const [b, setB] = useState<Selection>({ playerId: props.initialPlayer2Id, teamId: props.initialPlayer2TeamId, competition: props.initialCompetition2 ?? defaultCompetition.code })
  const teamA = a.teamId ?? a.player?.team?.id
  const teamB = b.teamId ?? b.player?.team?.id
  const same = !!a.playerId && a.playerId === b.playerId
  const { data, isLoading, isError, error } = useQuery<Comparison>({
    queryKey: ['player-comparison', a.playerId, b.playerId, teamA, teamB, a.competition, b.competition],
    enabled: !!a.playerId && !!b.playerId && !same, retry: false,
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({ p1: String(a.playerId), p2: String(b.playerId) })
      if (teamA) { params.set('p1TeamId', String(teamA)); params.set('p1Competition', a.competition) }
      if (teamB) { params.set('p2TeamId', String(teamB)); params.set('p2Competition', b.competition) }
      const response = await fetch(`/api/persons/compare?${params}`, { signal })
      if (response.status === 422) {
        const { error } = await response.json()
        throw new Error(error)
      }
      if (!response.ok) throw new Error('Unable to compare players')
      return response.json()
    },
  })
  const loadProfile = !a.playerId || !b.playerId || same || isError
  const left = useSelectedPerson(a, data?.player1, loadProfile)
  const right = useSelectedPerson(b, data?.player2, loadProfile)
  const comparisonError = error?.message === 'incompatiblePositions' || error?.message === 'positionUnavailable'
    ? error.message : 'unavailable'

  function change(side: '1' | '2', next: Selection) {
    (side === '1' ? setA : setB)(next)
    if (pathname !== '/players/compare') return
    const params = new URLSearchParams(window.location.search)
    const teamId = next.teamId ?? next.player?.team?.id
    for (const [suffix, value] of [['', next.playerId], ['TeamId', teamId], ['Competition', next.competition]] as const) {
      const key = `p${side}${suffix}`
      if (value) params.set(key, String(value))
      else params.delete(key)
    }
    window.history.replaceState(null, '', `${pathname}?${params}`)
  }

  const leftGoalkeeper = isGoalkeeper(data?.player1.position)
  const rightGoalkeeper = isGoalkeeper(data?.player2.position)
  const leftMetrics = playerTableMetrics(leftGoalkeeper)
  const rightMetrics = playerTableMetrics(rightGoalkeeper)
  const goalkeeperStats = (leftGoalkeeper && data?.player1.stats) || (rightGoalkeeper && data?.player2.stats)
  const rows = Array.from(new Set([...leftMetrics, ...rightMetrics])).flatMap((key) => {
    const appliesLeft = leftMetrics.includes(key)
    const appliesRight = rightMetrics.includes(key)
    const left = appliesLeft ? playerMetricValue(data?.player1.stats, key) : null
    const right = appliesRight ? playerMetricValue(data?.player2.stats, key) : null
    const showMissing = goalkeeperStats && (key === 'saves' || key === 'savePercentage' || key === 'goalsConceded')
    return left === null && right === null && !showMissing ? [] : [{ key, label: metric(key), left, right, appliesLeft, appliesRight }]
  })
  const shared = data?.comparable === true

  return (
    <div className="design-reference space-y-6 text-design-fg">
      <div data-reveal-grid className="relative grid gap-3 md:grid-cols-2">
        <PlayerPicker side="A" selection={a} player={left.player} otherId={b.playerId}
          otherPosition={comparisonPosition(right.player)} loadingPosition={right.isLoading} onChange={(next) => change('1', next)} />
        <span className="pointer-events-none absolute top-1/2 left-1/2 z-10 hidden -translate-1/2 bg-design-bg px-2 py-1 text-xl font-black italic md:block" aria-hidden="true">VS</span>
        <PlayerPicker side="B" selection={b} player={right.player} otherId={a.playerId}
          otherPosition={comparisonPosition(left.player)} loadingPosition={left.isLoading} onChange={(next) => change('2', next)} />
      </div>

      {!a.playerId || !b.playerId || same ? (
        <div className="relative isolate border border-design-line bg-design-panel px-5 py-12 text-center">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 bg-[repeating-linear-gradient(-45deg,var(--line)_0_1px,transparent_1px_16px)] opacity-40" />
          <Search className="mx-auto mb-3 size-6 text-design-accent-text" aria-hidden="true" />
          <h2 className="text-xl font-black uppercase italic">{t(same ? 'differentPlayers' : 'selectTwo')}</h2>
          <p className="mt-2 text-sm text-design-mute">{t('choose')}</p>
        </div>
      ) : isLoading ? <ChartSkeleton className="h-72" />
        : isError || !data ? <p role="alert" className="border border-design-live/30 bg-design-panel p-5 text-sm text-design-live">{t(comparisonError)}</p>
          : (
            <>
              <div data-reveal-grid className="grid items-start gap-4 lg:grid-cols-[1fr_1.3fr]">
                <ComparisonRadar {...data} />
                <section className={resultPanel}>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-design-line px-5 py-4">
                    <h2 className={resultHeading}>{t('sideBySide')}</h2>
                    {!!rows.length && <DataExport compact filename={`compare-${a.playerId}-${b.playerId}`} title={t('title')}
                      columns={[t('metric'), data.player1.name, data.player2.name]} rows={rows.map(({ label, left, right }) => [label, left, right])} />}
                  </div>
                  {rows.length === 0 ? <p className="p-4 text-sm text-design-mute">{t('noMetrics')}</p> : <table className="w-full text-sm">
                    <thead><tr className="font-mono text-[10px] tracking-widest text-design-mute uppercase">
                      <th scope="col" className="max-w-32 px-3 py-2 text-left font-medium text-design-accent-text">
                        {data.player1.name}
                        <StatsContext person={data.player1} />
                      </th>
                      <th scope="col" className="font-medium">{t('metric')}</th>
                      <th scope="col" className="max-w-32 px-3 py-2 text-right font-medium text-design-info">
                        {data.player2.name}
                        <StatsContext person={data.player2} />
                      </th>
                    </tr></thead>
                    <tbody className="font-mono tabular-nums">
                      {rows.map(({ key, label, left, right, appliesLeft, appliesRight }) => {
                        const leftCount = data.player1.stats?.metricMatches?.[key]
                        const rightCount = data.player2.stats?.metricMatches?.[key]
                        const difference = shared && left != null && right != null && !leftCount && !rightCount && key !== 'goalsConceded'
                          ? (left - right) * (key === 'goalsConcededPer90' ? -1 : 1) : 0
                        const leftLeads = difference > 0
                        const rightLeads = difference < 0
                        return (
                          <tr key={key} className="border-t border-design-line">
                            <td className={cn('px-4 py-2 font-bold text-design-mute', leftLeads && 'text-design-accent-text')}>
                              {appliesLeft ? left ?? '—' : <abbr title={t('notApplicable')}>N/A</abbr>}{leftLeads && <span aria-hidden="true"> ◀</span>}
                              {left !== null && leftCount && <small className="block font-sans font-normal">{t('recordedMatches', { count: leftCount })}</small>}
                            </td>
                            <th scope="row" className="text-center font-sans text-xs font-normal text-design-mute">{label}</th>
                            <td className={cn('px-4 py-2 text-right font-bold text-design-mute', rightLeads && 'text-design-info')}>
                              {rightLeads && <span aria-hidden="true">▶ </span>}{appliesRight ? right ?? '—' : <abbr title={t('notApplicable')}>N/A</abbr>}
                              {right !== null && rightCount && <small className="block font-sans font-normal">{t('recordedMatches', { count: rightCount })}</small>}
                            </td>
                          </tr>
                        )
                      })}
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
