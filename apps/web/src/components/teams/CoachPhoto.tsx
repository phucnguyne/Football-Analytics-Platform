'use client'

import Image from 'next/image'
import { useState } from 'react'
import { playerPhotoSource } from '@/lib/player-photo'

export function CoachPhoto({ photo, name, size }: { photo?: string; name: string; size: number }) {
  const [failedPhoto, setFailedPhoto] = useState<string>()
  const src = playerPhotoSource(photo)
  if (!src || src === failedPhoto) return null
  return <Image src={src} alt={name} width={size} height={size} unoptimized
    className="shrink-0 rounded-full object-cover" onError={() => setFailedPhoto(src)} />
}
