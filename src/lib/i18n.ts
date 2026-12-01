// Minimal i18n: English source strings are the keys; the Ukrainian dictionary (i18n-ua.ts) is its own chunk, fetched only when Ukrainian is selected. Missing keys fall back to English.
// Top-level await: every module that calls t() imports this file, so none of them runs before the dictionary is in. No flash of English, and module-level t() calls (labels, strategy names) see the translations.
// Web workers always run in English and never load this file: vite.config.ts swaps it for src/lib/i18n.worker.ts in worker bundles.
import { isUA } from './lang'
let UA: Record<string, string> = {}
/** PrimeVue component texts (empty-search messages etc.) in Ukrainian; undefined in English. */
export let primeLocale: Record<string, unknown> | undefined
if (isUA) {
  try {
    const m = await import('./i18n-ua')
    UA = m.default
    primeLocale = m.PRIME_LOCALE
  } catch (e) {
    console.warn('Ukrainian texts failed to load, showing English', e)
  }
}
export function t(s: string, v?: Record<string, string | number>): string {
  let r = s
  if (isUA) r = UA[s] ?? (s.endsWith(' [hard]') ? t(s.slice(0, -7)) + (UA[' [hard]'] ?? ' [hard]') : s)
  if (v) for (const k in v) r = r.split('{' + k + '}').join(String(v[k]))
  return r
}
export const has = (s: string) => s in UA
