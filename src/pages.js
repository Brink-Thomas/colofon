// Page view: shows the chapter as sheets of paper while you write. A hidden frame lays the
// chapter out with the same code as the PDF and reports where every page starts; those places are
// then drawn between the lines as gaps. The document itself is not touched.
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { h } from './ui.js'

const key = new PluginKey('pages')
export const Pages = Extension.create({
  name: 'pages',
  addProseMirrorPlugins: () => [new Plugin({
    key,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, set) { const next = tr.getMeta(key); return next || set.map(tr.mapping, tr.doc) },
    },
    props: { decorations: (s) => key.getState(s) },
  })],
})

/** Runs inside the hidden frame, after the layout: where does each page start? */
export const PROBE = `(() => {
  const SKIP = '.footnote, cite, math, .secnum, .label, [data-footnote-call]'
  const count = (el) => { let n = 0; const w = document.createTreeWalker(el, 4); while (w.nextNode()) if (!w.currentNode.parentElement.closest(SKIP)) n += w.currentNode.data.length; return n }
  const seen = {}
  return [...document.querySelectorAll('.pagedjs_page')].map((p) => {
    const box = p.querySelector('.pagedjs_page_content')
    const blocks = [...box.querySelectorAll('[data-b]')]
    const first = blocks[0]
    const start = first ? { b: +first.dataset.b, at: first.dataset.splitFrom || seen[first.dataset.b] != null ? seen[first.dataset.b] || 0 : 0, more: seen[first.dataset.b] != null } : null
    for (const b of blocks) seen[b.dataset.b] = (seen[b.dataset.b] || 0) + count(b)
    const notes = [...p.querySelectorAll('.pagedjs_footnote_inner_content > *')].map((n) => n.innerHTML)
    return { start, notes }
  })
})()`

/** The place in the editor's document that is n characters into block b. */
export function locate(doc, b, n, more) {
  let index = -1, block = null, start = 0
  doc.forEach((node, pos) => {
    // Empty paragraphs do not exist in Markdown, so they were not counted on paper either.
    if (node.type.name === 'paragraph' && !node.content.size) return
    if (++index === b) { block = node; start = pos }
  })
  if (!block) return null
  if (!more || !n) return more ? null : { pos: start, block: true }
  let left = n, found = null
  block.descendants((node, pos) => {
    if (found != null) return false
    if (node.isText) { if (node.text.length > left) found = start + 1 + pos + left; else left -= node.text.length }
    return true
  })
  if (found == null) return null
  const $p = doc.resolve(found)
  const text = $p.parent.textBetween(0, $p.parent.content.size, null, '\ufffc')
  let o = $p.parentOffset
  // Back to the nearest start of a word: the two counts can differ by a character or two.
  let best = null
  for (let d = 0; d <= 14; d++) for (const k of [o - d, o + d]) if (best == null && k >= 0 && k <= text.length && (k === 0 || /\s/.test(text[k - 1] || ''))) best = k
  o = best ?? o
  if (o > 0) return $p.parent.type.spec.code ? { pos: $p.start() + o, block: false } : { pos: $p.start() + o, block: false }
  // At the start of a paragraph inside a list or quote: break before the item itself.
  let depth = $p.depth
  while (depth > 1 && $p.index(depth - 1) === 0) depth--
  const pos = $p.before(depth)
  const up = doc.resolve(pos).parent.type.name
  return /^table/.test(up) ? null : { pos, block: true }
}

export function createPages({ editor, sheet, desk, html, setup, edge, title, ready }) {
  let on = false, frame = null, timer = 0, run = 0, busy = false, again = false
  let result = null // { chapter, pages }
  const counts = new WeakMap() // chapter → number of sheets

  const lay = (index) => new Promise((resolve, reject) => {
    frame?.remove()
    const f = h('iframe', { sandbox: 'allow-scripts', title: 'Layout', tabindex: '-1', 'aria-hidden': 'true', class: 'probe' })
    frame = f
    const stop = setTimeout(() => done(null), 60000)
    const done = (v) => { clearTimeout(stop); removeEventListener('message', on2); f.remove(); if (frame === f) frame = null; v ? resolve(v) : reject(new Error('The pages could not be laid out.')) }
    const on2 = (e) => { if (e.source !== f.contentWindow || !e.data?.colofon) return; if (e.data.colofon === 'probe') done(e.data.pages); if (e.data.colofon === 'error') done(null) }
    addEventListener('message', on2)
    html(index).then((page) => { document.body.append(f); f.srcdoc = page }, reject)
  })

  async function update() {
    if (!on) return
    if (busy) { again = true; return }
    busy = true
    const me = ++run
    const { index, chapters } = ready()
    const doc = editor.state.doc
    try {
      const pages = await lay(index)
      counts.set(chapters[index], pages.length)
      if (on && ready().chapters[ready().index] === chapters[index]) { result = { pages, doc, index, chapters }; draw() }
      // Page numbers need the length of the chapters before this one.
      for (let i = 0; i < index && on && me === run; i++) if (!counts.has(chapters[i])) { counts.set(chapters[i], (await lay(i)).length); if (i === index - 1) draw() }
    } catch (e) { console.warn(e) } finally { busy = false }
    if (again) { again = false; later(300) }
  }
  const later = (ms = 900) => { clearTimeout(timer); if (on) timer = setTimeout(update, ms) }

  const P = () => setup()
  /** Foot of one sheet, the desk in between, head of the next. */
  function gap(no, notes, inline, last) {
    const s = P()
    return h(inline ? 'span' : 'div', { class: 'sheetgap' + (last ? ' last' : ''), contentEditable: 'false', 'data-page': no },
      h('span', { class: 'fill' }), notes.length ? h('span', { class: 'notes' }, notes.map((n) => { const e = h('span', {}); e.innerHTML = n; return e })) : null,
      edge(s, 'bottom', no), last ? null : [h('span', { class: 'desk' }), edge(s, 'top', no + 1)])
  }
  function draw() {
    if (!on || !result) return
    const { pages, index, chapters } = result
    const before = chapters.slice(0, index).reduce((n, c) => n + (counts.get(c) || 0), 0) + (title() ? 1 : 0)
    const list = []
    const doc = editor.state.doc
    const same = doc === result.doc
    if (!same) return later(500)
    const top = h('div', { class: 'sheetgap first', contentEditable: 'false' }, index === 0 && title() ? [h('div', { class: 'cover' }, title()), h('span', { class: 'desk' })] : null, edge(P(), 'top', before + 1))
    list.push(Decoration.widget(0, top, { side: -10, key: 'top' + index + (index === 0 && title() ? title().outerHTML.length : '') + before, ignoreSelection: true, stopEvent: () => false }))
    let note = 0
    pages.forEach((p, i) => {
      const notes = p.notes.map((n) => `<b>${++note}</b> ${n}`)
      const no = before + i + 1
      const next = pages[i + 1]
      if (!next) { list.push(Decoration.widget(doc.content.size, () => gap(no, notes, false, true), { side: 10, key: `end${no}${notes.join()}`, ignoreSelection: true })); return }
      const at = next.start && locate(doc, next.start.b, next.start.at, next.start.more)
      if (!at) return
      list.push(Decoration.widget(at.pos, () => gap(no, notes, !at.block), { side: -5, key: `${no}:${at.block}${notes.join()}`, ignoreSelection: true }))
    })
    editor.view.dispatch(editor.state.tr.setMeta(key, DecorationSet.create(doc, list)).setMeta('addToHistory', false))
    fit()
  }
  /** Give every sheet its full height: fill what the text leaves open. */
  function fit() {
    if (!on) return
    const s = P(), px = 96 / 25.4
    const full = (s.h - s.margin[0] - s.margin[2]) * px
    const gaps = [...editor.view.dom.querySelectorAll('.sheetgap')]
    gaps.forEach((g) => { const f = g.querySelector('.fill'); if (f) f.style.height = '0' })
    // Gaps inside a list or quote start further to the right; stretch them over the whole sheet.
    const sheetBox = editor.view.dom.getBoundingClientRect()
    const nested = gaps.filter((g) => g.parentElement !== editor.view.dom && g.parentElement.parentElement !== editor.view.dom || /^(UL|OL|BLOCKQUOTE)$/.test(g.parentElement.tagName))
    nested.forEach((g) => { g.style.marginLeft = g.style.marginRight = '0' })
    nested.map((g) => g.getBoundingClientRect()).forEach((r, i) => { nested[i].style.marginLeft = sheetBox.left - r.left + 'px'; nested[i].style.marginRight = r.right - sheetBox.right + 'px' })
    // Measure everything before changing anything, so the browser lays out only once.
    const marks = gaps.map((g) => { const r = g.getBoundingClientRect(); const n = g.querySelector('.notes'); return { top: r.top, bottom: r.bottom, notes: n ? n.getBoundingClientRect().height : 0 } })
    for (let i = 1; i < gaps.length; i++) { const used = marks[i].top - marks[i - 1].bottom + marks[i].notes; gaps[i].querySelector('.fill').style.height = Math.max(0, full - used) + 'px' }
  }
  let raf = 0
  const refit = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(fit) }
  editor.on('update', () => { if (on) { refit(); later() } })

  function set(value) {
    on = value
    desk.classList.toggle('paper', on)
    if (on) {
      const s = P()
      for (const [k, v] of Object.entries({ '--pw': s.w, '--mt': s.margin[0], '--mr': s.margin[1], '--mb': s.margin[2], '--ml': s.margin[3] })) desk.style.setProperty(k, v + 'mm')
      later(0)
    } else {
      clearTimeout(timer)
      frame?.remove()
      result = null
      editor.view.dispatch(editor.state.tr.setMeta(key, DecorationSet.empty).setMeta('addToHistory', false))
    }
  }
  return {
    set, later, refit,
    get on() { return on },
    /** Another chapter, or other styles: start afresh. */
    reset(all) { if (!on) return; result = null; editor.view.dispatch(editor.state.tr.setMeta(key, DecorationSet.empty).setMeta('addToHistory', false)); if (all) for (const c of ready().chapters) counts.delete(c); set(true) },
    /** How far each sheet's text is from its height on paper, for the tests. */
    slack: () => { const s = P(), full = (s.h - s.margin[0] - s.margin[2]) * 96 / 25.4; const g = [...editor.view.dom.querySelectorAll('.sheetgap')]; return g.slice(1).map((x, i) => { const f = x.querySelector('.fill').getBoundingClientRect(), n = x.querySelector('.notes')?.getBoundingClientRect().height || 0; return Math.round(full - (f.top - g[i].getBoundingClientRect().bottom) - n) }) },
    get pages() { return result?.pages },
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
