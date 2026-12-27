"""Draws the numbers along the edges of the cutting mat, and the letter on the browser tab, as shapes, so they need no font. Run
once with fonttools installed:

python3 scripts/make-mat.py

One unit is a tenth of a centimetre on the mat. src/app/globals.css stretches the pictures to whatever a centimetre is there,
and uses them as masks, so the numbers take the colour the mat is printed in.
"""
import re

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

LONG, EDGE, TALL = 120, 7, 2.9  # centimetres, margin, height of a figure
font = TTFont("src/app/fonts/drawing.woff2"); glyphs, names = font.getGlyphSet(), font.getBestCmap(); k = TALL / font["OS/2"].sCapHeight

defs, wide = [], {}
for d in "0123456789":
    g = glyphs[names[ord(d)]]; pen = SVGPathPen(glyphs, ntos=lambda v: f"{v:.2f}".rstrip("0").rstrip("."))
    g.draw(TransformPen(pen, (k, 0, 0, -k, 0, 0))); wide[d] = g.width * k
    defs.append(f'<path id="d{d}" d="{pen.getCommands()}"/>')

def number(n, x, y):
    s = str(n); at = x - sum(wide[c] for c in s) / 2; out = []
    for c in s: out.append(f'<use href="#d{c}" x="{at:.2f}" y="{y:.2f}"/>'); at += wide[c]
    return "".join(out)

def save(name, w, h, body):
    open(f"public/img/{name}.svg", "w").write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" preserveAspectRatio="none"><defs>{"".join(defs)}</defs>{body}</svg>\n')

base = EDGE / 2 + TALL / 2
save("mat-across", LONG * 10, EDGE, "".join(number(n, n * 10, base) for n in range(1, LONG)))
save("mat-down", EDGE, LONG * 10, "".join(number(n, EDGE / 2, n * 10 + TALL / 2) for n in range(1, LONG)))
save("mat-ruler", LONG * 10 + 10, EDGE, "".join(number(n, n * 10 + 10, base) for n in range(LONG)))  # with its nought, for mats as wide as the window

# The tab icon: the first letter of the site's name, in the site's own face, on a piece of mat.
name = re.search(r'name: "(\w)', open("src/config.ts").read()).group(1); face = TTFont("src/app/fonts/national-park.woff2")
glyphs = face.getGlyphSet(location={"wght": 800}); g = glyphs[face.getBestCmap()[ord(name)]]
box = BoundsPen(glyphs); g.draw(box); x0, y0, x1, y1 = box.bounds; k = 19 / (y1 - y0)
pen = SVGPathPen(glyphs, ntos=lambda v: f"{v:.2f}".rstrip("0").rstrip(".")); g.draw(TransformPen(pen, (k, 0, 0, -k, 16 - k * (x0 + x1) / 2, 16 + k * (y0 + y1) / 2)))
open("src/app/icon.svg", "w").write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#0f5c47"/><path d="{pen.getCommands()}" fill="#fff"/></svg>\n')
