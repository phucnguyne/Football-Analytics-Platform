'use client'

import Image from 'next/image'
import { useState } from 'react'
import { cn } from '@/lib/utils'

export function TeamCrest({ team, size, className }: {
  team: { crest?: string | null; shortName?: string; name: string }
  size: number
  className?: string
}) {
  const [failedCrest, setFailedCrest] = useState<string>()
  const name = team.shortName || team.name

  return (
    <span aria-hidden="true" className={cn('inline-grid shrink-0 place-items-center', className)}
      style={{ width: size, height: size }}>
      {team.crest && team.crest !== failedCrest ? (
        <Image src={team.crest} alt="" width={size} height={size} unoptimized
          className="size-full object-contain" onError={() => setFailedCrest(team.crest ?? undefined)} />
      ) : (
        <span className="grid size-full place-items-center rounded-full bg-muted font-bold text-muted-foreground"
          style={{ fontSize: Math.max(9, Math.round(size * 0.3)) }}>
          {Array.from(name).slice(0, 2).join('').toUpperCase()}
        </span>
      )}
    </span>
  )
}
