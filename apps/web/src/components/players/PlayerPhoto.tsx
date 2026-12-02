'use client'

import Image from 'next/image'
import { useState } from 'react'
import { playerPhotoSource } from '@/lib/player-photo'

interface PlayerPhotoProps {
  playerId: number | string
  teamId?: number
  name: string
  photo?: string | null
  className: string
  fallback?: string
  loading?: 'eager' | 'lazy'
}

export function PlayerPhoto({
  playerId,
  teamId,
  name,
  photo,
  className,
  fallback,
  loading,
}: PlayerPhotoProps) {
  const teamQuery = teamId && Number.isSafeInteger(teamId) && teamId > 0 ? `?teamId=${teamId}` : ''
  const fallbackSrc = /^[1-9]\d*$/.test(String(playerId)) ? `/api/persons/${playerId}/photo${teamQuery}` : undefined
  const imageSrc = playerPhotoSource(photo) ?? fallbackSrc

  return (
    <div className={`relative flex items-center justify-center overflow-hidden bg-muted ${className}`}>
      <PhotoWithFallback
        key={JSON.stringify([playerId, imageSrc, fallbackSrc])}
        imageSrc={imageSrc}
        fallbackSrc={fallbackSrc}
        name={name}
        fallback={fallback}
        loading={loading}
      />
    </div>
  )
}

function PhotoWithFallback({ imageSrc, fallbackSrc, name, fallback, loading }: {
  imageSrc?: string
  fallbackSrc?: string
  name: string
  fallback?: string
  loading?: 'eager' | 'lazy'
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const [loadedSrc, setLoadedSrc] = useState<string>()
  const currentSrc = failedSrc === fallbackSrc ? undefined : failedSrc === imageSrc ? fallbackSrc : imageSrc
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => Array.from(part)[0])
    .join('')
    .toUpperCase()

  return (
    <>
      <span className="text-sm font-bold text-muted-foreground" aria-hidden={!!currentSrc}
        aria-label={currentSrc ? undefined : `${name} photo unavailable`}>
        {fallback || initials}
      </span>
      {currentSrc && (
        <Image
          key={currentSrc}
          src={currentSrc}
          alt={name}
          fill
          unoptimized
          loading={loading}
          className={loadedSrc === currentSrc ? 'object-cover' : 'object-cover opacity-0'}
          onLoad={() => setLoadedSrc(currentSrc)}
          onError={() => setFailedSrc(currentSrc)}
        />
      )}
    </>
  )
}
