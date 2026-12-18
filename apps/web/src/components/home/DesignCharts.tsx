import { cn as cx } from '@/lib/utils'

export function StatBar({ label, h, a, unit = '', hc, ac }: { label: string; h: number; a: number; unit?: string; hc: string; ac: string }) {
  const tot = h + a || 1
  const lead = h > a ? 'h' : a > h ? 'a' : null
  return (
    <div className="py-2.5">
      <div className="mb-1.5 flex items-baseline justify-between font-mono text-sm tabular-nums">
        <span className={cx('font-bold', lead === 'h' ? 'text-design-fg' : 'text-design-mute')}>{h}{unit}</span>
        <span className="font-sans text-xs font-semibold tracking-wider text-design-mute uppercase">{label}</span>
        <span className={cx('font-bold', lead === 'a' ? 'text-design-fg' : 'text-design-mute')}>{a}{unit}</span>
      </div>
      <div className="flex h-1.5 gap-1" aria-hidden>
        <div className="flex flex-1 justify-end bg-design-panel2"><div style={{ width: `${(h / tot) * 100}%`, background: hc }} /></div>
        <div className="flex-1 bg-design-panel2"><div className="h-full" style={{ width: `${(a / tot) * 100}%`, background: ac }} /></div>
      </div>
    </div>
  )
}

export function Radar({ series, size = 280, labels }: { series: { name: string; color: string; data: number[]; dashed?: boolean }[]; size?: number; labels: string[] }) {
  const n = labels.length
  const c = size / 2
  const R = size / 2 - 42
  const pt = (i: number, v: number) => {
    const a = (Math.PI * 2 * i) / n - Math.PI / 2
    return [c + Math.cos(a) * R * (v / 100), c + Math.sin(a) * R * (v / 100)]
  }
  const labelFontSize = 10
  const axisLabels = labels.map((label, i) => {
    const [x, y] = pt(i, 100)
    const [textX, textY] = pt(i, 122)
    return { label, x, y, textX, textY }
  })
  // Allow room for the centered monospace labels on both sides of the plot.
  const halfWidth = Math.ceil(Math.max(c, ...axisLabels.map(({ label, textX }) =>
    Math.abs(textX - c) + label.toUpperCase().normalize().length * labelFontSize * 0.35 + 6,
  )))
  return (
    <svg viewBox={`${c - halfWidth} 0 ${2 * halfWidth} ${size}`} className="mx-auto w-full max-w-[340px]" role="img" aria-label={`Radar: ${series.map((s) => `${s.name} ${labels.map((l, i) => `${l} ${s.data[i]}`).join(', ')}`).join('; ')}`}>
      {[25, 50, 75, 100].map((v) => <polygon key={v} points={labels.map((_, i) => pt(i, v).join(',')).join(' ')} fill="none" stroke="var(--line)" />)}
      {axisLabels.map(({ label, x, y, textX, textY }) => (
        <g key={label}>
          <line x1={c} y1={c} x2={x} y2={y} stroke="var(--line)" />
          <text x={textX} y={textY} fontSize={labelFontSize} textAnchor="middle" dominantBaseline="middle" className="fill-[var(--mute)] font-mono font-bold uppercase">{label}</text>
        </g>
      ))}
      {series.map((s) => (
        <polygon key={s.name} points={s.data.map((v, i) => pt(i, v).join(',')).join(' ')} fill={s.dashed ? 'none' : s.color} fillOpacity=".18" stroke={s.color} strokeWidth="2" strokeDasharray={s.dashed ? '4 3' : undefined} />
      ))}
      {series.filter((s) => !s.dashed).map((s) => s.data.map((v, i) => {
        const [x, y] = pt(i, v)
        return <circle key={s.name + i} cx={x} cy={y} r="2.5" fill={s.color} />
      }))}
    </svg>
  )
}
