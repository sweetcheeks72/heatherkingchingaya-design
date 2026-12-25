"""Writes the opening heading's letters into index.html as outlines: python3 scripts/build_cutout_letters.py

The name is set in Radlush, 1800 units wide on the baseline y=164, and cut through a paper strip 158 units high. app.js
uses the same outlines while the spare photo around the letters disappears.
"""
from pathlib import Path
import re
import uharfbuzz as hb
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[1]
FONT = ROOT / 'assets/fonts/radlush-bold.ttf'
NAME, SIZE, SPACING, WIDTH, BASE = 'KING CHINGAYA DESIGN', 187, -4, 1800, 164

font = TTFont(FONT); glyphs, order, scale = font.getGlyphSet(), font.getGlyphOrder(), SIZE / font['head'].unitsPerEm
buffer = hb.Buffer(); buffer.add_str(NAME); buffer.guess_segment_properties()
hb.shape(hb.Font(hb.Face(FONT.read_bytes())), buffer)
advances = [p.x_advance * scale + SPACING for p in buffer.glyph_positions]
stretch = WIDTH / sum(advances)

outlines, x = [], 0.0
for info, position, advance in zip(buffer.glyph_infos, buffer.glyph_positions, advances):
    pen = SVGPathPen(glyphs, ntos=lambda v: f'{v:.1f}'.rstrip('0').rstrip('.'))
    glyphs[order[info.codepoint]].draw(TransformPen(pen, (scale * stretch, 0, 0, -scale, (x + position.x_offset * scale) * stretch, BASE)))
    if pen.getCommands(): outlines.append(pen.getCommands())
    x += advance

many = range(len(outlines))
svg = ('<svg class="kc-photo-cutout" viewBox="0 0 1800 185" aria-hidden="true" focusable="false"><defs>'
       + ''.join(f'<path id="kc-cut-{i}" d="{d}"/>' for i, d in enumerate(outlines))
       + '<mask id="kc-letter-cutout"><rect width="1800" height="185" fill="white"/><g class="kc-letters" fill="black">'
       + ''.join(f'<use href="#kc-cut-{i}"/>' for i in many)
       + '</g></mask></defs><rect width="1800" height="158" fill="var(--paper)" mask="url(#kc-letter-cutout)"/></svg>')
page = ROOT / 'index.html'; text = page.read_text(encoding='utf-8')
new, count = re.subn(r'<svg class="kc-photo-cutout".*?</svg>', lambda _: svg, text, flags=re.S)
assert count == 1, 'The heading was not found.'
page.write_text(new, encoding='utf-8'); print(len(outlines), 'letters,', len(svg) // 1024, 'KB')
