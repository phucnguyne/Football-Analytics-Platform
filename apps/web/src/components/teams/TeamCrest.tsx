'use client'

import Image from 'next/image'
import { Shield } from 'lucide-react'
import { useState } from 'react'
import { cn } from '@/lib/utils'
import { sportsImageSource } from '@/lib/player-photo'
import { getClubBrand } from '@/lib/club-stadiums'

export function TeamCrest({ team, size, className, initials = true }: {
  team: { id?: string | number; crest?: string | null; shortName?: string; name: string }
  size: number
  className?: string
  initials?: boolean
}) {
  const [failedCrests, setFailedCrests] = useState<string[]>([])
  const name = team.shortName || team.name
  const supplied = sportsImageSource(team.crest, ['crests.football-data.org', 'media.api-sports.io', 'upload.wikimedia.org', 'thumb.wikimedia.org'])
  const brand = initials ? undefined : getClubBrand(team.id?.toString(), team.name)
  const known = brand ? `https://crests.football-data.org/${brand.id}.png` : undefined
  const crest = [supplied, known].find((source) => source && !failedCrests.includes(source))

  return (
    <span aria-hidden="true" className={cn('inline-grid shrink-0 place-items-center', className)}
      style={{ width: size, height: size }}>
      {crest ? (
        <Image src={crest} alt="" width={size} height={size} unoptimized
          className="size-full object-contain" onError={() => setFailedCrests((failed) => [...failed, crest])} />
      ) : !initials ? <Shield className="size-3/4 text-muted-foreground/60" /> : (
        <span className="grid size-full place-items-center rounded-full bg-muted font-bold text-muted-foreground"
          style={{ fontSize: Math.max(9, Math.round(size * 0.3)) }}>
          {Array.from(name).slice(0, 2).join('').toUpperCase()}
        </span>
      )}
    </span>
  )
}
