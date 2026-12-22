"use client";

import { dataSourceFor } from '@/lib/data-source'
import { DataSourceLabel } from '@/components/ui/DataSourceLabel'
import { useTranslations } from 'next-intl'
import { isGoalkeeper, normalizeRadarMetric, playerMetricValue, playerRadarMetrics, type PlayerMetricValues } from '@/lib/player-metrics'
import React, { memo, useState } from "react";
import {
  Radar,
  RadarChart,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  ResponsiveContainer,
  Tooltip,
  Legend,
} from "recharts";

interface PlayerRadarProps {
  playerStats: (PlayerMetricValues & { dataSource?: string | null; metricMatches?: Record<string, number> }) | null;
  positionalAverages: PlayerMetricValues | null;
  playerName: string;
  position: string;
  provider?: string;
  season?: number | null;
}

interface RadarDataPoint {
  subject: string;
  originalPlayer: number;
  originalAvg: number | null;
}

export const PlayerRadarChart = memo(function PlayerRadarChart({
  playerStats,
  positionalAverages,
  playerName,
  position,
  provider,
  season,
}: PlayerRadarProps) {
  const t = useTranslations('Player')
  const metric = useTranslations('PlayerMetrics')
  const [chartWidth, setChartWidth] = useState(0)
  const goalkeeper = isGoalkeeper(position)
  const averageLabel = t('radarAverage', { position: goalkeeper ? metric('goalkeeper') : position })
  const data = playerRadarMetrics(goalkeeper).flatMap((key) => {
    const value = playerMetricValue(playerStats, key)
    if (value === null) return []
    const peer = playerMetricValue(positionalAverages, key)
    return [{ subject: metric(key), player: normalizeRadarMetric(key, value), matches: playerStats?.metricMatches?.[key],
      average: peer === null ? null : normalizeRadarMetric(key, peer),
      originalPlayer: Number(value.toFixed(2)), originalAvg: peer }]
  }).slice(0, 8)
  const showAverage = data.filter(({ average }) => average !== null).length >= 3
  const compact = chartWidth > 0 && chartWidth < 480
  const tickSize = compact ? 18 : 8
  const fontSize = 11
  // Center the narrow chart's labels and reserve horizontal room at each axis.
  const outerRadius = compact ? Math.max(24, data.reduce((radius, { subject }, index) => {
    const horizontal = Math.abs(Math.sin(2 * Math.PI * index / data.length))
    if (horizontal < 0.001) return radius
    const labelHalfWidth = subject.length * fontSize * 0.35
    return Math.min(radius, (chartWidth / 2 - labelHalfWidth - 8) / horizontal - tickSize)
  }, chartWidth / 3)) : '70%'

  const CustomTooltip = ({
    active,
    payload,
  }: {
    active?: boolean;
    payload?: Array<{ payload: RadarDataPoint }>;
  }) => {
    if (active && payload && payload.length) {
      return (
        <div className="bg-popover text-popover-foreground border shadow-lg p-3 rounded-lg text-sm">
          <p className="font-bold mb-2">{payload[0].payload.subject}</p>
          <div className="flex flex-col gap-1">
            <span className="text-primary font-medium">
              {playerName}: {payload[0].payload.originalPlayer}
            </span>
            {payload[0].payload.originalAvg !== null && <span className="text-muted-foreground">
              {averageLabel}: {payload[0].payload.originalAvg}
            </span>}
          </div>
        </div>
      );
    }
    return null;
  };

  return (
    <div className="bg-card p-6 rounded-2xl border">
      <h3 className="text-lg font-bold mb-4 flex items-center gap-2">
        {t('radarTitle')}
        <DataSourceLabel kind={dataSourceFor([playerStats?.dataSource])} detail={provider} />
      </h3>
      {data.length > 0 && <p className="text-xs text-muted-foreground">
        {season ? `${season}/${String(season + 1).slice(-2)} · ` : ''}
        {typeof playerStats?.matchesPlayed === 'number' && t('mapCoverage', { count: playerStats.matchesPlayed })}
      </p>}
      {data.length >= 3 ? <div className="h-[340px] w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%" onResize={setChartWidth}>
          <RadarChart cx="50%" cy="50%" outerRadius={outerRadius} data={data}>
            <PolarGrid stroke="currentColor" className="text-border" />
            <PolarAngleAxis
              dataKey="subject"
              tickSize={tickSize}
              tick={{ fill: "currentColor", fontSize, ...(compact && { textAnchor: 'middle' }) }}
              className="text-muted-foreground font-medium"
            />
            <PolarRadiusAxis
              angle={30}
              domain={[0, 100]}
              tick={false}
              axisLine={false}
            />
            <Radar
              name={playerName}
              dataKey="player"
              stroke="var(--color-primary)"
              fill="var(--color-primary)"
              fillOpacity={0.4}
              dot={{ r: 3, fill: 'var(--color-primary)' }}
            />
            {showAverage && <Radar
              name={averageLabel}
              dataKey="average"
              stroke="var(--color-muted-foreground)"
              fill="none"
              connectNulls
              strokeDasharray="3 3"
            />}
            <Tooltip content={<CustomTooltip />} />
            <Legend wrapperStyle={{ fontSize: "12px" }} />
          </RadarChart>
        </ResponsiveContainer>
      </div> : <p className="text-sm text-muted-foreground">{t('radarUnavailable')}</p>}
      {data.length > 0 && <dl className="mt-4 grid grid-cols-2 gap-x-5 gap-y-2 text-sm sm:grid-cols-3">
        {data.map(({ subject, originalPlayer, matches }) => <div key={subject} className="flex justify-between gap-2 border-t pt-2">
          <dt className="text-muted-foreground">{subject}</dt>
          <dd className="text-right font-semibold tabular-nums">{originalPlayer}
            {matches !== undefined && <small className="block font-normal text-muted-foreground">{t('mapCoverage', { count: matches })}</small>}
          </dd>
        </div>)}
      </dl>}
    </div>
  );
});
