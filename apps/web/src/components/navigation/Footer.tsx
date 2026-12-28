import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { accountEmail } from '@/lib/account/identity'
import { BrandLink } from './BrandLink'
import { Container } from '@/components/ui/grid'

const categories = [
  { label: 'browse', links: [['matches', '/matches'], ['live', '/live'], ['standings', '/standings'], ['teams', '/teams']] },
  { label: 'analysis', links: [['players', '/players'], ['compare', '/players/compare'], ['predictions', '/predictions']] },
  { label: 'personal', links: [['dashboard', '/dashboard'], ['apiDocs', '/api/docs'], ['privacy', '/privacy']] },
] as const

export function Footer() {
  const t = useTranslations('Navigation')
  const common = useTranslations('Common')
  const support = accountEmail.safeParse(process.env.AUTH_MAIL_GMAIL_USER)

  return (
    <footer className="border-t bg-card/65">
      <Container size="2xl" className="grid grid-cols-2 gap-x-5 gap-y-8 py-9 md:grid-cols-[1.45fr_1fr_1fr_1fr]">
        <div className="col-span-2 md:col-span-1">
          <BrandLink />
          <p className="mt-3 text-sm text-muted-foreground">Football Analytics Pro</p>
          {support.success && (
            <a className="mt-2 inline-block text-sm text-muted-foreground hover:text-primary hover:underline"
              href={`mailto:${support.data}`}>{t('support')}</a>
          )}
        </div>
        {categories.map(({ label, links }) => (
          <div key={label}>
            <p className="broadcast-label mb-3 text-muted-foreground">{t(label)}</p>
            <ul className="space-y-2.5 text-sm">
              {links.map(([key, href]) => (
                <li key={href}>
                  {href === '/api/docs' ? (
                    <a className="hover:text-primary hover:underline" href={href}>{t(key)}</a>
                  ) : <Link className="hover:text-primary hover:underline" href={href}>{t(key)}</Link>}
                </li>
              ))}
              {label === 'personal' && <li><Link className="hover:text-primary hover:underline" href="/login">{common('signIn')}</Link></li>}
            </ul>
          </div>
        ))}
      </Container>
    </footer>
  )
}
