"""Builds the runtime textures in public/assets/ from the sources in asset-src/ (see tools/assets/manifest.json).

  python -I tools/assets/textures.py

terrain/<id>_alb[_512].jpg   albedo (sRGB) with its ambient occlusion lightly baked in
terrain/<id>_nrr[_512].jpg   R, G: the OpenGL normal's x and y (z is rebuilt in the shader); B: roughness
mat/<id>_alb[_512].jpg       albedo (sRGB)
mat/<id>_nor[_512].jpg       OpenGL normal map
mat/<id>_arm[_512].jpg       R: ambient occlusion, G: roughness, B: metalness (0)
veg/atlas.png                the vegetation atlas: 4 x 2 cells of 512 px with alpha (see CELLS below)

The vegetation cards are composed here: leaf clusters from scanned leaves (ambientCG leaf sets, CC0), and grass,
crop and flower tufts drawn procedurally. The same input always gives the same output (seeded random).
"""
import json, math, os, random, sys
from PIL import Image, ImageDraw, ImageFilter, ImageChops, ImageEnhance

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = os.path.join(ROOT, 'asset-src')
OUT = os.path.join(ROOT, 'public', 'assets')
MAN = json.load(open(os.path.join(ROOT, 'tools', 'assets', 'manifest.json')))


def src_dir(src):
    kind, ident = src.split(':')
    return kind, ident, os.path.join(SRC, kind, ident)


def maps(src):
    """The source maps of a material: albedo, normal (GL), roughness, ambient occlusion (paths or None)."""
    kind, ident, d = src_dir(src)
    if kind == 'ph':
        pick = lambda n: next((os.path.join(d, f) for f in os.listdir(d) if f.startswith(n + '.')), None)
        return pick('diff'), pick('nor'), pick('rough'), pick('ao')
    pick = lambda n: next((os.path.join(d, f) for f in os.listdir(d) if f.endswith('_' + n + '.jpg')), None)
    return pick('Color'), pick('NormalGL'), pick('Roughness'), pick('AmbientOcclusion')


def save(img, path, q=88):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if path.endswith('.png'):
        img.save(path, optimize=True)
    else:
        img.convert('RGB').save(path, quality=q, optimize=True, progressive=False)


def both_sizes(img, path, q=88, size=1024):
    """Saves at full size (1024) and a 512 version for the lower presets."""
    save(img.resize((size, size), Image.LANCZOS), path + '.jpg', q)
    save(img.resize((size // 2, size // 2), Image.LANCZOS), path + '_512.jpg', q)


def flatten(img, radius_frac=1 / 10):
    """
    Removes a texture's large-scale light and colour drift (a scan is never lit quite evenly), keeping its detail:
    each pixel is divided by the blurred texture around it (blurred across the tile's wrap, as it repeats) and
    multiplied by the mean. Without it, a gradient across the tile shows as bands where the ground repeats.
    """
    W, H = img.size
    big = Image.new('RGB', (W * 3, H * 3))
    for j in range(3):
        for i in range(3):
            big.paste(img, (i * W, j * H))
    blur = big.filter(ImageFilter.GaussianBlur(W * radius_frac)).crop((W, H, W * 2, H * 2))
    small = img.resize((1, 1), Image.BOX).getpixel((0, 0))
    src, bl = img.tobytes(), blur.tobytes()
    out = bytearray(len(src))
    for k in range(len(src)):
        out[k] = min(255, src[k] * small[k % 3] // max(1, bl[k]))
    return Image.frombytes('RGB', (W, H), bytes(out))


def terrain():
    for t in MAN['terrain']:
        alb, nor, rough, ao = maps(t['src'])
        a = Image.open(alb).convert('RGB').resize((1024, 1024), Image.LANCZOS)
        if ao:
            o = Image.open(ao).convert('L').resize((1024, 1024), Image.LANCZOS)
            # 60% of the occlusion: the terrain shader adds its own large-scale shading
            o = o.point(lambda v: int(255 - (255 - v) * 0.6))
            a = ImageChops.multiply(a, Image.merge('RGB', (o, o, o)))
        a = flatten(a)
        both_sizes(a, os.path.join(OUT, 'terrain', t['id'] + '_alb'))
        n = Image.open(nor).convert('RGB').resize((1024, 1024), Image.LANCZOS)
        r = Image.open(rough).convert('L').resize((1024, 1024), Image.LANCZOS) if rough else Image.new('L', (1024, 1024), 220)
        nr, ng, _ = n.split()
        both_sizes(Image.merge('RGB', (nr, ng, r)), os.path.join(OUT, 'terrain', t['id'] + '_nrr'), q=92)
        print('terrain', t['id'])


def materials():
    for t in MAN['materials']:
        alb, nor, rough, ao = maps(t['src'])
        a = Image.open(alb).convert('RGB')
        both_sizes(a, os.path.join(OUT, 'mat', t['id'] + '_alb'))
        both_sizes(Image.open(nor).convert('RGB'), os.path.join(OUT, 'mat', t['id'] + '_nor'), q=92)
        size = a.size
        o = Image.open(ao).convert('L').resize(size) if ao else Image.new('L', size, 255)
        r = Image.open(rough).convert('L').resize(size) if rough else Image.new('L', size, 210)
        both_sizes(Image.merge('RGB', (o, r, Image.new('L', size, 0))), os.path.join(OUT, 'mat', t['id'] + '_arm'))
        print('material', t['id'])


# ─── the vegetation atlas ────────────────────────────────────────────────────
CELL = 512
CELLS = ['broad', 'broad2', 'beech', 'autumn', 'conifer', 'grass', 'wheat', 'meadow']


def leaves_of(src):
    """Cuts a leaf set into its separate leaves (RGBA images), by the connected parts of its opacity map."""
    _, ident, d = src_dir(src)
    col = Image.open(next(os.path.join(d, f) for f in os.listdir(d) if f.endswith('_Color.jpg'))).convert('RGB')
    op = Image.open(next(os.path.join(d, f) for f in os.listdir(d) if f.endswith('_Opacity.jpg'))).convert('L')
    W = 256
    small = op.resize((W, W)).point(lambda v: 255 if v > 60 else 0)
    px = small.load()
    seen = [[False] * W for _ in range(W)]
    boxes = []
    for y in range(W):
        for x in range(W):
            if px[x, y] and not seen[y][x]:
                stack, x0, y0, x1, y1, n = [(x, y)], x, y, x, y, 0
                seen[y][x] = True
                while stack:
                    cx, cy = stack.pop(); n += 1
                    x0, y0, x1, y1 = min(x0, cx), min(y0, cy), max(x1, cx), max(y1, cy)
                    for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                        if 0 <= nx < W and 0 <= ny < W and px[nx, ny] and not seen[ny][nx]:
                            seen[ny][nx] = True; stack.append((nx, ny))
                if n > 40:
                    boxes.append((x0, y0, x1, y1))
    k = col.size[0] / W
    out = []
    for (x0, y0, x1, y1) in boxes:
        b = (int((x0 - 2) * k), int((y0 - 2) * k), int((x1 + 3) * k), int((y1 + 3) * k))
        leaf = col.crop(b).convert('RGBA')
        leaf.putalpha(op.crop(b))
        # leaves stand upright in the sets: the stem at the bottom
        out.append(leaf)
    return out


def paste_leaf(img, leaf, px, py, h, ang, shade):
    sc = h / leaf.size[1]
    lf = leaf.resize((max(2, int(leaf.size[0] * sc)), max(2, int(h))), Image.LANCZOS)
    lf = lf.rotate(-ang, resample=Image.BICUBIC, expand=True)
    rgb = ImageEnhance.Brightness(lf.convert('RGB')).enhance(shade)
    lf = Image.merge('RGBA', (*rgb.split(), lf.split()[3]))
    img.alpha_composite(lf, (int(px - lf.size[0] / 2), int(py - lf.size[1] / 2)))


def cluster(leaves, seed):
    """
    A broadleaf foliage card: a dense mass of leaves with a ragged edge, as a clump of a crown seen from a few metres.
    Leaves are placed back to front; those behind (and at the clump's lower side) are in shade, so the card has
    volume of its own. A few twigs show through the gaps.
    """
    rnd = random.Random(seed)
    S = CELL * 2  # drawn at twice the size, then reduced (cleaner edges)
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    for k in range(9):  # twigs from the centre
        a = rnd.uniform(0, math.tau)
        L = S * rnd.uniform(0.2, 0.42)
        d.line([(S / 2, S / 2), (S / 2 + math.cos(a) * L, S / 2 + math.sin(a) * L)], fill=(70, 55, 40, 255), width=max(3, int(S * 0.007)))
    placed = []
    for i in range(520):
        # within a lumpy disc, denser towards the middle
        a = rnd.uniform(0, math.tau)
        lump = 0.38 + 0.07 * math.sin(a * 3 + seed) + 0.04 * math.sin(a * 7 + seed * 2)
        r = S * lump * math.sqrt(rnd.random()) ** 0.8
        px, py = S / 2 + math.cos(a) * r, S / 2 + math.sin(a) * r
        # depth: nearer the viewer towards the centre and the top (lit side)
        depth = rnd.random() * 0.6 + 0.4 * (1 - r / (S * 0.45)) * (0.75 + 0.25 * (1 - py / S))
        placed.append((depth, px, py, a))
    placed.sort()
    for depth, px, py, a in placed:
        leaf = leaves[rnd.randrange(len(leaves))]
        ang = math.degrees(a) + 90 + rnd.uniform(-60, 60)
        shade = (0.42 + 0.68 * depth) * rnd.uniform(0.9, 1.08) * (1.0 - 0.18 * (py / S))
        paste_leaf(img, leaf, px, py, S * rnd.uniform(0.055, 0.08), ang, shade)
    return img.resize((CELL, CELL), Image.LANCZOS)


def conifer_card(sprigs, seed):
    """
    A conifer branch card: a branch from the trunk (the card's left edge, middle) out to the right, drooping, with
    sprigs hanging from it, widest near the trunk. The tree builder places these around the trunk in whorls.
    """
    rnd = random.Random(seed)
    S = CELL * 2
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    spine = [(S * 0.02 + S * 0.94 * t, S * 0.42 + S * 0.16 * t * t) for t in [i / 20 for i in range(21)]]
    d.line(spine, fill=(74, 56, 40, 255), width=int(S * 0.012))
    placed = []
    for i in range(260):
        t = rnd.uniform(0.02, 0.98)
        j = min(19, int(t * 20))
        bx, by = spine[j]
        spread = S * 0.22 * (1 - t) + S * 0.05  # the branch tapers towards its tip
        side = rnd.uniform(-1, 1)
        px, py = bx + rnd.uniform(-0.02, 0.02) * S, by + side * spread * 0.6 + spread * 0.25
        depth = rnd.random() * 0.7 + 0.3 * (1 - abs(side))
        placed.append((depth, px, py, side))
    placed.sort()
    for depth, px, py, side in placed:
        sp = sprigs[rnd.randrange(len(sprigs))]
        ang = side * 35 + rnd.uniform(-15, 15)  # the sprigs lie along x in their set: outwards along the branch, fanning to its sides
        paste_leaf(img, sp, px, py, S * rnd.uniform(0.09, 0.14), ang, (0.45 + 0.65 * depth) * rnd.uniform(0.9, 1.08))
    return img.resize((CELL, CELL), Image.LANCZOS)


def blades(seed, kind):
    """Grass, a crop or a flowering meadow tuft, drawn as tapering curved blades (original, procedural)."""
    rnd = random.Random(seed)
    S = CELL * 2
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    n = {'grass': 140, 'wheat': 70, 'meadow': 110}[kind]
    for i in range(n):
        x0 = S * (0.5 + rnd.gauss(0, 0.16 if kind != 'wheat' else 0.2))
        x0 = min(S * 0.96, max(S * 0.04, x0))
        H = S * (rnd.uniform(0.45, 0.95) if kind != 'wheat' else rnd.uniform(0.78, 0.96))
        lean = rnd.uniform(-0.35, 0.35) if kind != 'wheat' else rnd.uniform(-0.12, 0.12)
        w0 = S * (0.012 if kind != 'wheat' else 0.007)
        if kind == 'wheat':
            g = rnd.uniform(0.85, 1.1)
            col = (int(196 * g), int(170 * g), int(96 * g))
        else:
            g = rnd.uniform(0.6, 1.1)
            col = (int(rnd.uniform(70, 110) * g), int(rnd.uniform(120, 160) * g), int(rnd.uniform(40, 70) * g))
        pts_l, pts_r = [], []
        steps = 10
        for k in range(steps + 1):
            t = k / steps
            x = x0 + lean * H * t * t
            y = S - H * t
            w = w0 * (1 - t) + 1
            pts_l.append((x - w, y)); pts_r.append((x + w, y))
        shade = 0.6 + 0.4 * (i / n)
        c = tuple(int(v * shade) for v in col) + (255,)
        d.polygon(pts_l + pts_r[::-1], fill=c)
        if kind == 'wheat':  # the ear: a column of grains at the top of the stalk
            tx, ty = pts_l[-1][0] + w0, pts_l[-1][1]
            for k in range(9):
                gy = ty + k * S * 0.012
                for sgn in (-1, 1):
                    d.ellipse((tx + sgn * S * 0.006 - S * 0.006, gy - S * 0.008, tx + sgn * S * 0.006 + S * 0.006, gy + S * 0.008), fill=tuple(int(v * shade * 1.05) for v in (214, 182, 104)) + (255,))
        if kind == 'meadow' and rnd.random() < 0.22:  # a flower head
            tx, ty = pts_l[-1][0] + w0, pts_l[-1][1]
            fc = rnd.choice([(236, 232, 214), (232, 200, 64), (176, 120, 196), (226, 230, 240)])
            r = S * rnd.uniform(0.01, 0.016)
            d.ellipse((tx - r, ty - r, tx + r, ty + r), fill=fc + (255,))
    img = img.filter(ImageFilter.GaussianBlur(0.6))
    return img.resize((CELL, CELL), Image.LANCZOS)


def vegetation():
    L = {l['id']: leaves_of(l['src']) for l in MAN['leaves']}
    for k, v in L.items():
        print('leaves', k, len(v))
    atlas = Image.new('RGBA', (CELL * 4, CELL * 2), (0, 0, 0, 0))
    cards = {
        'broad': cluster(L['broad'], 1), 'broad2': cluster(L['broad2'], 2), 'beech': cluster(L['beech'], 3),
        'autumn': cluster(L['autumn'], 4), 'conifer': conifer_card(L['conifer'], 5),
        'grass': blades(6, 'grass'), 'wheat': blades(7, 'wheat'), 'meadow': blades(8, 'meadow'),
    }
    for i, name in enumerate(CELLS):
        atlas.alpha_composite(cards[name], ((i % 4) * CELL, (i // 4) * CELL))
    # colour bleeds out under the transparent parts (so mipmaps don't darken the cards' edges)
    rgb = atlas.convert('RGB')
    a = atlas.split()[3]
    bleed = rgb
    for r in (2, 6, 14):
        bleed = Image.composite(bleed, rgb.filter(ImageFilter.BoxBlur(r)), a.point(lambda v: 255 if v > 8 else 0))
    filled = Image.composite(rgb, bleed.filter(ImageFilter.BoxBlur(8)), a.point(lambda v: 255 if v > 8 else 0))
    out = Image.merge('RGBA', (*filled.split(), a))
    save(out, os.path.join(OUT, 'veg', 'atlas.png'))
    save(out.resize((CELL * 2, CELL), Image.LANCZOS), os.path.join(OUT, 'veg', 'atlas_512.png'))
    print('vegetation atlas', CELLS)


if __name__ == '__main__':
    what = sys.argv[1:] or ['terrain', 'materials', 'vegetation']
    if 'terrain' in what: terrain()
    if 'materials' in what: materials()
    if 'vegetation' in what: vegetation()
