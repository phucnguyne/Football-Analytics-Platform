'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useFormatter, useTranslations } from 'next-intl'
import { ArrowLeft, ArrowRight, Search, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { MAX_STAR_BALANCE, starActions, type AdminComment, type AdminList, type AdminUser, type AdminUserAction } from '@/lib/admin'
import { cn } from '@/lib/utils'
import { adminRequest, AdminRequestError, useAdminQuery } from './admin-query'

type Action =
  | { type: 'account'; user: AdminUser; change: AdminUserAction }
  | { type: 'comment'; comment: AdminComment }

const cell = 'px-4 py-3'

export function AdminLists({ view, viewerId }: { view: 'users' | 'comments'; viewerId: string }) {
  const t = useTranslations('Admin')
  const common = useTranslations('Common')
  const format = useFormatter()
  const client = useQueryClient()
  const [input, setInput] = useState('')
  const [filters, setFilters] = useState({ q: '', role: '', page: 1 })
  const [action, setAction] = useState<Action | null>(null)
  const [notice, setNotice] = useState('')
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null)
  const params = new URLSearchParams({ view, q: filters.q, page: String(filters.page) })
  if (filters.role) params.set('role', filters.role)
  const query = useAdminQuery<AdminList<AdminUser | AdminComment>>(params)

  const mutation = useMutation({
    mutationFn: async (target: Action) => {
      if (target.type === 'account') {
        await adminRequest(`/api/admin/users/${encodeURIComponent(target.user.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(target.change),
        })
        return
      }
      const { id, matchId } = target.comment
      await adminRequest(`/api/matches/${matchId}/comments/${id}`, { method: 'DELETE' }).catch((error) => {
        if (!(error instanceof AdminRequestError) || error.status !== 404) throw error
      })
    },
    onSuccess: async (_, target) => {
      const message = target.type === 'comment' ? 'commentDeleted'
        : target.change.action === 'grant-stars' ? 'starsGranted'
        : target.change.action === 'revoke-stars' ? 'starsRevoked'
        : target.change.action === 'role' ? 'roleUpdated' : 'sessionsRevoked'
      setAction(null)
      setNotice(t(message))
      await client.invalidateQueries({ queryKey: ['admin'] })
      if (target.type === 'account' && 'amount' in target.change) {
        await Promise.all([
          client.invalidateQueries({ queryKey: ['dashboard', target.user.id] }),
          client.invalidateQueries({ queryKey: ['match-prediction', target.user.id] }),
          client.invalidateQueries({ queryKey: ['prediction-history', target.user.id] }),
        ])
      }
      if (target.type === 'comment') {
        await client.invalidateQueries({ queryKey: ['match-comments', target.comment.matchId] })
      }
    },
    onError: async (error) => {
      if (error instanceof AdminRequestError && [403, 404, 409].includes(error.status)) {
        await client.invalidateQueries({ queryKey: ['admin'] })
      }
    },
  })

  const open = (target: Action, button: HTMLButtonElement) => {
    mutation.reset()
    setNotice('')
    setAction(target)
    setTrigger(button)
  }
  const changePage = (step: number) => setFilters((value) => ({ ...value, page: value.page + step }))
  const date = (value: string) => format.dateTime(new Date(value), { dateStyle: 'medium', timeStyle: 'short' })
  const users = query.data?.rows.filter((entry): entry is AdminUser => 'email' in entry) ?? []
  const comments = query.data?.rows.filter((entry): entry is AdminComment => 'matchId' in entry) ?? []
  const dialogTitle = action?.type === 'comment' ? 'deleteComment'
    : action?.change.action === 'grant-stars' ? 'grantStars'
    : action?.change.action === 'revoke-stars' ? 'revokeStars'
    : action?.change.action === 'role' ? 'changeRole' : 'revokeSessions'
  const starChange = action?.type === 'account' && 'amount' in action.change
    ? { user: action.user, change: action.change } : null
  const currentStars = starChange && (users.find((user) => user.id === starChange.user.id)?.stars ?? starChange.user.stars)
  const maxAmount = currentStars === null ? 0 : starChange?.change.action === 'grant-stars'
    ? MAX_STAR_BALANCE - currentStars : currentStars
  const validStars = !starChange || (Number.isInteger(starChange.change.amount) && starChange.change.amount >= 1 && starChange.change.amount <= maxAmount)
  const actionError = mutation.error instanceof AdminRequestError && mutation.error.status === 409 ? starChange ? 'starsChanged' : 'accountChanged' : 'actionFailed'

  return (
    <section aria-labelledby="admin-list-title" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="admin-list-title" className="text-xl font-bold">{t(view)}</h2>
        <Button type="button" variant="outline" size="sm" disabled={query.isFetching} onClick={() => void query.refetch()}>{t('refresh')}</Button>
      </div>
      <form className="flex flex-wrap items-end gap-2 border bg-card p-3 sm:p-4" onSubmit={(event) => {
        event.preventDefault()
        setFilters((value) => ({ ...value, q: input.trim(), page: 1 }))
      }}>
        <label className="min-w-44 flex-1 space-y-1 text-sm font-medium">
          <span>{t('search')}</span>
          <Input value={input} id="admin-search" maxLength={100} placeholder={t(view === 'users' ? 'searchUsers' : 'searchComments')}
            onChange={(event) => setInput(event.target.value)} />
        </label>
        {view === 'users' && (
          <label className="flex flex-col gap-1 text-sm font-medium">
            <span>{t('role')}</span>
            <select value={filters.role} className="h-10 rounded-sm border bg-background px-3 focus-visible:outline-ring"
              onChange={(event) => setFilters((value) => ({ ...value, role: event.target.value, page: 1 }))}>
              <option value="">{t('allRoles')}</option>
              <option value="USER">USER</option>
              <option value="ADMIN">ADMIN</option>
            </select>
          </label>
        )}
        <Button type="submit"><Search className="mr-2 size-4" aria-hidden="true" />{t('search')}</Button>
      </form>
      {notice && <p role="status" className="text-sm font-medium text-primary">{notice}</p>}
      {query.isError || query.isPaused ? (
        <p role="alert" className="border bg-card p-4 text-sm text-destructive">{t('loadFailed')}</p>
      ) : query.isPending ? (
        <p role="status" className="border bg-card p-4 text-sm text-muted-foreground">{common('loading')}</p>
      ) : !query.data?.rows.length ? (
        <p className="border bg-card p-4 text-sm text-muted-foreground">{t(view === 'users' ? 'noUsers' : 'noComments')}</p>
      ) : view === 'users' ? (
        <div className="overflow-x-auto border bg-card">
          <table className="w-full min-w-[48rem] text-left text-sm">
            <caption className="sr-only">{t('users')}</caption>
            <thead className="bg-muted/50 text-muted-foreground">
              <tr>
                <th scope="col" className={cell}>{t('account')}</th>
                <th scope="col" className={cell}>{t('role')}</th>
                <th scope="col" className={cell}>{t('createdAt')}</th>
                <th scope="col" className={cell}>{t('activeSessions')}</th>
                <th scope="col" className={cell}>{t('stars')}</th>
                <th scope="col" className={cell}>{t('actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {users.map((user) => (
                <tr key={user.id}>
                  <th scope="row" className={cn(cell, 'font-normal')}>
                    <span className="block max-w-72 break-all font-semibold">{user.email}</span>
                    <span className="text-xs text-muted-foreground">{[user.username, t(user.verified ? 'verified' : 'unverified')].filter(Boolean).join(' · ')}</span>
                  </th>
                  <td className={cell}>
                    <span className={cn('rounded-sm border px-2 py-1 font-mono text-xs', user.role === 'ADMIN' && 'border-primary/30 bg-primary/10 text-primary')}>{user.role}</span>
                  </td>
                  <td className={cn(cell, 'text-xs text-muted-foreground')}><time dateTime={user.createdAt}>{date(user.createdAt)}</time></td>
                  <td className={cn(cell, 'tabular-nums')}>{format.number(user.activeSessions)}</td>
                  <td className={cn(cell, 'tabular-nums')}>{format.number(user.stars)} / {format.number(MAX_STAR_BALANCE)}</td>
                  <td className={cell}>
                    <div className="mb-2 flex flex-wrap gap-2">
                      {starActions.map((starAction) => (
                        <Button key={starAction} type="button" variant="outline" size="sm"
                          disabled={mutation.isPending || (starAction === 'grant-stars' ? user.stars >= MAX_STAR_BALANCE : user.stars === 0)}
                          onClick={(event) => open({ type: 'account', user, change: { action: starAction, amount: 1, requestId: crypto.randomUUID() } }, event.currentTarget)}>
                          {t(starAction === 'grant-stars' ? 'grantStars' : 'revokeStars')}
                        </Button>
                      ))}
                    </div>
                    {user.id === viewerId ? <span className="text-sm text-muted-foreground">{t('yourAccount')}</span> : (
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" variant="outline" size="sm" disabled={mutation.isPending}
                          onClick={(event) => open({
                            type: 'account', user, change: { action: 'role', role: user.role === 'ADMIN' ? 'USER' : 'ADMIN', expectedRole: user.role },
                          }, event.currentTarget)}>{t(user.role === 'ADMIN' ? 'removeAdmin' : 'grantAdmin')}</Button>
                        <Button type="button" variant="ghost" size="sm" disabled={mutation.isPending || !user.activeSessions}
                          onClick={(event) => open({ type: 'account', user, change: { action: 'revoke-sessions' } }, event.currentTarget)}>
                          {t('revokeSessions')}
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="divide-y border bg-card">
          {comments.map((comment) => (
            <li key={comment.id} className="space-y-2 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <Link href={`/matches/${comment.matchId}`} className="font-semibold hover:underline">
                    {t('fixture', { home: comment.home, away: comment.away })}
                  </Link>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {comment.author ?? t('unnamed')} · <time dateTime={comment.createdAt}>{date(comment.createdAt)}</time>
                  </p>
                </div>
                <Button type="button" variant="outline" size="sm" disabled={mutation.isPending}
                  onClick={(event) => open({ type: 'comment', comment }, event.currentTarget)}>
                  <Trash2 className="mr-2 size-4" aria-hidden="true" />{t('deleteComment')}
                </Button>
              </div>
              <p className="whitespace-pre-wrap break-words text-sm">{comment.body}</p>
            </li>
          ))}
        </ul>
      )}
      {(filters.page > 1 || query.data?.hasMore) && (
        <nav className="flex flex-wrap items-center justify-end gap-2" aria-label={t('pagination')}>
          <Button type="button" variant="outline" size="sm" disabled={filters.page === 1 || query.isFetching} onClick={() => changePage(-1)}>
            <ArrowLeft className="mr-1 size-4" aria-hidden="true" />{t('previous')}
          </Button>
          <span className="px-2 text-sm tabular-nums">{t('page', { page: filters.page })}</span>
          <Button type="button" variant="outline" size="sm" disabled={!query.data?.hasMore || query.isFetching || filters.page === 10_000} onClick={() => changePage(1)}>
            {t('next')}<ArrowRight className="ml-1 size-4" aria-hidden="true" />
          </Button>
        </nav>
      )}
      <Dialog open={action !== null} onOpenChange={(visible) => { if (!visible && !mutation.isPending) setAction(null) }}>
        <DialogContent onCloseAutoFocus={(event) => {
          event.preventDefault()
          if (trigger?.isConnected) trigger.focus()
          else document.getElementById('admin-search')?.focus()
        }}>
          <DialogTitle>{t(dialogTitle)}</DialogTitle>
          <DialogDescription>
            {action?.type === 'comment' ? t('confirmDelete') : starChange
              ? t(starChange.change.action === 'grant-stars' ? 'confirmGrantStars' : 'confirmRevokeStars', { email: starChange.user.email })
              : action?.change.action === 'role'
              ? t('confirmRole', { email: action.user.email, role: action.change.role })
              : action ? t('confirmRevoke', { email: action.user.email }) : null}
          </DialogDescription>
          {starChange && <label className="space-y-1 text-sm">
            <span>{t('starAmount', { max: format.number(Math.max(0, maxAmount)) })}</span>
            <Input type="number" min={1} max={maxAmount} step={1} value={starChange.change.amount || ''} disabled={mutation.isPending}
              onChange={(event) => {
                const amount = Number(event.target.value)
                setAction((current) => current?.type === 'account' && 'amount' in current.change
                  ? { ...current, change: { ...current.change, amount } } : current)
              }} />
          </label>}
          {mutation.isError && <p role="alert" className="text-sm text-destructive">{t(actionError)}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={mutation.isPending} onClick={() => setAction(null)}>{t('cancel')}</Button>
            <Button type="button" variant={action?.type === 'comment' || starChange?.change.action === 'revoke-stars' ? 'destructive' : 'default'} disabled={mutation.isPending || !action || !validStars}
              onClick={() => { if (action) mutation.mutate(action) }}>
              {mutation.isPending ? common('loading') : t('confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
