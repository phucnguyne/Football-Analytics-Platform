'use client'

import dynamic from 'next/dynamic'
import { useFormatter, useTranslations } from 'next-intl'
import { DataSourceLabel } from '@/components/ui/DataSourceLabel'
import type { buildStatsBombPassingNetwork, buildStatsBombTeamTacticalMetrics } from '@/lib/statsbomb'

const PassingNetwork = dynamic(() => import('./PassingNetwork').then((module) => module.PassingNetwork))

export interface TacticalData {
  available: boolean
  teams: {
    id: number
    name: string
    crest: string | null
    formation: number | null
    lineup: { id: number; name: string; shirtNumber: number | null; position: string | null; isStarter: boolean }[]
    passingNetwork: ReturnType<typeof buildStatsBombPassingNetwork> | null
    metrics: ReturnType<typeof buildStatsBombTeamTacticalMetrics> | null
  }[]
}

export function TacticalInsights({ data }: { data: TacticalData }) {
  const t = useTranslations('Match')
  const format = useFormatter()

  return (
    <section className="space-y-5 rounded-2xl border bg-card p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-xl font-semibold">{t('tactics')}</h3>
        <DataSourceLabel kind="real" detail="StatsBomb Open Data" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {data.teams.map((team) => team.metrics && (
          <div key={team.id} className="rounded-xl border p-4">
            <h4 className="font-semibold">{team.name}</h4>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <div><dt>{t('passCount')}</dt><dd>{format.number(team.metrics.passes)}</dd></div>
              {team.metrics.ppda !== null && <div><dt>PPDA</dt><dd>{format.number(team.metrics.ppda)}</dd></div>}
            </dl>
          </div>
        ))}
      </div>
      {data.teams.map((team) => {
        if (!team.passingNetwork?.nodes.length) return null
        const { nodes, links } = team.passingNetwork
        const lineup = new Map(team.lineup.map((player) => [player.id, player]))
        return (
          <PassingNetwork
            key={team.id}
            teamName={team.name}
            teamCrest={team.crest ?? undefined}
            nodes={nodes.map((node) => ({
              ...node, shortName: node.name.split(' ').at(-1) ?? node.name,
              shirtNumber: lineup.get(node.id)?.shirtNumber ?? null,
              position: lineup.get(node.id)?.position ?? '—',
              x: node.x * 100 / 120, y: node.y * 100 / 80,
            }))}
            links={links}
          />
        )
      })}
    </section>
  )
}
