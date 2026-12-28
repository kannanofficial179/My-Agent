/**
 * Draws the energy. One small WebGL context serves every orb on the page: each is drawn
 * in turn and copied to its own 2D canvas. Nothing runs while the manager is idle or the tab is hidden.
 */
import { advance, atRest, fxSettings, LOBES, loading, lobesAt, motion, useAnimation, type Intensity, type Motion } from './manager'

const FRAG = `
#define LOBES ${LOBES}
precision highp float;
uniform vec2 uRes; uniform float uT, uMorph, uEnergy, uFlow, uPart, uOrder, uDark, uPulse, uKick;
uniform vec3 uTint; uniform vec3 uL[LOBES];

float h1(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h1(i), h1(i + vec2(1., 0.)), f.x), mix(h1(i + vec2(0., 1.)), h1(i + 1.), f.x), f.y);
}
float smin(float a, float b, float k) { float h = clamp(.5 + .5 * (b - a) / k, 0., 1.); return mix(b, a, h) - k * h * (1. - h); }

vec3 deep, mid, neon;
/* Only the fluid body and its light are drawn; everything around it stays empty. 1 = the edge of the orb's box. */
vec4 orb(vec2 p) {
  float up = uMorph * uMorph * (3. - 2. * uMorph), px = 3.4 / uRes.x, r = length(p);
  vec2 s = p / max(up * (1. + .12 * sin(uMorph * 3.1416)) * (1. + .06 * uKick) * 1.42, 1e-3);

  /* the body: overlapping lobes that melt into each other */
  float d = length(s) - .2;
  for (int i = 0; i < LOBES; i++) d = smin(d, length(s - uL[i].xy) - uL[i].z, .16);
  d += .10 * (noise(s * 2.4 + uT * .9) - .5) * (1. - .7 * uOrder);

  /* outside: soft light, streams that curl past while it searches, a few sparks, the finishing ring */
  float o_ = max(d, 0.), light = exp(-o_ * 6.5) * (.22 + .25 * uEnergy + .5 * uKick);
  vec2 dir = p / max(r, 1e-3);
  float curl = r * 1.6 - uT * .9;
  vec2 sw = vec2(dir.x * cos(curl) - dir.y * sin(curl), dir.x * sin(curl) + dir.y * cos(curl));
  light += smoothstep(.55, .85, noise(sw * 2.4 + vec2(0., r * 1.4 - uT))) * exp(-abs(r - .98) * 5.) * uFlow * .8;
  for (int i = 0; i < 4; i++) {
    float k = float(i), a = k * 2.399 + uT * (.5 + .13 * k) + .5 * sin(uT * .8 + k), rr = 1.08 + .15 * sin(uT * .9 + k * 1.7);
    light += uPart * .6 * exp(-pow(length(p - vec2(cos(a), sin(a)) * rr) / .06, 2.));
  }
  light *= up;
  if (uPulse > 0.) light += (1. - uPulse) * .9 * exp(-pow((r - (.55 + 1.0 * uPulse)) / (.06 + .12 * uPulse), 2.));
  light = clamp(light * smoothstep(1.68, 1.25, r), 0., 1.);
  vec4 o = vec4(neon * light, light * .85);

  /* inside: a rounded, translucent body. Deep colour in the middle, bright along the edge, lit from the upper left. */
  float inside = smoothstep(px, -px, d) * smoothstep(0., .15, uMorph);
  if (inside > 0.) {
    float z = smoothstep(0., -.34, d), rim = exp(-pow((d + .03) / max(.075, px * 1.3), 2.));
    float flow = noise(s * 2.2 + vec2(uT * .35, -uT * .5) + 1.5 * noise(s * 1.7 - uT * .25));
    /* everything is mixed between shades of the one colour, never added up, so the hue cannot drift */
    vec3 c = mix(mid, deep, z * uDark * .8);
    c = mix(c, uTint, clamp((flow - .3) * 1.3, 0., .75) * z);                   /* slow currents of light within */
    c = mix(c, neon, uOrder * .5 * z * pow(.5 + .5 * sin(length(s) * 16. - uT * 5.), 4.));
    c = mix(c, neon, clamp(rim * (.6 + .3 * uEnergy) + .35 * uKick, 0., 1.));
    c = mix(c, neon, .7 * step(1e-4, uPulse) * sin(3.1416 * min(uPulse * 1.6, 1.)));  /* completion swell */
    c = mix(c, vec3(1.), .5 * exp(-pow(length((s - vec2(-.22, .26)) * vec2(1., 1.25)) / .13, 2.)) * smoothstep(0., -.12, d));   /* one soft glint, upper left */
    o = mix(o, vec4(min(c, vec3(1.)), 1.), inside * .97);
  }
  return o;
}

void main() {
  neon = mix(uTint, vec3(1.), .12); mid = uTint * .78; deep = uTint * uTint * .5 + uTint * .24;
  vec2 uv = gl_FragCoord.xy / uRes - .5;
  gl_FragColor = orb(uv * 3.4);
}`
const VERT = 'attribute vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }'
const UNIFORMS = ['uRes', 'uT', 'uMorph', 'uEnergy', 'uFlow', 'uPart', 'uOrder', 'uDark', 'uPulse', 'uKick', 'uTint', 'uL'] as const

interface Gpu { canvas: HTMLCanvasElement; gl: WebGLRenderingContext; u: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null> }
let gpu: Gpu | null = null
let broken = false

function boot(): Gpu | null {
  if (gpu || broken || typeof document === 'undefined') return gpu
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' })
    if (!gl) throw new Error('no WebGL')
    const prog = gl.createProgram()!
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const sh = gl.createShader(type)!; gl.shaderSource(sh, src); gl.compileShader(sh)
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) ?? 'shader')
      gl.attachShader(prog, sh)
    }
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link')
    gl.useProgram(prog)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const at = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0)
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); gpu = null })   // the next frame builds a new one
    gpu = { canvas, gl, u: Object.fromEntries(UNIFORMS.map((n) => [n, gl.getUniformLocation(prog, n)])) as Gpu['u'] }
  } catch (e) { broken = true; if (!import.meta.env.TEST) console.warn('[transform] using the simple effect:', e) }
  return gpu
}
/** False when this device can't draw the fluid effect; the plain CSS look is used instead. */
export const canDraw = () => !!boot()

export interface Surface { canvas: HTMLCanvasElement; /** Receives --fx-morph, which fades the warm Bobo symbol out and in. */ host?: HTMLElement | null; /** A loading sign: it flows for as long as it is on the page, whatever Bobo is doing. */ loop?: boolean }
interface Live extends Surface { drawn: number; ctx: CanvasRenderingContext2D | null }
const surfaces = new Set<Live>()

const GAIN: Record<Intensity, number> = { subtle: .7, normal: 1, cinematic: 1.2 }
const WARN: [number, number, number] = [1, .36, .2]
/** The person's colour (--energy in index.css), so the orb always matches the frame and every other loading sign. Read a few times a second, to follow a change at once. */
let tint: [number, number, number] = [.231, .612, 1], read = 0
const colour = () => {
  const now = performance.now(); if (read && now - read < 250) return tint
  read = now; const c = getComputedStyle(document.documentElement).getPropertyValue('--energy').trim()
  if (/^#[0-9a-f]{6}$/i.test(c)) tint = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255) as [number, number, number]
  return tint
}

/** Lowered when the device can't keep up, never raised again in the same visit. */
let quality = 1, slow = 0, prev = 0, raf = 0

function draw(s: Live, intensity: Intensity, m: Motion) {
  const g = boot(); if (!g || !s.ctx) return
  const cw = s.canvas.clientWidth, ch = s.canvas.clientHeight; if (!cw || !ch) return
  const scale = Math.min(2, window.devicePixelRatio || 1) * Math.max(.6, quality)
  const w = Math.max(2, Math.round(cw * scale)), h = Math.max(2, Math.round(ch * scale))
  if (s.canvas.width !== w || s.canvas.height !== h) { s.canvas.width = w; s.canvas.height = h }
  if (g.canvas.width < w || g.canvas.height < h) { g.canvas.width = Math.max(g.canvas.width, w); g.canvas.height = Math.max(g.canvas.height, h) }
  const { gl, u } = g, k = GAIN[intensity] * m.breath
  gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT)
  gl.uniform2f(u.uRes, w, h);
  gl.uniform1f(u.uT, m.t % 1000); gl.uniform1f(u.uMorph, m.morph); gl.uniform1f(u.uEnergy, m.energy * k); gl.uniform1f(u.uFlow, m.flow * k); gl.uniform1f(u.uPart, m.particles * k)
  gl.uniform1f(u.uOrder, m.order); gl.uniform1f(u.uDark, m.dark); gl.uniform1f(u.uPulse, m.pulse); gl.uniform1f(u.uKick, m.kick * k)
  gl.uniform3f(u.uTint, ...(colour().map((v, i) => v + (WARN[i] - v) * m.warn) as [number, number, number])); gl.uniform3fv(u.uL, lobesAt(m.turn, m.order).flat())
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  s.ctx.clearRect(0, 0, w, h); s.ctx.drawImage(g.canvas, 0, g.canvas.height - h, w, h, 0, 0, w, h)
}

function tick(ts: number) {
  raf = 0
  if (!surfaces.size || document.hidden) return
  const { still, calm, intensity } = fxSettings(), now = Date.now()
  const gap = ts - prev; prev = ts
  if (!still && gap < 250) { slow = gap > 42 ? slow + 1 : Math.max(0, slow - 1); if (slow > 14 && quality > .4) { quality *= .72; slow = 0 } }
  advance(now, still, calm)
  for (const s of surfaces) {
    if (ts - s.drawn < (still && !s.loop ? 120 : 15)) continue
    s.drawn = ts
    if (s.loop) { draw(s, 'normal', loading); continue }
    draw(s, intensity, motion)
    s.host?.style.setProperty('--fx-morph', motion.morph.toFixed(3))
  }
  const rest = atRest(); if (!rest || [...surfaces].some((s) => s.loop)) wake()
  if (rest) for (const s of surfaces) { if (s.loop) continue; s.ctx?.clearRect(0, 0, s.canvas.width, s.canvas.height); s.host?.style.removeProperty('--fx-morph'); s.drawn = 0 }
}
function wake() { if (!raf && surfaces.size && !document.hidden) raf = requestAnimationFrame(tick) }

if (typeof document !== 'undefined') { useAnimation.subscribe(wake); document.addEventListener('visibilitychange', wake) }

export function attach(s: Surface): () => void {
  const live: Live = { ...s, drawn: 0, ctx: s.canvas.getContext('2d') }
  surfaces.add(live); wake()
  return () => { surfaces.delete(live); s.host?.style.removeProperty('--fx-morph') }
}
