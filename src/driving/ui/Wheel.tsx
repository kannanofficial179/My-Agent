import { useEffect, useId, useRef } from 'react'
import { wheelAngle, type Scene } from '../scene'
import { LEATHER, STITCH, TRIM, WHEELS, type Look, type Shape } from '../studio/options'

type Dress = Pick<Look, 'wheel' | 'leather' | 'stitch' | 'metal' | 'hub' | 'spokes' | 'grip'>
/** The line down the middle of the rim. A tube is made of it by laying ever thinner, ever brighter strokes on top of each other. */
const RIM: Record<Shape, string> = {
  round: 'M200 33 A167 167 0 1 1 199.900 33Z', flat: 'M200 33 A167 167 0 0 1 313 323 Q299 340 276 340 H124 Q101 340 87 323 A167 167 0 0 1 200 33Z',
  soft: 'M200 42 C306 42 356 88 356 196 C356 304 310 346 200 346 C90 346 44 304 44 196 C44 88 94 42 200 42Z', yoke: 'M82 92 C56 128 44 176 48 224 C52 282 78 322 132 330 Q200 338 268 330 C322 322 348 282 352 224 C356 176 344 128 318 92',
}
/** Where hands hold it: the perforated part, left. The right one is its mirror image. */
const GRIP: Record<Shape, string> = { round: 'M51.100 124.100 A167 167 0 0 0 63.200 295.800', flat: 'M51.100 124.100 A167 167 0 0 0 63.200 295.800', soft: 'M47 140 C42 184 43 230 52 268', yoke: 'M60 128 C44 176 44 238 66 286' }
const HUB = { shield: 'M142 180 Q144 140 200 138 Q256 140 258 180 L254 226 Q246 268 200 272 Q154 268 146 226Z', wide: 'M128 188 Q128 150 200 148 Q272 150 272 188 L266 228 Q256 256 200 258 Q144 256 134 228Z', round: 'M200 142 A60 60 0 1 1 199.900 142Z' }

/**
 * The steering wheel, in the chosen design. Two layers: what turns (rim, spokes, hub) and what stays (the light falling on it, the shadow under it),
 * so the light doesn't spin with the wheel. The angle comes from the shared scene and is written straight to the page; every design turns the same way.
 */
export function Wheel({ scene, label, dress }: { scene?: Scene | null; label: string; dress: Dress }) {
  const turn = useRef<SVGGElement>(null), box = useRef<HTMLDivElement>(null), id = useId().replace(/\W/g, ''), u = (n: string) => `url(#${id}${n})`
  useEffect(() => scene?.on((s) => { const a = wheelAngle(s.steer); turn.current?.setAttribute('transform', `rotate(${a.toFixed(2)} 200 200)`); if (box.current) box.current.dataset.angle = a.toFixed(1) }), [scene])
  const d = WHEELS.find((w) => w.id === dress.wheel) ?? WHEELS[0], spokes = dress.spokes || d.spokes, hub = dress.hub || d.hub, w = d.rim * { thin: 0.82, normal: 1, thick: 1.18 }[dress.grip], [l0, l1, l2, l3] = LEATHER[dress.leather], metal = TRIM[dress.metal], stitch = STITCH[dress.stitch], round = d.shape === 'round'
  const twice = (n: React.ReactNode) => <>{n}<g transform="translate(400) scale(-1 1)">{n}</g></>
  const pad = <><rect x="70" y="183" width="54" height="35" rx="15" fill="#0a0c10" stroke="#4b5362" strokeWidth="1.200" /><path d="M97 187v27M74 200.500h46" stroke="#2b303a" strokeWidth="1.400" /><circle cx="97" cy="200.500" r="7.500" fill="#1d2129" stroke="#596270" strokeOpacity=".5" strokeWidth="1.200" /><path d="M81 197l-3.500 3.500 3.500 3.500M113 197l3.500 3.500-3.500 3.500" fill="none" stroke="#aeb8ca" strokeWidth="1.700" strokeLinecap="round" strokeLinejoin="round" /></>
  const wing = 'M146 176 C118 170 84 166 52 170 C46 188 45 212 51 232 C82 234 104 238 122 248 C134 256 142 262 150 258 L160 200Z'
  const arm = <><path d={wing} fill="#000" opacity=".55" transform="translate(0 7)" filter={u('b3')} /><path d={wing} fill={u('spoke')} /><path d="M54 174 C86 170 118 174 146 181" fill="none" stroke="#8993a6" strokeWidth="1.600" opacity=".75" /><path d="M53 229 C86 231 108 236 126 246 C136 253 143 256 150 254" fill="none" stroke={u('metal')} strokeWidth="4" strokeLinecap="round" />{pad}</>
  const lower = <><path d="M166 254 C168 292 162 322 150 350 Q200 368 250 350 C238 322 232 292 234 254Z" fill={u('spoke')} /><path d="M181 268 C183 298 180 322 174 344 Q200 350 226 344 C220 322 217 298 219 268 Q200 276 181 268Z" fill="#06070a" stroke={u('metal')} strokeWidth="2.600" /></>
  const bar = (at: number, holes: boolean) => <g key={at} transform={`rotate(${at} 200 200)`}><path d="M190 246 L187 352 H213 L210 246Z" fill="#000" opacity=".5" transform="translate(3 6)" filter={u('b3')} /><path d={holes ? 'M184 240 L177 356 H223 L216 240Z' : 'M190 240 L188 356 H212 L210 240Z'} fill={u('metal')} stroke="#0a0c10" strokeWidth="1.200" />{holes && [270, 296, 322].map((y, i) => <ellipse key={y} cx="200" cy={y} rx={7 + i * 1.500} ry="9" fill="#06070a" stroke="#2b303a" strokeWidth="1.500" />)}</g>
  return (
    <div ref={box} role="img" aria-label={label} data-testid="dash-wheel" data-design={d.id} className="dash-wheel">
      <svg viewBox="0 0 400 400" aria-hidden className="h-full w-full overflow-visible">
        <defs>
          <radialGradient id={`${id}halo`}><stop offset=".35" stopColor="var(--d-hue)" stopOpacity="0" /><stop offset=".6" stopColor="var(--d-hue)" stopOpacity=".16" /><stop offset=".74" stopColor="var(--d-hue)" stopOpacity=".34" /><stop offset=".86" stopColor="var(--d-hue)" stopOpacity=".1" /><stop offset="1" stopColor="var(--d-hue)" stopOpacity="0" /></radialGradient>
          <pattern id={`${id}holes`} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><circle cx="3.500" cy="3.500" r="1.250" fill="#000" opacity=".75" /><circle cx="3.500" cy="4.300" r="1.100" fill="none" stroke={l3} strokeWidth=".4" opacity=".6" /></pattern>
          <pattern id={`${id}weave`} width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(38)"><rect width="10" height="10" fill="#0b0d11" opacity=".55" /><rect width="5" height="5" fill="#7d889c" opacity=".34" /><rect x="5" y="5" width="5" height="5" fill="#7d889c" opacity=".34" /></pattern>
          <filter id={`${id}grain`} x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".55" numOctaves="2" seed="4" /><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .9 -.42" /></filter>
          <mask id={`${id}ring`}><path d={RIM[d.shape]} fill="none" stroke="#fff" strokeWidth={w} strokeLinecap="round" /></mask>
          <linearGradient id={`${id}spoke`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3d434f" /><stop offset=".25" stopColor="#23272f" /><stop offset="1" stopColor="#0c0e12" /></linearGradient>
          <linearGradient id={`${id}metal`} x1="0" y1="0" x2="0" y2="1">{metal.map((c, i) => <stop key={i} offset={[0, 0.35, 0.6, 1][i]} style={{ stopColor: c }} />)}</linearGradient>
          <radialGradient id={`${id}hub`} cx=".5" cy=".22" r=".95"><stop offset="0" stopColor="#484f5d" /><stop offset=".42" stopColor="#262a33" /><stop offset="1" stopColor="#0b0d11" /></radialGradient>
          <linearGradient id={`${id}top`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fff" stopOpacity=".62" /><stop offset=".28" stopColor="#dbe7ff" stopOpacity=".14" /><stop offset=".5" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#7da9ff" stopOpacity=".22" /></linearGradient>
          <linearGradient id={`${id}low`} x1="0" y1="0" x2="0" y2="1"><stop offset=".45" stopColor="#000" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".55" /></linearGradient>
          <filter id={`${id}b3`} x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3" /></filter><filter id={`${id}b10`} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="10" /></filter>
        </defs>
        <circle cx="200" cy="200" r="246" fill={u('halo')} />
        <g ref={turn}>
          <path d={RIM[d.shape]} transform="translate(0 14)" fill="none" stroke="#000" strokeWidth={w} opacity=".55" filter={u('b10')} strokeLinecap="round" />
          {spokes === 'wing' && <>{twice(arm)}{lower}</>}
          {spokes === 'two' && twice(<><path d="M150 178 C116 174 82 176 48 182 V222 C84 224 116 226 150 232Z" fill={u('spoke')} /><path d="M50 184 C84 178 116 177 148 181" fill="none" stroke={u('metal')} strokeWidth="2.600" />{pad}</>)}
          {spokes === 'three' && <>{twice(<><path d="M150 184 C116 180 84 180 48 184 L52 214 C88 214 122 220 152 232Z" fill={u('spoke')} /><path d="M50 215 C88 215 122 221 152 233" fill="none" stroke={u('metal')} strokeWidth="3.400" /><rect x="84" y="188" width="42" height="20" rx="10" fill="#0a0c10" stroke="#4b5362" /><path d="M95 198h8M99 194v8M109 198h9" stroke="#aeb8ca" strokeWidth="1.800" strokeLinecap="round" /></>)}<path d="M181 252 L176 352 H224 L219 252Z" fill={u('spoke')} /><path d="M181 256 L177 350M219 256 L223 350" stroke={u('metal')} strokeWidth="3.400" /></>}
          {spokes === 'four' && <>{twice(<><path d="M146 172 C116 168 82 166 50 168 L49 206 C84 206 118 210 150 216Z" fill={u('spoke')} />{<g transform="translate(-1 -14)">{pad}</g>}<path d="M146 236 C128 262 112 288 98 318 L132 340 C146 306 160 282 178 262Z" fill={u('spoke')} /><path d="M146 238 C128 264 112 290 99 318" fill="none" stroke={u('metal')} strokeWidth="3" /></>)}</>}
          {spokes === 'bars' && [0, 118, 242].map((a) => bar(a, false))}{spokes === 'slots' && [0, 112, 248].map((a) => bar(a, true))}
          {/* the rim */}
          <g fill="none" strokeLinecap="round" strokeLinejoin="round"><path d={RIM[d.shape]} stroke={l0} strokeWidth={w} /><path d={RIM[d.shape]} stroke={l1} strokeWidth={w * 0.86} /><path d={RIM[d.shape]} stroke={l2} strokeWidth={w * 0.52} filter={u('b3')} /><path d={RIM[d.shape]} stroke={l3} strokeWidth={w * 0.16} filter={u('b3')} opacity=".8" />
            {d.holes && dress.leather !== 'carbon' && twice(<><path d={GRIP[d.shape]} stroke={l0} strokeWidth={w * 1.1} strokeLinecap="butt" /><path d={GRIP[d.shape]} stroke={l1} strokeWidth={w * 0.92} strokeLinecap="butt" /><path d={GRIP[d.shape]} stroke={l2} strokeWidth={w * 0.44} strokeLinecap="butt" filter={u('b3')} /><path d={GRIP[d.shape]} stroke={u('holes')} strokeWidth={w * 0.92} strokeLinecap="butt" /></>)}
            {dress.leather === 'carbon' && <path d={RIM[d.shape]} stroke={u('weave')} strokeWidth={w * 0.94} />}</g>
          {dress.leather !== 'carbon' && <rect x="0" y="0" width="400" height="400" filter={u('grain')} mask={u('ring')} opacity=".18" />}
          {stitch && <g transform={`translate(200 200) scale(${1 - (w * 0.38) / 167}) translate(-200 -200)`}><path d={RIM[d.shape]} fill="none" stroke={stitch} strokeWidth="1.900" strokeDasharray="5.500 4" opacity=".75" /></g>}
          {/* the mark at twelve o'clock makes a small turn easy to see */}
          {d.mark && <path d={`M192 ${33 - w / 2} Q200 ${32.5 - w / 2} 208 ${33 - w / 2} L206.800 ${33 + w / 2} H193.200Z`} fill="var(--d-hue)" />}
          {/* the hub */}
          <path d={HUB[hub]} fill="#000" opacity=".6" transform="translate(0 8)" filter={u('b3')} /><path d={HUB[hub]} fill={u('hub')} stroke="#050608" strokeWidth="2" /><path d={HUB[hub]} fill="none" stroke="#a7b2c6" strokeWidth="1.500" opacity=".35" transform="translate(200 202) scale(.93) translate(-200 -202)" />
          <circle cx="200" cy="203" r="21" fill="#101318" stroke={u('metal')} strokeWidth="2.600" /><path d="M192.500 194v18M207.500 194v18M192.500 203h15" stroke="#d5dcea" strokeWidth="3" strokeLinecap="round" />
        </g>
        {/* the light, which stays where it is; only a round rim lies still under it */}
        {round && <g fill="none"><circle cx="200" cy="200" r="167" stroke={u('low')} strokeWidth={w} /><circle cx="200" cy="199" r="172" stroke={u('top')} strokeWidth={w * 0.2} filter={u('b3')} /><path d="M96 64 A170 170 0 0 1 250 38" stroke="#fff" strokeWidth={w * 0.11} strokeLinecap="round" opacity=".5" filter={u('b3')} /><circle cx="200" cy="200" r={167 + w / 2} stroke={u('top')} strokeWidth="1.200" /></g>}
      </svg>
    </div>
  )
}
