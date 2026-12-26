import land from './land'
import type { ProxyNode } from '@shared/types'
import { Globe2 } from 'lucide-react'

// Schematic positions in the local Natural Earth projection. No address lookup.
const cities = [
  { match: /东京|東京|\b(?:Tokyo|NRT|HND|TYO)(?=\b|\d)/i, code: 'NRT', x: 544, y: 104, cx: 483, cy: 44 },
  { match: /香港|\b(?:Hong Kong|Hongkong|HKG|HK)(?=\b|\d)/i, code: 'HKG', x: 459, y: 140, cx: 466, cy: 108 },
  { match: /新加坡|狮城|\b(?:Singapore|SIN|SG)(?=\b|\d)/i, code: 'SIN', x: 424, y: 195, cx: 373, cy: 145 },
  { match: /法兰克福|法蘭克福|\b(?:Frankfurt|FRA)(?=\b|\d)/i, code: 'FRA', x: 108, y: 66, cx: 260, cy: -34 },
  { match: /首尔|首爾|\b(?:Seoul|ICN)(?=\b|\d)/i, code: 'ICN', x: 501, y: 97, cx: 456, cy: 64 },
  { match: /伦敦|倫敦|\b(?:London|LHR)(?=\b|\d)/i, code: 'LHR', x: 80, y: 55, cx: 212, cy: 4 },
  { match: /台北|臺北|\b(?:Taipei|TPE)(?=\b|\d)/i, code: 'TPE', x: 485, y: 132, cx: 478, cy: 104 }
]
export const cityOf = (name = '') => cities.find((c) => c.match.test(name))
export function DisplayName({ name }: { name: string }) {
  const parts = name.match(/^(.+?)\s+(\d{1,4})$/)
  return (
    <span className="ellipsis">
      {parts ? (
        <>
          {parts[1]} <span>{parts[2]}</span>
        </>
      ) : (
        name
      )}
    </span>
  )
}
export function CityIcon({ name }: { name: string }) {
  const id = cities.findIndex((c) => c.match.test(name))
  return id >= 0 && id < 4 ? <Skyline id={id} /> : <Globe2 size={24} strokeWidth={1.45} />
}
export function Atlas({
  nodes,
  focus,
  quiet,
  testing,
  onPick
}: {
  nodes: ProxyNode[]
  focus?: ProxyNode | null
  quiet: boolean
  testing: boolean
  onPick: (node: ProxyNode) => void
}) {
  const spot = cityOf(focus?.name)
  const points = cities.filter((c) => nodes.some((n) => cityOf(n.name) === c))
  const pick = (city: (typeof cities)[number]) => {
    const match = nodes.find((n) => cityOf(n.name) === city)
    if (match) onPick(match)
  }
  const { x, y } = spot || { x: 441, y: 108 }
  return (
    <svg className="atlas" viewBox="0 0 640 223" role="group" aria-label="节点线路图，根据节点名称绘制，本机位置仅为示意">
      <defs>
        <pattern id="geoGrid" patternUnits="userSpaceOnUse" width="5" height="5">
          <circle r="1.28" cx="2.5" cy="2.5" fill="#fff" />
        </pattern>
        <pattern id="netGrid" patternUnits="userSpaceOnUse" width="40" height="40">
          <path d="M0 40V0H40" fill="none" stroke="#ffcf9221" strokeWidth=".75" />
        </pattern>
        <mask id="geoMask">
          <path d={land} fill="url(#geoGrid)" fillRule="evenodd" />
        </mask>
        <radialGradient id="geoLit">
          <stop stopColor="#ff904d" stopOpacity=".33" />
          <stop offset="1" stopColor="#ff6422" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="geoDot">
          <stop stopColor="#ffa664" />
          <stop offset=".45" stopColor="#c16b45" />
          <stop offset="1" stopColor="#995d45" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="640" height="223" fill="url(#netGrid)" />
      <g mask="url(#geoMask)">
        <rect width="640" height="223" fill="#706e70" opacity=".72" />

        <circle cx={x} cy={y} r="124" fill="url(#geoDot)" />
      </g>
      <circle cx={x} cy={y} r="82" fill="url(#geoLit)" />
      {points.map((c) => {
        const d = 'M441 108 Q' + [c.cx, c.cy, c.x, c.y].join(' ')
        const bright = testing || spot === c
        return (
          <g key={c.code}>
            <path
              d={d}
              fill="none"
              stroke={bright ? '#ff9049' : '#bfbfc5'}
              strokeWidth={bright ? 1.45 : 0.95}
              opacity={bright ? 0.9 : 0.48}
              strokeDasharray={bright ? 'none' : '3 4'}
            />
            {bright && !quiet && (
              <circle fill="#fff3d4" r="2.65" style={{ filter: 'drop-shadow(0 0 5px #ff7121)' }}>
                <animateMotion path={d} dur={c.x < 200 ? '2.8s' : '1.8s'} repeatCount="indefinite" />
              </circle>
            )}
          </g>
        )
      })}
      {points.map((c) => (
        <g
          key={c.code}
          transform={'translate(' + c.x + ' ' + c.y + ')'}
          className={spot === c ? 'pin active' : 'pin'}
          role="button"
          tabIndex={0}
          aria-label={'定位到 ' + c.code + ' 节点'}
          onClick={() => pick(c)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              pick(c)
            }
          }}
        >
          <circle r="12" fill="transparent" />
          <circle r="10" fill="currentColor" opacity=".18" />
          <circle r="4.1" fill="currentColor" stroke="#241812" strokeWidth="1.6" />
          {(spot === c || !points.some((other) => other !== c && Math.abs(other.x - c.x) < 50 && Math.abs(other.y - c.y) < 14)) && (
            <text x={c.x < 200 ? -12 : 12} y="4" textAnchor={c.x < 200 ? 'end' : 'start'}>
              {c.code}
            </text>
          )}
        </g>
      ))}
      <g transform="translate(441 108)">
        <circle r="9" fill="#ffffff22" />
        <circle r="4.4" stroke="#131415" strokeWidth="1.7" fill="#fff" />
        <text className="origin" textAnchor="end" x="-12" y="4">
          本机
        </text>
      </g>
    </svg>
  )
}
function Skyline({ id }: { id: number }) {
  const paths = [
    'M5 36h38M14 36Q21 25 22 11h4q1 14 8 25M24 3v8M20 16h8v3h-8zM17 27h14v2H17zM18 36q6-10 12 0M20 21l8 5m0-5-8 5M9 34v-9h4v4M36 32V20h4v12',
    'M4 35h40M6 32V20h5v12m3 0V13l5-5 6 7v17m-11-17 11 17m-11 0 11-17M19 8V4m4 9V6m5 26V20h4v12m3 0V12l2-3 3 3v20M8 39h8m4 0h13m3 0h4',
    'M4 36h40M5 11q18 4 38-2l-3 6q-16 4-31 1Z M11 17 8 33h6l1-16m7 1-1 15h6l-1-15m7-1 1 16h6l-3-17M15 11V8h6v3m3 1V6h7v5M11 40h26',
    'M4 36h40M7 33V21h5v12m3 0V12l3-3h4v24m-4-23V5m0 10v14m7 4V19h4v14m3 0V10l3-4 4 4v23m-4-23v19M10 40h12m3 0h14'
  ]
  return (
    <svg
      viewBox="0 0 48 44"
      className="skyline"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[id]} />
    </svg>
  )
}
