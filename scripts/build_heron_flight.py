"""Builds the flying heron from the owner's own drawing: python3 scripts/build_heron_flight.py

The heron is cut out of assets/brief/heron-mural-section.jpg in three parts (body, near wing, far wing). Each wing is
turned about its shoulder in thin bands, the tip a little behind the shoulder, and drawn as a sheet of frames.
Outputs (coordinates are pixels of the 1541 x 924 drawing):
  assets/brief/heron-flight.webp  FRAMES frames of CELL, COLS per row; frame 0 is the drawing's own pose
  assets/brief/heron-clear.webp   the drawing at CLEAR without the heron
"""
from pathlib import Path
import sys
import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
DRAWING = ROOT / 'assets/brief/heron-mural-section.jpg'
CELL = (900, 400, 400, 400)      # x, y, width, height of one frame in the drawing
CLEAR = (936, 416, 328, 308)
BEAT, COLS = 40, 7               # frames 1..40 are one slow wingbeat that starts and ends in the rest pose (0)
S = 3                            # working scale
PAPER = (236, 231, 221)          # B, G, R of the section's ground, which the white paper of the drawing takes on (.kc-drawing)

# Traced around the heron, in drawing pixels.
FAR_WING = [(948,481),(957,488),(965,497),(967,481),(973,483),(979,498),(982,491),(990,494),(996,506),(996,497),(1003,503),(1006,504),(1013,508),(1019,514),(1026,521),(1032,530),(1037,540),(1050,540),(1066,541),(1082,544),(1097,551),(1108,560),(1112,566),(1106,574),(1094,579),(1080,586),(1070,594),(1062,598),(1063,592),(1065,586),(1062,579),(1056,571),(1048,565),(1038,560),(1022,558),(1008,554),(992,545),(980,534),(969,518),(958,499)]
NEAR_WING = [(1097,589),(1104,576),(1109,566),(1113,555),(1116,540),(1117,524),(1119,511),(1128,503),(1140,497),(1151,488),(1161,476),(1166,475),(1177,465),(1189,449),(1202,440),(1214,425),(1216,428),(1210,443),(1217,437),(1225,428),(1229,431),(1224,443),(1233,436),(1240,431),(1244,433),(1240,446),(1249,443),(1250,447),(1244,457),(1250,459),(1249,464),(1242,472),(1250,471),(1249,476),(1240,486),(1244,487),(1242,492),(1229,499),(1230,504),(1223,515),(1212,521),(1213,530),(1214,540),(1213,552),(1211,564),(1207,573),(1204,584),(1199,592),(1192,599),(1183,601),(1175,597),(1167,592),(1160,594),(1140,591),(1120,589)]
BODY = [(965,582),(980,577),(1000,573),(1009,567),(1017,563),(1030,561),(1041,564),(1048,571),(1051,581),(1049,589),(1054,595),(1062,598),(1070,594),(1080,586),(1094,579),(1108,573),(1140,580),(1168,592),(1175,600),(1185,608),(1195,611),(1212,611),(1231,610),(1235,614),(1235,630),(1236,640),(1232,652),(1222,657),(1206,660),(1190,662),(1184,662),(1188,674),(1196,677),(1208,677),(1206,681),(1201,682),(1209,687),(1216,690),(1210,692),(1197,688),(1188,685),(1184,679),(1180,668),(1176,658),(1168,661),(1170,668),(1177,680),(1183,691),(1193,692),(1204,692),(1200,696),(1195,697),(1207,707),(1199,706),(1186,699),(1179,691),(1173,680),(1165,667),(1161,660),(1148,661),(1143,653),(1136,653),(1130,646),(1129,633),(1127,629),(1114,627),(1099,623),(1085,622),(1076,621),(1060,619),(1046,614),(1036,607),(1030,598),(1028,590),(1031,584),(1030,581),(1018,581),(1000,582),(980,584),(966,586)]
NECK_GAP = [(1049,572),(1057,579),(1062,587),(1061,592),(1055,593),(1050,590),(1049,586),(1051,580)]
SPLASH = [(1188,684),(1216,676),(1262,684),(1262,702),(1226,704),(1226,724),(1196,722),(1186,704)]


def mask(points, shape, grow=0.0):
    m = np.zeros(shape, np.uint8)
    cv2.fillPoly(m, [np.round(np.array(points, float) * S * 16).astype(np.int32)], 255, cv2.LINE_AA, 4)
    if grow:
        m = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (int(2 * grow * S) + 1,) * 2))
    return cv2.GaussianBlur(m, (0, 0), 0.5 * S).astype(np.float32) / 255


def over(base, layer):
    a = layer[..., 3:]
    base[...] = layer + base * (1 - a)      # premultiplied


class Wing:
    """A point of the wing is root + s*span + t*chord. A flap turns the span about the body: up is `lift`, sideways `side`."""
    def __init__(self, layer, root, tip, chord, side, rest):
        self.layer, self.root = layer, np.array(root, float)
        span = np.array(tip, float) - self.root
        self.length = np.linalg.norm(span); self.span = span / self.length
        self.chord = np.array(chord, float) / np.linalg.norm(chord)
        self.side = np.array(side, float); self.rest = np.radians(rest)
        self.lift = (self.span - np.cos(self.rest) * self.side) / np.sin(self.rest)

    def draw(self, canvas, flap, bend, fold, origin, bands=46):
        """flap: degrees from the rest pose at the shoulder; bend: extra degrees at the tip; fold: length of the span."""
        first, last = -0.22, 1.32
        s = np.linspace(first, last, bands + 1)
        turn = np.radians(flap + bend * np.clip(s, 0, 1) ** 1.4)
        direction = np.sin(self.rest + turn)[:, None] * self.lift + np.cos(self.rest + turn)[:, None] * self.side
        direction *= (1 - (1 - fold) * np.clip(s, 0, 1))[:, None]
        # Skin below the shoulder line belongs to the body and keeps still.
        direction[s < 0] = self.span
        step = (last - first) / bands * self.length
        path = np.zeros((bands + 1, 2)); path[1:] = np.cumsum((direction[1:] + direction[:-1]) / 2 * step, axis=0)
        path -= np.array([np.interp(0, s, path[:, k]) for k in (0, 1)])
        size = canvas.shape[1], canvas.shape[0]
        far = 260.0
        for i in range(bands):
            a, b = s[i] * self.length, s[i + 1] * self.length
            src = np.float32([self.root + a * self.span - far * self.chord, self.root + a * self.span + far * self.chord, self.root + b * self.span - far * self.chord]) * S
            dst = np.float32([self.root + path[i] - far * self.chord, self.root + path[i] + far * self.chord, self.root + path[i + 1] - far * self.chord]) - origin
            dst = np.float32(dst * S)
            along, up = dst[1] - dst[0], dst[2] - dst[0]
            if abs(along[0] * up[1] - along[1] * up[0]) < 300: continue      # seen edge on
            m = cv2.getAffineTransform(src, dst)
            part = cv2.warpAffine(self.layer, m, size, flags=cv2.INTER_LINEAR)
            band = np.zeros(canvas.shape[:2], np.uint8)
            lap = (dst[2] - dst[0]) / max(np.linalg.norm(dst[2] - dst[0]), 1e-6) * 0.7
            quad = np.array([dst[0] - lap, dst[1] - lap, dst[1] + dst[2] - dst[0] + lap, dst[2] + lap])
            cv2.fillPoly(band, [np.round(quad * 16).astype(np.int32)], 255, cv2.LINE_AA, 4)
            part *= (band.astype(np.float32) / 255)[..., None]
            over(canvas, part)


def main():
    drawing = cv2.imread(str(DRAWING))
    big = cv2.resize(drawing, None, fx=S, fy=S, interpolation=cv2.INTER_CUBIC).astype(np.float32) / 255
    shape = big.shape[:2]
    cut = lambda points, grow=0.25, hole=None: np.dstack([big, np.ones(shape, np.float32)]) * (mask(points, shape, grow) * (1 - mask(hole, shape) if hole else 1))[..., None]
    body, near_layer, far_layer = cut(BODY), cut(NEAR_WING), cut(FAR_WING, hole=NECK_GAP)
    near = Wing(near_layer, (1131, 591), (1236, 440), (1, .1), (.35, .2), 55)
    far = Wing(far_layer, (1086, 584), (950, 482), (.9, -.35), (-.75, -.05), 32)

    cx, cy, cw, ch = CELL
    def frame(flap=0.0, bend=0.0, fold=1.0, dip=0.0):
        canvas = np.zeros((ch * S, cw * S, 4), np.float32); origin = np.array([cx, cy - dip])
        far.draw(canvas, flap * .9, bend * .8, fold, origin)
        over(canvas, cv2.warpAffine(body, np.float32([[1, 0, -origin[0] * S], [0, 1, -origin[1] * S]]), (cw * S, ch * S)))
        near.draw(canvas, flap, bend, fold, origin)
        small = cv2.resize(canvas, (cw, ch), interpolation=cv2.INTER_AREA)
        a = small[..., 3:]
        colour = np.where(a > 1e-3, small[..., :3] / np.maximum(a, 1e-3), 1) * np.array(PAPER, np.float32) / 255
        return (np.clip(np.dstack([colour, a]), 0, 1) * 255 + .5).astype(np.uint8)

    def height(u):
        """The wings' angle through one beat: a small lift, a long downstroke, and back to the drawing's own pose."""
        marks = [(0, 0), (.16, 9), (.54, -66), (.93, 4), (1, 0)]
        for (a, x), (b, y) in zip(marks, marks[1:]):
            if u <= b: return x + (y - x) * (1 - np.cos(np.pi * (u - a) / (b - a))) / 2
        return 0.0

    def beat(u):
        """Tips trail behind the shoulder, the wings fold a little on the way up, the body rises on the downstroke."""
        down = -(height(min(1, u + .01)) - height(max(0, u - .01))) / .02 / 310
        return dict(flap=height(u), bend=26 * down, fold=1 - .16 * max(0, -down), dip=-6 * down)

    frames = [frame()] + [frame(**beat(i / BEAT)) for i in range(1, BEAT + 1)]
    rows = -(-len(frames) // COLS)
    sheet = np.zeros((rows * ch, COLS * cw, 4), np.uint8)
    for i, f in enumerate(frames): sheet[i // COLS * ch:(i // COLS + 1) * ch, i % COLS * cw:(i % COLS + 1) * cw] = f

    # The same drawing without the heron: sky filled smoothly, water filled along its lines.
    small = lambda points, grow: cv2.resize(mask(points, shape, grow), (drawing.shape[1], drawing.shape[0]), interpolation=cv2.INTER_AREA)
    gone = np.maximum.reduce([small(BODY, 3), small(NEAR_WING, 3), small(FAR_WING, 3), small(SPLASH, 0)])
    hole = (gone > .02).astype(np.uint8)
    clean = drawing.astype(np.float32).copy(); x0, y0, w, h = CLEAR
    rng = np.random.default_rng(7)
    for y in range(y0, y0 + h):
        xs = np.flatnonzero(hole[y, x0 - 30:x0 + w + 60]) + x0 - 30
        if not len(xs): continue
        for run in np.split(xs, np.flatnonzero(np.diff(xs) > 1) + 1):
            a, b = run[0], run[-1]; t = ((run - a + 1) / (b - a + 2))[:, None]
            left, right = drawing[y, max(a - 9, 0):a].mean(0), drawing[y, b + 1:b + 10].mean(0)
            if b > 1200 and y > 698: right = left      # the counter's black outline is not water
            clean[y, run] = left * (1 - t) + right * t
    soft = cv2.GaussianBlur(clean, (0, 0), 7)
    sky = np.clip((668 - np.arange(clean.shape[0])) / 14, 0, 1)[:, None, None]
    grain = cv2.GaussianBlur(rng.normal(0, 1, clean.shape[:2]).astype(np.float32), (0, 0), .8)[..., None] * 2.2
    filled = clean * (1 - sky) + soft * sky + grain
    g = cv2.GaussianBlur(hole.astype(np.float32), (0, 0), 1.2)[..., None]
    clean = np.clip(drawing * (1 - g) + filled * g, 0, 255).astype(np.uint8)[y0:y0 + h, x0:x0 + w]

    out = ROOT / 'assets/brief'
    Image.fromarray(cv2.cvtColor(sheet, cv2.COLOR_BGRA2RGBA)).save(out / 'heron-flight.webp', quality=56, alpha_quality=70, method=6)
    cv2.imwrite(str(out / 'heron-clear.webp'), clean, [cv2.IMWRITE_WEBP_QUALITY, 88])
    print(len(frames), 'frames', sheet.shape, *(f'{p.name} {p.stat().st_size // 1024} KB' for p in (out / 'heron-flight.webp', out / 'heron-clear.webp')))


if __name__ == '__main__':
    sys.exit(main())
