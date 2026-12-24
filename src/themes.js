import docCss from './doc.css?raw'
import thesis from './themes/thesis.css?raw'
import modern from './themes/modern.css?raw'
import manuscript from './themes/manuscript.css?raw'
import template from './themes/template.css?raw'
import { labelsFor } from './render.js'

export const THEMES = { thesis: ['Thesis', thesis], modern: ['Modern', modern], manuscript: ['Manuscript', manuscript], none: ['None, only my CSS', ''] }
export const themeCss = (meta) => (THEMES[meta.theme] || THEMES.thesis)[1]
export const DOC_CSS = docCss
/** A </style> inside someone's CSS would end the style element early. */
export const safeCss = (css) => css.replace(/<\/(?=style)/gi, '<\\/')
/** Built-in rules first, so that themes and your own CSS can change all of them. */
export const fullCss = (meta, own, print = '') => [docCss, print, themeCss(meta), own || '', logoCss(meta)].join('\n')
/** The logo at the top of every page, which the title page goes without. */
const logoCss = (meta) => {
  const side = ['left', 'center', 'right'].includes(meta['logo-pages']) && meta.logo ? meta['logo-pages'] : null
  return side ? `.doc .pagelogo { position: running(pagelogo); }\n@page { @top-${side} { content: element(pagelogo); vertical-align: middle; } }` : ''
}
/**
 * Paged.js cuts selectors at every comma, also at the ones inside :is(…), :where(…) and :not(…).
 * Writing those out in full keeps such rules working on paper.
 */
export function flatten(css) {
  const parts = (s) => { const out = ['']; let d = 0; for (const c of s) { if (c === '(' || c === '[') d++; if (c === ')' || c === ']') d--; if (c === ',' && !d) out.push(''); else out[out.length - 1] += c } return out.map((x) => x.trim()).filter(Boolean) }
  const open = (sel) => {
    const m = /:(is|where|not)\(/.exec(sel)
    if (!m) return [sel]
    let d = 1, i = m.index + m[0].length
    const from = i
    while (i < sel.length && d) { if (sel[i] === '(') d++; if (sel[i] === ')') d--; i++ }
    if (d) return [sel]
    const before = sel.slice(0, m.index), inner = parts(sel.slice(from, i - 1)), after = open(sel.slice(i))
    if (m[1] === 'not') return after.map((a) => before + inner.map((x) => `\u0001not(${x})`).join('') + a)
    return inner.flatMap((x) => open(x)).flatMap((x) => after.map((a) => (/^[a-z*]/i.test(x) && /[\w)\]-]$/.test(before) ? before + `\u0001is(${x})` : before + x + a)))
  }
  return css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/([^{};]*:(?:is|where|not)\([^{};]*)\{/g, (all, sel) => (/^\s*@/.test(sel) ? all : parts(sel).flatMap(open).join(', ').replaceAll('\u0001', ':') + ' {'))
}
export const TEMPLATE = template

export function docVars(meta) {
  const L = labelsFor(meta.lang)
  return `.doc{--fig:"${L.fig}";--tab:"${L.tab}"}`
}
