'use client'
import { useTranslations } from 'next-intl'
import { useMemo, useState } from 'react'
import { Container } from '@/components/ui/grid'
import { MatchCard } from '@/components/matches/MatchCard'
import { useMatches } from '@/hooks/useMatches'
import { CardGridSkeleton } from '@/components/ui/Skeleton'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import type { Match } from '@/types/TypesBarrel'
import { SeasonSelector } from '@/components/seasons/SeasonSelector'

/** Competitions available on the football-data.org free tier */
const COMPETITIONS = [
  { code: 'PL',  name: 'Premier League',     flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿' },
  { code: 'BL1', name: 'Bundesliga',         flag: '🇩🇪' },
  { code: 'SA',  name: 'Serie A',            flag: '🇮🇹' },
  { code: 'PD',  name: 'La Liga',            flag: '🇪🇸' },
  { code: 'FL1', name: 'Ligue 1',            flag: '🇫🇷' },
  { code: 'PPL', name: 'Primeira Liga',      flag: '🇵🇹' },
  { code: 'ELC', name: 'Championship',       flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿' },
  { code: 'DED', name: 'Eredivisie',         flag: '🇳🇱' },
  { code: 'CL',  name: 'Champions League',   flag: '🇪🇺' },
  { code: 'WC',  name: 'FIFA World Cup',     flag: '🌍' },
]

export default function MatchesPage() {
  const t = useTranslations('Match')
  const [competition, setCompetition] = useState('PL')
  const [seasonId, setSeasonId] = useState('')
  const selectedComp = COMPETITIONS.find((c) => c.code === competition) ?? COMPETITIONS[0]

  const { data: matches, isLoading, isError, refetch } = useMatches(competition, seasonId)

  // Upcoming matches (next 6)
  const upcomingMatches = useMemo(() => {
    if (!matches) return []
    return matches
      .filter((m) => m.status === 'SCHEDULED' || m.status === 'TIMED')
      .sort((a, b) => new Date(a.utcDate).getTime() - new Date(b.utcDate).getTime())
      .slice(0, 6)
  }, [matches])

  // Group by matchday
  const matchdays = useMemo(() => {
    if (!matches) return []
    const groups: Record<number, Match[]> = {}
    matches.forEach((m) => {
      const day = m.matchday || 0
      if (!groups[day]) groups[day] = []
      groups[day].push(m)
    })
    return Object.entries(groups)
      .map(([day, matchArray]) => ({ day: Number(day), matches: matchArray }))
      .sort((a, b) => a.day - b.day)
  }, [matches])

  return (
    <Container size="2xl" className="py-7 sm:py-9">
      {/* Header + Competition Selector */}
      <div className="mb-6 flex flex-col gap-4 border-b pb-5 xl:flex-row xl:items-end">
        <div className="flex-1">
          <h1 className="mb-2 text-3xl font-bold tracking-tight">{t('schedule')}</h1>
          <p className="text-sm text-muted-foreground sm:text-base">
            {t('seasonSchedule', { competition: `${selectedComp.flag} ${selectedComp.name}` })}
          </p>
        </div>

        {/* League picker */}
        <div className="flex flex-col gap-2 sm:flex-row">
          <select
            className="flex h-10 w-full sm:w-56 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            value={competition}
            onChange={(e) => setCompetition(e.target.value)}
            aria-label={t('chooseLeague')}
          >
            {COMPETITIONS.map((c) => (
              <option key={c.code} value={c.code}>
                {c.flag} {c.name}
              </option>
            ))}
          </select>
          <SeasonSelector competition={competition} value={seasonId} onChange={setSeasonId} />
        </div>
      </div>

      {isLoading && <CardGridSkeleton />}
      {isError && <ErrorMessage onRetry={refetch} />}

      {matches && matches.length === 0 && (
        <p className="text-center text-muted-foreground py-12">{t('noMatches')}</p>
      )}

      {/* Upcoming match schedule */}
      {upcomingMatches.length > 0 && (
        <section className="mb-8">
          <div className="flex items-center gap-4 mb-6">
            <h2 className="text-xl font-semibold tracking-tight">
              {t('upcoming')}
            </h2>
            <div className="flex-1 h-px bg-border" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {upcomingMatches.map((match) => (
              <MatchCard key={match.id} match={match} />
            ))}
          </div>
        </section>
      )}

      {/* Full season broken down by matchday */}
      <div className="space-y-8">
        {matchdays.map(({ day, matches: dayMatches }) => (
          <section key={day}>
            <div className="mb-3 flex items-center gap-4">
              <h2 className="text-xl font-semibold tracking-tight">
                {day === 0 ? t('groupStage') : t('matchday', { day })}
              </h2>
              <div className="h-px flex-1 bg-border" />
            </div>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {dayMatches.map((match) => (
                <MatchCard key={match.id} match={match} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </Container>
  )
}
