"""
Cuts the Makana logo files out of the designer's PNG (docs/brand/makana-logo-source.png: 1536x1024, the crown
logo on a white background, no transparency).

Writes, into apps/dashboard/public (and copies the three brand files into mockup/assets/brand):
  brand/makana-logo.png           full lockup (crown + MAKANA MARKETING), transparent, navy lettering: light backgrounds
  brand/makana-logo-reversed.png  the same with white lettering: dark backgrounds and photos (the sign-in page)
  brand/makana-mark.png           the crown alone (with the hibiscus and wave), transparent: the sidebar and small tiles
  brand/makana-wordmark-white.png MAKANA MARKETING in white with the gold rules, transparent: the open sidebar, next to
                                  the crown. Cropped from docs/brand/makana-wordmark-white-source.png (the designer's
                                  transparent 1536x214 file), not cut from the main logo
  favicon.png                     64x64 crown, transparent
  apple-touch-icon.png            180x180 crown on white

How it works: near-white pixels become transparent, with their anti-aliased edges un-mixed from white so the shapes
stay crisp on dark backgrounds. The white hibiscus is the one white area that must stay, so the near-white pixels
inside the inner gold triangle (POLY) are kept opaque. The crop boxes, POLY and the lettering line (TEXT_TOP) are
in source-image pixels; if the designer sends a new source with a different layout, re-measure them.

Run it with Pillow and NumPy, which the project doesn't otherwise need (from the repository root):
  python3 -m venv /tmp/logo-venv && /tmp/logo-venv/bin/pip install pillow numpy
  /tmp/logo-venv/bin/python scripts/make-logo-assets.py
"""
import shutil
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'docs/brand/makana-logo-source.png'
WORDMARK_SRC = ROOT / 'docs/brand/makana-wordmark-white-source.png'
PUBLIC = ROOT / 'apps/dashboard/public'
MOCKUP = ROOT / 'mockup/assets/brand'

FULL_BOX = (222, 128, 1325, 887)   # crown + lettering, with ~10px of margin
MARK_BOX = (349, 134, 1189, 672)   # crown, hibiscus and wave only
POLY = [(768, 386), (650, 587), (710, 612), (768, 629), (828, 622), (893, 603)]  # inside the inner gold triangle
TEXT_TOP = 672                     # everything below this row is lettering (navy) or the two gold rules

im = np.array(Image.open(SRC).convert('RGB')).astype(np.float64)
H, W, _ = im.shape
mn = im.min(axis=2)
near = mn >= 200

# the hibiscus: supersample the triangle so the cut along its base is smooth
S = 4
tri = Image.new('L', (W * S, H * S), 0)
ImageDraw.Draw(tri).polygon([(x * S, y * S) for x, y in POLY], fill=255)
keep = np.array(tri.resize((W, H), Image.LANCZOS)).astype(np.float64) / 255

bg = near & (keep < 0.5)
band = np.array(Image.fromarray((bg * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5))) > 0
alpha = np.ones((H, W))
c2a = np.clip((246 - mn) / 246.0, 0, 1)  # the source "white" is 247-255, so all of it counts as background
alpha[band] = c2a[band]
rgb = im.copy()
unmixed = (im - 255 * (1 - alpha[..., None])) / np.maximum(alpha[..., None], 1e-6)
rgb[band] = np.clip(unmixed[band], 0, 255)
flower = near & (keep > 0)
alpha[flower] = np.maximum(c2a[flower], keep[flower])
rgb[flower] = 255


def save(colors, box, path, width):
    img = Image.fromarray(np.dstack([colors, alpha * 255]).astype(np.uint8), 'RGBA').crop(box)
    img = img.resize((width, round(img.height * width / img.width)), Image.LANCZOS)
    img.save(path, optimize=True)
    return img


def square(img, size, pad, fill):
    out = Image.new('RGBA', (size, size), fill)
    w = size - 2 * pad
    h = round(img.height * w / img.width)
    out.alpha_composite(img.resize((w, h), Image.LANCZOS), (pad, (size - h) // 2))
    return out


(PUBLIC / 'brand').mkdir(parents=True, exist_ok=True)
save(rgb, FULL_BOX, PUBLIC / 'brand/makana-logo.png', 800)
reversed_ = rgb.copy()
lettering = (np.arange(H)[:, None] >= TEXT_TOP) & ((rgb[..., 0] - rgb[..., 2]) < 40)  # navy, not the gold rules
reversed_[lettering] = 255
save(reversed_, FULL_BOX, PUBLIC / 'brand/makana-logo-reversed.png', 800)
mark = save(rgb, MARK_BOX, PUBLIC / 'brand/makana-mark.png', 256)
square(mark, 64, 1, (0, 0, 0, 0)).save(PUBLIC / 'favicon.png', optimize=True)
square(mark, 180, 18, (255, 255, 255, 255)).convert('RGB').save(PUBLIC / 'apple-touch-icon.png', optimize=True)

# the white wordmark is already transparent: trim it to its letters (plus 2px) and scale it to 3x its 160px slot
wm = Image.open(WORDMARK_SRC).convert('RGBA')
x0, y0, x1, y1 = Image.fromarray((np.array(wm)[..., 3] > 8).astype(np.uint8) * 255).getbbox()
wm = wm.crop((x0 - 2, y0 - 2, x1 + 2, y1 + 2))
wm.resize((480, round(wm.height * 480 / wm.width)), Image.LANCZOS).save(PUBLIC / 'brand/makana-wordmark-white.png', optimize=True)

MOCKUP.mkdir(parents=True, exist_ok=True)
for name in ('makana-logo.png', 'makana-logo-reversed.png', 'makana-mark.png', 'makana-wordmark-white.png'):
    shutil.copy(PUBLIC / 'brand' / name, MOCKUP / name)
print('wrote', PUBLIC / 'brand', 'and', MOCKUP)
