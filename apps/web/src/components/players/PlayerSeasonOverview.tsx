'use client'

import { useFormatter, useTranslations } from 'next-intl'
import { DataExport } from '@/components/ui/DataExport'
import { DataSourceLabel } from '@/components/ui/DataSourceLabel'
import { dataSourceFor } from '@/lib/data-source'
import type { PlayerMetric, PlayerMetricValues } from '@/lib/player-metrics'
import type { OptaPlayerMetric } from '@app/database/src/opta-player-metrics'

type Metric = PlayerMetric | OptaPlayerMetric | 'keyPassesPer90'
type Stats = Partial<Record<Metric, number | null>>
type Group = readonly ['defending' | 'attacking' | 'possession' | 'discipline' | 'goalkeeping', readonly Metric[]]

export interface OptaSeason {
  team: string
  season: number
  exportedAt: string
  matchesPlayed: number
  minutesPlayed: number
  metrics: Partial<Record<OptaPlayerMetric, number>>
  radar?: PlayerMetricValues & { dataSource: string }
}

const optaOutfield = [
  ['defending', ['tacklesTotal', 'interceptionsTotal', 'blocks', 'clearances', 'recoveries', 'aerialDuelsWon', 'groundDuelsWon']],
  ['attacking', ['goals', 'assists', 'shotsTotal', 'shotsOnTarget', 'xGTotal', 'xATotal']],
  ['possession', ['passesTotal', 'passesCompleted', 'passCompletion', 'chancesCreated', 'throughBallsCompleted', 'progressiveCarries']],
  ['discipline', ['foulsCommitted', 'yellowCards', 'redCards']],
] as const satisfies readonly Group[]

const optaGoalkeeping = [
  ['goalkeeping', ['saves', 'savePercentage', 'goalsConceded', 'goalsPrevented', 'xgotConceded']],
] as const satisfies readonly Group[]

const recordedOutfield = [
  ['defending', ['tacklesTotal', 'interceptionsTotal', 'tacklesPer90', 'interceptions', 'clearances', 'recoveries', 'aerialDuelsWon']],
  ['attacking', ['goals', 'assists', 'xG', 'xA', 'shotsTotal', 'shotsOnTarget', 'shotsPer90']],
  ['possession', ['passesTotal', 'passesCompleted', 'passCompletion', 'keyPassesPer90', 'progressivePasses', 'dribblesSuccess', 'touches']],
  ['discipline', ['yellowCards', 'redCards']],
] as const satisfies readonly Group[]

const recordedGoalkeeping = [
  ['goalkeeping', ['saves', 'savesPer90', 'savePercentage', 'goalsConceded', 'goalsConcededPer90', 'averageRating']],
  ['possession', ['passCompletion', 'passesPer90']],
] as const satisfies readonly Group[]

function getGroups(groups: readonly Group[], stats?: Stats | null) {
  return groups.flatMap(([title, keys]) => {
    const entries = keys.flatMap((key) => {
      const value = stats?.[key]
      return typeof value === 'number' && Number.isFinite(value) ? [{ key, value }] : []
    })
    return entries.length ? [{ title, entries }] : []
  })
}

function MetricGroups({ groups, metricMatches }: {
  groups: ReturnType<typeof getGroups>
  metricMatches?: Record<string, number>
}) {
  const t = useTranslations('Player')
  const metric = useTranslations('PlayerMetrics')
  const format = useFormatter()
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      {groups.map(({ title, entries }) => (
        <section key={title}>
          <h3 className="mb-2 text-sm font-semibold">{t(title)}</h3>
          <dl className="divide-y border-y text-sm">
            {entries.map(({ key, value }) => (
              <div key={key} className="flex items-baseline justify-between gap-3 py-1.5">
                <dt className="text-muted-foreground">{metric(key)}</dt>
                <dd className="text-right font-semibold tabular-nums">
                  {format.number(value, { maximumFractionDigits: 2 })}
                  {metricMatches?.[key] && <small className="block font-normal text-muted-foreground">
                    {t('mapCoverage', { count: metricMatches[key] })}
                  </small>}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  )
}

export function PlayerSeasonOverview({ playerId, name, goalkeeper, opta, stats, provider, statsSeason, statsCoverage }: {
  playerId: number
  name: string
  goalkeeper: boolean
  opta?: OptaSeason | null
  stats?: (Stats & { dataSource?: string; metricMatches?: Record<string, number> }) | null
  provider?: string
  statsSeason?: number | null
  statsCoverage?: string | null
}) {
  const t = useTranslations('Player')
  const metric = useTranslations('PlayerMetrics')
  const download = useTranslations('Export')
  const format = useFormatter()
  const recorded = getGroups(goalkeeper ? recordedGoalkeeping : recordedOutfield, stats)
  const official = getGroups(goalkeeper ? optaGoalkeeping : optaOutfield, opta?.metrics)
  const useOpta = !!opta && official.length > 0
  const groups = useOpta ? official : recorded
  const year = useOpta ? opta.season : statsSeason
  const season = year ? `${year}/${String(year + 1).slice(-2)}` : null
  if (!groups.length) return null

  const rows = (entries: typeof groups, appearances?: number | null, minutes?: number | null) => [
    [metric('matchesPlayed'), appearances], [metric('minutesPlayed'), minutes],
    ...entries.flatMap(({ entries }) => entries.map(({ key, value }) => [metric(key), value])),
  ]

  return (
    <section className="rounded-2xl border bg-card p-5" aria-labelledby={`season-metrics-${playerId}`}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={`season-metrics-${playerId}`} className="text-lg font-bold">{t('detailed')}{season ? ` · ${season}` : ''}</h2>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <DataSourceLabel kind={useOpta ? 'real' : dataSourceFor([stats?.dataSource])} detail={useOpta ? 'Opta' : provider} />
            {useOpta ? (
              <p className="text-xs text-muted-foreground">
                {opta.team} · {t('mapCoverage', { count: opta.matchesPlayed })} · {t('statsAsOf', {
                  date: format.dateTime(new Date(opta.exportedAt), { dateStyle: 'medium', timeZone: 'UTC' }),
                })}
              </p>
            ) : statsCoverage === 'matches' && typeof stats?.matchesPlayed === 'number' && (
              <p className="text-xs text-muted-foreground">{t('mapCoverage', { count: stats.matchesPlayed })}</p>
            )}
          </div>
        </div>
        {(useOpta || provider !== 'Soccer Data') && <DataExport compact filename={`player-${playerId}-${useOpta ? 'opta' : 'statistics'}`}
          title={download('playerStats', { name })} columns={[download('metric'), download('value')]}
          rows={useOpta ? rows(groups, opta.matchesPlayed, opta.minutesPlayed) : rows(groups, stats?.matchesPlayed, stats?.minutesPlayed)} />}
      </div>
      <MetricGroups groups={groups} metricMatches={useOpta ? undefined : stats?.metricMatches} />
      {useOpta && recorded.length > 0 && (
        <details className="mt-4 border-t pt-3">
          <summary className="cursor-pointer text-sm font-semibold">{t('otherRecordedMetrics')}</summary>
          <div className="my-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <DataSourceLabel kind={dataSourceFor([stats?.dataSource])} detail={provider} />
              {statsSeason && <span className="text-xs text-muted-foreground">{statsSeason}/{String(statsSeason + 1).slice(-2)}</span>}
              {statsCoverage === 'matches' && typeof stats?.matchesPlayed === 'number' && (
                <span className="text-xs text-muted-foreground">{t('mapCoverage', { count: stats.matchesPlayed })}</span>
              )}
            </div>
            {provider !== 'Soccer Data' && <DataExport compact filename={`player-${playerId}-statistics`}
              title={download('playerStats', { name })} columns={[download('metric'), download('value')]}
              rows={rows(recorded, stats?.matchesPlayed, stats?.minutesPlayed)} />}
          </div>
          <MetricGroups groups={recorded} metricMatches={stats?.metricMatches} />
        </details>
      )}
      {useOpta && <a className="mt-3 inline-block text-xs text-muted-foreground underline" href="https://github.com/oladeeayo/pl-catalogue">pl-catalogue</a>}
    </section>
  )
}
