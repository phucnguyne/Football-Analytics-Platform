import type { SelectHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

export function DesignSelect({ label, className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  return (
    <label className={cn('relative block', className)}>
      <span className="pointer-events-none absolute top-1.5 left-3 font-mono text-[9px] font-bold tracking-widest text-design-mute uppercase">{label}</span>
      <select className="h-12 w-full cursor-pointer appearance-none border border-design-line bg-design-panel pt-3.5 pr-7 pl-3 text-sm font-semibold outline-none hover:border-design-accent/50 focus:border-design-accent"
        {...props}>
        {children}
      </select>
      <span aria-hidden="true" className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-design-mute">▾</span>
    </label>
  )
}
