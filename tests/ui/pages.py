# Lays out a long mixed document in every theme and checks that nothing is lost: python3 tests/ui/pages.py
import asyncio, os, re, sys, random
from playwright.async_api import async_playwright
URL = 'file://' + os.path.abspath('dist/app.html') + '#test'
def doc(seed):
    r = random.Random(seed); n = 0; out = []
    def w(k):
        nonlocal n; s = []
        for _ in range(k): n += 1; s.append(f'w{n}x' if n % 3 else 'typographical')
        return ' '.join(s)
    note = 0
    for c in range(4):
        out.append(f'# Chapter {c}')
        for s in range(9):
            out.append(f'## Section {c}.{s}')
            for b in range(r.randint(1, 4)):
                k = r.choice('pppppplotcqfm')
                if k == 'p':
                    note += 1; out.append(w(r.randint(20, 150)) + (f'^[note{note}n here]' if r.random() < .5 else '') + ' ' + w(10))
                elif k == 'l': out.append('\n'.join('- ' + w(r.randint(3, 40)) for _ in range(7)))
                elif k == 'o': out.append('\n'.join(f'{i+1}. ' + w(12) + '\n   - ' + w(5) for i in range(5)))
                elif k == 't': out.append(': Cap ' + w(3) + '\n\n| a | b |\n|---|---|\n' + '\n'.join(f'| {w(2)} | {w(4)} |' for _ in range(r.randint(2, 9))))
                elif k == 'c': out.append('```\n' + '\n'.join(w(5) for _ in range(6)) + '\n```')
                elif k == 'q': out.append('> ' + w(60))
                elif k == 'f': out.append('![' + w(4) + '](data:image/svg+xml;utf8,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%22400%22%20height=%22200%22/%3E)')
                elif k == 'm': out.append('$$\n\\frac{a}{b}\n$$')
    return '\n\n'.join(out), n, note
async def main():
    bad = 0
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ed = await b.new_page(); await ed.goto(URL); await ed.wait_for_timeout(600)
        for theme in ('thesis', 'modern', 'manuscript'):
            for seed in range(4):
                text, n, notes = doc(seed)
                html = await ed.evaluate("""async ([t, theme]) => { const g = await colofon.gather([0]); g.source = { meta: { theme, title: 'T', numbered: 'true' }, chapters: ['[TOC]\\n\\n' + t] }; return colofon.printPage(g) }""", [text, theme])
                open('/tmp/pages.html', 'w').write(html)
                pg = await b.new_page(); await pg.goto('file:///tmp/pages.html')
                try: await pg.wait_for_function('document.documentElement.dataset.done', timeout=40000)
                except Exception: print('FAIL', theme, seed, 'never finished'); bad += 1; await pg.close(); continue
                r = await pg.evaluate("""() => { const pages = [...document.querySelectorAll('.pagedjs_page')]; const txt = pages.map(p => p.querySelector('.pagedjs_page_content').textContent + ' ' + (p.querySelector('.pagedjs_footnote_area')?.textContent || '')).join(' ')
                  const lonely = pages.filter(p => { const m = p.querySelector('.pagedjs_page_content main'); let e = m?.lastElementChild; if (e?.matches('.keep-next')) e = e.lastElementChild; return e && (/^H[1-6]$/.test(e.tagName) || e.classList.contains('table-caption')) }).map(p => { const q = p.nextElementSibling?.querySelector('.pagedjs_page_content main')?.firstElementChild; return p.querySelector('.pagedjs_page_content main').lastElementChild.tagName + '>' + q?.tagName + '.' + q?.className })
                  const over = pages.filter(p => { const a = p.querySelector('.pagedjs_page_content'); const box = a.getBoundingClientRect(); return [...a.querySelectorAll('p,li,td,pre,h2')].some(e => { const q = e.getBoundingClientRect(); return q.height && q.bottom > box.bottom + 14 }) }).map(p => p.dataset.pageNumber)
                  const far = [...document.querySelectorAll('[data-footnote-call]')].filter(c => { const id = c.dataset.footnoteCall; const nn = document.querySelector(`[data-footnote-marker="${id}"]`); return nn && nn.closest('.pagedjs_page') !== c.closest('.pagedjs_page') }).length
                  return { pages: pages.length, txt, lonely, over, far } }""")
                t = re.sub(r'[\u2010\u2011\u00ad]', '', r['txt'])
                want = [f'w{i}x' for i in range(1, n + 1) if i % 3]
                got = re.findall(r'w\d+x', t); from collections import Counter; c = Counter(got)
                lost = [x for x in want if x not in c]; twice = [x for x in want if c[x] > 1]
                ln = [i for i in range(1, notes + 1) if f'note{i}n' in text and f'note{i}n' not in t]
                ok = not lost and not twice and not ln and not r['lonely'] and not r['over']
                bad += not ok
                print('ok  ' if ok else 'FAIL', theme, seed, r['pages'], 'pages', '' if ok else f"lost {len(lost)} {lost[:5]} twice {len(twice)} {twice[:4]} notes {ln[:4]} lonely {r['lonely']} over {r['over']}", 'notes on other page: %d' % r['far'])
                if ok is False: open(f'/tmp/pages-{theme}-{seed}.html', 'w').write(html)
                await pg.close()
        await b.close()
    sys.exit(bool(bad))
asyncio.run(main())
