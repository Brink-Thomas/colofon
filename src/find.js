// Find and replace: marks every hit in the open chapter and lists hits in the others.
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

export const findKey = new PluginKey('find')
export const fold = (s) => s.normalize('NFC').toLowerCase()

export function hits(doc, query) {
  const out = []
  const q = fold(query)
  if (!q) return out
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return
    const text = fold(node.textBetween(0, node.content.size, null, '\ufffc'))
    // Lower-casing can change the length of a few exotic letters; skip those blocks rather than mark the wrong words.
    if (text.length !== node.content.size) return false
    for (let i = text.indexOf(q); i >= 0; i = text.indexOf(q, i + q.length)) out.push({ from: pos + 1 + i, to: pos + 1 + i + q.length })
    return false
  })
  return out
}

export const Find = Extension.create({
  name: 'find',
  addProseMirrorPlugins: () => [new Plugin({
    key: findKey,
    state: {
      init: () => ({ query: '', list: [], current: -1 }),
      apply(tr, was, _o, state) {
        const set = tr.getMeta(findKey)
        if (set) { const query = set.query ?? was.query; return { query, list: hits(state.doc, query), current: set.current ?? was.current } }
        return tr.docChanged && was.query ? { ...was, list: hits(state.doc, was.query) } : was
      },
    },
    props: {
      decorations(state) {
        const { list, current } = findKey.getState(state)
        return list.length ? DecorationSet.create(state.doc, list.map((r, i) => Decoration.inline(r.from, r.to, { class: i === current ? 'hit now' : 'hit' }))) : null
      },
    },
  }),
  // Marks the block with the cursor, for focus mode.
  new Plugin({
    props: {
      decorations(state) {
        const $f = state.selection.$from
        const node = $f.depth ? $f.node(1) : state.doc.nodeAt($f.pos)
        if (!node) return null
        const from = $f.depth ? $f.before(1) : $f.pos
        return DecorationSet.create(state.doc, [Decoration.node(from, from + node.nodeSize, { class: 'cur' })])
      },
    },
  })],
})
export const setQuery = (editor, query) => editor.view.dispatch(editor.state.tr.setMeta(findKey, { query, current: -1 }))
export const found = (editor) => findKey.getState(editor.state)
export function go(editor, i) {
  const { list } = found(editor)
  if (!list.length) return
  i = (i + list.length) % list.length
  const { tr } = editor.state
  editor.view.dispatch(tr.setMeta(findKey, { current: i }).setSelection(TextSelection.create(tr.doc, list[i].to)))
  editor.view.dom.querySelector('.hit.now')?.scrollIntoView({ block: 'center' })
}
export function replace(editor, text, everything) {
  const { list, current } = found(editor)
  const picks = everything ? list : list[current] ? [list[current]] : []
  if (!picks.length) return 0
  const { tr } = editor.state
  for (const r of [...picks].reverse()) { if (text) tr.insertText(text, r.from, r.to); else tr.delete(r.from, r.to) }
  editor.view.dispatch(tr)
  return picks.length
}
