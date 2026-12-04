'use client'

import { useState, type ReactNode } from 'react'
import { useSession } from 'next-auth/react'
import { useFormatter, useTranslations } from 'next-intl'
import Image from 'next/image'
import Link from 'next/link'
import stadium from '@/assets/brand/broadcast-stadium.webp'
import { BrandWatermark } from './BrandWatermark'
import { StatBar } from './DesignCharts'
import { DesignArrow, DesignLabel, DesignScoreCard, designButton, type DesignMatch } from './DesignScoreCard'
import { TeamCrest } from '@/components/teams/TeamCrest'
import { clubPresentation } from '@/components/teams/club-presentation'
import { useHomeScores } from './HomeScores'
import { Container } from '@/components/ui/grid'
import { useSeasonForecast } from '@/hooks/useSeasonForecast'
import { useStandings } from '@/hooks/useStandings'
import { defaultCompetition } from '@/lib/competition-seasons'
import { getClubBrand } from '@/lib/club-stadiums'
import { useTheme } from '@/providers/ThemeProvider'
import type { HomeReview } from '@/services/home-review.service'
import { cn } from '@/lib/utils'

const numberText = (value: number | null | undefined) => value ?? '—'
const statLabels = { possession: 'possession', shots: 'shots', shotsOnTarget: 'onTarget', corners: 'corners', fouls: 'fouls' } as const
const statSources = { highlightly: 'Highlightly', 'api-football': 'API-Football', 'football-data.co.uk': 'Football-data.co.uk',
  'statsbomb-open-data': 'StatsBomb Open Data' } as const

function Feature({ number, kicker, title, body, action, href, children, flip }: {
  number: string; kicker: string; title: string; body: string; action: string; href: string; children: ReactNode; flip?: boolean
}) {
  return (
    <section className="grid items-center gap-8 lg:grid-cols-2 lg:gap-16">
      <div className={cn(flip && 'lg:order-2')}>
        <p className="flex items-center gap-3 font-mono text-xs font-bold tracking-widest text-design-accent-text uppercase">
          <span>/{number}</span><span className="h-px w-10 bg-design-accent" aria-hidden="true" />{kicker}
        </p>
        <h2 className="mt-4 text-3xl leading-[.95] font-black tracking-tight uppercase italic md:text-5xl">{title}</h2>
        <p className="mt-4 max-w-md text-design-mute">{body}</p>
        <Link href={href} className={cn(designButton('outline', 'md'), 'mt-6')}>{action} <DesignArrow /></Link>
      </div>
      <div className={cn('min-w-0', flip && 'lg:order-1')}>{children}</div>
    </section>
  )
}

function Ticker({ live, empty, warning }: { live: DesignMatch[]; empty: string; warning?: string }) {
  const t = useTranslations('HomeDesign')
  const items = live.length === 0 ? [] : Array.from({ length: Math.max(4, Math.ceil(12 / live.length / 2) * 2) }, () => live).flat()

  return (
    <div className="design-ticker flex shrink-0 items-stretch overflow-hidden border-y border-design-line bg-design-bg/85 backdrop-blur" aria-label={t('ticker')}>
      <Link href="/live" className="design-slant z-10 flex shrink-0 items-center gap-2 bg-design-live px-4 text-xs font-bold tracking-widest text-white uppercase">
        <span className="size-1.5 rounded-full bg-white motion-safe:animate-pulse" aria-hidden="true" /> {t('live')}
      </Link>
      {items.length > 0 && warning && (
        <span className="shrink-0 self-center pl-4 text-xs text-design-warn">{warning}</span>
      )}
      {items.length ? (
        <div className="min-w-0 overflow-x-auto [scrollbar-width:none]">
          <div className="design-ticker-items flex w-max animate-[design-ticker_32s_linear_infinite] gap-10 py-3 pl-6 whitespace-nowrap">
            {items.map((match, index) => (
              <Link key={index} href={`/matches/${match.id}`} className="flex items-center gap-2.5 text-sm hover:text-design-accent-text"
                tabIndex={index >= live.length ? -1 : 0} aria-hidden={index >= live.length ? true : undefined}>
                <span className="font-mono text-xs text-design-accent-text">
                  {match.status === 'PAUSED' ? 'HT' : match.minute == null ? t('live') : `${match.minute}'`}
                </span>
                <span className="font-bold">{match.home.code}</span>
                <span className="bg-design-panel2 px-1.5 font-mono font-bold tabular-nums">{numberText(match.hs)}-{numberText(match.as)}</span>
                <span className="font-bold">{match.away.code}</span>
              </Link>
            ))}
          </div>
        </div>
      ) : <p className="py-3 pl-6 text-sm text-design-mute">{empty}</p>}
    </div>
  )
}

export function HomeDesign({ review }: { review: HomeReview | null }) {
  const t = useTranslations('HomeDesign')
  const common = useTranslations('Common')
  const liveText = useTranslations('Live')
  const matchText = useTranslations('Match')
  const exportText = useTranslations('Export')
  const format = useFormatter()
  const { teamTheme } = useTheme()
  const [failedLocalImage, setFailedLocalImage] = useState<string>()
  const [remoteImage, setRemoteImage] = useState<{ src: string; ready: boolean }>()
  const localStadium = teamTheme && getClubBrand(teamTheme.teamId, teamTheme.name)?.stadium
  const localPhoto = localStadium && localStadium.image !== failedLocalImage ? localStadium : undefined
  const providerPhoto = !localPhoto ? teamTheme?.stadium : undefined
  const providerStatus = remoteImage?.src === providerPhoto?.image ? remoteImage?.ready : undefined
  const clubStadium = localPhoto ?? (providerStatus ? providerPhoto : undefined)
  const credit = localPhoto?.credit

  function inspectProviderPhoto(image: HTMLImageElement) {
    if (!providerPhoto || providerStatus !== undefined) return
    setRemoteImage({
      src: providerPhoto.image,
      ready: image.naturalWidth >= 960 && image.naturalHeight > 0 && image.naturalWidth >= image.naturalHeight * 1.3,
    })
  }

  const { live, upcoming, summary, checkedAt, status: feedStatus, isConnected } = useHomeScores()
  const { data: session } = useSession()
  const { data: forecast, isPlaceholderData: previousForecast } = useSeasonForecast(session?.user.id)
  const { data: standings, isPlaceholderData: previousStandings } = useStandings(defaultCompetition.code)
  const currentForecast = session?.user.id && !previousForecast && forecast?.teams.length ? forecast : null
  const ranking = currentForecast
    ? [...currentForecast.teams].sort((a, b) => b.titleProb - a.titleProb)
      .slice(0, 5).map(({ teamId, titleProb, ...team }) => ({ id: teamId, team, value: titleProb }))
    : (previousStandings ? [] : standings ?? []).slice(0, 5).map(({ team, points }) => ({ id: team.id, team, value: points }))
  const scale = currentForecast ? 100 : Math.max(1, ...ranking.map(({ value }) => value))
  const emptyLive = liveText(feedStatus === 'ready' ? 'empty' : feedStatus)
  const connection = liveText(feedStatus === 'ready' ? (isConnected ? 'connected' : 'polling') : feedStatus)
  const status = checkedAt === null ? connection
    : `${connection} · ${liveText('checkedAt', { time: format.dateTime(new Date(checkedAt), {
        timeStyle: 'short', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }) })}`
  const explore = [
    { label: t('fixtures'), desc: t('fixturesDescription'), href: '/matches/upcoming' },
    { label: t('standings'), desc: t('standingsDescription'), href: '/standings' },
    { label: t('compare'), desc: t('compareDescription'), href: '/players/compare' },
  ]

  return (
    <div className="design-reference home-design bg-design-bg text-design-fg">
      <section data-no-reveal className="relative isolate flex min-h-[var(--viewport-content-height)] flex-col overflow-hidden">
        <div className="pointer-events-none absolute inset-0 -z-10 will-change-transform" data-motion-parallax>
          <Image src={localPhoto?.image ?? stadium} alt="" fill preload unoptimized sizes="100vw"
            onError={() => { if (localPhoto) setFailedLocalImage(localPhoto.image) }}
            style={{ objectPosition: localPhoto?.position }}
            className="object-cover object-[65%_52%]" />
          {providerPhoto && providerStatus !== false && (
            <Image key={providerPhoto.image} src={providerPhoto.image} alt="" fill unoptimized sizes="100vw"
              className={cn('object-cover object-center motion-safe:transition-opacity', !providerStatus && 'opacity-0')}
              ref={(image) => { if (image?.complete) inspectProviderPhoto(image) }}
              onError={() => setRemoteImage({ src: providerPhoto.image, ready: false })}
              onLoad={({ currentTarget: image }) => inspectProviderPhoto(image)} />
          )}
        </div>
        <div className="home-hero-shade absolute inset-0 -z-10" />
        <Container className="flex flex-1 items-center py-[clamp(1.25rem,5svh,4.5rem)]">
          <div className="min-w-0 max-w-2xl">
            <h1 className="text-[clamp(2rem,min(10vw,10svh),5.75rem)] leading-[.92] font-black tracking-[-.03em] uppercase italic">
              {t('heroA')}<br />
              <span className="home-hero-highlight text-design-ink">{t('heroB')}</span>
            </h1>
            <p className="mt-[clamp(1rem,3svh,1.75rem)] max-w-md text-base leading-relaxed text-design-fg/75">{t('heroSub')}</p>
            <div className="mt-[clamp(1.25rem,3.45svh,2rem)] flex flex-wrap gap-3">
              <Link href="/matches" className={designButton('primary', 'lg')}>{t('browseMatches')} <DesignArrow /></Link>
              <Link href="/live" className={cn(designButton('outline', 'lg'), 'bg-design-bg/50 backdrop-blur')}>
                <span className="size-2 rounded-full bg-design-live motion-safe:animate-pulse" aria-hidden="true" /> {t('liveScores')}
              </Link>
            </div>
          </div>
        </Container>
        {(localStadium || teamTheme?.stadium) && (
          <div className="flex min-h-10 items-end justify-end px-4 pb-2 sm:px-6">
            {clubStadium && (
              <p className="flex flex-wrap items-center justify-end gap-x-2 rounded-sm bg-design-panel/95 px-2.5 py-1.5 text-xs text-design-fg">
                <span className="font-semibold">{clubStadium.name}</span>
                {credit && (
                  <>
                    <a className="underline underline-offset-2 hover:text-design-accent-text" href={credit.source}>{credit.author}</a>
                    {credit.license && <a className="underline underline-offset-2 hover:text-design-accent-text" href={credit.license.url}>{credit.license.name}</a>}
                    {localPhoto?.archiveYear && <span className="text-design-mute">{t('stadiumArchivePhoto', { year: String(localPhoto.archiveYear) })}</span>}
                    <span className="text-design-mute">{t('stadiumPhotoTreatment')}</span>
                  </>
                )}
              </p>
            )}
          </div>
        )}
        <Ticker live={live} empty={emptyLive} warning={feedStatus === 'delayed' ? connection : undefined} />
      </section>
      <BrandWatermark />

      <Container className="pt-10">
        <nav aria-label="Explore FA Pro">
          <ul data-reveal-grid className="grid gap-3 md:grid-cols-3">
            {explore.map((item, index) => (
              <li key={item.href}>
                <Link href={item.href} className="design-link-edge group flex h-full items-center gap-4 overflow-hidden border border-design-line bg-design-panel p-5 transition-colors hover:border-design-accent/60">
                  <span className="font-mono text-xs font-bold text-design-accent-text">/0{index + 1}</span>
                  <span className="flex-1">
                    <span className="block font-bold tracking-wide uppercase">{item.label}</span>
                    <span className="mt-0.5 block text-sm text-design-mute">{item.desc}</span>
                  </span>
                  <DesignArrow className="design-card-arrow" />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </Container>

      <Container className="space-y-24 py-24">
        <Feature number="01" kicker={t('liveCenter')} title={t('liveHeadline')} body={t('liveDescription')} action={t('openLive')} href="/live">
          <div className="space-y-3">
            {(live.length ? live : upcoming).map((match) => <DesignScoreCard key={match.id} match={match} compact />)}
            {!live.length && <p className="text-sm text-design-mute">{emptyLive}</p>}
            <p className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] tracking-widest text-design-mute uppercase">
              <span className="flex items-center gap-2"><span className={cn('size-1.5 rounded-full', feedStatus === 'ready' ? 'bg-design-accent' : 'bg-design-warn')} aria-hidden="true" />{status}</span>
            </p>
          </div>
        </Feature>
        {review && (
          <Feature flip number="02" kicker={t('analysis')} title={t('analysisHeadline')} body={t('analysisDescription')}
            action={t('viewMatch')} href={`/matches/${review.id}`}>
            <div className="border border-design-line bg-design-panel">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-design-line px-4 py-3">
                <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
                  <TeamCrest team={review.homeTeam} size={24} />{review.homeTeam.shortName || review.homeTeam.name}
                  <span className="font-mono tabular-nums">{review.score.homeTeamGoals}–{review.score.awayTeamGoals}</span>
                  {review.awayTeam.shortName || review.awayTeam.name}<TeamCrest team={review.awayTeam} size={24} />
                </div>
                <p className="text-xs text-design-mute">
                  {format.dateTime(new Date(review.kickoff), { dateStyle: 'medium', timeZone: 'UTC' })} · {statSources[review.source]}
                </p>
              </div>
              <div className="px-4 py-2">
                {review.stats.map(({ key, home, away }) => (
                  <StatBar key={key} label={matchText(statLabels[key])} h={home} a={away}
                    unit={key === 'possession' ? '%' : ''}
                    hc={clubPresentation(review.homeTeam.name, review.homeTeam.shortName).color}
                    ac={clubPresentation(review.awayTeam.name, review.awayTeam.shortName).color} />
                ))}
              </div>
            </div>
          </Feature>
        )}

        {ranking.length > 0 && (
          <Feature flip={!review} number={review ? '03' : '02'}
            kicker={t(currentForecast ? 'predictions' : 'standings')}
            title={currentForecast ? t('predictionsHeadline') : exportText('tableTitle', { competition: defaultCompetition.name })}
            body={currentForecast ? t('predictionsDescription', { runs: currentForecast.simulations }) : exportText('tableDescription')}
            action={t(currentForecast ? 'seePredictions' : 'seeStandings')} href={currentForecast ? '/predictions' : '/standings'}>
            <div className="border border-design-line bg-design-panel">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-design-line px-4 py-3 font-mono text-[10px] font-bold tracking-widest text-design-mute uppercase">
                <span>{currentForecast ? t('titleProbability') : t('standings')}</span>
                {currentForecast ? <DesignLabel kind="model">Poisson</DesignLabel> : <span>{exportText('pointsShort')}</span>}
              </div>
              <ol className="divide-y divide-design-line">
                {ranking.map(({ id, team, value }) => (
                  <li key={id} className="flex items-center gap-3 px-4 py-3">
                    <TeamCrest team={team} size={24} />
                    <span className="w-28 text-sm font-semibold">{team.shortName || team.name}</span>
                    <span className="h-2 flex-1 bg-design-panel2" aria-hidden="true">
                      <span className="block h-full bg-design-accent" style={{ width: `${Math.max(0, value / scale * 100)}%` }} />
                    </span>
                    <span className="w-14 text-right font-mono text-sm font-bold tabular-nums">
                      {format.number(value, { maximumFractionDigits: 1 })}{currentForecast ? '%' : ''}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          </Feature>
        )}

        {summary && (
          <section aria-label={exportText('tableTitle', { competition: defaultCompetition.name })}
            className="grid grid-cols-3 gap-px border border-design-line bg-design-line">
            {(['clubs', 'completed', 'scheduled'] as const).map((key) => (
              <div key={key} className="bg-design-panel p-4 sm:p-6">
                <p className="font-mono text-3xl font-bold text-design-accent-text md:text-4xl">{format.number(summary[key])}</p>
                <p className="mt-1 text-xs font-bold tracking-wider text-design-mute uppercase">{t(key)}</p>
              </div>
            ))}
          </section>
        )}

        <section className="relative overflow-hidden border border-design-line bg-design-panel p-8 md:p-12">
          <div className="absolute inset-y-0 right-0 w-1/2 bg-[repeating-linear-gradient(-45deg,var(--line)_0_1px,transparent_1px_14px)]" aria-hidden="true" />
          <div className="relative max-w-xl">
            <p className="flex items-center gap-2 font-mono text-xs font-bold tracking-widest text-design-ai uppercase">
              <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M10 2l1.8 5.2L17 9l-5.2 1.8L10 16l-1.8-5.2L3 9l5.2-1.8L10 2z" /></svg>
              {t('personal')}
            </p>
            <h2 className="mt-3 text-3xl font-black uppercase italic md:text-4xl">{t('followHeadline')}</h2>
            <p className="mt-3 text-design-mute">{t('followDescription')}</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href="/login?callbackUrl=/dashboard" className={designButton('primary', 'lg')}>{common('signIn')} <DesignArrow /></Link>
              <Link href="/teams" className={designButton('outline', 'lg')}>
                <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><circle cx="10" cy="10" r="7.5" /><path d="M10 6l3 2.2-1.1 3.5H8.1L7 8.2 10 6zM10 2.5V6M13 8.2l4-1M11.9 11.7l2.4 3.5M8.1 11.7l-2.4 3.5M7 8.2l-4-1" /></svg>
                {t('findTeam')}
              </Link>
            </div>
          </div>
        </section>
      </Container>
    </div>
  )
}
