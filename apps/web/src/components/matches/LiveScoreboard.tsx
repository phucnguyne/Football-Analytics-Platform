'use client'

import { useFormatter, useTranslations } from 'next-intl'
import { Wifi, WifiOff } from 'lucide-react'
import Link from 'next/link'
import { useMatchLive } from '@/hooks/useMatchLive'
import { DesignScoreCard, designButton, designMatchFromLive, isDesignMatchLive } from '@/components/home/DesignScoreCard'
import { CardGridSkeleton } from '@/components/ui/Skeleton'
import { Container } from '@/components/ui/grid'
import { cn } from '@/lib/utils'

const emptyDetails = { ready: 'auto', delayed: 'staleEmpty', unverified: 'waitingForSnapshot', feedError: 'loadFailed' } as const

export function LiveScoreboard() {
  const t = useTranslations('Live')
  const design = useTranslations('HomeDesign')
  const format = useFormatter()
  const { liveMatchesArray, isConnected, status, checkedAt, refresh } = useMatchLive()
  const connection = status === 'ready' ? (isConnected ? 'connected' : 'polling') : status
  const matches = liveMatchesArray.map(designMatchFromLive)
  const live = matches.filter(isDesignMatchLive).sort((left, right) => left.home.name.localeCompare(right.home.name))
  const recent = matches.filter((match) => match.status === 'FINISHED')
    .sort((left, right) => (right.kickoff ?? '').localeCompare(left.kickoff ?? ''))
  const Icon = status === 'feedError' || status === 'delayed' ? WifiOff : Wifi

  return (
    <div className="design-reference bg-design-bg text-design-fg">
      <div className="border-b border-design-line bg-[linear-gradient(180deg,var(--panel)_0%,transparent_100%)]">
        <Container className="pt-8 pb-6 md:pt-12 md:pb-8">
          <div className="flex flex-wrap items-end justify-between gap-5">
            <div className="min-w-0">
              {status === 'ready' && live.length > 0 && <div className="mb-3 flex flex-wrap items-center gap-2">
                <span className="design-slant flex items-center gap-1.5 bg-design-live px-3 py-0.5 font-mono text-[10px] font-bold text-white">
                  <span className="size-1.5 rounded-full bg-white motion-safe:animate-pulse" aria-hidden="true" />{design('live')}
                </span>
              </div>}
              <h1 className="text-3xl leading-[.95] font-black tracking-[-.02em] uppercase italic sm:text-4xl md:text-5xl">{t('title')}</h1>
              <p className="mt-3 max-w-2xl text-sm text-design-mute md:text-base">{t('description')}</p>
            </div>
            <div className="border border-design-line bg-design-panel px-3 py-2 font-mono text-xs font-bold">
              <p role="status" className={cn('flex items-center gap-2', connection === 'connected' ? 'text-design-accent-text'
                : connection === 'polling' ? 'text-design-info' : 'text-design-warn')}>
                <Icon className="size-4" aria-hidden="true" />{t(connection)}
              </p>
              {checkedAt !== null && (
                <p className="mt-1 font-normal tabular-nums text-design-mute">
                  <time dateTime={new Date(checkedAt).toISOString()}>
                    {t('checkedAt', { time: format.dateTime(new Date(checkedAt), {
                      timeStyle: 'medium', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                    }) })}
                  </time>
                </p>
              )}
            </div>
          </div>
        </Container>
      </div>

      <Container className="space-y-6 py-10">
        {status === 'delayed' && live.length > 0 && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-3 border border-design-warn/40 bg-design-warn/5 p-4 text-sm">
            <span className="flex items-center gap-2"><WifiOff className="size-4 text-design-warn" aria-hidden="true" />{design('staleScores')}</span>
            <button type="button" onClick={() => void refresh()} className={designButton('outline', 'md')}>{t('retry')}</button>
          </div>
        )}
        {status === 'connecting' ? (
          <CardGridSkeleton />
        ) : live.length ? (
          <div data-reveal-grid className={cn('grid gap-3 sm:grid-cols-2 lg:grid-cols-3', status === 'delayed' && 'opacity-70')}>
            {live.map((match) => <DesignScoreCard key={match.id} match={match} />)}
          </div>
        ) : (
          <section className="relative isolate overflow-hidden border border-design-line bg-design-panel p-8 text-center md:p-12">
            <div className="pointer-events-none absolute inset-0 -z-10 bg-[repeating-linear-gradient(-45deg,var(--line)_0_1px,transparent_1px_16px)] opacity-40" aria-hidden="true" />
            <div className="mx-auto max-w-lg bg-design-panel p-4">
              <Icon className="mx-auto mb-3 size-6 text-design-accent-text" aria-hidden="true" />
              <h2 className="text-xl font-black uppercase italic">{t(status === 'ready' ? 'empty' : status)}</h2>
              <p className="mt-2 text-sm text-design-mute">{t(emptyDetails[status])}</p>
              {status !== 'ready' ? (
                <button type="button" onClick={() => void refresh()} className={cn(designButton('outline', 'md'), 'mt-5')}>{t('retry')}</button>
              ) : (
                <Link href="/matches/upcoming" className={cn(designButton('primary', 'md'), 'mt-5')}>{t('schedule')}</Link>
              )}
            </div>
          </section>
        )}
        {live.some((match) => match.hs == null || match.as == null) && (
          <p className="font-mono text-[10px] tracking-widest text-design-mute uppercase">{design('scoreLegend')}</p>
        )}
        {recent.length > 0 && (
          <section aria-labelledby="live-recent-results" className="space-y-3">
            <h2 id="live-recent-results" className="text-xl font-black uppercase italic">{t('recentResults')}</h2>
            <div data-reveal-grid className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {recent.map((match) => <DesignScoreCard key={match.id} match={match} />)}
            </div>
          </section>
        )}
      </Container>
    </div>
  )
}
