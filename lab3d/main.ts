// Experimental 3D views for Wordle Lab. Standalone Vite page: /lab3d/
// Every view declares knobs (persisted in the URL hash) and a build(cfg) that fills a fresh root group
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'

const BASE = import.meta.env.BASE_URL
const load = (f: string) =>
  fetch(BASE + f)
    .then(r => r.text())
    .then(t =>
      t
        .split('\n')
        .map(s => s.trim())
        .filter(Boolean)
    )
const [answers, allowed] = await Promise.all([load('answers.txt'), load('allowed.txt')])

// ---------- wordle core ----------
function feedback(g: string, a: string) {
  const res = [0, 0, 0, 0, 0]
  const cnt: Record<string, number> = {}
  for (let i = 0; i < 5; i++) {
    if (g[i] === a[i]) res[i] = 2
    else cnt[a[i]] = (cnt[a[i]] || 0) + 1
  }
  for (let i = 0; i < 5; i++)
    if (!res[i] && cnt[g[i]] > 0) {
      res[i] = 1
      cnt[g[i]]--
    }
  return res[0] + 3 * res[1] + 9 * res[2] + 27 * res[3] + 81 * res[4]
}
const digits = (p: number) => [0, 1, 2, 3, 4].map(i => Math.floor(p / 3 ** i) % 3)
const emoji = (p: number) =>
  digits(p)
    .map(d => ['⬜', '🟨', '🟩'][d])
    .join('')
function groups(g: string, c: string[]) {
  const m = new Map<number, string[]>()
  for (const w of c) {
    const p = feedback(g, w)
    let a = m.get(p)
    if (!a) m.set(p, (a = []))
    a.push(w)
  }
  return m
}
function entropy(g: string, c: string[]) {
  let h = 0
  for (const a of groups(g, c).values()) {
    const p = a.length / c.length
    h -= p * Math.log2(p)
  }
  return h
}
const worstGroup = (g: string, c: string[]) => Math.max(...[...groups(g, c).values()].map(a => a.length))
function freqScore(w: string, c: string[]) {
  let s = 0
  for (const ch of new Set(w)) s += c.filter(x => x.includes(ch)).length
  return s
}
const PICKERS: Record<string, (c: string[]) => string> = {
  entropy: c => argBest(c, w => entropy(w, c)),
  minimax: c => argBest(c, w => -worstGroup(w, c)),
  frequency: c => argBest(c, w => freqScore(w, c))
}
function argBest(c: string[], f: (w: string) => number) {
  if (c.length <= 2) return c[0]
  let b = c[0]
  let bv = -Infinity
  for (const w of c) {
    const v = f(w)
    if (v > bv) {
      bv = v
      b = w
    }
  }
  return b
}
const parseFb = (v: string) => {
  const out: [string, number][] = []
  for (const m of v.toLowerCase().matchAll(/([a-z]{5})\s+([012]{5})/g)) out.push([m[1], m[2].split('').reduce((s, d, i) => s + +d * 3 ** i, 0)])
  return out
}
const SIM_IDS = ['optimal', 'entropy-all', 'minimax-all', 'expsize-all', 'singleton-all', 'staged-adaptive', 'entropy-cand', 'freqbal-cand', 'freqpos-cand', 'freq-cand', 'random']
const simCache = new Map<string, Promise<number[] | null>>()
const sim = (id: string, hard = false) => {
  const f = id + (hard ? '_hard' : '')
  if (!simCache.has(f))
    simCache.set(
      f,
      fetch(`${BASE}sim/${f}.json`)
        .then(r => r.json())
        .then(j => j.guesses as number[])
        .catch(() => null)
    )
  return simCache.get(f) as Promise<number[] | null>
}
const TILE = [0x3a3a3c, 0xc9b458, 0x538d4e]
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const easeOut = (p: number) => 1 - (1 - p) ** 3
const backOut = (p: number) => 1 + 2.7 * (p - 1) ** 3 + 1.7 * (p - 1) ** 2
const heat = (t: number) => new THREE.Color().setHSL(0.66 - 0.66 * clamp(t), 0.8, 0.55)
const hue = (t: number, l = 0.6) => new THREE.Color().setHSL(((t % 1) + 1) % 1, 0.75, l)

// ---------- scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(devicePixelRatio)
renderer.setSize(innerWidth, innerHeight)
document.body.appendChild(renderer.domElement)
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 5000)
const controls = new OrbitControls(camera, renderer.domElement)
controls.enableDamping = true
controls.autoRotateSpeed = 0.6
const scene = new THREE.Scene()
scene.background = new THREE.Color(0x0b0f17)
scene.fog = new THREE.Fog(0x0b0f17, 500, 2800)
scene.add(new THREE.AmbientLight(0xffffff, 0.6))
const sun = new THREE.DirectionalLight(0xffffff, 1.4)
sun.position.set(200, 400, 300)
scene.add(sun)
let root = new THREE.Group()
scene.add(root)
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
})
function label(text: string, size = 8, color = '#fff') {
  const c = document.createElement('canvas')
  const x = c.getContext('2d') as CanvasRenderingContext2D
  x.font = 'bold 48px system-ui'
  c.width = Math.ceil(x.measureText(text).width) + 16
  c.height = 64
  x.font = 'bold 48px system-ui'
  x.fillStyle = color
  x.textBaseline = 'middle'
  x.fillText(text, 8, 34)
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthWrite: false, transparent: true }))
  s.scale.set((size * c.width) / c.height, size, 1)
  return s
}
const barGeo = (w: number, d: number) => new THREE.BoxGeometry(w, 1, d).translate(0, 0.5, 0) // pivot at the floor so scale.y grows upward

// ---------- animation framework ----------
// grow(): pop an object in (back-out) after a delay; Inst: instanced bars/blobs that rise in with per-item delays; hover pulse on both
const growing = new Set<THREE.Object3D>()
function grow<T extends THREE.Object3D>(o: T, delay = 0, dur = 650): T {
  o.userData.base = o.scale.clone()
  o.userData.t0 = performance.now() + delay
  o.userData.dur = dur
  o.scale.setScalar(1e-4)
  growing.add(o)
  return o
}
const fades: { m: THREE.Material & { opacity: number }; to: number; t0: number; dur: number }[] = []
function fade(m: THREE.Material & { opacity: number }, to: number, delay = 0, dur = 900) {
  m.transparent = true
  m.opacity = 0
  fades.push({ m, to, t0: performance.now() + delay, dur })
}
const m4 = new THREE.Matrix4()
let insts: Inst[] = []
class Inst {
  mesh: THREE.InstancedMesh
  d: Float32Array // x, y, z, sx, h, sz, delay per item
  t0 = performance.now()
  dur: number
  done = false
  last = -1
  constructor(
    geo: THREE.BufferGeometry,
    n: number,
    public bar = true,
    dur = 700
  ) {
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial(), n)
    this.d = new Float32Array(n * 7)
    this.dur = dur
    for (let i = 0; i < n; i++) this.mesh.setMatrixAt(i, m4.makeScale(0, 0, 0))
    insts.push(this)
  }
  set(i: number, x: number, y: number, z: number, sx: number, h: number, sz: number, c: THREE.Color, delay = 0) {
    this.d.set([x, y, z, sx, h, sz, delay], i * 7)
    this.mesh.setColorAt(i, c)
  }
  one(i: number, now: number, pulse: number) {
    const o = i * 7
    const p = clamp((now - this.t0 - this.d[o + 6]) / this.dur)
    const e = this.bar ? easeOut(p) : backOut(p)
    if (this.bar) m4.makeScale(this.d[o + 3] * pulse, Math.max(1e-3, this.d[o + 4] * e * (pulse > 1 ? 1.08 : 1)), this.d[o + 5] * pulse).setPosition(this.d[o], this.d[o + 1], this.d[o + 2])
    else m4.makeScale(this.d[o + 3] * e * pulse, this.d[o + 4] * e * pulse, this.d[o + 5] * e * pulse).setPosition(this.d[o], this.d[o + 1], this.d[o + 2])
    this.mesh.setMatrixAt(i, m4)
    return p >= 1
  }
  update(now: number) {
    const hov = hovMesh === this.mesh ? hovInst : -1
    const pulse = 1.35 + 0.25 * Math.sin(now / 90)
    if (!this.done) {
      let all = true
      for (let i = 0; i < this.mesh.count; i++) if (!this.one(i, now, i === hov ? pulse : 1)) all = false
      this.done = all
      if (all) this.mesh.boundingSphere = null // recompute picking bounds once bars reach full size
    } else {
      if (this.last >= 0 && this.last !== hov) this.one(this.last, now, 1)
      if (hov >= 0) this.one(hov, now, pulse)
      if (hov < 0 && this.last < 0) return
    }
    this.last = hov
    this.mesh.instanceMatrix.needsUpdate = true
  }
}

// ---------- hover / click ----------
let pickables: THREE.Object3D[] = []
let hover: ((o: THREE.Intersection) => string | null) | null = null
let onClick: ((o: THREE.Intersection) => void) | null = null
let tick: ((t: number) => void) | null = null
let hovObj: THREE.Object3D | null = null
let hovMesh: THREE.InstancedMesh | null = null
let hovInst = -1
const ray = new THREE.Raycaster()
const mouse = new THREE.Vector2()
const tip = document.getElementById('tip') as HTMLElement
function pick(e: MouseEvent) {
  mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1)
  ray.setFromCamera(mouse, camera)
  return pickables.length ? ray.intersectObjects(pickables, false)[0] : undefined
}
addEventListener('pointermove', e => {
  if ((e.target as HTMLElement).tagName !== 'CANVAS') return
  const hit = pick(e)
  const txt = hit && hover ? hover(hit) : null
  tip.style.display = txt ? 'block' : 'none'
  if (txt) {
    tip.textContent = txt
    tip.style.left = `${e.clientX + 14}px`
    tip.style.top = `${e.clientY + 14}px`
  }
  const o = hit?.object ?? null
  if (hovObj && hovObj !== o && hovObj.userData.base && !growing.has(hovObj) && !hovObj.userData.self) hovObj.scale.copy(hovObj.userData.base)
  hovObj = o instanceof THREE.InstancedMesh || o instanceof THREE.Points ? null : o
  if (hovObj && !hovObj.userData.base) hovObj.userData.base = hovObj.scale.clone()
  hovMesh = o instanceof THREE.InstancedMesh ? o : null
  hovInst = hit?.instanceId ?? -1
  renderer.domElement.style.cursor = txt ? 'pointer' : ''
})
addEventListener('click', e => {
  if (!onClick || (e.target as HTMLElement).tagName !== 'CANVAS') return
  const hit = pick(e)
  if (hit) onClick(hit)
})
renderer.setAnimationLoop(now => {
  for (const o of growing) {
    const p = clamp((now - o.userData.t0) / o.userData.dur)
    o.scale.copy(o.userData.base).multiplyScalar(Math.max(1e-4, backOut(p)))
    if (p >= 1) growing.delete(o)
  }
  for (let i = fades.length - 1; i >= 0; i--) {
    const f = fades[i]
    const p = clamp((now - f.t0) / f.dur)
    f.m.opacity = f.to * easeOut(p)
    if (p >= 1) fades.splice(i, 1)
  }
  if (hovObj?.userData.base && !growing.has(hovObj) && !hovObj.userData.self) hovObj.scale.copy(hovObj.userData.base).multiplyScalar(1.12 + 0.08 * Math.sin(now / 90))
  for (const i of insts) i.update(now)
  tick?.(now)
  controls.update()
  renderer.render(scene, camera)
})

// ---------- config framework ----------
type Knob =
  | { k: string; l: string; t: 'num'; min: number; max: number; step?: number; v: number }
  | { k: string; l: string; t: 'sel'; o: string[]; v: string }
  | { k: string; l: string; t: 'text'; v: string; w?: number }
  | { k: string; l: string; t: 'bool'; v: boolean }
type Cfg = Record<string, string | number | boolean>
type V3 = [number, number, number]
interface Ctx {
  info: (html: string) => void
  alive: () => boolean
}
interface View {
  name: string
  desc: string
  cam: V3
  target?: V3
  knobs: Knob[] | (() => Knob[])
  build: (c: Cfg, x: Ctx) => void | Promise<void>
}
const N = (c: Cfg, k: string) => Number(c[k])
const S = (c: Cfg, k: string) => String(c[k])
const B = (c: Cfg, k: string) => c[k] === true || c[k] === 'true'
const memo: Record<string, number[]> = {} // previous heights so rebuilds animate from old to new

// ---------- 1. strategy tree ----------
const viewTree: View = {
  name: 'Strategy tree',
  desc: 'opener → feedback groups → next pick → groups; sphere size = group size',
  cam: [0, 260, 420],
  knobs: [
    { k: 'opener', l: 'Opener', t: 'text', v: 'salet', w: 6 },
    { k: 'depth', l: 'Depth', t: 'sel', o: ['1', '2'], v: '2' },
    { k: 'next', l: 'Next pick', t: 'sel', o: Object.keys(PICKERS), v: 'entropy' },
    { k: 'groups', l: 'Max groups', t: 'num', min: 5, max: 243, v: 243 },
    { k: 'spread', l: 'Spread', t: 'num', min: 0.5, max: 2, step: 0.1, v: 1 },
    { k: 'colour', l: 'Colour', t: 'sel', o: ['size', 'depth'], v: 'size' }
  ],
  build(c, x) {
    const op = S(c, 'opener').toLowerCase().trim()
    if (op.length !== 5) return x.info('Opener needs 5 letters')
    const sp = N(c, 'spread')
    const geo = new THREE.SphereGeometry(1, 16, 12)
    const col = (n: number, d: number) => (n === 1 ? new THREE.Color(0x538d4e) : S(c, 'colour') === 'depth' ? hue(0.55 + d * 0.15) : heat(Math.log(n) / Math.log(200)))
    const node = (pos: THREE.Vector3, n: number, d: number, info: string, delay: number) => {
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: col(n, d) }))
      m.position.copy(pos)
      m.scale.setScalar(1.5 + Math.sqrt(n) * 0.9)
      m.userData.info = info
      root.add(grow(m, delay))
      pickables.push(m)
    }
    const line = (a: THREE.Vector3, b: THREE.Vector3, o: number, delay: number) => {
      const mat = new THREE.LineBasicMaterial({ color: 0x8899bb })
      fade(mat, o, delay)
      root.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), mat))
    }
    const top = new THREE.Vector3(0, 120, 0)
    node(top, answers.length, 0, `${op.toUpperCase()} · ${answers.length} answers · H=${entropy(op, answers).toFixed(2)} bits`, 0)
    const l = label(op.toUpperCase(), 10)
    l.position.set(0, 140, 0)
    root.add(grow(l, 100))
    const gs = [...groups(op, answers).entries()].sort((a, b) => b[1].length - a[1].length).slice(0, N(c, 'groups'))
    const pickNext = PICKERS[S(c, 'next')]
    gs.forEach(([p, ws], i) => {
      const ang = i * 2.39996
      const r = (30 + 36 * Math.sqrt(i)) * sp
      const pos = new THREE.Vector3(Math.cos(ang) * r, 40, Math.sin(ang) * r)
      const d1 = 200 + i * 6
      line(top, pos, 0.3, d1)
      const g2 = ws.length > 1 ? pickNext(ws) : ws[0]
      node(pos, ws.length, 1, `${emoji(p)} → ${ws.length}\nnext: ${g2.toUpperCase()}\n${ws.slice(0, 12).join(' ')}${ws.length > 12 ? ' …' : ''}`, d1)
      if (S(c, 'depth') !== '2' || ws.length < 2) return
      const sub = [...groups(g2, ws).entries()]
      sub.forEach(([p2, w2], j) => {
        const a2 = ang + (j - sub.length / 2) * 0.12
        const r2 = r + (25 + Math.sqrt(ws.length) * 2) * sp
        const q = new THREE.Vector3(Math.cos(a2) * r2, -20 - w2.length * 2, Math.sin(a2) * r2)
        line(pos, q, 0.15, d1 + 500 + j * 20)
        node(q, w2.length, 2, `${emoji(p)} ${g2.toUpperCase()} ${emoji(p2)} → ${w2.length}\n${w2.slice(0, 12).join(' ')}`, d1 + 500 + j * 20)
      })
    })
    hover = h => h.object.userData.info ?? null
    x.info(`${gs.length} groups shown`)
  }
}

// ---------- 2. word graph ----------
const viewGraph: View = {
  name: 'Word graph',
  desc: 'answers linked by a similarity rule, 3D force layout',
  cam: [0, 0, 700],
  knobs: [
    { k: 'link', l: 'Link', t: 'sel', o: ['1 letter differs', '2 letters differ', 'same letters'], v: '1 letter differs' },
    { k: 'mindeg', l: 'Min links', t: 'num', min: 0, max: 8, v: 0 },
    { k: 'colour', l: 'Colour', t: 'sel', o: ['links', 'first letter', 'vowels'], v: 'links' },
    { k: 'size', l: 'Point size', t: 'num', min: 1, max: 12, v: 5 },
    { k: 'repel', l: 'Repulsion', t: 'num', min: 0.2, max: 3, step: 0.1, v: 1 },
    { k: 'iters', l: 'Settle steps', t: 'num', min: 50, max: 1000, step: 50, v: 400 },
    { k: 'hl', l: 'Highlight', t: 'text', v: '', w: 6 }
  ],
  build(c, x) {
    const key = (w: string) => {
      const out: string[] = []
      const rule = S(c, 'link')
      if (rule === 'same letters') return [[...w].sort().join('')]
      for (let k = 0; k < 5; k++) {
        if (rule === '1 letter differs') out.push(`${w.slice(0, k)}_${w.slice(k + 1)}`)
        else for (let m = k + 1; m < 5; m++) out.push(`${w.slice(0, k)}_${w.slice(k + 1, m)}_${w.slice(m + 1)}`)
      }
      return out
    }
    const edgesOf = (ws: string[]) => {
      const bucket = new Map<string, number[]>()
      ws.forEach((w, i) => {
        for (const k of key(w)) {
          let a = bucket.get(k)
          if (!a) bucket.set(k, (a = []))
          a.push(i)
        }
      })
      const seen = new Set<number>()
      const e: [number, number][] = []
      for (const a of bucket.values())
        for (let i = 0; i < a.length; i++)
          for (let j = i + 1; j < a.length; j++) {
            const h = a[i] * 4096 + a[j]
            if (!seen.has(h)) {
              seen.add(h)
              e.push([a[i], a[j]])
            }
          }
      return e
    }
    let e0 = edgesOf(answers)
    const d0 = new Array(answers.length).fill(0)
    for (const [a, b] of e0) {
      d0[a]++
      d0[b]++
    }
    const words = answers.filter((_, i) => d0[i] >= N(c, 'mindeg'))
    e0 = edgesOf(words)
    const n = words.length
    const deg = new Array(n).fill(0)
    for (const [a, b] of e0) {
      deg[a]++
      deg[b]++
    }
    const P = new Float32Array(n * 3).map(() => (Math.random() - 0.5) * 20) // start as a tight ball, explode outward while settling
    const V = new Float32Array(n * 3)
    const pg = new THREE.BufferGeometry()
    pg.setAttribute('position', new THREE.BufferAttribute(P, 3))
    const col = new Float32Array(n * 3)
    words.forEach((w, i) => {
      const cm = S(c, 'colour')
      const cc = cm === 'links' ? heat(deg[i] / 10) : cm === 'first letter' ? hue((w.charCodeAt(0) - 97) / 26) : heat([...w].filter(ch => 'aeiou'.includes(ch)).length / 3)
      col.set([cc.r, cc.g, cc.b], i * 3)
    })
    pg.setAttribute('color', new THREE.BufferAttribute(col, 3))
    const pm = new THREE.PointsMaterial({ size: N(c, 'size'), vertexColors: true })
    const pts = new THREE.Points(pg, pm)
    root.add(pts)
    const lp = new Float32Array(e0.length * 6)
    const lg = new THREE.BufferGeometry()
    lg.setAttribute('position', new THREE.BufferAttribute(lp, 3))
    const lm = new THREE.LineBasicMaterial({ color: 0x6688cc })
    fade(lm, 0.25, 300, 2000)
    root.add(new THREE.LineSegments(lg, lm))
    pickables = [pts]
    ray.params.Points = { threshold: 4 }
    hover = h => `${words[h.index as number].toUpperCase()} · ${deg[h.index as number]} links`
    const hl = words.indexOf(S(c, 'hl').toLowerCase())
    const hlm = new THREE.Mesh(new THREE.SphereGeometry(8), new THREE.MeshBasicMaterial({ color: 0xffd400 }))
    hlm.visible = hl >= 0
    root.add(hlm)
    x.info(`${n} words · ${e0.length} links${hl >= 0 ? ` · ${words[hl].toUpperCase()} has ${deg[hl]}` : ''}`)
    let it = 0
    const iters = N(c, 'iters')
    const rep = N(c, 'repel')
    tick = now => {
      if (it < iters) {
        it++
        const Sm = 24
        for (let i = 0; i < n; i++)
          for (let s = 0; s < Sm; s++) {
            const j = (Math.random() * n) | 0
            if (i === j) continue
            const dx = P[i * 3] - P[j * 3]
            const dy = P[i * 3 + 1] - P[j * 3 + 1]
            const dz = P[i * 3 + 2] - P[j * 3 + 2]
            const f = ((n / Sm) * 0.6 * rep) / (dx * dx + dy * dy + dz * dz + 1)
            V[i * 3] += dx * f
            V[i * 3 + 1] += dy * f
            V[i * 3 + 2] += dz * f
          }
        for (const [a, b] of e0)
          for (let k = 0; k < 3; k++) {
            const d = (P[b * 3 + k] - P[a * 3 + k]) * 0.02
            V[a * 3 + k] += d
            V[b * 3 + k] -= d
          }
        for (let i = 0; i < n * 3; i++) {
          V[i] -= P[i] * 0.0015
          V[i] *= 0.8
          P[i] += V[i]
        }
        e0.forEach(([a, b], k) => {
          lp.set(P.subarray(a * 3, a * 3 + 3), k * 6)
          lp.set(P.subarray(b * 3, b * 3 + 3), k * 6 + 3)
        })
        pg.attributes.position.needsUpdate = true
        lg.attributes.position.needsUpdate = true
        pg.computeBoundingSphere()
      }
      pm.size = N(c, 'size') * (1 + 0.08 * Math.sin(now / 600))
      if (hl >= 0) {
        hlm.position.set(P[hl * 3], P[hl * 3 + 1], P[hl * 3 + 2])
        hlm.scale.setScalar(1 + 0.3 * Math.sin(now / 150))
      }
    }
  }
}

// ---------- 3. strategy skyline ----------
const viewSkyline: View = {
  name: 'Strategy skyline',
  desc: 'every answer × strategy, bar height = guesses to solve',
  cam: [-300, 260, 420],
  knobs: [
    { k: 'count', l: 'Strategies', t: 'num', min: 2, max: SIM_IDS.length, v: SIM_IDS.length },
    { k: 'hard', l: 'Hard mode', t: 'bool', v: false },
    { k: 'sort', l: 'Sort answers', t: 'sel', o: ['difficulty', 'alphabet', 'first strategy'], v: 'difficulty' },
    { k: 'only', l: 'Show', t: 'sel', o: ['all', '5+ guesses', 'fails'], v: 'all' },
    { k: 'height', l: 'Height', t: 'num', min: 2, max: 14, v: 6 },
    { k: 'colour', l: 'Colour', t: 'sel', o: ['guesses', 'strategy'], v: 'guesses' }
  ],
  async build(c, x) {
    const ids = SIM_IDS.slice(0, N(c, 'count'))
    const data = await Promise.all(ids.map(id => sim(id, B(c, 'hard'))))
    if (!x.alive()) return
    const rows = ids.map((id, i) => ({ id, g: data[i] })).filter(r => r.g) as { id: string; g: number[] }[]
    const n = answers.length
    const avg = answers.map((_, a) => rows.reduce((s, r) => s + r.g[a], 0) / rows.length)
    const order = answers.map((_, i) => i)
    if (S(c, 'sort') === 'difficulty') order.sort((a, b) => avg[a] - avg[b])
    if (S(c, 'sort') === 'first strategy') order.sort((a, b) => rows[0].g[a] - rows[0].g[b] || avg[a] - avg[b])
    const min = S(c, 'only') === 'fails' ? 7 : S(c, 'only') === '5+ guesses' ? 5 : 0
    const W = 0.35
    const D = 14
    const inst = new Inst(barGeo(W, D * 0.8), rows.length * n, true, 600)
    let k = 0
    let shown = 0
    rows.forEach((r, ri) =>
      order.forEach((a, xi) => {
        const g = r.g[a]
        const vis = g >= min
        if (vis) shown++
        inst.set(
          k,
          (xi - n / 2) * W,
          0,
          (ri - rows.length / 2) * D,
          1,
          vis ? g * N(c, 'height') : 0,
          1,
          g > 6 ? new THREE.Color(0xff3344) : S(c, 'colour') === 'strategy' ? hue(ri / rows.length) : heat((g - 2) / 4),
          xi * 0.6 + ri * 80
        )
        inst.mesh.userData[k] = [ri, a]
        k++
      })
    )
    root.add(inst.mesh)
    pickables = [inst.mesh]
    rows.forEach((r, ri) => {
      const l = label(r.id, 6)
      l.position.set((-n / 2) * W - 40, 4, (ri - rows.length / 2) * D)
      root.add(grow(l, ri * 80))
    })
    hover = h => {
      const [ri, a] = inst.mesh.userData[h.instanceId as number]
      return `${rows[ri].id}\n${answers[a].toUpperCase()} → ${rows[ri].g[a]} guesses`
    }
    x.info(`${rows.length} strategies · ${shown} bars`)
  }
}

// ---------- 4. letter-position towers ----------
const viewTowers: View = {
  name: 'Letter towers',
  desc: '5 positions × 26 letters, height = remaining answers with that letter there',
  cam: [180, 150, 140],
  target: [0, 30, 0],
  knobs: [
    { k: 'fb', l: 'Feedback', t: 'text', v: '', w: 24 },
    { k: 'metric', l: 'Height', t: 'sel', o: ['count', 'log count', 'share of position'], v: 'count' },
    { k: 'order', l: 'Letter order', t: 'sel', o: ['alphabet', 'frequency'], v: 'alphabet' },
    { k: 'scale', l: 'Scale', t: 'num', min: 20, max: 160, step: 5, v: 80 },
    { k: 'colour', l: 'Colour', t: 'sel', o: ['heat', 'position'], v: 'heat' }
  ],
  build(c, x) {
    let cands = answers
    for (const [g, p] of parseFb(S(c, 'fb'))) cands = cands.filter(w => feedback(g, w) === p)
    let A = 'abcdefghijklmnopqrstuvwxyz'.split('')
    if (S(c, 'order') === 'frequency') A = A.sort((a, b) => answers.filter(w => w.includes(b)).length - answers.filter(w => w.includes(a)).length)
    for (let p = 0; p < 5; p++) {
      const l = label(String(p + 1), 8)
      l.position.set((p - 2) * 14, 2, 70)
      root.add(grow(l, p * 60))
    }
    A.forEach((ch, i) => {
      const l = label(ch.toUpperCase(), 5, '#9ab')
      l.position.set(-44, 2, (i - 12.5) * 5)
      root.add(l)
    })
    const cnt = new Array(130).fill(0)
    for (const w of cands) for (let p = 0; p < 5; p++) cnt[p * 26 + A.indexOf(w[p])]++
    const mx = Math.max(1, ...cnt)
    const m = S(c, 'metric')
    const val = (j: number) => (m === 'log count' ? Math.log1p(cnt[j]) / Math.log1p(mx) : m === 'share of position' ? cnt[j] / Math.max(1, cands.length) : cnt[j] / mx)
    const target = cnt.map((_, j) => Math.max(0.3, val(j) * N(c, 'scale')))
    const prev = memo.towers ?? new Array(130).fill(0.3)
    const cur = [...prev]
    const t0 = performance.now()
    const geo = barGeo(10, 4)
    const bars: THREE.Mesh[] = []
    for (let p = 0; p < 5; p++)
      for (let i = 0; i < 26; i++) {
        const j = p * 26 + i
        const mat = new THREE.MeshStandardMaterial({ color: cnt[j] ? (S(c, 'colour') === 'position' ? hue(p / 5, 0.3 + 0.4 * val(j)) : heat(cnt[j] / mx)) : 0x222833 })
        const b = new THREE.Mesh(geo, mat)
        b.position.set((p - 2) * 14, 0, (i - 12.5) * 5)
        b.userData.self = true
        b.userData.info = `${A[i].toUpperCase()} at ${p + 1}: ${cnt[j]} of ${cands.length}`
        root.add(b)
        bars.push(b)
      }
    pickables = bars
    hover = h => h.object.userData.info
    x.info(`${cands.length} answers left`)
    tick = now => {
      bars.forEach((b, j) => {
        const p = Math.floor(j / 26)
        const i = j % 26
        if (now - t0 > (p * 26 + i) * 6) cur[j] += (target[j] - cur[j]) * 0.12 // wave sweeps across positions
        b.scale.y = Math.max(0.3, cur[j])
        const s = b === hovObj ? 1.2 + 0.1 * Math.sin(now / 90) : 1
        b.scale.x = s
        b.scale.z = s
      })
      memo.towers = cur
    }
  }
}

// ---------- 5. entropy landscape ----------
const viewLandscape: View = {
  name: 'Entropy landscape',
  desc: 'openers on a letter grid, height = best expected bits in each cell',
  cam: [0, 220, 300],
  knobs: [
    { k: 'grid', l: 'Grid by', t: 'sel', o: ['letters 1+2', 'letters 1+5', 'letters 2+3', 'letters 4+5'], v: 'letters 1+2' },
    { k: 'pool', l: 'Openers', t: 'sel', o: ['answers', 'all allowed'], v: 'all allowed' },
    { k: 'sample', l: 'Answer sample 1 in', t: 'num', min: 1, max: 10, v: 3 },
    { k: 'floor', l: 'Floor bits', t: 'num', min: 0, max: 5, step: 0.5, v: 2 },
    { k: 'scale', l: 'Height', t: 'num', min: 5, max: 60, v: 25 },
    { k: 'wave', l: 'Breathing', t: 'bool', v: true }
  ],
  build(c, x) {
    const pool = S(c, 'pool') === 'answers' ? answers : [...answers, ...allowed]
    const [i1, i2] = (S(c, 'grid').match(/\d/g) as string[]).map(d => +d - 1)
    const A = 'abcdefghijklmnopqrstuvwxyz'
    const cells = new Map<string, string[]>()
    for (const w of pool) {
      const k = w[i1] + w[i2]
      let a = cells.get(k)
      if (!a) cells.set(k, (a = []))
      a.push(w)
    }
    const k1 = N(c, 'sample')
    const sample = answers.filter((_, i) => i % k1 === 0)
    const keys = [...cells.keys()].sort((a, b) => Math.hypot(A.indexOf(a[0]) - 12.5, A.indexOf(a[1]) - 12.5) - Math.hypot(A.indexOf(b[0]) - 12.5, A.indexOf(b[1]) - 12.5)) // compute centre-out
    let ki = 0
    let top: [string, number] = ['', 0]
    const geo = barGeo(6, 6)
    const cols: THREE.Mesh[] = []
    hover = h => h.object.userData.info
    tick = now => {
      const t0 = performance.now()
      while (ki < keys.length && performance.now() - t0 < 20) {
        const k = keys[ki++]
        let bw = ''
        let bh = 0
        for (const w of cells.get(k) as string[]) {
          const e = entropy(w, sample)
          if (e > bh) {
            bh = e
            bw = w
          }
        }
        if (bh > top[1]) top = [bw, bh]
        const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: heat((bh - 3) / 3) }))
        m.scale.y = Math.max(0.5, (bh - N(c, 'floor')) * N(c, 'scale'))
        m.position.set((A.indexOf(k[0]) - 12.5) * 7, 0, (A.indexOf(k[1]) - 12.5) * 7)
        m.userData.info = `${k.toUpperCase()} · best: ${bw.toUpperCase()} · ${bh.toFixed(2)} bits · ${(cells.get(k) as string[]).length} words`
        m.userData.h = m.scale.y
        root.add(grow(m, 0, 500))
        cols.push(m)
        pickables = cols
        x.info(`${ki}/${keys.length} cells · peak ${top[0].toUpperCase()} ${top[1].toFixed(2)} bits`)
      }
      if (B(c, 'wave') && ki >= keys.length)
        for (const m of cols)
          if (!growing.has(m) && m !== hovObj) {
            const b = m.userData.base as THREE.Vector3
            m.scale.y = b.y * (1 + 0.06 * Math.sin(now / 500 + m.position.x / 30 + m.position.z / 40))
          }
    }
  }
}

// ---------- 6. solve path ribbon ----------
const viewRibbon: View = {
  name: 'Solve path',
  desc: 'one game, each guess a layer; glowing tiles = green/yellow, column = answers left',
  cam: [70, 30, 110],
  target: [0, -25, 0],
  knobs: [
    { k: 'ans', l: 'Answer', t: 'text', v: 'knoll', w: 6 },
    { k: 'op', l: 'Opener', t: 'text', v: 'salet', w: 6 },
    { k: 'pick', l: 'Strategy', t: 'sel', o: Object.keys(PICKERS), v: 'entropy' },
    { k: 'gap', l: 'Layer gap', t: 'num', min: 8, max: 30, v: 14 },
    { k: 'auto', l: 'Autoplay', t: 'bool', v: true },
    { k: 'speed', l: 'Speed', t: 'num', min: 0.2, max: 3, step: 0.1, v: 1 },
    { k: 'sway', l: 'Sway', t: 'bool', v: true }
  ],
  build(c, x) {
    const ans = S(c, 'ans').toLowerCase().trim()
    let g = S(c, 'op').toLowerCase().trim()
    if (ans.length !== 5 || g.length !== 5) return x.info('Answer and opener need 5 letters')
    let cands = answers
    const geo = new THREE.BoxGeometry(9, 2, 9)
    const layers: THREE.Group[] = []
    const tiles: THREE.Mesh[][] = []
    for (let t = 0; t < 10; t++) {
      const p = feedback(g, ans)
      const next = cands.filter(w => feedback(g, w) === p)
      const grp = new THREE.Group()
      grp.userData.y = -t * N(c, 'gap')
      grp.position.y = grp.userData.y + 60
      grp.visible = false
      const row: THREE.Mesh[] = []
      digits(p).forEach((d, i) => {
        const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: TILE[d], emissive: d ? TILE[d] : 0, emissiveIntensity: 0 }))
        m.position.x = (i - 2) * 11
        m.rotation.x = Math.PI
        m.userData.d = d
        m.userData.info = `#${t + 1} ${g.toUpperCase()} ${emoji(p)}\n${cands.length} → ${next.length} left`
        grp.add(m)
        row.push(m)
        pickables.push(m)
        const l = label(g[i].toUpperCase(), 6)
        l.position.set((i - 2) * 11, 3, 0)
        grp.add(l)
      })
      const h = Math.max(0.5, Math.log2(next.length + 1) * 3)
      const col = new THREE.Mesh(barGeo(5, 5), new THREE.MeshStandardMaterial({ color: heat(Math.log(next.length + 1) / Math.log(300)) }))
      col.scale.y = h
      col.position.set(36, -1, 0)
      grp.add(col)
      const cl = label(String(next.length), 5, '#9ab')
      cl.position.set(36, h + 3, 0)
      grp.add(cl)
      root.add(grp)
      layers.push(grp)
      tiles.push(row)
      if (p === 242) break
      cands = next
      g = PICKERS[S(c, 'pick')](cands)
    }
    x.info(`Step <input id="st" type="range" min="0" max="${layers.length}" value="0"> <span id="stv"></span>`)
    const st = document.getElementById('st') as HTMLInputElement
    let shownAt = layers.map(() => 0)
    let step = 0
    const show = (n: number) => {
      step = n
      st.value = String(n)
      ;(document.getElementById('stv') as HTMLElement).textContent = `${n} / ${layers.length}`
      layers.forEach((l, i) => {
        const v = i < n
        if (v && !l.visible) shownAt[i] = performance.now()
        l.visible = v
      })
    }
    st.addEventListener('input', () => {
      autoOn = false
      show(+st.value)
    })
    let autoOn = B(c, 'auto')
    let last = performance.now()
    shownAt = layers.map(() => 0)
    show(autoOn ? 0 : layers.length)
    hover = h => h.object.userData.info ?? null
    const sp = N(c, 'speed')
    tick = now => {
      if (autoOn && now - last > 1100 / sp) {
        last = now
        if (step >= layers.length) {
          show(0)
          last = now + 600 / sp
        } else show(step + 1)
      }
      layers.forEach((l, i) => {
        if (!l.visible) return
        const p = clamp(((now - shownAt[i]) * sp) / 700)
        l.position.y = l.userData.y + 60 * (1 - easeOut(p))
        l.rotation.y = B(c, 'sway') ? Math.sin(now / 1500 + i * 0.5) * 0.15 : 0
        tiles[i].forEach((m, k) => {
          const q = clamp(((now - shownAt[i]) * sp - 250 - k * 120) / 400)
          m.rotation.x = Math.PI * (1 - easeOut(q))
          const mat = m.material as THREE.MeshStandardMaterial
          mat.emissiveIntensity = m.userData.d ? q * (0.5 + 0.3 * Math.sin(now / 300 + k)) : 0
        })
      })
    }
  }
}

// ---------- 7. strategy compare ----------
const opts = SIM_IDS
const viewCompare: View = {
  name: 'Compare',
  desc: 'two strategies per answer, A bar next to B bar',
  cam: [0, 260, 330],
  knobs: [
    { k: 'a', l: 'A', t: 'sel', o: opts, v: 'optimal' },
    { k: 'b', l: 'B', t: 'sel', o: opts, v: 'freqbal-cand' },
    { k: 'hard', l: 'Hard mode', t: 'bool', v: false },
    { k: 'layout', l: 'Layout', t: 'sel', o: ['spiral', 'grid', 'by difference'], v: 'spiral' },
    { k: 'show', l: 'Show', t: 'sel', o: ['all', 'differences only'], v: 'all' },
    { k: 'height', l: 'Height', t: 'num', min: 2, max: 12, v: 5 }
  ],
  async build(c, x) {
    const [a, b] = await Promise.all([sim(S(c, 'a'), B(c, 'hard')), sim(S(c, 'b'), B(c, 'hard'))])
    if (!a || !b || !x.alive()) return
    const n = answers.length
    const inst = new Inst(barGeo(1.6, 1.6), n * 2, true, 650)
    const order = answers.map((_, i) => i)
    if (S(c, 'layout') === 'by difference') order.sort((i, j) => b[i] - a[i] - (b[j] - a[j]))
    let worse = 0
    let better = 0
    const side = Math.ceil(Math.sqrt(n))
    order.forEach((i, slot) => {
      let px: number
      let pz: number
      if (S(c, 'layout') === 'spiral') {
        const r = 3 * Math.sqrt(slot)
        px = Math.cos(slot * 2.39996) * r
        pz = Math.sin(slot * 2.39996) * r
      } else {
        px = ((slot % side) - side / 2) * 4
        pz = (Math.floor(slot / side) - side / 2) * 4
      }
      const d = b[i] - a[i]
      if (d > 0) worse++
      if (d < 0) better++
      const vis = S(c, 'show') === 'all' || d !== 0
      ;[a[i], b[i]].forEach((g, k) => {
        const cc = d === 0 ? new THREE.Color(k ? 0x444c5c : 0x2a3140) : d > 0 ? new THREE.Color(k ? 0xff4455 : 0x664444) : new THREE.Color(k ? 0x44aaff : 0x334466)
        inst.set(i * 2 + k, px + (k ? 0.9 : -0.9), 0, pz, 1, vis ? g * N(c, 'height') : 0, 1, cc, Math.hypot(px, pz) * 6 + k * 120) // ripple outward, B lands after A
      })
    })
    root.add(inst.mesh)
    pickables = [inst.mesh]
    x.info(`B worse on ${worse}, better on ${better}, same on ${n - worse - better}`)
    hover = h => {
      const i = (h.instanceId as number) >> 1
      return `${answers[i].toUpperCase()}\nA ${a[i]} · B ${b[i]}`
    }
  }
}

// ---------- 8. word clusters ----------
const PROBES = ['salet', 'crony', 'dumpy', 'whisk', 'fight', 'bavin', 'glyph', 'zonal', 'chump', 'brawn', 'kiddo', 'vexed']
const viewClusters: View = {
  name: 'Clusters',
  desc: 'answers described by feedback vs probe words, projected to 3D, k-means colours; click a point',
  cam: [0, 0, 260],
  knobs: [
    { k: 'probes', l: 'Probe words', t: 'num', min: 2, max: PROBES.length, v: 8 },
    { k: 'k', l: 'Clusters', t: 'num', min: 2, max: 48, v: 24 },
    { k: 'seed', l: 'Projection seed', t: 'num', min: 1, max: 30, v: 7 },
    { k: 'spread', l: 'Spread', t: 'num', min: 3, max: 20, v: 9 },
    { k: 'size', l: 'Point size', t: 'num', min: 1, max: 8, step: 0.5, v: 3.5 },
    { k: 'spin', l: 'Spin speed', t: 'num', min: 0, max: 5, step: 0.5, v: 1.5 }
  ],
  build(c, x) {
    const REF = PROBES.slice(0, N(c, 'probes'))
    const n = answers.length
    const D = REF.length * 5
    const X = answers.map(w => REF.flatMap(r => digits(feedback(r, w))))
    let s = N(c, 'seed') * 7919
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1
    const R = [0, 1, 2].map(() => Array.from({ length: D }, rnd))
    const P = X.map(v => R.map(r => (v.reduce((a, xx, i) => a + xx * r[i], 0) * N(c, 'spread') * 3) / Math.sqrt(D)))
    const K = N(c, 'k')
    let C = Array.from({ length: K }, (_, k) => [...P[(k * 97) % n]])
    const lab = new Array(n).fill(0)
    for (let it = 0; it < 15; it++) {
      for (let i = 0; i < n; i++) {
        let bk = 0
        let bd = Infinity
        for (let k = 0; k < K; k++) {
          const d = (P[i][0] - C[k][0]) ** 2 + (P[i][1] - C[k][1]) ** 2 + (P[i][2] - C[k][2]) ** 2
          if (d < bd) {
            bd = d
            bk = k
          }
        }
        lab[i] = bk
      }
      C = C.map((cc, k) => {
        const m = P.filter((_, i) => lab[i] === k)
        return m.length ? [0, 1, 2].map(d => m.reduce((a, p) => a + p[d], 0) / m.length) : cc
      })
    }
    const cen = [0, 1, 2].map(d => P.reduce((a, p) => a + p[d], 0) / n)
    const goal = new Float32Array(n * 3)
    P.forEach((p, i) => goal.set([p[0] - cen[0], p[1] - cen[1], p[2] - cen[2]], i * 3))
    const pos = new Float32Array(n * 3)
    const col = new Float32Array(n * 3)
    const base = answers.map((_, i) => hue(lab[i] / K))
    base.forEach((cc, i) => col.set([cc.r, cc.g, cc.b], i * 3))
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    const pm = new THREE.PointsMaterial({ size: N(c, 'size'), vertexColors: true })
    const pts = new THREE.Points(g, pm)
    root.add(pts)
    pickables = [pts]
    ray.params.Points = { threshold: 2.5 }
    let sel = -1
    hover = h => `${answers[h.index as number].toUpperCase()} · cluster ${lab[h.index as number] + 1}`
    onClick = h => {
      sel = lab[h.index as number]
      const ws = answers.filter((_, i) => lab[i] === sel)
      x.info(`<b>Cluster ${sel + 1}</b> · ${ws.length} words<br>${ws.join(' ')}`)
    }
    x.info(`${K} clusters from ${REF.length} probes · click a point`)
    const prev = memo.clusters // morph from the previous layout when knobs change
    const t0 = performance.now()
    const spin = N(c, 'spin')
    tick = now => {
      const p = easeOut(clamp((now - t0) / 1600))
      for (let i = 0; i < n * 3; i++) pos[i] = (prev && prev.length === n * 3 ? prev[i] : 0) * (1 - p) + goal[i] * p
      g.attributes.position.needsUpdate = true
      if (p >= 1) memo.clusters = [...goal]
      pts.rotation.y += spin * 0.001
      if (sel >= 0) {
        const f = 0.5 + 0.5 * Math.sin(now / 160)
        for (let i = 0; i < n; i++) {
          const cc = base[i].clone().multiplyScalar(lab[i] === sel ? 0.7 + 0.6 * f : 0.18)
          col.set([cc.r, cc.g, cc.b], i * 3)
        }
        g.attributes.color.needsUpdate = true
      }
    }
  }
}

// ---------- 9. simulation arena ----------
const viewArena: View = {
  name: 'Arena',
  desc: 'every answer is a particle landing on the ring of its guess count; fails drop into the pit',
  cam: [0, 160, 300],
  knobs: [
    { k: 'strat', l: 'Strategy', t: 'sel', o: opts, v: 'entropy-all' },
    { k: 'hard', l: 'Hard mode', t: 'bool', v: false },
    { k: 'count', l: 'Particles', t: 'num', min: 100, max: 2315, step: 50, v: 2315 },
    { k: 'speed', l: 'Speed', t: 'num', min: 0.2, max: 3, step: 0.1, v: 1 },
    { k: 'size', l: 'Particle size', t: 'num', min: 1, max: 8, step: 0.5, v: 2.5 },
    { k: 'loop', l: 'Loop', t: 'bool', v: true }
  ],
  async build(c, x) {
    for (let g = 1; g <= 6; g++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(g * 22, 0.4, 6, 96), new THREE.MeshBasicMaterial({ color: heat((g - 2) / 4) }))
      ring.rotation.x = Math.PI / 2
      root.add(grow(ring, g * 80))
      const l = label(String(g), 8)
      l.position.set(g * 22, 4, 0)
      root.add(grow(l, g * 80))
    }
    const pit = new THREE.Mesh(new THREE.CylinderGeometry(160, 150, 4, 64, 1, true), new THREE.MeshBasicMaterial({ color: 0xff3344, side: THREE.DoubleSide }))
    fade(pit.material, 0.15, 400)
    pit.position.y = -80
    root.add(pit)
    const G0 = await sim(S(c, 'strat'), B(c, 'hard'))
    if (!G0 || !x.alive()) return
    const n = Math.min(G0.length, N(c, 'count'))
    const G = G0.slice(0, n)
    const pos = new Float32Array(n * 3)
    const col = new Float32Array(n * 3)
    G.forEach((g, i) => {
      const cc = g > 6 ? new THREE.Color(0xff3344) : heat((g - 2) / 4)
      col.set([cc.r, cc.g, cc.b], i * 3)
    })
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
    root.add(new THREE.Points(geo, new THREE.PointsMaterial({ size: N(c, 'size'), vertexColors: true })))
    const d = new Array(8).fill(0)
    for (const g of G) d[Math.min(7, g)]++
    x.info(
      `${d
        .slice(1, 7)
        .map((v, i) => `${i + 1}: ${v}`)
        .join('  ')}  fail: ${d[7]} <button id="replay">Replay</button>`
    )
    let start = performance.now()
    ;(document.getElementById('replay') as HTMLElement).addEventListener('click', () => (start = performance.now()))
    const sp = N(c, 'speed')
    tick = now => {
      const T = ((now - start) / 1000) * sp
      if (B(c, 'loop') && T > 7) start = now + 1200 / sp
      for (let i = 0; i < n; i++) {
        const g = G[i]
        const ang = i * 2.39996
        const delay = (i % 300) / 150
        const k = clamp((T - delay) / (0.6 * Math.min(g, 7)))
        const e = 1 - (1 - k) ** 3
        const r = Math.min(g, 6) * 22 * e
        let y = Math.sin(e * Math.PI) * 30 * (1 - e * 0.2)
        if (g > 6 && k >= 1) y = -80 + Math.sin(T * 3 + i) * 2
        else if (g > 6) y -= e * 60
        pos.set([Math.cos(ang) * r, y, Math.sin(ang) * r], i * 3)
      }
      geo.attributes.position.needsUpdate = true
    }
  }
}

// ---------- 10. keyboard sculpture ----------
const LAYOUTS: Record<string, string[]> = { qwerty: ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'], alphabet: ['abcdefghi', 'jklmnopqr', 'stuvwxyz'], frequency: [] }
const viewKeyboard: View = {
  name: 'Keyboard',
  desc: 'keys as pillars, height = how useful a letter is for the remaining answers',
  cam: [0, 130, 140],
  target: [0, 10, 0],
  knobs: [
    { k: 'fb', l: 'Feedback', t: 'text', v: '', w: 24 },
    { k: 'layout', l: 'Layout', t: 'sel', o: Object.keys(LAYOUTS), v: 'qwerty' },
    { k: 'metric', l: 'Height', t: 'sel', o: ['split f·(n−f)', 'frequency'], v: 'split f·(n−f)' },
    { k: 'scale', l: 'Scale', t: 'num', min: 10, max: 120, step: 5, v: 60 },
    { k: 'colour', l: 'Colour', t: 'sel', o: ['known state', 'usefulness only'], v: 'known state' }
  ],
  build(c, x) {
    let rows = LAYOUTS[S(c, 'layout')]
    if (!rows.length) {
      const f = 'abcdefghijklmnopqrstuvwxyz'.split('').sort((a, b) => answers.filter(w => w.includes(b)).length - answers.filter(w => w.includes(a)).length)
      rows = [f.slice(0, 10).join(''), f.slice(10, 19).join(''), f.slice(19).join('')]
    }
    let cands = answers
    const state: Record<string, number> = {}
    for (const [g, p] of parseFb(S(c, 'fb'))) {
      cands = cands.filter(w => feedback(g, w) === p)
      digits(p).forEach((d, i) => (state[g[i]] = Math.max(state[g[i]] ?? -1, d)))
    }
    const n = cands.length || 1
    const keys: THREE.Mesh[] = []
    const target: number[] = []
    let best: THREE.Mesh | null = null
    let bv = -1
    const geo = barGeo(8, 8)
    const prev = memo.keyboard ?? []
    const known = S(c, 'colour') === 'known state'
    rows.forEach((r, ri) =>
      r.split('').forEach((ch, ci) => {
        const f = cands.filter(w => w.includes(ch)).length
        const v = S(c, 'metric') === 'frequency' ? f / n : (f * (n - f)) / ((n * n) / 4)
        const mat = new THREE.MeshStandardMaterial({ color: known && ch in state ? TILE[state[ch]] : heat(v) })
        if (known && state[ch] > 0) {
          mat.emissive = new THREE.Color(TILE[state[ch]])
          mat.emissiveIntensity = 0.4
        }
        const m = new THREE.Mesh(geo, mat)
        m.position.set((ci - r.length / 2) * 10 + ri * 3, 0, (ri - 1) * 11)
        m.userData.self = true
        m.userData.ch = ch
        m.userData.i = keys.length
        m.userData.info = `${ch.toUpperCase()}: in ${f} of ${n} answers · ${(v * 100).toFixed(0)}%`
        const l = label(ch.toUpperCase(), 5)
        m.userData.l = l
        root.add(m, l)
        target.push(Math.max(0.5, v * N(c, 'scale')))
        m.scale.y = prev[keys.length] ?? 0.5
        keys.push(m)
        if (!(ch in state) && v > bv) {
          bv = v
          best = m
        }
      })
    )
    pickables = keys
    hover = h => h.object.userData.info
    x.info(`${cands.length} answers left · most useful new letter: ${(best as THREE.Mesh | null)?.userData.ch.toUpperCase() ?? '—'}`)
    const t0 = performance.now()
    tick = now => {
      memo.keyboard = keys.map((m, i) => {
        if (now - t0 > i * 25) m.scale.y += (target[i] - m.scale.y) * 0.1
        const hov = m === hovObj
        const s = hov ? 1.15 + 0.08 * Math.sin(now / 90) : 1
        m.scale.x = s
        m.scale.z = s
        const lift = m === best ? 3 + 2 * Math.sin(now / 250) : 0
        m.position.y = lift * 0.3
        ;(m.userData.l as THREE.Sprite).position.set(m.position.x, m.scale.y + 4 + lift, m.position.z)
        return m.scale.y
      })
    }
  }
}

// ---------- 11. wordle day timeline ----------
const START = new Date(2021, 5, 19).getTime()
const TODAY = Math.floor((Date.now() - START) / 864e5)
const viewTimeline: View = {
  name: 'Timeline',
  desc: "the app's daily word for each day since 2021-06-19, height = guesses",
  cam: [0, 120, 360],
  knobs: [
    { k: 'days', l: 'Last days', t: 'num', min: 30, max: TODAY + 1, step: 10, v: TODAY + 1 },
    { k: 'shape', l: 'Shape', t: 'sel', o: ['helix', 'line', 'spiral'], v: 'helix' },
    { k: 'metric', l: 'Guesses by', t: 'sel', o: ['average of strategies', ...SIM_IDS], v: 'average of strategies' },
    { k: 'window', l: 'Rolling days', t: 'num', min: 1, max: 120, v: 30 },
    { k: 'speed', l: 'Draw speed', t: 'num', min: 0.2, max: 5, step: 0.1, v: 1 }
  ],
  async build(c, x) {
    const m = S(c, 'metric')
    const all = (await Promise.all((m === 'average of strategies' ? SIM_IDS.filter(i => i !== 'random') : [m]).map(id => sim(id)))).filter(Boolean) as number[][]
    if (!x.alive() || !all.length) return
    const avg = answers.map((_, a) => all.reduce((s, g) => s + g[a], 0) / all.length)
    const from = Math.max(0, TODAY + 1 - N(c, 'days'))
    const D = TODAY + 1 - from
    const word = (d: number) => (d * 7919) % answers.length
    const shape = S(c, 'shape')
    const at = (i: number, y: number) => {
      if (shape === 'line') return new THREE.Vector3((i / D) * 600 - 300, y, 0)
      if (shape === 'spiral') {
        const r = 20 + (i / D) * 180
        return new THREE.Vector3(Math.cos(i * 0.05) * r, y, Math.sin(i * 0.05) * r)
      }
      return new THREE.Vector3(Math.cos(i * 0.05) * 120, y + (i / D) * 200 - 100, Math.sin(i * 0.05) * 120)
    }
    const inst = new Inst(new THREE.SphereGeometry(1.4, 8, 6), D, false, 400)
    const sp = N(c, 'speed')
    const per = Math.min(4, 3000 / D) / sp
    const pts: THREE.Vector3[] = []
    const W = N(c, 'window')
    for (let i = 0; i < D; i++) {
      const d = from + i
      const v = avg[word(d)]
      const p = at(i, (v - 3.5) * 12)
      inst.set(i, p.x, p.y, p.z, 1, 1, 1, d === TODAY ? new THREE.Color(0xffd400) : heat((v - 3) / 1.5), i * per)
      let s = 0
      let k = 0
      for (let j = Math.max(from, d - W / 2); j < Math.min(TODAY + 1, d + W / 2); j++) {
        s += avg[word(j)]
        k++
      }
      pts.push(at(i, (s / Math.max(1, k) - 3.5) * 12 + 8))
    }
    root.add(inst.mesh)
    const lg = new THREE.BufferGeometry().setFromPoints(pts)
    lg.setDrawRange(0, 0)
    root.add(new THREE.Line(lg, new THREE.LineBasicMaterial({ color: 0x88ccff })))
    const tm = new THREE.Mesh(new THREE.SphereGeometry(4), new THREE.MeshBasicMaterial({ color: 0xffd400 }))
    tm.position.copy(at(D - 1, (avg[word(TODAY)] - 3.5) * 12))
    tm.userData.self = true
    root.add(tm)
    pickables = [inst.mesh, tm]
    const t0 = performance.now()
    tick = now => {
      lg.setDrawRange(0, Math.floor((now - t0) / per))
      tm.visible = now - t0 > D * per
      tm.scale.setScalar(1 + 0.35 * Math.sin(now / 200))
    }
    hover = h => {
      const i = h.object === tm ? D - 1 : (h.instanceId as number)
      const d = from + i
      const dt = new Date(START + d * 864e5).toISOString().slice(0, 10)
      return `${dt} · ${answers[word(d)].toUpperCase()}\n${avg[word(d)].toFixed(2)} guesses`
    }
    x.info(`${D} days · today ${answers[word(TODAY)].toUpperCase()}`)
  }
}

// ---------- router + panel ----------
const VIEWS: Record<string, View> = {
  tree: viewTree,
  graph: viewGraph,
  skyline: viewSkyline,
  towers: viewTowers,
  landscape: viewLandscape,
  ribbon: viewRibbon,
  compare: viewCompare,
  clusters: viewClusters,
  arena: viewArena,
  keyboard: viewKeyboard,
  timeline: viewTimeline
}
const nav = document.getElementById('nav') as HTMLElement
const panel = document.getElementById('panel') as HTMLElement
for (const [k, v] of Object.entries(VIEWS)) {
  const a = document.createElement('a')
  a.href = `#${k}`
  a.textContent = v.name
  a.dataset.k = k
  nav.appendChild(a)
}
const spin = document.createElement('label')
spin.className = 'spin'
spin.innerHTML = `<input type="checkbox" id="spin"${localStorage.getItem('wl3d-spin') === '1' ? ' checked' : ''}> Spin`
nav.appendChild(spin)
const spinBox = document.getElementById('spin') as HTMLInputElement
const applySpin = () => {
  controls.autoRotate = spinBox.checked
  localStorage.setItem('wl3d-spin', spinBox.checked ? '1' : '0')
}
spinBox.addEventListener('change', applySpin)
applySpin()
const back = document.createElement('a')
back.href = BASE
back.textContent = '← App'
nav.appendChild(back)

let gen = 0
let current = ''
function parseHash() {
  const [id, q = ''] = location.hash.slice(1).split('?')
  return { id: id in VIEWS ? id : 'tree', q: new URLSearchParams(q) }
}
function knobsOf(v: View) {
  return typeof v.knobs === 'function' ? v.knobs() : v.knobs
}
function cfgFor(v: View, q: URLSearchParams): Cfg {
  const c: Cfg = {}
  for (const k of knobsOf(v)) {
    const s = q.get(k.k)
    c[k.k] = s === null ? k.v : k.t === 'num' ? clamp(Number(s), k.min, k.max) : k.t === 'bool' ? s === '1' : s
  }
  return c
}
function writeHash(id: string, v: View, c: Cfg) {
  const q = new URLSearchParams()
  for (const k of knobsOf(v)) if (c[k.k] !== k.v) q.set(k.k, k.t === 'bool' ? (c[k.k] ? '1' : '0') : String(c[k.k]))
  const s = q.toString()
  history.replaceState(null, '', `#${id}${s ? `?${s}` : ''}`)
}
async function rebuild(id: string, v: View, c: Cfg) {
  const g = ++gen
  scene.remove(root)
  root = new THREE.Group()
  scene.add(root)
  pickables = []
  hover = null
  onClick = null
  tick = null
  hovObj = null
  hovMesh = null
  growing.clear()
  fades.length = 0
  insts = []
  const info = document.getElementById('info') as HTMLElement
  info.innerHTML = '…'
  await v.build(c, { info: h => g === gen && (info.innerHTML = h) && undefined, alive: () => g === gen })
  writeHash(id, v, c)
}
function renderPanel(id: string, v: View, c: Cfg) {
  panel.innerHTML = `<div class="hd"><b>${v.name}</b> <button id="rst">Reset</button></div><small>${v.desc}</small><div class="knobs"></div><div id="info"></div>`
  const box = panel.querySelector('.knobs') as HTMLElement
  let timer = 0
  const changed = (k: string, val: string | number | boolean, wait = 0) => {
    c[k] = val
    clearTimeout(timer)
    timer = window.setTimeout(() => rebuild(id, v, c), wait)
  }
  for (const k of knobsOf(v)) {
    const l = document.createElement('label')
    l.textContent = k.l
    let el: HTMLInputElement | HTMLSelectElement
    if (k.t === 'sel') {
      el = document.createElement('select')
      el.innerHTML = k.o.map(o => `<option${o === c[k.k] ? ' selected' : ''}>${o}</option>`).join('')
      el.addEventListener('change', () => changed(k.k, el.value))
    } else if (k.t === 'bool') {
      el = document.createElement('input')
      el.type = 'checkbox'
      el.checked = !!c[k.k]
      el.addEventListener('change', () => changed(k.k, (el as HTMLInputElement).checked))
    } else if (k.t === 'num') {
      el = document.createElement('input')
      el.type = 'range'
      el.min = String(k.min)
      el.max = String(k.max)
      el.step = String(k.step ?? 1)
      el.value = String(c[k.k])
      const out = document.createElement('output')
      out.textContent = String(c[k.k])
      el.addEventListener('input', () => {
        out.textContent = el.value
        changed(k.k, Number(el.value), 250)
      })
      l.append(el, out)
      box.appendChild(l)
      continue
    } else {
      el = document.createElement('input')
      el.value = String(c[k.k])
      el.size = k.w ?? 10
      if (k.k === 'fb') el.placeholder = 'salet 00120, crony 20000'
      el.addEventListener('input', () => changed(k.k, el.value, 350))
    }
    l.appendChild(el)
    box.appendChild(l)
  }
  ;(document.getElementById('rst') as HTMLElement).addEventListener('click', () => {
    history.replaceState(null, '', `#${id}`)
    route(true)
  })
}
function route(force = false) {
  const { id, q } = parseHash()
  if (id === current && !force) return
  current = id
  const v = VIEWS[id]
  nav.querySelectorAll('a').forEach(a => a.classList.toggle('on', (a as HTMLElement).dataset.k === id))
  camera.position.set(...v.cam)
  controls.target.set(...(v.target ?? [0, 0, 0]))
  const c = cfgFor(v, q)
  renderPanel(id, v, c)
  rebuild(id, v, c)
}
addEventListener('hashchange', () => route())
route()
