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

const VIEWS: Record<string, [string, () => void]> = {
  tree: ['Strategy tree', viewTree],
  graph: ['Word graph', viewGraph],
  skyline: ['Strategy skyline', viewSkyline],
  towers: ['Letter towers', viewTowers],
  landscape: ['Entropy landscape', viewLandscape]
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
