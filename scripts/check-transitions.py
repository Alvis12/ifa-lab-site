"""Check the page-change transitions in dist/ before a deploy (R109). Exit code 0 = pass.

    npm run build && python scripts/check-transitions.py

Clicks through the site in Edge (Playwright, 1440x900) and, on every page reveal, checks:
1. the clay-bar wipe runs on a change to a top-menu page and not into a paper or a member page (owner, 11/30);
2. nothing renders over the bars: every other transition group has a lower z-index (owner, 11/30);
3. the page does not move sideways during the transition (11/30: html shared the bars' class and shifted).
"""
import functools, http.server, json, os, socketserver, sys, threading
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, 'dist')

PROBE = """
try { sessionStorage.setItem('gate-seen', '1'); sessionStorage.setItem('kline-intro', '1'); } catch {}
addEventListener('pagereveal', (e) => {
  const vt = e.viewTransition;
  const put = (r) => { const log = JSON.parse(sessionStorage.getItem('vt-log') || '[]'); log.push(r); sessionStorage.setItem('vt-log', JSON.stringify(log)); };
  if (!vt) { if (performance.getEntriesByType('navigation')[0]?.type !== 'reload' && document.referrer) put({ path: location.pathname, bars: 0, above: [], xs: [], none: Math.round(performance.now()) }); return; }
  const xs = new Set(); let on = true;
  const tick = () => { const m = document.querySelector('main'); if (m) xs.add(Math.round(m.getBoundingClientRect().left)); if (on) requestAnimationFrame(tick); };
  tick();
  vt.ready.then(() => {
    const anims = document.getAnimations().map((a) => String(a.effect?.pseudoElement || '')).filter(Boolean);
    const names = [...new Set(anims.map((p) => (p.match(/\\(([^)]+)\\)/) || [])[1]).filter(Boolean))];
    const z = (n) => { const v = getComputedStyle(document.documentElement, `::view-transition-group(${n})`).zIndex; return v === 'auto' ? 0 : +v; };
    const bars = names.filter((n) => n.startsWith('vt-bar-'));
    const barZ = bars.length ? Math.min(...bars.map(z)) : null;
    const above = bars.length ? names.filter((n) => !n.startsWith('vt-bar-') && z(n) >= barZ) : [];
    vt.finished.finally(() => {
      on = false;
      put({ path: location.pathname, bars: bars.length, above, xs: [...xs] });
    });
  }).catch((err) => put({ path: location.pathname, bars: 0, above: [], xs: [], skipped: String(err).slice(0, 120) }));
});
"""

# (what to click, should the bars run)
ROUTE = [
    ('header a[href="/zh-tw/research/"]', True),
    ('main a[href*="/zh-tw/papers/"]', False),
    ('header a[href="/zh-tw/members/"]', True),
    ('main a[href^="/zh-tw/members/"][href$="/"]:not([href="/zh-tw/members/"])', False),
    ('header a[href="/zh-tw/advisor/"]', True),
    ('header a[href="/zh-tw/history/"]', True),
]


def main():
    if not os.path.isdir(DIST):
        sys.exit('dist/ not found: run npm run build first')

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def handle(self):
            try:
                super().handle()
            except (ConnectionError, OSError):
                pass

    srv = socketserver.ThreadingTCPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=DIST))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    fails = []
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(channel='msedge')
            ctx = b.new_context(viewport={'width': 1440, 'height': 900})
            ctx.set_default_timeout(15000)
            ctx.add_init_script(PROBE)
            pg = ctx.new_page()
            pg.goto(f'http://127.0.0.1:{srv.server_address[1]}/zh-tw/', wait_until='load')
            pg.wait_for_timeout(1500)
            count = "JSON.parse(sessionStorage.getItem('vt-log') || '[]').length"
            for i, (sel, _) in enumerate(ROUTE):
                pg.click(sel)
                # one log entry per transition: wait for this one before the next click (a fixed wait let a slow page
                # drop out and shifted every later result by one)
                try:
                    pg.wait_for_function(f'{count} >= {i + 1}', timeout=10000)
                except Exception:
                    fails.append(f'{sel}: no transition finished within 10 s')
                    break
                pg.wait_for_timeout(300)
            log = json.loads(pg.evaluate("sessionStorage.getItem('vt-log') || '[]'"))
            b.close()
    finally:
        srv.shutdown()
    if len(log) != len(ROUTE):
        fails.append(f'{len(log)} transitions finished, {len(ROUTE)} expected')
    for (sel, want), r in zip(ROUTE, log):
        tag = r['path']
        if r.get('skipped'):
            fails.append(f"{tag}: the transition was skipped ({r['skipped']})")
            continue
        if r.get('none'):
            fails.append(f"{tag}: no view transition at all (revealed {r['none']} ms after the navigation started)")
            continue
        if bool(r['bars']) != want:
            fails.append(f"{tag}: bars {'missing' if want else 'should not run'}")
        if r['above']:
            fails.append(f"{tag}: rendered over the bars: {', '.join(r['above'])}")
        if len(r['xs']) > 1:
            fails.append(f"{tag}: page moved sideways during the transition (left edge {r['xs']})")
        print(f"{tag:55} bars={r['bars']:2} above={r['above'] or '-'} left={r['xs']}")
    if fails:
        print('\n'.join('✗ ' + f for f in fails))
        sys.exit(1)
    print('✓ 換頁轉場檢查通過')


if __name__ == '__main__':
    main()
