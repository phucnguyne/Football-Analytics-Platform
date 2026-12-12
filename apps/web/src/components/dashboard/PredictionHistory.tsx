'use client'

import Link from 'next/link'
import { Star } from 'lucide-react'
import { useFormatter, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { SharePrediction } from '@/components/matches/SharePrediction'
import { predictionLabels, type DashboardData } from '@/lib/dashboard'

export function PredictionHistory({ predictions, stars }: { predictions: DashboardData['predictions']; stars: number }) {
  const t = useTranslations('Dashboard')
  const fixtures = useTranslations('Search')
  const format = useFormatter()
  return (
    <section id="recent-predictions" className="dashboard-panel border-primary/45">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="dashboard-panel-title">{t('recentPredictions')}</h2>
          <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold">
            <Star aria-hidden="true" className="size-4 fill-amber-400 text-amber-500" />{t('starBalance', { count: stars })}
          </p>
        </div>
        <Button asChild size="sm"><Link href="/matches/upcoming">{t('findPredictionMatch')}</Link></Button>
      </header>
      {predictions.length ? (
        <ul className="mt-4 grid gap-2 md:grid-cols-2">
          {predictions.map(({ id, match, mode, prediction, homeGoals, awayGoals, correct, stake, payout }) => (
            <li key={id} className="min-w-0 space-y-2 rounded-md border border-design-line bg-design-panel2/55 px-3 py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-design-mute">{t(mode === 'SCORE' ? 'predictionScore' : 'predictionResult')}</p>
                  <Link href={`/matches/${match.id}`} className="block wrap-break-word font-bold hover:underline">
                    {fixtures('fixture', { home: match.homeTeam.name, away: match.awayTeam.name })}
                  </Link>
                </div>
                <span className="rounded border bg-design-panel px-2 py-1 font-mono text-sm font-bold">
                  {mode === 'SCORE' ? `${homeGoals}–${awayGoals}` : t(predictionLabels[prediction])}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className={correct === true ? 'font-semibold text-design-accent-text' : 'text-design-mute'}>
                  {t(payout === 1 ? 'predictionRefunded' : correct === null ? 'pending' : correct ? 'correct' : 'incorrect')}
                  {stake > 0 && payout !== null && payout !== 1 && ` · ${format.number(payout - stake, { signDisplay: 'always' })} ★`}
                </span>
                {mode === 'RESULT' && <SharePrediction matchId={match.id} prediction={prediction} />}
              </div>
            </li>
          ))}
        </ul>
      ) : <p className="mt-3 text-sm text-design-mute">{t('noPredictions')}</p>}
    </section>
  )
}
