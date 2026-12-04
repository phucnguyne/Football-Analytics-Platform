import Link from 'next/link'
import { cn } from '@/lib/utils'

export function BrandLink({ fullName = false }: { fullName?: boolean }) {
  const size = fullName ? 40 : 32

  return (
    <Link href="/" className={cn(
      'inline-flex shrink-0 items-center gap-2 rounded-sm font-black tracking-tight italic focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring',
      fullName ? 'text-xl sm:text-2xl' : 'whitespace-nowrap text-lg',
    )}>
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className="shrink-0 text-action-foreground">
        <rect width="32" height="32" rx="7.5" className="fill-action" />
        <path d="m7 21 5-6 4 3 7-9" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="23" cy="9" r="1.9" fill="currentColor" />
      </svg>
      <span className={fullName ? undefined : 'site-brand-name'}>{fullName ? 'Football Analytics Pro' : <>FA <span className="text-primary">PRO</span></>}</span>
    </Link>
  )
}
