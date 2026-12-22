'use client'

import Link from 'next/link'
import { Check, Clock, RotateCcw, Star, X } from 'lucide-react'
import { useFormatter, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { SharePrediction } from '@/components/matches/SharePrediction'
import { predictionLabels, type PredictionHistoryItem } from '@/lib/dashboard'
import { cn } from '@/lib/utils'

const outcomeStyles = {
  correct: { icon: Check, color: 'border-emerald-600/35 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300' },
  incorrect: { icon: X, color: 'border-rose-600/35 bg-rose-500/10 text-rose-800 dark:text-rose-300' },
  pending: { icon: Clock, color: 'border-amber-600/35 bg-amber-500/10 text-amber-800 dark:text-amber-200' },
  predictionRefunded: { icon: RotateCcw, color: 'border-sky-600/35 bg-sky-500/10 text-sky-800 dark:text-sky-300' },
  predictionCancelled: { icon: X, color: 'border-design-line bg-design-panel2/55 text-design-mute' },
} as const

export function PredictionHistory({ predictions, stars }: { predictions: PredictionHistoryItem[]; stars: number }) {
  const t = useTranslations('Dashboard')
  return (
    <section id="recent-predictions" className="dashboard-panel border-primary/45">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="dashboard-panel-title">{t('recentPredictions')}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <p className="flex items-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-sm font-bold text-amber-800 dark:text-amber-200">
            <Star aria-hidden="true" className="size-4 fill-amber-400 text-amber-500" />{t('starBalance', { count: stars })}
          </p>
          <Button asChild size="sm" variant="outline"><Link href="/dashboard/predictions">{t('predictionHistory')}</Link></Button>
          <Button asChild size="sm"><Link href="/matches/upcoming">{t('findPredictionMatch')}</Link></Button>
        </div>
      </header>
      <PredictionList predictions={predictions} />
    </section>
  )
}

export function PredictionList({ predictions }: { predictions: PredictionHistoryItem[] }) {
  const t = useTranslations('Dashboard')
  const fixtures = useTranslations('Search')
  const format = useFormatter()
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  return predictions.length ? (
    <ul className="mt-5 grid gap-3">
      {predictions.map(({ id, createdAt, match, mode, prediction, homeGoals, awayGoals, finalScore, outcome, stake, payout }) => {
        const { icon: Icon, color } = outcomeStyles[outcome]
        return (
          <li key={id} className="grid min-w-0 gap-3 rounded-lg border border-design-line bg-design-panel2/35 p-3 sm:p-4 md:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)_minmax(0,0.85fr)] md:items-stretch">
            <div className="min-w-0 self-center space-y-2">
              <time dateTime={match.utcDate} className="block text-xs font-medium text-design-mute">
                {format.dateTime(new Date(match.utcDate), { dateStyle: 'medium', timeZone })}
              </time>
              <Link href={`/matches/${match.id}`} className="block wrap-break-word font-bold hover:underline">
                {fixtures('fixture', { home: match.homeTeam.name, away: match.awayTeam.name })}
              </Link>
              <p className="text-xs text-design-mute">{t('predictionPlacedAt', { date: format.dateTime(new Date(createdAt), { dateStyle: 'medium', timeStyle: 'short', timeZone }) })}</p>
              {mode === 'RESULT' && <SharePrediction matchId={match.id} prediction={prediction} />}
            </div>
            <div className="grid gap-3 min-[380px]:grid-cols-2 md:contents">
              <dl className="flex min-w-0 flex-col justify-center gap-2 rounded-md border border-design-line bg-design-panel p-3">
                <div>
                  <dt className="text-xs font-medium text-design-mute">{t(mode === 'SCORE' ? 'predictionScore' : 'predictionResult')}</dt>
                  <dd className="mt-1 font-mono text-base font-bold wrap-break-word">
                    {mode === 'SCORE' ? `${homeGoals}–${awayGoals}` : t(predictionLabels[prediction])}
                  </dd>
                </div>
                {finalScore && (
                  <div className="border-t border-design-line pt-2">
                    <dt className="text-xs text-design-mute">{t('finalScore')}</dt>
                    <dd className="mt-0.5 font-mono text-base font-bold tabular-nums">{finalScore.home}–{finalScore.away}</dd>
                  </div>
                )}
              </dl>
              <div className={cn('flex min-w-0 flex-col justify-center gap-2 rounded-md border p-3', color)}>
                <span className="flex items-center gap-2 text-sm leading-tight font-bold sm:text-base">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-current/10">
                    <Icon aria-hidden="true" className="size-5" strokeWidth={2.5} />
                  </span>
                  {t(outcome)}
                </span>
                <span className="text-xs font-semibold">{t(stake === 1 ? 'stakeOne' : 'stakeFree')}</span>
                {stake > 0 && payout !== null && payout !== 1 && (
                  <span className="flex items-center gap-1 font-mono text-lg font-bold tabular-nums">
                    {format.number(payout - stake, { signDisplay: 'always' })} <Star aria-hidden="true" className="size-4 fill-current" />
                  </span>
                )}
              </div>
            </div>
          </li>
        )
      })}
    </ul>
  ) : <p className="mt-3 text-sm text-design-mute">{t('noPredictions')}</p>
}
