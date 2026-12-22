'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, ArrowDownLeft, ArrowUpRight, RefreshCw, Star } from 'lucide-react'
import { useSession } from 'next-auth/react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useFormatter, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Container } from '@/components/ui/grid'
import { ErrorMessage } from '@/components/ui/ErrorMessage'
import { PageHeader } from '@/components/ui/PageHeader'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { PredictionList } from '@/components/dashboard/PredictionHistory'
import type { PredictionHistoryPage, StarMovement } from '@/lib/dashboard'
import { loginLink } from '@/lib/login-link'
import { cn } from '@/lib/utils'

const movementLabels = {
  INITIAL: 'starInitial', OPENING: 'starOpening', STAKE: 'starStake',
  PAYOUT: 'starPayout', REFUND: 'starRefund', GRANT: 'starGrant',
  ADJUSTMENT: 'starAdjustment',
} as const

function StarMovements({ entries }: { entries: StarMovement[] }) {
  const t = useTranslations('Dashboard')
  const fixture = useTranslations('Search')
  const format = useFormatter()
  return entries.length ? (
    <ul className="mt-5 divide-y divide-design-line overflow-hidden rounded-lg border border-design-line">
      {entries.map(({ id, kind, amount, occurredAt, match }) => {
        const positive = amount > 0
        const Icon = positive ? ArrowDownLeft : ArrowUpRight
        return (
          <li key={id} className="flex min-w-0 items-start gap-3 bg-design-panel2/25 p-3 sm:items-center sm:p-4">
            <span className={cn('grid size-10 shrink-0 place-items-center rounded-full', positive ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' : 'bg-rose-500/15 text-rose-700 dark:text-rose-300')}>
              <Icon aria-hidden="true" className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold wrap-break-word">{t(movementLabels[kind])}</p>
              {match && <Link href={`/matches/${match.id}`} className="mt-1 block text-sm text-design-mute wrap-break-word hover:text-design-accent-text hover:underline">
                {fixture('fixture', { home: match.homeTeam.name, away: match.awayTeam.name })}
              </Link>}
              <p className="mt-1 text-xs text-design-mute">
                {occurredAt ? <time dateTime={occurredAt}>{format.dateTime(new Date(occurredAt), { dateStyle: 'medium', timeStyle: 'short', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })}</time> : t('starUnknownTime')}
              </p>
            </div>
            <span className={cn('flex shrink-0 items-center gap-1 font-mono text-lg font-bold tabular-nums', positive ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300')}>
              {format.number(amount, { signDisplay: 'always' })}<Star aria-hidden="true" className="size-4 fill-current" />
            </span>
          </li>
        )
      })}
    </ul>
  ) : <p className="mt-4 text-sm text-design-mute">{t('starHistoryEmpty')}</p>
}

export default function PredictionHistoryPage() {
  const t = useTranslations('Dashboard')
  const common = useTranslations('Common')
  const { data: session, status } = useSession()
  const userId = session?.user.id
  const [view, setView] = useState<'predictions' | 'stars'>('predictions')
  const history = useInfiniteQuery<PredictionHistoryPage>({
    queryKey: ['prediction-history', userId, view], enabled: !!userId,
    initialPageParam: null as string | null,
    staleTime: 0, refetchOnWindowFocus: true,
    queryFn: async ({ pageParam, signal }) => {
      const params = new URLSearchParams({ view })
      if (typeof pageParam === 'string') params.set('after', pageParam)
      const response = await fetch(`/api/predictions/history?${params}`, { signal, cache: 'no-store' })
      if (!response.ok) throw new Error('history unavailable')
      return response.json()
    },
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  })

  if (status === 'loading') return <PageSkeleton />
  if (!userId) return <PageHeader title={t('predictionHistory')} description={t('signInPrompt')}
    actions={<Button asChild><Link href={loginLink('/dashboard/predictions')}>{common('signIn')}</Link></Button>} />

  const pages = history.data?.pages ?? []
  const stars = pages[0]?.stars
  const predictions = pages.flatMap((page) => page.view === 'predictions' ? page.entries : [])
  const movements = pages.flatMap((page) => page.view === 'stars' ? page.entries : [])

  return (
    <div className="design-reference bg-design-bg text-design-fg">
      <Container className="space-y-5 py-7">
        <Link href="/dashboard" className="inline-flex items-center gap-2 text-sm font-semibold text-design-mute hover:text-design-accent-text">
          <ArrowLeft aria-hidden="true" className="size-4" />{t('title')}
        </Link>
        <header className="flex flex-wrap items-center justify-between gap-4 border border-design-line bg-design-panel p-4 sm:p-6">
          <div className="min-w-0">
            <h1 className="broadcast-title wrap-break-word">{t('predictionHistory')}</h1>
            <p className="mt-2 text-sm text-design-mute">{t('predictionHistoryDescription')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {stars !== undefined && <span className="inline-flex items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-4 py-3 font-bold text-amber-800 dark:text-amber-200">
              <Star aria-hidden="true" className="size-5 fill-amber-400 text-amber-500" />{t('starBalance', { count: stars })}
            </span>}
            <Button asChild><Link href="/matches/upcoming">{t('findPredictionMatch')}</Link></Button>
          </div>
        </header>
        <section className="dashboard-panel">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-design-line pb-4">
            <div role="group" aria-label={t('predictionHistory')} className="flex flex-wrap gap-2">
              <Button type="button" variant={view === 'predictions' ? 'default' : 'outline'} aria-pressed={view === 'predictions'} onClick={() => setView('predictions')}>{t('allPredictions')}</Button>
              <Button type="button" variant={view === 'stars' ? 'default' : 'outline'} aria-pressed={view === 'stars'} onClick={() => setView('stars')}>{t('starHistory')}</Button>
            </div>
            <Button type="button" variant="outline" size="sm" disabled={history.isFetching} onClick={() => void history.refetch()}>
              <RefreshCw aria-hidden="true" className="mr-1.5 size-4" />{t('refreshHistory')}
            </Button>
          </div>
          {history.isPending ? <p role="status" className="py-5 text-sm text-design-mute">{common('loading')}</p>
            : history.isError && !pages.length ? <ErrorMessage onRetry={history.refetch} />
            : <>
              {view === 'predictions' ? <PredictionList predictions={predictions} /> : <StarMovements entries={movements} />}
              {history.isError && <ErrorMessage onRetry={history.refetch} />}
              {history.hasNextPage && <Button type="button" variant="outline" className="mt-4 w-full sm:w-auto"
                disabled={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>{history.isFetchingNextPage ? common('loading') : t('moreHistory')}</Button>}
            </>}
        </section>
      </Container>
    </div>
  )
}
