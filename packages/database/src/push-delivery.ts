import type database from './client'
import { sendNotification } from 'web-push'

const pushMaxAgeMs = 10 * 60_000

export async function deliverMatchPush(prisma: Pick<typeof database, 'pushSubscription' | 'pushDelivery' | '$queryRaw'>) {
  const subject = process.env.VAPID_SUBJECT
  const publicKey = process.env.VAPID_PUBLIC_KEY
  const privateKey = process.env.VAPID_PRIVATE_KEY
  if (!subject || !publicKey || !privateKey) return { sent: 0, queue: null }

  const now = new Date()
  const fresh = new Date(now.getTime() - pushMaxAgeMs)
  const retainedSince = new Date(now.getTime() - 7 * 24 * 60 * 60_000)
  await prisma.pushSubscription.deleteMany({ where: { session: { expires: { lte: now } } } })
  await prisma.pushDelivery.deleteMany({ where: { createdAt: { lt: retainedSince } } })
  const rows = await prisma.pushDelivery.findMany({
    where: { sentAt: null, availableAt: { lte: now }, createdAt: { gte: fresh },
      subscription: { session: { expires: { gt: now } } } },
    include: { subscription: true },
    orderBy: { createdAt: 'asc' },
    take: 100,
  })

  const lease = new Date(now.getTime() + 120_000)
  let sent = 0

  for (let offset = 0; offset < rows.length; offset += 20) {
    await Promise.all(rows.slice(offset, offset + 20).map(async (row) => {
      const { subscriptionId, eventKey, subscription, matchId } = row
      const key = { subscriptionId, eventKey }
      const claimed = await prisma.pushDelivery.updateMany({
        where: { ...key, sentAt: null, availableAt: row.availableAt },
        data: { availableAt: lease, attempts: { increment: 1 } },
      })
      if (!claimed.count) return

      const goal = row.kind === 'GOAL'
      const title = subscription.locale === 'vi'
        ? goal ? 'Bàn thắng' : 'Kết quả chung cuộc'
        : goal ? 'Goal' : 'Full time'
      try {
        await sendNotification({
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth },
        }, JSON.stringify({
          title,
          body: `${row.homeTeam} ${row.homeScore}–${row.awayScore} ${row.awayTeam}`,
          matchId,
          subscriptionId,
          tag: eventKey,
        }), { TTL: 300, timeout: 5_000, vapidDetails: { subject, publicKey, privateKey } })
      } catch (error) {
        const status = (error as { statusCode?: number } | null)?.statusCode
        if (status === 404 || status === 410) {
          await prisma.pushSubscription.deleteMany({ where: { id: subscriptionId } })
        } else {
          const retryAfter = new Date(Date.now() + 60_000 * Math.min(2 ** row.attempts, 8))
          await prisma.pushDelivery.updateMany({ where: key, data: { availableAt: retryAfter } })
          console.warn('Match push delivery failed', { matchId, status })
        }
        return
      }

      await prisma.pushDelivery.updateMany({ where: key, data: { sentAt: new Date() } })
      sent++
    }))
  }

  const measuredAt = new Date()
  const cutoff = new Date(measuredAt.getTime() - pushMaxAgeMs)
  const [queue] = await prisma.$queryRaw<{ pending: number; retrying: number; expired: number }[]>`
    SELECT
      count(*) FILTER (WHERE d."createdAt" >= ${cutoff})::int AS pending,
      count(*) FILTER (WHERE d."createdAt" >= ${cutoff} AND d.attempts > 0)::int AS retrying,
      count(*) FILTER (WHERE d."createdAt" < ${cutoff})::int AS expired
    FROM push_deliveries d
    JOIN push_subscriptions p ON p.id = d."subscriptionId"
    JOIN sessions s ON s.id = p."sessionId"
    WHERE d."sentAt" IS NULL AND s.expires > ${measuredAt}
  `
  return { sent, queue }
}
