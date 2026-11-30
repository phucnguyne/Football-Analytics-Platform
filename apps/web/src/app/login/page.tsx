import { LoginFormPage } from '@/components/account/LoginForm'
import { accountLinksEnabled } from '@/lib/account/config'

export default function LoginPage() {
  return <LoginFormPage registration={accountLinksEnabled('REGISTER')}
    recovery={accountLinksEnabled('RESET')} legacy={accountLinksEnabled('LEGACY_VERIFY')} />
}
