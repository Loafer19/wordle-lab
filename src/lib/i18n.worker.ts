// Stand-in for i18n.ts inside web worker bundles (see vite.config.ts): workers always run in English, so there is no dictionary to load.
export function t(s: string, v?: Record<string, string | number>): string {
  let r = s
  if (v) for (const k in v) r = r.split('{' + k + '}').join(String(v[k]))
  return r
}
export const has = (_s: string) => false
export const primeLocale = undefined
