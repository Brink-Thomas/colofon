import './app.css'
import { zipSync, strToU8 } from 'fflate'
import { h, icon, menu, popover, toast, ask } from './ui.js'
import { createEditor, refreshViews, commentRanges, addComment, setThread, insertBlock } from './editor.js'
import { desktop, store, fs, join, dirOf, baseOf, pickOpen, pickSave, pickFolder, pickBrowser, download, openLink, native, bytesToB64, http, dec, enc } from './platform.js'
import { Project, CONFIG, openPath, loadProject, loadSingle, newSingle, newThesis, split, sample, headingOf, chapterFile, keepDraft, draft, dropDraft } from './project.js'
import { renderDocument, isOn, LABELS } from './render.js'
import { createPages, printRules } from './pages.js'
import { parseBib, detex, Bibliography } from './bib.js'
import { THEMES, DOC_CSS, TEMPLATE, themeCss, fullCss, docVars, safeCss, flatten } from './themes.js'
import { ALL_FONTS } from './fonts.js'
import { printPage, webPage, breaksChapters, MATH_CSS } from './export-html.js'
import { odt, pageSetup } from './export-odt.js'
import { GitHub, syncRepo, safePath, editFile, putInReview, mergeText, mergeConfig } from './github.js'
import { INBOX, tidyInbox, GUARD, guardFile, readAccess } from './review/index.js'
import { collect, remark } from './review/collect.js'
import { newId, toMarkdown } from './schema.js'
import { TEMPLATES } from './templates.js'
import { localImages, metaImages, isImage } from './images.js'
import { diffWordsWithSpace } from 'diff'
import * as zotero from './zotero.js'
import { createCaret } from './caret.js'
import { track, goalButton, timerButton } from './stats.js'
import * as finder from './find.js'
import * as update from './update.js'

const $ = (id) => document.getElementById(id)
const app = $('app'), desk = $('desk'), source = $('source'), margin = $('margin')
const inClaude = !!window.claude?.use
let P = null // the open project
let model = null // everything that depends on the whole document
let editor
let saving = Promise.resolve()

document.head.append(h('style', {}, ALL_FONTS + MATH_CSS))
const docStyle = h('style')
document.head.append(docStyle)
const commentStyle = h('style')
document.head.append(commentStyle)

/* ---------- Whole-document information ---------- */

const imageUrls = new Map()
async function imageUrl(src) {
  if (!src) return ''
  if (/^(data|https?|blob):/i.test(src)) return src
  if (P.images?.[src]) return P.images[src]
  if (!desktop || !P.dir || !isImage(src)) return ''
  const path = /^([a-z]:)?[/\\]/i.test(src) ? src : join(P.dir, src)
  if (!imageUrls.has(path)) {
    const bytes = await fs.readOr(path)
    if (!bytes) return ''
    imageUrls.set(path, `data:${mime(path)};base64,${bytesToB64(bytes)}`)
  }
  return imageUrls.get(path)
}
const mime = (p) => ({ svg: 'image/svg+xml', jpg: 'image/jpeg' }[p.split('.').pop().toLowerCase()] || 'image/' + p.split('.').pop().toLowerCase())

let sources = []
function refreshSources() {
  const all = parseBib(P.allBib)
  const b = new Bibliography('', {})
  sources = Object.values(all).map((e) => {
    const label = `${b.short(e)} ${detex(e.year || (e.date || '').slice(0, 4))}`.trim()
    const title = detex(e.title)
    return { key: e.key, type: e.type, label, title, search: `${label} ${title} ${e.key}`.toLowerCase() }
  })
}
function refreshModel() {
  pull()
  model = renderDocument(P.source, { bib: P.allBib, notes: 'end' })
  const at = model.chapters[P.active]
  const css = editor.view.dom.style
  css.setProperty('--h1', at.heads[0])
  css.setProperty('--fig0', at.figures)
  css.setProperty('--tab0', at.tables)
  refreshViews()
  drawNav()
}
let modelTimer
const later = () => { clearTimeout(modelTimer); modelTimer = setTimeout(refreshModel, 450) }

/** Bring the active chapter's text up to date with the editor. */
function pull() {
  if (!P.chapter.stale) return
  P.chapter.stale = false
  P.chapter.body = source.hidden ? editor.markdown() : source.value
}

/* ---------- Saving ---------- */

let status = ''
const setStatus = (s) => { status = s; const el = document.querySelector('#foot .status'); if (el) el.textContent = s }
let saveTimer
function touch(what) {
  P.touch(what === 'config' && !P.project ? P.chapters[0].name : what)
  setStatus(P.dir ? 'Editing…' : desktop ? 'Not saved to a file yet' : 'Kept in this browser')
  clearTimeout(saveTimer)
  saveTimer = setTimeout(flush, 1200)
}
const flush = (force = false) => (saving = saving.then(() => doFlush(force)).catch((e) => { setStatus('Not saved'); toast('Could not save: ' + msg(e)) }))
async function doFlush(force) {
  clearTimeout(saveTimer)
  pull()
  if (!P.dir) { const ok = keepDraft(P); if (!ok && !desktop) setStatus('Too large to keep in this browser. Export it.'); return }
  if (!P.dirty.size) return setStatus('Saved')
  const clash = await P.save(force)
  if (clash.length) return resolveClash(clash)
  setStatus('Saved')
  autoSync()
}
let clashing = false
async function resolveClash(names) {
  if (clashing) return
  clashing = true
  setStatus('Changed elsewhere')
  const keep = await ask('This file was changed by another program', `${names.join(', ')} changed on disk while you were editing here. Keep your version, or load the other one? The version you don’t pick is saved beside it as a copy.`, [['Load the other version', 'theirs'], ['Keep mine', 'mine', true]])
  for (const name of names) {
    const copy = name.replace(/(\.\w+)$/, ` (other version ${new Date().toISOString().slice(0, 19).replaceAll(':', '')})$1`)
    if (keep === 'theirs') await fs.write(join(P.dir, copy), P.files()[name] ?? '')
    else { const b = await fs.readOr(join(P.dir, name)); if (b) await fs.write(join(P.dir, copy), b) }
  }
  clashing = false
  if (keep === 'theirs') await reload()
  else { await P.save(true); setStatus('Saved') }
}
async function reload() {
  const active = P.chapter.name
  const p = await openPath(join(P.dir, P.project ? CONFIG : P.chapters[0].name))
  p.active = Math.max(0, p.chapters.findIndex((c) => c.name === active))
  imageUrls.clear()
  show(p, true)
}
const msg = (e) => String(e?.message || e)
const guard = (fn) => async (...a) => { try { return await fn(...a) } catch (e) { console.error(e); toast(msg(e)) } }

/* ---------- Opening ---------- */

function show(p, keepScroll) {
  const top = desk.scrollTop
  P = p
  sheets?.set(showPages())
  P.counted = null
  if (finding) { finding = null; $('find').value = '' }
  sourceMode(false)
  store.set('last', P.dir ? join(P.dir, P.project ? CONFIG : P.chapters[0].name) : null)
  if (P.dir) dropDraft()
  app.classList.toggle('numbered', isOn(P.meta.numbered, false))
  refreshSources()
  applyStyle()
  loadChapter()
  if (keepScroll) desk.scrollTop = top
  drawTop()
  if (!$('panel').hidden) openPanel($('panel').dataset.name)
  setStatus(P.dir ? 'Saved' : desktop ? 'Not saved to a file yet' : 'Kept in this browser')
  if (P.missing?.length) toast(`Missing from the folder: ${P.missing.join(', ')}`)
  refreshZotero(true)
  if (!keepScroll && desktop && gitCfg()?.auto) sync(true)
}
function loadChapter() {
  activeComment = null
  const c = P.chapter
  if (c.state) { editor.view.updateState(c.state); refreshViews() } else editor.load(c.body)
  c.stale = false
  refreshModel()
  drawComments()
  sheets?.reset()
}
function select(i, heading) {
  if (i !== P.active) {
    pull()
    P.chapter.state = editor.state
    P.active = i
    if (!source.hidden) { source.value = P.chapter.body; refreshModel() } else loadChapter()
    desk.scrollTop = sheets?.start ? Math.max(0, sheets.start - 40) : 0
  }
  if (heading != null) {
    const el = [...editor.view.dom.querySelectorAll(':scope > :is(h1,h2,h3,h4,h5,h6)')][heading]
    el?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }
  if (innerWidth <= 760) app.classList.add('nonav')
}
async function leave() {
  await flush()
  if (P && !P.dir && desktop && P.chapters.some((c) => c.body.trim()) && !P.pristine) {
    const a = await ask('Save this document first?', 'It only exists in the app right now.', [['Cancel', null], ['Don’t save', 'drop'], ['Save…', 'save', true]])
    if (!a || (a === 'save' && !(await saveAs()))) return false
  }
  return true
}
const cmd = {
  newSingle: guard(async () => { if (await leave()) { show(newSingle()); editor.commands.focus() } }),
  newProject: guard(async () => {
    if (!(await leave())) return
    const f = {}
    const field = (k, label, v = '') => h('label', { class: 'fl' }, label, (f[k] = h('input', { class: 'f', value: v })))
    const lang = h('select', { class: 'f' }, Object.entries({ en: 'English', nl: 'Nederlands', fr: 'Français', de: 'Deutsch' }).map(([v, l]) => h('option', { value: v }, l)))
    const ok = await ask('New thesis project', 'A project is a folder with one Markdown file per chapter. You can change all of this later.', [['Cancel', null], ['Create', true, true]], h('div', {}, field('title', 'Title'), field('author', 'Author'), h('label', { class: 'fl' }, 'Language', lang)))
    if (!ok) return
    show(newThesis({ title: f.title.value.trim() || 'Untitled thesis', author: f.author.value.trim(), lang: lang.value }))
    if (desktop) await saveAs()
  }),
  template: guard(() => templateDialog()),
  open: guard(async () => {
    if (!(await leave())) return
    if (desktop) {
      const path = await pickOpen([{ name: 'Markdown or Colofon project', extensions: ['md', 'markdown', 'txt', 'json'] }])
      if (path) show(await openPath(path))
      return
    }
    const files = await pickBrowser('.md,.markdown,.txt,.json,.css,.bib,image/*', true)
    if (files.length) show(await fromUploads(files))
  }),
  split: guard(async () => {
    pull()
    const p = split(P)
    if (!p.chapters.length) return toast('There is nothing to split yet.')
    const old = P.dir
    show(p)
    if (desktop) await saveAs(old)
    else flush()
  }),
  addChapter: guard(async () => {
    const input = h('input', { class: 'f', placeholder: 'Discussion' })
    const title = await ask('New chapter', null, [['Cancel', null], ['Add', () => input.value.trim() || 'New chapter', true]], h('label', { class: 'fl' }, 'Title', input))
    if (title) insertChapter({ name: P.freeName(title), meta: {}, body: `# ${title}\n\n` })
  }),
  addFile: guard(async () => {
    let name, text
    if (desktop) {
      const path = await pickOpen([{ name: 'Markdown', extensions: ['md', 'markdown', 'txt'] }])
      if (!path) return
      text = dec(await fs.read(path))
      name = baseOf(path)
      if (P.chapters.some((c) => c.name === name)) { if (dirOf(path) === P.dir) return toast(`${name} is already in this project.`); name = P.freeName(headingOf(text) || name) }
      else if (dirOf(path) !== P.dir && P.dir && (await fs.mtime(join(P.dir, name))) != null) name = P.freeName(headingOf(text) || name)
      if (dirOf(path) === P.dir) P.seen[name] = await fs.mtime(path)
    } else {
      const [f] = await pickBrowser('.md,.markdown,.txt')
      if (!f) return
      text = await f.text()
      name = P.chapters.some((c) => c.name === f.name) ? P.freeName(f.name) : f.name
    }
    insertChapter({ name, ...chapterFile(text) })
  }),
  save: guard(async () => { if (desktop && !P.dir) return saveAs(); if (!desktop) return exportMarkdown(); await flush() }),
  saveAs: guard(() => saveAs()),
}
function insertChapter(c) {
  pull()
  P.chapter.state = editor.state
  P.chapters.splice(P.active + 1, 0, c)
  P.active++
  P.counted = null
  touch(c.name)
  touch('config')
  loadChapter()
  desk.scrollTop = 0
  editor.commands.focus('end')
}
async function saveAs(near) {
  pull()
  if (P.project) {
    toast('Choose where the project folder should go.')
    const parent = await pickFolder()
    if (!parent) return false
    const name = (P.meta.title || 'thesis').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').trim().slice(0, 60) || 'thesis'
    let dir = join(parent, name), i = 2
    while ((await fs.mtime(dir)) != null) dir = join(parent, `${name} ${i++}`)
    await moveTo(dir, null, near)
  } else {
    const path = await pickSave(P.dir ? join(P.dir, P.chapters[0].name) : (headingOf(P.chapter.body) || 'Untitled').replace(/[<>:"/\\|?*]/g, '') + '.md', 'Markdown', 'md')
    if (!path) return false
    await moveTo(dirOf(path), baseOf(path))
  }
  return true
}
async function moveTo(dir, name, imagesFrom = P.dir) {
  const images = [...new Set([...metaImages(P.meta), ...P.chapters.flatMap((c) => localImages(c.body))])]
  if (imagesFrom && imagesFrom !== dir) for (const n of images) { const b = await fs.readOr(join(imagesFrom, n)); if (b) await fs.write(join(dir, n), b) }
  if (name) P.chapters[0].name = name
  P.dir = dir
  P.seen = {}
  Object.keys(P.files()).forEach((n) => P.touch(n))
  await P.save(true)
  show(P, true)
}
async function fromUploads(files) {
  const by = Object.fromEntries(files.map((f) => [f.name, f]))
  const get = async (n) => (by[n] || by[baseOf(n)] ? (by[n] || by[baseOf(n)]).text() : null)
  const mds = files.filter((f) => /\.(md|markdown|txt)$/i.test(f.name)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  let p
  if (by[CONFIG]) p = await loadProject(get, await by[CONFIG].text())
  else if (mds.length > 1) { p = new Project({ project: true, meta: { theme: 'thesis' } }); for (const f of mds) p.chapters.push({ name: f.name, ...chapterFile(await f.text()) }) }
  else if (mds.length) p = await loadSingle(get, mds[0].name)
  else throw new Error('Choose at least one Markdown file.')
  p.images = {}
  for (const f of files) if (isImage(f.name)) { const u = `data:${mime(f.name)};base64,${bytesToB64(new Uint8Array(await f.arrayBuffer()))}`; p.images[f.name] = u; for (const c of p.chapters) for (const n of localImages(c.body)) if (baseOf(n) === f.name) p.images[n] = u; for (const n of metaImages(p.meta)) if (baseOf(n) === f.name) p.images[n] = u }
  return p
}

/* ---------- Chapters and outline ---------- */

let dragged = null
function moveChapter(from, to) {
  if (from === to || to < 0 || to >= P.chapters.length) return
  const act = P.chapter
  P.chapters.splice(to, 0, ...P.chapters.splice(from, 1))
  P.active = P.chapters.indexOf(act)
  touch('config')
  refreshModel()
}
function chapterMenu(btn, i) {
  const c = P.chapters[i]
  menu(btn, [
    ['Export this chapter…', () => exportDialog([i])], null,
    i > 0 && ['Move up', () => moveChapter(i, i - 1)], i < P.chapters.length - 1 && ['Move down', () => moveChapter(i, i + 1)],
    ['Rename file…', guard(async () => {
      const input = h('input', { class: 'f', value: c.name })
      let name = await ask('Rename file', 'This changes the file name. The chapter title is the first heading in the text.', [['Cancel', null], ['Rename', () => input.value.trim(), true]], input)
      if (!name || name === c.name) return
      if (!/\.(md|markdown)$/i.test(name)) name += '.md'
      if (/[<>:"/\\|?*]/.test(name)) return toast('A file name can’t contain any of < > : " / \\ | ? *')
      if (P.chapters.some((k) => k.name.toLowerCase() === name.toLowerCase() && k !== c) || (P.dir && name.toLowerCase() !== c.name.toLowerCase() && (await fs.mtime(join(P.dir, name))) != null)) return toast('There is already a file with that name.')
      const old = c.name
      delete P.seen[old]
      c.name = name
      touch(name); touch('config'); await flush(); drawNav()
      if (P.dir) toast(`Saved as ${name}. The old file ${old} is still in the folder.`)
    })], null,
    P.chapters.length > 1 && ['Remove from project', () => {
      pull()
      const was = P.active
      if (i === P.active) P.chapter.state = editor.state
      P.chapters.splice(i, 1)
      delete P.seen[c.name]
      P.active = Math.min(was > i ? was - 1 : was, P.chapters.length - 1)
  P.counted = null
      touch('config'); loadChapter()
      toast(P.dir ? `Removed from the project. ${c.name} is still in the folder.` : 'Chapter removed.', ['Undo', () => { P.chapters.splice(i, 0, c); P.active = i; P.counted = null; touch(c.name); touch('config'); loadChapter() }])
    }],
  ].filter((x) => x !== false))
}
let finding = null // { query, replace } while the search box holds something
function drawNav() {
  const nav = $('nav')
  const y = nav.querySelector('.list')?.scrollTop || 0
  let n = 0
  const words = P.chapters.reduce((a, c) => a + (c.words ??= count(c.body)), 0)
  track(P, words)
  drawFoot()
  drawTools()
  const numbered = isOn(P.meta.numbered, false)
  const mine = headingList()
  const outline = (skipFirst) => h('div', { class: 'out' }, mine.map((x, i) => (skipFirst && !i && x.level === 1 ? null : h('button', { style: `--l:${x.level - 1}`, onclick: () => select(P.active, i) }, x.text))))
  const tile = (c, i) => {
    const m = /^# +.*$/m.exec(c.body)
    const plain = !m || /\{(-|\.unnumbered)\}\s*$/.test(m[0])
    const remarks = (c.body.match(/\{==[^]*?==\}\{>>/g) || []).length
    const row = h('div', { class: 'ch' + (i === P.active ? ' on' : ''), draggable: String(P.project) },
      h('button', { onclick: () => select(i), title: c.name, 'aria-current': i === P.active ? 'true' : null },
        h('span', { class: 't' }, numbered && !plain ? h('span', { class: 'n' }, String(++n)) : null, headingOf(c.body) || c.name),
        h('span', { class: 'm' }, `${c.words.toLocaleString()} ${c.words === 1 ? 'word' : 'words'}`, remarks ? `, ${remarks} ${remarks === 1 ? 'comment' : 'comments'}` : '')),
      P.project ? h('button', { class: 'opt', 'aria-label': 'Chapter options', onclick: (e) => chapterMenu(e.currentTarget, i) }, icon('more')) : null)
    if (P.project) {
      row.oncontextmenu = (e) => { e.preventDefault(); chapterMenu(row, i) }
      row.ondragstart = (e) => { dragged = i; e.dataTransfer.setData('text/plain', c.name); e.dataTransfer.effectAllowed = 'move' }
      row.ondragover = (e) => { if (dragged != null) { e.preventDefault(); row.classList.add('drop') } }
      row.ondragleave = () => row.classList.remove('drop')
      row.ondrop = (e) => { e.preventDefault(); const f = dragged; dragged = null; row.classList.remove('drop'); if (f != null) moveChapter(f, f < i ? i - 1 : i) }
      row.ondragend = () => { dragged = null }
    }
    return i === P.active ? [row, outline(true)] : [row]
  }
  let list = nav.querySelector('.list')
  if (!list) nav.replaceChildren(findBox(), (list = h('div', { class: 'list' })))
  if (finding?.query) { drawHits(list); return }
  list.replaceChildren(
    h('button', { class: 'book', title: 'Title page and language', onclick: () => openPanel('details') }, h('b', {}, P.title), h('span', {}, P.meta.author || (P.project ? 'Add title page details' : P.dir ? P.chapters[0].name : 'Single file'))),
    ...P.chapters.flatMap(tile),
    P.project ? h('button', { class: 'add', onclick: (e) => menu(e.currentTarget, [['New chapter…', cmd.addChapter], ['Add an existing file…', cmd.addFile]]) }, icon('add'), 'Add chapter')
      : h('button', { class: 'add', onclick: cmd.split }, icon('add'), 'Split into chapters'))
  list.scrollTop = y
}

/* Search */
function findBox() {
  const q = h('input', { type: 'search', class: 'f', placeholder: 'Search the text', 'aria-label': 'Search the text', id: 'find' })
  const r = h('input', { class: 'f', placeholder: 'Replace with', 'aria-label': 'Replace with' })
  const row = h('div', { class: 'rep', hidden: true }, r, h('button', { onclick: () => { if (finder.found(editor).current < 0) finder.go(editor, 0); if (finder.replace(editor, r.value)) finder.go(editor, finder.found(editor).current) } }, 'Replace'), h('button', { onclick: () => { const k = finder.replace(editor, r.value, true); toast(k ? `${k} replaced in this chapter.` : 'Nothing to replace in this chapter.') } }, 'All'))
  let t
  const run = () => { finding = q.value ? { query: q.value } : null; row.hidden = !finding || !source.hidden; finder.setQuery(editor, q.value); drawNav() }
  q.oninput = () => { clearTimeout(t); t = setTimeout(run, 120) }
  q.onkeydown = (e) => {
    if (e.key === 'Enter') { e.preventDefault(); clearTimeout(t); if (finding?.query !== q.value) run(); step(e.shiftKey ? -1 : 1) }
    if (e.key === 'Escape') { q.value = ''; run(); editor.commands.focus() }
  }
  r.onkeydown = (e) => { if (e.key === 'Escape') { q.value = ''; run(); editor.commands.focus() } }
  return h('div', { class: 'find' }, h('div', { class: 'q' }, icon('search'), q), row)
}
function step(d) { const f = finder.found(editor); if (!f.list.length) return; finder.go(editor, f.current < 0 ? (d > 0 ? 0 : -1) : f.current + d); drawNav() }
const readable = (s) => s.replace(/^\[\^[^\]]+\]:\s*/gm, '').replace(/\{==([^]*?)==\}(\{>>[^]*?<<\})*/g, '$1').replace(/^#+ |\s*\{-\}\s*$/gm, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`\\]/g, '')
function drawHits(list) {
  pull()
  const q = finder.fold(finding.query)
  const cur = finder.found(editor)
  let total = 0
  const groups = P.chapters.map((c, i) => {
    const text = readable(c.body).replace(/\s+/g, ' ')
    const low = finder.fold(text)
    const at = []
    if (low.length === text.length) for (let k = low.indexOf(q); k >= 0; k = low.indexOf(q, k + q.length)) at.push(k)
    total += at.length
    if (!at.length) return null
    return [h('div', { class: 'grp' }, headingOf(c.body) || c.name, h('span', {}, String(at.length))),
      ...at.slice(0, 25).map((k, j) => h('button', { class: 'res' + (i === P.active && j === cur.current ? ' on' : ''), onclick: () => { if (i !== P.active) { select(i); finder.setQuery(editor, finding.query) } finder.go(editor, j); drawNav() } }, (k > 28 ? '…' : '') + text.slice(Math.max(0, k - 28), k), h('mark', {}, text.slice(k, k + q.length)), text.slice(k + q.length, k + q.length + 60))),
      at.length > 25 ? h('p', { class: 'grp more' }, `and ${at.length - 25} more`) : null]
  })
  list.replaceChildren(...groups.flat().filter(Boolean), total ? '' : h('p', { class: 'none' }, 'Not found in this document.'))
}
const openFind = () => { app.classList.remove('nonav', 'focusing'); if (!source.hidden) sourceMode(false); const s = editor.state; const pick = s.doc.textBetween(s.selection.from, s.selection.to, ' '); const q = $('find'); if (pick && pick.length < 60) { q.value = pick; q.dispatchEvent(new Event('input')) } q.focus(); q.select() }

const count = (s) => (s.replace(/\{>>.*?<<\}/g, '').replace(/\]\([^)]*\)/g, ']').match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length
function headingList() {
  const out = []
  editor.state.doc.forEach((x) => { if (x.type.name === 'heading') out.push({ level: x.attrs.level, text: x.textContent || 'Untitled' }) })
  return out
}

/* ---------- Top bar ---------- */

const PANELS = () => [['details', 'Document'], ['sources', 'Sources'], ['style', 'Style'], ...(desktop ? [['versions', 'Versions'], ['sync', 'Sync']] : [])]
const fileMenu = () => [
  ['New from a template…', cmd.template], ['New thesis project…', cmd.newProject], ['New single file', cmd.newSingle], ['Open…', cmd.open, false, 'Ctrl O'], desktop && ['Open from GitHub…', guard(openGitHub)], desktop && gitCfg() && draftsCfg() && ['Put in review…', putInReviewNow], null,
  ['Save', cmd.save, false, 'Ctrl S'], desktop && ['Save as…', cmd.saveAs], !P.project && ['Split into chapters…', cmd.split], ['Export…', () => exportDialog(), false, 'Ctrl P'], null,
  ['Open the sample thesis', guard(async () => { if (await leave()) { const p = sample(); p.pristine = true; show(p) } })], desktop && ['Update Colofon…', updateDialog],
]
/* Templates, each shown as its real first page */
async function templateDialog(want = 'thesis') {
  let lang = /^nl/.test(P.meta.lang || '') ? 'nl' : 'en'
  let chosen = TEMPLATES.find((t) => t.id === want) || TEMPLATES[0]
  const grid = h('div', { class: 'tpls', role: 'radiogroup', 'aria-label': 'Templates' })
  const mark = () => grid.querySelectorAll('button').forEach((b) => { const on = b.dataset.id === chosen.id; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1 })
  let round = 0
  const fill = async () => {
    const me = ++round
    const cards = TEMPLATES.map((t) => {
      const pic = h('span', { class: 'pic' })
      const b = h('button', { type: 'button', role: 'radio', 'data-id': t.id, onclick: () => { chosen = t; mark() }, ondblclick: () => { chosen = t; grid.closest('dialog').querySelector('.primary').click() } }, pic, h('b', {}, t.name), h('span', { class: 'when' }, t.about))
      return [t, pic, b]
    })
    grid.replaceChildren(...cards.map(([, , b]) => b))
    mark()
    // One after the other, so the window stays quick.
    for (const [t, pic] of cards) {
      const p = t.make(lang)
      const s = pageSetup(fullCss(p.meta, p.css)), w = (s.w / 25.4) * 96, k = Math.min(132 / w, 168 / ((s.h / 25.4) * 96))
      const f = h('iframe', { sandbox: 'allow-scripts', tabindex: '-1', 'aria-hidden': 'true', title: t.name })
      f.style.cssText = `width:${w}px;height:${(s.h / 25.4) * 96}px;transform:scale(${k})`
      pic.style.cssText = `width:${w * k}px;height:${(s.h / 25.4) * 96 * k}px`
      pic.append(f)
      await new Promise((done) => {
        const on = (e) => { if (e.source === f.contentWindow && e.data?.colofon) { removeEventListener('message', on); f.classList.add('on'); done() } }
        addEventListener('message', on)
        setTimeout(() => { removeEventListener('message', on); done() }, 8000)
        f.srcdoc = printPage({ source: p.source, bib: '', css: p.css, titlePage: true }).replace('</head>', '<style data-pagedjs-ignore>html{overflow:hidden}body{background:#fff!important}.pagedjs_pages{padding:0!important;gap:0!important;align-items:flex-start!important}.pagedjs_page{box-shadow:none!important}</style></head>')
      })
      if (me !== round || !grid.isConnected) return
    }
  }
  grid.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); chosen = TEMPLATES[(TEMPLATES.indexOf(chosen) + d + TEMPLATES.length) % TEMPLATES.length]; mark(); grid.querySelector('[aria-checked=true]').focus() })
  const language = h('select', { class: 'f', onchange: (e) => { lang = e.target.value; fill() } }, [['en', 'English'], ['nl', 'Nederlands']].map(([v, l]) => h('option', { value: v, selected: v === lang }, l)))
  setTimeout(fill)
  const what = await ask('Templates', null, [['Cancel', null], ['Use only the style', 'style'], ['Create document', 'new', true]], h('div', { class: 'tplbox' }, grid, h('label', { class: 'fl' }, 'Language of the example text', language)))
  round++
  if (!what) return
  const p = chosen.make(lang)
  if (what === 'style') {
    if ((P.css.trim() || THEMES[P.meta.theme]?.[1] !== THEMES[p.meta.theme]?.[1]) && !(await ask(`Use the style of “${chosen.name}”?`, P.css.trim() ? 'It replaces the theme and your own CSS in this document. Your text stays as it is.' : 'It replaces the theme of this document. Your text stays as it is.', [['Cancel', null], ['Use this style', true, true]]))) return
    P.css = p.css
    touch('css')
    setMeta('theme', p.meta.theme || 'thesis')
    applyStyle()
    if (!$('panel').hidden) openPanel($('panel').dataset.name)
    return toast(`This document now has the style of “${chosen.name}”.`)
  }
  if (!(await leave())) return
  p.pristine = true
  show(p)
  if (desktop && p.project) await saveAs()
  editor.commands.focus('start')
}
/* Page view */
let sheets = null, caret = null
const showPages = () => !!store.get('pages') && innerWidth > 760
const togglePages = () => { store.set('pages', !store.get('pages')); if (!source.hidden) sourceMode(false); applyStyle(); drawFoot(); drawComments(); toast(showPages() ? 'Page view: sheets as they will be printed.' : 'One continuous text.') }
function makeSheets() {
  sheets = createPages({
    editor, desk, sheet: $('sheet'),
    setup: () => pageSetup(fullCss(P.meta, P.css)),
    ready: () => ({ index: P.active, chapters: P.chapters }),
    // Chapters that don't start on a new page share their sheets, so then all of them are shown.
    whole: () => P.chapters.length > 1 && !(breaksChapters(fullCss(P.meta, P.css)) && P.chapters.every((c, i) => !i || /^\s*# /.test(c.body))),
    html: async (include, blank) => printPage({ ...(await gather(include, true)), titlePage: include.includes(0), view: { chapter: P.active, blank } }),
    moved: () => { caret?.draw(); drawComments() },
    open: (what) => { if (what === 'title') { openPanel('details'); return true } const y = desk.scrollTop; select(what); desk.scrollTop = y; editor.commands.focus(null, { scrollIntoView: false }) },
    busyWith: () => app.classList.contains('focusing'),
  })
}
const look = () => store.get('look', 'system')
const setLook = (v) => { store.set('look', v); applyLook() }
const ACCENTS = { green: 'Green', blue: 'Blue', violet: 'Violet', berry: 'Berry', amber: 'Amber' }
function applyLook() {
  const v = look()
  // The page may already carry a theme set by whoever shows it.
  if (v === 'system') { if (applyLook.own) document.documentElement.removeAttribute('data-theme') } else { document.documentElement.dataset.theme = v; applyLook.own = true }
  document.documentElement.dataset.accent = store.get('accent', 'green')
  app.classList.toggle('typing', !!store.get('typewriter'))
}
const setAccent = (k) => { store.set('accent', k); applyLook(); drawTools() }
const typewriter = () => !!store.get('typewriter')
const toggleTypewriter = () => { store.set('typewriter', !typewriter()); applyLook(); toast(typewriter() ? 'Typewriter mode: the line you write stays in place.' : 'Typewriter mode is off.'); editor.commands.focus() }
const toggleFocus = () => { const on = app.classList.toggle('focusing'); if (on) { $('panel').hidden = true; toast('Focus mode. Press Ctrl+J or Esc to leave.') } sheets.refresh(); drawComments(); editor.commands.focus(undefined, { scrollIntoView: true }) }
const viewMenu = () => [
  ['Page view', togglePages, showPages(), 'Ctrl Alt P'], ['Focus mode', toggleFocus, app.classList.contains('focusing'), 'Ctrl J'], ['Typewriter mode', toggleTypewriter, typewriter()], [source.hidden ? 'Show Markdown source' : 'Show finished text', () => sourceMode(source.hidden), false, 'Ctrl /'], null,
  ['Light', () => setLook('light'), look() === 'light'], ['Dark', () => setLook('dark'), look() === 'dark'], ['Same as computer', () => setLook('system'), look() === 'system'], null,
  ...Object.entries(ACCENTS).map(([k, l]) => [l, () => setAccent(k), store.get('accent', 'green') === k, null, k]),
]
const tool = (name, title, run, cls = '') => h('button', { class: 'tool ' + cls, title, 'aria-label': title.replace(/ \(.*/, ''), onmousedown: (e) => e.preventDefault(), onclick: run }, icon(name))
const put = (label) => () => { if (!source.hidden) return toast('Switch to the finished text first.'); editor.commands.focus(); insertBlock(editor, ctx, label) }
function drawTop() {
  $('top').replaceChildren(
    tool('outline', 'Chapters', () => { app.classList.toggle('nonav') }),
    h('button', { onclick: (e) => menu(e.currentTarget, fileMenu().filter((x) => x !== false && x !== undefined)) }, 'File'),
    h('button', { onclick: (e) => menu(e.currentTarget, viewMenu()) }, 'View'),
    h('i', { class: 'sep' }),
    h('div', { class: 'grp wide' },
      tool('search', 'Search (Ctrl+F)', openFind), tool('comment', 'Comment on the selection (Ctrl+Alt+M)', () => ctx.comment()), tool('cite', 'Citation', put('Citation')), tool('footnote', 'Footnote', put('Footnote')), tool('image', 'Image', put('Image')), tool('table', 'Table', put('Table')), tool('math', 'Equation', put('Equation'))),
    h('span', { class: 'gap' }), h('div', { class: 'grp', id: 'daily' }),
    tool('focus', 'Focus mode (Ctrl+J)', toggleFocus, 'wide'),
    tool('command', 'All commands (Ctrl+K without a selection)', palette),
    h('button', { class: 'primary', onclick: () => exportDialog() }, icon('export'), h('span', {}, 'Export')),
    tool('panel', 'Side panel', () => { const el = $('panel'); if (el.hidden) openPanel(el.dataset.name || 'details'); else { el.hidden = true; drawComments() } }))
  drawTools()
}
function drawTools() { $('daily')?.replaceChildren(goalButton(), timerButton(drawTools)) }
addEventListener('goal', () => drawTools())

let ready = null // an update that is waiting
function drawFoot() {
  const c = P.chapter
  const total = P.chapters.reduce((a, x) => a + (x.words ?? 0), 0)
  const s = editor.state.selection
  const picked = s.empty ? 0 : count(editor.state.doc.textBetween(s.from, s.to, ' '))
  const lang = { en: 'English', nl: 'Nederlands', fr: 'Français', de: 'Deutsch' }[(P.meta.lang || 'en').slice(0, 2)] || P.meta.lang
  $('foot').replaceChildren(
    h('span', { class: 'status', role: 'status' }, status), h('span', { class: 'gap' }),
    ready ? h('button', { class: 'new', onclick: updateDialog }, `Update to ${ready.version}`) : '',
    h('span', {}, picked ? `${picked.toLocaleString()} of ${(c.words ?? 0).toLocaleString()} words selected` : `${(c.words ?? 0).toLocaleString()} words`),
    P.project ? h('span', { class: 'wide' }, `${total.toLocaleString()} in total`) : '',
    h('span', { class: 'wide' }, `${Math.max(1, Math.round((c.words ?? 0) / 220))} min read`),
    h('button', { class: 'wide', title: 'Change the language', onclick: () => openPanel('details') }, lang),
    h('button', { class: 'wide', title: 'Show sheets of paper or one continuous text (Ctrl+Alt+P)', 'aria-pressed': String(showPages()), onclick: togglePages }, showPages() ? 'Pages' : 'Continuous'),
    h('button', { class: 'wide', title: 'Finished text or Markdown (Ctrl+/)', onclick: () => sourceMode(source.hidden) }, source.hidden ? 'Finished text' : 'Markdown'))
}

/* Every command and chapter in one searchable list */
function palette() {
  const flat = (list, group) => list.filter((x) => Array.isArray(x)).map(([label, run, on, hint]) => ({ label, run, hint: on ? 'on' : typeof hint === 'string' ? hint : '', group }))
  const items = [
    ...P.chapters.map((c, i) => ({ label: headingOf(c.body) || c.name, run: () => select(i), hint: 'chapter' })),
    ...flat(fileMenu()), ...flat(viewMenu()).map((x) => (Object.values(ACCENTS).includes(x.label) ? { ...x, label: 'Accent color: ' + x.label } : x)),
    ...PANELS().map(([k, l]) => ({ label: 'Open ' + l, run: () => openPanel(k), hint: 'panel' })),
    { label: 'Search the text', run: openFind, hint: 'Ctrl F' }, ...['Citation', 'Footnote', 'Image', 'Table', 'Equation', 'Table of contents', 'Page break'].map((l) => ({ label: 'Insert ' + l.toLowerCase(), run: put(l), hint: '' })),
    { label: 'New chapter…', run: cmd.addChapter, hint: '' },
  ]
  const q = h('input', { class: 'f', placeholder: 'Go to a chapter or run a command', 'aria-label': 'Search commands' })
  const list = h('div', { class: 'cmds', role: 'listbox' })
  const d = h('dialog', { class: 'palette' }, q, list)
  let show2 = [], sel = 0
  const pick = (i) => { const it = show2[i]; d.close(); it?.run() }
  const draw = () => {
    const w = finder.fold(q.value).split(/\s+/).filter(Boolean)
    show2 = items.filter((it) => w.every((x) => finder.fold(it.label).includes(x))).slice(0, 40)
    sel = Math.min(sel, Math.max(0, show2.length - 1))
    list.replaceChildren(...show2.map((it, i) => h('button', { role: 'option', 'aria-selected': String(i === sel), onclick: () => pick(i) }, h('span', {}, it.label), h('kbd', {}, it.hint))), show2.length ? '' : h('p', { class: 'hint' }, 'No command matches that.'))
    list.children[sel]?.scrollIntoView?.({ block: 'nearest' })
  }
  q.oninput = () => { sel = 0; draw() }
  q.onkeydown = (e) => { const k = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (k) { e.preventDefault(); sel = (sel + k + show2.length) % show2.length; draw() } if (e.key === 'Enter') { e.preventDefault(); pick(sel) } }
  d.onclick = (e) => { if (e.target === d) d.close() }
  d.onclose = () => d.remove()
  document.body.append(d)
  draw()
  d.showModal()
}

/* Updates */
async function applyUpdate(run) {
  await flush()
  if ((await run()) !== 'exit') { store.set('justUpdated', true); location.reload() }
}
let updateDialog = async () => {
  const own = await native('shell_info').catch(() => null)
  const repo = h('input', { class: 'f', value: store.get('updateRepo') || '', placeholder: 'yourname/colofon', spellcheck: false })
  const r = await ask('Update Colofon', `You have version ${update.VERSION}. Documents and settings stay as they are.`, [['Close', null], ['From a file…', 'file'], ['Check GitHub', 'git', true]],
    h('div', {}, ready ? h('p', {}, h('b', {}, `Version ${ready.version} is ready to install.`)) : null, h('label', { class: 'fl' }, 'GitHub repository with Colofon’s code', repo), h('p', { class: 'hint' }, 'Once this is filled in, Colofon looks for a new version every day.'),
      own && update.newer(update.VERSION, own.version) ? h('button', { class: 'lnk', onclick: guard(async () => { await native('ui_reset'); await flush(); location.reload() }) }, `Go back to version ${own.version}`) : null))
  if (!r) return
  if (r === 'file') {
    const path = await pickOpen([{ name: 'Colofon update', extensions: ['colofon-update'] }])
    if (!path) return
    const u = update.readUpdate(dec(await fs.read(path)))
    if (!update.newer(u.version, update.VERSION) && !(await ask(`This file holds version ${u.version}`, `You already have version ${update.VERSION}.`, [['Cancel', null], ['Install anyway', true]]))) return
    return applyUpdate(() => update.install(u))
  }
  const name = cleanRepo(repo.value)
  if (!name) return toast('Enter the repository as yourname/colofon.')
  store.set('updateRepo', name)
  await lookForUpdate()
  if (!ready) return toast(`Version ${update.VERSION} is the newest.`)
  if (await ask(`Version ${ready.version} is available`, ready.notes.slice(0, 600) || null, [['Later', null], ['Update now', true, true]])) { toast('Downloading…'); await applyUpdate(() => ready.apply()) }
}
updateDialog = guard(updateDialog)
async function lookForUpdate() {
  const t = token ?? (await native('secret_get', { account: 'github' }).catch(() => null))
  ready = await update.check(t)
  store.set('updateChecked', Date.now())
  drawFoot()
}
function sourceMode(on) {
  if (on === !source.hidden) return
  if (on) { pull(); source.value = P.chapter.body } else { P.chapter.body = source.value; editor.load(source.value); P.chapters.forEach((c) => { c.state = null }) }
  source.hidden = !on
  $('sheet').hidden = on
  margin.hidden = on
  if (on) source.focus(); else { drawComments(); later() }
  drawFoot()
}
source.addEventListener('input', () => { P.chapter.stale = true; P.chapter.words = null; touch(P.chapter.name); later() })

/* ---------- Panels ---------- */

function openPanel(name) {
  const el = $('panel')
  const body = { details: detailsPanel, sources: sourcesPanel, style: stylePanel, sync: syncPanel, versions: versionsPanel }[name]
  const same = el.dataset.name === name && !el.hidden
  const y = same ? el.scrollTop : 0
  el.dataset.name = name
  app.classList.remove('focusing')
  el.replaceChildren(h('div', { class: 'tabs', role: 'tablist' }, PANELS().map(([k, l]) => h('button', { role: 'tab', 'aria-selected': String(k === name), onclick: () => openPanel(k) }, l)), h('button', { class: 'x', 'aria-label': 'Close', onclick: () => { el.hidden = true; drawComments() } }, icon('close'))), h('div', { class: 'in' }, body()))
  el.hidden = false
  el.scrollTop = y
  if (innerWidth <= 760) app.classList.add('nonav')
  drawComments()
}
const setMeta = (k, v) => {
  if (v === '' || v == null) delete P.meta[k]; else P.meta[k] = v
  if (k === 'numbered') app.classList.toggle('numbered', isOn(v, false))
  if (k === 'lang' || k === 'theme') applyStyle()
  else sheets?.reset(true)
  touch('config')
  later()
}
const input = (label, k, extra = {}) => h('label', { class: 'fl' }, label, h('input', { class: 'f', value: P.meta[k] ?? '', oninput: (e) => setMeta(k, e.target.value.trim()), ...extra }))
const pick = (label, value, options, on) => h('label', { class: 'fl' }, label, h('select', { class: 'f', onchange: (e) => on(e.target.value) }, options.map(([v, l]) => h('option', { value: v, selected: v === value }, l))))

/* Logos */
async function storeImage(name, bytes, type) {
  if (!desktop || !P.dir) return `data:${type || mime(name)};base64,${bytesToB64(bytes)}`
  const m = /^(.*?)(\.\w+)?$/.exec(name.replace(/[^\p{L}\p{N}._-]+/gu, '-'))
  let src, i = 1
  do { src = `images/${m[1]}${i > 1 ? '-' + i : ''}${m[2] || '.png'}`; i++ } while ((await fs.mtime(join(P.dir, src))) != null)
  await fs.write(join(P.dir, src), bytes)
  return src
}
function logoFields() {
  const choose = (k) => guard(async () => {
    let src
    if (desktop) { const p = await pickOpen([{ name: 'Images', extensions: ['png', 'svg', 'jpg', 'jpeg', 'webp', 'gif'] }]); if (!p) return; src = await storeImage(baseOf(p), await fs.read(p)) }
    else { const [f] = await pickBrowser('image/*'); if (!f) return; src = await storeImage(f.name, new Uint8Array(await f.arrayBuffer()), f.type) }
    setMeta(k, src)
    openPanel('details')
  })
  const one = (k, label) => {
    if (!P.meta[k]) return h('button', { class: 'plain', onclick: choose(k) }, label)
    const img = h('img', { alt: '' })
    imageUrl(P.meta[k]).then((u) => { img.src = u })
    return h('div', { class: 'logo-row' }, h('div', { class: 'pic' }, img),
      h('label', { class: 'fl' }, 'Width in mm', h('input', { class: 'f', type: 'number', min: 5, max: 160, value: P.meta[k + '-width'] || 40, oninput: (e) => setMeta(k + '-width', e.target.value) })),
      h('button', { class: 'lnk', onclick: choose(k) }, 'Replace'), h('button', { class: 'lnk', onclick: () => { if (k === 'logo' && P.meta.logo2) { setMeta('logo', P.meta.logo2); setMeta('logo-width', P.meta['logo2-width']); setMeta('logo2', ''); setMeta('logo2-width', '') } else { setMeta(k, ''); setMeta(k + '-width', '') } openPanel('details') } }, 'Remove'))
  }
  return [h('h3', {}, 'Logos'), h('p', { class: 'hint' }, 'At the top of the title page: one in the middle, or two at the sides.'), one('logo', 'Add a logo…'), P.meta.logo && one('logo2', 'Add a second logo…'),
    P.meta.logo && h('div', { class: 'two' }, pick('First logo on other pages', P.meta['logo-pages'] || '', [['', 'No'], ['left', 'Top left'], ['center', 'Top center'], ['right', 'Top right']], (v) => { setMeta('logo-pages', v); openPanel('details') }),
      P.meta['logo-pages'] && h('label', { class: 'fl' }, 'Height there, in mm', h('input', { class: 'f', type: 'number', min: 4, max: 20, value: P.meta['logo-pages-height'] || 12, oninput: (e) => setMeta('logo-pages-height', e.target.value) })))]
}

function detailsPanel() {
  return [
    input('Title', 'title'), input('Subtitle', 'subtitle'), input('Author', 'author'), input('Supervisor', 'supervisor'), input('Institution', 'institution'), input('Faculty', 'faculty'), input('Degree line', 'degree', { placeholder: 'Submitted for the degree of Bachelor of…' }), input('Date', 'date'),
    ...logoFields(),
    h('h3', {}, 'Text'),
    pick('Language', (P.meta.lang || 'en').slice(0, 2), Object.keys(LABELS).map((l) => [l, { en: 'English', nl: 'Nederlands', fr: 'Français', de: 'Deutsch' }[l]]), (v) => setMeta('lang', v)),
    pick('Citations', P.meta.citations || 'ieee', [['ieee', 'Numbers (IEEE)'], ['apa', 'Author and year (APA 7)']], (v) => setMeta('citations', v)),
    pick('Table of contents shows', P.meta['toc-depth'] || '3', [['1', 'Chapters'], ['2', 'Chapters and sections'], ['3', 'Three levels'], ['4', 'Four levels']], (v) => setMeta('toc-depth', v)),
    h('label', { class: 'ck', style: 'margin-top:12px' }, h('input', { type: 'checkbox', checked: isOn(P.meta.numbered, false), onchange: (e) => setMeta('numbered', String(e.target.checked)) }), 'Number the headings'),
  ]
}

/* Style */
// On paper the text sits in main.doc; in the editor in .doc.
const onPaper = (css) => css.replace(/\bmain\.doc(?=\s*[>+~]|\s+[^\s{,])/g, '.doc')
function applyStyle() {
  const own = [themeCss(P.meta), safeCss(P.css)].join('\n')
  if (editor) editor.view.dom.lang = P.meta.lang || 'en' // hyphens and spelling
  docStyle.textContent = [DOC_CSS, own, showPages() ? onPaper(printRules(own.replace(/\/\*[^]*?\*\//g, ''))) : '', docVars(P.meta)].join('\n')
  if (sheets && sheets.on !== showPages()) sheets.set(showPages())
  else sheets?.reset(true)
}
const varOf = (css, k) => new RegExp(`\\.doc\\s*\\{[^}]*?${k}\\s*:\\s*([^;}]+)`).exec(css)?.[1].trim()
const setVar = (css, k, v) => {
  const re = new RegExp(`(\\.doc\\s*\\{[^}]*?)${k}\\s*:\\s*[^;}]+;?[ \\t]*\\n?[ \\t]*`)
  css = css.replace(re, '$1')
  if (!v) return css
  return /^\.doc\s*\{/m.test(css) ? css.replace(/^\.doc\s*\{\s*/m, `.doc {\n  ${k}: ${v};\n  `) : `.doc {\n  ${k}: ${v};\n}\n${css}`
}
const setPage = (css, v) => { const re = /@page\s*\{\s*margin:[^;}]*;\s*\}\n?/; css = css.replace(re, ''); return v ? `@page { margin: ${v}; }\n${css}` : css }
function stylePanel() {
  const area = h('textarea', { class: 'f css', spellcheck: false, 'aria-label': 'Your CSS', placeholder: '/* Your own rules. They win over the theme. */\n.doc h1 { color: darkred; }\n.doc blockquote { font-style: italic; }' })
  area.value = P.css
  const write = (css) => { P.css = css; area.value = css; applyStyle(); touch('css') }
  let t
  area.oninput = () => { clearTimeout(t); t = setTimeout(() => { P.css = area.value; applyStyle(); touch('css') }, 250) }
  area.onkeydown = (e) => { if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); area.setRangeText('  ', area.selectionStart, area.selectionEnd, 'end'); area.oninput() } }
  const v = (k) => varOf(P.css, k) || ''
  const fonts = [['', 'From the theme'], ["'Libertinus Serif', serif", 'Libertinus Serif'], ["'Source Sans 3', sans-serif", 'Source Sans 3'], ["Ubuntu, sans-serif", 'Ubuntu'], ["'Times New Roman', 'Liberation Serif', serif", 'Times New Roman'], ["Arial, 'Liberation Sans', sans-serif", 'Arial'], ["Calibri, Carlito, sans-serif", 'Calibri'], ["Georgia, serif", 'Georgia']]
  if (v('--font-body') && !fonts.some(([f]) => f === v('--font-body'))) fonts.push([v('--font-body'), v('--font-body')])
  const with_ = (list, cur) => (cur && !list.some(([a]) => a === cur) ? [...list, [cur, cur]] : list)
  return [
    pick('Theme', THEMES[P.meta.theme] ? P.meta.theme : 'thesis', Object.entries(THEMES).map(([k, [l]]) => [k, l]), (t2) => { setMeta('theme', t2) }),
    pick('Font', v('--font-body'), fonts, (x) => write(setVar(P.css, '--font-body', x))),
    h('div', { class: 'two' },
      pick('Text size', v('--size'), with_([['', 'From the theme'], ...['10pt', '10.5pt', '11pt', '11.5pt', '12pt', '13pt'].map((s) => [s, s])], v('--size')), (x) => write(setVar(P.css, '--size', x))),
      pick('Line spacing', v('--leading'), with_([['', 'From the theme'], ...['1.25', '1.4', '1.5', '1.65', '1.8', '2'].map((s) => [s, s])], v('--leading')), (x) => write(setVar(P.css, '--leading', x)))),
    pick('Page margins', /@page\s*\{\s*margin:\s*([^;}]*);\s*\}/.exec(P.css)?.[1] || '', [['', 'From the theme'], ['20mm', '2 cm all round'], ['25mm', '2.5 cm all round'], ['25mm 25mm 25mm 35mm', '2.5 cm, with 3.5 cm for binding'], ['30mm', '3 cm all round']], (x) => write(setPage(P.css, x))),
    h('h3', {}, 'Your CSS'), h('p', { class: 'hint' }, `Every rule starts with .doc. Use @page and @media print for the printed pages. Saved as ${P.names.css}.`), area,
    h('div', { class: 'row' },
      h('button', { class: 'plain', onclick: guard(async () => {
        const own = P.css.trim()
        if (own && own !== TEMPLATE.trim() && !(await ask('Load the full template?', 'It lists everything you can change, with an explanation. Your own CSS stays, below it.', [['Cancel', null], ['Load', true, true]]))) return
        setMeta('theme', 'none')
        write(TEMPLATE + (own && own !== TEMPLATE.trim() ? '\n\n/* MINE */\n' + own + '\n' : ''))
        openPanel('style')
        toast('Template loaded. Every setting is explained in the box.')
      }) }, 'Load the full template'),
      h('button', { class: 'plain', onclick: guard(async () => { const own = P.css.trim(); if (own && !(await ask('Copy the theme into your CSS?', 'The theme’s rules go above yours, so nothing of yours is lost.', [['Cancel', null], ['Copy', true, true]]))) return; const css = themeCss(P.meta) + (own ? '\n/* Mine */\n' + own + '\n' : ''); setMeta('theme', 'none'); write(css); openPanel('style') }) }, 'Edit the whole theme'),
      h('button', { class: 'plain', onclick: () => preview([...P.chapters.keys()]) }, 'See the pages')),
  ]
}

/* Sources and Zotero */
function sourcesPanel() {
  const own = parseBib(P.bib)
  const list = h('div')
  const search = h('input', { class: 'f', type: 'search', placeholder: 'Search your sources', 'aria-label': 'Search your sources', oninput: () => draw() })
  const draw = () => {
    const q = search.value.toLowerCase()
    const hits = sources.filter((s) => s.search.includes(q))
    list.replaceChildren(...hits.slice(0, 60).map((s) => h('div', { class: 'src' },
      h('div', { class: 'row' }, h('button', { onclick: () => { editor.chain().focus().insertContent([{ type: 'citation', attrs: { value: '@' + s.key } }, { type: 'text', text: ' ' }]).run() } }, 'Cite'),
        own[s.key] && h('button', { onclick: () => { P.bib = P.bib.replace(own[s.key].raw, '').replace(/\n{3,}/g, '\n\n').trimStart(); touch('bib'); refreshSources(); later(); openPanel('sources') } }, 'Remove')),
      h('b', {}, s.label), h('br'), s.title, h('br'), h('code', {}, '@' + s.key))),
      hits.length > 60 ? h('p', { class: 'hint' }, `And ${hits.length - 60} more. Search to narrow it down.`) : !sources.length ? h('p', { class: 'hint' }, 'No sources yet. Connect Zotero, add a DOI, or import a .bib file. Then type [@ in the text to cite.') : '')
  }
  draw()
  const doi = h('input', { class: 'f', placeholder: '10.1093/comjnl/27.2.97', 'aria-label': 'DOI' })
  const add = (text) => {
    const entries = Object.values(parseBib(text))
    if (!entries.length) return toast('No BibTeX entries found in that.')
    const have = parseBib(P.allBib)
    const fresh = entries.filter((e) => !have[e.key])
    P.bib = (P.bib.trim() + '\n\n' + fresh.map((e) => e.raw).join('\n\n')).trim() + '\n'
    touch('bib'); refreshSources(); later(); openPanel('sources')
    toast(`${fresh.length} added${entries.length > fresh.length ? `, ${entries.length - fresh.length} already there` : ''}.`)
  }
  const bibArea = h('textarea', { class: 'f', rows: 4, 'aria-label': 'BibTeX', placeholder: '@book{key, …}' })
  return [
    h('h3', { style: 'margin-top:0' }, 'Zotero'), zoteroBox(),
    h('h3', {}, `Sources (${sources.length})`), search, list,
    h('h3', {}, 'Add without Zotero'),
    h('div', { class: 'row', style: 'flex-wrap:nowrap' }, doi, h('button', { class: 'plain', onclick: guard(async () => {
      const id = doi.value.trim().replace(/^(https?:\/\/)?(dx\.)?doi\.org\//, '')
      if (!/^10\.\d+\/\S+$/.test(id)) return toast('That doesn’t look like a DOI. It should start with 10.')
      const r = desktop ? await http('GET', 'https://doi.org/' + id, { Accept: 'application/x-bibtex' }) : await http('GET', `https://api.crossref.org/works/${encodeURIComponent(id)}/transform/application/x-bibtex`)
      if (r.status !== 200) return toast('No source found for that DOI.')
      add(dec(r.bytes))
    }) }, 'Add DOI')),
    h('div', { class: 'row' }, bibArea, h('button', { class: 'plain', onclick: () => add(bibArea.value) }, 'Add BibTeX'), h('button', { class: 'plain', onclick: guard(async () => {
      if (desktop) { const p = await pickOpen([{ name: 'BibTeX', extensions: ['bib', 'txt'] }]); if (p) add(dec(await fs.read(p))) } else { const [f] = await pickBrowser('.bib,.txt'); if (f) add(await f.text()) }
    }) }, 'Import .bib…')),
  ]
}
const zcfg = () => (P.project ? (P.config ||= {}).zotero : store.get('zotero:' + P.dir)) || null
const setZcfg = (v) => { if (P.project) { P.config = { ...P.config, zotero: v || undefined }; touch('config') } else store.set('zotero:' + P.dir, v) }
function zoteroBox() {
  if (!desktop) return h('p', { class: 'hint' }, 'Zotero runs on your computer, so this works in the desktop app. Here you can import a .bib file exported from Zotero.')
  const z = zcfg()
  const box = h('div')
  const connect = guard(async () => {
    const cols = await zotero.collections()
    const sel = h('select', { class: 'f' }, h('option', { value: '' }, 'My whole library'), cols.map((c) => h('option', { value: c.key, selected: z?.collection === c.key }, c.name)))
    const ok = await ask('Which sources belong to this document?', 'A Zotero collection for your thesis keeps the list short.', [['Cancel', null], ['Use these', true, true]], sel)
    if (!ok) return
    setZcfg({ collection: sel.value, name: sel.selectedOptions[0].textContent })
    await refreshZotero()
    openPanel('sources')
  })
  if (!z) box.append(h('p', {}, 'Cite straight from your Zotero library. Zotero must be open.'), h('button', { class: 'primary', onclick: connect }, 'Connect Zotero'))
  else box.append(h('p', {}, `Connected to ${z.name}. New sources appear here when you return to this window.`),
    h('div', { class: 'row' }, h('button', { class: 'plain', onclick: guard(async () => { await refreshZotero(); toast('Up to date with Zotero.') }) }, 'Refresh'), h('button', { class: 'plain', onclick: guard(pickFromZotero) }, 'Pick in Zotero…'), h('button', { class: 'plain', onclick: connect }, 'Change…'),
      h('button', { class: 'plain', onclick: () => { setZcfg(null); openPanel('sources'); toast('Disconnected. The sources stay in this document.') } }, 'Disconnect')))
  return box
}
let zTime = 0
async function refreshZotero(quiet) {
  const z = desktop && zcfg()
  if (!z || (quiet && Date.now() - zTime < 20000)) return
  zTime = Date.now()
  const p = P
  try {
    const text = await zotero.library(z.collection)
    if (P !== p || text === p.zbib) return
    // Never swap a filled list for an empty answer.
    if (!Object.keys(parseBib(text)).length && p.zbib) { if (!quiet) toast('Zotero returned no sources, so the old list was kept.'); return }
    p.zbib = text
    touch('zotero'); refreshSources(); later()
    if ($('panel').dataset.name === 'sources' && !$('panel').hidden) openPanel('sources')
  } catch (e) { if (!quiet) throw e }
}
async function pickFromZotero() {
  if (!(await zotero.hasPicker())) return ask('The picker needs one more add-on', 'Zotero’s own search window is available to other apps through the free Better BibTeX add-on for Zotero. Without it, type [@ in the text to search your sources here.', [['Close', null, true]])
  const { from } = editor.state.selection
  const value = await zotero.pick()
  if (!value) return
  editor.chain().focus().insertContentAt(Math.min(from, editor.state.doc.content.size), [{ type: 'citation', attrs: { value } }, { type: 'text', text: ' ' }]).run()
  zTime = 0
  await refreshZotero(true)
}

/* ---------- Comments ---------- */

let activeComment = null
let cards = new Map()
let frame = 0
const drawComments = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(layoutComments) }
const now = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16).replace('T', ' ') }
function card(c) {
  const old = cards.get(c.id)
  const key = JSON.stringify(c.thread)
  if (old?.key === key) return old
  const box = h('textarea', { class: 'f', rows: 2, placeholder: c.thread.length ? 'Reply…' : 'Comment…', 'aria-label': 'Comment text' })
  const name = store.get('name') ? null : h('input', { class: 'f name', placeholder: 'Your name', 'aria-label': 'Your name' })
  const post = () => {
    if (!box.value.trim()) return
    if (name?.value.trim()) store.set('name', name.value.trim())
    const cur = commentRanges(editor.state.doc).find((k) => k.id === c.id)
    if (cur) setThread(editor, c.id, [...cur.thread, { author: store.get('name') || 'Me', date: now(), text: box.value.trim() }])
  }
  box.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); post() } if (e.key === 'Escape') { e.stopPropagation(); cancel() } }
  const cancel = () => { activeComment = null; if (!c.thread.length) setThread(editor, c.id, null); editor.commands.focus(); drawComments() }
  const el = h('div', { class: 'card', onmousedown: () => { if (activeComment !== c.id) { activeComment = c.id; drawComments() } } },
    c.thread.map((m, i) => h('div', { class: 'c' }, h('div', { class: 'who' }, h('b', {}, m.author || 'Comment'), h('time', {}, m.date), h('button', { 'aria-label': 'Delete this remark', title: 'Delete this remark', onclick: () => { const t = c.thread.filter((_, k) => k !== i); setThread(editor, c.id, t.length ? t : null) } }, icon('close'))), h('p', {}, m.text))),
    name, box, h('div', { class: 'acts' }, h('button', { class: 'primary', onclick: post }, c.thread.length ? 'Reply' : 'Comment'), c.thread.length ? h('button', { class: 'plain', onclick: () => { setThread(editor, c.id, null); activeComment = null } }, 'Resolve') : h('button', { class: 'plain', onclick: cancel }, 'Cancel')))
  const made = { key, el, box }
  if (old) { old.el.replaceWith(el); if (document.activeElement === old.box) box.focus() } else margin.append(el)
  cards.set(c.id, made)
  return made
}
function layoutComments() {
  if (!editor || !source.hidden) return
  const list = commentRanges(editor.state.doc)
  const ids = new Set(list.map((c) => c.id))
  for (const [id, c] of cards) if (!ids.has(id)) { c.el.remove(); cards.delete(id) }
  const roomy = desk.clientWidth >= (sheets?.on ? $('sheet').offsetWidth + 320 : 900)
  desk.classList.toggle('has-comments', roomy && list.length > 0)
  commentStyle.textContent = activeComment ? `.doc.ProseMirror mark.comment[data-id="${CSS.escape(activeComment)}"]{background:var(--mark-strong)}` : ''
  const base = desk.getBoundingClientRect().top - desk.scrollTop
  const rows = list.map((c) => { const k = card(c); k.el.classList.toggle('on', c.id === activeComment); k.el.classList.toggle('sheeted', !roomy); k.el.hidden = !roomy && c.id !== activeComment; return { id: c.id, el: k.el, want: editor.view.coordsAtPos(c.from).top - base - 8 } })
  if (!roomy) return
  // The active card sits level with its text; the others make room above and below it.
  const at = Math.max(0, rows.findIndex((r) => r.id === activeComment))
  const heights = rows.map((r) => r.el.offsetHeight + 10)
  const y = rows.map((r) => r.want)
  for (let i = at + 1; i < rows.length; i++) y[i] = Math.max(y[i], y[i - 1] + heights[i - 1])
  for (let i = at - 1; i >= 0; i--) y[i] = Math.min(y[i], y[i + 1] - heights[i])
  if (rows.length && y[0] < 8 && activeComment == null) for (let i = 0, t = 8; i < rows.length; i++) { y[i] = Math.max(y[i], t); t = y[i] + heights[i] }
  rows.forEach((r, i) => { r.el.style.top = y[i] + 'px' })
}
new ResizeObserver(drawComments).observe(desk)

/* ---------- What the editor needs from the app ---------- */

const ctx = {
  scroller: desk,
  image: imageUrl,
  sources: () => sources,
  cite: (raw) => (model ? model.refs.citeHTML(raw).replace(/ href="[^"]*"/g, '') : ''),
  listing: (kind) => {
    if (!model) return ''
    if ((kind === 'lof' && !model.figs.length) || (kind === 'lot' && !model.tabs.length) || (kind === 'bib' && !model.refs.cited.length) || (kind === 'toc' && !model.toc.length)) return ''
    return model.parts[kind]()
  },
  changed() { P.pristine = false; P.chapter.stale = true; P.chapter.words = null; touch(P.chapter.name); later(); drawComments() },
  comment() { const id = addComment(editor); if (id) { activeComment = id; layoutComments(); cards.get(id)?.el.querySelector('.name, textarea')?.focus() } },
  link() {
    if (editor.state.selection.empty && !editor.isActive('link')) return palette()
    const input2 = h('input', { class: 'f', type: 'url', placeholder: 'https://', 'aria-label': 'Address', value: editor.getAttributes('link').href || '' })
    const s = getSelection().getRangeAt(0)
    const done = () => { const v = input2.value.trim(); pop.close(); const c = editor.chain().focus().extendMarkRange('link'); (v ? c.setLink({ href: /^[a-z][\w+.-]*:|^#/i.test(v) ? v : 'https://' + v }) : c.unsetLink()).run() }
    const pop = popover(s, h('div', { class: 'edit-atom' }, h('strong', {}, 'Link'), input2, h('p', { class: 'hint' }, 'Enter to save. Leave empty to remove the link. Ctrl+click opens a link.')))
    input2.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); done() } }
    input2.focus()
  },
  openLink: guard((u) => (/^(https?:|mailto:)/i.test(u) ? openLink(u) : null)),
  pickImage: guard(async () => {
    if (desktop) { const p = await pickOpen([{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'] }]); if (p) await insertImage(baseOf(p), await fs.read(p)) } else for (const f of await pickBrowser('image/*')) await ctx.addImage(f)
  }),
  addImage: guard(async (f) => insertImage(f.name || 'image.png', new Uint8Array(await f.arrayBuffer()), f.type)),
}
async function insertImage(name, bytes, type) {
  const src = await storeImage(name, bytes, type)
  editor.chain().focus().insertContent({ type: 'figure', attrs: { src } }).run()
}

/* ---------- Export ---------- */

async function gather(include, quiet) {
  if (!quiet) await flush()
  pull()
  const map = {}
  for (const i of include) for (const n of localImages(P.chapters[i].body)) map[n] = await imageUrl(n)
  for (const n of metaImages(P.meta)) map[n] = await imageUrl(n)
  // Absolute paths and paths outside the folder are only read from this computer.
  for (const m of P.chapters.flatMap((c) => [...c.body.matchAll(/\]\(<?((?:[a-z]:)?[/\\][^>)]+|\.\.[/\\][^>)]+)>?\)/gi)])) map[m[1]] ??= await imageUrl(m[1])
  return { source: { ...P.source, include }, bib: P.allBib, css: P.css, titlePage: include.length === P.chapters.length, images: (s) => { let d = s; try { d = decodeURI(s) } catch { /* keep */ } return map[d.replace(/^\.\//, '')] || map[d] || s } }
}
const fileBase = (include) => ((include.length === P.chapters.length || !P.project) ? P.title : include.length === 1 ? P.chapters[include[0]].name.replace(/\.\w+$/, '') : P.title + ' selection').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').trim().slice(0, 80) || 'document'

/* Where exports go: remembered per document, and the document's own folder at first */
const exportKey = () => 'exportTo:' + (P.dir || '')
const exportDir = () => store.get(exportKey()) || store.get('exportTo:last') || P.dir
const setExportDir = (d) => { store.set(exportKey(), d); store.set('exportTo:last', d) }
const cleanName = (n) => n.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').replace(/[. ]+$/, '').trim().slice(0, 120)

function exportDialog(only) {
  let format = store.get('format', 'pdf')
  let folder = desktop ? exportDir() : null
  const formats = [['pdf', 'PDF'], ['odt', 'ODT'], ['html', 'Web page'], ['md', 'Markdown']]
  const boxes = P.chapters.map((c, i) => h('input', { type: 'checkbox', checked: only ? only.includes(i) : true, onchange: () => note() }))
  const set = (f) => { boxes.forEach((b, i) => { b.checked = f(i) }); note() }
  const each = h('input', { type: 'checkbox', onchange: () => note() })
  const remarks = h('input', { type: 'checkbox' })
  const chosen = () => boxes.flatMap((b, i) => (b.checked ? [i] : []))
  const several = () => each.checked && chosen().length > 1
  const path = h('div', { class: 'path' })
  const ext = h('span', { class: 'ext' })
  let named = false
  const name = h('input', { class: 'f', 'aria-label': 'File name', spellcheck: false, oninput: () => { named = true } })
  const nameRow = h('label', { class: 'fl' }, 'File name', h('div', { class: 'where' }, name, ext))
  const dest = desktop && h('div', { class: 'dest' }, nameRow, h('div', { class: 'fl' }, h('label', { class: 'fl' }, 'Save in'), h('div', { class: 'where' }, path, h('button', { class: 'plain', onclick: guard(async () => { const d = await pickFolder(folder); if (d) { folder = d; setExportDir(d); note() } }) }, 'Choose…'), P.dir && h('button', { class: 'plain home', title: 'Back to the folder of this document', onclick: () => { folder = P.dir; setExportDir(P.dir); note() } }, 'Document folder'))))
  const hint = h('p', { class: 'hint' })
  const body = h('div', {},
    h('div', { class: 'fmt', role: 'radiogroup', 'aria-label': 'Format' }, formats.map(([v, l]) => h('label', {}, h('input', { type: 'radio', name: 'fmt', value: v, checked: v === format, onchange: () => { format = v; note() } }), h('span', {}, l)))),
    P.project ? h('fieldset', {}, h('legend', {}, 'Chapters'),
      h('div', { class: 'row', style: 'margin-bottom:8px' }, h('button', { class: 'plain', onclick: () => set(() => true) }, 'Whole project'), h('button', { class: 'plain', onclick: () => set((i) => i === P.active) }, 'Only the open one')),
      h('div', { class: 'chs' }, P.chapters.map((c, i) => h('label', { class: 'ck' }, boxes[i], headingOf(c.body) || c.name))),
      h('label', { class: 'ck', style: 'margin-top:6px' }, each, 'Make a separate file for each chapter')) : null,
    h('label', { class: 'ck' }, remarks, h('span', {}, 'Include comments')), dest, hint)
  function note() {
    remarks.parentElement.hidden = format !== 'html'
    if (dest) {
      nameRow.hidden = several()
      if (!named) name.value = fileBase(chosen())
      ext.textContent = '.' + format
      path.replaceChildren(h('bdi', {}, folder || 'No folder chosen yet'))
      path.title = folder || ''
      const home = dest.querySelector('.home')
      if (home) home.hidden = folder === P.dir
    }
    hint.textContent = (several() && desktop ? 'Each file is named after its chapter. ' : '') + { pdf: 'Pages, margins and page numbers come from your style.', odt: 'For LibreOffice. Comments go along as real comments.', html: 'One file that reads well on a phone.', md: each.checked ? 'Plain text files.' : 'One plain text file.' }[format]
  }
  note()
  const go = (what) => () => { store.set('format', format); return { what, format, include: chosen(), each: each.checked, comments: remarks.checked, folder, name: cleanName(name.value) } }
  ask('Export', null, [['Cancel', null], ['Preview pages', go('preview')], ['Export', go('export'), true]], body).then(guard(async (r) => {
    if (!r) return
    if (!r.include.length) return toast('Select at least one chapter.')
    if (r.what === 'preview') return preview(r.include)
    if (desktop && !r.folder) { r.folder = await pickFolder(); if (!r.folder) return; setExportDir(r.folder) }
    await runExport(r)
  }))
}
/** folder and name come from the dialog. Without them (from the page preview) the system's own window asks. */
async function runExport({ format, include, each, comments, folder, name }) {
  const groups = each && include.length > 1 ? include.map((i) => [i]) : [include]
  if (!desktop) {
    if (format === 'md') return exportMarkdown(include, each)
    if (format === 'pdf') {
      if (inClaude) toast('This browser preview can’t write PDFs. The desktop app can. Here are the pages.')
      return preview(include, !inClaude)
    }
  }
  let targets = null
  if (desktop) {
    if (folder) targets = groups.map((g) => join(folder, (groups.length > 1 ? fileBase(g) : name || fileBase(g)) + '.' + format))
    else {
      const t = await pickSave(join(exportDir() || '', fileBase(include) + '.' + format), format.toUpperCase(), format)
      if (!t) return
      targets = [t]
      setExportDir(dirOf(t))
    }
    // An export must never replace the text it is made from.
    const own = P.dir ? Object.keys(P.files()).map((n) => join(P.dir, n).toLowerCase()) : []
    if (targets.some((t) => own.includes(t.toLowerCase()))) return toast('That would overwrite a file of this document. Choose another name or folder.')
    if (folder) {
      const there = []
      for (const t of targets) if ((await fs.mtime(t)) != null) there.push(baseOf(t))
      if (there.length && !(await ask(there.length > 1 ? `Replace ${there.length} files?` : 'Replace this file?', `${there.slice(0, 5).join(', ')}${there.length > 5 ? '…' : ''} already ${there.length > 1 ? 'exist' : 'exists'} in that folder.`, [['Cancel', null], ['Replace', true, true]]))) return
    }
  }
  const zip = {}
  let opened = false
  for (const [n, g] of groups.entries()) {
    toast(groups.length > 1 ? `Exporting ${n + 1} of ${groups.length}…` : 'Exporting…')
    const file = fileBase(g) + '.' + format
    const target = targets?.[n]
    if (format === 'md') { pull(); await fs.write(target, groups.length > 1 || g.length === 1 ? P.chapterText(P.chapters[g[0]]) : g.map((i) => namespaced(P.chapters[i].body, i)).join('\n')); continue }
    const input3 = await gather(g)
    if (format === 'pdf') { opened = (await native('export_pdf', { html: printPage(input3), path: target })) === 'opened' || opened; continue }
    const data = format === 'odt' ? await odt(input3) : webPage({ ...input3, comments })
    if (target) await fs.write(target, data)
    else if (groups.length > 1) zip[file] = typeof data === 'string' ? strToU8(data) : data
    else await download(file, data)
  }
  if (Object.keys(zip).length) await download(fileBase(include) + '.zip', zipSync(zip))
  toast(opened ? 'No Chrome, Edge or Chromium found, so the pages opened in your browser. Choose “Save as PDF” in its print window.' : !desktop ? 'Export ready.' : `Saved ${groups.length > 1 ? groups.length + ' files' : baseOf(targets[0])} in ${baseOf(dirOf(targets[0])) || dirOf(targets[0])}.`)
}
/** In a browser: download the text files. */
async function exportMarkdown(include = [...P.chapters.keys()], each = true) {
  pull()
  const files = P.files()
  if (!P.project && Object.keys(files).length === 1) return download(P.chapters[0].name, Object.values(files)[0])
  if (!each && P.project) return download(fileBase(include) + '.md', include.map((i) => namespaced(P.chapters[i].body, i)).join('\n'))
  await download(fileBase(include) + '.zip', zipSync(Object.fromEntries(Object.entries(files).filter(([n]) => !P.chapters.some((c, i) => c.name === n && !include.includes(i))).map(([n, t]) => [n, strToU8(t)]))))
}
/** Joined chapters must not share footnote names. */
const namespaced = (body, i) => (i == null ? body : body.replace(/\[\^([^\]\s]+)\]/g, `[^${i + 1}-$1]`))

const preview = guard(async (include, print) => {
  document.getElementById('preview')?.remove()
  const info = h('span', {}, 'Laying out pages…')
  const frameEl = h('iframe', { title: 'Pages', sandbox: 'allow-scripts allow-modals' })
  const close = () => { removeEventListener('message', on); removeEventListener('keydown', esc); box.remove() }
  const on = (e) => {
    if (e.source !== frameEl.contentWindow || !e.data?.colofon) return
    if (e.data.colofon === 'pages') { info.textContent = `${e.data.total} ${e.data.total === 1 ? 'page' : 'pages'}`; if (print) frameEl.contentWindow.postMessage('print', '*') } else info.textContent = 'Could not lay out the pages: ' + e.data.message
  }
  const esc = (e) => { if (e.key === 'Escape') close() }
  const box = h('div', { id: 'preview', role: 'dialog', 'aria-label': 'Page preview' }, h('header', {}, info,
    !inClaude && h('button', { class: 'primary', onclick: guard(() => (desktop ? runExport({ format: 'pdf', include }) : frameEl.contentWindow.postMessage('print', '*'))) }, desktop ? 'Save PDF' : 'Print or save PDF'), h('button', { class: 'plain', onclick: close }, 'Close')), frameEl)
  addEventListener('message', on)
  addEventListener('keydown', esc)
  app.append(box)
  frameEl.srcdoc = printPage(await gather(include)).replace('</head>', `<style data-pagedjs-ignore>:root{--desk:${getComputedStyle(document.documentElement).getPropertyValue('--wash')}}@media(max-width:820px){.pagedjs_pages{zoom:${Math.max(0.35, (innerWidth - 24) / 794).toFixed(2)}}}</style></head>`)
})

/* ---------- GitHub: sync and versions ---------- */

const gitKey = () => 'git:' + P.dir + (P.project ? '' : '/' + P.chapters[0].name)
const gitCfg = () => (P.dir ? store.get(gitKey()) : null)
const WEB = 'docs/index.html'
let token = null
async function github(cfg = gitCfg()) {
  if (!cfg) throw new Error('Connect a GitHub repository first, under Sync.')
  token ??= await native('secret_get', { account: 'github' })
  if (!token) { openPanel('sync'); throw new Error('Enter your GitHub token again.') }
  return new GitHub({ ...cfg, branch: workBranch(cfg), token })
}
/* Drafts: with { branch } set, all work goes to that branch, and the branch that the web page is
   built from only changes when the text is put in review. Kept in the project, for every computer. */
const draftsCfg = () => (P.project ? P.config?.drafts : gitCfg()?.drafts) || null
const workBranch = (cfg) => draftsCfg()?.branch || cfg.branch
const SKIP = '[CI Skip] ' // Cloudflare builds nothing for a commit that starts with this
/** Which files on GitHub belong to this document. */
function wanted(path) {
  if (/^(functions|reviews)\//.test(path)) return false
  if (!P.project) return [P.chapters[0].name, P.names.css, P.names.bib, 'zotero.bib'].includes(path) || [...metaImages(P.meta), ...localImages(P.chapters[0].body)].includes(path)
  return path === CONFIG || path === 'style.css' || /^[^/]+\.bib$/.test(path) || (/\.(md|markdown|txt)$/i.test(path) && !/^(docs\/|README|LICEN[SC]E)/i.test(path)) || (isImage(path) && !path.startsWith('docs/'))
}

/* Comments from reviewers. The setting travels with the project, so it holds on every computer. */
const reviewCfg = () => (P.project ? P.config?.review : gitCfg()?.review) || null
function setReview(v) {
  if (P.project) { P.config = { ...P.config, review: v }; P.touch('config') } else store.set(gitKey(), { ...gitCfg(), review: v })
}
/** Puts comments from the web page into the chapters. Returns the ids of those that are safely on disk. */
async function takeIn(items, all) {
  pull()
  // Another computer may have collected some already, without having ticked them off yet.
  const text = P.chapters.map((c) => c.body).join('\n')
  const line = (x) => { const r = remark(x); return `${r.author} (${r.date}): ${r.text}<<}` }
  const here = items.filter((x) => text.split(line(x)).length - 1 >= all.filter((y) => line(y) === line(x)).length).map((x) => x.id)
  items = items.filter((x) => !here.includes(x.id))
  if (!items.length) return here
  const raw = !source.hidden
  const doc = (c) => (raw ? editor.parse(c.body) : c === P.chapter ? editor.state.doc : c.state ? c.state.doc : editor.parse(c.body))
  const { steps, taken } = collect(P.chapters.map((c) => ({ name: c.name, doc: doc(c) })), items, newId, all)
  for (const { name, tr } of steps) {
    const c = P.chapters.find((k) => k.name === name)
    const replay = (state) => { const t = state.tr; tr.steps.forEach((s) => t.step(s)); return t.setMeta('addToHistory', false) }
    if (!raw && c === P.chapter) editor.view.dispatch(replay(editor.state))
    else {
      c.body = toMarkdown(tr.doc)
      if (raw) { if (c === P.chapter) { const y = source.scrollTop; source.value = c.body; source.scrollTop = y } } else if (c.state) c.state = c.state.apply(replay(c.state))
    }
    c.words = null
    P.touch(name)
  }
  await flush()
  if (P.dirty.size) return []
  return here.concat(taken.filter((id) => { const x = items.find((k) => k.id === id), r = remark(x); return P.chapters.some((c) => c.body.includes(`${r.author} (${r.date})`)) }))
}
let syncing = false, lastSync = 0
const sync = async (quiet, name, always = !!name) => {
  const cfg = gitCfg()
  if (!cfg) { if (!quiet) openPanel('sync'); return }
  if (syncing) { if (!quiet) toast('Already syncing.'); return }
  syncing = true
  lastSync = Date.now()
  const p = P
  try {
    await flush()
    const gh = await github(cfg)
    setStatus('Syncing…')
    const work = workBranch(cfg), apart = work !== cfg.branch
    let known = cfg.known || {}
    if (work !== (cfg.on || cfg.branch)) {
      // Drafts were switched on or off on another computer. What both sides share is where the branches parted.
      const was = cfg.on || cfg.branch
      if (apart && !(await gh.head())) await gh.branchFrom((await new GitHub({ ...cfg, token }).head()).commit)
      const { base } = await gh.compare(was)
      known = Object.fromEntries(Object.entries((await gh.at(base)).files).filter(([f]) => wanted(f)))
    }
    const local = [...Object.keys(P.files()), ...metaImages(P.meta), ...P.chapters.flatMap((c) => localImages(c.body))]
    const label = (r) => (apart ? SKIP : '') + title(r)
    const title = (r) => name || (r.sent.length + r.merged.length ? 'Update ' + [...r.sent, ...r.merged].slice(0, 3).join(', ') + (r.sent.length > 3 ? ` and ${r.sent.length - 3} more` : '') : 'Update web page')
    const io = { read: (n) => fs.readOr(join(p.dir, n)), write: (n, b) => fs.write(join(p.dir, n), b) }
    const files = () => (apart ? {} : siteFiles(cfg))
    const r = await syncRepo(gh, io, { local, wanted, known, message: label, always, extra: files() })
    if (P !== p) return
    let taken = cfg.taken || [], fresh = 0
    const remember = () => store.set(gitKey(), { ...gitCfg(), known, taken, on: work })
    remember()
    if (r.received.length || r.merged.length) { if (P.dirty.size || P.chapter.stale) await flush(); else await reload() }
    const front = apart ? new GitHub({ ...cfg, token }) : gh
    const box = reviewCfg() && !r.again ? (apart ? (await front.head())?.files : r.remote)?.[INBOX] : null
    if (box) {
      const read = async (sha) => { try { return JSON.parse(dec(await gh.blob(sha))).items || [] } catch { return [] } }
      const items = await read(box)
      taken = taken.filter((id) => items.some((x) => x.id === id))
      const open = items.filter((x) => !x.done && !taken.includes(x.id))
      const got = open.length ? await takeIn(open, items) : []
      fresh = got.length
      taken.push(...got)
      remember()
      // The comments are on GitHub before, or together with, the note that they were collected.
      if (items.some((x) => !x.done && taken.includes(x.id))) {
        const inbox = async (remote) => (remote[INBOX] ? tidyInbox(dec(await gh.blob(remote[INBOX])), taken, true) : null)
        const note = (r) => `${apart ? SKIP : ''}Collect ${fresh || 'review'} ${fresh === 1 ? 'comment' : 'comments'}`
        const r2 = await syncRepo(gh, io, { local, wanted, known, message: note, always: !apart, extra: apart ? {} : { [INBOX]: inbox, ...files() } })
        remember()
        if (apart && !r2.again) await editFile(front, INBOX, SKIP + 'Comments collected', (t) => t && tidyInbox(t, taken, false))
        r.conflicts.push(...r2.conflicts)
        if (r2.received.length || r2.merged.length) { if (P.dirty.size || P.chapter.stale) await flush(); else await reload() }
        if (r2.again) r.again = true
      }
    }
    setStatus('Saved and synced')
    if (r.conflicts.length) toast(`The same paragraph was changed on two computers. The other version is saved beside yours: ${r.conflicts.join(', ')}`)
    else if (fresh) toast(fresh === 1 ? 'A new comment from a reviewer.' : `${fresh} new comments from reviewers.`)
    else if (name) toast(`Version “${name}” saved.`)
    else if (!quiet) toast(r.received.length ? `Synced. ${r.received.length} ${r.received.length === 1 ? 'file' : 'files'} updated here.` : 'Synced.')
    if (r.again) autoSync(5000)
    return !r.again
  } catch (e) { if (P === p) setStatus('Saved, not synced'); if (!quiet || quiet === 'step') throw e } finally { syncing = false }
}
/** What the website consists of: the page, and the guard in front of it. */
const siteFiles = (cfg) => ({
  ...(cfg.web || reviewCfg() ? { [WEB]: async () => webPage({ ...(await gather([...P.chapters.keys()])), comments: !!cfg.webComments, review: reviewCfg() && P.chapters.map((c) => c.name) }) } : {}),
  ...(reviewCfg() ? { [GUARD]: () => guardFile({ ...reviewCfg(), repo: cfg.repo, branch: cfg.branch }) } : {}),
})
/** A sync that has to succeed before the next step. */
async function syncNow() {
  for (let i = 0; i < 5; i++) { while (syncing) await new Promise((r) => setTimeout(r, 200)); if (await sync('step')) return }
  throw new Error('The text kept changing. Try again when you have stopped typing.')
}
/** Everything as it is now goes to the branch that the web page is built from. */
async function toReview(sure) {
  await syncNow()
  const cfg = gitCfg(), drafts = await github(cfg), front = new GitHub({ ...cfg, token })
  const [now, shown, apart] = [await drafts.head(), await front.head(), await drafts.compare(cfg.branch)]
  const changed = P.chapters.filter((c) => now.files[c.name] !== shown.files[c.name])
  const other = Object.keys(now.files).some((f) => wanted(f) && now.files[f] !== shown.files[f] && !P.chapters.some((c) => c.name === f))
  // Changes made straight in the review version matter only when the draft doesn't hold them yet.
  const foreign = [], was = apart.files.some(wanted) ? (await drafts.at(apart.base)).files : {}
  for (const f of apart.files.filter(wanted)) {
    if (!shown.files[f] || now.files[f] === shown.files[f]) continue
    const [a, b, c] = await Promise.all([now.files[f], was[f], shown.files[f]].map((sha) => (sha ? drafts.blob(sha).then(dec) : null)))
    if (a == null || b == null || isImage(f) || (f === CONFIG ? mergeConfig(a, b, c) : mergeText(a, b, c)) !== a) foreign.push(f)
  }
  if (!sure || foreign.length) {
    const ok = await ask('Put in review?', changed.length || other ? 'Reviewers will see your text as it is now, with your replies to them.' : 'Nothing changed since the last time. The page is built again from the same text.', [['Cancel', null], ['Put in review', true, true]], h('div', {},
      changed.length > 0 && h('p', {}, 'Changed chapters:'), changed.length > 0 && h('ul', {}, changed.map((c) => h('li', {}, headingOf(c.body) || c.name))),
      foreign.length > 0 && h('p', { class: 'warn' }, `Changed directly in the review version, and replaced by your draft: ${foreign.join(', ')}. The replaced text stays in its history on GitHub.`)))
    if (!ok) return false
  }
  setStatus('Putting in review…')
  await putInReview(drafts, front, {
    wanted, message: 'Put in review',
    make: async (files) => {
      const out = {}
      if (files[INBOX]) out[INBOX] = tidyInbox(dec(await front.blob(files[INBOX])), [], true)
      for (const [f, make] of Object.entries(siteFiles(cfg))) out[f] = await make()
      return out
    },
  })
  store.set(gitKey(), { ...gitCfg(), reviewed: Date.now() })
  setStatus('Saved and synced')
  return true
}
const putInReviewNow = guard(async () => { try { if (await toReview()) { redrawSync(); toast('In review. The page shows it in a minute or two.') } } catch (e) { setStatus('Not put in review'); throw e } })
const redrawSync = () => { if (!$('panel').hidden && $('panel').dataset.name === 'sync') openPanel('sync') }
const setDrafts = (v) => {
  if (P.project) { const { drafts: _, ...rest } = P.config || {}; P.config = v ? { ...rest, drafts: v } : rest; P.touch('config') } else store.set(gitKey(), { ...gitCfg(), drafts: v })
}
const markConfig = (gh, v) => editFile(gh, CONFIG, SKIP + (v ? 'Work in drafts' : 'Work without drafts'), (t) => { if (!t) return null; const { drafts: _, ...c } = JSON.parse(t); return JSON.stringify(v ? { ...c, drafts: v } : c, null, 2) + '\n' })
async function draftsOn() {
  await flush()
  const cfg = gitCfg()
  await github(cfg) // makes sure there is a token
  const front = new GitHub({ ...cfg, token })
  const v = { branch: cfg.branch === 'drafts' ? 'drafts-work' : 'drafts' }
  while (syncing) await new Promise((r) => setTimeout(r, 200))
  const gh = new GitHub({ ...cfg, branch: v.branch, token })
  const there = await gh.head()
  if (there && (await front.compare(v.branch)).files.some((f) => wanted(f) && f !== CONFIG)) throw new Error(`Your repository already has a branch “${v.branch}” with other text in it. Rename or delete it on GitHub first.`)
  // Other computers learn it from the branch they already follow, so none of them keeps updating the page.
  if (P.project) await markConfig(front, v)
  if (there) await putInReview(front, gh, { wanted, make: () => ({}), message: SKIP + 'Drafts continue from here' })
  else await gh.branchFrom((await front.head()).commit)
  setDrafts(v)
  store.set(gitKey(), { ...gitCfg(), on: v.branch })
  await flush()
  await syncNow()
}
async function draftsOff() {
  if (!(await toReview(true))) return
  const cfg = gitCfg()
  if (P.project) await markConfig(await github(cfg), null)
  setDrafts(null)
  store.set(gitKey(), { ...gitCfg(), on: cfg.branch })
  await flush()
  await syncNow()
}
let syncTimer
/** One commit per pause in the writing, not one per keystroke. */
const autoSync = (wait = 120000) => { clearTimeout(syncTimer); if (desktop && gitCfg()?.auto) syncTimer = setTimeout(() => sync(true), wait) }

const repoField = (value = '') => h('input', { class: 'f', value, placeholder: 'yourname/thesis', autocapitalize: 'off', spellcheck: false })
const cleanRepo = (v) => { const r = v.trim().replace(/^(https?:\/\/)?github\.com\//, '').replace(/(\.git)?\/?$/, ''); return /^[\w.-]+\/[\w.-]+$/.test(r) ? r : null }
const tokenField = () => h('input', { class: 'f', type: 'password', autocomplete: 'off', placeholder: token || store.get('git:token') ? 'Unchanged' : 'github_pat_…' })
async function connect(repoValue, tokenValue) {
  const repo = cleanRepo(repoValue)
  if (!repo) throw new Error('Enter the repository as yourname/repository.')
  const t = tokenValue.trim() || token || (await native('secret_get', { account: 'github' }))
  if (!t) throw new Error('Enter a GitHub token.')
  const info = await new GitHub({ repo, token: t }).info()
  if (info.permissions && !info.permissions.push) throw new Error('This token can read the repository but not write to it.')
  token = t
  store.set('git:token', true)
  if (tokenValue.trim()) await native('secret_set', { account: 'github', value: t }).catch(() => toast('This computer has no password store, so the token is asked again next time.'))
  return { repo, branch: info.default_branch || 'main', open: !info.private }
}
const link = (url, text) => h('a', { href: url, onclick: (e) => { e.preventDefault(); openLink(url) } }, text)

function reviewers(c) {
  const v = reviewCfg()
  // The guard is part of the site, so with drafts it is written on its own; the text in review stays as it was.
  const save = guard(async (next, text) => {
    setReview(next); await flush(); openPanel('sync'); setStatus('Syncing…')
    if (!draftsCfg()) await sync('step', null, true)
    else {
      await syncNow()
      const cfg = gitCfg(), first = !v
      if (first) { if (!(await toReview())) return toast('Saved. Reviewers can comment after you put your text in review.') }
      else { const front = new GitHub({ ...cfg, token }); await editFile(front, GUARD, 'Reviewers: new settings', (old) => { const t = guardFile({ ...next, repo: cfg.repo, branch: cfg.branch }); return t === old ? t + '\n' : t }) }
      setStatus('Saved and synced')
    }
    toast(text)
  })
  const host = 'https://dash.cloudflare.com/'
  if (v) return [
    h('h3', {}, 'Reviewers'),
    h('label', { class: 'ck' }, h('input', { type: 'checkbox', checked: !!v.open, onchange: (e) => save({ ...v, open: e.target.checked }, e.target.checked ? 'Reviewers can comment again in a minute or two.' : 'Commenting is closed in a minute or two. The page stays readable.') }), h('span', {}, 'Reviewers can comment on the web page')),
    h('p', { class: 'hint' }, `Their comments appear beside your text at the next sync, with their e-mail address. Reply or resolve them here; the page follows${draftsCfg() ? ' when you put your text in review' : ''}. Everyone you invite sees these comments.`),
    h('details', { class: 'hint' }, h('summary', {}, 'Page says comments are not set up?'), h('p', {}, 'In Cloudflare, open your Pages project, then Settings, Variables and Secrets. Add a secret named GITHUB_TOKEN with a GitHub token for only this repository (Contents: read and write). Then press the button below.')),
    h('div', { class: 'row' }, h('button', { class: 'plain', onclick: () => save({ ...v }, 'The page is being built again. Give it a minute or two.') }, 'Build the page again'), h('button', { class: 'plain', onclick: guard(async () => { const got = await accessForm(v); if (got) await save({ ...v, ...got }, 'Saved. The page follows in a minute or two.') }) }, 'Change login…')),
  ]
  return [
    h('h3', {}, 'Reviewers'),
    h('p', {}, 'Let your supervisor highlight and comment on the web page, on a phone or a computer. They sign in with their e-mail address through Cloudflare Access.'),
    h('div', { class: 'row' }, h('button', { class: 'plain', onclick: guard(async () => {
      const got = await accessForm()
      if (got) await save({ ...got, open: true }, 'Done here. Add the GITHUB_TOKEN secret in Cloudflare next.')
    }) }, 'Set up reviewing…')),
  ]
  function accessForm(old) {
    const f = h('textarea', { class: 'f', rows: 4, placeholder: 'https://yourteam.cloudflareaccess.com/cdn-cgi/access/login/…', spellcheck: false }, old ? `${old.team}.cloudflareaccess.com ${old.aud}` : '')
    const box = h('div', {}, h('ol', { class: 'steps' }, h('li', {}, 'Protect your page with Cloudflare Access first, and allow the e-mail addresses of your reviewers. ', link(host, 'Open Cloudflare'), '.'), h('li', {}, 'Open your page in a private window. You land on Cloudflare’s login page.'), h('li', {}, 'Copy the whole address of that login page and paste it here.')), h('label', { class: 'fl' }, 'Address of the login page', f))
    return ask('Who may comment', 'Colofon uses this to check that every visitor really signed in.', [['Cancel', null], ['Save', () => { const a = readAccess(f.value); if (!a) toast('That is not the login page’s address. It holds “cloudflareaccess.com” and a long code after “kid=”.'); return a }, true]], box)
  }
}
function syncPanel() {
  if (!desktop) return h('p', {}, 'Sync works in the desktop app.')
  const c = gitCfg()
  if (c) {
    const set = (k) => (e) => { store.set(gitKey(), { ...gitCfg(), [k]: e.target.checked }); if (k === 'web' || k === 'webComments') openPanel('sync') }
    const check = (k, label, on) => h('label', { class: 'ck' }, h('input', { type: 'checkbox', checked: on, onchange: set(k) }), h('span', {}, label))
    return [
      h('p', {}, 'Connected to ', link('https://github.com/' + c.repo, c.repo), '.'),
      c.open && h('p', { class: 'warn' }, 'This repository is public: anyone can read your text, sources and comments. Make it private in its settings on GitHub.'),
      h('div', { class: 'row' }, h('button', { class: 'primary', onclick: guard(() => sync()) }, 'Sync now'), h('button', { class: 'plain', onclick: () => openPanel('versions') }, 'Versions')),
      h('h3', {}, 'When'), check('auto', 'Sync by itself after a pause in writing', c.auto),
      h('h3', {}, 'Web page'), reviewCfg() ? null : check('web', 'Add a page for reading on a phone', c.web), (c.web || reviewCfg()) && check('webComments', reviewCfg() ? 'Also show my own comments on it' : 'Show comments on it', c.webComments),
      h('p', { class: 'hint' }, `Saved as ${WEB} in the repository. It has no address until you publish it: use Cloudflare Pages with Access to keep it private, because GitHub Pages makes it public. The README has the steps.`),
      (c.web || reviewCfg()) && h('h3', {}, 'Drafts'),
      (c.web || reviewCfg()) && h('label', { class: 'ck' }, h('input', { type: 'checkbox', checked: !!draftsCfg(), onchange: guard(async (e) => {
        const on = e.target.checked
        try {
          if (!on && !(await ask('Stop using drafts?', 'Reviewers will see your text as it is now, and every change after that at each sync.', [['Cancel', null], ['Stop using drafts', true]]))) return
          setStatus('Syncing…')
          await (on ? draftsOn() : draftsOff())
          toast(on ? 'From now on the page only changes when you put your text in review.' : 'The page follows your text again.')
        } finally { redrawSync() }
      }) }), h('span', {}, 'Only show what I put in review')),
      draftsCfg() && h('div', { class: 'row' }, h('button', { class: 'primary', onclick: putInReviewNow }, 'Put in review…')),
      draftsCfg() && h('p', { class: 'hint' }, `${c.reviewed ? 'Last put in review from this computer: ' + new Date(c.reviewed).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '. ' : ''}You work in the branch “${draftsCfg().branch}”. New comments still come in at every sync.`),
      ...reviewers(c),
      h('div', { class: 'row' }, h('button', { class: 'plain', onclick: () => { store.set(gitKey(), null); openPanel('sync'); toast('Disconnected. Your files stay here and on GitHub.') } }, 'Disconnect')),
    ]
  }
  const repo = repoField(), tok = tokenField()
  return [
    h('p', {}, 'Keep this document in a private GitHub repository. You get every earlier version, and the same text on all your computers.'),
    h('ol', { class: 'steps' }, h('li', {}, link('https://github.com/new?visibility=private', 'Make a new repository'), ', set to Private.'), h('li', {}, link('https://github.com/settings/personal-access-tokens/new', 'Make a token'), ' for only that repository, with “Contents: read and write”.'), h('li', {}, 'Fill in both here.')),
    h('label', { class: 'fl' }, 'Repository', repo), h('label', { class: 'fl' }, 'Token', tok),
    h('p', { class: 'hint' }, 'The token goes into your computer’s password store, not into your files.'),
    h('div', { class: 'row' }, h('button', { class: 'primary', onclick: guard(async () => {
      if (!P.dir) { await saveAs(); if (!P.dir) return }
      const c2 = await connect(repo.value, tok.value)
      if (c2.open && !(await ask('This repository is public', 'Anyone on the internet could read your text, sources and comments.', [['Cancel', null], ['Use it anyway', true]]))) return
      const head = await new GitHub({ ...c2, token }).head()
      if (P.project && head?.files[CONFIG] && !(await ask('This repository already holds a project', 'Combine it with the one that is open? To get the project from GitHub onto this computer, choose File, Open from GitHub instead.', [['Cancel', null], ['Combine', true]]))) return
      store.set(gitKey(), { ...c2, auto: true, web: false, known: {} })
      drawTop(); openPanel('sync'); await sync()
    }) }, 'Connect')),
  ]
}

async function openGitHub() {
  if (!(await leave())) return
  const repo = repoField(), tok = tokenField()
  const v = await ask('Open from GitHub', 'Next, choose where to keep it on this computer.', [['Cancel', null], ['Choose folder…', () => [repo.value, tok.value], true]], h('div', {}, h('label', { class: 'fl' }, 'Repository', repo), h('label', { class: 'fl' }, 'Token', tok)))
  if (!v) return
  const cfg = await connect(...v)
  const gh = new GitHub({ ...cfg, token })
  let gh2 = gh, head = await gh.head(), on = cfg.branch
  // A project that works in drafts continues there.
  if (head?.files[CONFIG]) try { const b = JSON.parse(dec(await gh.blob(head.files[CONFIG]))).drafts?.branch; if (b) { gh2 = new GitHub({ ...cfg, branch: b, token }); const d = await gh2.head(); if (d) { head = d; on = b } } } catch { /* read the main branch */ }
  const texts = Object.keys(head?.files || {}).filter((f) => safePath(f) && /^[^/]+\.(md|markdown)$/i.test(f) && !/^readme/i.test(f))
  if (!head?.files[CONFIG] && !texts.length) return toast('That repository holds no Markdown documents.')
  const parent = await pickFolder()
  if (!parent) return
  const dir = join(parent, cfg.repo.split('/')[1])
  if ((await fs.mtime(dir)) != null) return toast('That folder already has one with this name. Open it there; sync brings it up to date.')
  const known = {}
  for (const [f, sha] of Object.entries(head.files)) {
    if (!safePath(f) || f.startsWith('docs/') || !(f === CONFIG || isImage(f) || /\.(md|markdown|txt|css|bib)$/i.test(f)) || /^readme/i.test(f)) continue
    await fs.write(join(dir, f), await gh.blob(sha))
    known[f] = sha
  }
  if (!head.files[CONFIG]) await fs.write(join(dir, CONFIG), JSON.stringify({ format: 1, meta: { title: cfg.repo.split('/')[1], theme: 'thesis' }, chapters: texts }, null, 2) + '\n')
  show(await openPath(join(dir, CONFIG)))
  store.set(gitKey(), { ...cfg, auto: true, web: WEB in head.files, known, on })
  drawTop()
  toast('Ready. This project now syncs with GitHub.')
}

function versionsPanel() {
  const list = h('div', {}, h('p', { class: 'hint' }, 'Loading…'))
  let whole = false, page = 1
  const load = guard(async (more) => {
    const c = P.chapter
    if (!more) page = 1
    let items
    try { items = await (await github()).versions(whole ? null : c.name, page) } catch (e) { list.replaceChildren(h('p', { class: 'hint' }, msg(e))); return }
    items.forEach((v) => { v.message = v.message.replace(SKIP, '') })
    if (!more) list.replaceChildren()
    list.querySelector('.more')?.remove()
    if (!items.length && !more) list.append(h('p', { class: 'hint' }, 'No versions yet. They appear after the first sync.'))
    const show2 = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
    list.append(...items.map((v) => h('div', { class: 'src' }, h('b', {}, v.message.split('\n')[0]), h('br'), h('span', { class: 'when' }, `${show2.format(new Date(v.date))}, ${v.author}`), h('br'), h('button', { class: 'lnk', onclick: guard(() => compare(v, c)) }, 'Compare with now'))))
    if (items.length === 30) list.append(h('button', { class: 'plain more', onclick: () => { page++; load(true) } }, 'Older versions'))
  })
  if (!gitCfg()) return [h('p', {}, 'Every version of your text is kept once this document is connected to GitHub.'), h('button', { class: 'primary', onclick: () => openPanel('sync') }, 'Set up')]
  load()
  return [
    h('div', { class: 'row', style: 'margin:0 0 4px' }, h('button', { class: 'primary', onclick: guard(async () => {
      const name = h('input', { class: 'f', placeholder: 'First draft to supervisor' })
      const v = await ask('Name this version', 'You can find it back by this name later.', [['Cancel', null], ['Save version', () => name.value.trim() || 'Version of ' + new Date().toLocaleDateString(), true]], name)
      if (v) { await sync(false, v); load() }
    }) }, 'Save a named version')),
    P.project && pick('Show', 'chapter', [['chapter', `Changes to ${P.chapter.name}`], ['all', 'Changes to the whole project']], (x) => { whole = x === 'all'; load() }),
    h('div', { style: 'margin-top:8px' }, list),
  ]
}
async function compare(v, c) {
  pull()
  const bytes = await (await github()).fileAt(v.sha, c.name)
  if (!bytes) return toast(`${c.name} did not exist yet in that version.`)
  const old = chapterFile(dec(bytes))
  const parts = diffWordsWithSpace(old.body, c.body)
  const nothing = parts.every((x) => !x.added && !x.removed)
  const view = h('div', { class: 'diff' }, parts.map((x, i) => {
    if (x.added) return h('ins', {}, x.value)
    if (x.removed) return h('del', {}, x.value)
    // Leave out long stretches that did not change.
    if (x.value.length < 500) return x.value
    return [i ? x.value.slice(0, 180) : '', h('span', { class: 'gap' }, ' … '), i < parts.length - 1 ? x.value.slice(-180) : '']
  }))
  const go = await ask(nothing ? 'Nothing changed since then' : `Changes since “${v.message.split('\n')[0]}”`, nothing ? null : `${c.name}. Struck out: removed since. Underlined: added since.`, [['Close', null], !nothing && ['Bring back that version', true, true]].filter(Boolean), nothing ? null : view)
  if (!go) return
  // Commit first, so the text being replaced can be found again.
  while (syncing) await new Promise((r) => setTimeout(r, 200))
  await sync(false, `Before going back to an older ${c.name}`)
  if (c !== P.chapters.find((k) => k.name === c.name)) c = P.chapters.find((k) => k.name === c.name)
  c.body = old.body
  c.state = null
  c.words = null
  if (!P.project) { P.meta = old.meta; app.classList.toggle('numbered', isOn(P.meta.numbered, false)); applyStyle() }
  P.counted = null
  touch(c.name)
  if (c === P.chapter) loadChapter(); else later()
  toast(`${c.name} is back to that version. The text it replaced is under Versions too.`)
}

/* ---------- Start ---------- */

editor = createEditor($('sheet'), ctx)
editor.on('selectionUpdate', () => {
  const m = editor.state.selection.$from.marks().find((k) => k.type.name === 'comment') || editor.state.doc.nodeAt(editor.state.selection.from)?.marks.find((k) => k.type.name === 'comment')
  const id = m?.attrs.id || null
  if (id !== activeComment && editor.view.hasFocus()) { activeComment = id; drawComments() }
})
makeSheets()
caret = createCaret(editor, desk, { typewriter })
editor.on('selectionUpdate', () => { clearTimeout(drawFoot.t); drawFoot.t = setTimeout(drawFoot, 60) })
addEventListener('resize', () => { if (sheets.on !== showPages()) applyStyle() })
$('scrim').onclick = () => app.classList.add('nonav')
if (innerWidth <= 760) app.classList.add('nonav')

addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return
  const f = { s: cmd.save, o: cmd.open, p: () => exportDialog(), f: openFind, j: toggleFocus, k: palette, '/': () => sourceMode(source.hidden) }[e.key.toLowerCase()]
  if (f && !e.defaultPrevented) { e.preventDefault(); f() }
})
addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.altKey && e.code === 'KeyP') { e.preventDefault(); togglePages() } })
addEventListener('keydown', (e) => { if (e.key === 'Escape' && app.classList.contains('focusing') && !document.querySelector('dialog[open], .popover, .suggest:not([hidden])')) toggleFocus() })
addEventListener('beforeunload', () => { pull(); if (!P.dir) keepDraft(P) })

if (desktop) {
  addEventListener('focus', guard(async () => {
    await saving
    if (!P.dir || clashing) return
    const names = await P.outside()
    if (names.length && !P.dirty.size) { await reload(); toast('Updated: this document changed on disk.') } else if (names.length) await flush()
    refreshZotero(true)
    if (gitCfg()?.auto && Date.now() - lastSync > 60000) sync(true)
  }))
  setInterval(() => { if (gitCfg()?.auto && Date.now() - lastSync > 600000) sync(true) }, 60000)
  import('@tauri-apps/api/window').then(({ getCurrentWindow }) => {
    const w = getCurrentWindow()
    w.onCloseRequested(async (e) => { e.preventDefault(); if (P.pristine || (await leave())) { if (!P.dir) dropDraft(); else if (gitCfg()?.auto) { setStatus('Syncing before closing…'); await Promise.race([sync(true), new Promise((r) => setTimeout(r, 10000))]) } w.destroy() } })
  })
}

applyLook()
async function start() {
  // A page that reloads under someone keeps what they typed.
  const saved = draft()
  if (desktop) {
    const path = (await native('startup_file')) || (saved ? null : store.get('last'))
    if (path) try { return show(await openPath(path)) } catch (e) { toast(msg(e)) }
  }
  if (saved) return show(saved)
  const p = sample()
  p.pristine = true
  show(p)
}
start().then(async () => {
  if (!desktop) return
  await update.started()
  if (store.get('justUpdated')) { store.set('justUpdated', false); toast(`Colofon is now version ${update.VERSION}.`) }
  if (store.get('updateRepo') && Date.now() - store.get('updateChecked', 0) > 72e6) lookForUpdate().catch(() => {})
})
if (import.meta.env.DEV || import.meta.env.VITE_TEST || location.hash === '#test') window.colofon = { get P() { return P }, get editor() { return editor }, show, openPath, gather, odt, printPage, webPage, sync, setGit: (c, t) => { store.set(gitKey(), c); token = t }, runExport, refreshZotero, update, applyUpdate, flatten, setReview, templateDialog, TEMPLATES, draftsOn, draftsOff, toReview, get sheets() { return sheets } }
