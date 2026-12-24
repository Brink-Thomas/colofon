# The web page for reviewers, on a phone and a computer, with the guard in Cloudflare's own runtime.
# Needs wrangler: WRANGLER=/path/to/node_modules/.bin/wrangler python3 tests/ui/review.py
import asyncio, base64, json, os, shutil, subprocess, threading, time, hashlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from cryptography.hazmat.primitives.asymmetric import rsa, padding
from cryptography.hazmat.primitives import hashes
from playwright.async_api import async_playwright
OUT = '/tmp/review'; shutil.rmtree(OUT, ignore_errors=True); os.makedirs(OUT + '/site/docs'); os.makedirs(OUT + '/site/functions')
key = rsa.generate_private_key(65537, 2048)
b64 = lambda b: base64.urlsafe_b64encode(b if isinstance(b, bytes) else json.dumps(b).encode()).rstrip(b'=').decode()
num = lambda n: b64(n.to_bytes((n.bit_length() + 7) // 8, 'big'))
AUD = 'c' * 64; TEAM = 'http://127.0.0.1:8211'
def token(mail):
    p = b64({'alg': 'RS256', 'kid': 'k'}) + '.' + b64({'iss': TEAM, 'aud': [AUD], 'exp': int(time.time()) + 3600, 'email': mail})
    return p + '.' + b64(key.sign(p.encode(), padding.PKCS1v15(), hashes.SHA256()))
S = {'file': None, 'sha': None, 'fail': 0}
class H(BaseHTTPRequestHandler):
    def log_message(s, *a): pass
    def out(s, o, code=200): b = json.dumps(o).encode(); s.send_response(code); s.send_header('Content-Length', str(len(b))); s.end_headers(); s.wfile.write(b)
    def do_GET(s):
        if s.path.endswith('/certs'): n = key.public_key().public_numbers(); return s.out({'keys': [{'kty': 'RSA', 'kid': 'k', 'n': num(n.n), 'e': num(n.e)}]})
        if S['fail']: return s.out({}, 500)
        s.out({'content': base64.encodebytes(S['file']).decode(), 'sha': S['sha']}) if S['file'] else s.out({}, 404)
    def do_PUT(s):
        j = json.loads(s.rfile.read(int(s.headers['Content-Length'])))
        if j.get('sha') != S['sha']: return s.out({}, 409)
        S['file'] = base64.b64decode(j['content']); S['sha'] = hashlib.sha1(S['file']).hexdigest(); s.out({})
threading.Thread(target=ThreadingHTTPServer(('127.0.0.1', 8211), H).serve_forever, daemon=True).start()
items = lambda: json.loads(S['file'])['items'] if S['file'] else []
fails = []
def check(n, ok, info=''):
    print('ok  ' if ok else 'FAIL', n, '' if ok else info)
    if not ok: fails.append(n)
A = '# Inleiding\n\nDe **Vlaamse** steden groeien snel [@x] en dat heeft gevolgen.[^1] De steden groeien.\n\nEen tweede alinea met {==een opmerking==}{>>an@howest.be (2026-12-20 10:00): Klopt dit?<<}{>>Thomas (2026-12-21 10:00): Ja, zie bron<<} erin en {==iets geheims==}{>>Thomas (2026-12-21 11:00): NIETTONEN<<}.\n\n[^1]: Een noot.\n' + '\nNog een alinea met gewone tekst om door te scrollen op een klein scherm.\n' * 14
B = '# Methode\n\n| a | b |\n| --- | --- |\n| cel een | cel twee |\n\nSlot.\n'
async def pick(pg, first, last=None):
    """Select words the way a drag does, from the start of the first to the end of the last."""
    return await pg.evaluate("""([a, b]) => { const w = document.createTreeWalker(document.querySelector('main'), 4); let s, e; while (w.nextNode()) { const n = w.currentNode; if (n.parentElement.closest('.titlepage,.toc')) continue; if (!s && n.data.includes(a)) s = [n, n.data.indexOf(a)]; if (s && !e && n.data.includes(b)) { e = [n, n.data.indexOf(b) + b.length]; break } } const r = document.createRange(); r.setStart(...s); r.setEnd(...e); s[0].parentElement.scrollIntoView({block:'center'}); getSelection().removeAllRanges(); getSelection().addRange(r) }""", [first, last or first])
async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch()
        ap = await br.new_page(); await ap.goto('file://' + os.path.abspath('dist/app.html') + '#test'); await ap.wait_for_selector('.ProseMirror')
        async def build(a=A):
            html = await ap.evaluate("([a, b]) => colofon.webPage({ source: { meta: { title: 'Steden in Vlaanderen', author: 'Thomas', numbered: 'true', lang: 'nl' }, chapters: [a, b] }, bib: '@book{x, title={X}, author={Peeters, An}, year={2020}}', css: '', review: ['a.md', 'b.md'] })", [a, B])
            open(OUT + '/site/docs/index.html', 'w').write(html); return html
        html = await build(); check('private notes stay out', 'NIETTONEN' not in html and 'Klopt dit' in html)
        fn = open('src/review/function.js').read().replace('__SETTINGS__', json.dumps({'team': 't', 'aud': AUD, 'repo': 'o/r', 'branch': 'main', 'open': True}))
        fn = fn.replace('`https://${SETTINGS.team}.cloudflareaccess.com`', f"'{TEAM}'").replace('https://api.github.com', 'http://127.0.0.1:8211')
        open(OUT + '/site/functions/_middleware.js', 'w').write(fn)
        env = {k: v for k, v in os.environ.items() if 'proxy' not in k.lower()}; env['CI'] = '1'; env['WRANGLER_SEND_METRICS'] = 'false'
        srv = subprocess.Popen([os.environ['WRANGLER'], 'pages', 'dev', 'docs', '--port', '8212', '--ip', '127.0.0.1', '--compatibility-date', '2026-01-01', '--binding', 'GITHUB_TOKEN=gh'], cwd=OUT + '/site', env=env, stdout=open(OUT + '/wr.log', 'w'), stderr=subprocess.STDOUT)
        try:
            U = 'http://127.0.0.1:8212/'
            async def person(mail, **kw):
                cx = await br.new_context(**kw)
                if mail: await cx.add_cookies([{'name': 'CF_Authorization', 'value': token(mail), 'url': U}])
                pg = await cx.new_page(); pg.on('pageerror', lambda e: (print('PAGEERROR', e), fails.append('pageerror'))); return pg
            for _ in range(60):
                time.sleep(.5)
                if 'Ready on' in open(OUT + '/wr.log').read(): break
            pg = await person(None); r = await pg.goto(U); check('no sign-in, no text', r.status == 403 and 'Vlaamse' not in await pg.content(), r.status)
            check('and not by another address', all([(await pg.goto(U + x)).status in (401, 403) for x in ('index.html', 'index', 'api/reviews', 'x/../index.html', '%69ndex.html')]))
            # Computer
            pg = await person('Sofie.Maes@howest.be', viewport={'width': 1360, 'height': 860}); r = await pg.goto(U); check('page opens', r.status == 200)
            await pg.wait_for_selector('text=Signed in as sofie.maes@howest.be'); await pg.screenshot(path=OUT + '/d0.png')
            check('earlier thread shown', 'Klopt dit?' in await pg.inner_text('.rv-panel') and 'Ja, zie bron' in await pg.inner_text('.rv-panel'))
            # by hand, with the mouse
            box = await pg.evaluate("(() => { const n = [...document.querySelectorAll('main p')].find(p => p.textContent.startsWith('De Vlaamse')); const r = n.getBoundingClientRect(); return [r.x, r.y, r.width, r.height] })()")
            await pg.mouse.move(box[0] + 2, box[1] + 10); await pg.mouse.down(); await pg.mouse.move(box[0] + 260, box[1] + 12, steps=8); await pg.mouse.up(); await pg.wait_for_selector('.rv-act:not([hidden])')
            await pg.screenshot(path=OUT + '/d1.png'); await pg.keyboard.press('Escape')
            await pick(pg, 'Vlaamse', 'en dat heeft'); await pg.wait_for_timeout(300); await pg.click('.rv-act >> text=Comment'); await pg.keyboard.type('Is dit overal zo?\nBron?'); await pg.screenshot(path=OUT + '/d2.png')
            await pg.click('.rv-new >> text=Send'); await pg.wait_for_selector('.rv-card.on >> text=Is dit overal zo?')
            i = items(); check('stored with the signed-in address', len(i) == 1 and i[0]['by'] == 'sofie.maes@howest.be' and i[0]['chapter'] == 'a.md' and i[0]['quote'] == 'Vlaamse steden groeien snel en dat heeft', i)
            check('marked in the text', await pg.evaluate("[...document.querySelectorAll('mark.new')].map(m => m.textContent).join('')") == 'Vlaamse steden groeien snel  en dat heeft', await pg.evaluate("[...document.querySelectorAll('mark.new')].map(m => m.textContent).join('')"))
            await pick(pg, 'cel een'); await pg.wait_for_timeout(300); await pg.click('.rv-act >> text=Highlight'); await pg.wait_for_selector('.rv-card.on >> text=Highlighted'); check('highlight in a table', items()[1]['chapter'] == 'b.md')
            await pg.click('mark[data-thread]'); await pg.fill('.rv-card.on textarea', 'Dank je'); await pg.click('.rv-card.on >> text=Reply'); await pg.wait_for_selector('text=Dank je'); check('reply to a thread in the text', items()[2]['on'].startswith('key:an@howest.be|2026-12-20 10:00|Klopt'), items()[2])
            await pg.wait_for_timeout(200); await pg.screenshot(path=OUT + '/d3.png')
            # Phone
            ph = await person('jan@school.be', **{k: v for k, v in p.devices['Pixel 7'].items() if k != 'default_browser_type'}); await ph.goto(U); await ph.wait_for_timeout(900)
            check('others are seen', '3 comments' in await ph.inner_text('.rv-bar'), await ph.inner_text('.rv-bar')); await ph.screenshot(path=OUT + '/m0.png')
            check('no sideways scroll', await ph.evaluate("document.documentElement.scrollWidth <= innerWidth"))
            await pick(ph, 'tweede alinea'); await ph.wait_for_timeout(300); await ph.screenshot(path=OUT + '/m1.png'); await ph.tap('.rv-act >> text=Comment'); await ph.wait_for_timeout(300)
            S['fail'] = 1; await ph.fill('.rv-new textarea', 'Van de telefoon'); await ph.screenshot(path=OUT + '/m2.png'); await ph.tap('.rv-new >> text=Send'); await ph.wait_for_selector('.rv-alert:not([hidden])')
            check('a failed send keeps the words', await ph.input_value('.rv-new textarea') == 'Van de telefoon' and len(items()) == 3)
            S['fail'] = 0; await ph.reload(); await ph.wait_for_timeout(800); await pick(ph, 'tweede alinea'); await ph.wait_for_timeout(300); await ph.tap('.rv-act >> text=Comment'); check('also after a reload', await ph.input_value('.rv-new textarea') == 'Van de telefoon')
            await ph.tap('.rv-new >> text=Send'); await ph.wait_for_selector('.rv-card.on >> text=Van de telefoon'); await ph.wait_for_timeout(300); await ph.screenshot(path=OUT + '/m3.png'); check('from the phone', items()[-1]['by'] == 'jan@school.be')
            check('only your own can be deleted', await ph.locator('.rv-del').count() == 1); await ph.tap('.rv-del'); await ph.wait_for_timeout(600); check('deleted', len(items()) == 3)
            await ph.tap('.rv-x'); await ph.wait_for_timeout(300); await ph.tap('mark.new >> nth=0'); await ph.wait_for_timeout(500); check('tap opens the thread', 'overal' in await ph.inner_text('.rv-card.on')); await ph.screenshot(path=OUT + '/m4.png')
            # Something is being typed while another comment comes in
            await ph.fill('.rv-card.on textarea', 'half zin'); await pg.fill('.rv-card.on textarea', 'Nog iets'); await pg.click('.rv-card.on >> text=Reply'); await pg.wait_for_timeout(500)
            await ph.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); await ph.wait_for_timeout(700); check('typing survives news', await ph.input_value('.rv-card.on textarea') == 'half zin' and 'Nog iets' in await ph.inner_text('.rv-panel'))
            # Collected and gone: the page shows each comment once
            d = json.loads(S['file']); d['items'][0]['done'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(time.time() - 5)); S['file'] = json.dumps(d).encode(); S['sha'] = 'x'
            await build(A.replace('De **Vlaamse** steden groeien snel [@x] en dat heeft', 'De {==**Vlaamse** steden groeien snel [@x] en dat heeft==}{>>sofie.maes@howest.be (2026-12-24 10:00): Is dit overal zo? Bron?<<}'))
            await pg.reload(); await pg.wait_for_timeout(900); check('each comment once after collecting', (await pg.inner_text('.rv-panel')).count('overal zo') == 1 and '3 comments' in await pg.inner_text('.rv-bar'), await pg.inner_text('.rv-panel'))
            await pg.emulate_media(color_scheme='dark'); await pg.screenshot(path=OUT + '/d4.png')
            await pg.context.clear_cookies(); await pg.click('text=Comment on the whole text'); await pg.fill('.rv-new textarea', 'x'); await pg.click('.rv-new >> text=Send'); await pg.wait_for_selector('.rv-alert >> text=sign-in has expired'); check('expired sign-in is explained', True)
        finally: srv.terminate()
        await br.close()
    print('FAILED: ' + ', '.join(fails) if fails else 'all good')
asyncio.run(main())
