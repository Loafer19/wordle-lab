// Experimental 3D views for Wordle Lab. Standalone Vite page: /lab3d/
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

function feedback(g: string, a: string) {
  const res = [0, 0, 0, 0, 0],
    cnt: Record<string, number> = {}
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
function bestGuess(c: string[]) {
  if (c.length <= 2) return c[0]
  let b = c[0],
    bh = -1
  for (const w of c) {
    const h = entropy(w, c)
    if (h > bh) {
      bh = h
      b = w
    }
  }
  return b
}

// ---------- shared scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(devicePixelRatio)
renderer.setSize(innerWidth, innerHeight)
document.body.appendChild(renderer.domElement)
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 5000)
const controls = new OrbitControls(camera, renderer.domElement)
controls.enableDamping = true
let scene = new THREE.Scene()
let tick: ((t: number) => void) | null = null
let pickables: THREE.Object3D[] = []
let hover: ((o: THREE.Intersection) => string | null) | null = null
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
})
const ray = new THREE.Raycaster(),
  mouse = new THREE.Vector2(),
  tip = document.getElementById('tip')!
addEventListener('pointermove', e => {
  mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1)
  ray.setFromCamera(mouse, camera)
  const hit = hover && ray.intersectObjects(pickables, false)[0]
  const txt = hit ? hover!(hit) : null
  tip.style.display = txt ? 'block' : 'none'
  if (txt) {
    tip.textContent = txt
    tip.style.left = e.clientX + 14 + 'px'
    tip.style.top = e.clientY + 14 + 'px'
  }
})
renderer.setAnimationLoop(t => {
  tick?.(t)
  controls.update()
  renderer.render(scene, camera)
})
const panel = document.getElementById('panel')!
function fresh(cam: [number, number, number], target: [number, number, number] = [0, 0, 0]) {
  scene = new THREE.Scene()
  scene.background = new THREE.Color(0x0b0f17)
  scene.fog = new THREE.Fog(0x0b0f17, 400, 2500)
  scene.add(new THREE.AmbientLight(0xffffff, 0.6))
  const d = new THREE.DirectionalLight(0xffffff, 1.4)
  d.position.set(200, 400, 300)
  scene.add(d)
  camera.position.set(...cam)
  controls.target.set(...target)
  tick = null
  pickables = []
  hover = null
  onClick = null
  panel.innerHTML = ''
}
function label(text: string, size = 8, color = '#fff') {
  const c = document.createElement('canvas'),
    x = c.getContext('2d')!
  x.font = 'bold 48px system-ui'
  c.width = Math.ceil(x.measureText(text).width) + 16
  c.height = 64
  x.font = 'bold 48px system-ui'
  x.fillStyle = color
  x.textBaseline = 'middle'
  x.fillText(text, 8, 34)
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthWrite: false }))
  s.scale.set((size * c.width) / c.height, size, 1)
  return s
}
const heat = (t: number) => new THREE.Color().setHSL(0.66 - 0.66 * Math.min(1, Math.max(0, t)), 0.8, 0.55)

// ---------- 1. strategy tree ----------
function viewTree() {
  fresh([0, 260, 420])
  panel.innerHTML = `<b>Strategy tree</b> — opener → feedback groups → max-entropy 2nd guess → groups<br>Opener <input id="op" value="salet" size="6"> <label><input type="checkbox" id="d2" checked> depth 2</label><br><small>Sphere size = group size, colour = remaining count, green = solved</small>`
  const build = () => {
    for (const o of [...scene.children]) if (o.userData.tree) scene.remove(o)
    pickables = []
    const op = (document.getElementById('op') as HTMLInputElement).value.toLowerCase().trim()
    if (op.length !== 5) return
    const deep = (document.getElementById('d2') as HTMLInputElement).checked
    const root = new THREE.Group()
    root.userData.tree = true
    scene.add(root)
    const mat = (n: number) => new THREE.MeshStandardMaterial({ color: n === 1 ? 0x538d4e : heat(Math.log(n) / Math.log(200)) })
    const geo = new THREE.SphereGeometry(1, 16, 12)
    const node = (pos: THREE.Vector3, n: number, info: string) => {
      const m = new THREE.Mesh(geo, mat(n))
      m.position.copy(pos)
      m.scale.setScalar(1.5 + Math.sqrt(n) * 0.9)
      m.userData.info = info
      root.add(m)
      pickables.push(m)
      return m
    }
    const line = (a: THREE.Vector3, b: THREE.Vector3, o = 0.25) =>
      root.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), new THREE.LineBasicMaterial({ color: 0x8899bb, transparent: true, opacity: o })))
    const top = new THREE.Vector3(0, 120, 0)
    node(top, answers.length, `${op.toUpperCase()} · ${answers.length} answers · H=${entropy(op, answers).toFixed(2)} bits`)
    const l = label(op.toUpperCase(), 10)
    l.position.set(0, 140, 0)
    root.add(l)
    const gs = [...groups(op, answers).entries()].sort((a, b) => b[1].length - a[1].length)
    gs.forEach(([p, ws], i) => {
      const ang = i * 2.39996,
        r = 30 + 6 * Math.sqrt(i) * 6
      const pos = new THREE.Vector3(Math.cos(ang) * r, 40, Math.sin(ang) * r)
      line(top, pos)
      const g2 = ws.length > 1 ? bestGuess(ws) : ws[0]
      node(pos, ws.length, `${emoji(p)} → ${ws.length}\nnext: ${g2.toUpperCase()}\n${ws.slice(0, 12).join(' ')}${ws.length > 12 ? ' …' : ''}`)
      if (!deep || ws.length < 2) return
      const sub = [...groups(g2, ws).entries()]
      sub.forEach(([p2, w2], j) => {
        const a2 = ang + (j - sub.length / 2) * 0.12,
          r2 = r + 25 + Math.sqrt(ws.length) * 2
        const q = new THREE.Vector3(Math.cos(a2) * r2, -20 - w2.length * 2, Math.sin(a2) * r2)
        line(pos, q, 0.15)
        node(q, w2.length, `${emoji(p)} ${g2.toUpperCase()} ${emoji(p2)} → ${w2.length}\n${w2.slice(0, 12).join(' ')}`)
      })
    })
  }
  hover = h => h.object.userData.info ?? null
  document.getElementById('op')!.addEventListener('change', build)
  document.getElementById('d2')!.addEventListener('change', build)
  build()
}

// ---------- 2. word graph ----------
function viewGraph() {
  fresh([0, 0, 700])
  panel.innerHTML = `<b>Word graph</b> — answers linked when they differ in one letter (Hamming 1)<br>Highlight <input id="hl" placeholder="word" size="6"> <small>clusters = trap families like _IGHT, _ATCH</small>`
  const N = answers.length,
    idx = new Map(answers.map((w, i) => [w, i]))
  const edges: [number, number][] = []
  const bucket = new Map<string, number[]>()
  answers.forEach((w, i) => {
    for (let k = 0; k < 5; k++) {
      const key = w.slice(0, k) + '_' + w.slice(k + 1)
      let a = bucket.get(key)
      if (!a) bucket.set(key, (a = []))
      a.push(i)
    }
  })
  for (const a of bucket.values()) for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) edges.push([a[i], a[j]])
  const deg = new Array(N).fill(0)
  for (const [a, b] of edges) {
    deg[a]++
    deg[b]++
  }
  const P = new Float32Array(N * 3).map(() => (Math.random() - 0.5) * 600),
    V = new Float32Array(N * 3)
  const pg = new THREE.BufferGeometry()
  pg.setAttribute('position', new THREE.BufferAttribute(P, 3))
  const col = new Float32Array(N * 3)
  answers.forEach((_, i) => {
    const c = heat(deg[i] / 10)
    col.set([c.r, c.g, c.b], i * 3)
  })
  pg.setAttribute('color', new THREE.BufferAttribute(col, 3))
  const pts = new THREE.Points(pg, new THREE.PointsMaterial({ size: 5, vertexColors: true }))
  scene.add(pts)
  const lp = new Float32Array(edges.length * 6),
    lg = new THREE.BufferGeometry()
  lg.setAttribute('position', new THREE.BufferAttribute(lp, 3))
  scene.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x6688cc, transparent: true, opacity: 0.25 })))
  pickables = [pts]
  ray.params.Points = { threshold: 4 }
  hover = h => {
    const i = h.index!
    return `${answers[i].toUpperCase()} · ${deg[i]} neighbours`
  }
  const hlMesh = new THREE.Mesh(new THREE.SphereGeometry(8), new THREE.MeshBasicMaterial({ color: 0xffd400 }))
  hlMesh.visible = false
  scene.add(hlMesh)
  let hl = -1
  document.getElementById('hl')!.addEventListener('input', e => {
    hl = idx.get((e.target as HTMLInputElement).value.toLowerCase()) ?? -1
  })
  let it = 0
  tick = () => {
    if (it < 400) {
      it++
      const S = 24 // sampled repulsion
      for (let i = 0; i < N; i++)
        for (let s = 0; s < S; s++) {
          const j = (Math.random() * N) | 0
          if (i === j) continue
          const dx = P[i * 3] - P[j * 3],
            dy = P[i * 3 + 1] - P[j * 3 + 1],
            dz = P[i * 3 + 2] - P[j * 3 + 2]
          const d2 = dx * dx + dy * dy + dz * dz + 1,
            f = ((N / S) * 0.6) / d2
          V[i * 3] += dx * f
          V[i * 3 + 1] += dy * f
          V[i * 3 + 2] += dz * f
        }
      for (const [a, b] of edges)
        for (let k = 0; k < 3; k++) {
          const d = (P[b * 3 + k] - P[a * 3 + k]) * 0.02
          V[a * 3 + k] += d
          V[b * 3 + k] -= d
        }
      for (let i = 0; i < N * 3; i++) {
        V[i] -= P[i] * 0.0015
        V[i] *= 0.8
        P[i] += V[i]
      }
      edges.forEach(([a, b], e) => {
        lp.set(P.subarray(a * 3, a * 3 + 3), e * 6)
        lp.set(P.subarray(b * 3, b * 3 + 3), e * 6 + 3)
      })
      pg.attributes.position.needsUpdate = true
      lg.attributes.position.needsUpdate = true
      pg.computeBoundingSphere()
    }
    hlMesh.visible = hl >= 0
    if (hl >= 0) hlMesh.position.set(P[hl * 3], P[hl * 3 + 1], P[hl * 3 + 2])
  }
}

// ---------- 3. strategy skyline ----------
async function viewSkyline() {
  fresh([-300, 260, 420], [0, 0, 0])
  const ids = ['optimal', 'entropy-all', 'minimax-all', 'expsize-all', 'singleton-all', 'staged-adaptive', 'entropy-cand', 'freqbal-cand', 'freqpos-cand', 'freq-cand', 'random']
  panel.innerHTML = `<b>Strategy skyline</b> — every answer × every strategy, height = guesses to solve<br><small>Answers sorted by average difficulty (left easy → right hard). Red = fail (&gt;6)</small>`
  const data = await Promise.all(
    ids.map(id =>
      fetch(`${BASE}sim/${id}.json`)
        .then(r => r.json())
        .then(j => j.guesses as number[])
        .catch(() => null)
    )
  )
  const rows = ids.map((id, i) => ({ id, g: data[i] })).filter(r => r.g) as { id: string; g: number[] }[]
  const N = answers.length
  const avg = answers.map((_, a) => rows.reduce((s, r) => s + r.g[a], 0) / rows.length)
  const order = answers.map((_, i) => i).sort((a, b) => avg[a] - avg[b])
  const W = 0.35,
    D = 14
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(W, 1, D * 0.8), new THREE.MeshStandardMaterial(), rows.length * N)
  const m4 = new THREE.Matrix4()
  let k = 0
  rows.forEach((r, ri) =>
    order.forEach((a, x) => {
      const h = r.g[a] * 6
      m4.makeScale(1, h, 1).setPosition((x - N / 2) * W, h / 2, (ri - rows.length / 2) * D)
      mesh.setMatrixAt(k, m4)
      mesh.setColorAt(k, r.g[a] > 6 ? new THREE.Color(0xff3344) : heat((r.g[a] - 2) / 4))
      mesh.userData[k] = [ri, a]
      k++
    })
  )
  scene.add(mesh)
  pickables = [mesh]
  rows.forEach((r, ri) => {
    const l = label(r.id, 6)
    l.position.set((-N / 2) * W - 40, 4, (ri - rows.length / 2) * D)
    scene.add(l)
  })
  hover = h => {
    const [ri, a] = mesh.userData[h.instanceId!]
    return `${rows[ri].id}\n${answers[a].toUpperCase()} → ${rows[ri].g[a]} guesses`
  }
}

// ---------- 4. letter-position towers ----------
function viewTowers() {
  fresh([180, 150, 140], [0, 30, 0])
  panel.innerHTML = `<b>Letter towers</b> — 5 positions × 26 letters, height = how many remaining answers have that letter there<br>Feedback <input id="fb" placeholder="salet 00120, crony 20000" size="26"><br><small>Pattern digits: 0 gray, 1 yellow, 2 green. Hover a tower</small>`
  const A = 'abcdefghijklmnopqrstuvwxyz'
  const grp = new THREE.Group()
  scene.add(grp)
  for (let p = 0; p < 5; p++) {
    const l = label(String(p + 1), 8)
    l.position.set((p - 2) * 14, 2, 70)
    scene.add(l)
  }
  A.split('').forEach((c, i) => {
    const l = label(c.toUpperCase(), 5, '#9ab')
    l.position.set(-44, 2, (i - 12.5) * 5)
    scene.add(l)
  })
  const geo = new THREE.BoxGeometry(10, 1, 4)
  const bars: THREE.Mesh[] = []
  for (let p = 0; p < 5; p++)
    for (let i = 0; i < 26; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial())
      m.position.set((p - 2) * 14, 0, (i - 12.5) * 5)
      grp.add(m)
      bars.push(m)
    }
  pickables = bars
  let target = new Array(130).fill(0),
    cur = new Array(130).fill(0),
    cands = answers
  const apply = () => {
    cands = answers
    const v = (document.getElementById('fb') as HTMLInputElement).value.toLowerCase()
    for (const m of v.matchAll(/([a-z]{5})\s+([012]{5})/g)) {
      const pat = m[2].split('').reduce((s, d, i) => s + +d * 3 ** i, 0)
      cands = cands.filter(w => feedback(m[1], w) === pat)
    }
    const cnt = new Array(130).fill(0)
    for (const w of cands) for (let p = 0; p < 5; p++) cnt[p * 26 + A.indexOf(w[p])]++
    const mx = Math.max(1, ...cnt)
    target = cnt.map(c => (c / mx) * 80)
    bars.forEach((b, j) => {
      b.userData.n = cnt[j]
      ;(b.material as THREE.MeshStandardMaterial).color = cnt[j] ? heat(cnt[j] / mx) : new THREE.Color(0x222833)
    })
  }
  hover = h => {
    const j = bars.indexOf(h.object as THREE.Mesh)
    return `${A[j % 26].toUpperCase()} at ${Math.floor(j / 26) + 1}: ${bars[j].userData.n} of ${cands.length}`
  }
  document.getElementById('fb')!.addEventListener('input', apply)
  apply()
  tick = () =>
    bars.forEach((b, j) => {
      cur[j] += (target[j] - cur[j]) * 0.1
      const h = Math.max(0.3, cur[j])
      b.scale.y = h
      b.position.y = h / 2
    })
}

// ---------- 5. entropy landscape ----------
function viewLandscape() {
  fresh([0, 220, 300])
  panel.innerHTML = `<b>Entropy landscape</b> — every allowed opener on a grid by first two letters; height = expected bits vs all answers<br><small>Peaks = great openers. Computing on first open takes a few seconds</small>`
  const pool = [...answers, ...allowed]
  const A = 'abcdefghijklmnopqrstuvwxyz'
  const cells = new Map<string, string[]>()
  for (const w of pool) {
    const k = w.slice(0, 2)
    let a = cells.get(k)
    if (!a) cells.set(k, (a = []))
    a.push(w)
  }
  const sample = answers.filter((_, i) => i % 3 === 0) // speed: ~770 answers
  const best = new Map<string, [string, number]>()
  const keys = [...cells.keys()]
  let ki = 0
  const geo = new THREE.BoxGeometry(6, 1, 6)
  const meshes: THREE.Mesh[] = []
  hover = h => h.object.userData.info
  tick = () => {
    const t0 = performance.now()
    while (ki < keys.length && performance.now() - t0 < 25) {
      const k = keys[ki++]
      let bw = '',
        bh = 0
      for (const w of cells.get(k)!) {
        const e = entropy(w, sample)
        if (e > bh) {
          bh = e
          bw = w
        }
      }
      best.set(k, [bw, bh])
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: heat((bh - 3) / 3) }))
      const h = Math.max(0.5, (bh - 2) * 25)
      m.scale.y = h
      m.position.set((A.indexOf(k[0]) - 12.5) * 7, h / 2, (A.indexOf(k[1]) - 12.5) * 7)
      m.userData.info = `${k.toUpperCase()}… best: ${bw.toUpperCase()} · ${bh.toFixed(2)} bits · ${cells.get(k)!.length} words`
      scene.add(m)
      meshes.push(m)
      pickables = meshes
    }
  }
}

// ---------- shared extras ----------
let onClick: ((o: THREE.Intersection) => void) | null = null
addEventListener('click', e => {
  if (!onClick || (e.target as HTMLElement).tagName !== 'CANVAS') return
  mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1)
  ray.setFromCamera(mouse, camera)
  const hit = ray.intersectObjects(pickables, false)[0]
  if (hit) onClick(hit)
})
const SIM_IDS = ['optimal', 'entropy-all', 'minimax-all', 'expsize-all', 'singleton-all', 'staged-adaptive', 'entropy-cand', 'freqbal-cand', 'freqpos-cand', 'freq-cand', 'random']
const simCache = new Map<string, Promise<number[] | null>>()
const sim = (id: string) => {
  if (!simCache.has(id))
    simCache.set(
      id,
      fetch(`${BASE}sim/${id}.json`)
        .then(r => r.json())
        .then(j => j.guesses as number[])
        .catch(() => null)
    )
  return simCache.get(id)!
}
const opts = (sel: string) => SIM_IDS.map(i => `<option${i === sel ? ' selected' : ''}>${i}</option>`).join('')
const $ = <T extends HTMLElement = HTMLInputElement>(id: string) => document.getElementById(id) as T
const parseFb = (v: string) => {
  const out: [string, number][] = []
  for (const m of v.toLowerCase().matchAll(/([a-z]{5})\s+([012]{5})/g)) out.push([m[1], m[2].split('').reduce((s, d, i) => s + +d * 3 ** i, 0)])
  return out
}
const TILE = [0x3a3a3c, 0xc9b458, 0x538d4e]

// ---------- 6. solve path ribbon ----------
function viewRibbon() {
  fresh([70, 30, 110], [0, -25, 0])
  panel.innerHTML = `<b>Solve path ribbon</b> — one game, each guess a layer, max-entropy among candidates<br>Answer <input id="ans" value="knoll" size="6"> opener <input id="op" value="salet" size="6"><br>Step <input id="st" type="range" min="1" max="6" value="6"> <span id="stv"></span><br><small>Glowing tiles = green/yellow, side column = candidates left</small>`
  let layers: THREE.Group[] = []
  const build = () => {
    for (const l of layers) scene.remove(l)
    layers = []
    pickables = []
    const ans = $('ans').value.toLowerCase().trim()
    let g = $('op').value.toLowerCase().trim()
    if (ans.length !== 5 || g.length !== 5) return
    let c = answers
    const geo = new THREE.BoxGeometry(9, 2, 9)
    for (let t = 0; t < 10; t++) {
      const p = feedback(g, ans)
      const next = c.filter(w => feedback(g, w) === p)
      const grp = new THREE.Group()
      grp.position.y = -t * 14
      digits(p).forEach((d, i) => {
        const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: TILE[d], emissive: d ? TILE[d] : 0, emissiveIntensity: d ? 0.7 : 0 }))
        m.position.x = (i - 2) * 11
        m.userData.info = `#${t + 1} ${g.toUpperCase()} ${emoji(p)}\n${c.length} → ${next.length} left`
        grp.add(m)
        pickables.push(m)
        const l = label(g[i].toUpperCase(), 6)
        l.position.set((i - 2) * 11, 3, 0)
        grp.add(l)
      })
      const h = Math.max(0.5, Math.log2(next.length + 1) * 3)
      const col = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.5, h), new THREE.MeshStandardMaterial({ color: heat(Math.log(next.length + 1) / Math.log(300)) }))
      col.position.set(36, h / 2 - 1, 0)
      grp.add(col)
      const cl = label(String(next.length), 5, '#9ab')
      cl.position.set(36, h + 3, 0)
      grp.add(cl)
      scene.add(grp)
      layers.push(grp)
      if (p === 242) break
      c = next
      g = bestGuess(c)
    }
    $('st').max = String(layers.length)
    $('st').value = String(layers.length)
    scrub()
  }
  const scrub = () => {
    const n = +$('st').value
    $('stv').textContent = `${n} / ${layers.length}`
    layers.forEach((l, i) => (l.visible = i < n))
  }
  hover = h => h.object.userData.info ?? null
  $('ans').addEventListener('change', build)
  $('op').addEventListener('change', build)
  $('st').addEventListener('input', scrub)
  let t0 = 0
  tick = t => {
    if (!t0) t0 = t
    layers.forEach((l, i) => (l.rotation.y = Math.sin(t / 1500 + i * 0.5) * 0.15))
  }
  build()
}

// ---------- 7. strategy compare ----------
function viewCompare() {
  fresh([0, 260, 330])
  panel.innerHTML = `<b>Strategy compare</b> — every answer on a spiral, A bar vs B bar<br>A <select id="sa">${opts('optimal')}</select> B <select id="sb">${opts('freqbal-cand')}</select><br><small>Bright = B worse, blue = B better, dim = same</small><div id="cmp"></div>`
  let mesh: THREE.InstancedMesh | null = null
  const build = async () => {
    const [a, b] = await Promise.all([sim($('sa' as never).value), sim($('sb' as never).value)])
    if (!a || !b) return
    if (mesh) scene.remove(mesh)
    const N = answers.length
    mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1.6, 1, 1.6), new THREE.MeshStandardMaterial(), N * 2)
    const m4 = new THREE.Matrix4()
    let worse = 0,
      better = 0
    for (let i = 0; i < N; i++) {
      const ang = i * 2.39996,
        r = 3 * Math.sqrt(i)
      const x = Math.cos(ang) * r,
        z = Math.sin(ang) * r
      const d = b[i] - a[i]
      if (d > 0) worse++
      if (d < 0) better++
      ;[a[i], b[i]].forEach((g, k) => {
        const h = g * 5
        m4.makeScale(1, h, 1).setPosition(x + (k ? 0.9 : -0.9), h / 2, z)
        mesh!.setMatrixAt(i * 2 + k, m4)
        const c = d === 0 ? new THREE.Color(k ? 0x444c5c : 0x2a3140) : d > 0 ? new THREE.Color(k ? 0xff4455 : 0x664444) : new THREE.Color(k ? 0x44aaff : 0x334466)
        mesh!.setColorAt(i * 2 + k, c)
      })
    }
    scene.add(mesh)
    pickables = [mesh]
    $('cmp').textContent = `B worse on ${worse}, better on ${better}, same on ${N - worse - better}`
    hover = h => {
      const i = h.instanceId! >> 1
      return `${answers[i].toUpperCase()}\nA ${a[i]} · B ${b[i]}`
    }
  }
  $('sa').addEventListener('change', build)
  $('sb').addEventListener('change', build)
  build()
}

// ---------- 8. word clusters ----------
function viewClusters() {
  fresh([0, 0, 260])
  const REF = ['salet', 'crony', 'dumpy', 'whisk', 'fight', 'bavin', 'glyph', 'zonal']
  panel.innerHTML = `<b>Word clusters</b> — each answer described by its feedback against ${REF.length} probe words, projected to 3D, k-means colours<br><small>Click a point to list its cluster</small><div id="cl" style="max-height:140px;overflow:auto;margin-top:6px"></div>`
  const N = answers.length,
    D = REF.length * 5
  const X = answers.map(w => REF.flatMap(r => digits(feedback(r, w))))
  let s = 7
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1
  const R = [0, 1, 2].map(() => Array.from({ length: D }, rnd))
  const P = X.map(v => R.map(r => v.reduce((a, x, i) => a + x * r[i], 0) * 9))
  const K = 24
  let C = Array.from({ length: K }, (_, k) => [...P[(k * 97) % N]])
  const lab = new Array(N).fill(0)
  for (let it = 0; it < 15; it++) {
    for (let i = 0; i < N; i++) {
      let bk = 0,
        bd = Infinity
      for (let k = 0; k < K; k++) {
        const d = (P[i][0] - C[k][0]) ** 2 + (P[i][1] - C[k][1]) ** 2 + (P[i][2] - C[k][2]) ** 2
        if (d < bd) {
          bd = d
          bk = k
        }
      }
      lab[i] = bk
    }
    C = C.map((c, k) => {
      const m = P.filter((_, i) => lab[i] === k)
      return m.length ? [0, 1, 2].map(d => m.reduce((a, p) => a + p[d], 0) / m.length) : c
    })
  }
  const cen = [0, 1, 2].map(d => P.reduce((a, p) => a + p[d], 0) / N)
  const pos = new Float32Array(N * 3),
    col = new Float32Array(N * 3)
  P.forEach((p, i) => {
    pos.set([p[0] - cen[0], p[1] - cen[1], p[2] - cen[2]], i * 3)
    const c = new THREE.Color().setHSL(lab[i] / K, 0.75, 0.6)
    col.set([c.r, c.g, c.b], i * 3)
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  const pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 3.5, vertexColors: true }))
  scene.add(pts)
  pickables = [pts]
  ray.params.Points = { threshold: 2.5 }
  hover = h => `${answers[h.index!].toUpperCase()} · cluster ${lab[h.index!] + 1}`
  onClick = h => {
    const k = lab[h.index!]
    const ws = answers.filter((_, i) => lab[i] === k)
    $('cl').innerHTML = `<b>Cluster ${k + 1}</b> · ${ws.length} words<br>${ws.join(' ')}`
    for (let i = 0; i < N; i++) {
      const c = new THREE.Color().setHSL(lab[i] / K, 0.75, lab[i] === k ? 0.6 : 0.15)
      col.set([c.r, c.g, c.b], i * 3)
    }
    g.attributes.color.needsUpdate = true
  }
  tick = () => (pts.rotation.y += 0.0015)
}

// ---------- 9. simulation arena ----------
function viewArena() {
  fresh([0, 160, 300], [0, 0, 0])
  panel.innerHTML = `<b>Simulation arena</b> — every answer is a particle; it lands on the ring of its guess count, fails drop into the pit<br>Strategy <select id="sa">${opts('entropy-all')}</select> <button id="go">Replay</button><div id="ar"></div>`
  for (let g = 1; g <= 6; g++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(g * 22, 0.4, 6, 96), new THREE.MeshBasicMaterial({ color: heat((g - 2) / 4) }))
    ring.rotation.x = Math.PI / 2
    scene.add(ring)
    const l = label(String(g), 8)
    l.position.set(g * 22, 4, 0)
    scene.add(l)
  }
  const pit = new THREE.Mesh(new THREE.CylinderGeometry(160, 150, 4, 64, 1, true), new THREE.MeshBasicMaterial({ color: 0xff3344, transparent: true, opacity: 0.15, side: THREE.DoubleSide }))
  pit.position.y = -80
  scene.add(pit)
  const N = answers.length
  const pos = new Float32Array(N * 3),
    col = new Float32Array(N * 3)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  scene.add(new THREE.Points(geo, new THREE.PointsMaterial({ size: 2.5, vertexColors: true })))
  let G: number[] = [],
    start = 0
  const go = async () => {
    const g = await sim($('sa' as never).value)
    if (!g) return
    G = g
    start = 0
    G.forEach((n, i) => {
      const c = n > 6 ? new THREE.Color(0xff3344) : heat((n - 2) / 4)
      col.set([c.r, c.g, c.b], i * 3)
    })
    geo.attributes.color.needsUpdate = true
    const d = [0, 0, 0, 0, 0, 0, 0, 0]
    G.forEach(n => d[Math.min(7, n)]++)
    $('ar').textContent =
      d
        .slice(1, 7)
        .map((c, i) => `${i + 1}: ${c}`)
        .join('  ') + `  fail: ${d[7]}`
  }
  tick = t => {
    if (!G.length) return
    if (!start) start = t
    const T = (t - start) / 1000
    for (let i = 0; i < N; i++) {
      const n = G[i],
        ang = i * 2.39996,
        delay = (i % 300) / 300
      const k = Math.min(1, Math.max(0, (T - delay) / (0.6 * Math.min(n, 7))))
      const e = 1 - (1 - k) ** 3
      const r = Math.min(n, 6) * 22 * e
      let y = Math.sin(e * Math.PI) * 30 * (1 - e * 0.2)
      if (n > 6 && k >= 1) y = -80 + Math.sin(T * 3 + i) * 2
      else if (n > 6) y -= e * 60
      pos.set([Math.cos(ang) * r, y, Math.sin(ang) * r], i * 3)
    }
    geo.attributes.position.needsUpdate = true
  }
  $('sa').addEventListener('change', go)
  $('go').addEventListener('click', () => (start = 0))
  go()
}

// ---------- 10. keyboard sculpture ----------
function viewKeyboard() {
  fresh([0, 130, 140], [0, 10, 0])
  panel.innerHTML = `<b>Keyboard sculpture</b> — pillar height = how well a letter splits the remaining answers, f·(n−f)<br>Feedback <input id="fb" placeholder="salet 00120, crony 20000" size="26"><br><small>Key colour = known state: green, yellow, gray; others by usefulness</small><div id="kb"></div>`
  const rows = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm']
  const keys = new Map<string, THREE.Mesh>()
  const geo = new THREE.BoxGeometry(8, 1, 8)
  rows.forEach((r, ri) =>
    r.split('').forEach((c, ci) => {
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial())
      m.position.set((ci - r.length / 2) * 10 + ri * 3, 0, (ri - 1) * 11)
      m.userData.c = c
      const l = label(c.toUpperCase(), 5)
      m.userData.l = l
      scene.add(m, l)
      keys.set(c, m)
    })
  )
  pickables = [...keys.values()]
  const target = new Map<string, number>()
  let cands = answers
  const apply = () => {
    const fb = parseFb($('fb').value)
    cands = answers
    const state: Record<string, number> = {}
    for (const [g, p] of fb) {
      cands = cands.filter(w => feedback(g, w) === p)
      digits(p).forEach((d, i) => (state[g[i]] = Math.max(state[g[i]] ?? -1, d)))
    }
    const n = cands.length || 1
    let best = ''
    let bv = -1
    for (const [c, m] of keys) {
      const f = cands.filter(w => w.includes(c)).length
      const v = (f * (n - f)) / ((n * n) / 4)
      target.set(c, Math.max(0.5, v * 60))
      m.userData.info = `${c.toUpperCase()}: in ${f} of ${n} answers · split ${(v * 100).toFixed(0)}%`
      const mat = m.material as THREE.MeshStandardMaterial
      mat.color = c in state ? new THREE.Color(TILE[state[c]]) : heat(v)
      mat.emissive = new THREE.Color(c in state && state[c] > 0 ? TILE[state[c]] : 0)
      mat.emissiveIntensity = 0.4
      if (!(c in state) && v > bv) {
        bv = v
        best = c
      }
    }
    $('kb').textContent = `${cands.length} answers left · most useful new letter: ${best.toUpperCase()}`
  }
  hover = h => h.object.userData.info ?? null
  $('fb').addEventListener('input', apply)
  apply()
  tick = () =>
    keys.forEach((m, c) => {
      const h = m.scale.y + ((target.get(c) ?? 1) - m.scale.y) * 0.1
      m.scale.y = h
      m.position.y = h / 2
      m.userData.l.position.set(m.position.x, h + 4, m.position.z)
    })
}

// ---------- 11. wordle day timeline ----------
async function viewTimeline() {
  fresh([0, 120, 360])
  panel.innerHTML = `<b>Wordle day timeline</b> — the app's daily word for every day since 2021-06-19 on a helix; height = average guesses across strategies<br><small>Line = 30-day rolling difficulty, yellow = today</small>`
  const all = (await Promise.all(SIM_IDS.filter(i => i !== 'random').map(sim))).filter(Boolean) as number[][]
  const avg = answers.map((_, a) => all.reduce((s, g) => s + g[a], 0) / all.length)
  const start = new Date(2021, 5, 19).getTime()
  const today = Math.floor((Date.now() - start) / 864e5)
  const D = today + 1
  const word = (d: number) => (d * 7919) % answers.length
  const at = (d: number, y: number) => new THREE.Vector3(Math.cos(d * 0.05) * 120, y + (d / D) * 200 - 100, Math.sin(d * 0.05) * 120)
  const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1.4, 8, 6), new THREE.MeshStandardMaterial(), D)
  const m4 = new THREE.Matrix4()
  const pts: THREE.Vector3[] = []
  for (let d = 0; d < D; d++) {
    const v = avg[word(d)]
    const p = at(d, (v - 3.5) * 12)
    m4.makeScale(1, 1, 1).setPosition(p)
    mesh.setMatrixAt(d, m4)
    mesh.setColorAt(d, d === today ? new THREE.Color(0xffd400) : heat((v - 3) / 1.5))
    let s = 0,
      n = 0
    for (let k = Math.max(0, d - 15); k < Math.min(D, d + 15); k++) {
      s += avg[word(k)]
      n++
    }
    pts.push(at(d, (s / n - 3.5) * 12 + 8))
  }
  scene.add(mesh)
  scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x88ccff })))
  const tm = new THREE.Mesh(new THREE.SphereGeometry(4), new THREE.MeshBasicMaterial({ color: 0xffd400 }))
  tm.position.copy(at(today, (avg[word(today)] - 3.5) * 12))
  scene.add(tm)
  pickables = [mesh]
  hover = h => {
    const d = h.instanceId!
    const dt = new Date(start + d * 864e5).toISOString().slice(0, 10)
    return `${dt} · ${answers[word(d)].toUpperCase()}\navg ${avg[word(d)].toFixed(2)} guesses`
  }
}

const VIEWS: Record<string, [string, () => void]> = {
  tree: ['Strategy tree', viewTree],
  graph: ['Word graph', viewGraph],
  skyline: ['Strategy skyline', viewSkyline],
  towers: ['Letter towers', viewTowers],
  landscape: ['Entropy landscape', viewLandscape],
  ribbon: ['Solve path', viewRibbon],
  compare: ['Compare', viewCompare],
  clusters: ['Clusters', viewClusters],
  arena: ['Arena', viewArena],
  keyboard: ['Keyboard', viewKeyboard],
  timeline: ['Timeline', viewTimeline]
}
const nav = document.getElementById('nav')!
for (const [k, [n]] of Object.entries(VIEWS)) {
  const a = document.createElement('a')
  a.href = '#' + k
  a.textContent = n
  a.dataset.k = k
  nav.appendChild(a)
}
const back = document.createElement('a')
back.href = BASE
back.textContent = '← App'
nav.appendChild(back)
const route = () => {
  const k = location.hash.slice(1) in VIEWS ? location.hash.slice(1) : 'tree'
  nav.querySelectorAll('a').forEach(a => a.classList.toggle('on', (a as HTMLElement).dataset.k === k))
  VIEWS[k][1]()
}
addEventListener('hashchange', route)
route()
