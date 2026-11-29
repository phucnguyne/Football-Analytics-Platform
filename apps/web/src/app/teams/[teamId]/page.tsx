'use client'
import { useTranslations } from 'next-intl'
import { Suspense, use, useMemo } from 'react'
import { useSearchParams } from 'next/navigation'
import { Container } from '@/components/ui/grid'
import { useQuery } from '@tanstack/react-query'
import { getTeam, getTeamAllMatches } from '@/lib/api'
import { TeamThemeButton } from '@/components/teams/TeamThemeButton'
import { TeamCrest } from '@/components/teams/TeamCrest'
import { FollowTeamButton } from '@/components/dashboard/FollowTeamButton'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { MatchCard } from '@/components/matches/MatchCard'
import { getCompetition } from '@/lib/competition-seasons'
import Link from 'next/link'
import type { Match } from '@/types/TypesBarrel'

export default function TeamDetailsPage({ params }: { params: Promise<{ teamId: string }> }) {
  return <Suspense fallback={<PageSkeleton variant="detail" />}><TeamDetails params={params} /></Suspense>
}

function TeamDetails({ params }: { params: Promise<{ teamId: string }> }) {
  const t = useTranslations('Team')
  const { teamId } = use(params)
  const competition = getCompetition(useSearchParams().get('competition'))?.code
  const playersHref = `/players?${new URLSearchParams({ teamId, ...(competition ? { competition } : {}) })}`
  
  const { data: team, isLoading, isError } = useQuery({
    queryKey: ['team', teamId],
    queryFn: () => getTeam(teamId),
    enabled: !!teamId
  })

  const { data: matches } = useQuery({
    queryKey: ['team-matches', teamId],
    queryFn: () => getTeamAllMatches(teamId),
    enabled: !!teamId
  })

  // Group matches by competition name
  const matchesByCompetition = useMemo(() => {
    if (!matches) return []
    const groups: Record<string, Match[]> = {}
    matches.forEach(m => {
      const compName = m.competition?.name || 'Other'
      if (!groups[compName]) groups[compName] = []
      groups[compName].push(m)
    })
    return Object.entries(groups).map(([comp, matchList]) => ({ comp, matches: matchList }))
  }, [matches])

  if (isLoading) return <PageSkeleton variant="detail" />
  if (isError || !team) return <ErrorMessage />

  return (
    <Container size="2xl" className="py-10">
      {/* Back link */}
      <Link href="/teams" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-primary transition-colors mb-6">
        ← {t('back')}
      </Link>

      {/* Header */}
      <div className="broadcast-panel field-lines mb-8 flex flex-wrap items-center gap-5 p-4 sm:p-6">
        <TeamCrest team={team} size={100} />
        <div className="min-w-0 flex-1 bg-card p-2">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="broadcast-title">{team.name}</h1>
            <FollowTeamButton teamId={Number(teamId)} />
            <TeamThemeButton name={team.name} colors={team.clubColors} />
          </div>
          <p className="text-xl text-muted-foreground">{team.shortName}</p>
        </div>
        <div className="flex flex-col sm:flex-row gap-3">
          <Link
            href={playersHref}
            className="px-6 py-3 rounded-xl bg-primary text-primary-foreground font-semibold hover:bg-primary/90 transition-colors shadow-lg text-center"
          >
            View All Players
          </Link>
          <Link
            href={`/teams/${teamId}/scouting`}
            className="px-6 py-3 rounded-xl bg-amber-500 text-black font-semibold hover:bg-amber-400 transition-colors shadow-lg text-center flex items-center gap-2 justify-center"
          >
            🔍 {t('scouting')}
          </Link>
        </div>
      </div>

      {/* Info cards */}
      <div className="grid md:grid-cols-2 gap-8 mb-12">
        <div className="bg-card p-6 rounded-2xl border">
          <h2 className="text-2xl font-semibold mb-4">{t('info')}</h2>
          <dl className="grid grid-cols-2 gap-y-4">
            <dt className="text-muted-foreground">{t('founded')}</dt>
            <dd className="font-medium">{team.founded || 'N/A'}</dd>
            <dt className="text-muted-foreground">{t('venue')}</dt>
            <dd className="font-medium">{team.venue || 'N/A'}</dd>
            <dt className="text-muted-foreground">{t('colors')}</dt>
            <dd className="font-medium">{team.clubColors || 'N/A'}</dd>
            <dt className="text-muted-foreground">{t('address')}</dt>
            <dd className="font-medium">{team.address || 'N/A'}</dd>
            <dt className="text-muted-foreground">{t('site')}</dt>
            <dd className="font-medium">
              {team.website ? <a href={team.website} target="_blank" rel="noreferrer" className="text-primary hover:underline">{team.website}</a> : 'N/A'}
            </dd>
          </dl>
        </div>

        <div className="bg-card p-6 rounded-2xl border">
          <h2 className="text-2xl font-semibold mb-4">{t('details')}</h2>
          <dl className="grid grid-cols-2 gap-y-4">
            <dt className="text-muted-foreground">{t('owner')}</dt>
            <dd className="font-medium">{team.owner || 'N/A'}</dd>
            <dt className="text-muted-foreground">{t('sponsor')}</dt>
            <dd className="font-medium">{team.sponsor || 'N/A'}</dd>
          </dl>
          <div className="mt-6">
            <h3 className="font-medium mb-2">{t('history')}</h3>
            <p className="text-sm text-muted-foreground">{team.history || 'No history available.'}</p>
          </div>
        </div>
      </div>

      {/* Coaching Staff */}
      <div className="bg-card p-6 rounded-2xl border mb-12">
        <h2 className="text-2xl font-semibold mb-6 flex items-center gap-2">
          <span className="w-2 h-6 bg-primary rounded-full" />
          Coaching Staff
        </h2>

        <h3 className="text-lg font-medium mb-4 text-primary">{t('coach')}</h3>
        {team.coach ? (
          <div className="flex items-center gap-4 bg-muted/30 p-4 rounded-xl border max-w-sm">
            <div className="w-16 h-16 bg-muted rounded-full flex items-center justify-center text-2xl">
              👨‍💼
            </div>
            <div>
              <div className="font-bold text-lg">{team.coach.name}</div>
              {team.coach.nationality && <div className="text-sm text-muted-foreground">{team.coach.nationality}</div>}
              {team.coach.dateOfBirth && <div className="text-xs text-muted-foreground mt-1">Born: {team.coach.dateOfBirth}</div>}
            </div>
          </div>
        ) : (
          <p className="text-muted-foreground italic">{t('noCoach')}</p>
        )}
      </div>

      {/* Full Season Matches History - grouped by competition */}
      <div>
        <h2 className="text-2xl font-bold mb-6">{t('results')}</h2>
        
        {matchesByCompetition.length === 0 && (
          <p className="text-muted-foreground text-center py-8">{t('noMatches')}</p>
        )}

        <div className="space-y-10">
          {matchesByCompetition.map(({ comp, matches: compMatches }) => (
            <div key={comp}>
              <div className="flex items-center gap-3 mb-6">
                <span className="text-lg font-semibold text-primary">{comp}</span>
                <span className="text-xs text-muted-foreground bg-muted px-2 py-0.5 rounded-full">{compMatches.length} matches</span>
                <div className="flex-1 h-px bg-border" />
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {compMatches.map((match: Match) => (
                  <MatchCard key={match.id} match={match} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </Container>
  )
}
