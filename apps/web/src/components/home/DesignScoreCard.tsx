'use client'

import type { ReactNode } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import Link from 'next/link'
import { cn } from '@/lib/utils'
import { TeamCrest } from '@/components/teams/TeamCrest'
import { clubPresentation } from '@/components/teams/club-presentation'
import type { Match } from '@/types/TypesBarrel'
import type { LiveMatchUpdate } from '@/store/useLiveStore'

export interface DesignTeam {
  id: string
  name: string
  short: string
  code: string
  color: string
  crest?: string | null
}

export interface DesignMatch {
  id: string
  home: DesignTeam
  away: DesignTeam
  round?: number | null
  kickoff?: string
  status: string
  minute?: number | null
  hs?: number | null
  as?: number | null
  hths?: number | null
  htas?: number | null
  prediction?: Match['prediction']
}

export const isDesignMatchLive = ({ status }: DesignMatch) => ['IN_PLAY', 'PAUSED', 'LIVE'].includes(status)

function toDesignTeam(id: string, name: string, short: string, crest?: string | null): DesignTeam {
  return { id, name, short, crest, ...clubPresentation(name, short) }
}

export function designMatchFromLive(match: LiveMatchUpdate): DesignMatch {
  return {
    id: String(match.matchId), round: match.matchday, kickoff: match.utcDate, status: match.status, minute: match.minute,
    home: toDesignTeam(String(match.homeTeamId), match.homeTeamName, match.homeTeamShortName, match.homeTeamCrest),
    away: toDesignTeam(String(match.awayTeamId), match.awayTeamName, match.awayTeamShortName, match.awayTeamCrest),
    hs: match.homeGoals, as: match.awayGoals,
  }
}

export function designMatchFromFixture(match: Match): DesignMatch {
  const team = (side: 'home' | 'away') => {
    const club = side === 'home' ? match.homeTeam : match.awayTeam
    return toDesignTeam(club.id, club.name, club.shortName || club.name, club.crest)
  }
  return {
    id: match.id, round: match.matchday, kickoff: match.utcDate, status: match.status, minute: match.minute,
    home: team('home'), away: team('away'), hs: match.score?.homeTeamGoals, as: match.score?.awayTeamGoals,
    hths: match.score?.homeTeamGoalsHT, htas: match.score?.awayTeamGoalsHT,
    prediction: match.prediction,
  }
}

export function DesignArrow({ className }: { className?: string }) {
  return <svg width="20" height="20" className={className} viewBox="0 0 20 20" fill="none" stroke="currentColor"
    strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 10h12M11 5l5 5-5 5" /></svg>
}

const sourceStyles = {
  recorded: 'text-design-accent-text border-design-accent-text/40',
  model: 'text-design-info border-design-info/40',
}

export function DesignLabel({ kind, children }: { kind: keyof typeof sourceStyles; children?: ReactNode }) {
  const t = useTranslations('HomeDesign')
  return (
    <span className={cn('inline-flex items-center gap-1.5 border bg-design-panel/85 px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-widest whitespace-nowrap uppercase backdrop-blur-sm', sourceStyles[kind])}>
      <span className="size-1 bg-current" aria-hidden="true" />{children ?? t(kind)}
    </span>
  )
}

export function designButton(variant: 'primary' | 'outline', size: 'md' | 'lg') {
  return cn('inline-flex items-center justify-center gap-2 font-bold tracking-wider whitespace-nowrap uppercase transition-colors',
    size === 'lg' ? 'h-12 px-7 text-sm' : 'h-10 px-4 text-xs',
    variant === 'primary' ? 'design-slant bg-design-accent text-design-ink hover:brightness-110'
      : 'border border-design-line bg-design-panel hover:border-design-accent/60')
}

export function DesignStatus({ match, kickoff }: { match: DesignMatch; kickoff?: string }) {
  const t = useTranslations('HomeDesign')
  const status = useTranslations('Status')
  const matchStatus = match.status
  const live = isDesignMatchLive(match)
  const isHalf = matchStatus === 'PAUSED'
  const disrupted = matchStatus === 'POSTPONED' || matchStatus === 'CANCELLED' || matchStatus === 'SUSPENDED'
  const label = isHalf ? 'HT' : live ? (match.minute == null ? t('live') : `${match.minute}'`)
    : matchStatus === 'FINISHED' ? 'FT' : disrupted ? status(matchStatus) : kickoff ?? '—'
  return (
    <span className={cn('inline-flex items-center gap-1.5 px-2 py-0.5 font-mono text-[10px] font-bold tracking-wider [clip-path:polygon(5px_0,100%_0,calc(100%_-_5px)_100%,0_100%)]',
      isHalf ? 'bg-design-warn text-black' : live ? 'bg-design-live text-white'
        : disrupted ? 'bg-design-warn/10 text-design-warn' : 'bg-design-panel2 text-design-mute')}>
      {live && !isHalf && <span className="size-1.5 rounded-full bg-white motion-safe:animate-pulse" aria-hidden="true" />}
      {label}
    </span>
  )
}

export function DesignScoreCard({ match, compact }: {
  match: DesignMatch; compact?: boolean
}) {
  const t = useTranslations('HomeDesign')
  const matchText = useTranslations('Match')
  const format = useFormatter()
  const live = isDesignMatchLive(match)
  const hasScore = match.hs != null && match.as != null
  const date = match.kickoff ? new Date(match.kickoff) : null
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const day = date ? format.dateTime(date, { weekday: 'short', day: 'numeric', month: 'short', timeZone }) : undefined
  const kickoff = date ? format.dateTime(date, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }) : undefined
  const winner = hasScore && match.status === 'FINISHED' && match.hs !== match.as ? (Number(match.hs) > Number(match.as) ? 'home' : 'away') : null
  const scheduled = match.status === 'SCHEDULED' || match.status === 'TIMED'
  const prediction = scheduled ? match.prediction : undefined
  const team = (side: 'home' | 'away') => (
    <span className={cn('flex min-w-0 items-center gap-2.5', side === 'away' && 'flex-row-reverse text-right')}>
      <TeamCrest team={{ ...match[side], shortName: match[side].short }} size={compact ? 26 : 32} />
      <span className="min-w-0">
        <span className={cn('block truncate text-[15px] leading-tight font-bold', winner && winner !== side && 'text-design-mute')}>{match[side].short}</span>
        <span className="block font-mono text-[10px] tracking-wider text-design-mute">{match[side].code}</span>
      </span>
    </span>
  )
  const digit = (side: 'home' | 'away') => (
    <span className={cn('inline-grid min-w-[1.4ch] place-items-center', winner && winner !== side && 'text-design-mute')}>
      {(side === 'home' ? match.hs : match.as) ?? '—'}
    </span>
  )

  return (
    <Link href={`/matches/${match.id}`} aria-label={`${match.home.name} vs ${match.away.name}`}
      className={cn('group relative block overflow-hidden rounded-lg border bg-design-panel transition-all duration-200 motion-safe:hover:-translate-y-0.5 hover:shadow-[0_14px_30px_-18px_rgba(0,0,0,.55)]',
        live ? 'border-design-live/45' : 'border-design-line hover:border-design-accent/50')}>
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-[.09] transition-opacity group-hover:opacity-[.16]"
        style={{ background: `linear-gradient(90deg, ${match.home.color} 0%, transparent 38%, transparent 62%, ${match.away.color} 100%)` }} />
      {live && <span className="absolute inset-y-0 left-0 w-[3px] bg-design-live" aria-hidden="true" />}
      <div className={cn('relative flex items-center justify-between gap-2 font-mono text-[10px] font-bold tracking-widest text-design-mute uppercase', compact ? 'px-3 pt-2.5' : 'px-4 pt-3')}>
        <span className="truncate">{[match.round ? `MD${match.round}` : undefined, day].filter(Boolean).join(' · ')}</span>
        <DesignStatus match={match} kickoff={kickoff} />
      </div>
      <div className={cn('relative grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3', compact ? 'px-3 py-2.5' : 'px-4 py-4')}>
        {team('home')}
        <span className="text-center">
          {hasScore || live ? (
            <span className={cn('flex items-center justify-center gap-1.5 font-mono font-bold tabular-nums', compact ? 'text-xl' : 'text-[28px] leading-none')}>
              {digit('home')}<span className="text-base text-design-mute">:</span>{digit('away')}
            </span>
          ) : (
            <span className="block">
              <span className={cn('block font-mono font-bold tabular-nums', compact ? 'text-base' : 'text-xl')}>
                {scheduled && kickoff ? kickoff : '— : —'}
              </span>
              {!compact && scheduled && kickoff && (
                <span className="block font-mono text-[9px] tracking-widest text-design-mute uppercase">{matchText('matchTime')}</span>
              )}
            </span>
          )}
        </span>
        {team('away')}
      </div>
      {!compact && (
        <div className="relative flex items-center gap-3 border-t border-design-line/60 px-4 py-2.5 font-mono text-[10px] text-design-mute">
          {prediction ? (
            <>
              <span className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-design-panel2" aria-hidden="true">
                <span style={{ width: `${prediction.homeWin}%`, background: match.home.color }} />
                <span className="bg-design-mute/50" style={{ width: `${prediction.draw}%` }} />
                <span style={{ width: `${prediction.awayWin}%`, background: match.away.color }} />
              </span>
              <span className="shrink-0 tabular-nums">{t('model')} · {[prediction.homeWin, prediction.draw, prediction.awayWin].map(Math.round).join(' · ')}%</span>
            </>
          ) : live ? <span className="flex items-center gap-1.5 font-bold text-design-live"><span className="size-1.5 rounded-full bg-design-live motion-safe:animate-pulse" aria-hidden="true" />
            {t('live')}{match.status === 'PAUSED' ? ' · HT' : match.minute != null ? ` · ${match.minute}'` : ''}
          </span> : match.hths != null && match.htas != null ? <span>HT {match.hths}–{match.htas}</span> : null}
          <span className="ml-auto flex items-center gap-1 font-bold tracking-wider uppercase group-hover:text-design-accent-text">{t('matchCentre')} <DesignArrow /></span>
        </div>
      )}
    </Link>
  )
}
