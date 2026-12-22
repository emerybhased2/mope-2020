#!/usr/bin/env python3
"""Original (hand-drawn-by-code) placeholder icons for client img/* files the 2020 client requests but we don't ship.
Output: client/original-art/img/<name>.png. Nothing here is copied from mope.io art."""
import os, math
from PIL import Image, ImageDraw
OUT = os.path.join(os.path.dirname(__file__), "..", "client", "original-art", "img")
os.makedirs(OUT, exist_ok=True)
S = 128
def canvas(): return Image.new("RGBA", (S, S), (0, 0, 0, 0))
def save(im, n): im.save(os.path.join(OUT, n))
def claw(d, col):
    for i in range(3):
        x = 30 + i * 32
        d.polygon([(x, 20), (x + 14, 20), (x + 26, 108), (x + 6, 84)], fill=col, outline=(40, 30, 20, 255))
def ring(col, w=10, r=48):
    im = canvas(); d = ImageDraw.Draw(im); d.ellipse((S/2-r, S/2-r, S/2+r, S/2+r), outline=col, width=w); return im
def flame(col, inner):
    im = canvas(); d = ImageDraw.Draw(im)
    d.polygon([(64, 8), (100, 70), (88, 120), (40, 120), (28, 70), (50, 50)], fill=col)
    d.polygon([(64, 50), (84, 86), (76, 116), (50, 116), (44, 86)], fill=inner); return im
def drop(col):
    im = canvas(); d = ImageDraw.Draw(im)
    d.polygon([(64, 8), (96, 76), (32, 76)], fill=col); d.ellipse((32, 52, 96, 116), fill=col); return im
def wave(col):
    im = canvas(); d = ImageDraw.Draw(im)
    for k in range(3):
        pts = [(8 + x, 40 + k * 30 + 10 * math.sin(x / 12)) for x in range(0, 113, 4)]
        d.line(pts, fill=col, width=8)
    return im
def swirl(col):
    im = canvas(); d = ImageDraw.Draw(im)
    for r in (50, 36, 22, 10): d.arc((64-r, 64-r, 64+r, 64+r), 20 * r % 360, 20 * r % 360 + 250, fill=col, width=8)
    return im
def web():
    im = canvas(); d = ImageDraw.Draw(im); c = (235, 235, 235, 255)
    for a in range(0, 360, 45): d.line((64, 64, 64 + 58 * math.cos(math.radians(a)), 64 + 58 * math.sin(math.radians(a))), fill=c, width=3)
    for r in (16, 32, 48): d.ellipse((64-r, 64-r, 64+r, 64+r), outline=c, width=3)
    return im
def quill():
    im = canvas(); d = ImageDraw.Draw(im)
    d.polygon([(64, 6), (74, 100), (54, 100)], fill=(80, 60, 40, 255)); d.polygon([(64, 6), (68, 60), (60, 60)], fill=(230, 220, 200, 255)); return im
def camera():
    im = canvas(); d = ImageDraw.Draw(im)
    d.rounded_rectangle((12, 36, 116, 104), 12, fill=(60, 60, 70, 255)); d.rectangle((40, 24, 72, 38), fill=(60, 60, 70, 255))
    d.ellipse((44, 48, 84, 92), fill=(150, 190, 220, 255), outline=(20, 20, 30, 255), width=4); return im
def speaker_off():
    im = canvas(); d = ImageDraw.Draw(im); c = (230, 230, 230, 255)
    d.polygon([(14, 50), (40, 50), (66, 26), (66, 102), (40, 78), (14, 78)], fill=c)
    d.line((82, 46, 116, 82), fill=(220, 60, 60, 255), width=9); d.line((116, 46, 82, 82), fill=(220, 60, 60, 255), width=9); return im
def paws(col):
    im = canvas(); d = ImageDraw.Draw(im)
    d.ellipse((34, 56, 94, 112), fill=col)
    for x, y in ((24, 36), (50, 18), (78, 18), (104, 36)): d.ellipse((x-12, y-12, x+12, y+12), fill=col)
    return im
def howto():
    im = canvas(); d = ImageDraw.Draw(im)
    d.rounded_rectangle((8, 8, 120, 120), 14, fill=(30, 40, 30, 200), outline=(255, 255, 255, 255), width=4)
    for i, w in enumerate((80, 60, 90, 50)): d.rounded_rectangle((24, 28 + i * 22, 24 + w, 38 + i * 22), 4, fill=(255, 255, 255, 230))
    return im
i = canvas(); claw(ImageDraw.Draw(i), (235, 235, 225, 255)); save(i, "ability_claw.png")
i = paws((90, 160, 120, 255)); save(i, "ability_crabSmashSkin.png")
for n, c in (("ability_dive.png", (70, 150, 230, 255)), ("ability_diveMud.png", (130, 100, 50, 255)), ("ability_dive_lava.png", (240, 110, 30, 255))):
    save(ring(c), n)
save(paws((210, 150, 60, 255)), "ability_pounce1.png"); save(paws((230, 110, 50, 255)), "ability_pounce2.png")
i = canvas(); claw(ImageDraw.Draw(i), (245, 245, 240, 255)); save(i, "ability_sabertoothJawAttack.png")
save(camera(), "camera.png")
save(flame((240, 130, 30, 255), (255, 220, 80, 255)), "fire.png"); save(flame((230, 70, 30, 255), (255, 170, 60, 255)), "fire2.png")
save(swirl((250, 150, 50, 255)), "firetornado.png"); save(howto(), "howToPlay1.png"); save(quill(), "quill.png")
save(drop((90, 170, 240, 255)), "raindrop.png"); save(speaker_off(), "sound_off.png"); save(web(), "spiderWeb.png")
save(wave((90, 170, 240, 255)), "wave.png"); save(swirl((80, 160, 230, 255)), "whirlpool2.png")
print("wrote", len(os.listdir(OUT)), "icons")

# ---- fireball frames (img/fireball/<species>/0..4.png, drawn pointing up, 5-frame flicker) and fire ability icons (img/fire/<n>/0.png) ----
def fireball_frame(k):
    im = Image.new("RGBA", (96, 192), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    wob = [0, 5, -4, 3, -5][k]
    d.polygon([(48 + wob, 6), (92, 120), (80, 178), (16, 178), (4, 120)], fill=(255, 120, 20, 235))          # outer flame
    d.polygon([(48 - wob, 40), (76, 124), (68, 172), (28, 172), (20, 124)], fill=(255, 190, 50, 245))        # mid
    d.polygon([(48, 90), (62, 138), (56, 168), (40, 168), (34, 138)], fill=(255, 245, 170, 255))              # core
    return im
for sp in range(0, 9):
    os.makedirs(os.path.join(OUT, "fireball", str(sp)), exist_ok=True)
    for k in range(5): fireball_frame(k).save(os.path.join(OUT, "fireball", str(sp), f"{k}.png"))
for n in (1, 2, 4, 5, 6, 7, 8, 9):
    os.makedirs(os.path.join(OUT, "fire", str(n)), exist_ok=True)
    flame((240, 110 + n * 8, 30, 255), (255, 225, 90, 255)).save(os.path.join(OUT, "fire", str(n), "0.png"))
print("fireballs + fire icons written")
