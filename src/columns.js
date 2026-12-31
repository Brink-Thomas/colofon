// Text in columns on paper: main.doc { column-count: 3 } in someone's CSS.
// Paged.js expects one column per page. What doesn't fit has to end up beyond the right edge of the
// page's text to be carried over, so the columns get the exact height of that area, and the edge
// is put where it really is. By default Paged.js looks 1000px further and loses the text in between.

let last = ['', 1]
/** The number of columns this CSS gives the text on paper. 2 when only their width is known. */
export function columnsOf(css) {
  if (last[0] === css) return last[1]
  let count = 'auto', width = 'auto'
  if (/column/i.test(css)) {
    const doc = document.implementation.createHTMLDocument('')
    doc.body.className = 'doc'
    const main = doc.body.appendChild(doc.createElement('main'))
    main.className = 'doc'
    const style = doc.head.appendChild(doc.createElement('style'))
    style.textContent = css
    const read = (rules) => {
      for (const r of rules || []) {
        if (r.media?.mediaText && !/\b(print|all)\b/.test(r.media.mediaText)) continue
        let hit = false
        try { hit = r.selectorText && main.matches(r.selectorText) } catch { /* a selector for Paged.js */ }
        if (hit) { count = r.style.columnCount || count; width = r.style.columnWidth || width }
        else if (r.cssRules) read(r.cssRules)
      }
    }
    read(style.sheet?.cssRules)
  }
  const set = (v) => v && !/^(auto|initial|unset|revert)$/.test(v)
  last = [css, set(count) ? parseInt(count) || 2 : set(width) ? 2 : 1]
  return last[1]
}

/** Out of reach of Paged.js, which removes every break-after and never puts those inside a page back. */
export const BREAKS = `
.doc .columnbreak { break-after: column; -webkit-column-break-after: always; }
.doc h1, .doc h2, .doc h3, .doc h4, .doc h5, .doc h6, .doc .keep-next, .doc .table-caption { break-after: avoid; }`
export const COLUMNS = `
.pagedjs_page_content { --pagedjs-column-gap-offset: calc(-1 * var(--pagedjs-margin-right)) !important; }
.pagedjs_page_content > div, .pagedjs_page_content main.doc { height: 100% !important; box-sizing: border-box; }
:where(main.doc) { column-fill: auto; }
main.doc > .titlepage { column-span: all; }`
