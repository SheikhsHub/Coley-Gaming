"""All Here final brand: vector masters, raster icons and the TS geometry module.

Geometry is the approved mark (1024 grid): table 400 at (312,312), corner 66, inset rim
(inset 20, width 10) in the background colour; four head-and-shoulder seats in a
clockwise pinwheel; each shoulder sits on the table's straight edge and ends where it ends.
"""
import io, json, math, sys
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
import uharfbuzz as hb

FRAUNCES_VF, OUT = sys.argv[1], sys.argv[2]

G, C = 1024, 512
T, TX, TR = 400, 312, 66
RIM_IN, RIM_W = 20, 10
GAP, SW, SH, HG, HEAD = 18, 164, 56, 14, 54
FLAT_END = TX + T - TR                      # 646
OFF = FLAT_END - SW / 2 - C                 # 52
TILE_R = 230
INK, PINK = '#25242A', '#E8478B'

# Clockwise from the top: arrival order for the roll call. Pink arrives last.
ROT = [0, 90, 180, 270]
LIGHT = dict(bg='#F9D873', table='#25242A', seats=['#25242A', '#FFFFFF', '#A19DA5', '#E8478B'])
DARK = dict(bg='#4A1240', table='#F9D873', seats=['#F9D873', '#FFFFFF', '#B9B3BD', '#E8478B'])

def f(v):
    return ('%.2f' % v).rstrip('0').rstrip('.')

y0 = TX - GAP
cx = C + OFF
x = cx - SW / 2
SHOULDER_D = f'M{f(x)} {f(y0)}A{SH} {SH} 0 0 1 {f(x+SH)} {f(y0-SH)}H{f(x+SW-SH)}A{SH} {SH} 0 0 1 {f(x+SW)} {f(y0)}Z'
HEAD_C = (cx, y0 - SH - HG - HEAD)
ins = RIM_IN + RIM_W / 2
RIM = dict(x=TX + ins, size=T - 2 * ins, r=TR - ins)

def mark_svg(p, tile='round', standalone=True):
    parts = []
    if tile == 'round':
        parts.append(f'<rect width="{G}" height="{G}" rx="{TILE_R}" fill="{p["bg"]}"/>')
    elif tile == 'square':
        parts.append(f'<rect width="{G}" height="{G}" fill="{p["bg"]}"/>')
    parts.append(f'<rect x="{TX}" y="{TX}" width="{T}" height="{T}" rx="{TR}" fill="{p["table"]}"/>')
    parts.append(f'<rect x="{f(RIM["x"])}" y="{f(RIM["x"])}" width="{f(RIM["size"])}" height="{f(RIM["size"])}" rx="{f(RIM["r"])}" fill="none" stroke="{p["bg"]}" stroke-width="{RIM_W}"/>')
    for a, col in zip(ROT, p['seats']):
        tr = f' transform="rotate({a} {C} {C})"' if a else ''
        parts.append(f'<g fill="{col}"{tr}><path d="{SHOULDER_D}"/><circle cx="{f(HEAD_C[0])}" cy="{f(HEAD_C[1])}" r="{HEAD}"/></g>')
    body = ''.join(parts)
    if not standalone:
        return body
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {G} {G}" role="img" aria-label="All Here">{body}</svg>\n'

# ---------- Wordmark: Fraunces, wght 640, SOFT 100, WONK 1, opsz 144 ----------
vf = TTFont(FRAUNCES_VF)
AX = {'opsz': 144, 'wght': 640, 'SOFT': 100, 'WONK': 1}
inst = instancer.instantiateVariableFont(vf, {k: v for k, v in AX.items() if k in [a.axisTag for a in vf['fvar'].axes]})
buf = io.BytesIO(); inst.save(buf); data = buf.getvalue()
upem = inst['head'].unitsPerEm
face = hb.Face(data); font = hb.Font(face)
b = hb.Buffer(); b.add_str('All Here'); b.guess_segment_properties()
hb.shape(font, b, {'kern': True, 'liga': True})
gs = inst.getGlyphSet(); order = inst.getGlyphOrder()

FS = 0.46 * G                 # font size in lockup units
k = FS / upem
pen = SVGPathPen(gs, ntos=lambda v: f(v))
penx = 0; xs, ys = [], []
from fontTools.pens.boundsPen import BoundsPen
for info, pos in zip(b.glyph_infos, b.glyph_positions):
    name = order[info.codepoint]
    bp = BoundsPen(gs); gs[name].draw(bp)
    if bp.bounds:
        x0, y0b, x1, y1 = bp.bounds
        xs += [penx + pos.x_offset + x0, penx + pos.x_offset + x1]; ys += [y0b, y1]
    gs[name].draw(TransformPen(pen, (k, 0, 0, -k, (penx + pos.x_offset) * k, 0)))
    penx += pos.x_advance
ink_l, ink_r, ink_b, ink_t = min(xs) * k, max(xs) * k, min(ys) * k, max(ys) * k  # y up, font units scaled
raw_d = pen.getCommands()

def word_layout(origin_x, center_y):
    """Place the outlined name so its ink box starts at origin_x and is centred on center_y."""
    tx = origin_x - ink_l
    ty = center_y + (ink_t + ink_b) / 2          # baseline y in SVG (y down)
    dot_d = 0.17 * FS
    dot_cx = origin_x + (ink_r - ink_l) + 0.05 * FS + dot_d / 2
    dot_cy = ty - dot_d / 2 - max(0, ink_b)      # dot sits on the baseline
    right = dot_cx + dot_d / 2
    return tx, ty, (dot_cx, dot_cy, dot_d / 2), right

LOCK_GAP = 0.26 * G
tx, ty, dot, lock_w = word_layout(G + LOCK_GAP, C)
word_h = ink_t - ink_b

# Transform the path into lockup coordinates once, so the component needs no transform.
from fontTools.svgLib.path import parse_path
from fontTools.pens.recordingPen import RecordingPen
rec = RecordingPen(); parse_path(raw_d, rec)
pen2 = SVGPathPen(None, ntos=lambda v: f(v))
rec.replay(TransformPen(pen2, (1, 0, 0, 1, tx, ty)))
WORD_D = pen2.getCommands()

def lockup_svg(p, ink):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {f(lock_w)} {G}" role="img" aria-label="All Here">'
            + mark_svg(p, 'round', False)
            + f'<path d="{WORD_D}" fill="{ink}"/><circle cx="{f(dot[0])}" cy="{f(dot[1])}" r="{f(dot[2])}" fill="{PINK}"/></svg>\n')

def wordmark_svg(ink):
    x0 = G + LOCK_GAP; top = C - word_h / 2 - 2; w = lock_w - x0
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{f(x0)} {f(top)} {f(w)} {f(word_h + 4)}" role="img" aria-label="All Here">'
            f'<path d="{WORD_D}" fill="{ink}"/><circle cx="{f(dot[0])}" cy="{f(dot[1])}" r="{f(dot[2])}" fill="{PINK}"/></svg>\n')

import os
os.makedirs(OUT, exist_ok=True)
w = lambda n, s: open(os.path.join(OUT, n), 'w').write(s)
w('all-here-mark-light.svg', mark_svg(LIGHT, 'round'))
w('all-here-mark-dark.svg', mark_svg(DARK, 'round'))
w('all-here-app-icon-light.svg', mark_svg(LIGHT, 'square'))
w('all-here-app-icon-dark.svg', mark_svg(DARK, 'square'))
w('all-here-lockup-light.svg', lockup_svg(LIGHT, INK))
w('all-here-lockup-dark.svg', lockup_svg(DARK, '#FAF8F4'))
w('all-here-wordmark-ink.svg', wordmark_svg(INK))
w('all-here-wordmark-cream.svg', wordmark_svg('#FAF8F4'))
# Favicon: light mark, dark mark when the browser is in dark mode.
fav = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {G} {G}">'
       '<style>.d{display:none}@media (prefers-color-scheme:dark){.l{display:none}.d{display:inline}}</style>'
       f'<g class="l">{mark_svg(LIGHT, "round", False)}</g><g class="d">{mark_svg(DARK, "round", False)}</g></svg>\n')
w('favicon.svg', fav)

json.dump(dict(G=G, C=C, TX=TX, T=T, TR=TR, RIM=RIM, RIM_W=RIM_W, TILE_R=TILE_R, SHOULDER_D=SHOULDER_D,
               HEAD=dict(cx=HEAD_C[0], cy=HEAD_C[1], r=HEAD), ROT=ROT, LIGHT=LIGHT, DARK=DARK,
               WORD_D=WORD_D, DOT=dict(cx=dot[0], cy=dot[1], r=dot[2]), LOCKUP_WIDTH=lock_w, upem=upem),
          open(os.path.join(OUT, 'geometry.json'), 'w'))
print('lockup width', f(lock_w), 'word ink h', f(word_h), 'upem', upem, 'path chars', len(WORD_D))
