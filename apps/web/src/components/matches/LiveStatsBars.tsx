'use client'

import { useTranslations } from 'next-intl'
import { DataSourceLabel } from '@/components/ui/DataSourceLabel'
import type { MatchStatistics } from '@/types/football-data'

type DisplayTeam = { name: string; shortName?: string }

export function LiveStatsBars({ stats, source, homeTeam, awayTeam }: { stats: MatchStatistics; source?: string; homeTeam: DisplayTeam; awayTeam: DisplayTeam }) {
  const t = useTranslations('Match')

  const statRows = [
    { label: t('possession'), home: stats.possession?.home, away: stats.possession?.away },
    { label: t('shots'), home: stats.shots?.home, away: stats.shots?.away },
    { label: t('onTarget'), home: stats.shotsOnTarget?.home, away: stats.shotsOnTarget?.away },
    { label: t('corners'), home: stats.corners?.home, away: stats.corners?.away },
    { label: t('fouls'), home: stats.fouls?.home, away: stats.fouls?.away },
  ].filter((row) => row.home != null || row.away != null)
  if (!statRows.length) return null
  const attribution = source === 'api-football' ? 'API-Football'
    : source === 'highlightly' ? 'Highlightly'
    : source === 'statsbomb-open-data' ? 'StatsBomb Open Data'
    : source === 'football-data.co.uk' ? 'Football-Data.co.uk' : undefined

  return (
    <section id="match-statistics" className="scroll-mt-32 bg-card p-5 sm:p-6 rounded-2xl border">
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
                <span className="text-muted-foreground uppercase">{row.label}</span>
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
