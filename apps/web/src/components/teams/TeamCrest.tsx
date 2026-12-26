'use client'

import Image from 'next/image'
import { useState } from 'react'
import { cn } from '@/lib/utils'
import { sportsImageSource } from '@/lib/player-photo'

export function TeamCrest({ team, size, className }: {
  team: { crest?: string | null; shortName?: string; name: string }
  size: number
  className?: string
}) {
  const [failedCrest, setFailedCrest] = useState<string>()
  const name = team.shortName || team.name
  const crest = sportsImageSource(team.crest, ['crests.football-data.org', 'media.api-sports.io', 'upload.wikimedia.org'])

  return (
    <span aria-hidden="true" className={cn('inline-grid shrink-0 place-items-center', className)}
      style={{ width: size, height: size }}>
      {crest && crest !== failedCrest ? (
        <Image src={crest} alt="" width={size} height={size} unoptimized
          className="size-full object-contain" onError={() => setFailedCrest(crest)} />
      ) : (
        <span className="grid size-full place-items-center rounded-full bg-muted font-bold text-muted-foreground"
          style={{ fontSize: Math.max(9, Math.round(size * 0.3)) }}>
          {Array.from(name).slice(0, 2).join('').toUpperCase()}
        </span>
      )}
    </span>
  )
}
