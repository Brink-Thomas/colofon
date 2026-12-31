// Markdown → tokens. One markdown-it instance is shared by the editor, the viewer and
// both exports, so all of them agree about what a document means.
import MarkdownIt from 'markdown-it'

const DIRECTIVES = { '\\newpage': 'pagebreak', '\\newcolumn': 'columnbreak', '[TOC]': 'toc', '[LOF]': 'lof', '[LOT]': 'lot', '[BIB]': 'bib' }
export const DIRECTIVE_TEXT = Object.fromEntries(Object.entries(DIRECTIVES).map(([k, v]) => [v, k]))

/* {==text==}{>>Name (2026-01-31 14:05): remark<<} — CriticMarkup, with name and date in front */
export function parseRemark(raw) {
  const m = /^\s*([^()\n:]{1,60}) \((\d{4}-\d\d-\d\d(?:[ T]\d\d:\d\d)?)\):\s*([\s\S]*)$/.exec(raw)
  return m ? { author: m[1], date: m[2], text: m[3].trim() } : { author: '', date: '', text: raw.trim() }
}
export function formatRemark({ author, date, text }) {
  const t = text.replace(/\s*\n\s*/g, ' ').replace(/<<\}/g, '<< }')
  const who = (author || '').replace(/[():\n]/g, ' ').trim()
  return who && date ? `${who} (${date}): ${t}` : t
}

function critic(state, silent) {
  const { src, pos, posMax } = state
  if (!src.startsWith('{==', pos)) return false
  const end = src.indexOf('==}', pos + 3)
  if (end < 0 || end > posMax || end === pos + 3) return false
  let p = end + 3
  const thread = []
  while (src.startsWith('{>>', p)) {
    const e = src.indexOf('<<}', p + 3)
    if (e < 0 || e > posMax) break
    thread.push(parseRemark(src.slice(p + 3, e)))
    p = e + 3
  }
  if (!silent) {
    state.push('comment_open', 'mark', 1).meta = { thread }
    state.pos = pos + 3
    state.posMax = end
    state.md.inline.tokenize(state)
    state.push('comment_close', 'mark', -1)
  }
  state.pos = p
  state.posMax = posMax
  return true
}

function mathInline(state, silent) {
  const { src, pos, posMax } = state
  if (src[pos] !== '$' || src[pos + 1] === '$' || /\s/.test(src[pos + 1] || ' ')) return false
  let end = pos + 1
  while ((end = src.indexOf('$', end)) > 0 && src[end - 1] === '\\') end++
  if (end < 0 || end >= posMax || /\s/.test(src[end - 1]) || /\d/.test(src[end + 1] || '')) return false
  if (!silent) state.push('math_inline', 'math', 0).content = src.slice(pos + 1, end)
  state.pos = end + 1
  return true
}

function mathBlock(state, start, endLine, silent) {
  const line = (n) => state.src.slice(state.bMarks[n] + state.tShift[n], state.eMarks[n])
  const first = line(start).trim()
  if (!first.startsWith('$$')) return false
  let text = first.slice(2)
  let n = start
  if (text.endsWith('$$') && text.length > 2) text = text.slice(0, -2)
  else {
    const lines = [text]
    let closed = false
    while (++n < endLine) {
      const l = line(n)
      if (l.trim().endsWith('$$')) { lines.push(l.trim().slice(0, -2)); closed = true; break }
      lines.push(l)
    }
    if (!closed) return false
    text = lines.join('\n')
  }
  if (silent) return true
  const t = state.push('math_block', 'math', 0)
  t.block = true
  t.content = text.trim()
  t.map = [start, n + 1]
  state.line = n + 1
  return true
}

function directive(state, start, _end, silent) {
  const line = state.src.slice(state.bMarks[start] + state.tShift[start], state.eMarks[start]).trim()
  const kind = Object.hasOwn(DIRECTIVES, line) && DIRECTIVES[line]
  if (!kind) return false
  if (silent) return true
  const t = state.push('directive', '', 0)
  t.block = true
  t.info = kind
  t.map = [start, start + 1]
  state.line = start + 1
  return true
}

/* [@key], [@key, p. 12; @other], [-@key] */
const CITE = /^\[(-?@[\w][\w:.#$%&+?<>~/-]*(?:[^\[\]]*))\]/
function cite(state, silent) {
  if (state.src[state.pos] !== '[') return false
  const m = CITE.exec(state.src.slice(state.pos, state.posMax))
  if (!m) return false
  if (!silent) state.push('citation', 'cite', 0).content = m[1]
  state.pos += m[0].length
  return true
}

function footnoteDef(state, start, endLine, silent) {
  const at = state.bMarks[start] + state.tShift[start]
  const m = /^\[\^([^\]\s]+)\]:\s*(.*)$/.exec(state.src.slice(at, state.eMarks[start]))
  if (!m || state.sCount[start] - state.blkIndent >= 4) return false
  if (silent) return true
  const lines = [m[2]]
  let n = start + 1
  while (n < endLine) {
    const l = state.src.slice(state.bMarks[n] + state.tShift[n], state.eMarks[n])
    if (!l.trim() || /^\[\^[^\]\s]+\]:/.test(l)) break
    lines.push(l.trim())
    n++
  }
  ;(state.env.notes ||= {})[m[1]] = lines.join(' ').trim()
  state.line = n
  return true
}

function footnoteRef(state, silent) {
  const src = state.src
  let m
  if (src.startsWith('^[', state.pos)) {
    let depth = 1, p = state.pos + 2
    for (; p < state.posMax && depth; p++) {
      if (src[p] === '\\') p++
      else if (src[p] === '[') depth++
      else if (src[p] === ']') depth--
    }
    if (depth) return false
    if (!silent) state.push('footnote', 'sup', 0).content = src.slice(state.pos + 2, p - 1)
    state.pos = p
    return true
  }
  if (src[state.pos] !== '[' || !(m = /^\[\^([^\]\s]+)\]/.exec(src.slice(state.pos, state.posMax)))) return false
  if (!Object.hasOwn(state.env.notes || {}, m[1])) return false
  if (!silent) {
    ;(state.env.usedNotes ||= new Set()).add(m[1])
    state.push('footnote', 'sup', 0).content = state.env.notes[m[1]]
  }
  state.pos += m[0].length
  return true
}

/* Works on finished tokens: figures, unnumbered headings, task lists, table captions, stray notes */
function polish(state) {
  const T = state.Token
  const out = []
  const toks = state.tokens
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]
    if (t.type === 'heading_open') {
      const kids = toks[i + 1].children
      const last = kids[kids.length - 1]
      const m = last?.type === 'text' && /\s*\{(-|\.unnumbered)\}\s*$/.exec(last.content)
      if (m) {
        last.content = last.content.slice(0, m.index)
        if (!last.content) kids.pop()
        t.meta = { unnumbered: true }
      }
    }
    if (t.type === 'paragraph_open' && toks[i + 1]?.type === 'inline') {
      const kids = toks[i + 1].children.filter((k) => !(k.type === 'text' && !k.content))
      const w = kids.length === 2 && kids[1].type === 'text' && /^\{width=(\d{1,3})%\}\s*$/.exec(kids[1].content)
      if (kids[0]?.type === 'image' && (kids.length === 1 || w) && !t.hidden) {
        const open = new T('figure_open', 'figure', 1)
        open.block = true
        open.meta = { src: kids[0].attrGet('src'), width: w ? Math.min(100, +w[1]) : null }
        const inline = new T('inline', '', 0)
        inline.children = kids[0].children
        inline.content = kids[0].content
        const close = new T('figure_close', 'figure', -1)
        close.block = true
        out.push(open, inline, close)
        i += 2
        continue
      }
      const first = kids[0]
      const cap = first?.type === 'text' && /^(Table|Tabel|Tableau)?\s?:\s+/.exec(first.content)
      if (cap && toks[i + 3]?.type === 'table_open') {
        first.content = first.content.slice(cap[0].length)
        t.meta = { caption: true }
        t.attrSet('class', 'table-caption')
      }
    }
    if (t.type === 'list_item_open' && toks[i + 1]?.type === 'paragraph_open') {
      const first = toks[i + 2].children[0]
      const m = first?.type === 'text' && /^\[([ xX])\]\s+/.exec(first.content)
      if (m) {
        first.content = first.content.slice(m[0].length)
        t.meta = { task: true, checked: m[1] !== ' ' }
      }
    }
    out.push(t)
  }
  for (const [id, text] of Object.entries(state.env.notes || {})) {
    if (state.env.usedNotes?.has(id)) continue
    const inline = new T('inline', '', 0)
    const child = new T('text', '', 0)
    child.content = `[^${id}]: ${text}`
    inline.children = [child]
    out.push(new T('paragraph_open', 'p', 1), inline, new T('paragraph_close', 'p', -1))
  }
  // A list is a task list only when all of its own items are tasks.
  const stack = []
  for (const t of out) {
    if (/_list_open$/.test(t.type)) stack.push({ open: t, items: [] })
    else if (t.type === 'list_item_open') stack.at(-1).items.push(t)
    else if (/_list_close$/.test(t.type)) {
      const { open, items } = stack.pop()
      const all = open.type === 'bullet_list_open' && items.length && items.every((x) => x.meta?.task)
      if (all) { open.meta = t.meta = { tasks: true }; items.forEach((x) => (x.meta.inTasks = true)) }
      else items.filter((x) => x.meta?.task).forEach((x) => {
        const inline = out[out.indexOf(x) + 2]
        inline.children[0].content = `[${x.meta.checked ? 'x' : ' '}] ` + inline.children[0].content
        x.meta = null
      })
    }
  }
  state.tokens = out
}

export function createMd() {
  const md = new MarkdownIt({ html: false, linkify: false })
  md.inline.ruler.before('emphasis', 'critic', critic)
  md.inline.ruler.before('link', 'footnote_ref', footnoteRef)
  md.inline.ruler.before('link', 'cite', cite)
  md.inline.ruler.after('escape', 'math_inline', mathInline)
  md.block.ruler.before('fence', 'math_block', mathBlock, { alt: ['paragraph', 'blockquote', 'list'] })
  md.block.ruler.before('fence', 'directive', directive, { alt: ['paragraph'] })
  md.block.ruler.before('reference', 'footnote_def', footnoteDef, { alt: ['paragraph'] })
  md.core.ruler.push('polish', polish)
  // The image paths of a local document may contain anything except script schemes.
  const ok = md.validateLink
  md.validateLink = (u) => ok(u) || /^data:image\/(svg\+xml|webp|avif);/i.test(u)
  return md
}
export const md = createMd()

/* ---------- Front matter: flat `key: value` pairs; anything else is kept untouched ---------- */

export function splitFrontMatter(text) {
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const m = /^---\n([\s\S]*?)\n?---[ \t]*(?:\n|$)/.exec(text)
  if (!m) return { meta: {}, body: text }
  const meta = {}
  const rest = []
  for (const line of m[1].split('\n')) {
    const kv = /^([A-Za-z][\w-]*):[ \t]+(.*)$/.exec(line)
    if (kv && !rest.length && !/^[[{|>&*]/.test(kv[2])) meta[kv[1]] = unquote(kv[2].trim())
    else if (line.trim() || rest.length) rest.push(line)
  }
  if (rest.length) meta._raw = rest.join('\n')
  return { meta, body: text.slice(m[0].length).replace(/^\n+/, '') }
}
function unquote(v) {
  if (/^".*"$/.test(v)) { try { return JSON.parse(v) } catch { return v.slice(1, -1) } }
  if (/^'.*'$/.test(v)) return v.slice(1, -1).replace(/''/g, "'")
  return v
}
export function joinFrontMatter(meta, body) {
  const lines = Object.entries(meta)
    .filter(([k, v]) => k !== '_raw' && v !== '' && v != null)
    .map(([k, v]) => `${k}: ${/^[\w(][^:#"'\n]*$/.test(String(v)) && String(v).trim() === String(v) ? v : JSON.stringify(String(v))}`)
  if (meta._raw) lines.push(meta._raw)
  return lines.length ? `---\n${lines.join('\n')}\n---\n\n${body}` : body
}
