import { Editor, Extension } from '@tiptap/core'
import { Placeholder } from '@tiptap/extensions'
import { Plugin, PluginKey, NodeSelection, TextSelection } from '@tiptap/pm/state'
import { plainLines, plainParagraphs } from './paste.js'
import { DOMSerializer, Slice, Fragment } from '@tiptap/pm/model'
import { computePosition, offset, flip, shift, size } from '@floating-ui/dom'
import { baseExtensions, makeParser, toMarkdown, Figure, InlineImage, MathInline, MathBlock, Footnote, Citation, Directive, newId } from './schema.js'
import { mathHTML } from './render.js'
import { md } from './md.js'
import { Find } from './find.js'
import { Pages } from './pages.js'
import { h, menu, popover, toast, icon } from './ui.js'

/* ---------- Things that show finished output but open an editor when clicked ---------- */

const live = new Set()
export const refreshViews = () => live.forEach((v) => v.draw())

function atomView(ctx, { block, draw, edit }) {
  return ({ node, getPos, editor }) => {
    const dom = h(block ? 'div' : 'span', { class: 'atom atom-' + node.type.name, contentEditable: 'false' })
    const view = {
      dom,
      node,
      draw: () => draw(dom, view.node, ctx, getPos),
      update(n) { if (n.type !== view.node.type) return false; view.node = n; view.draw(); return true },
      selectNode() { dom.classList.add('selected') },
      deselectNode() { dom.classList.remove('selected') },
      stopEvent: () => false,
      ignoreMutation: () => true,
      destroy() { live.delete(view) },
    }
    dom.addEventListener('click', () => { if (editor.isEditable && edit) editAtom(editor, getPos(), dom, edit(ctx, view.node)) })
    live.add(view)
    view.draw()
    return view
  }
}

export function editAtom(editor, pos, anchor, ui) {
  const node = editor.state.doc.nodeAt(pos)
  if (!node) return
  anchor ||= editor.view.nodeDOM(pos)
  const field = h('textarea', { rows: ui.rows || 2, spellcheck: !!ui.spell, 'aria-label': ui.title })
  field.value = node.attrs.value
  let done = false
  const commit = (cancel) => {
    if (done) return
    done = true
    const value = field.value.trim()
    const at = editor.state.doc.nodeAt(pos)
    if (!at || at.type !== node.type) return
    const { tr } = editor.state
    if (!value && !(cancel && node.attrs.value)) tr.delete(pos, pos + at.nodeSize)
    else if (!cancel && value !== node.attrs.value) tr.setNodeMarkup(pos, null, { value })
    if (tr.docChanged) editor.view.dispatch(tr)
  }
  const extra = ui.extra?.(field)
  const pop = popover(anchor, h('div', { class: 'edit-atom' }, h('strong', {}, ui.title), field, extra, ui.hint && h('p', { class: 'hint' }, ui.hint)), { onclose: () => commit(false) })
  field.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); commit(true); pop.close(); editor.commands.focus() }
    if (e.key === 'Enter' && (!ui.multiline || e.ctrlKey || e.metaKey)) { e.preventDefault(); pop.close(); editor.commands.setTextSelection(Math.min(pos + 1, editor.state.doc.content.size)); editor.view.focus() }
  })
  field.focus()
  field.setSelectionRange(field.value.length, field.value.length)
}

const mathEdit = (title, multiline) => () => ({
  title, multiline, rows: multiline ? 4 : 2, hint: multiline ? 'LaTeX notation. Ctrl+Enter to finish.' : 'LaTeX notation. Enter to finish.',
  extra(field) {
    const out = h('div', { class: 'doc math-preview' })
    const show = () => { out.innerHTML = field.value.trim() ? mathHTML(field.value, multiline) : '' }
    field.addEventListener('input', show)
    show()
    return out
  },
})
const footnoteEdit = () => ({ title: 'Footnote', rows: 4, spell: true, hint: 'Markdown and [@citations] work here. Enter to finish.' })
const citationEdit = (ctx) => ({
  title: 'Citation', hint: 'Page: [@key, p. 12]. Several: @one; @two. Without the author’s name: -@key.',
  extra(field) {
    const box = h('div', { class: 'cite-list' })
    const show = () => {
      const q = (/@([^\s,;]*)$/.exec(field.value)?.[1] ?? '').toLowerCase()
      box.replaceChildren(...ctx.sources().filter((e) => e.search.includes(q)).slice(0, 6).map((e) => h('button', {
        type: 'button', onclick: () => { field.value = field.value.replace(/-?@?[^\s,;]*$/, (m) => (m[0] === '-' ? '-@' : '@') + e.key); field.focus(); show() },
      }, h('b', {}, e.label), ' ', e.title)))
    }
    field.addEventListener('input', show)
    show()
    return box
  },
})

const LABEL = { toc: 'Table of contents', lof: 'List of figures', lot: 'List of tables', bib: 'References', pagebreak: 'New page', columnbreak: 'New column' }

export function viewExtensions(ctx) {
  const withView = (ext, view) => ext.extend({ addNodeView: () => view })
  return [
    withView(MathInline, atomView(ctx, { draw: (el, n) => { el.innerHTML = mathHTML(n.attrs.value, false) }, edit: mathEdit('Formula') })),
    withView(MathBlock, atomView(ctx, { block: true, draw: (el, n) => { el.innerHTML = mathHTML(n.attrs.value || '\\square', true) }, edit: mathEdit('Equation', true) })),
    withView(Footnote, atomView(ctx, { draw: (el, n) => { el.title = n.attrs.value }, edit: footnoteEdit })),
    withView(Citation, atomView(ctx, { draw: (el, n, c) => { el.innerHTML = c.cite(n.attrs.value) }, edit: citationEdit })),
    withView(Directive, atomView(ctx, {
      block: true,
      draw(el, n, c) {
        const kind = n.attrs.kind
        el.dataset.kind = kind
        if (kind === 'pagebreak' || kind === 'columnbreak') return el.replaceChildren(h('span', {}, LABEL[kind]))
        el.innerHTML = c.listing(kind) || `<span class="empty">${LABEL[kind]}: nothing to list yet</span>`
      },
    })),
    withView(InlineImage, ({ node }) => { const dom = h('img', { alt: node.attrs.alt || '' }); ctx.image(node.attrs.src).then((s) => { dom.src = s }); return { dom } }),
    withView(Figure, ({ node, editor, getPos }) => {
      const img = h('img', { draggable: 'false', contentEditable: 'false' })
      const contentDOM = h('figcaption', { 'data-placeholder': 'Write a caption…' })
      const dom = h('figure', {}, img, contentDOM)
      const show = (n) => {
        img.style.width = n.attrs.width ? n.attrs.width + '%' : ''
        contentDOM.classList.toggle('is-empty', !n.content.size)
        if (img.dataset.src !== n.attrs.src) { img.dataset.src = n.attrs.src; ctx.image(n.attrs.src).then((s) => { img.src = s }) }
      }
      show(node)
      img.onerror = () => { img.alt = 'Image not found: ' + String(img.dataset.src).slice(0, 80) }
      img.onclick = () => editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, getPos())))
      return {
        dom, contentDOM,
        update(n) { if (n.type.name !== 'figure') return false; show(n); return true },
        ignoreMutation: (m) => m.type !== 'selection' && !contentDOM.contains(m.target),
        selectNode() { dom.classList.add('selected') }, deselectNode() { dom.classList.remove('selected') },
      }
    }),
  ]
}

/* ---------- "/" and "[@" menus ---------- */

const insertAtom = (type, ui) => (e, range) => {
  e.chain().focus().deleteRange(range).insertContent({ type, attrs: { value: '' } }).run()
  // The new node sits just before the cursor, or is the block before it.
  let pos = null
  e.state.doc.nodesBetween(Math.max(0, range.from - 2), Math.min(e.state.doc.content.size, range.from + 3), (n, p) => { if (n.type.name === type && !n.attrs.value) pos = p })
  if (pos != null) requestAnimationFrame(() => editAtom(e, pos, null, ui))
}
const directive = (kind) => (e, r) => e.chain().focus().deleteRange(r).insertContent({ type: 'directive', attrs: { kind } }).run()

export const insertBlock = (editor, ctx, label) => { const { from } = editor.state.selection; slashItems(ctx).find(([l]) => l === label)[3](editor, { from, to: from }) }

export const slashItems = (ctx) => [
  ['Heading 1', '#', 'chapter title h1', (e, r) => e.chain().focus().deleteRange(r).setNode('heading', { level: 1 }).run()],
  ['Heading 2', '##', 'section h2', (e, r) => e.chain().focus().deleteRange(r).setNode('heading', { level: 2 }).run()],
  ['Heading 3', '###', 'subsection h3', (e, r) => e.chain().focus().deleteRange(r).setNode('heading', { level: 3 }).run()],
  ['Unnumbered heading', '{-}', 'abstract preface chapter', (e, r) => e.chain().focus().deleteRange(r).setNode('heading', { level: 1, unnumbered: true }).run()],
  ['Bulleted list', '-', 'ul unordered', (e, r) => e.chain().focus().deleteRange(r).toggleBulletList().run()],
  ['Numbered list', '1.', 'ol ordered', (e, r) => e.chain().focus().deleteRange(r).toggleOrderedList().run()],
  ['Task list', '[ ]', 'todo checkbox', (e, r) => e.chain().focus().deleteRange(r).toggleTaskList().run()],
  ['Quote', '>', 'blockquote', (e, r) => e.chain().focus().deleteRange(r).toggleBlockquote().run()],
  ['Image', '![]', 'figure picture', (e, r) => { e.chain().focus().deleteRange(r).run(); ctx.pickImage() }],
  ['Table', '|', 'grid', (e, r) => {
    const cell = (type) => ({ type, content: [{ type: 'paragraph' }] })
    const row = (type) => ({ type: 'tableRow', content: [cell(type), cell(type), cell(type)] })
    e.chain().focus().deleteRange(r).insertContent([{ type: 'paragraph', attrs: { caption: true }, content: [{ type: 'text', text: 'Caption' }] }, { type: 'table', content: [row('tableHeader'), row('tableCell'), row('tableCell')] }, { type: 'paragraph' }]).run()
  }],
  ['Equation', '$$', 'math formula latex block', insertAtom('mathBlock', mathEdit('Equation', true)())],
  ['Inline formula', '$', 'math latex', insertAtom('mathInline', mathEdit('Formula')())],
  ['Footnote', '^[ ]', 'note', insertAtom('footnote', footnoteEdit())],
  ['Citation', '[@', 'reference source cite', insertAtom('citation', citationEdit(ctx))],
  ['Code block', '```', 'pre', (e, r) => e.chain().focus().deleteRange(r).setCodeBlock().run()],
  ['Table of contents', '[TOC]', 'index', directive('toc')],
  ['List of figures', '[LOF]', '', directive('lof')],
  ['List of tables', '[LOT]', '', directive('lot')],
  ['References', '[BIB]', 'bibliography sources literature', directive('bib')],
  ['Page break', '\\newpage', 'new', directive('pagebreak')],
  ['Column break', '\\newcolumn', 'new columns', directive('columnbreak')],
  ['Divider', '---', 'horizontal rule line', (e, r) => e.chain().focus().deleteRange(r).setHorizontalRule().run()],
]

const Suggest = (ctx) => Extension.create({
  name: 'suggest',
  priority: 1000,
  addProseMirrorPlugins() {
    const editor = this.editor
    const box = h('div', { class: 'menu suggest', role: 'listbox', hidden: true })
    let items = [], sel = 0, range = null, dismissed = null
    const close = () => { box.hidden = true; items = []; range = null }
    const pick = (i) => { const it = items[i], r = range; close(); it.run(editor, r) }
    const draw = () => {
      box.replaceChildren(...items.map((it, i) => h('button', { type: 'button', role: 'option', 'aria-selected': i === sel, onmousedown: (e) => { e.preventDefault(); pick(i) }, onmousemove: () => { if (sel !== i) { sel = i; draw() } } }, h('span', {}, it.label), h('kbd', {}, it.hint))))
      box.children[sel]?.scrollIntoView({ block: 'nearest' })
    }
    const check = (view) => {
      const { selection: s } = view.state
      if (!s.empty || !s.$from.parent.isTextblock || s.$from.parent.type.spec.code || !view.hasFocus() || view.composing) return close()
      const before = s.$from.parent.textBetween(0, s.$from.parentOffset, null, '\ufffc')
      const m = /(?:^|\s)(\/)((?:[\p{L}\d][\p{L}\d ]{0,24})?)$/u.exec(before) || /(\[-?@)([^\s\[\]]*)$/.exec(before)
      if (!m) { dismissed = null; return close() }
      const from = s.from - m[1].length - m[2].length
      if (dismissed === from) return close()
      const q = m[2].toLowerCase()
      const next = m[1] === '/'
        ? slashItems(ctx).filter(([l, , k]) => (l + ' ' + k).toLowerCase().split(' ').some((w) => w.startsWith(q)) || l.toLowerCase().includes(q)).map(([label, hint, , run]) => ({ label, hint, run }))
        : ctx.sources().filter((e) => e.search.includes(q)).slice(0, 8).map((src) => ({ label: src.label, hint: src.title.slice(0, 48), run: (e, r) => e.chain().focus().deleteRange(r).insertContent([{ type: 'citation', attrs: { value: m[1].slice(1) + src.key } }, { type: 'text', text: ' ' }]).run() }))
      if (!next.length) return close()
      const same = range && range.from === from && next.length === items.length
      items = next
      range = { from, to: s.from }
      if (!same) sel = 0
      draw()
      box.hidden = false
      place(box, { getBoundingClientRect: () => { const c = view.coordsAtPos(from); return new DOMRect(c.left, c.top, 1, c.bottom - c.top) } })
    }
    return [new Plugin({
      key: new PluginKey('suggest'),
      // Opening another chapter recreates plugin views, so the menu is attached here.
      view: () => { document.body.append(box); return { update: check, destroy: () => box.remove() } },
      props: {
        handleKeyDown(view, e) {
          if (box.hidden || !items.length) return false
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { sel = (sel + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length; draw(); return true }
          if (e.key === 'Enter' || e.key === 'Tab') { pick(sel); return true }
          if (e.key === 'Escape') { dismissed = range.from; close(); return true }
          return false
        },
        handleDOMEvents: { blur: () => { setTimeout(close, 150); return false } },
      },
    })]
  },
})
export async function place(el, ref, placement = 'bottom-start') {
  const p = await computePosition(ref, el, {
    placement, strategy: 'fixed',
    middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 }), size({ padding: 8, apply: ({ availableHeight }) => { el.style.maxHeight = Math.max(140, Math.min(360, availableHeight)) + 'px' } })],
  })
  Object.assign(el.style, { left: p.x + 'px', top: p.y + 'px' })
}

/* ---------- Pasting Markdown and images, shortcuts ---------- */

const looksLikeMarkdown = (t) => /^(#{1,6} |[-*+] |\d+[.)] |> |```|\$\$|\|.*\|)/m.test(t) || /\*\*[^*\n]+\*\*|\]\(\S+\)|\[@\w/.test(t)

/**
 * Pasted plain text. Lines stay lines and blank lines separate paragraphs, so verses keep their
 * shape. With unwrap, the lines of a paragraph are joined: for text that was cut off at a width.
 */
function pastePlain(view, text, unwrap) {
  const { state } = view, { schema } = state, { $from } = state.selection
  const blocks = plainLines(text)
  if (!blocks.length) return false
  const marks = state.storedMarks || $from.marks()
  const node = (t) => schema.text(t, marks)
  // A table cell or caption is one line in Markdown.
  if ($from.parent.type.name === 'figure' || /^table/.test($from.node(-1)?.type.name)) {
    view.dispatch(state.tr.replaceSelectionWith(node(blocks.flat().join(' ')), false).scrollIntoView())
    return true
  }
  // So is a heading: what follows its first line starts a paragraph.
  if ($from.parent.type.name === 'heading' && !unwrap && blocks[0].length > 1) blocks.splice(0, 1, [blocks[0][0]], blocks[0].slice(1))
  const paragraphs = plainParagraphs(schema, blocks, unwrap, marks)
  view.dispatch(state.tr.replaceSelection(new Slice(Fragment.from(paragraphs), 1, 1)).scrollIntoView())
  return true
}

const Shortcuts = (ctx) => Extension.create({
  name: 'colofon',
  addKeyboardShortcuts() {
    return {
      'Mod-Alt-m': () => { ctx.comment(); return true },
      'Mod-k': () => { ctx.link(); return true },
      'Alt-ArrowUp': () => moveBlock(this.editor, -1),
      'Alt-ArrowDown': () => moveBlock(this.editor, 1),
      Enter: () => {
        const { $from, empty } = this.editor.state.selection
        if (!empty || !['figure', 'tableHeader', 'tableCell'].includes($from.node(-1)?.type.name) && $from.parent.type.name !== 'figure') return false
        if ($from.parent.type.name === 'figure') {
          const after = $from.after()
          const { tr, schema } = this.editor.state
          tr.insert(after, schema.nodes.paragraph.create())
          this.editor.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView())
          return true
        }
        return this.editor.commands.goToNextCell() || true
      },
    }
  },
  addProseMirrorPlugins() {
    const parse = makeParser(this.editor.schema)
    return [new Plugin({
      props: {
        handlePaste(view, e) {
          const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'))
          if (files.length && !e.clipboardData.getData('text/html').includes('<p')) { files.forEach(ctx.addImage); return true }
          const text = e.clipboardData?.getData('text/plain')
          if (!text || view.state.selection.$from.parent.type.spec.code) return false
          const html = e.clipboardData.getData('text/html')
          if (html.includes('data-pm-slice')) return false
          // Ctrl+Shift+V. Shift+Insert (45) is an ordinary paste.
          const unwrap = view.input.shiftKey && view.input.lastKeyCode !== 45
          if (!looksLikeMarkdown(text)) return html && !unwrap ? false : pastePlain(view, text, unwrap)
          const doc = parse(text)
          const single = doc.childCount === 1 && doc.firstChild.type.name === 'paragraph'
          view.dispatch(view.state.tr.replaceSelection(single ? new Slice(doc.content, 1, 1) : new Slice(doc.content, 0, 0)).scrollIntoView())
          return true
        },
        handleDrop(view, e, _s, moved) {
          const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith('image/'))
          if (moved || !files.length) return false
          e.preventDefault()
          files.forEach(ctx.addImage)
          return true
        },
        handleClick(_v, _p, e) {
          const a = e.target.closest?.('a[href]')
          if (a && (e.ctrlKey || e.metaKey)) { ctx.openLink(a.getAttribute('href')); return true }
          return false
        },
      },
    })]
  },
})

export function moveBlock(editor, dir) {
  const { state } = editor
  const $f = state.selection.$from
  if (state.selection instanceof NodeSelection ? $f.depth > 0 : !$f.depth) return false
  const i = $f.index(0)
  const j = i + dir
  if (j < 0 || j >= state.doc.childCount) return true
  const node = state.doc.child(i)
  let start = 0
  for (let k = 0; k < i; k++) start += state.doc.child(k).nodeSize
  const other = state.doc.child(j)
  const to = dir < 0 ? start - other.nodeSize : start + other.nodeSize
  const tr = state.tr.delete(start, start + node.nodeSize).insert(to, node)
  const off = state.selection.from - start
  tr.setSelection(state.selection instanceof NodeSelection ? NodeSelection.create(tr.doc, to) : TextSelection.near(tr.doc.resolve(to + off)))
  editor.view.dispatch(tr.scrollIntoView())
  return true
}

/* ---------- The handle beside each block ---------- */

function blockHandle(editor, scroller, ctx) {
  const btn = h('button', { class: 'handle', type: 'button', draggable: 'true', title: 'Drag to move, click for options', 'aria-label': 'Block options', hidden: true }, icon('grip'))
  scroller.append(btn)
  let pos = null
  const find = (y, x) => {
    const box = editor.view.dom.getBoundingClientRect()
    for (const el of editor.view.dom.children) {
      const r = el.getBoundingClientRect()
      if (y >= r.top - 4 && y <= r.bottom + 4 && (!scroller.classList.contains('paper') || (x >= r.left - 44 && x <= r.right + 8))) return { el, r, box: scroller.classList.contains('paper') ? r : box }
    }
  }
  scroller.addEventListener('mousemove', (e) => {
    if (btn.contains(e.target) || e.buttons) return
    const hit = editor.isEditable && !editor.view.dom.hidden && find(e.clientY, e.clientX)
    if (!hit) { btn.hidden = true; return }
    try { const p = editor.view.posAtDOM(hit.el, 0); const $p = editor.state.doc.resolve(p); pos = $p.depth ? $p.before(1) : p } catch { return }
    if (!editor.state.doc.nodeAt(pos)) return
    const s = scroller.getBoundingClientRect()
    const line = Math.min(hit.r.height, parseFloat(getComputedStyle(hit.el).lineHeight) || 24)
    const pad = parseFloat(getComputedStyle(hit.el).paddingTop) || 0
    btn.hidden = false
    btn.style.top = hit.r.top - s.top + scroller.scrollTop + pad + (line - 26) / 2 + 'px'
    btn.style.left = hit.box.left - s.left - 34 + 'px'
  })
  scroller.addEventListener('mouseleave', () => { btn.hidden = true })
  editor.on('update', () => { btn.hidden = true })
  const select = () => editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos)))
  btn.addEventListener('dragstart', (e) => {
    select()
    const slice = editor.state.selection.content()
    const wrap = document.createElement('div')
    wrap.append(DOMSerializer.fromSchema(editor.schema).serializeFragment(slice.content))
    e.dataTransfer.clearData()
    e.dataTransfer.setData('text/html', wrap.innerHTML)
    e.dataTransfer.effectAllowed = 'copyMove'
    const el = editor.view.nodeDOM(pos)
    if (el) e.dataTransfer.setDragImage(el, 0, 0)
    editor.view.dragging = { slice, move: true }
  })
  btn.addEventListener('dragend', () => { editor.view.dragging = null })
  btn.addEventListener('click', () => {
    const node = editor.state.doc.nodeAt(pos)
    if (!node) return
    const at = pos
    const inside = () => editor.chain().focus().setTextSelection(at + 1)
    const set = (attrs) => () => editor.view.dispatch(editor.state.tr.setNodeMarkup(at, null, { ...node.attrs, ...attrs }))
    const items = []
    const t = node.type.name
    if (['paragraph', 'heading', 'codeBlock'].includes(t)) items.push(
      ['Text', () => inside().setParagraph().run(), t === 'paragraph'],
      ...[1, 2, 3].map((l) => ['Heading ' + l, () => inside().setNode('heading', { level: l }).run(), t === 'heading' && node.attrs.level === l]),
      ['Bulleted list', () => inside().toggleBulletList().run()], ['Numbered list', () => inside().toggleOrderedList().run()], ['Quote', () => inside().toggleBlockquote().run()], null)
    if (t === 'heading') items.push(['Leave out of numbering', set({ unnumbered: !node.attrs.unnumbered }), node.attrs.unnumbered], null)
    if (t === 'figure') items.push(...[40, 60, 80, 100].map((w) => [`Width ${w}%`, set({ width: w }), node.attrs.width === w]), ['Natural width', set({ width: null }), !node.attrs.width], null)
    if (t === 'table') {
      const { $from } = editor.state.selection
      const within = $from.pos > at && $from.pos < at + node.nodeSize && $from.depth > 2
      const c = () => (within ? editor.chain().focus() : editor.chain().focus().setTextSelection(at + 4))
      const col = within ? $from.index($from.depth - 2) : 0
      const alignTo = (align) => () => {
        const { tr } = editor.state
        node.forEach((row, ro) => row.forEach((cell, co, i) => { if (i === col) tr.setNodeMarkup(at + 1 + ro + 1 + co, null, { ...cell.attrs, align }) }))
        editor.view.dispatch(tr)
      }
      items.push(['Add row below', () => c().addRowAfter().run()], ['Add column to the right', () => c().addColumnAfter().run()], ['Delete row', () => c().deleteRow().run()], ['Delete column', () => c().deleteColumn().run()], null,
        ['Align column left', alignTo(null)], ['Align column center', alignTo('center')], ['Align column right', alignTo('right')], null)
    }
    select()
    items.push(['Move up', () => moveBlock(editor, -1), false, 'Alt ↑'], ['Move down', () => moveBlock(editor, 1), false, 'Alt ↓'],
      ['Duplicate', () => editor.view.dispatch(editor.state.tr.insert(at + node.nodeSize, node))],
      ['Delete', () => editor.view.dispatch(editor.state.tr.delete(at, at + node.nodeSize))])
    menu(btn, items)
  })
}

/* ---------- The toolbar over a selection ---------- */

function selectionBar(editor, ctx) {
  const b = (name, title, run, active) => { const el = h('button', { type: 'button', title, 'aria-label': title, onmousedown: (e) => { e.preventDefault(); run() } }, icon(name)); el.active = active; return el }
  const buttons = [
    b('bold', 'Bold (Ctrl+B)', () => editor.chain().focus().toggleBold().run(), () => editor.isActive('bold')),
    b('italic', 'Italic (Ctrl+I)', () => editor.chain().focus().toggleItalic().run(), () => editor.isActive('italic')),
    b('strike', 'Strikethrough', () => editor.chain().focus().toggleStrike().run(), () => editor.isActive('strike')),
    b('code', 'Code', () => editor.chain().focus().toggleCode().run(), () => editor.isActive('code')),
    b('link', 'Link (Ctrl+K)', () => ctx.link(), () => editor.isActive('link')),
  ]
  const bar = h('div', { class: 'bar', role: 'toolbar', hidden: true }, buttons, h('button', { type: 'button', class: 'bar-comment', title: 'Comment (Ctrl+Alt+M)', onmousedown: (e) => { e.preventDefault(); ctx.comment() } }, icon('comment'), 'Comment'))
  document.body.append(bar)
  let down = false
  const show = () => {
    const { selection: s, doc } = editor.state
    const ok = editor.isEditable && !down && s instanceof TextSelection && !s.empty && editor.view.hasFocus() && doc.textBetween(s.from, s.to, ' ').trim() && !s.$from.parent.type.spec.code && !document.querySelector('.popover')
    bar.hidden = !ok
    if (!ok) return
    buttons.forEach((x) => x.setAttribute('aria-pressed', x.active()))
    const sel = getSelection()
    if (sel.rangeCount) place(bar, sel.getRangeAt(0), matchMedia('(pointer: coarse)').matches ? 'bottom' : 'top')
  }
  editor.view.dom.addEventListener('pointerdown', () => { down = true; bar.hidden = true })
  addEventListener('pointerup', () => { down = false; setTimeout(show, 0) })
  editor.on('transaction', show)
  editor.on('blur', () => { bar.hidden = true })
  ctx.scroller.addEventListener('scroll', () => { if (!bar.hidden) show() }, { passive: true })
}

/* ---------- Comments ---------- */

export function commentRanges(doc) {
  const map = new Map()
  doc.descendants((node, pos) => {
    const m = node.isInline && node.marks.find((k) => k.type.name === 'comment')
    if (!m) return
    const c = map.get(m.attrs.id)
    if (c) c.to = pos + node.nodeSize
    else map.set(m.attrs.id, { id: m.attrs.id, thread: m.attrs.thread, from: pos, to: pos + node.nodeSize })
  })
  return [...map.values()]
}
export function addComment(editor) {
  const { selection: s, tr, schema } = editor.state
  if (!(s instanceof TextSelection) || s.empty) return toast('Select the words you want to comment on first.'), null
  const $f = s.$from
  if ($f.parent.type.spec.code) return toast('Code blocks can’t hold comments. Comment on the text around them.'), null
  const to = Math.min(s.to, $f.end())
  if (to <= s.from) return null
  if (to < s.to) toast('A comment covers one paragraph at a time, so this one stops at the end of the first.')
  const id = newId()
  editor.view.dispatch(tr.removeMark(s.from, to, schema.marks.comment).addMark(s.from, to, schema.marks.comment.create({ id, thread: [] })).setSelection(TextSelection.create(tr.doc, to)))
  return id
}
export function setThread(editor, id, thread) {
  const c = commentRanges(editor.state.doc).find((k) => k.id === id)
  if (!c) return
  const type = editor.schema.marks.comment
  const { tr } = editor.state
  tr.removeMark(c.from, c.to, type)
  if (thread) tr.addMark(c.from, c.to, type.create({ id, thread }))
  editor.view.dispatch(tr)
}

/* ---------- Putting it together ---------- */

export function createEditor(element, ctx) {
  const views = viewExtensions(ctx)
  const names = new Set(views.map((v) => v.name))
  const editor = new Editor({
    element,
    extensions: [
      ...baseExtensions().filter((e) => !names.has(e.name)), ...views,
      Placeholder.configure({ placeholder: ({ node, editor: e }) => (node.type.name === 'heading' ? 'Heading ' + node.attrs.level : e.isEmpty ? 'Start writing, or type / for headings, tables, figures…' : 'Type / for options') }),
      Suggest(ctx), Shortcuts(ctx), Find, Pages,
    ],
    editorProps: { attributes: { class: 'doc', spellcheck: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Document' } },
    onUpdate: () => ctx.changed(),
  })
  const parse = makeParser(editor.schema)
  editor.parse = parse
  editor.load = (text) => {
    const doc = parse(text)
    // Fill the document without leaving the old file in the undo history.
    const { state } = editor
    editor.view.updateState(state.constructor.create({ schema: state.schema, doc, plugins: state.plugins }))
    refreshViews()
  }
  editor.markdown = () => toMarkdown(editor.state.doc)
  blockHandle(editor, ctx.scroller, ctx)
  selectionBar(editor, ctx)
  return editor
}
export { md, Fragment }
