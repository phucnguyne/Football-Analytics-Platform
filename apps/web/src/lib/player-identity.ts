import prisma from '@app/database/src/client'

export async function playerIdForPitchApiReference(reference: string) {
  if (!/^p_[A-Za-z0-9]+$/.test(reference)) return null
  const player = await prisma.player.findUnique({ where: { pitchApiId: reference }, select: { id: true } })
  if (player) return player.id
  const alias = await prisma.pitchApiPlayerAlias.findUnique({ where: { sourceId: reference }, select: { playerId: true } })
  return alias?.playerId ?? null
}
