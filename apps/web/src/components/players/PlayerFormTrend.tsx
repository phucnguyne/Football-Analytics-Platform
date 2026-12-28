'use client'

import { useFormatter, useTranslations } from 'next-intl'
import { DataSourceLabel } from '@/components/ui/DataSourceLabel'
import { TeamCrest } from '@/components/teams/TeamCrest'
import React, { useState, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts'
import { ChartSkeleton } from '@/components/ui/Skeleton'
import type { FormMatch, FormSummary } from '@/lib/player-analytics'

interface PlayerFormTrendProps {
  playerId: number
  compact?: boolean
}

const formSources: Record<string, string> = {
  'soccer-data': 'Soccer Data', highlightly: 'Highlightly', 'api-football': 'API-Football',
  'statsbomb-open-data': 'StatsBomb Open Data', 'soccer-data-shots': 'Soccer Data',
  'understat-shots': 'Understat', 'pitch-api-shots': 'PitchAPI',
}

// Defined outside the component so Recharts gets a stable reference and
// doesn't unmount/remount the tooltip overlay on every parent re-render.
function FormCustomTooltip({ active, payload }: {
  active?: boolean
  payload?: Array<{ payload: FormMatch }>
}) {
  const t = useTranslations('Player')
  if (active && payload && payload.length) {
    const d = payload[0].payload
    return (
      <div className="bg-popover border text-popover-foreground shadow-2xl p-3.5 rounded-xl text-xs space-y-1.5 backdrop-blur-md">
        <div className="flex items-center justify-between gap-3 border-b pb-1.5 font-bold">
          <span className="flex items-center gap-1.5">
            <TeamCrest team={d.opponent} size={20} initials={false} />
            <span>{d.opponent.shortName || d.opponent.name}</span>
          </span>
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
              d.result === 'W'
                ? 'bg-emerald-500/20 text-emerald-400'
                : d.result === 'D'
                ? 'bg-amber-500/20 text-amber-400'
                : 'bg-rose-500/20 text-rose-400'
            }`}
          >
            {d.result ?? '—'} ({d.score ?? '—'})
          </span>
        </div>

        <div className="grid grid-cols-2 gap-x-4 gap-y-1 pt-1 text-[11px]">
          <span className="text-muted-foreground">{t('ratingLabel')}</span>
          <span className="font-bold text-primary">{d.rating === null ? '—' : `${d.rating} / 10`}</span>
          <span className="text-muted-foreground">{t('minutesLabel')}</span>
          <span className="font-semibold">{d.minutes === null ? '—' : `${d.minutes}′`}</span>
          <span className="text-muted-foreground">xG / xA:</span>
          <span className="font-semibold text-foreground">
            {d.xG ?? '—'} / {d.xA ?? '—'}
          </span>
          <span className="text-muted-foreground">{t('goalsAssists')}</span>
          <span className="font-semibold text-emerald-400">
            {d.goals ?? '—'}G, {d.assists ?? '—'}A
          </span>
        </div>
      </div>
    )
  }
  return null
}

export function PlayerFormTrend({ playerId, compact = false }: PlayerFormTrendProps) {
  const t = useTranslations('Player')
  const format = useFormatter()
  const [metric, setMetric] = useState<'rating' | 'xg_xa' | 'goals_assists'>()

  const { data, isLoading, isError } = useQuery<{
    matches: FormMatch[]
    summary: FormSummary
    source: string
    sources?: string[]
  }>({
    queryKey: ['player-form', playerId],
    placeholderData: undefined,
    queryFn: async () => {
      const res = await fetch(`/api/persons/${playerId}/form`)
      if (!res.ok) throw new Error('Failed to fetch player form')
      return res.json()
    },
    staleTime: 60 * 1000,
  })

  const matches = data?.matches

  // Memoized so switching the metric toggle doesn't re-derive the array.
  const chartData = useMemo(
    () =>
      (matches ?? []).map((match) => ({ ...match, matchLabel: match.date })),
    [matches]
  )

  if (isLoading) return <ChartSkeleton className={compact ? 'h-40' : 'h-72'} />

  const recent = compact ? matches?.slice(-10) : undefined
  if (!isError && recent?.some((match) => match.rating !== null)) {
    return (
      <ul aria-label={t('formTrend')} className="flex h-48 items-end gap-2 p-4">
        {recent.map(({ matchId, opponent, rating }) => (
          <li key={matchId} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1"
            aria-label={`${opponent.name} · ${rating ?? '—'}`}>
            <span className="font-mono text-[10px] font-bold tabular-nums">{rating ?? '—'}</span>
            <span aria-hidden="true" className={rating === null ? 'h-1 w-full border border-dashed border-design-line' : 'w-full'}
              style={rating === null ? undefined : {
                height: `${Math.min(rating, 10) * 10}%`,
                background: rating >= 7.5 ? 'var(--accent)' : rating >= 6.5 ? 'var(--info)' : 'var(--mute)',
              }} />
            <TeamCrest team={opponent} size={20} initials={false} />
          </li>
        ))}
      </ul>
    )
  }

  if (isError || !data || !matches?.length) {
    if (compact) return <p className="p-4 text-sm text-design-mute">{t('formUnavailable')}</p>
    return (
      <div className="bg-card p-6 rounded-2xl border text-center text-muted-foreground text-sm">
        {t('formUnavailable')}
      </div>
    )
  }

  const { summary } = data
  const metrics = {
    rating: matches.some((match) => match.rating !== null),
    xg_xa: matches.some((match) => match.xG !== null || match.xA !== null),
    goals_assists: matches.some((match) => match.goals !== null || match.assists !== null),
  }
  const activeMetric = metric ?? (Object.keys(metrics) as (keyof typeof metrics)[]).find((key) => metrics[key]) ?? 'rating'
  const sources = [...new Set((data.sources ?? [data.source]).flatMap((source) => formSources[source] ? [formSources[source]] : []))]

  return (
    <div className="min-w-0 space-y-5 rounded-2xl border bg-card p-4 shadow-sm sm:p-6">
      {/* Header with Title and Form Badge */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-2.5 h-6 bg-primary rounded-full" />
            <h3 className="text-lg font-bold">{t('formTrend')}</h3>
            {sources.length > 0 && <DataSourceLabel kind="real" detail={sources.join(' · ')} />}
            <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
              {t('mapCoverage', { count: matches.length })}
            </span>
          </div>
        </div>

        {/* Metric Switcher */}
        <div className="flex flex-wrap items-center gap-1 rounded-xl border bg-muted/60 p-1">
          <button
            type="button"
            onClick={() => setMetric('rating')}
            aria-pressed={activeMetric === 'rating'}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              activeMetric === 'rating'
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {t('formRatingTab')}
          </button>
          <button
            type="button"
            onClick={() => setMetric('xg_xa')}
            aria-pressed={activeMetric === 'xg_xa'}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              activeMetric === 'xg_xa'
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            xG &amp; xA
          </button>
          <button
            type="button"
            onClick={() => setMetric('goals_assists')}
            aria-pressed={activeMetric === 'goals_assists'}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              activeMetric === 'goals_assists'
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            G + A
          </button>
        </div>
      </div>

      {/* Form Summary Banner */}
      <div className="bg-gradient-to-r from-primary/10 via-primary/5 to-transparent p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="text-2xl">📈</div>
          <div>
            <span className="text-xs font-bold text-foreground block">{t('ratingHistory')}</span>
            <span className="text-[11px] text-muted-foreground">
              {t('recentAverageRating', { count: Math.min(5, matches.length) })} <strong className="text-primary">{summary.last5Rating ?? '—'}</strong>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div className="text-right">
            <span className="text-[10px] text-muted-foreground block uppercase font-bold">{t('recentGoals')}</span>
            <span className="font-bold text-emerald-400">{summary.totalGoalsLast5 ?? '—'}</span>
          </div>
          <div className="text-right border-l pl-4">
            <span className="text-[10px] text-muted-foreground block uppercase font-bold">{t('recentAssists')}</span>
            <span className="font-bold text-sky-400">{summary.totalAssistsLast5 ?? '—'}</span>
          </div>
          <div className="text-right border-l pl-4">
            <span className="text-[10px] text-muted-foreground block uppercase font-bold">{t('trend')}</span>
            <span
              className={`font-bold ${
                summary.trend === 'UP'
                  ? 'text-emerald-400'
                  : summary.trend === 'DOWN'
                  ? 'text-rose-400'
                  : 'text-muted-foreground'
              }`}
            >
              {summary.trend === 'UP' ? t('formRising') : summary.trend === 'DOWN' ? t('formCooling') : summary.trend === 'STABLE' ? t('formStable') : '—'}
            </span>
          </div>
        </div>
      </div>

      {/* Main Form Trend Chart */}
      {metrics[activeMetric] ? <div className="h-64 w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
            <defs>
              <linearGradient id="ratingGradient" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="var(--color-primary)" stopOpacity={0.4} />
                <stop offset="100%" stopColor="var(--color-primary)" stopOpacity={0.0} />
              </linearGradient>
              <linearGradient id="xgGradient" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#38bdf8" stopOpacity={0.35} />
                <stop offset="100%" stopColor="#38bdf8" stopOpacity={0.0} />
              </linearGradient>
              <linearGradient id="xaGradient" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#a855f7" stopOpacity={0.35} />
                <stop offset="100%" stopColor="#a855f7" stopOpacity={0.0} />
              </linearGradient>
            </defs>

            <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="text-border/40" />

            <XAxis
              dataKey="matchLabel"
              tickFormatter={(value: string) => format.dateTime(new Date(value), { month: 'short', day: 'numeric', timeZone: 'UTC' })}
              tick={{ fill: 'currentColor', fontSize: 11 }}
              className="text-muted-foreground font-medium"
            />

            <YAxis
              domain={activeMetric === 'rating' ? [0, 10] : [0, (max: number) => Math.max(1, max)]}
              tick={{ fill: 'currentColor', fontSize: 11 }}
              className="text-muted-foreground font-medium"
            />

            <Tooltip content={<FormCustomTooltip />} />
            {activeMetric !== 'rating' && <Legend wrapperStyle={{ fontSize: 11 }} />}

            {activeMetric === 'rating' && (
              <Area
                type="monotone"
                dataKey="rating"
                name="Rating"
                stroke="var(--color-primary)"
                strokeWidth={2.5}
                fill="url(#ratingGradient)"
                dot={{ stroke: 'var(--color-primary)', strokeWidth: 2, r: 4, fill: 'var(--color-card)' }}
                activeDot={{ r: 6, stroke: '#ffffff', strokeWidth: 2 }}
              />
            )}

            {activeMetric === 'xg_xa' && matches.some((match) => match.xG !== null) && (
              <Area
                type="monotone"
                dataKey="xG"
                name="xG"
                stroke="#38bdf8"
                strokeWidth={2}
                fill="url(#xgGradient)"
                dot={{ r: 3, fill: '#38bdf8' }}
              />
            )}
            {activeMetric === 'xg_xa' && matches.some((match) => match.xA !== null) && (
              <Area
                type="monotone"
                dataKey="xA"
                name="xA"
                stroke="#a855f7"
                strokeWidth={2}
                fill="url(#xaGradient)"
                dot={{ r: 3, fill: '#a855f7' }}
              />
            )}
            {activeMetric === 'goals_assists' && matches.some((match) => match.goals !== null) && (
              <Area
                type="monotone"
                dataKey="goals"
                name={t('recentGoals')}
                stroke="#10b981"
                strokeWidth={2.5}
                fill="#10b981"
                fillOpacity={0.15}
                dot={{ r: 4, fill: '#10b981' }}
              />
            )}
            {activeMetric === 'goals_assists' && matches.some((match) => match.assists !== null) && (
              <Area
                type="monotone"
                dataKey="assists"
                name={t('recentAssists')}
                stroke="#38bdf8"
                strokeWidth={2}
                fill="#38bdf8"
                fillOpacity={0.1}
                dot={{ r: 3, fill: '#38bdf8' }}
              />
            )}
          </AreaChart>
        </ResponsiveContainer>
      </div> : <p role="status" className="rounded-xl border bg-muted/30 p-4 text-sm text-muted-foreground">{t('formMetricUnavailable')}</p>}

      {/* Match-by-Match Strip */}
      <div className="border-t pt-4">
        <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider block mb-2">
          {t('ratingHistory')}
        </span>
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-5 xl:grid-cols-10">
          {matches.map((m) => (
            <div
              key={m.matchId}
              className="min-w-0 rounded-xl border bg-muted/40 p-2 text-center"
              title={`${m.isHome ? 'vs' : '@'} ${m.opponent.name} (${m.score ?? '—'}) - Rating: ${m.rating ?? '—'}`}
            >
              <div className="mb-1 grid justify-items-center gap-1">
                <TeamCrest team={m.opponent} size={28} initials={false} />
                <span className="w-full truncate text-[10px] font-semibold text-muted-foreground">{m.opponent.shortName || m.opponent.name}</span>
              </div>
              <div
                className={`w-6 h-6 rounded-full mx-auto flex items-center justify-center font-black text-[10px] ${
                  m.result === 'W'
                    ? 'bg-emerald-500 text-white'
                    : m.result === 'D'
                    ? 'bg-amber-500 text-white'
                    : 'bg-rose-500 text-white'
                }`}
              >
                {m.result ?? '—'}
              </div>
              <div className="text-[11px] font-bold text-foreground mt-1 tabular-nums">{m.rating ?? '—'}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

