import Image from 'next/image'
import type { getClubBrand } from '@/lib/club-stadiums'
import type { ClubStadium } from '@/lib/stadium-image'
import { cn } from '@/lib/utils'

type Photo = ClubStadium & Partial<NonNullable<ReturnType<typeof getClubBrand>>['stadium']>

export function StadiumPhoto({ stadium, label, className }: { stadium: Photo; label: string; className?: string }) {
  return (
    <figure className={cn('mx-auto w-full min-w-0 overflow-hidden rounded-xl border bg-card', className)}>
      <div className="relative isolate aspect-video w-full overflow-hidden bg-muted sm:aspect-[21/9]">
        <Image src={stadium.image} alt={stadium.name} fill unoptimized sizes="(max-width: 768px) 100vw, 1200px"
          className="object-cover" style={{ objectPosition: stadium.position ?? 'center' }} />
      </div>
      <figcaption className="grid justify-items-center gap-2 px-4 py-4 text-center sm:px-6">
        <div className="min-w-0">
          <span className="block text-xs font-semibold text-muted-foreground">{label}</span>
          <span className="mt-1 block text-xl leading-tight font-bold wrap-break-word sm:text-2xl">{stadium.name}</span>
        </div>
        {stadium.credit && <div className="max-w-full text-xs text-muted-foreground wrap-break-word">
          <a href={stadium.credit.source} className="underline underline-offset-2">{stadium.credit.author}</a>
          {stadium.credit.license && <> · <a href={stadium.credit.license.url} className="underline underline-offset-2">{stadium.credit.license.name}</a></>}
          {stadium.archiveYear && <> · {stadium.archiveYear}</>}
        </div>}
      </figcaption>
    </figure>
  )
}
