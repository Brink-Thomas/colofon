# Text in columns on paper: nothing may be lost or hidden, whatever the page: python3 tests/ui/columns.py
import asyncio, os, re, sys
from collections import Counter
from playwright.async_api import async_playwright
URL = 'file://' + os.path.abspath('dist/app.html') + '#test'; OUT = '/tmp/columns'; os.makedirs(OUT, exist_ok=True)
fails = []
def check(name, ok, info=''):
    print('ok  ' if ok else 'FAIL', name, '' if ok else info)
    if not ok: fails.append(name)
def songs(n, notes=False, breaks=False):
    out, w = [], 0
    for s in range(n):
        out.append(f'## Lied s{s}s')
        for v in range(2 + s % 4):
            lines = []
            for _ in range(4 + (s + v) % 5): lines.append(f'w{w}x zingen wij w{w+1}x samen'); w += 2
            out.append('\\\n'.join(lines) + (f'^[noot n{s}n]' if notes and v == 0 and s % 3 == 0 else ''))
        if breaks and s % 5 == 4: out.append('\\newcolumn')
    return '\n\n'.join(out) + '\n', w
# Every word, with the column and page it is really visible in
LOOK = r"""() => { const res = { pages: 0, seen: [], hidden: [], cols: [], notes: [], heads: [] }
  document.querySelectorAll('.pagedjs_page').forEach((p, no) => { res.pages++
    const box = p.querySelector('.pagedjs_page_content').getBoundingClientRect(), main = p.querySelector('main.doc'); if (!main) return
    const w = document.createTreeWalker(main, 4), lefts = new Set()
    while (w.nextNode()) { const n = w.currentNode; for (const m of n.data.matchAll(/w\d+x|s\d+s/g)) { const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); const q = r.getBoundingClientRect()
      const ok = q.width && q.left >= box.left - 1 && q.right <= box.right + 1 && q.top >= box.top - 1 && q.bottom <= box.bottom + 3; (ok ? res.seen : res.hidden).push(m[0]); const pr = n.parentElement.closest('p,h2').getClientRects(); for (const x of pr) lefts.add(Math.round(x.left - box.left)); if (m[0][0] === 's') res.heads.push([m[0], no, Math.round(q.left - box.left), Math.round(q.top - box.top)]); } }
    res.cols.push([...lefts].sort((a, b) => a - b)); res.notes.push(...(p.querySelector('.pagedjs_footnote_area')?.textContent.match(/n\d+n/g) || []))
    // a heading may not stand alone at the foot of a column
    main.querySelectorAll('h2').forEach((h) => { const n = h.nextElementSibling || h.parentElement.nextElementSibling; if (!n) res.lonely = (res.lonely || []).concat(h.textContent); else if (Math.abs(n.getClientRects()[0].left - h.getBoundingClientRect().left) > 3) res.lonely = (res.lonely || []).concat(h.textContent) })
  }); return res }"""
C3 = '@media print { main.doc { column-count: 3; column-gap: 8mm } }'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); ed = await b.new_page(viewport={'width': 1360, 'height': 880}); await ed.goto(URL); await ed.wait_for_timeout(600)
        async def lay(name, css, text, meta='{}'):
            html = await ed.evaluate("async ([t, css, meta]) => { const g = await colofon.gather([0]); g.css = css; g.source = { meta: { theme: 'thesis', ...JSON.parse(meta) }, chapters: [t] }; return colofon.printPage({ ...g, titlePage: true }) }", [text, css, meta])
            open(f'{OUT}/{name}.html', 'w').write(html); pg = await b.new_page(); await pg.goto(f'file://{OUT}/{name}.html')
            try: await pg.wait_for_function('document.documentElement.dataset.done', timeout=40000)
            except Exception: check(name, False, 'never finished'); await pg.close(); return None
            r = await pg.evaluate(LOOK); await pg.emulate_media(media='print'); await pg.pdf(path=f'{OUT}/{name}.pdf', prefer_css_page_size=True); await pg.close(); return r
        def whole(name, r, text, n, pages=3, cols=3):
            if not r: return
            want = [f'w{i}x' for i in range(n)] + re.findall(r's\d+s', text); c = Counter(r['seen'])
            lost = [x for x in want if not c[x]]; twice = [x for x in want if c[x] > 1]; order = [x for x in r['seen'] if x[0] == 'w'] == [f'w{i}x' for i in range(n)]
            nn = set(re.findall(r'n\d+n', text)); full = [len(x) for x in r['cols']]
            check(name + f' ({r["pages"]} pages)', not lost and not twice and not r['hidden'] and order and r['pages'] >= pages and nn == set(r['notes']) and all(x == cols for x in full[:-1]) and not r.get('lonely'), dict(lost=(len(lost), lost[:5]), twice=twice[:5], hidden=r['hidden'][:5], order=order, pages=r['pages'], notes=sorted(nn ^ set(r['notes'])), cols=r['cols'], lonely=r.get('lonely')))
        t, n = songs(60); whole('three columns', await lay('three', C3, t), t, n)
        whole('small landscape margins', await lay('land', C3 + '@page { size: A4 landscape; margin: 8mm 6mm }', t), t, n)
        whole('other margins left and right', await lay('sides', C3 + '@page { margin: 12mm 9mm 14mm 31mm }', t), t, n)
        whole('mirrored margins', await lay('mirror', C3 + '@page :left { margin: 15mm 30mm 15mm 10mm } @page :right { margin: 15mm 10mm 15mm 30mm }', t), t, n)
        whole('no margins and no gap', await lay('none', C3.replace('8mm', '0') + '@page { margin: 0 }', t), t, n)
        whole('two columns, shorthand, outside @media', await lay('two', 'main.doc { columns: 2 }', t), t, n, cols=2)
        whole('by width', await lay('width', '@media print { main.doc { column-width: 50mm; column-gap: 5mm } }', t), t, n, cols=2)
        whole('Ubuntu, balanced, verses kept whole', await lay('whole', C3.replace('column-gap', 'column-fill: balance; column-gap') + '.doc { --font-body: Ubuntu; } .doc p { break-inside: avoid }', t), t, n)
        whole('with the old workaround still in the CSS', await lay('old', C3.replace('column-gap', 'height: 247mm; column-gap') + ':root { --pagedjs-column-gap-offset: -25mm }', t), t, n)
        t2, n2 = songs(60, notes=True); r = await lay('notes', C3, t2); whole('with footnotes', r, t2, n2)
        r = await lay('title', C3, t, '{"title": "Liedbundel"}'); check('title page stands alone', r and not r['hidden'] and not r['cols'][0] and len(r['cols'][1]) == 3 and len(r['seen']) == n + 60, r and (r['cols'], r['hidden'][:4]))
        t3, n3 = songs(60, breaks=True); r = await lay('breaks', C3, t3); whole('with column breaks', r, t3, n3)
        if r:
            at = {h[0]: h[1:] for h in r['heads']}; tops = [at[f's{i}s'] for i in range(5, 60, 5)]
            check('a column break starts at the top of a column', all(x[2] < 40 for x in tops), tops)
        r = await lay('small', C3, '## A s0s\n\nw0x\n\n\\newcolumn\n\n## B s1s\n\nw1x\n\n\\newcolumn\n\n## C s2s\n\nw2x\n\n\\newcolumn\n\n## D s3s\n\nw3x\n\n\\newpage\n\n## E s4s\n\nw4x\n')
        check('columns, then the next page, then a page break', r and [h[1] for h in r['heads']] == [0, 0, 0, 1, 2] and len({h[2] for h in r['heads'][:3]}) == 3 and not r['hidden'], r)
        r = await lay('single', '', 'w0x\n\n\\newcolumn\n\nw1x\n'); check('without columns it starts a new page', r and r['pages'] == 2 and r['seen'] == ['w0x', 'w1x'] and not r['hidden'], r)
        html = await ed.evaluate("async () => { const g = await colofon.gather([0]); g.css = '.doc { --font-body: Ubuntu }'; return [colofon.printPage(g).includes(\"font-family:'Ubuntu'\"), colofon.printPage({ ...g, css: '' }).includes(\"font-family:'Ubuntu'\")] }"); check('Ubuntu travels only when used', html == [True, False], html)
        # Writing: page view says what it can't show
        k = ed.keyboard; css = "async (c) => { colofon.P.css = c; colofon.show(colofon.P, true) }"
        await ed.evaluate(css, ''); await k.press('Control+Alt+p'); await ed.wait_for_selector('.sheetgap', timeout=15000); check('no note without columns', not await ed.is_visible('#colnote'))
        await ed.evaluate(css, C3); await ed.wait_for_timeout(1500); check('page view explains itself', await ed.is_visible('#colnote') and await ed.locator('.sheetgap').count() == 0); await ed.screenshot(path=OUT + '/note.png')
        await ed.click('#colnote button'); await ed.wait_for_function("/^\\d+ page/.test(document.querySelector('#preview header span')?.textContent)", timeout=30000); check('and opens the preview', True); await ed.screenshot(path=OUT + '/preview.png'); await k.press('Escape')
        await ed.evaluate(css, ''); await ed.wait_for_selector('.sheetgap', timeout=15000); check('sheets come back', not await ed.is_visible('#colnote'))
        await ed.evaluate(css, C3); await ed.click('#foot >> text=/Pages|Continuous/'); check('note leaves with page view', not await ed.is_visible('#colnote'))
        # Paste, with real keys
        await ed.close(); cx = await b.new_context(permissions=['clipboard-read', 'clipboard-write']); pg = await cx.new_page(); pg.on('pageerror', lambda e: check('page error', False, e)); await pg.goto(URL); await pg.wait_for_timeout(600); k = pg.keyboard
        async def paste(start, text, keys='Control+v'):
            await pg.evaluate("t => { const c = colofon.P.chapter; c.body = t; c.state = null; colofon.show(colofon.P) }", start); await pg.evaluate("colofon.editor.commands.focus('end')"); await pg.evaluate("t => navigator.clipboard.writeText(t)", text); await k.press(keys); await pg.wait_for_timeout(120)
            return await pg.evaluate("colofon.editor.markdown ? colofon.editor.markdown() : (colofon.P.chapter.body)")
        V = 'een\ntwee\n\ndrie\nvier\n'
        for name, start, text, keys, want in [('paste keeps lines', '', V, 'Control+v', 'een\\\ntwee\n\ndrie\\\nvier\n'), ('Ctrl+Shift+V joins them', '', V, 'Control+Shift+v', 'een two\n'), ('paste into a sentence', 'Hallo ', 'a\nb', 'Control+v', None), ('paste into a heading', '# Kop', 'a\nb\n\nc', 'Control+v', '# Kopa\n\nb\n\nc\n'), ('Markdown is still Markdown', '', '# K\n\n- a\n- b', 'Control+v', '# K\n\n- a\n- b\n'), ('single line', 'x', 'yz', 'Control+v', 'xyz\n')]:
            got = await paste(start, text, keys)
            if name.startswith('Ctrl'): want = 'een twee\n\ndrie vier\n'
            if want is None: want = 'Halloa\\\nb\n'
            check(name, got == want, repr(got))
        await b.close()
    print('FAILED: ' + ', '.join(fails) if fails else 'all good'); sys.exit(bool(fails))
asyncio.run(main())
