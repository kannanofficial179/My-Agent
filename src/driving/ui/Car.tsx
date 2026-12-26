import { useId } from 'react'
import type { Body } from '../studio/catalogue'
import { tones, type Look } from '../studio/options'

/** The pearl white it comes in: nicer than plain tones of white. */
const WHITE = ['#ffffff', '#eef2f8', '#c9d1df', '#8b96ab', '#5b6579']
/** How the three bodies differ: how high the cabin stands on the shoulders, how wide it is, and whether there is a spoiler over the glass. */
const SHAPE = { saloon: [0.94, 1.1], hatch: [1.08, 1.13], suv: [1.26, 1.16] } as const

/** An original modern car seen from behind and slightly above, belonging to no maker: layered shapes, with the light coming from the sky ahead. */
export function Car({ night, body: car, look }: { night: boolean; body: Body; look: Pick<Look, 'colour' | 'roof' | 'tint' | 'trim' | 'rack' | 'lamps'> }) {
  const id = useId().replace(/\W/g, ''), u = (n: string) => `url(#${id}${n})`, [c0, c1, c2, c3, c4] = look.colour ? tones(look.colour) : WHITE, [r0, r1, , r3] = look.roof ? tones(look.roof) : look.colour ? tones(look.colour) : WHITE, [tall, wide] = SHAPE[car]
  const gl = { low: ['#1a2438', '#4a5d80', '#8ea3c8'], normal: ['#05070d', '#141b2c', '#46536f'], high: ['#020203', '#06080d', '#12161f'] }[look.tint], edge = look.trim === 'chrome' ? '#dfe6f2' : look.trim === 'body' ? c2 : '#05070c'
  const body = 'M44 276 C40 232 54 204 98 191 C160 172 236 166 320 166 C404 166 480 172 542 191 C586 204 600 232 596 276 C599 312 595 340 586 362 C566 384 470 394 320 394 C170 394 74 384 54 362 C45 340 41 312 44 276Z'
  const cabin = 'M116 198 C140 150 166 96 192 72 C206 60 250 52 320 52 C390 52 434 60 448 72 C474 96 500 150 524 198 C450 176 190 176 116 198Z', glass = 'M158 187 C174 146 192 108 210 90 C250 78 390 78 430 90 C448 108 466 146 482 187 C420 172 220 172 158 187Z'
  const twice = (n: React.ReactNode) => <>{n}<g transform="translate(640) scale(-1 1)">{n}</g></>
  return (
    <svg viewBox={look.rack === 'box' ? '0 -46 640 516' : '0 0 640 470'} aria-hidden className="block h-auto w-full overflow-visible">
      <defs>
        <linearGradient id={`${id}b`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={c0} /><stop offset=".16" stopColor={c1} /><stop offset=".3" stopColor={c2} /><stop offset=".42" stopColor={c1} /><stop offset=".64" stopColor={c2} /><stop offset=".86" stopColor={c3} /><stop offset="1" stopColor={c4} /></linearGradient>
        <linearGradient id={`${id}s`} x1="0" x2="1"><stop offset="0" stopColor="#0a0f1c" stopOpacity=".72" /><stop offset=".07" stopColor="#0a0f1c" stopOpacity=".34" /><stop offset=".2" stopColor="#0a0f1c" stopOpacity="0" /><stop offset=".8" stopColor="#0a0f1c" stopOpacity="0" /><stop offset=".93" stopColor="#0a0f1c" stopOpacity=".34" /><stop offset="1" stopColor="#0a0f1c" stopOpacity=".72" /></linearGradient>
        <linearGradient id={`${id}c`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={r0} /><stop offset=".22" stopColor={r1} /><stop offset="1" stopColor={r3} /></linearGradient>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={gl[0]} /><stop offset=".45" stopColor={gl[1]} /><stop offset="1" stopColor={gl[2]} /></linearGradient>
        <linearGradient id={`${id}l`} x1="0" x2="1"><stop offset="0" stopColor="#ff4436" /><stop offset=".12" stopColor="#ff2a20" /><stop offset=".5" stopColor="#b30f14" /><stop offset=".88" stopColor="#ff2a20" /><stop offset="1" stopColor="#ff4436" /></linearGradient>
        <linearGradient id={`${id}k`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#232833" /><stop offset=".5" stopColor="#0d1016" /><stop offset="1" stopColor="#040508" /></linearGradient>
        <linearGradient id={`${id}t`} x1="0" x2="1"><stop offset="0" stopColor="#020304" /><stop offset=".35" stopColor="#20242c" /><stop offset=".7" stopColor="#0e1014" /><stop offset="1" stopColor="#020203" /></linearGradient>
        <radialGradient id={`${id}h`}><stop offset="0" stopColor="#000" stopOpacity=".95" /><stop offset=".62" stopColor="#000" stopOpacity=".7" /><stop offset="1" stopColor="#000" stopOpacity="0" /></radialGradient>
        <radialGradient id={`${id}r`}><stop offset="0" stopColor="#ff2b20" stopOpacity=".55" /><stop offset="1" stopColor="#ff2b20" stopOpacity="0" /></radialGradient>
        <filter id={`${id}4`} x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="4" /></filter><filter id={`${id}12`} x="-30%" y="-150%" width="160%" height="400%"><feGaussianBlur stdDeviation="11" /></filter>
        <clipPath id={`${id}two`}><path d="M0 200H206L190 300H0ZM434 200H640V300H450Z" /></clipPath><clipPath id={`${id}cb`}><path d={body} /></clipPath><clipPath id={`${id}cg`}><path d={glass} /></clipPath>
      </defs>
      {/* on the ground: the shadow, and the tail lights' red on the road */}
      <ellipse cx="320" cy="428" rx="312" ry="30" fill={u('h')} /><ellipse cx="320" cy="446" rx="280" ry="24" fill={u('r')} opacity={night ? 0.7 : 0.4} />
      {/* the dark underneath, between the wheels */}
      <path d="M120 380 H520 L506 416 Q320 424 134 416Z" fill="#030407" />
      {/* tyres */}
      {twice(<><path d="M70 330 H150 V424 Q148 436 134 436 H86 Q72 436 70 424Z" fill={u('t')} /><path d="M84 340v94M97 340v95M110 340v96M123 340v95M136 340v94" stroke="#000" strokeWidth="3" opacity=".8" /><path d="M70 392h80M70 406h80M71 420h78" stroke="#000" strokeWidth="1.600" opacity=".55" /><path d="M74 424 Q76 434 88 435 H132 Q144 434 146 424" fill="none" stroke="#3a404b" strokeWidth="1.400" /></>)}
      {/* cabin */}
      <g transform={`translate(${320 - 320 * wide} ${190 - 190 * tall}) scale(${wide} ${tall})`}>
        <path d={cabin} fill={u('c')} /><path d="M200 68 C250 50 390 50 440 68 C390 59 250 59 200 68Z" fill="#fff" opacity=".7" filter={u('4')} />
        {twice(<path d="M116 198 C140 150 166 96 192 72 C182 100 160 146 146 192Z" fill="#0a0f1c" opacity=".42" />)}
        <path d={glass} fill={u('g')} stroke={edge} strokeWidth="4" />
        <g clipPath={u('cg')}>
          {/* seats and mirror through the glass, then the sky on it */}
          <path d="M214 190 Q216 138 238 136 Q260 138 262 190ZM378 190 Q380 138 402 136 Q424 138 426 190ZM296 190 Q298 148 320 147 Q342 148 344 190Z" fill="#04060b" opacity={look.tint === 'high' ? 0 : 0.62} /><rect x="300" y="93" width="40" height="8" rx="4" fill="#04060b" opacity=".7" />
          <path d="M150 190 L206 80 L290 74 Q236 124 222 190Z" fill="#cfe0ff" opacity=".13" /><path d="M352 190 Q372 118 392 76 L410 82 Q392 124 384 190Z" fill="#cfe0ff" opacity=".08" />
          <path d="M180 164 H460M185 152 H455M191 140 H449M197 128 H443M203 116 H437" stroke="#8ea2c8" strokeWidth=".8" opacity=".22" />
        </g>
        <rect x="290" y="80" width="60" height="4" rx="2" fill="#d42a24" opacity={night ? 0.95 : 0.7} />
        {look.rack !== 'none' && twice(<><path d="M186 74 L196 50 H212 L206 70Z" fill="#161a22" /><path d="M190 52 Q200 44 216 44" fill="none" stroke="#9aa5b8" strokeWidth="5" strokeLinecap="round" /></>)}
        {look.rack === 'box' && <><path d="M200 46 H440" stroke="#1b2029" strokeWidth="6" /><path d="M224 44 Q222 4 252 0 H388 Q418 4 416 44Z" fill="#171b23" stroke="#3b4454" strokeWidth="1.500" /><path d="M232 26 H408" stroke="#4a5568" strokeWidth="1.500" /><path d="M250 5 H390" stroke="#9aa8c0" strokeWidth="2" opacity=".5" /></>}
        {car !== 'saloon' && <path d="M186 76 C240 56 400 56 454 76 L440 94 C390 78 250 78 200 94Z" fill={u('c')} stroke="#0a0f1c" strokeOpacity=".5" strokeWidth="1.500" />}
      </g>
      {/* mirrors */}
      {twice(<><path d="M128 184 L96 178 Q78 172 76 158 Q78 148 100 150 Q120 154 132 172Z" fill={u('c')} /><path d="M82 160 Q84 153 100 155 Q114 158 124 171 L100 171 Q86 169 82 160Z" fill="#0b0f18" /></>)}
      {/* body */}
      <path d={body} fill={u('b')} />
      <g clipPath={u('cb')}>
        <path d="M98 191 C160 172 236 166 320 166 C404 166 480 172 542 191 C480 186 400 184 320 184 C240 184 160 186 98 191Z" fill="#fff" opacity=".85" filter={u('4')} />
        {/* the lip of the boot and the shade under it */}
        <path d="M92 212 C190 196 450 196 548 212 L552 226 C450 210 190 210 88 226Z" fill="#0a0f1c" opacity=".34" filter={u('4')} /><path d="M94 209 C190 193 450 193 546 209" fill="none" stroke="#fff" strokeWidth="2.400" opacity=".9" />
        {/* the shut line of the boot */}
        <path d="M150 208 C146 250 150 296 166 326 C220 336 420 336 474 326 C490 296 494 250 490 208" fill="none" stroke="#0a0f1c" strokeWidth="1.800" opacity=".45" />
        {/* the hollow the plate sits in, and the crease below it */}
        <path d="M206 276 C260 270 380 270 434 276 L420 326 C370 331 270 331 220 326Z" fill="#0a0f1c" opacity=".16" /><path d="M56 334 C160 350 480 350 584 334" fill="none" stroke="#fff" strokeWidth="2" opacity=".5" /><path d="M56 338 C160 354 480 354 584 338" fill="none" stroke="#0a0f1c" strokeWidth="3" opacity=".3" filter={u('4')} />
        <path d="M44 276 C160 296 480 296 596 276 L596 292 C480 312 160 312 44 292Z" fill="#fff" opacity=".22" filter={u('12')} />
        {/* lower part */}
        <path d="M60 348 C120 362 200 366 320 366 C440 366 520 362 580 348 L576 400 H64Z" fill={u('k')} />
        <path d="M214 372 H426 L414 394 H226Z" fill="#020304" /><path d="M248 373 L244 394M284 373 L282 394M320 373 V394M356 373 L358 394M392 373 L396 394" stroke="#3b424f" strokeWidth="4" /><path d="M214 372 H426" stroke="#69738a" strokeWidth="1.500" />
        <rect x="0" y="150" width="640" height="260" fill={u('s')} />
        {/* haunches: the wide shoulders over the wheels, a hard sky line across the flanks, and the dark ground mirrored low down */}
        {twice(<><path d="M44 262 C46 226 66 204 118 196 C176 190 196 206 176 224 C140 236 92 236 56 262Z" fill="#fff" opacity=".34" filter={u('4')} /><path d="M58 300 C64 280 92 272 150 276 C190 280 196 300 170 312 C130 326 80 330 60 324Z" fill="#0a0f1c" opacity=".2" filter={u('12')} /></>)}
        <path d="M44 312 C160 330 480 330 596 312 V350 H44Z" fill="#0a0f1c" opacity=".26" filter={u('12')} />
        <path d="M130 200 C230 188 410 188 510 200 C410 194 230 194 130 200Z" fill="#fff" />
        {twice(<path d="M52 250 C50 220 66 204 104 194 C78 212 70 236 72 262Z" fill="#fff" opacity=".28" filter={u('4')} />)}
      </g>
      {twice(<><rect x="96" y="364" width="58" height="7" rx="3.500" fill="#c02a26" /><path d="M98 366 H150" stroke="#ff8d84" strokeWidth="1.400" opacity=".8" /></>)}
      {look.trim === 'chrome' && <path d="M74 342 C200 357 440 357 566 342" fill="none" stroke="#eef3fb" strokeWidth="4.500" />}{look.trim === 'body' && <path d="M60 348 C120 362 200 366 320 366 C440 366 520 362 580 348 L576 372 C440 384 200 384 64 372Z" fill={c3} />}
      {/* the rear lights: glow, housing, light, and its bright thread */}
      <g clipPath={look.lamps === 'pair' ? u('two') : undefined}>
      <path d="M58 246 C180 226 460 226 582 246 L578 266 C460 246 180 246 62 266Z" fill="#ff2417" opacity={night ? 0.95 : 0.55} filter={u('12')} />
      <path opacity={look.lamps === 'thin' ? 0.45 : 1} d="M50 246 C100 234 210 226 320 226 C430 226 540 234 590 246 Q595 258 590 274 C574 274 540 268 500 260 C440 250 380 247 320 247 C260 247 200 250 140 260 C100 268 66 274 50 274 Q45 258 50 246Z" fill="#1a0507" stroke="#05070c" strokeWidth="1.500" />
      <path d="M56 250 C104 239 210 231 320 231 C430 231 536 239 584 250 Q587 259 584 268 C566 267 536 262 498 254 C440 245 380 242 320 242 C260 242 200 245 142 254 C104 262 74 267 56 268 Q53 259 56 250Z" fill={u('l')} opacity={look.lamps === 'thin' ? 0.28 : 1} />
      <path d="M62 252 C110 242 210 235 320 235 C430 235 530 242 578 252" fill="none" stroke="#ffd9d3" strokeWidth={night ? 3 : 2.200} strokeLinecap="round" /><path d="M64 262 C90 259 116 254 140 250M576 262 C550 259 524 254 500 250" fill="none" stroke="#ff9a8e" strokeWidth="1.800" strokeLinecap="round" opacity=".9" />
      </g>
      {/* plate */}
      <rect x="258" y="283" width="124" height="33" rx="5" fill="#e4e8f0" stroke="#6b768c" strokeWidth="1.600" /><rect x="262" y="287" width="116" height="25" rx="3" fill="none" stroke="#9aa5ba" strokeWidth="1" /><text x="320" y="306.500" textAnchor="middle" fontSize="17.500" fontWeight="700" letterSpacing="2.600" fill="#2a3346" fontFamily="inherit">HOBBAY</text>
      <ellipse cx="320" cy="280" rx="54" ry="3.500" fill="#fff" opacity={night ? 0.7 : 0.25} filter={u('4')} />
      {night && <><path d={body} fill="#050914" opacity=".34" /><path clipPath={look.lamps === 'pair' ? u('two') : undefined} d="M58 246 C180 226 460 226 582 246 L578 266 C460 246 180 246 62 266Z" fill="#ff2417" opacity=".34" filter={u('12')} /></>}
    </svg>
  )
}
