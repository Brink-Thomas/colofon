# The style template must look exactly like the Thesis theme, and every idea in it must work.
import asyncio, re, os, sys, io
from PIL import Image, ImageChops
from playwright.async_api import async_playwright
T = open('src/themes/template.css').read(); URL = 'file://' + os.path.abspath('dist/app.html') + '#test'
body = re.sub(r'/\* Recipe: ([^\n]*)\n(.*?)\n\*/', '', T, flags=re.S)
recipes = re.findall(r'/\* Recipe: ([^\n]*)\n(.*?)\n\*/', T, flags=re.S)
ideas = [i for i in re.findall(r'/\* ([a-z-]+: [^*]*?;) \*/', body)]
bad = 0
def check(n, ok, info=''):
    global bad; bad += not ok; print('ok  ' if ok else 'FAIL', n, '' if ok else info)
base_img = [None]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); ed = await b.new_page(viewport={'width': 1360, 'height': 1500}); await ed.goto(URL); await ed.wait_for_timeout(600)
        async def pages(theme, css, name=None):
            html = await ed.evaluate("""async ([theme, css]) => { const g = await colofon.gather([0,1,2,3]); g.source.meta = { ...g.source.meta, theme }; g.css = css; g.source.chapters = g.source.chapters.map((c, i) => i === 2 ? c + '\\n\\n## Extra\\n\\n1. one\\n2. two\\n\\n- a\\n  - b\\n\\n```\\ncode\\n```\\n\\n---\\n\\n### Small\\n\\n[link](https://x.org) and `code`\\n' : c); return colofon.printPage(g) }""", [theme, css])
            open('/tmp/tpl.html', 'w').write(html); pg = await b.new_page(viewport={'width': 900, 'height': 1000}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto('file:///tmp/tpl.html'); 
            try: await pg.wait_for_function('document.documentElement.dataset.done', timeout=9000)
            except Exception: k = await pg.evaluate("document.querySelectorAll('.pagedjs_page').length"); await pg.close(); return base_img[0], 0, errs + [f'never finished, {k} sheets']
            await pg.wait_for_timeout(100)
            img = Image.open(io.BytesIO(await pg.screenshot(full_page=True))).convert('RGB'); n = int(await pg.evaluate('document.documentElement.dataset.done'))
            if name: img.save(f'/tmp/tpl-{name}.png')
            await pg.close(); return img, n, errs
        base, n, _ = await pages('thesis', '', 'base'); base_img[0] = base
        for theme in ('none', 'thesis'):
            img, k, errs = await pages(theme, T, theme); diff = ImageChops.difference(base, img).getbbox() if img.size == base.size else 'size'
            check(f'same pages as Thesis (theme {theme})', not diff and k == n and not errs, (diff, k, n, errs))
        async def shot(theme, css):
            await ed.evaluate("([t, c]) => { const P = colofon.P; P.meta.theme = t; P.css = c; P.active = 1; P.chapters.forEach(c => c.state = null); colofon.show(P) }", [theme, css]); await ed.wait_for_timeout(700)
            return Image.open(io.BytesIO(await ed.locator('#sheet').screenshot())).convert('RGB')
        a, c = await shot('thesis', ''), await shot('none', T); d = ImageChops.difference(a, c).getbbox() if a.size == c.size else 'size'; check('same in the editor', not d, d)
        for i in ideas:
            prop, val = i.rstrip(';').split(': ', 1); check('idea ' + i, await ed.evaluate('([p, v]) => CSS.supports(p, v)', [prop, val]))
        on = re.sub(r'/\* ([a-z-]+: [^*]*?;) \*/', r'\1', body); img, k, errs = await pages('none', on, 'all-ideas'); check('all ideas together', k >= n and not errs, (k, errs)); check('ideas change something', img.size != base.size or ImageChops.difference(base, img).getbbox())
        for name, css in recipes:
            img, k, errs = await pages('none', T + '\n' + css, re.sub(r'\W+', '-', name)[:24]); check('recipe ' + name, k > 1 and not errs and (img.size != base.size or ImageChops.difference(base, img).getbbox() is not None), (k, errs))
        img, *_ = await pages('none', T + '\n.doc .footnote { color: red; font-size: 1.2em; }'); check('footnotes can be styled', ImageChops.difference(base, img).getbbox() is not None if img.size == base.size else True)
        for sel, want in ((':is(h1, h2) + p', ['h1 + p', 'h2 + p']), ('p:not(.a, .b)', ['p:not(.a):not(.b)']), (':is(.a, .b) :where(p, li):hover', ['.a p:hover', '.a li:hover', '.b p:hover', '.b li:hover'])):
            check('selector ' + sel, await ed.evaluate("s => colofon.flatten(s + ' {}')", sel) == ', '.join(want) + ' {}', await ed.evaluate("s => colofon.flatten(s + ' {}')", sel))
        # The controls in the Style panel still work on top of it
        await ed.evaluate("([c]) => { const P = colofon.P; P.meta.theme = 'thesis'; P.css = ''; P.pristine = true; colofon.show(P) }", ['']); await ed.click('#top [aria-label="Side panel"]'); await ed.click('.tabs >> text=Style'); await ed.click('text=Load the full template'); await ed.wait_for_timeout(200)
        check('button loads it', await ed.evaluate("colofon.P.css.startsWith('/* =====') && colofon.P.meta.theme === 'none'"))
        await ed.select_option('label:has-text("Text size") select', '13pt'); fs = await ed.evaluate("getComputedStyle(document.querySelector('.ProseMirror p')).fontSize"); check('size control works on it', fs.startswith('17.3'), fs)
        await b.close()
    print('FAILED' if bad else 'all good', f'({len(ideas)} ideas, {len(recipes)} recipes)'); sys.exit(bool(bad))
asyncio.run(main())
