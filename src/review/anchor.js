// Finding the same words again, in the web page and in the document. Both sides leave out white
// space and everything that is generated (numbers, notes, citations), so their texts are equal.
export const SKIP = '.fnref, cite, math, .math-error, .secnum, .label, .toc, .listhead, .references, .notes, .titlepage'

/** Best place of the quote in the text, judged by the words around it. All without white space. */
export function find(text, quote, before, after) {
  const s = (x) => (x || '').replace(/\s+/g, '')
  const q = s(quote), b = s(before), a = s(after)
  if (!q) return -1
  let best = -1, score = -1
  for (let i = text.indexOf(q); i >= 0; i = text.indexOf(q, i + 1)) {
    let n = 0
    while (n < b.length && text[i - 1 - n] === b[b.length - 1 - n]) n++
    let m = 0
    while (m < a.length && text[i + q.length + m] === a[m]) m++
    if (n + m > score) { score = n + m; best = i }
  }
  return best
}
/** Names a thread by its first remark, which never changes. */
export const threadKey = (thread) => (thread[0] ? `${thread[0].author}|${thread[0].date}|${thread[0].text.slice(0, 120)}` : '')
