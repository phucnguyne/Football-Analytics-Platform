'use client'

import { useState, type FormEvent } from 'react'
import Link from 'next/link'
import { Star } from 'lucide-react'
import { useSession } from 'next-auth/react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useFormatter, useTranslations } from 'next-intl'
import { SharePrediction } from '@/components/matches/SharePrediction'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { predictionChoices, predictionLabels, predictionModes, type MatchPicks, type PredictionMode, type PredictionPick, type PredictionChoice } from '@/lib/dashboard'
import { loginLink } from '@/lib/login-link'

type Guess = { mode: 'RESULT'; prediction: PredictionChoice } | { mode: 'SCORE'; homeGoals: number; awayGoals: number }

export function MatchPredictionForm({ matchId, open, homeName, awayName }: { matchId: number; open: boolean; homeName: string; awayName: string }) {
  const t = useTranslations('Dashboard')
  const common = useTranslations('Common')
  const format = useFormatter()
  const { data: session, status } = useSession()
  const client = useQueryClient()
  const userId = session?.user?.id
  const url = `/api/predictions/matches/${matchId}`
  const queryKey = ['match-prediction', userId, matchId]
  const [selectedMode, setMode] = useState<PredictionMode | null>(null)
  const [choice, setChoice] = useState<PredictionChoice | null>(null)
  const [home, setHome] = useState('')
  const [away, setAway] = useState('')
  const saved = useQuery<MatchPicks>({
    queryKey, enabled: !!userId,
    queryFn: async ({ signal }) => {
      const res = await fetch(url, { signal })
      if (!res.ok) throw new Error('load')
      return res.json()
    },
  })
  const save = useMutation({
    mutationFn: async (guess: Guess) => {
      const res = await fetch(url, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(guess),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      return data as { pick: PredictionPick; stars: number }
    },
    onSuccess: async ({ pick, stars }) => {
      await client.cancelQueries({ queryKey })
      client.setQueryData<MatchPicks>(queryKey, (previous) => ({
        stars, picks: [...(previous?.picks ?? []).filter((item) => item.mode !== pick.mode), pick],
      }))
      await client.invalidateQueries({ queryKey: ['dashboard', userId] })
    },
    onError: () => { void saved.refetch() },
  })
  if (status === 'loading' || (!open && !saved.data?.picks.length)) return null

  const mode = selectedMode ?? (saved.data?.picks.length === 1 ? saved.data.picks[0].mode : 'RESULT')
  const pick = saved.data?.picks.find((entry) => entry.mode === mode)
  const locked = !open || !!pick?.stake
  const result = choice ?? pick?.prediction
  const ready = mode === 'RESULT' ? !!result : /^\d{1,2}$/.test(home) && /^\d{1,2}$/.test(away)
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (locked || !ready || !saved.data?.stars || save.isPending) return
    if (mode === 'RESULT' && result) save.mutate({ mode, prediction: result })
    if (mode === 'SCORE') save.mutate({ mode, homeGoals: Number(home), awayGoals: Number(away) })
  }

  return (
    <section id="match-prediction" className="mb-6 scroll-mt-24 rounded-xl border border-primary/40 bg-card p-4 sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">{t('predictionTitle')}</h2>
        {saved.data && <span className="inline-flex items-center gap-1.5 rounded-full border bg-muted px-3 py-1 text-sm font-semibold">
          <Star className="size-4 fill-amber-400 text-amber-500" aria-hidden="true" />{t('starBalance', { count: saved.data.stars })}
        </span>}
      </header>
      {!userId ? <Button asChild className="mt-4" variant="outline"><Link href={loginLink(`/matches/${matchId}`)}>{common('signIn')}</Link></Button>
        : saved.isError ? <Button className="mt-4" onClick={() => void saved.refetch()} variant="outline">{common('retry')}</Button>
        : !saved.data ? <p className="mt-3 text-sm text-muted-foreground" role="status">{common('loading')}</p> : (
          <>
            {open && <p className="mt-2 text-sm text-muted-foreground">{t('predictionStarRules')}</p>}
            <div role="group" aria-label={t('predictionMode')} className="my-4 flex flex-wrap gap-2">
              {predictionModes.map((item) => (
                <Button key={item} type="button" variant={mode === item ? 'default' : 'outline'} aria-pressed={mode === item} disabled={save.isPending}
                  onClick={() => { setMode(item); save.reset() }}>{t(item === 'RESULT' ? 'predictionResult' : 'predictionScore')}</Button>
              ))}
            </div>
            {locked ? (
              pick ? <div className="space-y-2">
                <p className="font-semibold">{mode === 'RESULT' ? t(predictionLabels[pick.prediction]) : `${pick.homeGoals}–${pick.awayGoals}`}</p>
                <p className="text-sm text-muted-foreground">{t(pick.payout === 1 ? 'predictionRefunded' : pick.correct == null ? 'pending' : pick.correct ? 'correct' : 'incorrect')}</p>
                {mode === 'RESULT' && <SharePrediction matchId={matchId} prediction={pick.prediction} />}
              </div> : <p className="text-sm text-muted-foreground">{t('predictionClosed')}</p>
            ) : (
              <form onSubmit={submit} className="space-y-3">
                {mode === 'RESULT' ? (
                  <div className="flex flex-wrap gap-2">
                    {predictionChoices.map((item) => (
                      <Button key={item} type="button" variant="outline" aria-pressed={result === item}
                        className="aria-pressed:border-primary aria-pressed:bg-primary/10" onClick={() => setChoice(item)}>{t(predictionLabels[item])}</Button>
                    ))}
                  </div>
                ) : (
                  <div className="grid max-w-xl grid-cols-2 gap-3">
                    <label className="space-y-1 text-sm font-semibold"><span>{homeName}</span>
                      <Input type="number" inputMode="numeric" min={0} max={99} step={1} required value={home} onChange={(e) => setHome(e.target.value)} /></label>
                    <label className="space-y-1 text-sm font-semibold"><span>{awayName}</span>
                      <Input type="number" inputMode="numeric" min={0} max={99} step={1} required value={away} onChange={(e) => setAway(e.target.value)} /></label>
                  </div>
                )}
                {saved.data.stars === 0 && <p className="text-sm text-muted-foreground">{t('insufficientStars')}</p>}
                <Button type="submit" disabled={!ready || saved.data.stars < 1 || save.isPending}>
                  {save.isPending ? common('loading') : t('placePrediction')}
                </Button>
              </form>
            )}
            {save.isSuccess && <p role="status" className="mt-2 text-sm text-muted-foreground">{t('saved')}</p>}
            {save.isError && <p role="alert" className="mt-2 text-sm text-destructive">
              {save.error.message === 'insufficientStars' ? t('insufficientStars') : save.error.message === 'alreadyPlaced' ? t('alreadyPlaced')
                : save.error.message === 'closed' ? t('predictionClosed') : common('error')}
            </p>}
          </>
        )}
    </section>
  )
}
