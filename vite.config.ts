import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, type Plugin } from 'vite'
import { compression, defineAlgorithm } from 'vite-plugin-compression2'
import { constants } from 'node:zlib'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
// Version info injected at build time: package.json version, build date, short commit (read from .git without needing the git binary).
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
function commit(): string {
  try {
    if (process.env.SOURCE_COMMIT) return process.env.SOURCE_COMMIT.slice(0, 7)
    const head = readFileSync('.git/HEAD', 'utf8').trim()
    if (!head.startsWith('ref:')) return head.slice(0, 7)
    const ref = head.slice(5)
    if (existsSync('.git/' + ref))
      return readFileSync('.git/' + ref, 'utf8')
        .trim()
        .slice(0, 7)
    const line = readFileSync('.git/packed-refs', 'utf8')
      .split('\n')
      .find(l => l.endsWith(' ' + ref))
    return line ? line.slice(0, 7) : 'dev'
  } catch {
    return 'dev'
  }
}
// Workers always run in English, so in worker bundles src/lib/i18n.ts (which fetches the Ukrainian dictionary with a top-level await) is replaced by a dictionary-free stand-in.
const I18N = fileURLToPath(new URL('./src/lib/i18n.ts', import.meta.url)),
  I18N_WORKER = fileURLToPath(new URL('./src/lib/i18n.worker.ts', import.meta.url))
const workerI18n = (): Plugin => ({
  name: 'worker-i18n',
  enforce: 'pre',
  async resolveId(id, importer, opts) {
    if (!importer || !/(^|\/)i18n$/.test(id)) return null
    const r = await this.resolve(id, importer, { ...opts, skipSelf: true })
    return r?.id === I18N ? I18N_WORKER : null
  }
})
// Ukrainian users get the dictionary chunk requested from index.html in parallel with the app chunk instead of after it (English users never request it).
const preloadUA = (): Plugin => ({
  name: 'preload-ua-dictionary',
  transformIndexHtml: {
    order: 'post',
    handler(_html, ctx) {
      const file = Object.keys(ctx.bundle ?? {}).find(n => /(^|\/)i18n-ua-[^/]+\.js$/.test(n))
      if (!file) return []
      const js = `if(localStorage.getItem('wl-lang')==='ua'||/lang=ua/.test(location.hash)){var l=document.createElement('link');l.rel='modulepreload';l.href='/${file}';document.head.appendChild(l)}`
      return [{ tag: 'script', children: js, injectTo: 'head-prepend' }]
    }
  }
})
export default defineConfig({
  plugins: [
    vue(),
    preloadUA(),
    tailwindcss(),
    // Precompressed .br/.gz next to every text asset (JS, CSS, HTML, JSON data, SVG); Caddy serves them via `file_server { precompressed br gzip }`.
    compression({
      algorithms: [defineAlgorithm('brotliCompress', { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }), defineAlgorithm('gzip', { level: 9 })],
      include: /\.(js|mjs|css|html|json|svg|webmanifest|txt)$/,
      threshold: 1024,
      skipIfLargerOrEqual: true,
      logLevel: 'silent'
    })
  ],
  // The top-level await in i18n.ts makes rolldown shatter the shared graph into ~50 tiny chunks (and as many modulepreloads); keep everything the first paint needs in one chunk.
  build: { rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'app', tags: ['$initial'] }] } } } },
  worker: { format: 'es', plugins: () => [workerI18n()] },
  define: { __APP_VERSION__: JSON.stringify(pkg.version), __BUILD_DATE__: JSON.stringify(new Date().toISOString()), __COMMIT__: JSON.stringify(commit()) }
})
