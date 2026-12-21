#!/usr/bin/env python3
"""Draws ORIGINAL placeholder art for the 2020 client's desert food sprites (not copies of any mope.io image).
Output: client/original-art/img/desert/food/<folder>/<name>.png and <name>_e.png (the white "edible" outline variant the client asks for when you can eat it).
Each sprite is 128x128 RGBA, drawn at 4x and downsampled. usage: python3 tools/make_desert_food_art.py"""
import math, pathlib
from PIL import Image, ImageDraw, ImageFilter
OUT = pathlib.Path(__file__).resolve().parent.parent / "client/original-art/img/desert/food"; S = 4; N = 128 * S
def canvas(): im = Image.new("RGBA", (N, N), (0, 0, 0, 0)); return im, ImageDraw.Draw(im)
def c(v): return int(v * S)
def ell(d, x0, y0, x1, y1, fill, outline=None, w=0): d.ellipse([c(x0), c(y0), c(x1), c(y1)], fill=fill, outline=outline, width=c(w))
def poly(d, pts, fill, outline=None): d.polygon([(c(x), c(y)) for x, y in pts], fill=fill, outline=outline)
def date():
    im, d = canvas(); ell(d, 30, 14, 98, 114, (122, 66, 28, 255), (74, 38, 14, 255), 3)
    ell(d, 42, 24, 62, 70, (176, 112, 60, 160)); poly(d, [(60, 16), (68, 4), (74, 18)], (86, 140, 52, 255)); return im
def orange():
    im, d = canvas(); ell(d, 12, 14, 116, 118, (240, 148, 28, 255), (176, 92, 8, 255), 3); ell(d, 30, 28, 58, 54, (255, 206, 120, 170))
    poly(d, [(64, 14), (84, 2), (92, 20), (72, 24)], (72, 150, 52, 255)); return im
def melon():
    im, d = canvas(); ell(d, 8, 14, 120, 116, (60, 140, 64, 255), (28, 84, 36, 255), 3)
    for i in range(5):
        x = 28 + i * 18; d.line([(c(x), c(20)), (c(x - 6 + (i % 2) * 12), c(110))], fill=(34, 98, 44, 255), width=c(5))
    ell(d, 24, 26, 48, 46, (150, 210, 130, 120)); return im
def melonslice():
    im, d = canvas(); d.pieslice([c(6), c(-30), c(122), c(100)], 0, 180, fill=(60, 140, 64, 255)); d.pieslice([c(14), c(-22), c(114), c(88)], 0, 180, fill=(238, 238, 214, 255))
    d.pieslice([c(22), c(-14), c(106), c(80)], 0, 180, fill=(232, 64, 76, 255))
    for x, y in [(44, 30), (64, 44), (84, 30), (54, 58), (74, 62), (36, 52), (92, 50)]: ell(d, x - 3, y - 4, x + 3, y + 4, (40, 24, 20, 255))
    return im.transform(im.size, Image.AFFINE, (1, 0, 0, 0, 1, -c(20)))
def cactuspear():
    im, d = canvas(); ell(d, 22, 22, 106, 108, (200, 52, 112, 255), (132, 22, 70, 255), 3)
    for x, y in [(44, 44), (70, 38), (58, 66), (84, 70), (40, 80)]: d.line([(c(x), c(y)), (c(x + 4), c(y - 8))], fill=(255, 230, 190, 255), width=c(2))
    ell(d, 36, 30, 54, 46, (255, 150, 190, 130)); return im
def cactus():
    im, d = canvas(); g, dk = (74, 160, 92, 255), (36, 100, 56, 255)
    d.rounded_rectangle([c(46), c(14), c(82), c(118)], radius=c(18), fill=g, outline=dk, width=c(3))
    d.rounded_rectangle([c(14), c(46), c(52), c(70)], radius=c(12), fill=g, outline=dk, width=c(3)); d.rounded_rectangle([c(14), c(30), c(34), c(66)], radius=c(10), fill=g, outline=dk, width=c(3))
    d.rounded_rectangle([c(76), c(60), c(114), c(84)], radius=c(12), fill=g, outline=dk, width=c(3)); d.rounded_rectangle([c(94), c(40), c(114), c(80)], radius=c(10), fill=g, outline=dk, width=c(3))
    for y in range(26, 112, 14): d.line([(c(64), c(y)), (c(64), c(y + 6))], fill=(210, 240, 200, 255), width=c(2))
    ell(d, 56, 6, 72, 20, (240, 90, 120, 255)); return im
def aloevera():
    im, d = canvas(); g, dk = (96, 176, 104, 255), (44, 112, 66, 255)
    for ang in (-70, -35, 0, 35, 70):
        a = math.radians(ang - 90); tipx, tipy = 64 + math.cos(a) * 54, 74 + math.sin(a) * 60
        poly(d, [(64 + math.cos(a + 1.6) * 12, 78 + math.sin(a + 1.6) * 8), (tipx, tipy), (64 + math.cos(a - 1.6) * 12, 78 + math.sin(a - 1.6) * 8)], g, dk)
    ell(d, 50, 84, 78, 112, (150, 100, 60, 255), (96, 60, 30, 255), 2); return im
def aloeveraleaf():
    im, d = canvas(); poly(d, [(64, 112), (36, 56), (58, 8), (80, 56)], (96, 176, 104, 255), (44, 112, 66, 255))
    for x, y in [(46, 56), (82, 56), (54, 36), (74, 36)]: d.line([(c(x), c(y)), (c(x + (3 if x < 64 else -3)), c(y - 5))], fill=(220, 246, 210, 255), width=c(2))
    ell(d, 56, 50, 72, 84, (190, 236, 190, 150)); return im
def outlined(im):
    """white glow outline around the opaque shape (what the client draws for food you can eat right now)"""
    a = im.getchannel("A"); big = a.filter(ImageFilter.MaxFilter(2 * c(4) + 1)); ring = Image.new("RGBA", im.size, (255, 255, 255, 255)); ring.putalpha(big)
    out = Image.new("RGBA", im.size, (0, 0, 0, 0)); out.alpha_composite(ring); out.alpha_composite(im); return out
SPRITES = {"date": [("date", date)], "orange": [("orange", orange)], "melon": [("melon", melon)], "melonslice": [("melonslice", melonslice)], "cactuspear": [("cactuspear", cactuspear)],
           "cactus": [("cactus", cactus)], "aloevera": [("aloevera", aloevera), ("aloeveraleaf", aloeveraleaf)]}
n = 0
for folder, items in SPRITES.items():
    (OUT / folder).mkdir(parents=True, exist_ok=True)
    for name, fn in items:
        im = fn(); im.resize((128, 128), Image.LANCZOS).save(OUT / folder / f"{name}.png")
        outlined(im).resize((128, 128), Image.LANCZOS).save(OUT / folder / f"{name}_e.png"); n += 2
print(f"wrote {n} original sprites to {OUT}")
