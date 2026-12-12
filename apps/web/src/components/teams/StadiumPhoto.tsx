import Image from 'next/image'
import type { getClubBrand } from '@/lib/club-stadiums'
import type { ClubStadium } from '@/lib/stadium-image'
import { cn } from '@/lib/utils'

type Photo = ClubStadium & Partial<NonNullable<ReturnType<typeof getClubBrand>>['stadium']>

export function StadiumPhoto({ stadium, label, className }: { stadium: Photo; label: string; className?: string }) {
  return (
    <figure className={cn('overflow-hidden rounded-xl border bg-card', className)}>
      <div className="relative aspect-[16/8] max-h-80 bg-muted sm:aspect-[21/8]">
        <Image src={stadium.image} alt={stadium.name} fill unoptimized sizes="(max-width: 768px) 100vw, 1200px"
          className="object-cover" style={{ objectPosition: stadium.position ?? 'center 55%' }} />
      </div>
      <figcaption className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2 px-4 py-3 sm:px-5">
        <div>
          <span className="block text-xs font-semibold text-muted-foreground">{label}</span>
          <span className="block text-lg font-bold">{stadium.name}</span>
        </div>
        {stadium.credit && <div className="text-xs text-muted-foreground">
          <a href={stadium.credit.source} className="underline underline-offset-2">{stadium.credit.author}</a>
          {stadium.credit.license && <> · <a href={stadium.credit.license.url} className="underline underline-offset-2">{stadium.credit.license.name}</a></>}
          {stadium.archiveYear && <> · {stadium.archiveYear}</>}
        </div>}
      </figcaption>
    </figure>
  )
}
