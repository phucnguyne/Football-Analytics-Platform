'use client'

import { useLocale, useNow, useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { DesignLabel, DesignScoreCard, designMatchFromFixture } from '@/components/home/DesignScoreCard'
import { CompetitionSelector } from '@/components/seasons/CompetitionSelector'
import { SeasonSelector } from '@/components/seasons/SeasonSelector'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { DesignPageHeader } from '@/components/ui/DesignPageHeader'
import { Container } from '@/components/ui/grid'
import { CardGridSkeleton } from '@/components/ui/Skeleton'
import { useMatches } from '@/hooks/useMatches'
import { useMatchLive } from '@/hooks/useMatchLive'
import { defaultCompetition, getCompetition, parseSeasonIdentifier } from '@/lib/competition-seasons'
import { getMatchdays, getUpcomingFixtures } from '@/lib/match-schedule'
import { cn } from '@/lib/utils'
import type { Match } from '@/types/TypesBarrel'

const views = {
  matchdays: '/matches',
  upcoming: '/matches/upcoming',
} as const

type ScheduleView = keyof typeof views

function scheduleHref(view: ScheduleView, competition: string, seasonId: string) {
  const params = new URLSearchParams()
  if (competition !== defaultCompetition.code) params.set('competition', competition)
  if (seasonId) params.set('seasonId', seasonId)
  const query = params.toString()
  return query ? `${views[view]}?${query}` : views[view]
}

function groupByKickoffDate(matches: Match[], formatDate: (date: Date) => string) {
  const groups = new Map<string, Match[]>()
  for (const match of matches) {
    const label = formatDate(new Date(match.utcDate))
    const group = groups.get(label)
    if (group) group.push(match)
    else groups.set(label, [match])
  }
  return Array.from(groups, ([label, fixtures]) => ({ key: label, label, matches: fixtures }))
}

function MatchdayRail({ days }: { days: number[] }) {
  const t = useTranslations('Match')
  const rail = useRef<HTMLDivElement>(null)
  const nav = useRef<HTMLElement>(null)
  const [active, setActive] = useState(days[0])
  const roundKey = days.join(',')

  useEffect(() => {
    const rounds = roundKey.split(',').map(Number).flatMap((day) => {
      const section = document.getElementById(`matchday-${day}`)
      return section ? [{ day, section }] : []
    })
    let frame = 0
    let lastDay: number | undefined
    function measure() {
      frame = 0
      const header = document.querySelector('body header')?.getBoundingClientRect().bottom ?? 0
      const readingLine = header + (nav.current?.offsetHeight ?? 0) + 72
      const round = rounds.findLast(({ section }) => section.getBoundingClientRect().top <= readingLine) ?? rounds[0]
      if (!round || round.day === lastDay) return
      lastDay = round.day
      setActive(round.day)
      const bar = rail.current
      const link = bar?.querySelector<HTMLAnchorElement>(`[data-day="${round.day}"]`)
      if (bar && link) bar.scrollLeft = link.offsetLeft - bar.clientWidth / 2 + link.clientWidth / 2
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    schedule()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
    }
  }, [roundKey])

  return (
    <nav ref={nav} aria-label={t('jumpToMatchday')} className="sticky top-[var(--site-header-height)] z-30 border-b border-design-line bg-design-bg/90 backdrop-blur-xl">
      <Container size="2xl">
        <div ref={rail} className="relative flex gap-1 overflow-x-auto py-2 [scrollbar-width:none]">
          {[...days].reverse().map((day) => (
            <a href={`#matchday-${day}`} key={day} data-day={day}
              aria-current={active === day ? 'location' : undefined} aria-label={t('matchday', { day })}
              className={cn('relative flex h-9 min-w-11 shrink-0 items-center justify-center rounded-md px-2 font-mono text-xs font-bold transition-colors',
                active === day ? 'bg-design-accent text-design-ink' : 'text-design-mute hover:bg-design-panel2 hover:text-design-fg')}>
              {day === days[0] && active !== day && <span className="absolute top-1 right-1 size-1.5 rounded-full bg-design-live" aria-hidden="true" />}
              {day}
            </a>
          ))}
        </div>
      </Container>
    </nav>
  )
}

export function MatchSchedule({ view }: { view: ScheduleView }) {
  const t = useTranslations('Match')
  const locale = useLocale()
  const now = useNow({ updateInterval: 60_000 })
  const router = useRouter()
  const params = useSearchParams()
  const selected = getCompetition(params.get('competition')) ?? defaultCompetition
  const season = parseSeasonIdentifier(params.get('seasonId'))
  const seasonId = season === undefined ? '' : String(season)
  const upcoming = view === 'upcoming'
  const { data, isPending, isPlaceholderData, isError, refetch } = useMatches(selected.code, seasonId)
  const { liveMatchesArray } = useMatchLive(!seasonId)
  const isLoading = isPending || isPlaceholderData
  const liveById = new Map(liveMatchesArray.map((match) => [String(match.matchId), match]))
  const matches = isLoading ? [] : (data ?? []).map((match): Match => {
    const live = seasonId ? undefined : liveById.get(match.id)
    if (!live) return match
    return {
      ...match,
      status: live.status as Match['status'],
      minute: live.minute ?? undefined,
      score: { ...match.score, homeTeamGoals: live.homeGoals, awayTeamGoals: live.awayGoals },
    }
  })
  const datesByLocale = new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : locale, {
    weekday: 'short', day: 'numeric', month: 'short',
  })
  const formatDate = (date: Date) => datesByLocale.format(date)
  const groups = upcoming
    ? groupByKickoffDate(getUpcomingFixtures(matches, now.getTime()), formatDate)
    : getMatchdays(matches, now.getTime()).map(({ day, matches }) => ({
      key: day, label: day === 0 ? t('unnumbered') : t('matchday', { day }), matches,
    }))
  const matchdays = groups.flatMap(({ key }) => typeof key === 'number' && key > 0 ? [key] : [])

  return (
    <div className="design-reference bg-design-bg text-design-fg">
      <DesignPageHeader title={t(upcoming ? 'fixturesTitle' : 'matchesTitle')} kicker={<DesignLabel kind="recorded">{selected.name}</DesignLabel>}
        description={t(upcoming ? 'fixtureOrder' : 'roundOrder')}
        actions={
          <div className="flex flex-col gap-2 sm:flex-row">
            <CompetitionSelector design className="sm:w-56" value={selected.code}
              onChange={(code) => router.replace(scheduleHref(view, code, ''), { scroll: false })} />
            <SeasonSelector design competition={selected.code} value={seasonId}
              onChange={(value) => router.replace(scheduleHref(view, selected.code, value), { scroll: false })} />
          </div>
        }>
        <nav aria-label={t('scheduleViews')} className="mt-6 flex gap-1 border-b border-design-line">
          {(['matchdays', 'upcoming'] as const).map((item) => (
            <Link key={item} href={scheduleHref(item, selected.code, seasonId)} aria-current={view === item ? 'page' : undefined}
              className={cn(
                'relative -mb-px border-b-2 px-4 py-3 text-xs font-bold tracking-wider uppercase',
                item === view ? 'border-design-accent text-design-fg' : 'border-transparent text-design-mute hover:text-design-fg',
              )}>
              {t(item === 'upcoming' ? 'upcomingTab' : 'matchdaysTab')}
            </Link>
          ))}
        </nav>
      </DesignPageHeader>
      {!upcoming && matchdays.length > 0 && <MatchdayRail key={`${selected.code}:${seasonId}`} days={matchdays} />}
      <Container size="2xl" className="py-10">
        {isLoading && <CardGridSkeleton />}
        {isError && <ErrorMessage onRetry={refetch} />}
        {!isLoading && !isError && groups.length === 0 && (
          <p className="field-lines broadcast-panel px-4 py-8 text-center text-sm text-muted-foreground">
            <span className="bg-card px-2">{t(upcoming ? 'noUpcoming' : 'noMatches')}</span>
          </p>
        )}

        <div className="space-y-16">
          {groups.map(({ key, label, matches }) => {
            const isRound = typeof key === 'number' && key > 0
            const dates = upcoming ? [{ key: label, label, matches }] : groupByKickoffDate(matches, formatDate)
            const played = matches.filter((match) => match.status === 'FINISHED').length
            const live = matches.filter((match) => match.status === 'IN_PLAY' || match.status === 'PAUSED').length
            const pending = matches.filter((match) => match.status === 'SCHEDULED' || match.status === 'TIMED').length
            const off = matches.length - played - live - pending
            const fixtureDate = upcoming ? new Date(matches[0].utcDate) : undefined
            const fixtureRound = upcoming && matches.every((match) => match.matchday === matches[0].matchday)
              ? matches[0].matchday : undefined
            return (
              <section key={key} id={isRound ? `matchday-${key}` : undefined}
                className="grid scroll-mt-14 gap-5 lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-10">
                <div className="flex flex-wrap items-end justify-between gap-3 border-b border-design-line pb-4 lg:sticky lg:top-[calc(var(--site-header-height)+4.25rem)] lg:block lg:self-start lg:border-0 lg:pb-0">
                  <div>
                    {(isRound || upcoming) && <p className="font-mono text-[10px] font-bold tracking-widest text-design-accent-text uppercase">
                      {isRound ? t(live ? 'currentMatchday' : 'matchdayLabel') : fixtureRound ? t('matchday', { day: fixtureRound }) : t('fixturesTitle')}
                    </p>}
                    <h2 className={cn('mt-1 leading-none font-black tracking-tight italic', isRound ? 'text-5xl lg:text-7xl' : 'text-3xl lg:text-4xl')}
                      aria-label={isRound ? label : undefined}>
                      {isRound ? String(key).padStart(2, '0') : fixtureDate
                        ? new Intl.DateTimeFormat(locale, { weekday: 'short' }).format(fixtureDate) : label}
                    </h2>
                    <p className="mt-2 text-sm text-design-mute">{fixtureDate
                      ? new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(fixtureDate)
                      : dates.length === 1 ? dates[0].label : `${dates[0].label} – ${dates.at(-1)?.label}`}</p>
                  </div>
                  <ul className="flex flex-wrap gap-1.5 font-mono text-[10px] font-bold tracking-wider uppercase lg:mt-4 lg:flex-col lg:items-start">
                    {live > 0 && <li className="flex items-center gap-1.5 rounded-full bg-design-live/15 px-2 py-0.5 text-design-live">
                      <span aria-hidden="true" className="size-1.5 rounded-full bg-design-live motion-safe:animate-pulse" />
                      {t('liveCount', { count: live })}
                    </li>}
                    {played > 0 && <li className="rounded-full bg-design-panel2 px-2 py-0.5 text-design-mute">{t('playedCount', { count: played })}</li>}
                    {pending > 0 && <li className="rounded-full bg-design-panel2 px-2 py-0.5 text-design-mute">{t('upcomingCount', { count: pending })}</li>}
                    {off > 0 && <li className="rounded-full border border-design-warn/40 px-2 py-0.5 text-design-warn">{t('offCount', { count: off })}</li>}
                  </ul>
                </div>
                <div className="min-w-0 space-y-6">
                  {dates.map((date) => (
                    <div key={date.key}>
                      <h3 className="mb-3 flex items-center gap-3 font-mono text-[11px] font-bold tracking-widest text-design-mute uppercase">
                        {date.label}<span className="h-px flex-1 bg-design-line" aria-hidden="true" />
                        <span>{t('fixtureCount', { count: date.matches.length })}</span>
                      </h3>
                      <div data-reveal-grid className="grid gap-3 md:grid-cols-2">
                        {date.matches.map((match) => <article key={match.id}><DesignScoreCard match={designMatchFromFixture(match)} /></article>)}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )
          })}
        </div>
      </Container>
    </div>
  )
}
