'use client'

import { DataSourceLabel } from '@/components/ui/DataSourceLabel'
import { useFormatter, useTranslations } from 'next-intl'
import { useSession } from 'next-auth/react'
import { useQuery } from '@tanstack/react-query'
import { Activity, Shield, TrendingUp, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Grid } from '@/components/ui/grid'

interface PlatformStats {
  matchCount: number
  playerCount: number
  finishedCount: number
  leagueCount: number
}

function StatValue({ value }: { value: number | undefined }) {
  const format = useFormatter()
  if (value === undefined) return <span className="text-lg text-muted-foreground">—</span>
  return <>{format.number(value)}</>
}

export function PlatformOverview() {
  const t = useTranslations('PlatformOverview')
  const common = useTranslations('Common')
  const format = useFormatter()
  const { data: session } = useSession()
  const isAdmin = session?.user.role === 'ADMIN'
  const { data: stats, dataUpdatedAt, isPending, isError, isPaused, isFetching, isStale, refetch } = useQuery<PlatformStats | null>({
    queryKey: ['platform-stats', session?.user.id],
    enabled: isAdmin,
    refetchOnWindowFocus: true,
    queryFn: async ({ signal }) => {
      const response = await fetch('/api/platform-stats', { signal })
      if (response.status === 401 || response.status === 403) return null
      if (!response.ok) throw new Error('Failed to load platform statistics')
      return response.json() as Promise<PlatformStats>
    },
  })

  if (!isAdmin) return null

  const failed = isError || isPaused || stats === null
  const stale = Boolean(stats && (failed || isStale))
  const empty = stats && Object.values(stats).every((value) => value === 0)

  return (
    <section aria-labelledby="platform-overview">
      <div className="mb-8">
        <h2 id="platform-overview" className="mb-2 text-2xl font-bold tracking-tight">{t('overview')}</h2>
        <p className="text-muted-foreground">{t('metrics')}</p>
      </div>
      {failed || stale ? (
        <div role={failed ? 'alert' : 'status'} className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/40 p-3 text-sm">
          <p>{stale ? t('stale', { time: format.dateTime(new Date(dataUpdatedAt), { dateStyle: 'short', timeStyle: 'short' }) }) : t('error')}</p>
          <Button type="button" size="sm" variant="outline" onClick={() => void refetch()} disabled={isFetching}>{t('retry')}</Button>
        </div>
      ) : (empty || isPending) && (
        <p role="status" className="mb-4 text-sm text-muted-foreground">{empty ? t('empty') : common('loading')}</p>
      )}
      <Grid cols={4} gap="lg">
        <Card className="group hover:border-primary/50">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('tracked')}</CardTitle>
            <Activity className="h-4 w-4 text-muted-foreground transition-colors group-hover:text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold"><StatValue value={stats?.matchCount} /></div>
            <p className="mt-1 text-xs text-muted-foreground">
              {stats && t('completed', { count: stats.finishedCount })}
            </p>
          </CardContent>
        </Card>

        <Card className="group hover:border-primary/50">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('profiles')}</CardTitle>
            <Users className="h-4 w-4 text-muted-foreground transition-colors group-hover:text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold"><StatValue value={stats?.playerCount} /></div>
            <p className="mt-1 text-xs text-muted-foreground">
              {stats && t('competitions', { count: stats.leagueCount })}
            </p>
          </CardContent>
        </Card>

        <Card className="group hover:border-primary/50">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('model')}</CardTitle>
            <TrendingUp className="h-4 w-4 text-muted-foreground transition-colors group-hover:text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">Poisson</div>
            <p className="mt-1 text-xs text-muted-foreground">xG · Monte Carlo</p>
          </CardContent>
        </Card>

        <Card className="group hover:border-primary/50">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">{t('leagues')}</CardTitle>
            <Shield className="h-4 w-4 text-muted-foreground transition-colors group-hover:text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold"><StatValue value={stats?.leagueCount} /></div>
            <DataSourceLabel kind={stats ? 'real' : 'unavailable'} />
          </CardContent>
        </Card>
      </Grid>
    </section>
  )
}
