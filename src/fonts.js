// The document fonts, inlined so exports look the same on every computer.
import s4 from '@fontsource/libertinus-serif/files/libertinus-serif-latin-400-normal.woff2?inline'
import s4i from '@fontsource/libertinus-serif/files/libertinus-serif-latin-400-italic.woff2?inline'
import s7 from '@fontsource/libertinus-serif/files/libertinus-serif-latin-700-normal.woff2?inline'
import s7i from '@fontsource/libertinus-serif/files/libertinus-serif-latin-700-italic.woff2?inline'
import x4 from '@fontsource/libertinus-serif/files/libertinus-serif-latin-ext-400-normal.woff2?inline'
import x4i from '@fontsource/libertinus-serif/files/libertinus-serif-latin-ext-400-italic.woff2?inline'
import x7 from '@fontsource/libertinus-serif/files/libertinus-serif-latin-ext-700-normal.woff2?inline'
import g from '@fontsource-variable/source-sans-3/files/source-sans-3-latin-wght-normal.woff2?inline'
import gi from '@fontsource-variable/source-sans-3/files/source-sans-3-latin-wght-italic.woff2?inline'
import gx from '@fontsource-variable/source-sans-3/files/source-sans-3-latin-ext-wght-normal.woff2?inline'
import u4 from '@fontsource/ubuntu/files/ubuntu-latin-400-normal.woff2?inline'
import u4i from '@fontsource/ubuntu/files/ubuntu-latin-400-italic.woff2?inline'
import u7 from '@fontsource/ubuntu/files/ubuntu-latin-700-normal.woff2?inline'
import w4 from '@fontsource/ubuntu/files/ubuntu-latin-ext-400-normal.woff2?inline'
import w4i from '@fontsource/ubuntu/files/ubuntu-latin-ext-400-italic.woff2?inline'
import w7 from '@fontsource/ubuntu/files/ubuntu-latin-ext-700-normal.woff2?inline'
import m from '@fontsource/libertinus-math/files/libertinus-math-latin-400-normal.woff2?inline'

const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'
const EXT = 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF'
const face = (family, src, weight, style, range) =>
  `@font-face{font-family:'${family}';src:url(${src}) format('woff2');font-weight:${weight};font-style:${style};font-display:block${range ? ';unicode-range:' + range : ''}}`

const SERIF = [[s4, 400, 'normal', LATIN], [s4i, 400, 'italic', LATIN], [s7, 700, 'normal', LATIN], [s7i, 700, 'italic', LATIN], [x4, 400, 'normal', EXT], [x4i, 400, 'italic', EXT], [x7, 700, 'normal', EXT]]
  .map((a) => face('Libertinus Serif', ...a)).join('\n')
const SANS = [[g, '200 900', 'normal', LATIN], [gi, '200 900', 'italic', LATIN], [gx, '200 900', 'normal', EXT]]
  .map((a) => face('Source Sans 3', ...a)).join('\n')
const UBUNTU = [[u4, 400, 'normal', LATIN], [u4i, 400, 'italic', LATIN], [u7, 700, 'normal', LATIN], [w4, 400, 'normal', EXT], [w4i, 400, 'italic', EXT], [w7, 700, 'normal', EXT]]
  .map((a) => face('Ubuntu', ...a)).join('\n')
const MATH = face('Libertinus Math', m, 400, 'normal')

export const ALL_FONTS = [SERIF, SANS, UBUNTU, MATH].join('\n')
export const fontsFor = (css, html) => [
  css.includes('Libertinus Serif') && SERIF, css.includes('Source Sans 3') && SANS, /\bUbuntu\b(?! (?:Mono|Sans|Condensed))/.test(css) && UBUNTU, html.includes('<math') && MATH,
].filter(Boolean).join('\n')
