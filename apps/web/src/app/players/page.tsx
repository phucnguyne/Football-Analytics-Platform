'use client'
import { useTranslations } from 'next-intl'
import { Search } from 'lucide-react'
import { Suspense, useState } from 'react'
import { Container } from '@/components/ui/grid'
import { Input } from '@/components/ui/input'
import { usePlayers } from '@/hooks/usePlayers'
import { useTeams } from '@/hooks/useTeams'
import { CardGridSkeleton } from '@/components/ui/Skeleton'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { DesignPageHeader } from '@/components/ui/DesignPageHeader'
import { DesignSelect } from '@/components/ui/DesignSelect'
import { DesignLabel } from '@/components/home/DesignScoreCard'
import { cn } from '@/lib/utils'
import { PlayerPhoto } from '@/components/players/PlayerPhoto'
import { CompetitionSelector } from '@/components/seasons/CompetitionSelector'
import { TeamCrest } from '@/components/teams/TeamCrest'
import { defaultCompetition, getCompetition } from '@/lib/competition-seasons'

import { useSearchParams } from 'next/navigation'
import Link from 'next/link'

function PositionBadge({ position }: { position: string }) {
  const pos = position.toUpperCase()
  const color =
    pos.includes('GOAL') ? 'text-design-warn' :
    pos.includes('DEF')  ? 'text-design-info' :
    pos.includes('MID')  ? 'text-design-accent-text' : 'text-design-live'
  return (
    <span className={cn('block font-mono text-[10px] font-bold tracking-widest uppercase', color)}>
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
  const club = teams?.find((team) => team.id === activeTeam)
  const { data: players, isLoading, isError, refetch } = usePlayers(activeTeam, competition)

  const filtered = players?.filter((p) =>
    p.name.toLowerCase().includes(search.toLowerCase())
  )

  return (
    <div className="design-reference bg-design-bg text-design-fg">
      <DesignPageHeader title={t('title')} description={t('browse')} kicker={<DesignLabel kind="recorded">{getCompetition(competition)?.name}</DesignLabel>}>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
          <CompetitionSelector design value={competition} className="sm:w-56" onChange={(code) => {
            setCompetition(code)
            setSelectedTeamId('')
            setSearch('')
          }} />
          <DesignSelect label={t('club')} className="shrink-0 sm:w-52"
            value={activeTeam}
            aria-label={t('club')}
            disabled={!activeTeam}
            onChange={(e) => setSelectedTeamId(e.target.value)}
          >
            {activeTeam && !teams?.some((team) => team.id === activeTeam) && <option value={activeTeam}>{t('club')}</option>}
            {teams?.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </DesignSelect>
          <div className="relative w-full max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2 text-design-mute" aria-hidden="true" />
            <Input
              placeholder={t('search')}
              aria-label={t('search')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-12 rounded-none border-design-line bg-design-panel pl-9"
            />
          </div>
        </div>
      </DesignPageHeader>

      <Container className="space-y-5 py-10">
        {club && <Link href={`/teams/${club.id}?competition=${competition}`} className="inline-flex items-center gap-3 font-semibold hover:underline">
          <TeamCrest team={club} size={36} />
          {club.name}
        </Link>}
        {(loadingTeams || isLoading) && <CardGridSkeleton />}
        {teamsError && <ErrorMessage onRetry={refetchTeams} />}
        {isError && <ErrorMessage onRetry={refetch} />}

        {(!activeTeam || filtered?.length === 0) && !loadingTeams && !isLoading && !teamsError && (
          <p className="text-center text-muted-foreground py-12">{t('empty')}</p>
        )}

        <ul data-reveal-grid className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {filtered?.map((player) => (
            <li key={player.id}>
              <Link href={`/players/${player.id}`} className="group relative flex h-full items-center gap-4 overflow-hidden border border-design-line bg-design-panel p-4 transition-colors hover:border-design-accent/60">
                <span data-shirt-number={player.shirtNumber ?? undefined}
                  aria-label={player.shirtNumber != null ? t('shirtNumberLabel', { number: player.shirtNumber }) : t('shirtNumberUnknown')}
                  role="img"
                  className={cn('pointer-events-none absolute top-2 right-3 font-mono font-bold tabular-nums',
                    player.shirtNumber == null ? 'pt-1 text-xl text-design-mute' :
                      'text-4xl text-design-fg/15 [-webkit-text-stroke:1px_var(--mute)] group-hover:text-design-accent/20')}>
                  {player.shirtNumber ?? '—'}
                </span>
                <PlayerPhoto
                  playerId={player.id}
                  teamId={club ? Number(club.id) : undefined}
                  name={player.name}
                  photo={player.photo}
                  className="size-14 shrink-0 rounded-full border border-design-line"
                />
                <span className={cn('relative min-w-0 flex-1', (player.shirtNumber ?? 0) >= 100 ? 'pr-16' : 'pr-12')}>
                  <span className="block truncate font-bold group-hover:text-design-accent-text" title={player.name}>{player.name}</span>
                  {player.position && <PositionBadge position={String(player.position)} />}
                  <span className="mt-1 flex items-center gap-1.5 text-xs text-design-mute">
                    {club && <TeamCrest team={club} size={14} />}
                    {[club?.shortName, player.nationality].filter(Boolean).join(' · ')}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Container>
    </div>
  )
}

export default function PlayersPage() {
  return (
    <Suspense fallback={<CardGridSkeleton />}>
      <PlayersContent />
    </Suspense>
  )
}
