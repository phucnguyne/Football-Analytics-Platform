'use client'

import Image from 'next/image'
import { useState } from 'react'

export function CoachPhoto({ photo, name, size }: { photo?: string; name: string; size: number }) {
  const [failedPhoto, setFailedPhoto] = useState<string>()
  if (!photo || photo === failedPhoto) return null
  return <Image src={photo} alt={name} width={size} height={size} unoptimized
    className="shrink-0 rounded-full object-cover" onError={() => setFailedPhoto(photo)} />
}
