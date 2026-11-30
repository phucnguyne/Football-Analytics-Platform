import { Suspense } from 'react'
import { AccountForm } from '@/components/account/AccountForm'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { accountLinksEnabled } from '@/lib/account/config'

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton variant="login" />}>
      <AccountForm mode="reset-password" enabled={accountLinksEnabled('RESET')} />
    </Suspense>
  )
}
