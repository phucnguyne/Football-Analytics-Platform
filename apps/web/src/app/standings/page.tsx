'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { CompetitionSelector } from '@/components/seasons/CompetitionSelector'
import { SeasonSelector } from '@/components/seasons/SeasonSelector'
import { TeamCrest } from '@/components/teams/TeamCrest'
import { DesignFormPill } from '@/components/teams/DesignFormPill'
import { DataExport } from '@/components/ui/DataExport'
import { DesignLabel } from '@/components/home/DesignScoreCard'
import { DesignPageHeader } from '@/components/ui/DesignPageHeader'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { Container } from '@/components/ui/grid'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { useStandingTables } from '@/hooks/useStandings'
import { useMatches } from '@/hooks/useMatches'
import { defaultCompetition, getCompetition } from '@/lib/competition-seasons'
import { recentTeamForm } from '@/lib/team-form'
import { cn } from '@/lib/utils'

const exportColumns = ['position', 'club', 'played', 'won', 'drawn', 'lost', 'gf', 'ga', 'gd', 'points'] as const
const countColumns = [
  ['playedGames', 'played', 'P'], ['won', 'won', 'W'], ['draw', 'drawn', 'D'], ['lost', 'lost', 'L'],
  ['goalsFor', 'gf', 'GF'], ['goalsAgainst', 'ga', 'GA'], ['goalDifference', 'gd', 'GD'],
] as const

const zones = ['bg-design-accent', 'bg-design-info', 'bg-design-live'] as const
const zoneLabels = ['topFourZone', 'fifthSixthZone', 'bottomThreeZone'] as const

export default function StandingsPage() {
  const t = useTranslations('Export')
  const common = useTranslations('Common')
  const [competition, setCompetition] = useState(defaultCompetition.code)
  const [seasonId, setSeasonId] = useState('')
  const { data: tables, isLoading, isError, refetch } = useStandingTables(competition, seasonId || undefined)
  const { data: fixtures } = useMatches(competition, seasonId || undefined)
  const forms = useMemo(() => recentTeamForm(fixtures ?? []), [fixtures])
  const league = getCompetition(competition) ?? defaultCompetition
  const title = t('tableTitle', { competition: league.name })
  const premierLeague = competition === defaultCompetition.code

  return (
    <div className="design-reference bg-design-bg text-design-fg">
      <DesignPageHeader title={title} kicker={<DesignLabel kind="recorded">{league.name}</DesignLabel>}
        description={t('tableDescription')} actions={
          <div className="flex w-full flex-wrap gap-3 sm:w-auto">
            <CompetitionSelector design value={competition} className="w-full sm:w-52" onChange={(code) => {
              setCompetition(code)
              setSeasonId('')
            }} />
            <SeasonSelector design competition={competition} value={seasonId} onChange={setSeasonId} />
          </div>
        } />

      <Container className="space-y-5 py-10">
        {isLoading ? <PageSkeleton variant="table" /> : isError || !tables ? <ErrorMessage onRetry={refetch} /> :
          tables.length === 0 ? <p className="border border-design-line bg-design-panel px-4 py-6 text-sm text-design-mute">{common('empty')}</p> :
            tables.map(({ group, rows }, index) => (
              <section key={group ?? index} className="space-y-5">
                <div className="flex flex-wrap items-center gap-3">
                  {group && <h2 className="text-xl font-black uppercase italic">{t('standingGroup', { group })}</h2>}
                  <div>
                    <DataExport compact
                      filename={`${competition.toLowerCase()}-standings-${seasonId || 'current'}${group ? `-${group}` : ''}`}
                      title={group ? `${title} · ${t('standingGroup', { group })}` : title}
                      columns={exportColumns.map((column) => t(column))}
                      rows={rows.map((row) => [
                        row.position, row.team.name, row.playedGames, row.won, row.draw, row.lost,
                        row.goalsFor, row.goalsAgainst, row.goalDifference, row.points,
                      ])}
                      landscape />
                  </div>
                </div>
                <div role="region" aria-label={group ? t('standingGroup', { group }) : title} tabIndex={0}
                  className="overflow-x-auto border border-design-line bg-design-panel focus-visible:outline-2 focus-visible:outline-design-accent-text">
                  <table className="w-full min-w-[760px] text-sm">
                    <thead className="bg-design-panel2 font-mono text-[10px] tracking-widest text-design-mute uppercase">
                      <tr>
                        <th scope="col" aria-label={t('position')} className="w-14 px-3 py-3 text-center font-medium">#</th>
                        <th scope="col" className="sticky left-0 z-10 bg-design-panel2 px-3 text-left font-medium">{t('club')}</th>
                        {countColumns.map(([key, label, short]) => (
                          <th key={key} scope="col" title={t(label)} aria-label={t(label)} className="w-12 text-center font-medium">{short}</th>
                        ))}
                        <th scope="col" className="px-3 text-center font-medium">{t('form')}</th>
                        <th scope="col" className="w-16 px-3 text-right font-medium text-design-fg">{t('pointsShort')}</th>
                      </tr>
                    </thead>
                    <tbody className="font-mono tabular-nums">
                      {rows.map((row) => (
                        <tr key={row.team.id} className="border-t border-design-line hover:bg-design-panel2/60">
                          <td className="relative px-3 py-2.5 text-center font-bold">
                            {premierLeague && <span aria-hidden="true" className={cn('absolute inset-y-1 left-0 w-[3px]',
                              row.position <= 4 ? zones[0] : row.position <= 6 ? zones[1] : row.position >= 18 ? zones[2] : '')} />}
                            {row.position}
                          </td>
                          <th scope="row" className="sticky left-0 z-10 bg-design-panel px-3 text-left font-sans">
                            <Link href={`/teams/${row.team.id}?competition=${competition}`} className="flex items-center gap-2.5 font-semibold hover:text-design-accent-text">
                              <TeamCrest team={row.team} size={24} />
                              <span className="hidden sm:inline">{row.team.name}</span>
                              <span className="sm:hidden">{row.team.shortName || row.team.name}</span>
                            </Link>
                          </th>
                          {countColumns.map(([key]) => (
                            <td key={key} className={cn('text-center', key === 'goalDifference' && row[key] > 0 ? 'font-bold text-design-accent-text'
                              : key === 'goalDifference' && row[key] < 0 ? 'font-bold text-design-live' : 'text-design-mute')}>
                              {key === 'goalDifference' && row[key] > 0 ? `+${row[key]}` : row[key]}
                            </td>
                          ))}
                          <td className="px-3">
                            <span className="flex justify-center gap-1">
                              {forms.get(row.team.id)?.map((result, match) => (
                                <DesignFormPill key={match} result={result} />
                              )) ?? <span className="text-design-mute">—</span>}
                            </span>
                          </td>
                          <td className="px-3 text-right text-base font-bold">{row.points}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <ul className="flex flex-wrap gap-x-6 gap-y-2 font-mono text-[10px] tracking-widest text-design-mute uppercase">
                  {premierLeague && zoneLabels.map((label, index) => (
                    <li key={label} className="flex items-center gap-2"><span className={cn('h-3 w-[3px]', zones[index])} aria-hidden="true" />{t(label)}</li>
                  ))}
                  <li className="flex flex-wrap items-center gap-2">
                    <DesignFormPill result="W" />{t('won')}
                    <DesignFormPill result="D" />{t('drawn')}
                    <DesignFormPill result="L" />{t('lost')}
                    <span>· {t('recentFirst')}</span>
                  </li>
                </ul>
              </section>
            ))}
      </Container>
    </div>
  )
}
