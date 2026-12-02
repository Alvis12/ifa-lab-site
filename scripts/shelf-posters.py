"""Capture the members cabinet (3D shelf) as still pictures (public/shelf/*.webp), so the members page shows the real
cabinet before three.js loads and the swap to the live canvas is a fade between matching frames (jury 21: the CSS
cabinet and the 3D one differed in shape, colour and labels, a visible jump at ~4.75 s). Same idea as kline-posters.py.

Run after `npm run build` whenever members, their figures or the cabinet change:
    python scripts/shelf-posters.py
Four files: zh / en (the cohort plates are text) x light / dark, transparent background, the canvas only.
"""
import functools, http.server, io, os, socketserver, sys, threading
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, 'dist')
OUT = os.path.join(ROOT, 'public', 'shelf')
HIDE = """html, body, main, section, div { background: transparent !important; }
.stage, .cat-perch, header, .site-header, .shelf-hint { visibility: hidden !important; }"""


def main():
    if not os.path.isdir(DIST):
        sys.exit('dist/ not found: run npm run build first')
    os.makedirs(OUT, exist_ok=True)

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    srv = socketserver.TCPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=DIST))
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(channel='msedge', args=['--use-angle=d3d11', '--enable-gpu'])
            for lang in ('zh-tw', 'en'):
                for theme in ('light', 'dark'):
                    ctx = b.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1.5, reduced_motion='reduce', color_scheme=theme)
                    ctx.add_init_script(f"try{{localStorage.setItem('theme','{theme}')}}catch(e){{}}")
                    pg = ctx.new_page()
                    pg.goto(f'http://127.0.0.1:{port}/{lang}/members/', wait_until='load')
                    pg.add_style_tag(content=HIDE)
                    pg.mouse.move(5, 5)  # away from the figures: nothing picked
                    pg.wait_for_selector('[data-shelf][data-live] canvas', timeout=20000)
                    pg.wait_for_timeout(2500)  # shaders, shadows, plate textures
                    png = pg.locator('[data-shelf] canvas').screenshot(omit_background=True)
                    img = Image.open(io.BytesIO(png)).convert('RGBA')
                    name = f"{'zh' if lang == 'zh-tw' else 'en'}-{theme}"
                    path = os.path.join(OUT, f'{name}.webp')
                    img.save(path, 'WEBP', quality=82, method=6)
                    print(f'{name}: {img.width}x{img.height}, {os.path.getsize(path) // 1024} KB')
                    ctx.close()
            b.close()
    finally:
        srv.shutdown()
    # the page shows the capture only while its figures match (members/index.astro compares this stamp)
    import json, re
    with open(os.path.join(DIST, 'zh-tw', 'members', 'index.html'), encoding='utf-8') as f:
        stamp = re.search(r'data-shelf-stamp="([0-9a-f]+)"', f.read()).group(1)
    with open(os.path.join(OUT, 'stamp.json'), 'w', encoding='utf-8') as f:
        json.dump({'shelf': stamp}, f)
    print('stamp', stamp)


if __name__ == '__main__':
    main()
