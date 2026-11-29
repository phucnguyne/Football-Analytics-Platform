'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { CompetitionSelector } from '@/components/seasons/CompetitionSelector'
import { SeasonSelector } from '@/components/seasons/SeasonSelector'
import { TeamCrest } from '@/components/teams/TeamCrest'
import { DataExport } from '@/components/ui/DataExport'
import { DataSourceLabel } from '@/components/ui/DataSourceLabel'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Container } from '@/components/ui/grid'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { useStandingTables } from '@/hooks/useStandings'
import { defaultCompetition, getCompetition } from '@/lib/competition-seasons'
import { cn } from '@/lib/utils'

const columns = ['position', 'club', 'played', 'won', 'drawn', 'lost', 'gf', 'ga', 'gd', 'points'] as const
const numberCell = 'w-12 break-words px-1 text-center'
const goalCell = `hidden md:table-cell ${numberCell}`

export default function StandingsPage() {
  const t = useTranslations('Export')
  const common = useTranslations('Common')
  const [competition, setCompetition] = useState(defaultCompetition.code)
  const [seasonId, setSeasonId] = useState('')
  const { data: tables, isLoading, isError, refetch } = useStandingTables(competition, seasonId || undefined)
  const title = t('standings', { competition: getCompetition(competition)?.name ?? defaultCompetition.name })
  const isPremierLeague = competition === defaultCompetition.code

  return (
    <Container size="2xl" className="space-y-5 py-7 sm:py-9">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
        <div className="flex flex-col gap-2 sm:flex-row">
          <CompetitionSelector value={competition} className="sm:w-56" onChange={(code) => {
            setCompetition(code)
            setSeasonId('')
          }} />
          <SeasonSelector competition={competition} value={seasonId} onChange={setSeasonId} />
        </div>
      </div>

      {isLoading ? (
        <PageSkeleton variant="table" />
      ) : isError || !tables ? (
        <ErrorMessage onRetry={refetch} />
      ) : tables.length === 0 ? (
        <p className="rounded-lg border bg-card px-4 py-6 text-sm text-muted-foreground">{common('empty')}</p>
      ) : tables.map(({ group, rows: standings }, index) => (
        <div key={group ?? index} className="overflow-hidden rounded-lg border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
            {group && <h2 className="font-semibold">{t('standingGroup', { group })}</h2>}
            <DataSourceLabel kind="real" />
            <DataExport
              filename={`${competition.toLowerCase()}-standings-${seasonId || 'current'}${group ? `-${group}` : ''}`}
              title={group ? `${title} · ${t('standingGroup', { group })}` : title}
              columns={columns.map((column) => t(column))}
              rows={standings.map((row) => [
                row.position, row.team.name, row.playedGames, row.won, row.draw, row.lost,
                row.goalsFor, row.goalsAgainst, row.goalDifference, row.points,
              ])}
              landscape
            />
          </div>
          <div role="region" aria-label={group ? t('standingGroup', { group }) : title} tabIndex={0}
            className="overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
            <table className="w-full min-w-[30rem] table-fixed text-sm md:min-w-[38rem]">
              <thead className="border-b bg-muted/45 text-xs text-muted-foreground">
                <tr>
                  <th scope="col" aria-label={t('position')} className="w-9 py-3 text-center sm:w-14">#</th>
                  <th scope="col" className="w-32 text-left sm:w-auto">{t('club')}</th>
                  <th scope="col" className={numberCell}>{t('played')}</th>
                  <th scope="col" className={cn(numberCell, 'font-bold text-primary')}>{t('points')}</th>
                  <th scope="col" className={numberCell}>{t('won')}</th>
                  <th scope="col" className={numberCell}>{t('drawn')}</th>
                  <th scope="col" className={numberCell}>{t('lost')}</th>
                  <th scope="col" className={goalCell}>{t('gf')}</th>
                  <th scope="col" className={goalCell}>{t('ga')}</th>
                  <th scope="col" className={numberCell}>{t('gd')}</th>
                </tr>
              </thead>
              <tbody className="divide-y tabular-nums">
                {standings.map((row) => (
                  <tr key={row.team.id} className="hover:bg-muted/30">
                    <td className="text-center font-semibold">
                      <span className={cn(
                        'inline-flex size-6 items-center justify-center rounded-md text-xs',
                        isPremierLeague && row.position <= 4 && 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
                        isPremierLeague && row.position === 5 && 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
                        isPremierLeague && row.position >= 18 && 'bg-destructive/15 text-destructive',
                      )}>{row.position}</span>
                    </td>
                    <th scope="row" className="py-3 pr-2 text-left">
                      <Link href={`/teams/${row.team.id}?competition=${competition}`} className="flex items-center gap-2.5 font-semibold hover:text-primary">
                        <TeamCrest team={row.team} size={24} />
                        <span className="break-words">{row.team.name}</span>
                      </Link>
                    </th>
                    <td className={numberCell}>{row.playedGames}</td>
                    <td className={cn(numberCell, 'font-bold text-primary')}>{row.points}</td>
                    <td className={numberCell}>{row.won}</td>
                    <td className={numberCell}>{row.draw}</td>
                    <td className={numberCell}>{row.lost}</td>
                    <td className={goalCell}>{row.goalsFor}</td>
                    <td className={goalCell}>{row.goalsAgainst}</td>
                    <td className={numberCell}>{row.goalDifference > 0 ? `+${row.goalDifference}` : row.goalDifference}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </Container>
  )
}
