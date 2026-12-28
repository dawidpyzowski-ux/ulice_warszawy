#!/usr/bin/env python3
"""Rysuje ikony PWA z Syrenką (własna, prosta grafika) przy użyciu Pillow.

Wyjście: icons/icon-192.png, icon-512.png, icon-maskable-512.png,
apple-touch-icon.png (180x180).
"""

import math
import os

from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "icons")
S = 1024  # rysujemy w dużej rozdzielczości i skalujemy w dół


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def draw_icon(maskable=False):
    img = Image.new("RGB", (S, S), (28, 176, 246))
    px = img.load()
    top, bottom = (88, 204, 2), (28, 176, 246)  # zieleń -> błękit
    for y in range(S):
        color = lerp(top, bottom, y / S)
        for x in range(0, S, 4):
            for dx in range(4):
                px[x + dx, y] = color
    d = ImageDraw.Draw(img, "RGBA")

    # fale na dole
    for row, (y0, alpha) in enumerate([(860, 70), (920, 110), (975, 150)]):
        pts = []
        for x in range(0, S + 1, 16):
            pts.append((x, y0 + 26 * math.sin((x / S) * math.pi * 4 + row * 1.7)))
        d.polygon(pts + [(S, S), (0, S)], fill=(255, 255, 255, alpha))

    # Syrenka w bezpiecznym obszarze (maskable: mniejsza, z marginesem)
    scale = 0.78 if maskable else 0.92
    cx, cy = S / 2, S / 2 + 10

    def P(x, y):
        """Współrzędne z układu 200x200 (jak SVG w grze) na piksele ikony."""
        return (cx + (x - 100) / 200 * S * scale, cy + (y - 100) / 200 * S * scale)

    def W(w):
        return max(2, int(w / 200 * S * scale))

    # ogon
    tail = [P(100, 112), P(88, 140), P(66, 152), P(52, 152), P(66, 166),
            P(60, 190), P(84, 182), P(100, 158), P(116, 182), P(140, 190),
            P(134, 166), P(148, 152), P(134, 152), P(112, 140), P(104, 112)]
    d.polygon(tail, fill=(18, 181, 165))
    d.arc([P(76, 122), P(124, 148)], start=15, end=165, fill=(14, 148, 136), width=W(4))
    # włosy
    d.ellipse([P(58, 18), P(142, 114)], fill=(247, 183, 49))
    # tułów i top
    d.polygon([P(84, 90), P(116, 90), P(120, 120), P(80, 120)], fill=(255, 217, 179))
    d.polygon([P(82, 99), P(118, 99), P(120, 115), P(80, 115)], fill=(255, 75, 75))
    # ręka z mieczem
    d.line([P(114, 98), P(142, 78)], fill=(255, 217, 179), width=W(11))
    d.polygon([P(150, 40), P(159, 10), P(166, 42), P(154, 78)], fill=(207, 216, 220),
              outline=(144, 164, 174), width=W(2))
    d.line([P(140, 72), P(162, 82)], fill=(255, 200, 0), width=W(7))
    d.ellipse([P(139, 68), P(155, 84)], fill=(255, 217, 179))
    # tarcza
    shield = [P(50, 90), P(66, 84), P(82, 90), P(82, 114), P(66, 134), P(50, 114)]
    d.polygon(shield, fill=(230, 57, 70), outline=(183, 28, 28), width=W(3))
    sx, sy = P(66, 108)
    star = []
    for i in range(10):
        r = (13 if i % 2 == 0 else 5.5) / 200 * S * scale
        a = -math.pi / 2 + i * math.pi / 5
        star.append((sx + r * math.cos(a), sy + r * math.sin(a)))
    d.polygon(star, fill=(255, 255, 255))
    d.line([P(86, 98), P(66, 106)], fill=(255, 217, 179), width=W(11))
    # twarz
    d.ellipse([P(72, 34), P(128, 90)], fill=(255, 217, 179))
    d.pieslice([P(70, 28), P(130, 84)], start=180, end=360, fill=(247, 183, 49))
    d.ellipse([P(72, 64), P(84, 76)], fill=(255, 179, 193))
    d.ellipse([P(116, 64), P(128, 76)], fill=(255, 179, 193))
    # szczęśliwe oczy (łuki) i uśmiech
    d.arc([P(76, 52), P(92, 66)], start=200, end=340, fill=(60, 60, 60), width=W(3.5))
    d.arc([P(108, 52), P(124, 66)], start=200, end=340, fill=(60, 60, 60), width=W(3.5))
    d.arc([P(87, 66), P(113, 86)], start=15, end=165, fill=(166, 28, 28), width=W(4))
    # korona
    crown = [P(83, 32), P(88, 15), P(100, 26), P(112, 15), P(117, 32), P(100, 37)]
    d.polygon(crown, fill=(255, 200, 0), outline=(224, 168, 0), width=W(2))
    return img


def main():
    os.makedirs(OUT, exist_ok=True)
    normal = draw_icon(maskable=False)
    maskable = draw_icon(maskable=True)
    normal.resize((192, 192), Image.LANCZOS).save(os.path.join(OUT, "icon-192.png"))
    normal.resize((512, 512), Image.LANCZOS).save(os.path.join(OUT, "icon-512.png"))
    normal.resize((180, 180), Image.LANCZOS).save(os.path.join(OUT, "apple-touch-icon.png"))
    maskable.resize((512, 512), Image.LANCZOS).save(os.path.join(OUT, "icon-maskable-512.png"))
    print("Ikony zapisane w", os.path.abspath(OUT))


if __name__ == "__main__":
    main()
