// Turns comments from the web page into Colofon's own comments, at the words they are about.
import { Transform } from 'prosemirror-transform'
import { find, threadKey } from './anchor.js'

const local = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16).replace('T', ' ') }
export const remark = (x, prefix = '') => ({ author: x.by.replace(/[():\n]/g, ' ').slice(0, 60), date: local(x.at), text: prefix + x.text.replace(/\s*\n\s*/g, ' ').trim() })

/** Whether a remark in the document is this comment from the page, with or without words put in front. */
const same = (c, x) => { const r = remark(x); return c.author === r.author && c.date === r.date && c.text.endsWith(r.text) }

function letters(doc) {
  let text = ''
  const at = []
  doc.descendants((n, pos) => { if (n.isText) for (let i = 0; i < n.text.length; i++) if (!/\s/.test(n.text[i])) { text += n.text[i]; at.push(pos + i) } })
  return { text, at }
}
const ranges = (doc) => {
  const map = new Map()
  doc.descendants((n, pos) => { const m = n.isInline && n.marks.find((k) => k.type.name === 'comment'); if (!m) return; const c = map.get(m.attrs.id); if (c) c.to = pos + n.nodeSize; else map.set(m.attrs.id, { id: m.attrs.id, thread: m.attrs.thread, from: pos, to: pos + n.nodeSize }) })
  return [...map.values()]
}
const shorten = (q) => (q.length > 90 ? q.slice(0, 90) + '…' : q).replace(/\s+/g, ' ')

/**
 * chapters: [{ name, doc }]; items: comments not collected yet, oldest first.
 * Returns the steps to take per chapter, and nothing is ever dropped: a comment whose words are
 * gone goes to the title of its chapter, with the words quoted.
 */
export function collect(chapters, items, newId, all = items) {
  const trs = new Map(chapters.map((c) => [c.name, new Transform(c.doc)]))
  const placed = {} // id of a web comment → { chapter, mark id }
  const set = (tr, r, thread) => { const type = tr.doc.type.schema.marks.comment; tr.removeMark(r.from, r.to, type); tr.addMark(r.from, r.to, type.create({ id: r.id, thread })) }
  const join = (name, r, x, prefix) => { set(trs.get(name), r, [...r.thread, remark(x, prefix)]); placed[x.id] = { chapter: name, id: r.id } }

  for (const x of items) {
    if (x.on) {
      const parent = all.find((k) => k.id === x.on)
      let done = false
      for (const [name, tr] of trs) {
        const p = placed[x.on]
        const r = ranges(tr.doc).find((k) => (p ? name === p.chapter && k.id === p.id : k.thread.some((c, i) => 'key:' + threadKey(k.thread.slice(i)) === x.on || (parent && same(c, parent)))))
        if (r) { join(name, r, x); done = true; break }
      }
      if (done) continue
    }
    const name = trs.has(x.chapter) ? x.chapter : chapters[0].name
    const tr = trs.get(name)
    const { text, at } = letters(tr.doc)
    let i = x.quote ? find(text, x.quote, x.before, x.after) : -1
    let from = null, to = null, prefix = ''
    if (i >= 0) {
      from = at[i]
      to = at[i + x.quote.replace(/\s+/g, '').length - 1] + 1
      const $f = tr.doc.resolve(from)
      if ($f.parent.type.spec.code) i = -1
      else to = Math.min(to, $f.end())
    }
    if (i < 0) {
      // The first words of the chapter, usually its title.
      from = null
      tr.doc.descendants((n, pos) => { if (from == null && n.isTextblock && !n.type.spec.code && n.textContent.trim()) { const first = letters(n); from = pos + 1 + first.at[0]; to = pos + 1 + first.at[first.at.length - 1] + 1 } return from == null })
      prefix = x.quote ? `On “${shorten(x.quote)}”: ` : ''
      if (from == null) continue // an empty chapter: the comment stays in the inbox
    }
    const hit = ranges(tr.doc).find((r) => r.from < to && r.to > from)
    if (hit) { join(name, hit, x, prefix || (x.quote ? `On “${shorten(x.quote)}”: ` : '')); continue }
    const id = newId()
    const type = tr.doc.type.schema.marks.comment
    tr.addMark(from, to, type.create({ id, thread: [remark(x, prefix)] }))
    placed[x.id] = { chapter: name, id }
  }
  return { steps: [...trs].filter(([, tr]) => tr.steps.length).map(([name, tr]) => ({ name, tr })), taken: Object.keys(placed) }
}
