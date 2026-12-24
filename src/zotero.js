// Talks to Zotero on this computer. With the Better BibTeX add-on it uses that add-on's
// stable citation keys and its picker; without it, Zotero's own local API is enough.
import { http, dec } from './platform.js'
import { parseBib } from './bib.js'

const HOST = 'http://127.0.0.1:23119'
const API = HOST + '/api/users/0'
const get = async (url, timeout) => {
  let r
  try { r = await http('GET', url, { 'Zotero-Allowed-Request': '1', 'Zotero-API-Version': '3' }, null, timeout) }
  catch { throw new Error('Zotero isn’t running. Start it and try again.') }
  return r
}
const DENIED = 'Zotero refused. In Zotero, open Settings → Advanced and tick “Allow other applications on this computer to communicate with Zotero”.'

export async function hasPicker() {
  try { return (await get(HOST + '/better-bibtex/cayw?probe=true', 4)).status === 200 } catch { return false }
}
/** Opens Zotero's own search window. Resolves with the inside of [@key, p. 3], or ''. */
export async function pick() {
  const r = await get(HOST + '/better-bibtex/cayw?format=pandoc&brackets=1', 900)
  if (r.status !== 200) throw new Error('The Zotero picker needs the Better BibTeX add-on.')
  return dec(r.bytes).trim().replace(/^\[|\]$/g, '')
}
export async function collections() {
  const r = await get(API + '/collections?limit=100')
  if (r.status === 403) throw new Error(DENIED)
  if (r.status !== 200) throw new Error(`Zotero answered with error ${r.status}`)
  const list = JSON.parse(dec(r.bytes)).map((c) => ({ key: c.key, name: c.data.name, parent: c.data.parentCollection }))
  const name = (c) => { const p = list.find((x) => x.key === c.parent); return p ? name(p) + ' / ' + c.name : c.name }
  return list.map((c) => ({ key: c.key, name: name(c) })).sort((a, b) => a.name.localeCompare(b.name))
}
/** BibTeX of the whole library, or of one collection. */
export async function library(collection) {
  const url = collection ? `${HOST}/better-bibtex/export/collection?/1/${collection}.biblatex` : `${HOST}/better-bibtex/export/library?/1/library.biblatex`
  try {
    const r = await get(url, 120)
    const text = r.status === 200 ? dec(r.bytes) : ''
    if (Object.keys(parseBib(text)).length) return text
  } catch { /* fall through to Zotero itself, which reports the reason */ }
  const base = API + (collection ? `/collections/${collection}` : '') + '/items/top?format=bibtex&limit=100&start='
  const out = {}
  for (let start = 0; start < 100000; start += 100) {
    const r = await get(base + start, 120)
    if (r.status === 403) throw new Error(DENIED)
    if (r.status !== 200) throw new Error(`Zotero answered with error ${r.status}`)
    const page = Object.values(parseBib(dec(r.bytes)))
    const fresh = page.filter((e) => out[e.key]?.raw !== e.raw)
    // Keys are only unique within one page, so two sources can share one.
    for (const e of fresh) { let k = e.key, n = 1; while (out[k]) k = `${e.key}-${n++}`; out[k] = { raw: k === e.key ? e.raw : e.raw.replace(e.key, k) } }
    const total = +r.header('total-results')
    if (total ? start + 100 >= total : !fresh.length) break
  }
  return Object.values(out).map((e) => e.raw).join('\n\n') + '\n'
}
