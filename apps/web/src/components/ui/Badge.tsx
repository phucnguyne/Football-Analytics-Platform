import type messages from '../../../messages/en.json'
import { useTranslations } from 'next-intl'
import { cn } from "@/lib/utils"

export function StatusBadge({ status, className }: { status: string, className?: string }) {
  const t = useTranslations('Status')
  const key = status as keyof typeof messages.Status
  const isLive = status === 'IN_PLAY' || status === 'PAUSED'
  return (
    <span className={cn(
      "shrink-0 rounded-sm px-2 py-1 font-mono text-[10px] font-bold tracking-wider uppercase",
      isLive ? "bg-live/12 text-live" : "bg-muted text-muted-foreground",
      className
    )}>
      {t.has(key) ? t(key) : status.replaceAll('_', ' ')}
    </span>
  )
}
