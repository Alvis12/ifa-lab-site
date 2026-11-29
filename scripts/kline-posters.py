"""Capture the home 3D board as still pictures (public/kline/*.webp) so the page shows the real scene before
three.js loads, and the swap to the live canvas is a crossfade between matching frames (R105).

Run after `npm run build` whenever the board changes (areas, counts, labels, colours, camera):
    python scripts/kline-posters.py
It serves dist/ on a free port, opens the home page in Edge (Playwright) with reduced motion (finished board, no
opening), and screenshots only the canvas with a transparent background. Six files: wide (7:5.4, desktop and tablet)
per language and theme, compact (1:0.8, phones under 560 px, no board labels) per theme. Writes kline/stamp.json
with the board data it was taken from; check-custom.mjs warns when the data has moved on.
"""
import functools, hashlib, http.server, io, json, os, socketserver, sys, threading
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, 'dist')
OUT = os.path.join(ROOT, 'public', 'kline')
SHOTS = [  # name, lang, theme, viewport, scale
    ('wide-zh-light', 'zh-tw', 'light', (1440, 900), 1.5),
    ('wide-zh-dark', 'zh-tw', 'dark', (1440, 900), 1.5),
    ('wide-en-light', 'en', 'light', (1440, 900), 1.5),
    ('wide-en-dark', 'en', 'dark', (1440, 900), 1.5),
    ('compact-light', 'zh-tw', 'light', (390, 844), 2),
    ('compact-dark', 'zh-tw', 'dark', (390, 844), 2),
]
HIDE = """html, body, main, section, div { background: transparent !important; }
.kline-time, .kline-hint, .kline-nudge, .stage, header, .site-header { visibility: hidden !important; }"""


def board_stamp():
    """What the board is drawn from: the home page's island props (areas, counts, steps, labels)."""
    with open(os.path.join(DIST, 'zh-tw', 'index.html'), encoding='utf-8') as f:
        zh = f.read()
    with open(os.path.join(DIST, 'en', 'index.html'), encoding='utf-8') as f:
        en = f.read()
    import re
    props = [re.search(r'<astro-island[^>]*component-url="[^"]*ClayKline[^"]*"[^>]*props="([^"]*)"', h).group(1) for h in (zh, en)]
    return hashlib.sha256('\n'.join(props).encode()).hexdigest()[:16]


def main():
    if not os.path.isdir(DIST):
        sys.exit('dist/ not found: run npm run build first')
    os.makedirs(OUT, exist_ok=True)
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    handler = functools.partial(Quiet, directory=DIST)
    srv = socketserver.TCPServer(('127.0.0.1', 0), handler)
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(channel='msedge', args=['--use-angle=d3d11', '--enable-gpu'])
            for name, lang, theme, (w, h), scale in SHOTS:
                ctx = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=scale, reduced_motion='reduce',
                                    color_scheme=theme)
                ctx.add_init_script(f"try{{localStorage.setItem('theme','{theme}');sessionStorage.setItem('kline-intro','1')}}catch(e){{}}")
                pg = ctx.new_page()
                pg.goto(f'http://127.0.0.1:{port}/{lang}/', wait_until='load')
                pg.add_style_tag(content=HIDE)
                pg.mouse.move(w / 2, h / 2)  # the first pointer move builds the scene
                pg.wait_for_selector('[data-kline][data-live] canvas', timeout=20000)
                pg.wait_for_timeout(2500)  # shaders, shadow map, label textures
                el = pg.locator('[data-kline] canvas')
                png = el.screenshot(omit_background=True)
                img = Image.open(io.BytesIO(png)).convert('RGBA')
                path = os.path.join(OUT, f'{name}.webp')
                img.save(path, 'WEBP', quality=82, method=6)
                print(f'{name}: {img.width}x{img.height}, {os.path.getsize(path) // 1024} KB')
                ctx.close()
            b.close()
    finally:
        srv.shutdown()
    with open(os.path.join(OUT, 'stamp.json'), 'w', encoding='utf-8') as f:
        json.dump({'board': board_stamp()}, f)
    print('stamp', board_stamp())


if __name__ == '__main__':
    main()
