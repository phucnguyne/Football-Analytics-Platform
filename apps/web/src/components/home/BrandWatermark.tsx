import type { CSSProperties } from 'react'

const layers = [6, 5, 4, 3, 2, 1, 0]

export function BrandWatermark() {
  return (
    <div data-motion-brand data-no-reveal aria-hidden="true"
      className="brand-watermark relative h-[clamp(10rem,24vw,22.5rem)] overflow-hidden select-none">
      <div className="brand-watermark-lines pointer-events-none absolute inset-0" />
      <div className="brand-watermark-light pointer-events-none absolute inset-0" />
      <svg width="0" height="0" className="absolute" focusable="false">
        <filter id="fa-brand-outline" x="-5%" y="-10%" width="110%" height="120%">
          <feMorphology in="SourceGraphic" operator="dilate" radius="2.2" result="outline" />
          <feComposite in="outline" in2="SourceAlpha" operator="out" />
        </filter>
        <linearGradient id="fa-brand-light-face" x2="0" y2="100%">
          <stop stopColor="var(--brand-face-light)" />
          <stop offset=".48" stopColor="var(--brand-face-mid)" />
          <stop offset="1" stopColor="var(--brand-face-shade)" />
        </linearGradient>
      </svg>
      <div className="brand-watermark-stage pointer-events-none absolute inset-0 grid place-items-center">
        {layers.map((layer) => (
          <svg key={layer} viewBox="0 0 1000 260" focusable="false"
            className="absolute w-[min(1100px,88%)] overflow-visible"
            style={{
              transform: `translateZ(${-layer * 7}px)`,
              '--brand-layer': layer,
              '--brand-outline-opacity': .42 - layer * .055,
            } as CSSProperties}>
            <text x="500" y="200" textAnchor="middle" fontSize="210" fontWeight="900"
              fontStyle="italic" letterSpacing="-10"
              className={layer === 0 ? 'brand-watermark-face' : layer === 6 ? 'brand-watermark-back' : 'brand-watermark-edge'}>
              FA PRO
            </text>
          </svg>
        ))}
      </div>
    </div>
  )
}
