#!/usr/bin/env python3
"""Original placeholder art + synthesized audio for refs the 2020 client requests but we don't ship.
Reads build/client-2020/INTEGRATION.json 'missing'; writes under client/original-art/ (same relative paths).
Everything is generated here (simple shapes, ffmpeg tones) -- nothing copied from mope.io."""
import os, json, hashlib, subprocess, colorsys
from PIL import Image, ImageDraw
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "client", "original-art")
missing = json.load(open(os.path.join(ROOT, "build/client-2020/INTEGRATION.json")))["missing"]
def color(name, l=.55):
    h = int(hashlib.sha1(name.encode()).hexdigest()[:6], 16) / 0xFFFFFF
    r, g, b = colorsys.hls_to_rgb(h, l, .45); return (int(r*255), int(g*255), int(b*255), 255)
def sprite(ref):
    S = 100 if "/100/" in ref else 128
    im = Image.new("RGBA", (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im); base = os.path.basename(ref).lower(); c = color(ref)
    edge = tuple(max(0, v - 70) for v in c[:3]) + (255,)
    if any(k in base for k in ("ability", "attack", "spit", "slash", "roar", "tongue", "stinger", "tail", "rattle", "web", "tornado")):
        d.polygon([(8, S*.55), (S*.5, S*.2), (S-8, S*.5), (S*.5, S*.8)], fill=c, outline=edge)      # streak / effect
    elif any(k in base for k in ("head", "nose", "mask", "stem", "top")):
        d.ellipse((S*.12, S*.18, S*.88, S*.82), fill=c, outline=edge, width=3)
        for x in (.36, .64): d.ellipse((S*x-6, S*.4, S*x+6, S*.52), fill=(255, 255, 255, 255)); d.ellipse((S*x-2, S*.43, S*x+3, S*.5), fill=(20, 20, 20, 255))
    elif any(k in base for k in ("back", "coins", "skins", "deals", "pad", "crystal")):
        d.rounded_rectangle((S*.1, S*.2, S*.9, S*.8), 14, fill=c, outline=edge, width=3)
    else:
        d.ellipse((S*.08, S*.2, S*.92, S*.8), fill=c, outline=edge, width=3)                          # body
        d.ellipse((S*.62, S*.3, S*.9, S*.58), fill=tuple(min(255, v + 25) for v in c[:3]) + (255,), outline=edge, width=2)
        d.ellipse((S*.78, S*.38, S*.84, S*.46), fill=(20, 20, 20, 255))
    return im
n = 0
for ref in missing:
    if "/" not in ref or ref.startswith("audio/"): continue            # bare names are scan fragments, not real paths
    p = os.path.join(OUT, ref)
    if os.path.exists(p) or not ref.endswith(".png"): continue
    os.makedirs(os.path.dirname(p), exist_ok=True); sprite(ref).save(p); n += 1
print("sprites", n)
tones = {"bite": "sine=f=180:d=0.12,afade=t=out:st=0.04:d=0.08", "bloop": "sine=f=520:d=0.15,afade=t=out:st=0.05:d=0.1",
         "nom": "sine=f=260:d=0.1,tremolo=f=30:d=0.7,afade=t=out:st=0.04:d=0.06", "tap": "sine=f=900:d=0.05,afade=t=out:st=0.02:d=0.03"}
os.makedirs(os.path.join(OUT, "audio"), exist_ok=True)
for k, f in tones.items():
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", f, "-ac", "1", "-b:a", "48k", os.path.join(OUT, "audio", k + ".mp3")], check=True)
# quiet original music bed: slow pentatonic arpeggio, 16 s
notes = [262, 294, 330, 392, 440, 392, 330, 294]
exprs = "+".join(f"0.05*sin(2*PI*{f}*t)*lt(mod(t\\,4)\\,0.5)*gt(mod(t+{i*0.5}\\,4)\\,0)" for i, f in enumerate(notes[:1]))
subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "aevalsrc=" + "0.06*sin(2*PI*(262+66*floor(mod(t*2\\,8))*0.5)*t)*(0.5+0.5*sin(2*PI*0.5*t)):d=16:s=22050",
               "-ac", "1", "-b:a", "48k", os.path.join(OUT, "audio", "music_game.mp3")], check=True)
print("audio ok")
