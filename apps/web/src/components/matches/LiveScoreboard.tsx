'use client'

import { useFormatter, useTranslations } from 'next-intl'
import { CardGridSkeleton } from '@/components/ui/Skeleton'
import { useMatchLive } from '@/hooks/useMatchLive'
import Link from 'next/link'
import Image from 'next/image'
import { Button } from '@/components/ui/button'

export function LiveScoreboard() {
  const t = useTranslations('Live')
  const format = useFormatter()
  const { liveMatchesArray, isConnected, isInitializing, hasSnapshot, refreshFailed, checkedAt, refresh } = useMatchLive()
  const connection = refreshFailed ? 'delayed' : (isInitializing || !hasSnapshot)
    ? 'connecting' : isConnected ? 'connected' : 'polling'
  const activeMatches = liveMatchesArray
    .filter((match) => ['IN_PLAY', 'PAUSED', 'LIVE'].includes(match.status))
    .sort((a, b) => a.homeTeamName.localeCompare(b.homeTeamName))

  return (
    <section className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight">{t('title')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('description')}
          </p>
        </div>

        <div className="space-y-1 sm:text-right">
          <span role="status" className={`inline-flex items-center gap-2 text-sm font-semibold ${connection === 'connected' ? 'text-green-600' : 'text-muted-foreground'}`}>
            <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${connection === 'connected' ? 'bg-green-500' : 'bg-muted-foreground'}`} />
            {t(connection)}
          </span>
          {checkedAt !== null && (
            <p className="text-xs tabular-nums text-muted-foreground">
              <time dateTime={new Date(checkedAt).toISOString()}>
                {t('checkedAt', { time: format.dateTime(new Date(checkedAt), {
                  timeStyle: 'medium', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                }) })}
              </time>
            </p>
          )}
        </div>
      </div>

      {isInitializing ? (
        <CardGridSkeleton />
      ) : refreshFailed && !hasSnapshot ? (
        <div className="space-y-4 rounded-2xl border bg-card p-10 text-center">
          <p className="text-sm text-muted-foreground">{t('loadFailed')}</p>
          <Button variant="outline" size="sm" onClick={() => void refresh()}>{t('retry')}</Button>
        </div>
      ) : activeMatches.length === 0 ? (
        <div className="rounded-2xl border bg-card p-10 text-center">
          <p className="text-lg font-semibold">{t('empty')}</p>
          <p className="mt-2 text-sm text-muted-foreground">
            {t('auto')}
          </p>
          <Link href="/matches/upcoming" className="mt-4 inline-block text-sm font-semibold text-primary hover:underline">
            {t('schedule')}
          </Link>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {activeMatches.map((match) => (
            <Link
              key={match.matchId}
              href={`/matches/${match.matchId}`}
              className="rounded-2xl border bg-card p-5 transition-colors hover:border-primary/50"
            >
              <div className="mb-4 flex items-center justify-between gap-3 text-xs text-muted-foreground">
                <span className="truncate">{match.competition || t('fallback')}</span>
                <span className="shrink-0 rounded-full bg-red-500/10 px-2.5 py-1 font-bold text-red-600">
                  {match.status === 'PAUSED'
                    ? t('half')
                    : match.minute != null
                      ? `${match.minute}'`
                      : t('live')}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  {match.homeTeamCrest ? (
                    <Image src={match.homeTeamCrest} alt="" width={32} height={32} className="h-8 w-8 object-contain" unoptimized />
                  ) : (
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-muted text-xs font-bold">
                      {match.homeTeamShortName.slice(0, 2)}
                    </span>
                  )}
                  <span className="truncate text-sm font-semibold">{match.homeTeamName}</span>
                </div>

                <span className="shrink-0 rounded-lg bg-muted px-3 py-2 text-lg font-black tabular-nums">
                  {match.homeGoals ?? '—'} - {match.awayGoals ?? '—'}
                </span>

                <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
                  <span className="truncate text-right text-sm font-semibold">{match.awayTeamName}</span>
                  {match.awayTeamCrest ? (
                    <Image src={match.awayTeamCrest} alt="" width={32} height={32} className="h-8 w-8 object-contain" unoptimized />
                  ) : (
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-muted text-xs font-bold">
                      {match.awayTeamShortName.slice(0, 2)}
                    </span>
                  )}
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </section>
  )
}
