'use client'
import { useTranslations } from 'next-intl'
import { Suspense, useState } from 'react'
import { Container, Grid } from '@/components/ui/grid'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { usePlayers } from '@/hooks/usePlayers'
import { useTeams } from '@/hooks/useTeams'
import { CardGridSkeleton } from '@/components/ui/Skeleton'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { cn } from '@/lib/utils'
import { PlayerPhoto } from '@/components/players/PlayerPhoto'
import { CompetitionSelector } from '@/components/seasons/CompetitionSelector'
import { defaultCompetition, getCompetition } from '@/lib/competition-seasons'

import { useSearchParams } from 'next/navigation'
import Link from 'next/link'

function PositionBadge({ position }: { position: string }) {
  const pos = position.toUpperCase()
  const color =
    pos.includes('GOAL') ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400' :
    pos.includes('DEF')  ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400' :
    pos.includes('MID')  ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' :
                           'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400'
  return (
    <span className={cn('px-2 py-0.5 text-[10px] font-bold tracking-wider rounded uppercase', color)}>
      {position}
    </span>
  )
}

function PlayersContent() {
  const searchParams = useSearchParams()
  const urlTeamId = searchParams.get('teamId') ?? ''
  const urlCompetition = getCompetition(searchParams.get('competition'))?.code ?? defaultCompetition.code
  return <PlayersDirectory key={`${urlCompetition}:${urlTeamId}`} urlCompetition={urlCompetition} urlTeamId={urlTeamId} />
}

function PlayersDirectory({ urlCompetition, urlTeamId }: { urlCompetition: string; urlTeamId: string }) {
  const t = useTranslations('Player')
  const [competition, setCompetition] = useState(urlCompetition)
  const [selectedTeamId, setSelectedTeamId] = useState(urlTeamId)
  const [search, setSearch] = useState('')

  const { data: teams, isLoading: loadingTeams, isError: teamsError, refetch: refetchTeams } = useTeams(competition)
  const activeTeam = selectedTeamId || teams?.[0]?.id || ''
  const { data: players, isLoading, isError, refetch } = usePlayers(activeTeam)

  const filtered = players?.filter((p) =>
    p.name.toLowerCase().includes(search.toLowerCase())
  )

  return (
    <Container className="py-10">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight mb-2">{t('title')}</h1>
        <p className="text-muted-foreground">{t('browse')}</p>
      </div>

      {/* Controls */}
      <div className="flex flex-col sm:flex-row gap-4 mb-8">
        <CompetitionSelector value={competition} className="sm:w-56" onChange={(code) => {
          setCompetition(code)
          setSelectedTeamId('')
          setSearch('')
        }} />
        <select
          className="flex h-10 w-full sm:w-64 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          value={activeTeam}
          aria-label={t('club')}
          disabled={!activeTeam}
          onChange={(e) => setSelectedTeamId(e.target.value)}
        >
          {activeTeam && !teams?.some((team) => team.id === activeTeam) && <option value={activeTeam}>{t('club')}</option>}
          {teams?.map((t) => (
            <option key={t.id} value={t.id}>{t.name}</option>
          ))}
        </select>
        <Input
          placeholder={t('search')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="sm:max-w-xs"
        />
      </div>

      {(loadingTeams || isLoading) && <CardGridSkeleton />}
      {teamsError && <ErrorMessage onRetry={refetchTeams} />}
      {isError && <ErrorMessage onRetry={refetch} />}

      {(!activeTeam || filtered?.length === 0) && !loadingTeams && !isLoading && !teamsError && (
        <p className="text-center text-muted-foreground py-12">{t('empty')}</p>
      )}

      <Grid cols={4} gap="lg">
        {filtered?.map((player) => (
          <Link href={`/players/${player.id}`} key={player.id}>
            <Card className="group hover:border-primary/50 transition-all h-full cursor-pointer">
              <CardHeader className="items-center text-center pb-2">
                <PlayerPhoto
                  playerId={player.id}
                  name={player.name}
                  photo={player.photo}
                  className="mb-2 h-20 w-20 rounded-full border-2 border-primary/20"
                />
                <CardTitle className="text-sm group-hover:text-primary transition-colors">
                  {player.name}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-center space-y-1 pt-0">
                {player.position && (
                  <PositionBadge position={String(player.position)} />
                )}
                {player.nationality && (
                  <p className="text-xs text-muted-foreground">{player.nationality}</p>
                )}
                {player.shirtNumber && (
                  <p className="text-xs text-muted-foreground">#{player.shirtNumber}</p>
                )}
              </CardContent>
            </Card>
          </Link>
        ))}
      </Grid>
    </Container>
  )
}

export default function PlayersPage() {
  return (
    <Suspense fallback={<CardGridSkeleton />}>
      <PlayersContent />
    </Suspense>
  )
}
