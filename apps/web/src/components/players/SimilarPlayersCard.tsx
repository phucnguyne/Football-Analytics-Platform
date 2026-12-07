'use client'

import { useTranslations } from 'next-intl'
import type { SourceKind } from '@/lib/data-source'
import { DataSourceLabel } from '@/components/ui/DataSourceLabel'
import React from 'react'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { ChartSkeleton } from '@/components/ui/Skeleton'
import type { SimilarPlayerResult } from '@/lib/player-analytics'
import { PlayerPhoto } from '@/components/players/PlayerPhoto'

interface SimilarPlayersCardProps {
  playerId: number
  playerTeamId?: number
  onSelectForCompare?: (player: SimilarPlayerResult) => void
}

export function SimilarPlayersCard({
  playerId,
  playerTeamId,
  onSelectForCompare,
}: SimilarPlayersCardProps) {
  const t = useTranslations('Player')
  const { data, isLoading, isError } = useQuery<{
    similarPlayers: SimilarPlayerResult[]
    statsProvenance?: SourceKind
    statsSeason?: number | null
    statsSource?: string
  }>({
    queryKey: ['similar-players', playerId],
    queryFn: async () => {
      const res = await fetch(`/api/persons/${playerId}/similar`)
      if (!res.ok) throw new Error('Failed to fetch similar players')
      return res.json()
    },
    staleTime: 60 * 1000,
  })

  if (isLoading) return <ChartSkeleton className="h-64" />

  if (isError || !data || data.similarPlayers.length === 0) {
    return (
      <div className="bg-card p-6 rounded-2xl border text-center text-muted-foreground text-sm">
        {t('similarEmpty')}
      </div>
    )
  }

  const { similarPlayers } = data

  return (
    <div className="bg-card p-6 rounded-2xl border space-y-5 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-6 bg-purple-500 rounded-full" />
            <h3 className="text-lg font-bold">{t('similar')}{data.statsSeason
              ? ` · ${data.statsSeason}/${String(data.statsSeason + 1).slice(-2)}` : ''}</h3>
            <DataSourceLabel kind={data.statsProvenance ?? 'unavailable'}
              detail={data.statsSource === 'soccer-data' ? 'Soccer Data' : data.statsSource === 'highlightly' ? 'Highlightly' : data.statsSource === 'api-football' ? 'API-Football' : undefined} />
            <DataSourceLabel kind="model" />
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            {t('similarDescription')}
          </p>
        </div>

        <span className="text-[10px] font-mono uppercase bg-purple-500/10 text-purple-400 border border-purple-500/20 px-2.5 py-1 rounded-full font-bold">
          {t('cosine')}
        </span>
      </div>

      <div className="space-y-3">
        {similarPlayers.map((player) => (
          <div
            key={player.id}
            className="group flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl bg-muted/30 hover:bg-muted/60 border border-transparent hover:border-border transition-all"
          >
            {/* Player Info */}
            <div className="flex items-center gap-3 min-w-[200px]">
              <PlayerPhoto
                playerId={player.id}
                name={player.name}
                className="h-10 w-10 shrink-0 rounded-full border"
              />

              <div>
                <Link
                  href={`/players/${player.id}`}
                  className="font-bold text-sm text-foreground group-hover:text-primary transition-colors flex items-center gap-1.5"
                >
                  <span>{player.name}</span>
                </Link>
                <div className="text-xs text-muted-foreground flex items-center gap-2 mt-0.5">
                  {player.team && <><span>{player.team.shortName}</span><span>•</span></>}
                  <span>{player.position?.replace('_', ' ')}</span>
                  {player.shirtNumber && <span>#{player.shirtNumber}</span>}
                </div>
              </div>
            </div>

            {/* Tactical Style Tags */}
            <div className="flex flex-wrap items-center gap-1.5 flex-1 max-w-sm">
              {player.styleTags.map((tag, i) => (
                <span
                  key={i}
                  className="text-[10px] font-semibold bg-background/80 px-2 py-0.5 rounded-md border text-muted-foreground"
                >
                  {tag}
                </span>
              ))}
            </div>

            {/* Similarity Score & Action */}
            <div className="flex items-center gap-4 justify-between sm:justify-end">
              <div className="text-right">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-black text-purple-400 tabular-nums">
                    {player.similarityScore}%
                  </span>
                  <span className="text-[10px] uppercase font-bold text-muted-foreground">{t('similarity')}</span>
                </div>
                <div className="h-1.5 w-20 bg-muted rounded-full overflow-hidden mt-1">
                  <div
                    style={{ width: `${player.similarityScore}%` }}
                    className="h-full bg-gradient-to-r from-purple-500 to-indigo-500 rounded-full"
                  />
                </div>
              </div>

              {onSelectForCompare ? (
                <button
                  onClick={() => onSelectForCompare(player)}
                  className="px-3 py-1.5 rounded-lg bg-primary/10 hover:bg-primary text-primary hover:text-primary-foreground font-bold text-xs transition-colors border border-primary/20"
                >
                  {t('compare')}
                </button>
              ) : (
                <Link
                  href={`/players/compare?p1=${playerId}&p2=${player.id}${playerTeamId ? `&p1TeamId=${playerTeamId}` : ''}${player.team ? `&p2TeamId=${player.team.id}` : ''}`}
                  className="px-3 py-1.5 rounded-lg bg-primary/10 hover:bg-primary text-primary hover:text-primary-foreground font-bold text-xs transition-colors border border-primary/20"
                >
                  {t('compare')}
                </Link>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
