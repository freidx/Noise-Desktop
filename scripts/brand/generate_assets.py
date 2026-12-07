# Copyright 2026 freidx
# SPDX-License-Identifier: AGPL-3.0-only
"""Generate Noise brand assets (app icons, tray icons, logos).

Requires rsvg-convert, ImageMagick (magick), Pillow and fontTools[woff].
Run from the repo root: python3 scripts/brand/generate_assets.py
"""

import math
import os
import shutil
import subprocess

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))

INK = '#1D1A16'
YELLOW = '#FFC93C'
BADGE = '#F0443A'

# Mark geometry, in a 512 x 512 space
C = 256
OFFSET = -12  # optical centring; the tail pulls the mark toward the bottom right
R_BUBBLE = 138
R_RING = 182
TAIL_GAP = (28, 82)  # degrees, clockwise from +x, where the ring is skipped
MARK_BOX = (40, 40, 408, 408)  # viewBox that tightly frames the mark


def polar(r, deg):
    a = math.radians(deg)
    return C + r * math.cos(a), C + r * math.sin(a)


def bubble_path():
    (x1, y1), (x2, y2) = polar(R_BUBBLE, 32), polar(R_BUBBLE, 78)
    tip = (C + 168, C + 176)
    return (
        f'M{C - R_BUBBLE},{C} A{R_BUBBLE},{R_BUBBLE} 0 1 1 {x1:.1f},{y1:.1f} '
        f'L{tip[0]},{tip[1]} L{x2:.1f},{y2:.1f} '
        f'A{R_BUBBLE},{R_BUBBLE} 0 0 1 {C - R_BUBBLE},{C} Z'
    )


def wave_path(cycles, amp, amp_swing):
    pts = []
    deg = TAIL_GAP[1] + 4
    while deg <= TAIL_GAP[0] + 360 - 4:
        a = amp + amp_swing * math.sin(math.radians(deg * 3))
        r = R_RING + a * math.sin(math.radians(deg * cycles))
        pts.append(polar(r, deg))
        deg += 1.2
    return 'M' + ' L'.join(f'{x:.1f},{y:.1f}' for x, y in pts)


def mark(color, small=False):
    # Small sizes get fewer, bolder squiggles so the ring survives at 16-32px
    if small:
        wave, width = wave_path(14, 15, 3), 18
    else:
        wave, width = wave_path(26, 11, 6), 10
    return (
        f'<g transform="translate({OFFSET},{OFFSET})">'
        f'<path d="{wave}" fill="none" stroke="{color}" stroke-width="{width}" '
        f'stroke-linecap="round" stroke-linejoin="round"/>'
        f'<path d="{bubble_path()}" fill="{color}"/></g>'
    )


def svg(body, view_box='0 0 512 512', width=None, height=None, defs=''):
    size = ''
    if width is not None:
        size = f' width="{width}" height="{height}"'
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{view_box}"{size}>'
        f'{defs}{body}</svg>\n'
    )


def app_icon(small=False):
    return svg(f'<rect width="512" height="512" rx="114" fill="{INK}"/>' + mark(YELLOW, small))


class Font:
    def __init__(self, path):
        self.font = TTFont(path)
        self.glyphs = self.font.getGlyphSet()
        self.cmap = self.font.getBestCmap()
        self.upm = self.font['head'].unitsPerEm

    def width(self, text, size):
        return sum(self.glyphs[self.cmap[ord(ch)]].width for ch in text) * size / self.upm

    def path(self, text, size, x, baseline):
        scale = size / self.upm
        d = ''
        for ch in text:
            glyph = self.glyphs[self.cmap[ord(ch)]]
            pen = SVGPathPen(self.glyphs)
            glyph.draw(TransformPen(pen, (scale, 0, 0, -scale, x, baseline)))
            d += pen.getCommands()
            x += glyph.width * scale
        return d


def tray_icon(count, small, font):
    body = f'<circle cx="256" cy="256" r="256" fill="{INK}"/>'
    body += f'<g transform="translate(51,51) scale(0.8)">{mark(YELLOW, small)}</g>'
    if count:
        label = '9+' if count > 9 else str(count)
        size = 150
        text_w = font.width(label, size)
        h = 220
        w = max(h, text_w + 90)
        x, y = 512 - w, 0
        body += f'<rect x="{x:.1f}" y="{y}" width="{w:.1f}" height="{h}" rx="{h / 2}" fill="{BADGE}"/>'
        body += (
            f'<path d="{font.path(label, size, x + (w - text_w) / 2, y + h / 2 + size * 0.36)}" '
            f'fill="#FFFFFF"/>'
        )
    return svg(body)


def wordmark(color, font):
    # 32px-tall mark followed by "Noise", matching the original logo-with-text proportions
    x0, y0, w0, h0 = MARK_BOX
    scale = 32 / w0
    size = 26
    text_x = 32 + 8
    text_w = font.width('Noise', size)
    total = math.ceil(text_x + text_w)
    body = (
        f'<g transform="scale({scale:.5f}) translate({-x0},{-y0})">{mark(color, small=True)}</g>'
        f'<path d="{font.path("Noise", size, text_x, 25)}" fill="{color}"/>'
    )
    return svg(body, f'0 0 {total} 32', total, 32)


def render(svg_text, out, size):
    subprocess.run(
        ['rsvg-convert', '-w', str(size), '-h', str(size), '-o', out],
        input=svg_text.encode(),
        check=True,
    )


def write(path, text):
    with open(os.path.join(ROOT, path), 'w') as f:
        f.write(text)


def main():
    font = Font(os.path.join(ROOT, 'fonts', 'inter-v3.19', 'Inter-Bold.woff2'))
    # App icon PNGs (Linux) and Windows .ico
    pngs = {}
    for size in (16, 24, 32, 48, 64, 128, 256, 512, 1024):
        out = os.path.join(ROOT, 'build', 'icons', 'png', f'{size}x{size}.png')
        render(app_icon(small=size <= 32), out, size)
        pngs[size] = out
    ico = os.path.join(ROOT, 'build', 'icons', 'win', 'icon.ico')
    subprocess.run(
        ['magick', *(pngs[s] for s in (16, 24, 32, 48, 64, 128, 256)), ico],
        check=True,
    )
    # NSIS installer, uninstaller and header icons
    for name in ('icon.ico', 'installerIcon.ico', 'installerHeaderIcon.ico'):
        shutil.copyfile(ico, os.path.join(ROOT, 'build', name))

    # macOS DMG volume icon
    Image.open(pngs[1024]).save(os.path.join(ROOT, 'build', 'dmg', 'icon.icns'))

    # macOS Icon Composer glyph layer (background colour lives in icon.json)
    write(
        'build/icons/mac/AppIcon.icon/Assets/logo.svg',
        svg(f'<g transform="scale(2)">{mark(YELLOW)}</g>', '0 0 1024 1024', 1024, 1024),
    )

    # Linux window icon
    shutil.copyfile(pngs[512], os.path.join(ROOT, 'images', 'signal-logo-desktop-linux.png'))

    # Splash screen logo, used as a CSS mask so the colour is irrelevant
    x0, y0, w0, h0 = MARK_BOX
    write('images/signal-logo.svg', svg(mark('#000'), f'{x0} {y0} {w0} {h0}', 128, 128))

    # Logo with wordmark on the link/registration screens
    write('images/signal-logo-with-text--light.svg', wordmark(INK, font))
    write('images/signal-logo-with-text--dark.svg', wordmark(YELLOW, font))

    # Tray icons
    tray = os.path.join(ROOT, 'images', 'tray-icons')
    for size in (16, 32, 48, 256):
        small = size <= 32
        render(tray_icon(0, small, font),
               os.path.join(tray, 'base', f'signal-tray-icon-{size}x{size}-base.png'), size)
        for count in range(1, 11):
            name = '9+' if count > 9 else str(count)
            render(tray_icon(count, small, font),
                   os.path.join(tray, 'alert', f'signal-tray-icon-{size}x{size}-alert-{name}.png'),
                   size)


if __name__ == '__main__':
    main()
