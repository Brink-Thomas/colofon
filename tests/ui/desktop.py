# End-to-end test of the desktop app on Linux (needs tauri-driver, WebKitWebDriver, selenium).
# Build first with VITE_TEST=1 npm run build, then cargo build --release --features tauri/custom-protocol.
import os, json, shutil, subprocess, time, threading, sys, base64
from http.server import BaseHTTPRequestHandler, HTTPServer
from selenium import webdriver
from selenium.webdriver.common.options import ArgOptions
from selenium.webdriver.common.keys import Keys
APP = os.path.abspath('src-tauri/target/release/colofon')
W = '/tmp/desk'; shutil.rmtree(W, ignore_errors=True)
A, B = W + '/a/My thesis', W + '/b'
for d in (A + '/images', B, W + '/out', W + '/homeA', W + '/homeB'): os.makedirs(d)
open(A + '/colofon.json', 'w').write(json.dumps({'format': 1, 'meta': {'title': 'Étude', 'author': 'A', 'numbered': 'true', 'lang': 'nl', 'citations': 'apa', 'logo': 'images/logo.png', 'logo-pages': 'left'}, 'chapters': ['01.md', '02 two.md'], 'extra': 1}))
open(A + '/01.md', 'w').write('# Een\n\nTekst [@zot1].[^1]\n\n![Foto](images/p.png)\n\n[^1]: Noot\n')
open(A + '/02 two.md', 'w').write('# Twee\n\nMeer tekst.\n')
subprocess.run(['convert', '-size', '300x150', 'xc:tomato', A + '/images/p.png'])
subprocess.run(['convert', '-size', '200x80', 'xc:navy', A + '/images/logo.png'])
picked = {'n': 0}
class Z(BaseHTTPRequestHandler):
    def log_message(s, *a): pass
    def do_GET(s):
        if s.headers.get('User-Agent', '').startswith('Mozilla'): s.send_response(403); s.end_headers(); return
        code, body = 200, b''
        if 'cayw?probe' in s.path: body = b'ready'
        elif 'cayw' in s.path: picked['n'] += 1; body = b'[@zot2, p. 7]'
        elif '/better-bibtex/' in s.path: code = 404
        elif '/collections?' in s.path: body = json.dumps([{'key': 'K1', 'data': {'name': 'Thesis', 'parentCollection': False}}]).encode()
        elif 'format=bibtex' in s.path:
            assert '/collections/K1/' in s.path, s.path
            body = b'@book{zot1, title={Z One}, author={Peeters, An}, year={2020}}\n@book{zot2, title={Z Two}, author={Maes, Bo}, year={2021}}' if 'start=0' in s.path else b''
        s.send_response(code); s.end_headers(); s.wfile.write(body)
threading.Thread(target=HTTPServer(('127.0.0.1', 23119), Z).serve_forever, daemon=True).start()

# A stand-in for GitHub's API
import hashlib, urllib.parse
G = {'blobs': {}, 'trees': {}, 'commits': {}, 'ref': None, 'refs': {}}
def gid(o): return hashlib.sha1(json.dumps(o, sort_keys=True).encode()).hexdigest()
def gblob(b): s = hashlib.sha1(b'blob %d\0' % len(b) + b).hexdigest(); G['blobs'][s] = b; return s
def gcommit(t, ps, m): s = gid([t, ps, m, len(G['commits'])]); G['commits'][s] = {'tree': t, 'parents': ps, 'message': m}; return s
def gfiles(c=None): return G['trees'][G['commits'][c or G['ref']]['tree']]
def ghead(b): return G['ref'] if b == 'main' else G['refs'].get(b)
def gset(b, c):
    if b == 'main': G['ref'] = c
    else: G['refs'][b] = c
def ganc(c):
    seen, todo = [], [c]
    while todo:
        x = todo.pop(0)
        if x and x not in seen: seen.append(x); todo += G['commits'][x]['parents']
    return seen
def glog(b='main'):
    c = ghead(b); out = []
    while c: out.append(c); c = (G['commits'][c]['parents'] or [None])[0]
    return out
class H(BaseHTTPRequestHandler):
    def log_message(s, *a): pass
    def out(s, o, code=200, raw=None):
        b = raw if raw is not None else json.dumps(o).encode(); s.send_response(code); s.send_header('Content-Length', str(len(b))); s.end_headers(); s.wfile.write(b)
    def go(s):
        n = int(s.headers.get('Content-Length') or 0); j = json.loads(s.rfile.read(n)) if n else None
        u = urllib.parse.urlparse(s.path); q = dict(urllib.parse.parse_qsl(u.query)); p = urllib.parse.unquote(u.path).replace('/repos/me/thesis', ''); m = s.command
        if u.path == '/repos/me/colofon/releases/latest' and s.headers.get('Authorization'): return s.out(G['release'])
        if u.path == '/repos/me/colofon/releases/latest': return s.out({}, 404)
        if u.path == '/asset': return s.out(None, 200, G['asset'])
        if s.headers.get('Authorization') != 'Bearer tok': return s.out({'message': 'Bad credentials'}, 401)
        if p == '': return s.out({'private': True, 'default_branch': 'main', 'permissions': {'push': True}})
        if p.startswith('/git/') and not G['ref']: return s.out({'message': 'Git Repository is empty.'}, 409)
        if p.startswith('/git/ref/heads/'): c = ghead(p[15:]); return s.out({'object': {'sha': c}}) if c else s.out({}, 404)
        if p == '/git/refs': gset(j['ref'][11:], j['sha']); return s.out({}, 201)
        if p.startswith('/compare/'):
            a, b = (ghead(x) for x in p[9:].split('...')); mine = ganc(a); base = next(c for c in ganc(b) if c in mine); x, y = gfiles(base), gfiles(b)
            return s.out({'merge_base_commit': {'sha': base}, 'files': [{'filename': f} for f in {*x, *y} if x.get(f) != y.get(f)]})
        if p == '/git/blobs': return s.out({'sha': gblob(base64.b64decode(j['content']))}, 201)
        if p.startswith('/git/blobs/'): return s.out({'content': base64.encodebytes(G['blobs'][p[11:]]).decode()})
        if p == '/git/trees': t = {**G['trees'][j['base_tree']], **{x['path']: x['sha'] for x in j['tree']}}; k = gid(t); G['trees'][k] = t; return s.out({'sha': k}, 201)
        if p.startswith('/git/trees/'): return s.out({'tree': [{'path': a, 'sha': b, 'type': 'blob'} for a, b in G['trees'][p[11:]].items()]})
        if p == '/git/commits': return s.out({'sha': gcommit(j['tree'], j['parents'], j['message'])}, 201)
        if p.startswith('/git/commits/'): return s.out({'tree': {'sha': G['commits'][p[13:]]['tree']}})
        if p.startswith('/git/refs/heads/'):
            b = p[16:]
            if G['commits'][j['sha']]['parents'][0] != ghead(b): return s.out({'message': 'Update is not a fast forward'}, 422)
            gset(b, j['sha']); return s.out({})
        if p == '/commits':
            log = glog(q['sha']); f = q.get('path')
            if f: log = [c for c in log if gfiles(c).get(f) != (gfiles(G['commits'][c]['parents'][0]).get(f) if G['commits'][c]['parents'] else None)]
            return s.out([{'sha': c, 'commit': {'message': G['commits'][c]['message'], 'author': {'name': 'Me', 'date': '2026-12-24T00:00:00Z'}}} for c in log])
        if p.startswith('/contents/') and m == 'PUT': t = {p[10:]: gblob(base64.b64decode(j['content']))}; k = gid(t); G['trees'][k] = t; G['ref'] = gcommit(k, [], j['message']); return s.out({}, 201)
        if p.startswith('/contents/'): f = gfiles(q['ref']).get(p[10:]); return s.out(None, 200, G['blobs'][f]) if f else s.out({}, 404)
        s.out({'message': 'unexpected ' + p}, 500)
    do_GET = do_PUT = do_POST = do_PATCH = go
from http.server import ThreadingHTTPServer
threading.Thread(target=ThreadingHTTPServer(('127.0.0.1', 8100), H).serve_forever, daemon=True).start()
def cloud_text(n, b='main'): return G['blobs'][gfiles(ghead(b))[n]].decode()
fails = []
def check(n, ok, info=''):
    print('ok  ' if ok else 'FAIL', n, '' if ok else info)
    if not ok: fails.append(n)
def start(arg, home, port):
    env = {**os.environ, 'HOME': home, 'XDG_DATA_HOME': home, 'XDG_CONFIG_HOME': home, 'COLOFON_NO_SANDBOX': '1', 'no_proxy': '127.0.0.1,localhost'}
    drv = subprocess.Popen(['tauri-driver', '--port', str(port), '--native-port', str(port + 1)], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1.5)
    o = ArgOptions(); o.set_capability('tauri:options', {'application': APP, 'args': [arg] if arg else []}); o.set_capability('browserName', 'wry')
    d = webdriver.Remote(f'http://127.0.0.1:{port}', options=o); d.set_script_timeout(120)
    for _ in range(60):
        time.sleep(.5)
        if d.execute_script('return !!(window.colofon && window.colofonReady)'): break
    return drv, d
def run(d, js): 
    r = d.execute_async_script("const done=arguments[arguments.length-1];(async()=>{" + js + "})().then(r=>done({r}),e=>done({e:String(e)+' '+String(e&&e.stack)}))")
    if 'e' in r: raise Exception(r['e'])
    return r.get('r')
os.environ['no_proxy'] = '127.0.0.1,localhost'
def panel(d, name):
    if not d.find_element('id', 'panel').is_displayed(): d.find_element('css selector', '#top [aria-label="Side panel"]').click()
    d.find_element('xpath', f"//aside//button[@role='tab'][.='{name}']").click()
try:
    drv, d = start(A + '/01.md', W + '/homeA', 4500)
    check('opens a chapter inside its project', run(d, "return [colofon.P.project, colofon.P.chapters.length, colofon.P.active, colofon.P.title]") == [True, 2, 0, 'Étude'])
    check('image loads', run(d, "await new Promise(r=>setTimeout(r,500)); return document.querySelector('figure img').naturalWidth") == 300)
    # Zotero
    run(d, "colofon.P.config.zotero={collection:'K1',name:'Thesis'}; await colofon.refreshZotero(); await new Promise(r=>setTimeout(r,2200))")
    check('zotero.bib written', 'Z Two' in open(A + '/zotero.bib').read())
    check('zotero citation shown', '(Peeters, 2020)' in d.find_element('css selector', '.ProseMirror').text, d.find_element('css selector', '.ProseMirror').text)
    panel(d, 'Sources'); d.find_element('css selector', '.ProseMirror p').click(); time.sleep(.2)
    d.find_element('xpath', "//button[contains(.,'Pick in Zotero')]").click(); time.sleep(1)
    check('zotero picker', '(Maes, 2021, p. 7)' in d.find_element('css selector', '.ProseMirror').text and picked['n'] == 1, d.find_element('css selector', '.ProseMirror').text)
    d.save_screenshot('/tmp/desk/app.png')
    time.sleep(2)
    t = open(A + '/01.md').read(); check('saved to disk by itself', '[@zot2, p. 7]' in t and '[^1]: Noot' in t, t)
    check('config keeps unknown fields', json.load(open(A + '/colofon.json')).get('extra') == 1)
    # Changed by another program
    time.sleep(.1); open(A + '/02 two.md', 'w').write('# Twee\n\nVan buiten.\n')
    run(d, "dispatchEvent(new Event('focus')); await new Promise(r=>setTimeout(r,1500))")
    check('picks up outside changes', run(d, "return colofon.P.chapters[1].body") == '# Twee\n\nVan buiten.\n')
    # Page view in the desktop app's own browser engine
    run(d, "document.querySelector('#foot button[aria-pressed]').click(); for (let i = 0; i < 80 && !(colofon.sheets.idle && colofon.sheets.resting); i++) await new Promise(r => setTimeout(r, 200)); await new Promise(r => setTimeout(r, 500))")
    r = run(d, "return [colofon.sheets.pages.length, Math.max(...colofon.sheets.where().flatMap(x => [Math.abs(x.now.x - x.x), Math.abs(x.now.y - x.y)])), document.querySelector('.paperframe').srcdoc.includes('class=\"logo\" src=\"data:')]"); check('page view with the logo from the folder', r[0] >= 2 and r[1] < 1 and r[2], r); d.save_screenshot('/tmp/desk/pages.png')
    run(d, "document.querySelector('#foot button[aria-pressed=true]').click()")
    # Exports through the native side
    for inc, name in (([0, 1], 'all'), ([1], 'ch2')):
        r = run(d, f"const g=await colofon.gather({inc}); return await window.__TAURI_INTERNALS__.invoke('export_pdf',{{html:colofon.printPage(g),path:'{W}/out/{name}.pdf'}})")
        check('pdf ' + name, r == 'saved' and open(f'{W}/out/{name}.pdf', 'rb').read(4) == b'%PDF', r)
        b = run(d, f"const g=await colofon.gather({inc}); const u=await colofon.odt(g); let s='';for(let i=0;i<u.length;i+=8192)s+=String.fromCharCode(...u.subarray(i,i+8192));return btoa(s)")
        open(f'{W}/out/{name}.odt', 'wb').write(base64.b64decode(b))
    text = lambda f: subprocess.run(['pdftotext', f, '-'], capture_output=True, text=True).stdout
    whole = []
    for i in range(6):
        run(d, f"const g=await colofon.gather([0,1]); return await window.__TAURI_INTERNALS__.invoke('export_pdf',{{html:colofon.printPage(g),path:'{W}/out/all.pdf'}})")
        t = text(W + '/out/all.pdf'); whole.append(all(x in t for x in ('Étude', 'Een', 'Noot', 'Twee', 'Van buiten', 'Literatuurlijst', 'Maes')))
    check('pdf is complete, every time', all(whole), whole)
    r = run(d, f"const g=await colofon.gather([0,1]); return await window.__TAURI_INTERNALS__.invoke('export_pdf',{{html:colofon.printPage(g).replace('window.PagedPolyfill.preview()','Promise.reject(1)'),path:'{W}/out/x.pdf'}}).catch(e=>'refused: '+e)")
    check('an unfinished pdf is refused', r.startswith('refused') and not os.path.exists(W + '/out/x.pdf'), r)
    check('no leftovers', sorted(os.listdir(W + '/out')) == ['all.odt', 'all.pdf', 'ch2.odt', 'ch2.pdf'], os.listdir(W + '/out'))
    # The export dialog: remembered folder, own name, asking before replacing
    os.makedirs(W + '/elsewhere')
    say = lambda: d.execute_script("return document.querySelector('#toast')?.textContent || ''")
    def export(fmt, name=None, home=False):
        d.find_element('css selector', '#top .primary').click(); time.sleep(.3); d.find_element('xpath', f"//dialog//label[.='{fmt}']").click()
        if home: d.find_element('css selector', 'dialog .home').click()
        if name: b = d.find_element('css selector', 'dialog [aria-label="File name"]'); b.clear(); b.send_keys(name)
        d.save_screenshot('/tmp/desk/export.png'); shown = d.find_element('css selector', 'dialog .path').text
        d.find_element('xpath', "//dialog//button[.='Export']").click(); time.sleep(2.5); return shown
    d.execute_script("localStorage.setItem('colofon.exportTo:' + colofon.P.dir, JSON.stringify(arguments[0]))", W + '/elsewhere')
    shown = export('ODT', 'My: thesis?'); check('export to a chosen folder', shown.endswith('elsewhere') and os.listdir(W + '/elsewhere') == ['My thesis.odt'], (shown, os.listdir(W + '/elsewhere'), say()))
    export('ODT', 'My thesis'); check('asks before replacing', 'Replace this file?' in d.find_element('css selector', 'dialog').text); d.find_element('xpath', "//dialog//button[.='Cancel']").click(); time.sleep(.3)
    keep = open(A + '/01.md').read(); export('Markdown', '01', home=True); check('never overwrites the text itself', 'overwrite' in say() and open(A + '/01.md').read() == keep, say())
    # Sync, first computer
    git = "colofon.setGit({repo:'me/thesis',branch:'main',api:'http://127.0.0.1:8100',auto:false,web:true,known:{}},'tok');"
    run(d, git + "await colofon.sync()")
    check('sync uploads', sorted(gfiles()) == ['01.md', '02 two.md', 'colofon.json', 'docs/index.html', 'images/logo.png', 'images/p.png', 'zotero.bib'], sorted(gfiles()))
    check('phone page', 'Van buiten' in cloud_text('docs/index.html') and 'noindex' in cloud_text('docs/index.html'))
    # Second computer
    os.makedirs(B + '/My thesis'); shutil.copy(A + '/colofon.json', B + '/My thesis/'); shutil.copy(A + '/01.md', B + '/My thesis/'); shutil.copy(A + '/02 two.md', B + '/My thesis/')
    drv2, d2 = start(B + '/My thesis/colofon.json', W + '/homeB', 4600)
    run(d2, git + "await colofon.sync()"); check('sync downloads images and sources', os.path.exists(B + '/My thesis/images/p.png') and os.path.exists(B + '/My thesis/zotero.bib'))
    check('no web page in the folder', not os.path.exists(B + '/My thesis/docs'))
    def edit(d, ch, body): run(d, f"const c=colofon.P.chapters[{ch}]; c.body={json.dumps(body)}; c.state=null; colofon.P.touch(c.name); await colofon.P.save()")
    edit(d2, 1, '# Twee\n\nVan B.\n\nDrie.\n'); run(d2, "await colofon.sync()"); run(d, "await colofon.sync()")
    check('change travels', open(A + '/02 two.md').read() == '# Twee\n\nVan B.\n\nDrie.\n' and run(d, "return colofon.P.chapters[1].body") == '# Twee\n\nVan B.\n\nDrie.\n')
    edit(d, 1, '# Twee\n\nVan A.\n\nDrie.\n'); edit(d2, 1, '# Twee\n\nVan B.\n\nDrie en vier.\n'); run(d, "await colofon.sync()"); run(d2, "await colofon.sync()"); run(d, "await colofon.sync()")
    check('different paragraphs merge', open(A + '/02 two.md').read() == open(B + '/My thesis/02 two.md').read() == '# Twee\n\nVan A.\n\nDrie en vier.\n', open(A + '/02 two.md').read())
    edit(d, 1, '# Twee\n\nA versie\n'); edit(d2, 1, '# Twee\n\nB versie\n'); run(d, "await colofon.sync()"); run(d2, "await colofon.sync()")
    copies = [f for f in os.listdir(B + '/My thesis') if 'other version' in f]
    check('conflict keeps both', len(copies) == 1 and 'A versie' in open(B + '/My thesis/' + copies[0]).read() and 'B versie' in cloud_text('02 two.md') and copies[0] in gfiles(), copies)
    # Versions
    time.sleep(1.2); d.find_elements('css selector', '.ch > button:first-child')[1].click(); time.sleep(.5)
    panel(d, 'Versions'); time.sleep(1)
    rows = d.find_elements('css selector', '#panel .src'); check('versions listed', len(rows) >= 3, len(rows))
    rows[-1].find_element('css selector', 'button').click(); time.sleep(1)
    dl = d.find_element('css selector', 'dialog').text; check('compare', 'Bring back' in dl and d.find_elements('css selector', '.diff del') and d.find_elements('css selector', '.diff ins'), dl)
    d.save_screenshot('/tmp/desk/versions.png')
    d.find_element('xpath', "//dialog//button[.='Bring back that version']").click(); time.sleep(3)
    check('restore', open(A + '/02 two.md').read() == '# Twee\n\nVan buiten.\n', open(A + '/02 two.md').read())
    check('replaced text is kept', any('A versie' in G['blobs'][gfiles(c).get('02 two.md')].decode() or 'B versie' in G['blobs'][gfiles(c).get('02 two.md')].decode() for c in glog() if '02 two.md' in gfiles(c)))
    # Comments from reviewers, left in the repository by the web page
    panel(d, 'Sync'); time.sleep(.3); d.save_screenshot('/tmp/desk/sync1.png')
    d.find_element('xpath', "//button[.='Set up reviewing…']").click(); d.find_element('css selector', 'dialog textarea').send_keys('https://myteam.cloudflareaccess.com/cdn-cgi/access/login/x.pages.dev?kid=' + 'ab' * 32 + '&redirect_url=%2F&meta=eyJ'); d.save_screenshot('/tmp/desk/review.png')
    d.find_element('xpath', "//dialog//button[.='Save']").click(); time.sleep(4)
    fn = cloud_text('functions/_middleware.js'); check('guard is written', '"team":"myteam","aud":"' + 'ab' * 32 + '","repo":"me/thesis","branch":"main","open":true' in fn and json.load(open(A + '/colofon.json'))['review']['team'] == 'myteam', fn[:300])
    check('page takes comments', 'data-ch="02 two.md"' in cloud_text('docs/index.html') and '/api/reviews' in cloud_text('docs/index.html'))
    def post(*new):
        old = json.loads(cloud_text('reviews/inbox.json'))['items'] if 'reviews/inbox.json' in gfiles() else []
        tree = {**gfiles(), 'reviews/inbox.json': gblob(json.dumps({'items': old + list(new)}).encode())}; k = gid(tree); G['trees'][k] = tree; G['ref'] = gcommit(k, [G['ref']], '[CI Skip] Review')
    it = lambda i, ch, q, text, **k: {'id': i, 'by': 'an@howest.be', 'at': '2026-12-24T10:00:00Z', 'chapter': ch, 'quote': q, 'before': '', 'after': '', 'text': text, **k}
    post(it('1', '02 two.md', 'buiten', 'Waarom | zo?'), it('2', '01.md', 'Tekst', 'Eerste'), it('3', '01.md', 'bestaat niet', 'Kwijt'), it('4', '02 two.md', 'buiten', 'Antwoord', on='1'))
    d.find_element('css selector', '.ProseMirror p').click(); d.find_element('css selector', '.ProseMirror').send_keys(Keys.END, ' Net getypt.')
    run(d, "await colofon.sync()"); toastd = say(); time.sleep(.5); one, two = open(A + '/01.md').read(), open(A + '/02 two.md').read()
    check('comments land in the chapters', two.count('{==buiten==}{>>an@howest.be (') == 1 and 'Waarom | zo?<<}{>>an@howest.be (' in two and 'Antwoord' in two and 'Net getypt.' in two and '{==Tekst==}' in one and 'On “bestaat niet”: Kwijt' in one, (one, two))
    check('and it says so', '4 new comments' in toastd, toastd); d.save_screenshot('/tmp/desk/comments.png')
    check('collected and pushed together', all(x.get('done') for x in json.loads(cloud_text('reviews/inbox.json'))['items']) and cloud_text('02 two.md') == two and '&quot;Waarom | zo?&quot;' in cloud_text('docs/index.html'))
    n = len(glog()); run(d, "await colofon.sync()"); check('not twice', open(A + '/02 two.md').read() == two and len(glog()) == n)
    post(it('5', '02 two.md', 'buiten', 'Nog een', on='1'), it('6', '02 two.md', 'Van', 'Los'))
    run(d2, "await colofon.sync()"); b2 = open(B + '/My thesis/02 two.md').read(); check('the other computer collects too', 'Antwoord<<}{>>an@howest.be' in b2 and '{==Van==}' in b2 and not os.path.exists(B + '/My thesis/functions') and not os.path.exists(B + '/My thesis/reviews'), b2)
    run(d, "await colofon.sync()"); check('and both agree', open(A + '/02 two.md').read() == b2 and b2.count('Nog een') == 1, open(A + '/02 two.md').read())
    # Resolving here removes it from the page
    run(d, "const c = colofon.P.chapters[1]; c.body = c.body.replace(/\\{==Van==\\}\\{>>.*?<<\\}/, 'Van'); c.state = null; colofon.P.touch(c.name); await colofon.P.save(); await colofon.sync()"); check('resolved means gone from the page', '&quot;Nog een&quot;' in cloud_text('docs/index.html') and '&quot;Los&quot;' not in cloud_text('docs/index.html') and 'Los' not in cloud_text('02 two.md'), cloud_text('02 two.md'))
    # Drafts: the page only follows when the text is put in review
    page = cloud_text('docs/index.html'); panel(d, 'Sync'); time.sleep(.3)
    d.find_element('xpath', "//label[contains(.,'Only show what I put in review')]").click()
    for _ in range(60):
        time.sleep(.5)
        if 'only changes when' in say(): break
    check('drafts branch made', ghead('drafts') and json.loads(cloud_text('colofon.json'))['drafts'] == {'branch': 'drafts'} == json.load(open(A + '/colofon.json'))['drafts'], say())
    first = open(A + '/01.md').read(); edit(d, 0, first + '\nGeheime zin.\n'); run(d, "await colofon.sync()")
    check('drafts stay out of the review version', 'Geheime zin' in cloud_text('01.md', 'drafts') and 'Geheime zin' not in cloud_text('01.md') and cloud_text('docs/index.html') == page)
    check('no website build for drafts', all(G['commits'][c]['message'].startswith('[CI Skip]') for c in glog('drafts')[:1] + glog()[:1]), [G['commits'][c]['message'] for c in glog('drafts')[:3]])
    # The other computer, which still follows the review branch and has unsent work of its own
    b2 = open(B + '/My thesis/02 two.md').read(); edit(d2, 1, b2 + '\nVan de ander.\n')
    run(d2, "await colofon.sync()"); run(d2, "await colofon.sync()"); run(d, "await colofon.sync()")
    check('the other computer moves to drafts', 'Geheime zin' in open(B + '/My thesis/01.md').read() and 'Van de ander' in open(A + '/02 two.md').read() and 'Geheime zin' not in cloud_text('01.md') and not [f for f in os.listdir(A) if 'other version' in f and f not in copies], (open(A + '/02 two.md').read(), os.listdir(A)))
    post(it('7', '01.md', 'Tekst', 'Bij concept')); page = cloud_text('docs/index.html'); run(d, "await colofon.sync()")
    check('comments reach the drafts', 'Bij concept' in cloud_text('01.md', 'drafts') and 'Bij concept' not in cloud_text('01.md') and cloud_text('docs/index.html') == page and [x for x in json.loads(cloud_text('reviews/inbox.json'))['items'] if x['id'] == '7'][0].get('done'))
    run(d2, "await colofon.sync()"); check('once on both', open(B + '/My thesis/01.md').read().count('Bij concept') == 1)
    panel(d, 'Sync'); time.sleep(.3); d.save_screenshot('/tmp/desk/drafts.png'); d.find_element('xpath', "//aside//button[.='Put in review…']").click(); time.sleep(3); d.save_screenshot('/tmp/desk/put.png'); dl = d.find_element('css selector', 'dialog').text
    d.find_element('xpath', "//dialog//button[.='Put in review']").click(); time.sleep(5)
    check('put in review', 'Een' in dl and 'directly' not in dl and 'Geheime zin' in cloud_text('docs/index.html') and 'Geheime zin' in cloud_text('01.md') and 'Bij concept&quot;' in cloud_text('docs/index.html') and G['commits'][G['ref']]['message'] == 'Put in review' and G['commits'][G['ref']]['parents'][1] == ghead('drafts'), (dl, say()))
    check('waiting comments survive it', '7' in [x['id'] for x in json.loads(cloud_text('reviews/inbox.json'))['items']])
    edit(d2, 0, open(B + '/My thesis/01.md').read() + '\nNog geheim.\n'); run(d2, "await colofon.sync()"); check('and the next change is a draft again', 'Nog geheim' in cloud_text('01.md', 'drafts') and 'Nog geheim' not in cloud_text('docs/index.html'))
    tree = {**gfiles(), '01.md': gblob(cloud_text('01.md').replace('Geheime zin', 'Op GitHub zelf').encode())}; k = gid(tree); G['trees'][k] = tree; G['ref'] = gcommit(k, [G['ref']], 'edit on github.com')
    panel(d, 'Sync'); time.sleep(.3); d.find_element('xpath', "//aside//button[.='Put in review…']").click(); time.sleep(3); dl = d.find_element('css selector', 'dialog').text; check('warns about changes made on GitHub itself', 'directly in the review version' in dl and '01.md' in dl, dl)
    d.find_element('xpath', "//dialog//button[.='Cancel']").click(); time.sleep(.5); check('cancel changes nothing', 'Op GitHub zelf' in cloud_text('01.md')); tree = {**gfiles(), '01.md': gfiles(ghead('drafts'))['01.md']}; k = gid(tree); G['trees'][k] = tree; G['ref'] = gcommit(k, [G['ref']], 'undo')
    panel(d, 'Versions'); time.sleep(1); check('versions read well', 'CI Skip' not in d.find_element('id', 'panel').text)
    run(d, "await colofon.draftsOff()"); check('off again', 'Nog geheim' in cloud_text('docs/index.html') and 'drafts' not in json.loads(cloud_text('colofon.json')) and 'drafts' not in json.load(open(A + '/colofon.json')))
    run(d2, "await colofon.sync()"); run(d2, "await colofon.sync()"); check('also there', 'drafts' not in json.load(open(B + '/My thesis/colofon.json')))
    edit(d, 0, open(A + '/01.md').read() + '\nTussendoor.\n'); run(d, "await colofon.sync()"); run(d, "await colofon.draftsOn()"); r = run(d, "const c = colofon.P.chapters[0]; return [c.body.includes('Tussendoor'), colofon.P.config.drafts]"); check('and on again', r == [True, {'branch': 'drafts'}] and 'Tussendoor' in cloud_text('01.md', 'drafts'), r)
    run(d2, "await colofon.sync()"); run(d2, "await colofon.sync()"); check('no loss on the other computer', 'Tussendoor' in open(B + '/My thesis/01.md').read())
    panel(d, 'Sync'); time.sleep(.3); d.save_screenshot('/tmp/desk/sync.png')
    run(d, "colofon.setGit(null)"); panel(d, 'Sync'); time.sleep(.3); d.save_screenshot('/tmp/desk/sync0.png')
    d2.quit(); drv2.kill()
    # Updating without an installer
    up = json.load(open('Colofon.colofon-update'))
    new = json.dumps({**up, 'version': '0.9.1', 'html': up['html'].replace('<title>Colofon</title>', '<title>Colofon updated</title>')})
    title = lambda: run(d, "return document.title")
    built = run(d, "return colofon.update.VERSION")
    r = run(d, "try { colofon.update.readUpdate('{}') } catch (e) { return e.message }")
    check('wrong files are refused', 'not a Colofon update' in r, r)
    r = run(d, f"return colofon.update.install({{...colofon.update.readUpdate({json.dumps(new)}), shell: 99}}).then(() => 'took it', e => e.message)"); check('too new for this program', 'installer' in r, r)
    d.execute_script(f"colofon.applyUpdate(() => colofon.update.install(colofon.update.readUpdate({json.dumps(new)})))"); time.sleep(4)
    check('update from a file', title() == 'Colofon updated' and run(d, "return colofon.P.title") == 'Étude', title())
    check('settings survive', run(d, "return localStorage.getItem('colofon.last')").endswith('colofon.json"'))
    d.execute_script("location.reload()"); time.sleep(3); check('still updated after a restart', title() == 'Colofon updated')
    # Through GitHub
    G['release'] = {'tag_name': 'v0.9.2', 'body': 'New', 'assets': [{'name': 'Colofon.colofon-update', 'url': 'http://127.0.0.1:8100/asset'}]}
    G['asset'] = json.dumps({**up, 'version': '0.9.2', 'html': up['html'].replace('<title>Colofon</title>', '<title>From GitHub</title>')}).encode()
    run(d, "localStorage.setItem('colofon.updateApi', '\"http://127.0.0.1:8100\"'); localStorage.setItem('colofon.updateRepo', '\"me/colofon\"')")
    d.execute_script("colofon.applyUpdate(async () => (await colofon.update.check('tok')).apply())"); time.sleep(4)
    check('update from GitHub', title() == 'From GitHub', title())
    # An update that does not start
    bad = json.dumps({**up, 'version': '0.9.3', 'html': '<!doctype html><title>Broken</title><script>throw new Error(1)</script>'})
    d.execute_script(f"colofon.applyUpdate(() => colofon.update.install(colofon.update.readUpdate({json.dumps(bad)})))"); time.sleep(3)
    was = d.execute_script("return document.title"); time.sleep(12)
    check('a broken update is undone by itself', was == 'Broken' and title() == 'Colofon' and run(d, "return colofon.update.VERSION") == built, (was, d.execute_script("return document.title")))
    d.quit(); drv.kill()
finally:
    subprocess.run(['pkill', '-x', 'tauri-driver']); subprocess.run(['pkill', 'WebKitWebDriver'])
print('FAILED: ' + ', '.join(fails) if fails else 'all good'); sys.exit(bool(fails))
