'use client'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { Container } from '@/components/ui/grid'
import { useTeams } from '@/hooks/useTeams'
import { CardGridSkeleton } from '@/components/ui/Skeleton'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { DesignPageHeader } from '@/components/ui/DesignPageHeader'
import { DesignArrow, DesignLabel } from '@/components/home/DesignScoreCard'
import { CompetitionSelector } from '@/components/seasons/CompetitionSelector'
import { SeasonSelector } from '@/components/seasons/SeasonSelector'
import { TeamCrest } from '@/components/teams/TeamCrest'
import { DesignFormPill } from '@/components/teams/DesignFormPill'
import { clubPresentation } from '@/components/teams/club-presentation'
import { defaultCompetition, getCompetition } from '@/lib/competition-seasons'
import { recentTeamForm } from '@/lib/team-form'
import { useMatches } from '@/hooks/useMatches'
import { useStandingTables } from '@/hooks/useStandings'
import { useMemo, useState } from 'react'

export default function TeamsPage() {
  const t = useTranslations('Team')
  const [competition, setCompetition] = useState(defaultCompetition.code)
  const [seasonId, setSeasonId] = useState('')
  const { data: teams, isLoading, isError, refetch } = useTeams(competition, seasonId)
  const { data: tables } = useStandingTables(competition, seasonId || undefined)
  const { data: fixtures } = useMatches(competition, seasonId)
  const results = useMemo(() => recentTeamForm(fixtures ?? []), [fixtures])
  const standings = new Map(tables?.flatMap(({ rows }) => rows.map((row) => [row.team.id, row] as const)))
  const league = getCompetition(competition) ?? defaultCompetition

  return (
    <div className="design-reference bg-design-bg text-design-fg">
      <DesignPageHeader title={t('title')} description={t('directoryDescription', { competition: league.name })}
        kicker={<DesignLabel kind="recorded">{league.name}</DesignLabel>} actions={
        <div className="flex flex-col gap-2 sm:flex-row">
          <CompetitionSelector design value={competition} className="sm:w-56" onChange={(code) => {
            setCompetition(code)
            setSeasonId('')
          }} />
          <SeasonSelector design competition={competition} value={seasonId} onChange={setSeasonId} />
        </div>
      } />

      <Container className="space-y-5 py-10">
        {isLoading && <CardGridSkeleton />}
        {isError && <ErrorMessage onRetry={refetch} />}

        {teams && teams.length === 0 && (
          <p className="text-center text-muted-foreground py-12">{t('empty')}</p>
        )}

        <ul data-reveal-grid className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {teams?.slice().sort((a, b) => a.name.localeCompare(b.name)).map((team) => {
            const { code, color } = clubPresentation(team.name, team.shortName)
            const standing = standings.get(team.id)
            const form = results.get(team.id)
            return (
              <li key={team.id}>
                <Link href={`/teams/${team.id}?competition=${competition}`}
                  className="design-link-edge group relative flex h-full flex-col overflow-hidden border border-design-line bg-design-panel p-5 transition-colors hover:border-design-accent/60 focus-visible:border-design-accent">
                  <span className="absolute inset-x-0 top-0 h-1" style={{ background: color }} aria-hidden="true" />
                  <span aria-hidden="true" className="pointer-events-none absolute -right-4 -bottom-6 text-[90px] leading-none font-black text-transparent italic opacity-40 [-webkit-text-stroke:1px_var(--line)]">{code}</span>
                  <div className="relative flex items-start justify-between">
                    <TeamCrest team={team} size={52} />
                    {standing && <span className="font-mono text-xs text-design-mute">#{standing.position}</span>}
                  </div>
                  <div className="relative mt-4 flex items-center justify-between gap-2">
                    <p className="font-black uppercase italic group-hover:text-design-accent-text group-focus-visible:text-design-accent-text">{team.name}</p>
                    <DesignArrow className="design-card-arrow" />
                  </div>
                  {(team.venue || team.founded) && (
                    <p className="relative text-xs text-design-mute">{[team.venue, team.founded && `${t('founded')} ${team.founded}`].filter(Boolean).join(' · ')}</p>
                  )}
                  {(form?.length || standing) && (
                    <div className="relative mt-auto flex items-center gap-1 pt-3">
                      {form?.map((result, index) => <DesignFormPill key={index} result={result} />)}
                      {standing && <span className="ml-auto whitespace-nowrap font-mono text-sm font-bold">
                        {standing.points} <span className="text-[10px] text-design-mute uppercase">{t('pointsShort')}</span>
                      </span>}
                    </div>
                  )}
                </Link>
              </li>
            )
          })}
        </ul>
      </Container>
    </div>
  )
}
