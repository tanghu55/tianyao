import { Laptop, ShieldCheck, Network } from 'lucide-react'
const array = (n: number) => Array.from({ length: n }, (_, i) => i)
export function Circuit({ kind }: { kind: number }) {
  const Glyph = [Laptop, ShieldCheck, Network][kind]
  return (
    <div className={'circuit kind' + kind} aria-hidden="true">
      <svg viewBox="0 0 384 244">
        <defs>
          <pattern id="pinGrid" width="12" height="12" patternUnits="userSpaceOnUse">
            <circle r=".8" cx="6" cy="6" fill="#ffc69b44" />
          </pattern>
          <linearGradient id="chipEdge" x2=".65" y2="1">
            <stop stopColor="#70757e" />
            <stop offset=".3" stopColor="#36383d" />
            <stop offset=".58" stopColor="#202125" />
            <stop offset="1" stopColor="#484b4e" />
          </linearGradient>
          <linearGradient id="chipSurface" x2=".8" y2="1">
            <stop stopColor="#43464e" />
            <stop offset=".34" stopColor="#32343a" />
            <stop offset="1" stopColor="#141519" />
          </linearGradient>
          <pattern id="brushed" width="2" height="2" patternUnits="userSpaceOnUse">
            <path d="M0 0H2" stroke="#ffffff0b" />
          </pattern>
        </defs>
        <rect width="384" height="244" fill="url(#pinGrid)" />
        {[0, 1, 2, 3].map((i) => (
          <g key={i} transform={'rotate(' + 90 * i + ' 192 122)'}>
            {array(9).map((j) => {
              const x = 152 + j * 10,
                k = Math.abs(4 - j),
                y = 54 - k * 5,
                x2 = x + (j - 4) * 10
              const d = 'M' + x + ' 70V' + y + 'L' + x2 + ' ' + (y - 10 * k) + 'V' + (-25 - k * 13)
              return (
                <g key={j}>
                  <path d={d} stroke="#b087655e" strokeWidth=".9" fill="none" />
                  <rect x={x - 1.6} y="58" width="3.2" height="11" rx="1.3" fill="#937156" />
                  {j % 3 === kind && <path d={d} className="circuitRun" pathLength="100" style={{ animationDelay: -(i * 0.85 + j * 0.45) + 's' }} />}
                  {j % 3 !== 2 && <circle r="2.1" cx={x2} cy={y - 10 * k - 11} fill="#27211d" stroke="#af7f51aa" strokeWidth=".8" />}
                </g>
              )
            })}
          </g>
        ))}
        <rect x="133" y="63" width="118" height="118" rx="21" fill="#0e1012" stroke="#5e5955" />
        <rect x="139" y="69" width="106" height="106" rx="17" className="chipAura" fill="#150f09" />
        <rect x="142" y="72" width="100" height="100" rx="15" fill="url(#chipEdge)" />
        <rect x="144" y="74" width="96" height="96" rx="14" fill="url(#chipSurface)" />
        <rect x="144" y="74" width="96" height="96" rx="14" fill="url(#brushed)" />
        {[
          [154, 84],
          [230, 84],
          [154, 160],
          [230, 160]
        ].map(([cx, cy], i) => (
          <circle key={i} cx={cx} cy={cy} r="1.7" fill="#060709" stroke="#ffffff27" />
        ))}
        <Glyph key={kind} x="170" y="100" width="44" height="44" strokeWidth="1.4" className="chipIcon" />
      </svg>
    </div>
  )
}
