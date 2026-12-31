# Every template: it opens, fits its paper, and looks in page view as it does on paper: python3 tests/ui/templates.py
import asyncio, os, sys
from playwright.async_api import async_playwright
URL = 'file://' + os.path.abspath('dist/app.html') + '#test'; OUT = '/tmp/templates'; os.makedirs(OUT, exist_ok=True)
fails = []
def check(n, ok, info=''):
    print('ok  ' if ok else 'FAIL', n, '' if ok else info)
    if not ok: fails.append(n)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(); pg = await b.new_page(viewport={'width': 1440, 'height': 940}); pg.on('pageerror', lambda e: check('page error', False, e)); await pg.goto(URL); await pg.wait_for_timeout(500)
        async def dialog(): await pg.click('#top >> text=File'); await pg.click('.menu >> text=New from a template'); await pg.wait_for_function("document.querySelectorAll('.tpls iframe.on').length === colofon.TEMPLATES.length", timeout=40000)
        await dialog(); await pg.wait_for_timeout(400); await pg.screenshot(path=OUT + '/dialog.png'); ids = await pg.evaluate("colofon.TEMPLATES.map(t => t.id)")
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200); check('cancel changes nothing', await pg.evaluate("colofon.P.chapters.length") == 4)
        await pg.evaluate("document.querySelector('#foot button[aria-pressed]').click()")
        for i in ids:
            for lang in ('en', 'nl'):
                await dialog(); await pg.select_option('.tplbox select', lang); await pg.wait_for_timeout(100); await pg.click(f'.tpls [data-id={i}]'); await pg.click('dialog >> text=Create document'); await pg.wait_for_timeout(300)
                await pg.wait_for_function("colofon.sheets.idle && colofon.sheets.resting", timeout=40000)
                r = await pg.evaluate("(() => { const w = colofon.sheets.where().map(x => [Math.abs(x.now.x - x.x), Math.abs(x.now.y - x.y)]); const flat = (s) => s.replace(/-{3,}/g, '---').replace(/ +/g, ' ').replace(/-+: \\|/g, '-: |').trim(); return { off: Math.max(...w.flat()), n: colofon.sheets.pages.length, lang: colofon.P.meta.lang, same: flat(colofon.editor.markdown()) === flat(colofon.P.chapter.body) } })()")
                f = await (await pg.query_selector('.paperframe')).content_frame(); over = await f.evaluate("[...document.querySelectorAll('.pagedjs_page')].filter(p => { const a = p.querySelector('.pagedjs_page_content').getBoundingClientRect(); return [...p.querySelectorAll('main p, main li, main td, main h1, main h2')].some(e => { const q = e.getBoundingClientRect(); return q.width && (q.right > a.right + 2 || q.bottom > a.bottom + 4) }) }).length")
                check(f'{i} {lang}: {r["n"]} page(s)', r['off'] < 1 and r['lang'] == lang and r['same'] and not over and r['n'] == {'thesis': r['n'], 'report': r['n']}.get(i, 1), (r, over))
                if lang == 'nl': await pg.screenshot(path=f'{OUT}/{i}.png')
        # Only the style, on a text of one's own
        await pg.evaluate("(() => { const P = colofon.P; P.css = '.doc p { color: red }'; P.chapter.body = 'Mijn eigen tekst.\\n'; P.chapter.state = null; colofon.show(P) })()"); await dialog(); await pg.click('.tpls [data-id=songs]'); await pg.click('dialog >> text=Use only the style'); await pg.wait_for_timeout(200); check('asks first', 'own CSS' in await pg.inner_text('dialog')); await pg.click('dialog >> button:text-is("Use this style")'); await pg.wait_for_timeout(300)
        r = await pg.evaluate("[colofon.P.css.includes('column-count: 3'), colofon.P.css.includes('red'), colofon.editor.markdown(), colofon.P.meta.theme]"); check('style only, text kept', r == [True, False, 'Mijn eigen tekst.\n', 'none'], r)
        await b.close()
    print('FAILED: ' + ', '.join(fails) if fails else 'all good'); sys.exit(bool(fails))
asyncio.run(main())
