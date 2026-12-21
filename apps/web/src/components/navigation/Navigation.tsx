'use client'

import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { ChevronDown } from 'lucide-react'
import { useSession } from 'next-auth/react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'

const primaryLinks = [
  { href: '/', label: 'home' },
  { href: '/matches', label: 'matches' },
  { href: '/standings', label: 'standings' },
] as const
const liveLink = { href: '/live', label: 'live' } as const

const sections = [
  { label: 'browse', links: [liveLink] },
  { label: 'analysis', links: [
    { href: '/teams', label: 'teams' },
    { href: '/players', label: 'players' },
    { href: '/players/compare', label: 'compare' },
    { href: '/predictions', label: 'predictions' },
  ] },
  { label: 'personal', links: [{ href: '/dashboard', label: 'dashboard' }, { href: '/dashboard/predictions', label: 'predictionHistory' }] },
] as const

type MenuLink = (typeof sections)[number]['links'][number]
const menuLinks = sections.flatMap<MenuLink>(({ links }) => links)
const links = [...primaryLinks, ...menuLinks].reverse()
const tabClass = 'nav-tab focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-ring'

export function Navigation() {
  const t = useTranslations('Navigation')
  const pathname = usePathname()
  const { data: session } = useSession()
  const adminLink = session?.adminPath ? { href: session.adminPath, label: 'admin' as const } : undefined
  const visibleLinks = adminLink ? [adminLink, ...links] : links
  const current = visibleLinks.find(({ href }) => pathname === href || pathname.startsWith(`${href}/`))
  const menuActive = current?.label === 'admin' || menuLinks.some(({ href }) => href === current?.href)

  return (
    <nav aria-label={t('primary')} className="col-span-2 row-start-2 min-w-0 border-t md:col-span-1 md:col-start-2 md:row-start-1 md:flex md:items-center md:border-t-0">
      <ul className="flex items-center justify-between gap-0.5 overflow-x-auto [scrollbar-width:none] md:justify-start md:gap-1 md:overflow-visible">
        {[...primaryLinks, liveLink].map(({ href, label }) => (
          <li key={href} className={href === '/live' ? 'max-[360px]:hidden md:hidden' : undefined}>
            <Link href={href}
              aria-label={label === 'standings' ? t(label) : undefined}
              aria-current={current?.href === href ? (pathname === href ? 'page' : 'location') : undefined}
              data-active={current?.href === href ? '' : undefined}
              className={tabClass}>
              {label === 'standings' ? (
                <><span className="md:hidden">{t('standingsShort')}</span><span className="hidden md:inline">{t(label)}</span></>
              ) : t(label)}
            </Link>
          </li>
        ))}
        <li>
          <DropdownMenu.Root modal={false}>
            <DropdownMenu.Trigger className={tabClass} data-active={menuActive ? '' : undefined}>
              {t('more')}
              <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content align="end" sideOffset={7} collisionPadding={12}
                className="z-50 max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-56 overflow-y-auto border bg-card p-1.5 text-card-foreground shadow-xl md:grid md:w-105 md:grid-cols-3 md:divide-x md:p-0">
                {sections.map(({ label, links }, index) => (
                  <DropdownMenu.Group key={label} className="md:p-2">
                    {index > 0 && <DropdownMenu.Separator className="my-1 border-t md:hidden" />}
                    <DropdownMenu.Label className="broadcast-label px-3 pt-2 pb-1 text-primary">
                      {t(label)}
                    </DropdownMenu.Label>
                    {(label === 'personal' && adminLink ? [...links, adminLink] : links).map(({ href, label }) => (
                      <DropdownMenu.Item asChild key={href}>
                        <Link href={href} prefetch={label === 'admin' ? false : undefined}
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
