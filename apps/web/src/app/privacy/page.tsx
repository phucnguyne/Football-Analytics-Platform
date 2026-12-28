import { getTranslations } from 'next-intl/server'
import { accountEmail } from '@/lib/account/identity'
import { PageHeader } from '@/components/ui/PageHeader'
import { Container } from '@/components/ui/grid'

export default async function PrivacyPage() {
  const t = await getTranslations('Privacy')
  const support = accountEmail.safeParse(process.env.AUTH_MAIL_GMAIL_USER)

  return (
    <>
      <PageHeader title={t('title')} />
      <Container className="max-w-3xl space-y-6 py-8">
        <section className="space-y-2">
          <h2 className="text-lg font-bold">{t('accountTitle')}</h2>
          <p>{t('account')}</p>
        </section>
        <section className="space-y-2">
          <h2 className="text-lg font-bold">{t('retentionTitle')}</h2>
          <p>{t('retention')}</p>
        </section>
        <section className="space-y-2">
          <h2 className="text-lg font-bold">{t('deletionTitle')}</h2>
          <p>{t('deletion')}</p>
          <p>{t('backups')}</p>
          {support.success && <a href={`mailto:${support.data}`} className="inline-block text-primary underline">{t('support')}</a>}
        </section>
      </Container>
    </>
  )
}
