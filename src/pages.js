// Page view: the sheets you see are the export itself. A frame lays the document out with the same
// code as the PDF and shows the result. The editor lies on top of it with invisible text, so the
// cursor, selections and comments work, and every line of it is moved to where the paper has it.
// While you type, the editor's own text shows; when you pause, the sheets are laid out again.
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { h } from './ui.js'

/* ---------- Where every block belongs ---------- */

const key = new PluginKey('pages')
const EMPTY = { items: [], set: DecorationSet.empty, pairs: new Map() }
/**
 * items: places on paper, in the order of the text: { from, … }. One item starts at a block, or
 * inside one where a block runs on in the next column or page. Everything up to the next item
 * moves along with it, also what is typed later.
 */
function decorate(doc, items) {
  const list = [], pairs = new Map()
  const cls = (k, j) => { const c = j == null ? 'pg' + k : `pg${k}-${j}`; pairs.set(c, [k, j]); return c }
  let i = -1
  doc.forEach((node, pos) => {
    while (i + 1 < items.length && items[i + 1].from <= pos) i++
    const j = i, end = pos + node.nodeSize
    if (j >= 0) list.push(Decoration.node(pos, end, { class: cls(j) + (items[j].full ? ' pgfull' : '') }))
    while (i + 1 < items.length && items[i + 1].from < end) {
      i++
      const a = items[i].from, b = Math.min(end, items[i + 1]?.from ?? end), c = cls(i, j < 0 ? null : j)
      const walk = (n, p) => n.forEach((child, off) => {
        const from = p + off, to = from + child.nodeSize
        if (to <= a || from >= b) return
        if (child.isBlock && from >= a && to <= b) list.push(Decoration.node(from, to, { class: c }))
        else if (child.isTextblock) list.push(Decoration.inline(Math.max(a, from + 1), Math.min(b, to - 1), { class: c }))
        else if (child.isBlock) walk(child, from + 1)
      })
      if (items[i].word) list.push(Decoration.inline(...items[i].word, { class: 'pgword' }))
      if (node.isTextblock) list.push(Decoration.inline(Math.max(a, pos + 1), Math.min(b, end - 1), { class: c }))
      else walk(node, pos + 1)
    }
  })
  return { items, set: DecorationSet.create(doc, list), pairs }
}
export const Pages = Extension.create({
  name: 'pages',
  addProseMirrorPlugins: () => [new Plugin({
    key,
    state: {
      init: () => EMPTY,
      apply(tr, was) {
        const next = tr.getMeta(key)
        if (next) return next.length ? decorate(tr.doc, next) : EMPTY
        if (!tr.docChanged || !was.items.length) return was
        return decorate(tr.doc, was.items.map((x) => ({ ...x, from: tr.mapping.map(x.from, -1), at: tr.mapping.map(x.at, 1), word: x.word && x.word.map((p) => tr.mapping.map(p)) })))
      },
    },
    props: { decorations: (s) => key.getState(s)?.set },
  })],
})

/* ---------- Inside the frame ---------- */

const LETTERS = '.footnote, cite, math, .secnum, .label, [data-footnote-call]'
/**
 * Runs in the frame after the layout. For every block, and for every place where a block goes on in
 * another column or page: its number, how many letters came before, and where its first letter is.
 */
export const PROBE = `(() => {
  const SKIP = '${LETTERS}'
  const items = [], seen = {}, ids = {}, starts = {}, sheets = []
  let calls = 0, title = null
  const root = document.querySelector('.pagedjs_pages').getBoundingClientRect()
  const range = document.createRange()
  document.querySelectorAll('.pagedjs_page').forEach((p) => {
    if (p.querySelector('.viewblank')) { p.style.display = 'none'; return }
  })
  const pages = [...document.querySelectorAll('.pagedjs_page')].filter((p) => p.style.display !== 'none')
  let colW = 0, fullW = 0
  pages.forEach((p, page) => {
    const box = p.getBoundingClientRect()
    sheets.push({ x: box.left - root.left, y: box.top - root.top, w: box.width, h: box.height })
    p.querySelectorAll('[id]').forEach((e) => { if (!(e.id in ids)) ids[e.id] = page + 1 })
    const main = p.querySelector('.pagedjs_page_content main.doc')
    if (!main) return
    const head = main.querySelector('.titlepage')
    if (head) { const r = head.getBoundingClientRect(); title = { page, y: r.bottom - root.top } }
    const cs = getComputedStyle(main), left = main.getBoundingClientRect().left + parseFloat(cs.paddingLeft)
    const multi = cs.columnCount !== 'auto' || cs.columnWidth !== 'auto'
    const ruler = main.appendChild(document.createElement('div'))
    ruler.style.cssText = 'margin:0;padding:0;border:0;height:0'
    const width = ruler.getBoundingClientRect().width
    ruler.remove()
    const gap = multi ? (cs.columnGap === 'normal' ? parseFloat(cs.fontSize) : parseFloat(cs.columnGap)) || 0 : 0
    colW ||= width
    fullW ||= main.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
    const column = (x) => (multi ? Math.floor((x - left + gap / 2) / (width + gap)) : 0)
    const done = new Set()
    for (const el of main.querySelectorAll('[data-b]')) {
      const b = el.dataset.b, atom = el.matches('.listhead, .toc, .references')
      if (done.has(b) || el.parentElement.closest('[data-b="' + b + '"]') || (atom && b in seen)) continue
      done.add(b)
      const ch = b.split('.')[0]
      if (!(ch in starts)) starts[ch] = { page: page + 1, notes: calls }
      let n = seen[b] || 0, now = null
      const add = (r, c, letter) => items.push({ b, n, page, col: c, x: r.left - root.left, y: r.top - root.top, letter, atom, full: multi && getComputedStyle(el).columnSpan === 'all' })
      const w = document.createTreeWalker(el, 4)
      while (w.nextNode()) {
        const t = w.currentNode
        // A word cut by the end of a page has a hyphen that is not in the text.
        const text = t.parentElement.closest('.pagedjs_hyphen') ? t.data.replace(/[\\u2010\\u2011]$/, '') : t.data
        if (!/\\S/.test(text) || (!atom && t.parentElement.closest(SKIP))) continue
        range.selectNodeContents(t)
        const cols = new Set([...range.getClientRects()].filter((r) => r.width).map((r) => column(r.left + 1)))
        if (now != null && (atom || (cols.size === 1 && cols.has(now)))) { n += text.replace(/\\s/g, '').length; continue }
        for (let i = 0; i < text.length; i++) {
          if (/\\s/.test(text[i])) continue
          range.setStart(t, i); range.setEnd(t, i + 1)
          // The first letter after a hyphen has two places: that of the hyphen comes first.
          const r = [...range.getClientRects()].filter((q) => q.width).pop()
          if (r) { const c = column(r.left + 1); if (c !== now) { if (now == null || !atom) add(r, c, true); now = c } }
          n++
        }
      }
      if (now == null) { const r = (el.matches('hr') ? el : el.querySelector('img, math, hr, cite') || el).getBoundingClientRect(); add(r, column(r.left + 1), false) }
      seen[b] = n
    }
    calls += p.querySelectorAll('[data-footnote-call]').length
  })
  const all = document.querySelector('.pagedjs_pages')
  addEventListener('message', (e) => {
    const m = e.data
    if (m.numbers) {
      const { page, pages: total, notes, ids: at } = m.numbers
      const own = getComputedStyle(all).counterReset.replace(/\\b(page|pages|footnote|footnote-marker) -?\\d+/g, '').replace(/none/, '')
      all.style.counterReset = own + ' page ' + page + ' pages ' + total + ' footnote ' + notes + ' footnote-marker ' + notes
      document.querySelectorAll('.toc a').forEach((a) => { const n = at[decodeURIComponent(a.getAttribute('href').slice(1))]; if (n) a.dataset.at = n })
    }
    if ('hide' in m) document.documentElement.dataset.hide = m.hide == null ? '' : 'yes'
  })
  return { items, sheets, ids, starts, notes: calls, title, colW, fullW, width: root.width, height: root.height }
})()`
/** Styles for the frame. hide: the chapter that is being edited. */
export const viewCss = (chapter) => `@media screen {
  html, body { background: none !important; }
  .pagedjs_pages { gap: 22px !important; padding: 0 !important; align-items: flex-start !important; }
  [data-hide=yes] [data-b^="${chapter}."]:not(.listhead, .toc, .references) { visibility: hidden !important; }
}
.doc .toc a[data-at]::after { content: attr(data-at) !important; }`

/* ---------- In the editor ---------- */

/** The place of letter n (white space not counted) in a node that starts at pos. */
function letterAt(node, pos, n) {
  let left = n, found = null
  if (node.isText) return null
  node.descendants((t, p) => {
    if (found != null) return false
    if (t.isText) for (let i = 0; i < t.text.length; i++) if (!/\s/.test(t.text[i]) && left-- === 0) { found = pos + 1 + p + i; break }
    return found == null
  })
  return found
}

export function createPages({ editor, sheet, desk, html, setup, ready, whole, moved, open, busyWith }) {
  let on = false, timer = 0, slow = 0, busy = false, again = false, run = 0
  let frame = null // the sheets on show
  let laying = null
  let result = null // { probe, include, blank }
  let info = null // numbers of the whole document
  let nat = null // where the editor would put things by itself: Map of item number → { x, y }
  let took = 600
  const css = document.head.appendChild(h('style', {}))
  const view = () => editor.view
  const post = (m) => frame?.contentWindow?.postMessage(m, '*')
  const state = () => key.getState(editor.state) || EMPTY

  /* The frame has to be in sight while it works: browsers pause frames that are not. */
  const follow = () => { if (laying) laying.style.top = Math.max(0, desk.scrollTop - sheet.offsetTop) + 'px' }
  desk.addEventListener('scroll', follow, { passive: true })
  const lay = (include, blank) => new Promise((resolve, reject) => {
    laying?.stop()
    const f = h('iframe', { sandbox: 'allow-scripts', title: 'Pages', tabindex: '-1', 'aria-hidden': 'true', class: 'paperframe laying' })
    laying = f
    const t0 = performance.now()
    const end = (v) => {
      clearTimeout(stop); removeEventListener('message', hear)
      if (laying === f) laying = null
      if (v) { took = performance.now() - t0; resolve([f, v]) } else { f.remove(); reject(new Error('The pages could not be laid out.')) }
    }
    const stop = setTimeout(() => end(null), 90000)
    f.stop = () => end(null)
    const hear = (e) => { if (e.source !== f.contentWindow || !e.data?.colofon) return; if (e.data.colofon === 'probe') end(e.data.pages); if (e.data.colofon === 'error') end(null) }
    addEventListener('message', hear)
    html(include, blank).then((page) => { if (laying !== f) return end(null); sheet.prepend(f); follow(); f.srcdoc = page }, (e) => { end(null); reject(e) })
  })

  const setNumbers = () => {
    const i = ready().index
    if (info && result) post({ numbers: result.include.length > 1 || ready().chapters.length === 1 ? { page: 0, pages: result.probe.sheets.length, notes: 0, ids: {} } : { page: (info.starts[i]?.page || 1) - 1, pages: info.sheets.length, notes: info.starts[i]?.notes || 0, ids: info.ids } })
  }
  // Left and right pages can have other margins, and only the very first page is :first. Sheets
  // that are left out of sight keep that the same for a chapter further on.
  const blanks = (i) => { const n = (info?.starts[i]?.page || (i ? 2 : 1)) - 1; return n < 1 ? 0 : n % 2 ? 1 : 2 }

  async function update() {
    timer = 0
    if (!on) return
    if (busy) { again = true; return }
    if (waits()) return
    busy = true
    const me = ++run
    const { index, chapters } = ready()
    const doc = editor.state.doc
    const include = whole() ? [...chapters.keys()] : [index]
    const blank = include.length > 1 ? 0 : blanks(index)
    try {
      const [f, probe] = await lay(include, blank)
      if (!on || me !== run) f.remove()
      else if (editor.state.doc !== doc || ready().chapters[ready().index] !== chapters[index]) { f.remove(); again = true }
      else {
        result = { probe, include, blank }
        if (include.length > 1 || chapters.length === 1) info = probe
        const old = frame
        frame = f
        f.classList.remove('laying')
        f.style.top = '0'
        f.style.width = probe.width + 'px'
        f.style.height = probe.height + 'px'
        place()
        setNumbers()
        old?.remove()
        clearTimeout(slow)
        slow = 0
        if (include.length === 1 && chapters.length > 1) slow = setTimeout(count, info ? 4000 : 150)
      }
    } catch (e) { if (on && me === run) console.warn(e) } finally { busy = false }
    if (again) { again = false; later(300) }
  }
  /** Page numbers and the table of contents need the whole document. */
  async function count() {
    slow = 0
    if (!on || busy || !result) return
    busy = true
    const { index, chapters } = ready()
    try {
      const [f, probe] = await lay([...chapters.keys()], 0)
      f.remove()
      if (on) { info = probe; setNumbers(); if (result?.include.length === 1 && blanks(index) !== result.blank) again = true }
    } catch (e) { if (on) console.warn(e) } finally { busy = false }
    if (again) { again = false; later(0) }
  }
  const later = (ms = Math.min(4000, Math.max(700, took))) => { clearTimeout(timer); clearTimeout(slow); timer = slow = 0; if (on) timer = setTimeout(update, ms) }

  /* An empty line does not exist on paper. While the cursor is on one between others, leave it room. */
  let held = false
  const waits = () => {
    const { $from } = editor.state.selection
    held = !!result && $from.depth === 1 && $from.parent.isTextblock && !$from.parent.content.size && $from.index(0) < editor.state.doc.childCount - 1 && !desk.classList.contains('rest')
    return held
  }
  editor.on('selectionUpdate', () => { if (on && held) later(400) })

  const domOf = (x) => { const d = view().nodeDOM(x.from); return d?.nodeType === 1 ? d : null }
  /** Where an item is now, on the sheet. */
  function where(x) {
    const o = sheet.getBoundingClientRect()
    let r = null
    if (x.letter && !x.atom) r = view().coordsAtPos(Math.min(x.at, editor.state.doc.content.size), 1)
    else {
      const d = domOf(x)
      if (!d) return null
      if (x.letter) { const w = document.createTreeWalker(d, 4); while (w.nextNode()) { const m = /\S/.exec(w.currentNode.data); if (m) { const g = document.createRange(); g.setStart(w.currentNode, m.index); g.setEnd(w.currentNode, m.index + 1); r = g.getBoundingClientRect(); break } } }
      r ||= (d.matches('hr') ? d : d.querySelector('img, math, hr, .atom-citation') || d).getBoundingClientRect()
    }
    return { x: r.left - o.left, y: r.top - o.top }
  }
  /** Put the editor's text exactly on the text of the sheets. */
  function place() {
    const { probe } = result
    const index = ready().index
    const doc = editor.state.doc
    const blocks = []
    // Empty paragraphs do not exist in Markdown, so they were not counted on paper either.
    doc.forEach((node, pos) => { if (node.type.name !== 'paragraph' || node.content.size) blocks.push([node, pos]) })
    css.textContent = ''
    desk.style.setProperty('--colw', probe.colW + 'px')
    desk.style.setProperty('--fullw', probe.fullW + 'px')
    desk.style.setProperty('--paperw', probe.width + 'px')
    desk.style.setProperty('--paperh', probe.height + 'px')
    desk.classList.add('placed')
    const items = [], began = new Set()
    for (const p of probe.items) {
      const [ch, b] = p.b.split('.').map(Number)
      if (ch !== index || !blocks[b]) continue
      const [node, pos] = blocks[b]
      let at = p.letter && !p.atom ? letterAt(node, pos, p.n) : pos
      if (at == null) continue
      let from = pos, word = null
      if (began.has(b)) {
        const top = view().coordsAtPos(at, 1).top
        // Where paper cuts a word in two, the editor keeps the whole word together on the new line.
        const solid = (p2) => /\S/.test(doc.textBetween(p2, p2 + 1, ' ', ' ') || ' ')
        const edge = doc.resolve(at)
        let start = at, stop = at
        while (start > edge.start() && solid(start - 1)) start--
        while (stop < edge.end() && solid(stop)) stop++
        if (start < at) { at = start; word = [start, stop] }
        from = at
        let $p = doc.resolve(from)
        // A formula or citation that opens the line counts no letters.
        while ($p.nodeBefore?.isInline && !$p.nodeBefore.isText) { const q = from - $p.nodeBefore.nodeSize, d = view().nodeDOM(q); if (!d?.getBoundingClientRect || d.getBoundingClientRect().bottom < top + 4) break; from = q; $p = doc.resolve(from) }
        // At the very start of a list item or table row, that whole item moves.
        if (!$p.parentOffset) { let d = $p.depth; while (d > 1) { from = $p.before(d); d--; if ($p.index(d)) break } }
      }
      began.add(b)
      items.push({ ...p, from, at, word })
    }
    items.sort((a, b) => a.from - b.from)
    view().dispatch(editor.state.tr.setMeta(key, items).setMeta('addToHistory', false))
    nat = items.map(where)
    offsets = items.map((x, i) => (nat[i] ? { x: x.x - nat[i].x, y: x.y - nat[i].y } : null))
    offsets.forEach((o, i) => { if (!o) offsets[i] = offsets[i - 1] || { x: 0, y: 0 } })
    write()
    rest(true)
  }
  let offsets = []
  function write(shift = () => ({ x: 0, y: 0 })) {
    const own = (i) => { const o = offsets[i], s = shift(i); return { x: o.x - s.x, y: o.y - s.y } }
    let out = ''
    for (const [c, [k, j]] of state().pairs) {
      if (!offsets[k]) continue
      const a = own(k), b = j == null ? { x: 0, y: 0 } : own(j)
      out += `.paper .ProseMirror .${c}{position:relative;left:${(a.x - b.x).toFixed(2)}px;top:${(a.y - b.y).toFixed(2)}px}`
    }
    css.textContent = out
    now = own
  }
  let now = (i) => offsets[i]
  /** While typing, lines come and go. Every column starts where it started on paper all the same. */
  function refit() {
    if (!on || !offsets.length) return
    const { items } = state()
    if (items.length !== offsets.length) return
    const moved_ = new Map()
    items.forEach((x, i) => {
      const seg = x.page * 1000 + x.col
      if (moved_.has(seg) || !nat[i]) return
      let w = null
      try { w = where(x) } catch { /* its text is gone */ }
      const o = now(i)
      moved_.set(seg, w ? { x: 0, y: w.y - o.y - nat[i].y } : { x: 0, y: 0 })
    })
    write((i) => moved_.get(items[i].page * 1000 + items[i].col) || { x: 0, y: 0 })
    moved()
  }
  let raf = 0
  /** At rest the sheets show the text; otherwise the editor does. */
  function rest(yes) {
    if (yes && busyWith()) yes = false
    desk.classList.toggle('rest', yes)
    post({ hide: yes ? null : 1 })
    moved()
  }
  editor.on('update', () => {
    if (!on) return
    if (desk.classList.contains('rest')) rest(false)
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(refit)
    laying?.stop() // out of date already
    later()
  })

  // Text of other chapters is on the sheets too when chapters don't start on a new page.
  desk.addEventListener('pointerdown', (e) => {
    if (!on || !result || e.button || !sheet.contains(e.target)) return
    const o = sheet.getBoundingClientRect(), x = e.clientX - o.left, y = e.clientY - o.top
    const { sheets, items, title } = result.probe
    const page = sheets.findIndex((s) => y >= s.y && y < s.y + s.h)
    if (page < 0) return
    const here = items.filter((i) => i.page === page && i.x < x + 40)
    const last = Math.max(-1, ...here.map((i) => i.col))
    const near = here.filter((i) => i.col === last && i.y <= y + 4).sort((a, b) => b.y - a.y)[0]
    if (title && page === title.page && y < title.y) { if (open('title')) { e.preventDefault(); e.stopPropagation() } return }
    const ch = near && +near.b.split('.')[0]
    if (near && ch !== ready().index) { e.preventDefault(); e.stopPropagation(); open(ch) }
  }, true)

  function clear() {
    result = null; offsets = []; nat = null; css.textContent = ''
    desk.classList.remove('rest', 'placed')
    if (state().items.length) view().dispatch(editor.state.tr.setMeta(key, []).setMeta('addToHistory', false))
  }
  function set(value) {
    on = value
    desk.classList.toggle('paper', on)
    run++
    clearTimeout(timer); clearTimeout(slow)
    timer = slow = 0
    frame?.remove(); frame = null
    laying?.stop()
    clear()
    if (!on) { info = null; return }
    const s = setup()
    for (const [k, v] of Object.entries({ '--pw': s.w, '--mt': s.margin[0], '--mr': s.margin[1], '--mb': s.margin[2], '--ml': s.margin[3] })) desk.style.setProperty(k, v + 'mm')
    later(0)
  }
  return {
    set, later, refit,
    get on() { return on },
    /** Another chapter, or other styles. */
    reset(all) {
      if (!on) return
      if (all) info = null
      // The sheets already hold this chapter: only the editor has to move.
      if (!all && result?.include.length > 1 && !busy && desk.classList.contains('rest')) { try { place(); return } catch (e) { console.warn(e) } }
      set(true)
    },
    refresh: () => { if (on && result) rest(!timer || desk.classList.contains('rest') || !again) },
    /** Where the open chapter starts on the sheets. */
    get start() { const f = result?.include.length > 1 && result.probe.items.find((i) => +i.b.split('.')[0] === ready().index); return f ? f.y : null },
    get info() { return info },
    /** Nothing left to lay out. */
    get idle() { return !busy && !again && !timer && !slow && !laying && !!info && !!result },
    get resting() { return desk.classList.contains('rest') },
    get pages() { return result?.probe.sheets },
    get result() { return result },
    get frame() { return frame },
    where: () => state().items.map((x) => ({ ...x, now: where(x) })),
  }
}

/** Rules inside @media print, made to count on the screen as well. */
export function printRules(css) {
  let out = '', i
  while ((i = css.search(/@media\s+print\s*\{/)) >= 0) {
    const from = css.indexOf('{', i) + 1
    let d = 1, k = from
    while (k < css.length && d) { if (css[k] === '{') d++; else if (css[k] === '}') d--; k++ }
    out += css.slice(from, k - 1) + '\n'
    css = css.slice(k)
  }
  return out
}
