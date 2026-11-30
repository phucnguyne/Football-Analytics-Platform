import { accountPost } from '@/lib/account/routes'

export const runtime = 'nodejs'
export const POST = accountPost('forgot-password')
