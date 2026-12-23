'use client'

import dynamic from 'next/dynamic'
import { useFormatter, useTranslations } from 'next-intl'
import { DataSourceLabel } from '@/components/ui/DataSourceLabel'
import type { buildStatsBombPassingNetwork, buildStatsBombTeamTacticalMetrics } from '@/lib/statsbomb'
import type { CoveragePassingNetwork, CoveragePlayerId, CoverageTacticalMetrics } from '@app/database/src/match-coverage'

const PassingNetwork = dynamic(() => import('./PassingNetwork').then((module) => module.PassingNetwork))

export interface TacticalData {
  available: boolean
  source: 'pitch-api' | 'statsbomb-open-data' | 'unavailable'
  season?: number | null
  teams: {
    id: number
    name: string
    crest: string | null
    formation: number | string | null
    lineup: { id: CoveragePlayerId; name: string; shirtNumber: number | null; position: string | null; isStarter: boolean }[]
    passingNetwork: (ReturnType<typeof buildStatsBombPassingNetwork> | CoveragePassingNetwork) | null
    metrics: (ReturnType<typeof buildStatsBombTeamTacticalMetrics> | CoverageTacticalMetrics) | null
  }[]
}

export function TacticalInsights({ data }: { data: TacticalData }) {
  const t = useTranslations('Match')
  const format = useFormatter()
  const pitch = data.source === 'pitch-api'

  return (
    <section id="match-tactics" className="scroll-mt-14 space-y-5 rounded-2xl border bg-card p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-xl font-semibold">{t('tactics')}</h3>
        <DataSourceLabel kind="real" detail={pitch ? 'PitchAPI' : 'StatsBomb Open Data'} />
        {data.season && <span className="text-xs text-muted-foreground">{data.season}/{String(data.season + 1).slice(-2)}</span>}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {data.teams.map((team) => team.metrics && (
          <div key={team.id} className="rounded-xl border p-4">
            <h4 className="font-semibold">{team.name}</h4>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <div><dt>{t('passCount')}</dt><dd>{format.number(team.metrics.passes)}</dd></div>
              {team.metrics.ppda !== null && <div><dt>PPDA</dt><dd>{format.number(team.metrics.ppda)}</dd></div>}
              {team.metrics.passCompletion !== null && <div><dt>{t('tacticalPassAccuracy')}</dt><dd>{format.number(team.metrics.passCompletion)}%</dd></div>}
              {'progressivePasses' in team.metrics && team.metrics.progressivePasses !== null && <div><dt>{t('tacticalProgressivePasses')}</dt><dd>{format.number(team.metrics.progressivePasses)}</dd></div>}
              {'fieldTilt' in team.metrics && team.metrics.fieldTilt !== null && <div><dt>{t('tacticalFieldTilt')}</dt><dd>{format.number(team.metrics.fieldTilt)}%</dd></div>}
              {'tackles' in team.metrics && team.metrics.tackles !== null && <div><dt>{t('tacticalTackles')}</dt><dd>{format.number(team.metrics.tackles)}</dd></div>}
              {'interceptions' in team.metrics && team.metrics.interceptions !== null && <div><dt>{t('tacticalInterceptions')}</dt><dd>{format.number(team.metrics.interceptions)}</dd></div>}
            </dl>
          </div>
        ))}
      </div>
      {data.teams.map((team) => {
        if (!team.passingNetwork?.nodes.length) return null
        const { nodes, links } = team.passingNetwork
        const lineup = new Map(team.lineup.map((player) => [player.id, player]))
        const until = 'untilSeconds' in team.passingNetwork ? Math.floor(team.passingNetwork.untilSeconds / 60) : undefined
        const positioned = nodes.flatMap(node => node.x === null || node.y === null ? [] : [{
          ...node, shortName: node.name.split(' ').at(-1) ?? node.name,
          shirtNumber: 'shirtNumber' in node ? node.shirtNumber : lineup.get(node.id)?.shirtNumber ?? null,
          position: lineup.get(node.id)?.position ?? '—',
          x: pitch ? node.x : node.x * 100 / 120, y: pitch ? node.y : node.y * 100 / 80,
        }])
        const positionedIds = new Set(positioned.map(node => node.id))
        const drawable = links.filter(link => positionedIds.has(link.source) && positionedIds.has(link.target))
        const unlocated = links.filter(link => !positionedIds.has(link.source) || !positionedIds.has(link.target))
        const names = new Map(nodes.map(node => [node.id, node.name]))
        return (
          <div key={team.id} className="space-y-3">
            <PassingNetwork teamName={team.name} teamCrest={team.crest ?? undefined}
              description={until !== undefined ? t('pitchPassingNetworkDescription', { minute: until }) : undefined}
              nodes={positioned} links={drawable} />
            {unlocated.length > 0 && <div className="rounded-xl border p-3 text-sm">
              <p className="text-xs text-muted-foreground">{t('passNetworkMissingPositions', { positioned: positioned.length, total: nodes.length })}</p>
              <ul className="mt-2 space-y-1">{unlocated.map(link => <li key={`${link.source}:${link.target}`} className="flex justify-between gap-2">
                <span>{names.get(link.source)} → {names.get(link.target)}</span><span className="tabular-nums">{link.count}</span>
              </li>)}</ul>
            </div>}
          </div>
        )
      })}
    </section>
  )
}
