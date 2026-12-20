'use client'

import { useFormatter, useTranslations } from 'next-intl'
import { DataSourceLabel } from '@/components/ui/DataSourceLabel'
import React from 'react'
import type { MatchPredictionInputs } from '@/types/football-data'

const providers = {
  'api-football': 'API-Football', highlightly: 'Highlightly',
  'statsbomb-open-data': 'StatsBomb Open Data', 'football-data.co.uk': 'Football-Data.co.uk', 'pitch-api': 'PitchAPI',
}

interface PredictionProps {
  prediction: {
    homeWin: number
    draw: number
    awayWin: number
  } | null
  inputs?: MatchPredictionInputs
  homeTeamName: string
  awayTeamName: string
}

export function AlgorithmicPrediction({ prediction, inputs, homeTeamName, awayTeamName }: PredictionProps) {
  const t = useTranslations('Match')
  const format = useFormatter()
  if (!prediction) return null;

  // Route already returns percentages (e.g. 45.3, not 0.453) — do NOT multiply by 100
  const homePct = prediction.homeWin.toFixed(1);
  const drawPct = prediction.draw.toFixed(1);
  const awayPct = prediction.awayWin.toFixed(1);

  return (
    <div className="bg-card p-6 rounded-2xl border mb-6">
      <h3 className="text-xl font-bold mb-2 flex items-center gap-2">
        <span className="w-2 h-6 bg-purple-500 rounded-full" />
        {t('prediction')}
        <DataSourceLabel kind="model" detail="Poisson" />
      </h3>
      <p className="text-sm text-muted-foreground mb-6">{t('predictionBasis')}</p>

      <div className="relative h-12 flex rounded-xl overflow-hidden mb-4 border border-border">
        {/* Home */}
        <div 
          style={{ width: `${homePct}%` }} 
          className="bg-blue-500 flex items-center justify-center text-white font-bold text-sm overflow-hidden whitespace-nowrap transition-all duration-1000"
          title={`${homeTeamName} Win: ${homePct}%`}
        >
          {parseFloat(homePct) > 15 ? `${homePct}%` : ''}
        </div>
        
        {/* Draw */}
        <div 
          style={{ width: `${drawPct}%` }} 
          className="bg-neutral-400 flex items-center justify-center text-white font-bold text-sm overflow-hidden whitespace-nowrap transition-all duration-1000"
          title={`Draw: ${drawPct}%`}
        >
          {parseFloat(drawPct) > 15 ? `${drawPct}%` : ''}
        </div>
        
        {/* Away */}
        <div 
          style={{ width: `${awayPct}%` }} 
          className="bg-red-500 flex items-center justify-center text-white font-bold text-sm overflow-hidden whitespace-nowrap transition-all duration-1000"
          title={`${awayTeamName} Win: ${awayPct}%`}
        >
          {parseFloat(awayPct) > 15 ? `${awayPct}%` : ''}
        </div>
      </div>

      <div className="flex justify-between text-sm font-semibold">
        <div className="text-blue-500 truncate w-1/3 text-left">
          {homeTeamName}
        </div>
        <div className="text-neutral-500 w-1/3 text-center">
          {t('draw')}
        </div>
        <div className="text-red-500 truncate w-1/3 text-right">
          {awayTeamName}
        </div>
      </div>
      {inputs && (
        <dl className="mt-5 space-y-3 border-t pt-4 text-sm">
          <div>
            <dt className="font-semibold">{t('expectedGoals')}</dt>
            <dd>{homeTeamName} {format.number(inputs.expectedGoals.home, { maximumFractionDigits: 2 })} · {awayTeamName} {format.number(inputs.expectedGoals.away, { maximumFractionDigits: 2 })}</dd>
            <dd className="text-xs text-muted-foreground">{t('goalPredictionSample', {
              source: t(inputs.source === 'premier-league-history' ? 'premierLeagueGoalSource' : 'seasonGoalSource'),
              count: inputs.historyMatches,
              cutoff: format.dateTime(new Date(inputs.cutoff), { dateStyle: 'medium', timeStyle: 'short' }),
            })}</dd>
            {inputs.source === 'premier-league-history' && (
              <dd className="text-xs"><a href="https://github.com/openfootball/football.json" className="text-primary underline underline-offset-2">OpenFootball</a></dd>
            )}
          </div>
          {(['yellowCards', 'redCards'] as const).map((key) => {
            const estimate = inputs.cards?.[key]
            return (
              <div key={key}>
                <dt className="font-semibold">{t(key === 'yellowCards' ? 'expectedYellowCards' : 'expectedRedCards')}</dt>
                <dd className="text-xs text-muted-foreground">{estimate ? t('cardPredictionSample', {
                  average: format.number(estimate.average, { maximumFractionDigits: 2 }), count: estimate.matches,
                }) : t('cardPredictionUnavailable')}</dd>
                {estimate && <dd className="text-xs text-muted-foreground">{estimate.sources.map((source) => providers[source]).filter(Boolean).join(' · ')}</dd>}
              </div>
            )
          })}
        </dl>
      )}
    </div>
  )
}
