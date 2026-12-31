# Page view against the export: the same picture at rest, and every word of the editor in the same place: python3 tests/ui/view.py
import asyncio, io, os, re, sys
from PIL import Image, ImageChops, ImageFilter
from playwright.async_api import async_playwright
sys.path.insert(0, os.path.dirname(__file__))
URL = 'file://' + os.path.abspath('dist/app.html') + '#test'; OUT = '/tmp/view'; os.makedirs(OUT, exist_ok=True)
fails = []
def check(name, ok, info=''):
    print('ok  ' if ok else 'FAIL', name, '' if ok else info)
    if not ok: fails.append(name)
def words(n, w): return ' '.join(f'w{w + i}x typografische' if i % 7 == 3 else f'w{w + i}x' for i in range(n))
def chapter(c, h1=True, size=12):
    w = c * 10000; out = [f'# Hoofdstuk w{w}x' + (' {-}' if c == 0 else '')] if h1 else []; w += 1
    for i in range(size):
        out.append(f'## Kop w{w}x'); w += 1
        out.append(words(70 + 13 * (i % 5), w) + (f' [@a]^[Noot {c}.{i} met wat tekst.] ' if i % 3 == 0 else ' **vet** ') + words(30, w + 200) + '.'); w += 300
        if i % 4 == 1: out.append('\n'.join(f'- {words(3 + 9 * (k % 3), w + k * 40)}' + (f'\n  - {words(5, w + k * 40 + 30)}' if k == 2 else '') for k in range(6))); w += 300
        if i % 4 == 2: out.append('> ' + words(60, w)); w += 100
        if i % 5 == 3: out.append(f': Tabel {words(2, w)}\n\n| {words(1, w + 5)} | b |\n| --- | --- |\n' + '\n'.join(f'| {words(1, w + 10 + k * 5)} | {words(3, w + 11 + k * 5)} |' for k in range(4))); w += 100
        if i % 5 == 4: out.append('$$\n\\frac{a}{b}\n$$\n\n```\n' + words(4, w) + '\n' + words(3, w + 10) + '\n```'); w += 100
        if i % 6 == 5: out.append(f'![Beeld {words(2, w)}](data:image/svg+xml;utf8,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%22400%22%20height=%22160%22%3E%3Crect%20width=%22400%22%20height=%22160%22%20fill=%22teal%22/%3E%3C/svg%3E)'); w += 100
    return '\n\n'.join(out) + '\n'
def songs(n):
    out, w = ['# Liederen w50000x'], 1
    for s in range(n):
        out.append(f'## Lied w{w}x'); w += 1
        for v in range(2 + s % 4):
            out.append('\\\n'.join(f'w{w + k * 2}x zingen w{w + k * 2 + 1}x samen' for k in range(4 + (s + v) % 5))); w += 20
        if s % 7 == 6: out.append('\\newcolumn')
    return '\n\n'.join(out) + '\n'
PLACES = r"""(root) => { const out = {}; const o = document.querySelector(root === 'main.doc' ? '.pagedjs_pages' : '#sheet').getBoundingClientRect()
  document.querySelectorAll(root).forEach((m) => { const w = document.createTreeWalker(m, 4); while (w.nextNode()) { const t = w.currentNode; if (t.parentElement.closest('.titlepage, .toc')) continue; for (const x of t.data.matchAll(/w\d+x/g)) { const r = document.createRange(); r.setStart(t, x.index); r.setEnd(t, x.index + 1); const q = r.getBoundingClientRect(); out[x[0]] ??= [q.left - o.left, q.top - o.top] } } }); return out }"""
C3 = '@media print { main.doc { column-count: 3; column-gap: 8mm } main.doc h2 { color: #b00020; letter-spacing: .02em } }'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={'width': 1500, 'height': 950}); pg.on('pageerror', lambda e: check('page error', False, e))
        await pg.goto(URL); await pg.wait_for_timeout(600); k = pg.keyboard
        await k.press('Control+Alt+p')
        async def load(chapters, css, meta, active=0):
            await pg.evaluate("""([bodies, css, meta, active]) => { const P = colofon.P; P.meta = { title: 'Titel', author: 'Thomas', lang: 'nl', theme: 'thesis', numbered: 'true', citations: 'ieee', ...meta }; P.project = bodies.length > 1; P.config = {}; P.css = css; P.bib = '@book{a, title={X}, author={Peeters, An}, year={2020}}'; P.chapters = bodies.map((body, i) => ({ name: `0${i}.md`, meta: {}, body })); P.active = active; colofon.show(P) }""", [chapters, css, meta, active]); await settle()
        async def settle():
            await pg.wait_for_function("colofon.sheets.resting && colofon.sheets.result", timeout=60000)
            await pg.wait_for_function("(() => { const s = colofon.sheets.idle; return s })()", timeout=60000); await pg.wait_for_timeout(150)
        async def frame(): return await (await pg.query_selector('.paperframe:not(.laying)')).content_frame()
        async def compare(name, tol=1.0):
            a = await (await frame()).evaluate(PLACES, 'main.doc'); e = await pg.evaluate(PLACES, '.ProseMirror')
            off = {w: (round(e[w][0] - a[w][0], 1), round(e[w][1] - a[w][1], 1)) for w in e if w in a}; bad = {w: d for w, d in off.items() if abs(d[0]) > tol or abs(d[1]) > tol}; gone = [w for w in e if w not in a]
            check(f'{name}: {len(off)} words in place', len(off) > 20 and not gone and all(abs(d[1]) <= tol for d in bad.values()) and len(bad) <= len(off) * .005, (len(bad), list(bad.items())[:12], gone[:5]))
        async def picture(name, include=None, pages=None):
            """The view, without the editor's own marks, against the pages of the real export."""
            n = await pg.evaluate("colofon.P.chapters.length"); html = await pg.evaluate("async (n) => colofon.printPage(await colofon.gather([...Array(n).keys()], true))", n)
            open(f'{OUT}/x.html', 'w').write(html); ex = await b.new_page(viewport={'width': 1500, 'height': 1200}); await ex.goto(f'file://{OUT}/x.html'); await ex.wait_for_function('document.documentElement.dataset.done', timeout=60000)
            sheets = await pg.evaluate("colofon.sheets.pages"); real = await ex.locator('.pagedjs_page').count(); start = await pg.evaluate("colofon.sheets.result.include.length > 1 || colofon.P.chapters.length === 1 || !colofon.P.active ? 0 : colofon.sheets.info.starts[colofon.P.active].page - 1")
            worst = 0; at = None
            await pg.evaluate("document.activeElement.blur(); document.getElementById('toast')?.remove()"); await pg.add_style_tag(content='.caret, .handle, #toast, #toast *, [role=status], [role=alert], #foot { visibility: hidden !important }')
            for i, s in enumerate(sheets):
                await pg.evaluate("y => { document.querySelector('#desk').scrollTop = y }", s['y']); await pg.wait_for_timeout(120)
                o = await pg.evaluate("(() => { const r = document.querySelector('#sheet').getBoundingClientRect(); return [r.left, r.top] })()")
                box = await pg.evaluate("(() => { const r = document.querySelector('#desk').getBoundingClientRect(); return [r.top, r.bottom] })()")
                top = o[1] + s['y']; hh = min(box[1], top + s['h']) - max(top, box[0]); a = Image.open(io.BytesIO(await pg.screenshot(clip=dict(x=round(o[0]), y=round(max(top, box[0])), width=int(s['w']) - 1, height=int(hh) - 2)))).convert('L')
                el = ex.locator('.pagedjs_page').nth(start + i); await el.scroll_into_view_if_needed(); r = await el.bounding_box(); await ex.evaluate("y => scrollBy(0, y)", r['y'] - 5); r = await el.bounding_box()
                c = Image.open(io.BytesIO(await ex.screenshot(clip=dict(x=round(r['x']), y=round(r['y'] + max(0, box[0] - top)), width=a.width, height=a.height)))).convert('L')
                # The two windows may round a line to another pixel, so ink may lie one pixel off.
                near = lambda im: im.filter(ImageFilter.MinFilter(5)); ink = lambda im: im.point(lambda v: 255 if v < 110 else 0)
                miss = lambda one, two: sum(ImageChops.multiply(ink(one), near(two).point(lambda v: 255 if v > 170 else 0)).histogram()[128:])
                share = (miss(a, c) + miss(c, a)) / (a.width * a.height)
                if share > worst: worst = share; at = i; a.save(f'{OUT}/{name}-a.png'); c.save(f'{OUT}/{name}-b.png')
            await ex.close(); check(f'{name}: {len(sheets)} sheets look like the export', worst < .0001 and (len(sheets) == real or start > 0 or len(sheets) < real), (worst, at, len(sheets), real))
        await load([chapter(1)], '', {}); await compare('single file'); await pg.screenshot(path=OUT + '/single.png'); await picture('single')
        await load([songs(30)], C3, {'title': ''}); await compare('three columns'); await pg.screenshot(path=OUT + '/columns.png'); await picture('columns')
        three = [chapter(0, size=2) + '\n[TOC]\n', chapter(1, size=6), chapter(2, size=7)]
        await load(three, '', {}, 2); await compare('third chapter'); await picture('chapter')
        await load(three, '', {}, 0); await compare('first chapter with contents'); await picture('contents')
        await load(three, '@page { margin: 20mm 15mm } @page :left { margin: 20mm 35mm 20mm 15mm } @page :right { margin: 20mm 15mm 20mm 35mm }', {}, 1); await compare('mirrored margins'); await picture('mirrored')
        await load(three, '', {'theme': 'modern'}, 1); await compare('chapters that share pages'); await picture('shared')
        await load(three, '', {'theme': 'manuscript'}, 1); await compare('manuscript'); await picture('manuscript')
        # Typing
        await load([songs(30)], C3, {'title': ''}); before = await pg.evaluate("colofon.editor.markdown()")
        await pg.evaluate("document.querySelector('#desk').scrollTop = 0"); await pg.wait_for_timeout(100)
        r = await pg.evaluate("(() => { const n = [...document.querySelectorAll('.ProseMirror p')][3].getBoundingClientRect(); return [n.x + 30, n.y + 5] })()"); await pg.mouse.click(*r); await k.press('Home'); await k.type('Hier getypt. ')
        check('own text shows while typing', not await pg.evaluate("colofon.sheets.resting")); await pg.wait_for_timeout(120); await pg.screenshot(path=OUT + '/typing.png'); await settle(); await compare('after typing')
        await pg.evaluate("(() => { const e = colofon.editor; e.commands.setTextSelection(e.state.selection.$from.end()) })()"); await k.press('Enter'); await pg.wait_for_timeout(2500); check('an empty line keeps its room', not await pg.evaluate("colofon.sheets.resting")); await k.type('w60000x nieuw'); await settle(); await compare('after a new paragraph'); check('nothing else changed', (await pg.evaluate("colofon.editor.markdown()")).replace('Hier getypt. ', '').replace('\n\nw60000x nieuw', '') == before)
        # The cursor stands where the letter is, also in the third column
        q = (await (await frame()).evaluate(PLACES, 'main.doc'))
        await pg.evaluate("document.querySelector('#desk').scrollTop = 0"); await pg.wait_for_timeout(100); s = await pg.evaluate("(() => { const r = document.querySelector('#sheet').getBoundingClientRect(); return [r.left, r.top] })()"); far = [(w, v) for w, v in q.items() if v[0] > 500 and 200 < v[1] < 700][3]
        await pg.mouse.click(s[0] + far[1][0] + 1, s[1] + far[1][1] + 6); await k.type('Z'); check('a click lands on the letter you see', 'Z' + far[0] in await pg.evaluate("colofon.editor.markdown()"), far); await settle()
        # Another chapter on the same sheets
        await load(three, '', {'theme': 'modern'}, 0); q = await (await frame()).evaluate(PLACES, 'main.doc'); y = q['w10010x']; await pg.evaluate("y => { document.querySelector('#desk').scrollTop = y - 300 }", y[1]); await pg.wait_for_timeout(200); s = await pg.evaluate("(() => { const r = document.querySelector('#sheet').getBoundingClientRect(); return [r.left, r.top] })()")
        await pg.mouse.click(s[0] + y[0] + 2, s[1] + y[1] + 5); await pg.wait_for_timeout(400); check('a click opens that chapter', await pg.evaluate("colofon.P.active") == 1); await settle(); await compare('and it lies right')
        await k.press('Control+Alt+p'); await pg.wait_for_timeout(200); check('off again', await pg.evaluate("!document.querySelector('.paperframe') && !document.querySelector('[class*=pg0]') && !document.querySelector('#desk').className.includes('paper')"))
        await b.close()
    print('FAILED: ' + ', '.join(fails) if fails else 'all good'); sys.exit(bool(fails))
asyncio.run(main())
