'use client'

import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { ChevronDown } from 'lucide-react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'

const primaryLinks = [
  { href: '/', label: 'home' },
  { href: '/matches', label: 'matches' },
  { href: '/standings', label: 'standings' },
] as const

const sections = [
  { label: 'browse', links: [{ href: '/live', label: 'live' }] },
  { label: 'analysis', links: [
    { href: '/teams', label: 'teams' },
    { href: '/players', label: 'players' },
    { href: '/players/compare', label: 'compare' },
    { href: '/predictions', label: 'predictions' },
  ] },
  { label: 'personal', links: [{ href: '/dashboard', label: 'dashboard' }] },
] as const

type MenuLink = (typeof sections)[number]['links'][number]
const menuLinks = sections.flatMap<MenuLink>(({ links }) => links)
const links = [...primaryLinks, ...menuLinks].reverse()
const tabClass = 'inline-flex h-11 items-center gap-1 whitespace-nowrap border-b-2 border-transparent text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring max-[23rem]:text-xs md:h-16'

export function Navigation() {
  const t = useTranslations('Navigation')
  const pathname = usePathname()
  const current = links.find(({ href }) => pathname === href || pathname.startsWith(`${href}/`))
  const menuActive = menuLinks.some(({ href }) => href === current?.href)

  return (
    <nav aria-label={t('primary')} className="col-span-2 row-start-2 min-w-0 border-t md:col-span-1 md:col-start-2 md:row-start-1 md:border-t-0">
      <ul className="flex items-center justify-between gap-2 md:justify-start md:gap-5 lg:gap-6">
        {primaryLinks.map(({ href, label }) => (
          <li key={href}>
            <Link href={href}
              aria-current={current?.href === href ? (pathname === href ? 'page' : 'location') : undefined}
              className={cn(tabClass, current?.href === href && 'border-primary text-foreground')}>
              {t(label)}
            </Link>
          </li>
        ))}
        <li>
          <DropdownMenu.Root modal={false}>
            <DropdownMenu.Trigger className={cn(tabClass, menuActive && 'border-primary text-foreground')}>
              {t('more')}
              <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content align="end" sideOffset={7} collisionPadding={12}
                className="z-50 max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-54 overflow-y-auto rounded-lg border bg-card p-1.5 text-card-foreground shadow-lg">
                {sections.map(({ label, links }, index) => (
                  <DropdownMenu.Group key={label}>
                    {index > 0 && <DropdownMenu.Separator className="my-1 border-t" />}
                    <DropdownMenu.Label className="px-3 pt-2 pb-1 text-xs font-semibold text-muted-foreground">
                      {t(label)}
                    </DropdownMenu.Label>
                    {links.map(({ href, label }) => (
                      <DropdownMenu.Item asChild key={href}>
                        <Link href={href}
                          aria-current={current?.href === href ? (pathname === href ? 'page' : 'location') : undefined}
                          className={cn(
                            'flex min-h-10 items-center rounded-md px-3 py-2 text-sm outline-none data-highlighted:bg-muted',
                            current?.href === href && 'bg-primary/10 font-medium text-primary',
                          )}>
                          {t(label)}
                        </Link>
                      </DropdownMenu.Item>
                    ))}
                  </DropdownMenu.Group>
                ))}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </li>
      </ul>
    </nav>
  )
}
