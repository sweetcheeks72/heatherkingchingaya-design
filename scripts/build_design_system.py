"""Draws every screen of the website into one design file: python3 scripts/build_design_system.py

Method: a design is drawn in HTML and ruled on by the owner before the website changes (docs/design/README.md).
docs/design/system.src.html   the words, components and options; edited by hand
docs/design/system.html       the finished file, self-contained: the source plus each real screen, in each state, taken from
                              the website itself at phone and computer width, with the website's own style sheet
Needs Playwright for Python and Pillow.
"""
from pathlib import Path
import base64, functools, http.server, io, json, re, threading
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
DESIGN = ROOT / 'docs/design'
SIZES = {'phone': (390, 844), 'computer': (1440, 900)}
SHOP = [{'group': 'Living room', 'name': 'Woven floor lamp', 'link': 'https://example.com/a', 'photo': '/assets/web/film/noel-living-room-soft.webp', 'note': 'Soft light for a reading corner'},
        {'group': 'Living room', 'name': 'Striped wool rug in four colors', 'link': 'https://example.com/b', 'photo': '/assets/web/film/rose-dining.webp', 'note': ''},
        {'group': 'Kitchen', 'name': 'Stoneware cups', 'link': 'https://example.com/c', 'photo': '', 'note': 'An item without a photo'}]


class Site(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


def css_for(page):
    """The style sheet as it applies at this window size: media queries resolved, window units turned into pixels."""
    return page.evaluate(r"""() => {
      const w = innerWidth / 100, h = innerHeight / 100, out = [];
      const walk = (rules) => { for (const r of rules) {
        if (r instanceof CSSMediaRule) { if (/hover/.test(r.conditionText) || matchMedia(r.conditionText).matches) walk(r.cssRules); }
        else if (r instanceof CSSStyleRule) out.push(r.cssText);
      } };
      for (const s of document.styleSheets) walk(s.cssRules);
      return out.join('\n').replace(/(-?[\d.]+)vw\b/g, (_, n) => (n * w).toFixed(2) + 'px').replace(/(-?[\d.]+)(?:s|d|l)?vh\b/g, (_, n) => (n * h).toFixed(2) + 'px')
        .replace(/:root\[data-theme="?dark"?\]/g, ':host([data-theme="dark"])').replace(/:root/g, ':host').replace(/(^|[\s,}])html(?=[\s,{])/g, '$1:host').replace(/(^|[\s,}>])body(?=[\s,{.>])/g, '$1[data-page]');
    }""")


def take(page, selectors, keep_header=False):
    """The markup of some parts of the page as it stands, without scripts and with ids that cannot clash."""
    return page.evaluate(r"""([selectors, header]) => {
      const parts = [...(header ? ['.site-header'] : []), ...selectors].map((s) => document.querySelector(s)).filter(Boolean).map((el) => {
        const copy = el.cloneNode(true);
        const from = [el, ...el.querySelectorAll('input,textarea,select')], to = [copy, ...copy.querySelectorAll('input,textarea,select')];
        from.forEach((f, i) => { if (f.matches('input[type=radio],input[type=checkbox]')) to[i].toggleAttribute('checked', f.checked); else if (f.matches('input')) to[i].setAttribute('value', f.value); else if (f.matches('textarea')) to[i].textContent = f.value; });
        copy.querySelectorAll('script,[data-clone],image[data-segment],.kc-flight,.kc-heron-clear,.kc-cutting').forEach((n) => n.remove());
        [copy, ...copy.querySelectorAll('*')].forEach((n) => { n.classList?.remove('emerge', 'emerge-still', 'reveal', 'is-visible', 'is-whole'); for (const a of ['data-testid', 'loading', 'data-strip']) n.removeAttribute(a); });
        copy.querySelectorAll('a[href]').forEach((a) => { a.removeAttribute('href'); a.setAttribute('role', 'link'); });
        return copy.outerHTML;
      });
      return { html: parts.join(''), body: document.body.className };
    }""", [selectors, keep_header])


def main():
    handler = functools.partial(Site, directory=str(ROOT))
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{server.server_port}/'
    screens, sheets = [], {}

    with sync_playwright() as p:
        browser = p.chromium.launch()
        for size, (w, h) in SIZES.items():
            context = browser.new_context(viewport={'width': w, 'height': h}, reduced_motion='reduce')
            page = context.new_page()

            def add(key, title, note, selectors, header=False):
                got = take(page, selectors, header)
                item = next((s for s in screens if s['key'] == key), None)
                if not item: item = {'key': key, 'title': title, 'note': note, 'sizes': {}}; screens.append(item)
                item['sizes'][size] = {'html': got['html'], 'body': got['body']}

            page.goto(base + 'index.html'); page.wait_for_load_state('networkidle')
            sheets[size] = css_for(page)
            add('home-opening', 'Opening', 'The name is cut out of the photo.', ['.kc-photo-hero'], True)
            add('home-introduction', 'Introduction', 'One sentence, one paragraph, one action.', ['.home-intro'])
            add('home-philosophy', 'Design Philosophy', 'Photo beside two paragraphs.', ['#philosophy'])
            add('home-gallery', 'Gallery', 'Ten photos that keep moving; a tap opens one.', ['#projects'])
            page.evaluate("document.querySelector('[data-lightbox]').click()"); page.wait_for_timeout(500)
            add('home-viewer', 'Gallery, photo opened', 'Previous, Next and Close; also the arrow keys and Escape.', ['#study-viewer'])
            page.keyboard.press('Escape')
            add('home-about', 'About Heather', 'Portrait beside two paragraphs.', ['#about'])
            add('home-working', 'Working Together', 'The section drawing with the heron. Rows closed.', ['#process'])
            page.evaluate("document.querySelector('#process details').open = true")
            add('home-working-open', 'Working Together, one step open', 'Each row opens in place.', ['#process'])
            add('home-services', 'Services', 'The model with its two people. Rows closed.', ['#services'])
            page.evaluate("document.querySelector('#services details').open = true")
            add('home-services-open', 'Services, one service open', 'Each row opens in place.', ['#services'])
            add('home-invitation', 'Invitation', 'The last call to act before the footer.', ['#inquiry'])
            add('footer', 'Footer', 'Logo, email, Instagram and Substack, and the full name.', ['#site-footer'])

            # The form, with a stand-in for sending.
            answer = {'ok': True}
            page.route('**/start-a-project.html', lambda r: r.fulfill(body=(ROOT / 'start-a-project.html').read_text().replace('data-inquiry-endpoint=""', 'data-inquiry-endpoint="/api/inquiry"'), content_type='text/html'))
            page.route('**/api/**', lambda r: r.fulfill(status=200 if answer['ok'] else 503, json={'ok': answer['ok']}))
            page.goto(base + 'start-a-project.html'); page.wait_for_load_state('networkidle')
            form = ['#main']
            add('contact-1', 'Get in touch, page 1', 'About you.', form, True)
            page.click('#form-next'); page.wait_for_timeout(200)
            add('contact-1-error', 'Page 1 with missing answers', 'What is missing is named at each question.', form)
            page.check('[name=projectType][value=Residential]', force=True); page.fill('#name', 'Maribel Okonkwo-Hernandez'); page.fill('#email', 'maribel@example.com'); page.fill('#location', 'Oak Cliff, Dallas')
            page.click('#form-next'); page.wait_for_timeout(700)
            page.evaluate("for (const v of ['Renovations','Decor + Styling','Kitchen','Dining room']) { const e = [...document.querySelectorAll('input[type=checkbox]')].find((x) => x.value === v); if (e && !e.checked) e.click(); }")
            add('contact-2', 'Page 2', 'Your space, with several answers selected.', form)
            page.click('#form-next'); page.wait_for_timeout(700)
            page.fill('#budget', 'About 40,000 for the kitchen, not sure yet about the rest'); page.fill('#details', 'We cook together most evenings and the room feels dark. I would like to keep the old tiles.')
            add('contact-3', 'Page 3', 'The details, and photos.', form)
            page.click('#form-next'); page.wait_for_timeout(700)
            add('contact-review', 'Review', 'Everything once more before it is sent.', form)
            answer['ok'] = False; page.click('#confirm-inquiry'); page.wait_for_timeout(1500)
            add('contact-problem', 'Sending did not work', 'Error or offline: the answers stay, and email is offered instead.', form)
            answer['ok'] = True; page.click('#confirm-inquiry'); page.wait_for_timeout(1500)
            add('contact-thanks', 'Thank you', 'Shown only after the inquiry has arrived.', form)

            shop = {'on': []}
            page.route('**/links-data', lambda r: r.fulfill(json={'posts': None, 'shop': shop['on']}))
            page.route('**/links', lambda r: r.fulfill(body=(ROOT / 'links.html').read_text(), content_type='text/html'))
            page.goto(base + 'links'); page.wait_for_load_state('networkidle')
            links = ['#main', '#site-footer']
            add('links', 'Links page, no items yet', 'Empty: “Shop my picks” stays away until the sheet has an item.', links)
            shop['on'] = SHOP; page.reload(); page.wait_for_load_state('networkidle'); page.wait_for_timeout(400)
            add('links-shop', 'Links page with shopping items', 'Drawn with sample items.', links)
            if size == 'computer':
                page.goto(base + 'floor-plan.html'); page.wait_for_load_state('networkidle')
                add('floor-plan', 'Conceptual floor plan', 'A separate page for feedback.', ['.site-header', '#plan'])
            context.close()
        browser.close()
    server.shutdown()

    # Each picture once, small enough for a drawing.
    pictures = {}
    def picture(path):
        path = path.split('?')[0].lstrip('/'); path = path[path.index('assets/'):]
        if path not in pictures:
            file = ROOT / path
            if file.suffix == '.svg': pictures[path] = 'data:image/svg+xml;base64,' + base64.b64encode(file.read_bytes()).decode()
            else:
                image = Image.open(file); scene = '/scenes/' in path
                if not scene: image.thumbnail((900, 900))
                buffer = io.BytesIO(); image.save(buffer, 'WEBP', quality=62, method=6)
                pictures[path] = 'data:image/webp;base64,' + base64.b64encode(buffer.getvalue()).decode()
        return f'pic:{path}'
    where = re.compile(r'(?:https?://[^"\')\s]*?/|/)?assets/[\w./-]+\.(?:webp|png|jpe?g|svg)(?:\?[\w=]+)?')
    for screen in screens:
        for drawn in screen['sizes'].values(): drawn['html'] = where.sub(lambda m: picture(m.group()), drawn['html'])
    for size in sheets: sheets[size] = where.sub(lambda m: picture(m.group()), sheets[size])

    fonts = ''.join(f"@font-face{{font-family:{name};font-weight:{weight};src:url(data:font/{kind};base64,{base64.b64encode((ROOT / 'assets/fonts' / file).read_bytes()).decode()})}}"
                    for name, weight, file, kind in (('Lato', 400, 'lato-regular.woff2', 'woff2'), ('Lato', 700, 'lato-bold.woff2', 'woff2'), ('Radlush', 700, 'radlush-bold.ttf', 'ttf')))
    safe = lambda data: json.dumps(data, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')
    text = (DESIGN / 'system.src.html').read_text(encoding='utf-8')
    for mark, value in (('/*FONTS*/', fonts), ('/*SCREENS*/null', safe(screens)), ('/*SHEETS*/null', safe(sheets)), ('/*PICTURES*/null', safe(pictures))):
        assert text.count(mark) == 1, mark; text = text.replace(mark, value)
    (DESIGN / 'system.html').write_text(text, encoding='utf-8')
    print(len(screens), 'screens at', len(SIZES), 'widths,', len(pictures), 'pictures,', len(text) // 1024, 'KB')


if __name__ == '__main__': main()
