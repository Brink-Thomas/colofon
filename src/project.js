// A document is either one .md file, or a project: a folder with one .md file per chapter.
//
//   thesis/
//     colofon.json      title, author, language, chapter order
//     01-introduction.md …
//     style.css         your CSS            (single file: name.css)
//     sources.bib       your sources        (single file: name.bib)
//     zotero.bib        copy of what Zotero holds, rewritten on every refresh
import { splitFrontMatter, joinFrontMatter } from './md.js'
import { fs, desktop, join, dirOf, baseOf, stemOf, dec, store } from './platform.js'
import { SAMPLE, SAMPLE_BIB } from './sample.js'

export const CONFIG = 'colofon.json'
export const chapterFile = (text) => {
  const { meta, body } = splitFrontMatter(text)
  return { meta, body }
}
const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'chapter'
export const headingOf = (body) => {
  const m = /^# +(.+?)\s*(?:\{(?:-|\.unnumbered)\})?\s*$/m.exec(body.replace(/^(```|~~~)[\s\S]*?^\1/gm, ''))
  return m ? m[1].replace(/\{==(.*?)==\}(\{>>.*?<<\})*/g, '$1').replace(/\[\^[^\]]*\]|[*_`\\]/g, '').trim() : ''
}

export class Project {
  constructor(o) { Object.assign(this, { project: false, dir: null, meta: {}, chapters: [], active: 0, css: '', bib: '', zbib: '', seen: {}, dirty: new Set() }, o) }

  get chapter() { return this.chapters[this.active] }
  get names() {
    const stem = this.project ? null : stemOf(this.chapters[0].name)
    return this.project ? { css: 'style.css', bib: 'sources.bib', zotero: 'zotero.bib' } : { css: stem + '.css', bib: stem + '.bib', zotero: 'zotero.bib' }
  }
  get title() { return this.meta.title || (this.project ? this.dir && baseOf(this.dir) : stemOf(this.chapter.name)) || 'Untitled' }
  get allBib() { return this.bib + '\n' + this.zbib }
  get source() { return { meta: this.meta, chapters: this.chapters.map((c) => c.body) } }

  configText() {
    const { _raw, ...meta } = this.meta
    return JSON.stringify({ ...this.config, format: 1, meta, chapters: this.chapters.map((c) => c.name) }, null, 2) + '\n'
  }
  chapterText(c) { return joinFrontMatter(this.project ? c.meta : this.meta, c.body) }

  /** Every file of this document as { name: text }. */
  files() {
    const out = {}
    if (this.project) out[CONFIG] = this.configText()
    for (const c of this.chapters) out[c.name] = this.chapterText(c)
    if (this.css.trim()) out[this.names.css] = this.css
    if (this.bib.trim()) out[this.names.bib] = this.bib
    if (this.zbib.trim()) out[this.names.zotero] = this.zbib
    return out
  }
  touch(what) { this.dirty.add(what) }

  /** Write only what changed. Returns the names of files that were changed by another program. */
  async save(force = false) {
    if (!this.dir) return []
    const files = this.files()
    const clash = []
    const wrote = new Set(this.dirty)
    this.dirty.clear()
    for (const what of wrote) {
      const name = what === 'config' ? CONFIG : this.names[what] || what
      // An emptied stylesheet or bibliography still has to reach the disk.
      const text = files[name] ?? (this.names[what] && this.seen[name] != null ? '' : null)
      if (text == null) continue
      const path = join(this.dir, name)
      const now = await fs.mtime(path)
      if (!force && now != null && this.seen[name] !== now) { clash.push(name); this.dirty.add(what); continue }
      this.seen[name] = await fs.write(path, text)
    }
    return clash
  }

  /** Names of files that another program changed or removed since we last read or wrote them. */
  async outside() {
    const out = []
    if (!this.dir) return out
    for (const [name, t] of Object.entries(this.seen)) if ((await fs.mtime(join(this.dir, name))) !== t) out.push(name)
    return out
  }

  freeName(title) {
    const taken = new Set(this.chapters.map((c) => c.name.toLowerCase()))
    const n = String(this.chapters.length + 1).padStart(2, '0')
    let name = `${n}-${slug(title)}.md`, i = 2
    while (taken.has(name.toLowerCase())) name = `${n}-${slug(title)}-${i++}.md`
    return name
  }
}

const safeName = (n) => typeof n === 'string' && /\.(md|markdown|txt)$/i.test(n) && !/^[/\\]|^[a-z]:|(^|[/\\])\.\.([/\\]|$)/i.test(n)

/** get(name) → text or null. Shared by disk, cloud, browser uploads and the viewer. */
export async function loadProject(get, configText) {
  let config
  try { config = JSON.parse(configText) } catch { throw new Error('colofon.json is damaged: it is not valid JSON') }
  const chapters = []
  const missing = []
  for (const name of (config.chapters || []).filter(safeName)) {
    const text = await get(name)
    if (text == null) { missing.push(name); continue }
    chapters.push({ name, ...chapterFile(text) })
  }
  const { meta = {}, chapters: _c, format: _f, ...rest } = config
  const p = new Project({ project: true, meta, config: rest, chapters })
  p.missing = missing
  if (!chapters.length) p.chapters.push({ name: '01-chapter.md', meta: {}, body: '' })
  for (const k of ['css', 'bib']) p[k] = (await get(p.names[k])) || ''
  p.zbib = (await get(p.names.zotero)) || ''
  return p
}
export async function loadSingle(get, name) {
  const { meta, body } = chapterFile((await get(name)) ?? '')
  const p = new Project({ meta, chapters: [{ name, meta: {}, body }] })
  for (const k of ['css', 'bib']) p[k] = (await get(p.names[k])) || ''
  p.zbib = (await get(p.names.zotero)) || ''
  return p
}

export async function openPath(path) {
  const dir = dirOf(path)
  const name = baseOf(path)
  const seen = {}
  const get = async (n) => {
    const p = join(dir, n)
    const t = await fs.mtime(p)
    if (t == null) return null
    const b = await fs.read(p)
    seen[n] = t
    return dec(b)
  }
  let p
  if (name === CONFIG) p = await loadProject(get, await get(CONFIG))
  else {
    if ((await fs.mtime(path)) == null) throw new Error(`${name} no longer exists`)
    // A chapter opened by itself opens its project, at that chapter.
    const conf = await get(CONFIG)
    let inProject = false
    try { inProject = !!conf && JSON.parse(conf).chapters?.includes(name) } catch { /* open the file alone */ }
    if (inProject) { p = await loadProject(get, conf); p.active = Math.max(0, p.chapters.findIndex((c) => c.name === name)) }
    else { delete seen[CONFIG]; p = await loadSingle(get, name) }
  }
  p.dir = dir
  p.seen = seen
  return p
}

export const newSingle = () => new Project({ meta: { lang: 'en', theme: 'thesis', citations: 'ieee' }, chapters: [{ name: 'Untitled.md', meta: {}, body: '' }] })
export function newThesis(meta = {}) {
  const p = new Project({ project: true, meta: { title: 'Untitled thesis', lang: 'en', theme: 'thesis', numbered: 'true', citations: 'ieee', ...meta } })
  for (const [name, body] of [['00-preface.md', '# Abstract {-}\n\n\n\n[TOC]\n'], ['01-introduction.md', '# Introduction\n\n'], ['02-method.md', '# Method\n\n'], ['03-results.md', '# Results\n\n'], ['04-conclusion.md', '# Conclusion\n\n']]) p.chapters.push({ name, meta: {}, body })
  return p
}
/** One file becomes a project with a chapter for every level 1 heading. */
export function split(p) {
  const parts = []
  let fence = null
  for (const line of p.chapters[0].body.split('\n')) {
    const f = /^(```+|~~~+)/.exec(line)
    if (f) fence = fence ? (line.startsWith(fence) ? null : fence) : f[1]
    if (!parts.length || (!fence && /^# /.test(line))) parts.push([])
    parts.at(-1).push(line)
  }
  let bodies = parts.map((l) => l.join('\n').trim() + '\n').filter((b) => b.trim())
  // Definitions of notes may sit in any chapter; give each chapter the ones it uses.
  const defs = {}
  bodies = bodies.map((b) => b.replace(/^\[\^([^\]\s]+)\]:.*(?:\n(?!\s*$|\[\^).*)*$/gm, (m, id) => { defs[id] = m; return '' }).replace(/\n{3,}/g, '\n\n').trim() + '\n')
  bodies = bodies.filter((b) => b.trim()).map((b) => { const ids = [...new Set([...b.matchAll(/\[\^([^\]\s]+)\]/g)].map((m) => m[1]))].filter((i) => Object.hasOwn(defs, i)); return ids.length ? b + '\n' + ids.map((i) => defs[i]).join('\n\n') + '\n' : b })
  const out = new Project({ project: true, meta: { ...p.meta }, css: p.css, bib: p.bib, zbib: p.zbib })
  bodies.forEach((body, i) => out.chapters.push({ name: `${String(i).padStart(2, '0')}-${slug(headingOf(body) || 'start')}.md`, meta: {}, body }))
  return out
}
export function sample() {
  const { meta, body } = chapterFile(SAMPLE)
  return split(new Project({ meta, bib: SAMPLE_BIB, chapters: [{ name: 'sample.md', meta: {}, body }] }))
}

/* Unsaved work survives a crash or a closed tab. */
export const keepDraft = (p) => store.set('draft', { project: p.project, meta: p.meta, config: p.config, chapters: p.chapters.map(({ name, meta, body }) => ({ name, meta, body })), css: p.css, bib: p.bib, zbib: p.zbib, active: p.active })
export const draft = () => { const d = store.get('draft'); return d?.chapters?.length ? new Project(d) : null }
export const dropDraft = () => store.set('draft', null)
export { desktop }
