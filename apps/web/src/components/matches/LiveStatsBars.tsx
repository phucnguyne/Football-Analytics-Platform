'use client'

import { useTranslations } from 'next-intl'
import { DataSourceLabel } from '@/components/ui/DataSourceLabel'
import type { MatchStatistics } from '@/types/football-data'

type DisplayTeam = { name: string; shortName?: string }
const providers: Record<string, string> = {
  'api-football': 'API-Football', highlightly: 'Highlightly',
  'statsbomb-open-data': 'StatsBomb Open Data', 'football-data.co.uk': 'Football-Data.co.uk', 'pitch-api': 'PitchAPI',
  'stats-perform-report': 'Stats Perform · SoccerNews', statsbench: 'StatsBench',
}

export function LiveStatsBars({ stats, source, cardSource, shotSource, shotsOnTargetSource, shotSourceUrl, homeTeam, awayTeam }: {
  stats: MatchStatistics; source?: string; cardSource?: string; shotSource?: string; shotsOnTargetSource?: string; shotSourceUrl?: string; homeTeam: DisplayTeam; awayTeam: DisplayTeam
}) {
  const t = useTranslations('Match')

  const statRows = [
    { label: t('possession'), home: stats.possession?.home, away: stats.possession?.away },
    { label: t('shots'), home: stats.shots?.home, away: stats.shots?.away, source: shotSource, url: shotSourceUrl },
    { label: t('onTarget'), home: stats.shotsOnTarget?.home, away: stats.shotsOnTarget?.away, source: shotsOnTargetSource },
    { label: t('corners'), home: stats.corners?.home, away: stats.corners?.away },
    { label: t('fouls'), home: stats.fouls?.home, away: stats.fouls?.away },
    { label: t('yellowCard'), home: stats.yellowCards?.home, away: stats.yellowCards?.away, source: cardSource },
    { label: t('redCard'), home: stats.redCards?.home, away: stats.redCards?.away, source: cardSource },
  ].filter((row) => row.home != null || row.away != null)
  if (!statRows.length) return null
  const attribution = source ? providers[source] : undefined

  return (
    <section id="match-statistics" className="broadcast-panel scroll-mt-14 p-5 sm:p-6">
      <h3 className="text-xl font-bold mb-6 flex flex-wrap items-center gap-2">
        <span className="w-2 h-6 bg-primary rounded-full" />
        {t('statistics')}
        <DataSourceLabel kind="real" detail={attribution} />
      </h3>

      <div className="flex justify-between items-center mb-4 px-2">
        <span className="font-bold text-sm uppercase tracking-wider">{homeTeam.shortName || homeTeam.name}</span>
        <span className="font-bold text-sm uppercase tracking-wider">{awayTeam.shortName || awayTeam.name}</span>
      </div>

      <div className="space-y-5">
        {statRows.map((row) => {
          const total = (row.home ?? 0) + (row.away ?? 0)
          const homePct = total === 0 ? 50 : Math.round(((row.home ?? 0) / total) * 100)
          const awayPct = 100 - homePct

          return (
            <div key={row.label}>
              <div className="flex justify-between text-xs font-semibold mb-1">
                <span>{row.home ?? '—'}</span>
                <span className="text-center text-muted-foreground">
                  <span className="uppercase">{row.label}</span>
                  {row.source && providers[row.source] && <span className="block font-normal">{row.url
                    ? <a href={row.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{providers[row.source]}</a>
                    : providers[row.source]}</span>}
                </span>
                <span>{row.away ?? '—'}</span>
              </div>
              {row.home != null && row.away != null && total > 0 && <div className="flex h-2 rounded-full overflow-hidden bg-muted">
                <div className="bg-blue-500 transition-all duration-1000 ease-out" style={{ width: `${homePct}%` }} />
                <div className="bg-orange-500 transition-all duration-1000 ease-out" style={{ width: `${awayPct}%` }} />
              </div>}
            </div>
          )
        })}
      </div>
    </section>
  )
}
