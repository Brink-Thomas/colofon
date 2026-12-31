import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
const dom = new JSDOM('')
globalThis.window = dom.window
globalThis.document = dom.window.document
const { baseExtensions, schemaFor, makeParser, toMarkdown } = await import('../src/schema.js')
const { splitFrontMatter, joinFrontMatter } = await import('../src/md.js')
const { renderDocument } = await import('../src/render.js')
const { parseBib, Bibliography, detex } = await import('../src/bib.js')
const { SAMPLE, SAMPLE_BIB } = await import('../src/sample.js')

const parse = makeParser(schemaFor(baseExtensions()))
const trip = (s) => toMarkdown(parse(s))
const same = (s) => assert.equal(trip(s), s)

test('sample document survives a round trip unchanged', () => {
  const { meta, body } = splitFrontMatter(SAMPLE)
  assert.equal(joinFrontMatter(meta, trip(body)), SAMPLE)
})

for (const [name, s] of Object.entries({
  marks: 'Some *it*, **bold**, ~~gone~~, `code` and [a link](https://example.org).\n',
  'nested marks': 'One **two *three* four** five.\n',
  'comment across bold': 'a{==b**c**==}{>>N (2026-01-01 10:00): hm<<}**d** e\n',
  'comment on code and math': '{==see `x` and $y^2$==}{>>why<<}\n',
  'comment in table': '| a              | b   |\n| -------------- | --- |\n| {==x==}{>>n<<} | y   |\n',
  'nested lists': '- one\n  - two\n    1. three\n    2. four\n- five\n',
  'loose list': '1. one\n\n   more\n\n2. two\n',
  'code block': '```js\nconst a = "`$x$`"\n\nb\n```\n',
  'code with fences': '````\n```\nx\n```\n````\n',
  'quote with list': '> text\n>\n> - a\n> - b\n',
  'math block': '$$\na = b \\\\\nc = d\n$$\n',
  'directives': '[TOC]\n\n[LOF]\n\n[LOT]\n\n\\newpage\n\n[BIB]\n',
  'unnumbered heading': '# Abstract {-}\n\n## Next\n',
  'figure': '![A *caption* [@k]](img/a.png){width=50%}\n',
  'figure path with spaces': '![](<my pic (1).png>)\n',
  'hard break': 'one\\\ntwo\n',
  'adjacent lists': '- a\n\n* b\n\n- c\n',
  'cites': 'x [@a; -@b, p. 3] y\n',
  'tasks': '- [x] a\n- [ ] b\n',
  'footnotes': 'a[^1] b[^2]\n\n[^1]: one *x*\n\n[^2]: two\n',
  'literal text': 'costs \\$5 and \\$6, \\[@notcite\\], a\\*b, \\{==no==}, snake_case\n',
  'literal paragraph': '\\[TOC\\]\n',
})) test('round trip: ' + name, () => {
  const once = trip(s)
  assert.equal(trip(once), once, 'stable')
  assert.equal(once, s)
})

test('html is text, not markup', () => {
  const s = 'a <script>alert(1)</script> b\n'
  same(s)
  assert.ok(!renderDocument(s).html.includes('<script>'))
  assert.ok(!renderDocument('[x](javascript:alert(1))').html.includes('href'))
  assert.ok(!renderDocument('{==a==}{>>"><img src=x onerror=1><<}', { comments: true }).html.includes('<img'))
})
test('unreferenced footnotes are not lost', () => assert.match(trip('a\n\n[^z]: keep me\n'), /keep me/))
test('named and inline notes become numbered', () => assert.equal(trip('a[^x] b^[hey]\n\n[^x]: n\n'), 'a[^1] b[^2]\n\n[^1]: n\n\n[^2]: hey\n'))
test('notes named like object members', () => assert.match(trip('a[^constructor]\n'), /constructor/))
test('front matter keeps what it does not understand', () => {
  const s = '---\ntitle: "A: b"\nlang: nl\ntags:\n  - x\n---\n\nhi\n'
  const { meta, body } = splitFrontMatter(s)
  assert.equal(meta.title, 'A: b')
  assert.equal(joinFrontMatter(meta, body), s)
})
test('windows line endings', () => assert.equal(splitFrontMatter('---\r\ntitle: x\r\n---\r\nhi\r\n').meta.title, 'x'))

test('rendering: numbers, contents, references', () => {
  const { html } = renderDocument(SAMPLE.replace('citations: ieee', 'citations: apa'), { bib: SAMPLE_BIB })
  assert.match(html, /<span class="secnum">1\.1<\/span> What a thesis needs/)
  assert.match(html, /\(<a href="#ref-knuth1984">Knuth, 1984, p\. 97<\/a>\)/)
  assert.match(html, /Knuth, D\. E\. \(1984\)\. Literate Programming\. <em>The Computer Journal<\/em>, <em>27<\/em>\(2\), 97–111\. <a href="https:\/\/doi\.org\/10\.1093\/comjnl\/27\.2\.97">/)
  assert.match(html, /Bringhurst, R\. \(2004\)\. <em>The Elements of Typographic Style<\/em> \(3rd ed\.\)\. Hartley &amp; Marks\./)
  assert.match(html, /Figure 1\./)
  assert.match(html, /Table 1\./)
  assert.ok(!html.includes('supervisor (2026') && !html.includes('more specific'), 'comments stay out by default')
})
test('bibtex details', () => {
  assert.equal(detex("Erd{\\H o}s, G{\\\"o}del, {\\'E}cole, \\o re, Fran\\c{c}ois"), 'Erdős, Gödel, École, øre, François')
  const e = parseBib('@string{j="J. X"} @misc(a1, title={A {B} c}, journal=j # " Y", month=jan, author={van der Berg, Jan and {World Health Org} and others})')
  assert.equal(e.a1.journal, 'J. X Y')
  const b = new Bibliography('@misc{a,author={van der Berg, Jan and Li, X},year=2020,title={T}}@misc{b,author={van der Berg, Jan and Li, X},year=2020,title={S}}', { style: 'apa' })
  b.collect(['@a', '@b'])
  assert.equal(b.citeHTML('@a').replace(/<[^>]+>/g, ''), '(van der Berg &amp; Li, 2020b)')
})
test('ieee: every source type', () => {
  const src = String.raw`
@article{j, author={Kopyt, Paweł and Salski, Bartłomiej}, title={Electric properties}, journal={IEEE Transactions on X}, shortjournal={IEEE Trans. X}, volume=6, number=3, pages={480--490}, date={2016-05-01}, doi={10.1109/T.1}, url={https://x.org}}
@article{many, author={A, A and B, B and C, C and D, D and E, E and F, F and G, G}, title={Why?}, journal={J}, year=2020, month=sep}
@inproceedings{c, author={Li, Xiao-Ming and Bo, Ann and Chu, Q.}, title={Paper}, booktitle={Proc. IEEE Conf. Y}, address={Ghent, Belgium}, month=jun, year=2019, pages={1--5}}
@book{b, author={Klaus, Berthold and Horn, Paul}, title={Robot Vision}, address={Cambridge, MA, USA}, publisher={MIT Press}, year=1986}
@book{b2, author={Young, L.}, title={Networks}, edition=22, address={London, U.K.}, publisher={Press}, year=1990}
@incollection{ch, author={Stein, L.}, title={Random}, booktitle={Computers}, edition=2, editor={Brake, J. and Roe, K.}, address={New York, NY, USA}, publisher={Wiley}, year=1994, pages={55--70}}
@mastersthesis{th, author={Kaw, N.}, title={Films}, school={Univ. X}, address={Tokyo, Japan}, year=1993}
@thesis{ba, author={Kaw, N.}, title={Films}, type={bathesis}, institution={KU Leuven}, year=1993}
@techreport{r, author={Reber, E.}, title={Oxygen}, institution={Aerospace Corp.}, address={Los Angeles}, number={TR-0200}, year=1988}
@online{w, author={{Raspberry Pi}}, title={GPIO}, organization={Docs}, url={https://a.b/c_d}, urldate={2026-12-03}}
@misc{ax, author={Vaswani, A.}, title={Attention}, year=2017, eprint={1706.03762}, archiveprefix={arXiv}, url={https://arxiv.org/abs/1706.03762}}
@book{ed, editor={Roe, K.}, title={Handbook}, publisher={P}, year=2001}`
  const b = new Bibliography(src), keys = Object.keys(b.entries)
  b.collect(keys.map((k) => '@' + k))
  const got = b.listHTML().split('\n').map((l) => l.replace(/<em>|<\/em>/g, '_').replace(/<[^>]+>/g, '').replace(/^\[\d+\]/, ''))
  assert.deepEqual(got, [
    'P. Kopyt and B. Salski, “Electric properties,” _IEEE Trans. X_, vol. 6, no. 3, pp. 480–490, May 2016, doi: 10.1109/T.1.',
    'A. A et al., “Why?” _J_, Sept. 2020.',
    'X.-M. Li, A. Bo, and Q. Chu, “Paper,” in _Proc. IEEE Conf. Y_, Ghent, Belgium, June 2019, pp. 1–5.',
    'B. Klaus and P. Horn, _Robot Vision_. Cambridge, MA, USA: MIT Press, 1986.',
    'L. Young, _Networks_, 22nd ed. London, U.K.: Press, 1990.',
    'L. Stein, “Random,” in _Computers_, 2nd ed., J. Brake and K. Roe, Eds. New York, NY, USA: Wiley, 1994, pp. 55–70.',
    'N. Kaw, “Films,” M.S. thesis, Univ. X, Tokyo, Japan, 1993.',
    'N. Kaw, “Films,” B.S. thesis, KU Leuven, 1993.',
    'E. Reber, “Oxygen,” Aerospace Corp., Los Angeles, Rep. TR-0200, 1988.',
    'Raspberry Pi. “GPIO.” Docs. Accessed: Dec. 3, 2026. [Online]. Available: https://a.b/c_d',
    'A. Vaswani, “Attention,” 2017, arXiv:1706.03762.',
    'K. Roe, Ed., _Handbook_. P, 2001.',
  ])
  const text = (r) => b.citeHTML(r).replace(/<[^>]+>/g, '')
  assert.equal(text('@b; @j; @many; @c'), '[1]–[4]')
  assert.equal(text('@c; @j'), '[1], [3]')
  assert.equal(text('@j, p. 4; @many'), '[1, p. 4], [2]')
})

test('project: chapters count on, notes with the same name stay apart', () => {
  const source = { meta: { numbered: 'true', lang: 'nl' }, chapters: ['# A\n\nx[^1]\n\n![f](a.png)\n\n[^1]: first', '# B\n\ny[^1] [@k]\n\n![g](b.png)\n\n[^1]: second', '# C {-}\n\n[TOC]'] }
  const all = renderDocument(source, { bib: '@book{k,title={T},author={Z, Q},year=2000}' })
  assert.match(all.html, /first/); assert.match(all.html, /second/)
  assert.match(all.html, /Inhoudsopgave/)
  assert.match(all.html, /Figuur 2\./)
  const b = renderDocument({ ...source, include: [1] }, {})
  assert.match(b.html, /secnum">2<\/span> B/)
  assert.match(b.html, /Figuur 2\./)
  assert.ok(!b.html.includes('first') && b.toc.length === 1)
  assert.deepEqual(b.chapters[2].heads[0], 2)
  const a = renderDocument({ ...source, include: [0] }, {})
  assert.ok(!a.html.includes('Literatuurlijst'), 'no empty reference list')
})

const { plainLines, plainParagraphs } = await import('../src/paste.js')
const pasted = (text, unwrap) => { const s = parse.schema ?? parse('x').type.schema; const d = s.nodes.doc.create(null, plainParagraphs(s, plainLines(text), unwrap)); d.check(); return d }
test('pasted verses keep their lines and survive a round trip', () => {
  const song = 'Eerste regel\r\n  tweede regel  \r\n\r\n \r\nRefrein (2x)\r\nC  G/B  Am7\r\n\r\n'
  const d = pasted(song), text = toMarkdown(d)
  assert.equal(text, 'Eerste regel\\\ntweede regel\n\nRefrein (2x)\\\nC  G/B  Am7\n')
  assert.deepEqual(parse(text).toJSON(), d.toJSON())
  assert.match(renderDocument({ meta: {}, chapters: [text] }).html, /Eerste regel<br>\s*tweede regel/)
})
test('pasted hard-wrapped prose can be joined', () => {
  assert.equal(toMarkdown(pasted('one\ntwo\n\nthree\nfour', true)), 'one two\n\nthree four\n')
})
test('no line of a verse turns into something else', () => {
  for (const a of ['===', '=', '---', '- a', '+ b', '+', '1) c', '1. d', '1.', '# e', '#', '> f', '***', '~~~', '```', '| g | h |', ': cap', '$$', '$x$', '\\newcolumn', '[TOC]', '[^1]: n', '<b>x</b>', '&amp; &', '{==x==}{>>y<<}', 'a\\', '*la*', '- [ ] t', '{-}', '^[n]'])
    for (const text of [a, `la\n${a}`, `${a}\nla`, `la\n${a}\nla\n\nla\n${a}`]) { const d = pasted(text); assert.deepEqual(parse(toMarkdown(d)).toJSON(), d.toJSON(), text) }
})
test('a column break is kept, and gone where there are no columns', () => {
  assert.equal(trip('a\n\n\\newcolumn\n\nb\n'), 'a\n\n\\newcolumn\n\nb\n')
  assert.match(renderDocument({ meta: {}, chapters: ['a\n\n\\newcolumn\n\nb\n'] }).html, /<div class="columnbreak"/)
})
