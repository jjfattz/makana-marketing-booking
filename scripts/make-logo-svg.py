"""
Traces the Makana logo into SVG (vector) files from the designer's PNG (docs/brand/makana-logo-source.png, 1536x1024).
The designer never sent a vector, so this rebuilds one: each colour layer is separated from the PNG, traced into
smooth outlines with potrace, and filled with a flat colour or a gradient sampled from the original.

Layers, bottom to top:
  gold crown     the crown with the inner triangle (hibiscus area filled in), a metallic linear gradient whose stops
                 are sampled across the crown along the angle that best fits the original's sheen
  hibiscus       white, traced from the white pixels inside the inner triangle (POLY), so it stays white on dark
                 backgrounds instead of becoming a hole
  wave           teal-to-blue gradient sampled left to right
  lettering      MAKANA and MARKETING, navy (#08142a) or white for the reversed version
  rules          the two gold rules beside MARKETING, gold gradient

Writes:
  docs/brand/makana-logo.svg                   the master: full lockup, navy lettering
  apps/dashboard/public/brand/makana-logo.svg            same (light backgrounds)
  apps/dashboard/public/brand/makana-logo-reversed.svg   white lettering (dark backgrounds and photos)
  apps/dashboard/public/brand/makana-mark.svg            the crown, hibiscus and wave only
  apps/dashboard/public/brand/makana-mark-square.svg     the mark centred in a square (app icons, avatars)
  apps/dashboard/public/brand/makana-wordmark-white.svg  MAKANA MARKETING in white with the gold rules (dark headers)
  apps/dashboard/public/favicon.svg                      the mark, square, for browsers that take SVG favicons
and copies the brand SVGs into apps/website/brand and the favicon into apps/website.

The PNG files from scripts/make-logo-assets.py stay as they are: the dashboard and the mockup still use them (the
dashboard matches the mockup), and favicon.png / apple-touch-icon.png remain for browsers and iOS.

The crop boxes, POLY and TEXT_TOP are in source-image pixels and match scripts/make-logo-assets.py; re-measure them if
the designer sends a new source. Tracing is done at SCALE times the source size so curves come out smooth.

Run it with Pillow, NumPy and potracer (pure-Python potrace), which the project doesn't otherwise need (from the
repository root):
  python3 -m venv /tmp/logo-venv && /tmp/logo-venv/bin/pip install pillow numpy potracer
  /tmp/logo-venv/bin/python scripts/make-logo-svg.py
"""
import math
import shutil
from pathlib import Path

import numpy as np
import potrace
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'docs/brand/makana-logo-source.png'
PUBLIC = ROOT / 'apps/dashboard/public'
COPIES = [ROOT / 'apps/website/brand']   # the public website uses the SVGs; the dashboard and mockup still use the PNGs

FULL_BOX = (222, 128, 1325, 887)   # crown + lettering, with ~10px of margin (as in make-logo-assets.py)
MARK_BOX = (349, 134, 1189, 672)   # crown, hibiscus and wave only
WORD_BOX = (222, 672, 1325, 887)   # MAKANA MARKETING and the rules only
POLY = [(768, 386), (650, 587), (710, 612), (768, 629), (828, 622), (893, 603)]  # inside the inner gold triangle
TEXT_TOP = 672                     # below this row: lettering (navy) and the two gold rules
SMALL_TOP = 820                    # below this row: MARKETING
CURVED_X = [(598, 650), (1048, 1109)]  # the R and G of MARKETING, the only small letters with curves
SCALE = 3
NAVY = '#08142a'

img = np.asarray(Image.open(SRC).convert('RGB')).astype(float)
R, G, B = img[..., 0], img[..., 1], img[..., 2]
H, W = R.shape
rows = np.arange(H)[:, None].repeat(W, 1)
cols = np.arange(W)[None, :].repeat(H, 0)

poly_img = Image.new('L', (W, H), 0)
ImageDraw.Draw(poly_img).polygon(POLY, fill=255)
in_poly = np.asarray(poly_img) > 0

# Coverage maps (0..1): how much of each pixel is that layer, judged against the white background.
warm = (R - B) > 40                                        # gold hues
cool = (B - R) > 40                                        # teal and blue
# Bright gold has a lot of blue left (#fecb4d), so gold is judged by how far blue has dropped, saturating early.
gold_cov = np.where(warm, np.clip((255 - B) / 170, 0, 1), 0)
teal_cov = np.where(cool & (rows < TEXT_TOP), np.clip((255 - R) / 250, 0, 1), 0)
navy_cov = np.where(~warm & (rows >= TEXT_TOP), np.clip((255 - img.max(axis=2)) / 215, 0, 1), 0)
white_cov = np.where(in_poly & ~warm & ~cool, np.clip((img.min(axis=2) - 120) / 130, 0, 1), 0)

crown_cov = np.where(rows < TEXT_TOP, gold_cov, 0)
crown_cov = np.maximum(crown_cov, in_poly.astype(float))   # fill the hibiscus area: the white flower sits on top
rules_cov = np.where(rows >= TEXT_TOP, gold_cov, 0)
curved = np.zeros((H, W), bool)
for x0, x1 in CURVED_X:
    curved[:, x0:x1] = True


def _mask(cov: np.ndarray, threshold: float, blur: float) -> np.ndarray:
    big = Image.fromarray((cov * 255).astype(np.uint8)).resize((W * SCALE, H * SCALE), Image.LANCZOS)
    if blur:
        big = big.filter(ImageFilter.GaussianBlur(blur * SCALE))
    return np.asarray(big) >= threshold * 255


def _polygons(mask: np.ndarray) -> list[np.ndarray]:
    """potrace's optimal polygons (alphamax 0: corners only), in source pixels. potracer traces False pixels."""
    out = []
    for c in potrace.Bitmap(~mask).trace(turdsize=8 * SCALE * SCALE, alphamax=0, opticurve=False):
        pts = [(s.c.x, s.c.y) for s in c.segments]
        out.append(np.array(pts) / SCALE)
    return out


def _dp(pts: np.ndarray, tol: float) -> list[int]:
    """Douglas-Peucker on an open polyline: indices of the points kept."""
    keep = [0, len(pts) - 1]
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        if b - a < 2:
            continue
        p, q = pts[a], pts[b]
        d = q - p
        n = math.hypot(*d) or 1e-9
        seg = pts[a + 1:b]
        dist = np.abs(d[0] * (seg[:, 1] - p[1]) - d[1] * (seg[:, 0] - p[0])) / n
        i = int(dist.argmax())
        if dist[i] > tol:
            k = a + 1 + i
            keep.append(k)
            stack += [(a, k), (k, b)]
    return sorted(set(keep))


def _fit_line(pts: np.ndarray, snap_deg=2.0):
    """Least-squares line through points: (centroid, unit direction). Lines within `snap_deg` of horizontal or
    vertical are made exactly horizontal or vertical (the source's verticals lean a fraction of a degree)."""
    c = pts.mean(axis=0)
    _, _, vt = np.linalg.svd(pts - c)
    d = vt[0]
    ang = math.degrees(math.atan2(d[1], d[0])) % 180
    for axis in (0, 90, 180):
        if abs(ang - axis) < snap_deg:
            r = math.radians(axis)
            d = np.array([math.cos(r), math.sin(r)])
    return c, d


def _intersect(l1, l2):
    (p, d), (q, e) = l1, l2
    den = d[0] * e[1] - d[1] * e[0]
    if abs(den) < 1e-6:
        return None
    s = ((q[0] - p[0]) * e[1] - (q[1] - p[1]) * e[0]) / den
    return p + s * d


def _clean(poly: np.ndarray, tol: float, long_edge: float, corner_deg: float, collapse: float) -> str:
    """One closed outline as an SVG subpath: Douglas-Peucker keeps the key points; long edges become exact
    least-squares lines that meet in sharp corners; runs of short edges become smooth Catmull-Rom curves."""
    n = len(poly)
    far = int(np.hypot(*(poly - poly[0]).T).argmax())
    ring = np.vstack([poly[far:], poly[:far], poly[far:far + 1]])           # start at a far point, closed
    k = int(np.hypot(*(ring - ring[0]).T).argmax())                        # split the ring in two open halves
    idx = sorted(set(_dp(ring[:k + 1], tol)) | {k + i for i in _dp(ring[k:], tol)})[:-1]
    if len(idx) < 3:
        return ''
    V = [ring[i] for i in idx]
    m = len(V)
    seglen = [math.hypot(*(V[(i + 1) % m] - V[i])) for i in range(m)]
    def turn(i):
        a, b, c = V[i - 1], V[i], V[(i + 1) % m]
        u, v = b - a, c - b
        cosang = np.dot(u, v) / ((np.linalg.norm(u) * np.linalg.norm(v)) or 1e-9)
        return math.degrees(math.acos(max(-1, min(1, cosang))))
    corner = [turn(i) > corner_deg or (seglen[i - 1] > long_edge and seglen[i] > long_edge) for i in range(m)]
    # refine long edges by fitting a line to all the dense points between their two key points
    lines = {}
    for i in range(m):
        if seglen[i] > long_edge:
            a, b = idx[i], (idx[(i + 1) % m] if i + 1 < m else len(ring) - 1)
            pts = ring[a:b + 1]
            if len(pts) >= 2:
                lines[i] = _fit_line(pts)
    P = list(V)
    for i in range(m):
        if corner[i] and (i - 1) % m in lines and i in lines:
            x = _intersect(lines[(i - 1) % m], lines[i])
            if x is not None and np.linalg.norm(x - V[i]) < 4 * tol + 2:
                P[i] = x
    # A run of tiny edges between two long straight edges is a blunted or stepped corner in the source (a tip, the
    # foot of a letter): collapse it into the point where the two long edges meet.
    for i in range(m):
        if i not in lines:
            continue
        run, j, total = [], (i + 1) % m, 0.0
        while j not in lines and j != i and len(run) < 6:
            run.append(j)
            total += seglen[j]
            j = (j + 1) % m
        if not run or j == i or total > collapse:
            continue
        x = _intersect(lines[i], lines[j])
        mid = sum((V[k] for k in run), np.zeros(2)) / len(run)
        if x is not None and np.linalg.norm(x - mid) < 3 * collapse:
            for k in run + [j]:
                P[k] = x
                corner[k] = True
            corner[(i + 1) % m] = True
    f = lambda p: f'{p[0]:.1f} {p[1]:.1f}'
    out = [f'M{f(P[0])}']
    for i in range(m):
        j = (i + 1) % m
        if np.allclose(P[i], P[j]):
            continue
        if corner[i] and corner[j]:
            out.append(f'L{f(P[j])}')
            continue
        p0 = P[i] if corner[i] else P[i - 1]
        p3 = P[j] if corner[j] else P[(j + 1) % m]
        c1 = P[i] + (P[j] - p0) / 6
        c2 = P[j] - (p3 - P[i]) / 6
        out.append(f'C{f(c1)} {f(c2)} {f(P[j])}')
    out.append('Z')
    return ''.join(out)


def trace(cov: np.ndarray, threshold=0.5, blur=1.0, tol=0.8, long_edge=18, corner_deg=38, collapse=12) -> str:
    """Traces a coverage map into a clean SVG path in source-pixel coordinates. `blur` (source pixels) smooths the
    wobble the source's soft, noisy edges put in the outline; `tol` is how far (source pixels) the simplified outline
    may stray from the traced one; edges longer than `long_edge` are straight lines, turns sharper than `corner_deg`
    are corners, everything else is drawn as smooth curves, and runs of tiny edges shorter than `collapse` between
    two straight edges become one sharp corner."""
    return ''.join(_clean(p, tol, long_edge, corner_deg, collapse) for p in _polygons(_mask(cov, threshold, blur)))


def trace_curves(cov: np.ndarray, threshold=0.5, blur=1.0, alphamax=1.1, tolerance=0.4) -> str:
    """potrace's own curve fitting, for small round letters (the R and G of MARKETING), where the line-and-corner
    cleanup above would turn curves into facets."""
    curves = potrace.Bitmap(~_mask(cov, threshold, blur)).trace(turdsize=8 * SCALE * SCALE, alphamax=alphamax, opticurve=True, opttolerance=tolerance)
    f = lambda p: f'{p.x / SCALE:.1f} {p.y / SCALE:.1f}'
    out = []
    for c in curves:
        out.append(f'M{f(c.start_point)}')
        for s in c.segments:
            out.append(f'L{f(s.c)}L{f(s.end_point)}' if s.is_corner else f'C{f(s.c1)} {f(s.c2)} {f(s.end_point)}')
        out.append('Z')
    return ''.join(out)


def hexc(c) -> str:
    return '#%02x%02x%02x' % tuple(int(round(v)) for v in c)


def interior(cov: np.ndarray, r=3) -> np.ndarray:
    """Pixels well inside the layer (r pixels from any edge), so edge blending doesn't skew sampled colours."""
    m = cov >= 0.99
    out = m.copy()
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            out &= np.roll(np.roll(m, dy, 0), dx, 1)
    return out


def gradient(cov: np.ndarray, angle_deg: float, box, stops=12):
    """Average colour of the layer in bands across `box` along `angle_deg`: [(offset 0..1, '#rrggbb')]."""
    x0, y0, x1, y1 = box
    a = math.radians(angle_deg)
    dx, dy = math.cos(a), math.sin(a)
    sel = interior(cov)
    proj = cols * dx + rows * dy
    corners = [x0 * dx + y0 * dy, x1 * dx + y0 * dy, x0 * dx + y1 * dy, x1 * dx + y1 * dy]
    lo, hi = min(corners), max(corners)
    t = (proj - lo) / (hi - lo)
    res, err = [], 0.0
    for i in range(stops):
        band = sel & (t >= i / stops) & (t < (i + 1) / stops)
        if band.sum() < 20:
            continue
        px = img[band]
        mean = px.mean(axis=0)
        err += ((px - mean) ** 2).sum()
        res.append(((i + 0.5) / stops, hexc(mean)))
    return res, err, (lo, hi, dx, dy)


def best_gradient(cov, box, angles):
    """The angle whose bands explain the colour best (least spread within bands)."""
    return min((gradient(cov, a, box, 18) + (a,) for a in angles), key=lambda r: r[1])


def grad_def(gid: str, stops, geo) -> str:
    lo, hi, dx, dy = geo
    # gradientUnits=userSpaceOnUse: a line through the projection range, in source-pixel coordinates
    p1 = (lo * dx, lo * dy)
    p2 = (hi * dx, hi * dy)
    s = ''.join(f'<stop offset="{o:.3f}" stop-color="{c}"/>' for o, c in stops)
    return (f'<linearGradient id="{gid}" gradientUnits="userSpaceOnUse" x1="{p1[0]:.1f}" y1="{p1[1]:.1f}" '
            f'x2="{p2[0]:.1f}" y2="{p2[1]:.1f}">{s}</linearGradient>')


print('tracing…')
paths = {
    'crown': trace(crown_cov, blur=1.5, tol=1.0),
    'hibiscus': trace(white_cov, blur=0.6, tol=0.5, long_edge=40, corner_deg=55),
    'wave': trace(teal_cov, blur=1.2, tol=0.6, long_edge=400),
    # MAKANA (120px tall) and MARKETING (41px tall) need different settings; in MARKETING the R and G have curves
    'letters': trace(np.where(rows < SMALL_TOP, navy_cov, 0), blur=0.8, tol=0.7, long_edge=14)
               + trace(np.where((rows >= SMALL_TOP) & ~curved, navy_cov, 0), blur=0.5, tol=0.35, long_edge=4, corner_deg=30, collapse=2.5)
               + trace_curves(np.where((rows >= SMALL_TOP) & curved, navy_cov, 0), blur=1.1),
    'rules': trace(rules_cov, blur=0.8, tol=0.6, long_edge=10),
}

crown_box = (353, 139, 1185, 640)
gold_stops, _, gold_geo, gold_angle = best_gradient(np.where(rows < TEXT_TOP, gold_cov, 0), crown_box, range(0, 180, 10))
wave_stops, _, wave_geo = gradient(teal_cov, 0, (430, 590, 1105, 670), 10)
rule_stops, _, rule_geo = gradient(rules_cov, 0, (235, 845, 1300, 870), 10)
print(f'gold gradient angle {gold_angle}°, {len(gold_stops)} stops')

DEFS = (grad_def('mk-gold', gold_stops, gold_geo) + grad_def('mk-wave', wave_stops, wave_geo)
        + grad_def('mk-rule', rule_stops, rule_geo))


def svg(box, layers, title, square=False) -> str:
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    if square:
        side = max(w, h) * 1.08
        x0, y0 = x0 - (side - w) / 2, y0 - (side - h) / 2
        w = h = side
    body = ''.join(f'<path fill="{fill}" fill-rule="evenodd" d="{paths[name]}"/>' for name, fill in layers)
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x0:.0f} {y0:.0f} {w:.0f} {h:.0f}" '
            f'role="img" aria-label="{title}"><title>{title}</title><defs>{DEFS}</defs>{body}</svg>\n')


mark_layers = [('crown', 'url(#mk-gold)'), ('hibiscus', '#ffffff'), ('wave', 'url(#mk-wave)')]
files = {
    'makana-logo.svg': svg(FULL_BOX, mark_layers + [('letters', NAVY), ('rules', 'url(#mk-rule)')], 'Makana Marketing'),
    'makana-logo-reversed.svg': svg(FULL_BOX, mark_layers + [('letters', '#ffffff'), ('rules', 'url(#mk-rule)')], 'Makana Marketing'),
    'makana-mark.svg': svg(MARK_BOX, mark_layers, 'Makana'),
    'makana-wordmark-white.svg': svg(WORD_BOX, [('letters', '#ffffff'), ('rules', 'url(#mk-rule)')], 'Makana'),
    'makana-mark-square.svg': svg(MARK_BOX, mark_layers, 'Makana', square=True),
}
brand = PUBLIC / 'brand'
for name, text in files.items():
    (brand / name).write_text(text)
    for d in COPIES:
        shutil.copy(brand / name, d / name)
    print(f'{name}: {len(text) / 1024:.0f} KB')
(ROOT / 'docs/brand/makana-logo.svg').write_text(files['makana-logo.svg'])
(PUBLIC / 'favicon.svg').write_text(files['makana-mark-square.svg'])
(ROOT / 'apps/website/favicon.svg').write_text(files['makana-mark-square.svg'])
