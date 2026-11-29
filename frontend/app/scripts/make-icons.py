"""
Generates every PWA image from brand/vidyaos-logo.png (transparent PNG):
app icons (any + maskable), Apple touch icon, favicons, in-app logos and iOS splash screens.
Run:  npm run icons -w frontend/app     (needs Python 3 + Pillow)
"""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "brand" / "vidyaos-logo.png"
OUT = ROOT / "public"
WHITE = (255, 255, 255, 255)

logo = Image.open(SRC).convert("RGBA")
logo = logo.crop(logo.getbbox())
W, H = logo.size
# The mark (cap + V + book) is the top ~60% of the logo; the wordmark sits below it.
mark = logo.crop((int(W * 0.18), 0, int(W * 0.82), int(H * 0.60)))
mark = mark.crop(mark.getbbox())


def fit(img: Image.Image, box: int) -> Image.Image:
    r = min(box / img.width, box / img.height)
    return img.resize((max(1, round(img.width * r)), max(1, round(img.height * r))), Image.LANCZOS)


def on_canvas(img, size, scale, bg=WHITE, radius=0):
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    if bg:
        shape = Image.new("L", (size, size), 0)
        ImageDraw.Draw(shape).rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=255)
        canvas.paste(Image.new("RGBA", (size, size), bg), (0, 0), shape)
    m = fit(img, int(size * scale))
    canvas.alpha_composite(m, ((size - m.width) // 2, (size - m.height) // 2))
    return canvas


(OUT / "icons").mkdir(parents=True, exist_ok=True)
for s in (192, 512):
    on_canvas(mark, s, 0.78, radius=int(s * 0.22)).save(OUT / "icons" / f"icon-{s}.png", optimize=True)
    on_canvas(mark, s, 0.60).save(OUT / "icons" / f"maskable-{s}.png", optimize=True)  # 80% safe zone
on_canvas(mark, 180, 0.74).convert("RGB").save(OUT / "icons" / "apple-touch-icon.png", optimize=True)
for s in (16, 32, 48):
    on_canvas(mark, s, 0.92, bg=None).save(OUT / "icons" / f"favicon-{s}.png", optimize=True)
on_canvas(mark, 48, 0.92, bg=None).save(OUT / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
fit(logo, 900).save(OUT / "icons" / "logo-full.png", optimize=True)
fit(mark, 256).save(OUT / "icons" / "logo-mark.png", optimize=True)

# iOS splash screens (portrait): (width, height, device-width, device-height, ratio)
SPLASH = [
    (1320, 2868, 440, 956, 3), (1290, 2796, 430, 932, 3), (1206, 2622, 402, 874, 3), (1179, 2556, 393, 852, 3),
    (1284, 2778, 428, 926, 3), (1170, 2532, 390, 844, 3), (1125, 2436, 375, 812, 3), (1242, 2688, 414, 896, 3),
    (828, 1792, 414, 896, 2), (750, 1334, 375, 667, 2), (2048, 2732, 1024, 1366, 2), (1668, 2388, 834, 1194, 2),
    (1640, 2360, 820, 1180, 2), (1620, 2160, 810, 1080, 2), (1488, 2266, 744, 1133, 2),
]
(OUT / "splash").mkdir(parents=True, exist_ok=True)
links = []
for w, h, dw, dh, ratio in SPLASH:
    img = Image.new("RGB", (w, h), (255, 255, 255))
    lg = fit(logo, int(min(w, h) * 0.56))
    img.paste(lg, ((w - lg.width) // 2, (h - lg.height) // 2 - int(h * 0.03)), lg)
    name = f"splash-{w}x{h}.png"
    img.save(OUT / "splash" / name, optimize=True)
    links.append(
        f'    <link rel="apple-touch-startup-image" href="/splash/{name}" '
        f'media="(device-width: {dw}px) and (device-height: {dh}px) and (-webkit-device-pixel-ratio: {ratio}) and (orientation: portrait)" />'
    )
(ROOT / "scripts" / "splash-links.html").write_text("\n".join(links) + "\n")
print(f"icons + {len(SPLASH)} splash screens written to {OUT}")
