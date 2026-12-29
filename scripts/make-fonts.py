"""
Cuts a typeface into what every page needs and what only a few names need, once, with fonttools and brotli installed:

    python3 scripts/make-fonts.py <the whole typeface>.woff2 <name> <lightest>:<heaviest>

It writes `<name>.woff2` with the letters of English and Western Europe, and `<name>-more.woff2` with everything else the typeface has. A
browser fetches the second only when a letter from it is on the page. Nobody waits for the weights we never use.
"""
import sys
from io import BytesIO
from pathlib import Path

from fontTools.subset import Options, Subsetter
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

source, name, weights = sys.argv[1:]
light, heavy = (int(w) for w in weights.split(":"))
out = Path(__file__).parent.parent / "src/app/fonts"
whole = TTFont(source)
if "fvar" in whole:
    whole = instantiateVariableFont(whole, {"wght": light if light == heavy else (light, heavy)})
kept = BytesIO()
whole.flavor = None
whole.save(kept)
# Latin-1, the quotes, dashes and signs the pages use, and the ones people type.
CORE = {*range(0x20, 0x7F), *range(0xA0, 0x100), *range(0x2010, 0x2023), 0x2026, 0x2030, 0x2032, 0x2033, 0x2039, 0x203A, 0x20AC, 0x2122, 0x2212, 0x2248, 0x2260, 0x2264, 0x2265}
every = set(whole.getBestCmap())


def cut(chars, file):
    font = TTFont(BytesIO(kept.getvalue()))
    options = Options(layout_features=["kern", "mark", "mkmk", "ccmp", "locl", "liga", "calt", "tnum", "lnum", "zero"], flavor="woff2", hinting=False, notdef_outline=True)
    tool = Subsetter(options)
    tool.populate(unicodes=chars)
    tool.subset(font)
    font.flavor = "woff2"
    font.save(out / file)
    print(file, (out / file).stat().st_size, "bytes,", len(chars), "characters")


cut(every & CORE, f"{name}.woff2")
rest = sorted(every - CORE)
cut(set(rest), f"{name}-more.woff2")
ranges, start = [], None
for i, c in enumerate(rest):
    start = c if start is None else start
    if i + 1 == len(rest) or rest[i + 1] != c + 1:
        ranges.append(f"U+{start:X}" if start == c else f"U+{start:X}-{c:X}")
        start = None
print("unicode-range:", ", ".join(ranges))
