// The document model of the editor, and its translation to and from Markdown.
import { Node, Mark, mergeAttributes, InputRule, getSchema } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import { Table, TableRow, TableHeader, TableCell } from '@tiptap/extension-table'
import { MarkdownParser, MarkdownSerializer, defaultMarkdownSerializer } from 'prosemirror-markdown'
import { md, formatRemark, DIRECTIVE_TEXT } from './md.js'

const data = (name, parse = (v) => v) => ({
  default: null,
  parseHTML: (el) => { const v = el.getAttribute('data-' + name); return v == null ? null : parse(v) },
  renderHTML: (a) => (a[name] == null ? {} : { ['data-' + name]: a[name] }),
})

// Comments come first so they wrap every other mark, and never get split by bold or italics.
export const Comment = Mark.create({
  name: 'comment',
  priority: 2000,
  inclusive: false,
  excludes: '',
  addAttributes() {
    return {
      id: { default: null, parseHTML: (el) => el.dataset.id, renderHTML: (a) => ({ 'data-id': a.id }) },
      thread: { default: [], parseHTML: (el) => JSON.parse(el.dataset.thread || '[]'), renderHTML: (a) => ({ 'data-thread': JSON.stringify(a.thread) }) },
    }
  },
  parseHTML: () => [{ tag: 'mark.comment' }],
  renderHTML: ({ HTMLAttributes }) => ['mark', mergeAttributes({ class: 'comment' }, HTMLAttributes), 0],
})

export const Figure = Node.create({
  name: 'figure',
  group: 'block',
  content: 'inline*',
  draggable: true,
  isolating: true,
  addAttributes: () => ({ src: data('src'), width: data('width', Number) }),
  parseHTML: () => [{ tag: 'figure[data-src]', contentElement: 'figcaption' }],
  renderHTML: ({ node, HTMLAttributes }) => ['figure', HTMLAttributes, ['img', { src: node.attrs.src }], ['figcaption', 0]],
})

export const InlineImage = Node.create({
  name: 'image',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes: () => ({ src: data('src'), alt: data('alt') }),
  parseHTML: () => [{ tag: 'img[data-src]' }],
  renderHTML: ({ HTMLAttributes }) => ['img', HTMLAttributes],
})

const atom = (name, tag, block, rules) => Node.create({
  name,
  group: block ? 'block' : 'inline',
  inline: !block,
  atom: true,
  selectable: true,
  marks: block ? '' : undefined,
  addAttributes: () => ({ value: { default: '', parseHTML: (el) => el.getAttribute('data-value') || '', renderHTML: (a) => ({ 'data-value': a.value }) } }),
  parseHTML: () => [{ tag: `${tag}[data-kind="${name}"]` }],
  renderHTML: ({ HTMLAttributes }) => [tag, mergeAttributes({ 'data-kind': name }, HTMLAttributes)],
  addInputRules() { return (rules || []).map((find) => new InputRule({ find, handler: ({ state, range, match }) => { state.tr.replaceWith(range.from, range.to, this.type.create({ value: match[1] })) } })) },
})
export const MathInline = atom('mathInline', 'span', false, [/(?<![\\$\w])\$([^\s$](?:[^$]*[^\s$\\])?)\$$/])
export const MathBlock = atom('mathBlock', 'div', true)
export const Footnote = atom('footnote', 'span', false, [/\^\[([^\]]+)\]$/])
export const Citation = atom('citation', 'span', false, [/\[(-?@[\w][^\[\]]*)\]$/])

export const Directive = Node.create({
  name: 'directive',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes: () => ({ kind: data('kind') }),
  parseHTML: () => [{ tag: 'div[data-directive]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes({ 'data-directive': '' }, HTMLAttributes)],
  addInputRules() {
    return [new InputRule({
      find: /^(\[(?:TOC|LOF|LOT|BIB)\]|\\newpage|\\newcolumn)$/,
      handler: ({ state, range, match }) => {
        const kind = Object.entries(DIRECTIVE_TEXT).find(([, v]) => v === match[1])[0]
        const $from = state.doc.resolve(range.from)
        if ($from.parent.type.name !== 'paragraph') return null
        state.tr.replaceWith($from.before(), $from.after(), [this.type.create({ kind }), state.schema.nodes.paragraph.create()])
      },
    })]
  },
})

const align = { align: { default: null, parseHTML: (el) => el.style.textAlign || null, renderHTML: (a) => (a.align ? { style: 'text-align:' + a.align } : {}) } }
const cell = (Base) => Base.extend({ content: 'paragraph', addAttributes() { return { ...this.parent?.(), ...align } } })

export const baseExtensions = (starter = {}) => [
  Comment,
  StarterKit.configure({
    heading: { levels: [1, 2, 3, 4, 5, 6] },
    underline: false,
    link: { openOnClick: false, autolink: true, HTMLAttributes: { target: null, rel: null } },
    ...starter,
  }).extend({
    addExtensions() {
      return this.parent().map((x) => {
        if (x.name === 'heading') return x.extend({
          addAttributes() {
            return { ...this.parent?.(), unnumbered: { default: false, parseHTML: (el) => el.classList.contains('unnumbered'), renderHTML: (a) => (a.unnumbered ? { class: 'unnumbered' } : {}) } }
          },
        })
        if (x.name === 'paragraph') return x.extend({
          addAttributes: () => ({ caption: { default: false, keepOnSplit: false, parseHTML: (el) => el.classList.contains('table-caption'), renderHTML: (a) => (a.caption ? { class: 'table-caption' } : {}) } }),
        })
        if (x.name === 'code') return x.extend({ excludes: 'bold italic strike' })
        return x
      })
    },
  }),
  TaskList, TaskItem.configure({ nested: true }),
  Table.configure({ resizable: false }), TableRow, cell(TableHeader), cell(TableCell),
  Figure, InlineImage, MathInline, MathBlock, Footnote, Citation, Directive,
]

// markdown-it percent-encodes paths; on disk and in the file they read better as they are.
const path = (s) => { if (/^[a-z][\w+.-]+:/i.test(s)) return s; try { return decodeURI(s) } catch { return s } }

let n = 0
export const newId = () => 'c' + Date.now().toString(36) + (n++).toString(36)

/* ---------- Markdown → document ---------- */

export function makeParser(schema) {
  const p = new MarkdownParser(schema, md, {
    blockquote: { block: 'blockquote' },
    paragraph: { block: 'paragraph', getAttrs: (t) => ({ caption: !!t.meta?.caption }) },
    list_item: { block: 'listItem' },
    bullet_list: { block: 'bulletList' },
    ordered_list: { block: 'orderedList', getAttrs: (t) => ({ start: +(t.attrGet('start') ?? 1) }) },
    heading: { block: 'heading', getAttrs: (t) => ({ level: +t.tag[1], unnumbered: !!t.meta?.unnumbered }) },
    code_block: { block: 'codeBlock', noCloseToken: true },
    fence: { block: 'codeBlock', getAttrs: (t) => ({ language: t.info.trim() || null }), noCloseToken: true },
    hr: { node: 'horizontalRule' },
    image: { node: 'image', getAttrs: (t) => ({ src: path(t.attrGet('src')), alt: t.content || null }) },
    hardbreak: { node: 'hardBreak' },
    figure: { block: 'figure', getAttrs: (t) => ({ ...t.meta, src: path(t.meta.src) }) },
    directive: { node: 'directive', getAttrs: (t) => ({ kind: t.info }) },
    math_inline: { node: 'mathInline', getAttrs: (t) => ({ value: t.content }) },
    math_block: { node: 'mathBlock', getAttrs: (t) => ({ value: t.content }) },
    footnote: { node: 'footnote', getAttrs: (t) => ({ value: t.content }) },
    citation: { node: 'citation', getAttrs: (t) => ({ value: t.content }) },
    table: { block: 'table' }, tr: { block: 'tableRow' },
    thead: { ignore: true }, tbody: { ignore: true },
    th: { block: 'tableHeader' }, td: { block: 'tableCell' },
    em: { mark: 'italic' }, strong: { mark: 'bold' }, s: { mark: 'strike' },
    link: { mark: 'link', getAttrs: (t) => ({ href: t.attrGet('href') }) },
    code_inline: { mark: 'code', noCloseToken: true },
    comment: { mark: 'comment', getAttrs: (t) => ({ id: newId(), thread: t.meta.thread }) },
  })
  const h = p.tokenHandlers
  for (const [tag, type] of [['th', 'tableHeader'], ['td', 'tableCell']]) {
    h[tag + '_open'] = (s, t) => {
      s.openNode(schema.nodes[type], { align: /text-align:(\w+)/.exec(t.attrGet('style') || '')?.[1] || null })
      s.openNode(schema.nodes.paragraph)
    }
    h[tag + '_close'] = (s) => { s.closeNode(); s.closeNode() }
  }
  h.bullet_list_open = (s, t) => s.openNode(schema.nodes[t.meta?.tasks ? 'taskList' : 'bulletList'])
  h.list_item_open = (s, t) => (t.meta?.inTasks ? s.openNode(schema.nodes.taskItem, { checked: t.meta.checked }) : s.openNode(schema.nodes.listItem))
  h.softbreak = (s) => s.addText(' ')
  return (text) => {
    const doc = p.parse(text)
    return doc.childCount ? doc : schema.topNodeType.createAndFill()
  }
}

/* ---------- document → Markdown ---------- */

const base = defaultMarkdownSerializer
function capture(state, fn) {
  const { out, startOfLine, closed } = state
  Object.assign(state, { out: '', startOfLine: false, closed: null })
  fn()
  const got = state.out
  Object.assign(state, { out, startOfLine, closed })
  return got
}
const tight = (node) => { let ok = true; node.forEach((li) => { if (li.childCount > 1) li.forEach((c, _, i) => { if (i && !/List$/.test(c.type.name)) ok = false }) }); return ok }

// Beyond the library's own: entities, and what only means something at the start of a line.
function escapeMore(state) {
  const esc = Object.getPrototypeOf(state).esc
  state.esc = (s, first) => {
    const start = first || state.afterBreak
    s = esc.call(state, s, start).replace(/&(?=#?\w+;)/g, '\\&')
    return start ? s.replace(/^(\s*)(=+\s*$|\+$)/, '$1\\$2').replace(/^(\s*\d{1,9})([.)])(?=\s|$)/, '$1\\$2') : s
  }
}
const nodes = {
  text(state, node, parent, index) {
    if (!Object.hasOwn(state, 'esc')) escapeMore(state)
    state.afterBreak = index > 0 && parent?.child(index - 1).type.name === 'hardBreak'
    state.text(node.text)
  },
  paragraph(state, node, parent, index) {
    const caption = node.attrs.caption && parent?.maybeChild(index + 1)?.type.name === 'table'
    if (caption) state.write(': ')
    state.renderInline(node, !caption)
    state.closeBlock(node)
  },
  heading(state, node) {
    state.write('#'.repeat(node.attrs.level) + ' ')
    state.renderInline(node, false)
    if (node.attrs.unnumbered) state.write(' {-}')
    state.closeBlock(node)
  },
  blockquote: base.nodes.blockquote,
  bulletList(state, node) { list(state, node, (_, alt) => (alt ? '* ' : '- ')) },
  taskList(state, node) { list(state, node, (i, alt) => `${alt ? '*' : '-'} [${node.child(i).attrs.checked ? 'x' : ' '}] `, 2) },
  orderedList(state, node) {
    const start = node.attrs.start ?? 1
    list(state, node, (i, alt) => `${start + i}${alt ? ')' : '.'} `)
  },
  listItem(state, node) { state.renderContent(node) },
  taskItem(state, node) { state.renderContent(node) },
  codeBlock(state, node) {
    const ticks = '`'.repeat(Math.max(3, ...[...node.textContent.matchAll(/`{3,}/g)].map((m) => m[0].length + 1)))
    state.write(ticks + (node.attrs.language || '') + '\n')
    state.text(node.textContent, false)
    state.ensureNewLine()
    state.write(ticks)
    state.closeBlock(node)
  },
  horizontalRule(state, node) { state.write('---'); state.closeBlock(node) },
  hardBreak(state, node, parent, index) {
    for (let i = index + 1; i < parent.childCount; i++) if (parent.child(i).type !== node.type) return state.write('\\\n')
  },
  image(state, node) { state.write(`![${node.attrs.alt || ''}](${dest(node.attrs.src)})`) },
  figure(state, node) {
    state.write('![')
    state.renderInline(node)
    state.write(`](${dest(node.attrs.src)})${node.attrs.width ? `{width=${node.attrs.width}%}` : ''}`)
    state.closeBlock(node)
  },
  directive(state, node) { state.write(DIRECTIVE_TEXT[node.attrs.kind]); state.closeBlock(node) },
  mathInline(state, node) { state.write(`$${node.attrs.value.trim()}$`) },
  mathBlock(state, node) {
    state.write('$$\n')
    state.text(node.attrs.value, false)
    state.ensureNewLine()
    state.write('$$')
    state.closeBlock(node)
  },
  citation(state, node) { state.write(`[${node.attrs.value}]`) },
  footnote(state, node) {
    const list = state.options.notes
    list.push(node.attrs.value.replace(/\s*\n\s*/g, ' '))
    state.write(`[^${list.length}]`)
  },
  table(state, node) {
    const rows = []
    node.forEach((row) => {
      const cells = []
      row.forEach((c) => cells.push(capture(state, () => state.renderInline(c.firstChild)).replace(/\\\n/g, ' ').replace(/\n/g, ' ').replace(/\\?\|/g, '\\|').trim()))
      rows.push(cells)
    })
    const cols = Math.max(...rows.map((r) => r.length))
    const width = Array.from({ length: cols }, (_, i) => Math.min(40, Math.max(3, ...rows.map((r) => (r[i] || '').length))))
    const line = (r) => '| ' + width.map((w, i) => (node.firstChild.maybeChild(i)?.attrs.align === 'right' ? (r[i] || '').padStart(w) : (r[i] || '').padEnd(w))).join(' | ') + ' |'
    const rule = width.map((w, i) => {
      const a = node.firstChild.maybeChild(i)?.attrs.align
      return (a === 'left' || a === 'center' ? ':' : '-') + '-'.repeat(w - 2) + (a === 'right' || a === 'center' ? ':' : '-')
    })
    rows.splice(1, 0, rule)
    rows.forEach((r, i) => { if (i) state.ensureNewLine(); state.write(line(r)) })
    state.closeBlock(node)
  },
  // Handled by table()
  tableRow() {}, tableHeader() {}, tableCell() {},
}
function list(state, node, marker, indent) {
  // Two lists in a row only stay separate in Markdown when their markers differ.
  const kin = (n) => (n?.type.name === 'taskList' ? 'bulletList' : n?.type.name)
  const alt = state.closed && kin(state.closed) === kin(node) ? !state.closed.alt : false
  if (state.inTightList) state.flushClose(1)
  const isTight = tight(node)
  const was = state.inTightList
  state.inTightList = isTight
  node.forEach((child, _, i) => {
    if (i && isTight) state.flushClose(1)
    const m = marker(i, alt)
    state.wrapBlock(' '.repeat(indent || m.length), m, node, () => {
      if (child.childCount === 1 && !child.firstChild.childCount) state.append('')
      state.renderContent(child)
    })
  })
  state.inTightList = was
  state.closed = { type: node.type, alt }
}
const dest = (s) => (/[\s()<>]/.test(s || '') ? `<${s.replace(/[<>]/g, encodeURIComponent)}>` : s || '')

const marks = {
  comment: {
    open: '{==',
    close: (_s, m) => '==}' + m.attrs.thread.map((c) => `{>>${formatRemark(c)}<<}`).join(''),
    mixable: false,
    expelEnclosingWhitespace: false,
  },
  bold: base.marks.strong,
  italic: { ...base.marks.em },
  strike: { open: '~~', close: '~~', mixable: true, expelEnclosingWhitespace: true },
  link: {
    open: '[',
    close: (_s, m) => `](${dest(m.attrs.href)})`,
    mixable: true,
  },
  code: base.marks.code,
}

const serializer = new MarkdownSerializer(nodes, marks, { escapeExtraCharacters: /\$|\{(?===)/g, hardBreakNodeName: 'hardBreak' })

export function toMarkdown(doc) {
  const notes = []
  let text = serializer.serialize(doc, { notes }).replace(/\n+$/, '')
  if (notes.length) text += '\n\n' + notes.map((t, i) => `[^${i + 1}]: ${t}`).join('\n\n')
  return text + '\n'
}

export const schemaFor = (ext) => getSchema(ext)
