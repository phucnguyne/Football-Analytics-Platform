'use client'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { Container, Grid } from '@/components/ui/grid'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useTeams } from '@/hooks/useTeams'
import { CardGridSkeleton } from '@/components/ui/Skeleton'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { CompetitionSelector } from '@/components/seasons/CompetitionSelector'
import { SeasonSelector } from '@/components/seasons/SeasonSelector'
import { TeamCrest } from '@/components/teams/TeamCrest'
import { defaultCompetition, getCompetition } from '@/lib/competition-seasons'
import { useState } from 'react'

export default function TeamsPage() {
  const t = useTranslations('Team')
  const [competition, setCompetition] = useState(defaultCompetition.code)
  const [seasonId, setSeasonId] = useState('')
  const { data: teams, isLoading, isError, refetch } = useTeams(competition, seasonId)

  return (
    <Container className="py-10">
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight mb-2">{t('title')}</h1>
          <p className="text-muted-foreground">{getCompetition(competition)?.name}</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <CompetitionSelector value={competition} className="sm:w-56" onChange={(code) => {
            setCompetition(code)
            setSeasonId('')
          }} />
          <SeasonSelector competition={competition} value={seasonId} onChange={setSeasonId} />
        </div>
      </div>

      {isLoading && <CardGridSkeleton />}
      {isError && <ErrorMessage onRetry={refetch} />}

      {teams && teams.length === 0 && (
        <p className="text-center text-muted-foreground py-12">{t('empty')}</p>
      )}

      <Grid cols={4} gap="lg">
        {teams?.map((team) => (
          <Link key={team.id} href={`/teams/${team.id}?competition=${competition}`}>
            <Card className="group hover:border-primary/50 transition-all cursor-pointer h-full">
              <CardHeader className="items-center text-center pb-2">
                <TeamCrest team={team} size={64} className="mb-2" />
                <CardTitle className="text-sm group-hover:text-primary transition-colors">
                  {team.name}
                </CardTitle>
              </CardHeader>
              {(team.venue || team.founded) && (
                <CardContent className="text-center text-xs text-muted-foreground pt-0">
                  {team.venue && <p className="truncate">{team.venue}</p>}
                  {team.founded && <p>Est. {team.founded}</p>}
                </CardContent>
              )}
            </Card>
          </Link>
        ))}
      </Grid>
    </Container>
  )
}
