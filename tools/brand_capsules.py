"""Apply service marks to the silver surface of the Blender renders."""

from io import BytesIO
from pathlib import Path
import json
import subprocess
import sys

from PIL import Image, ImageChops, ImageOps
import resvg_py

root = Path(__file__).resolve().parents[1]
assets = root / 'assets'
target = assets / 'capsules'

# Coordinates follow the cylindrical silver body in the two studio cameras.
placement = {
    'chip': dict(center=(356, 136), size=(110, 91), angle=16),
    'feature': dict(center=(665, 323), size=(175, 145), angle=26),
}
feature_tones = {'chatgpt': 'peach', 'midjourney': 'lilac', 'cursor': 'mint'}


def products():
    code = """const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('assets/catalog.js', 'utf8');
console.log(vm.runInNewContext(source + '\\nJSON.stringify(products)'));
"""
    result = subprocess.check_output(['node', '-e', code], cwd=root, encoding='utf-8')
    return json.loads(result)


def svg_mark(name):
    svg = (assets / 'logos' / f'{name}.svg').read_text(encoding='utf-8')
    png = resvg_py.svg_to_bytes(svg_string=svg, zoom=20)
    with Image.open(BytesIO(png)) as decoded:
        return decoded.convert('RGBA')


def label(mark, size, angle):
    cropped = ImageOps.contain(mark.crop(mark.getbbox()), (size[0] * 4, size[1] * 4), Image.Resampling.LANCZOS)
    wide = min(size[0], round(cropped.width * 1.12 / 4))
    high = min(size[1], round(cropped.height * .92 / 4))
    flattened = cropped.resize((wide * 4, high * 4), Image.Resampling.LANCZOS)
    rotated = flattened.rotate(angle, resample=Image.Resampling.BICUBIC, expand=True)
    return rotated.resize((round(rotated.width / 4), round(rotated.height / 4)), Image.Resampling.LANCZOS)


def overlay_mark(result, mark, coords):
    ink = label(mark, coords['size'], coords['angle'])
    center_x, center_y = coords['center']
    x, y = center_x - ink.width // 2, center_y - ink.height // 2
    area = result.crop((x, y, x + ink.width, y + ink.height))
    alpha = ink.getchannel('A')

    # The light edge gives the mark depth without hiding the metal reflections.
    glint = Image.new('RGBA', ink.size, (255, 244, 235))
    glint.putalpha(alpha.point(lambda value: round(value * .35)))
    result.alpha_composite(glint, (x + 1, y + 1))

    graphite = Image.new('RGB', ink.size, (36, 38, 46))
    pigment = Image.blend(graphite, ink.convert('RGB'), .23)
    reflection = ImageChops.multiply(area.convert('RGB'), pigment)
    print_layer = Image.blend(pigment, reflection, .27).convert('RGBA')
    print_layer.putalpha(alpha.point(lambda value: round(value * .90)))
    result.alpha_composite(print_layer, (x, y))


def render(kind, tone, name, mark):
    with Image.open(assets / f'{kind}-{tone}.webp') as source:
        result = source.convert('RGBA')
    overlay_mark(result, mark, placement[kind])
    prefix = 'feature-' if kind == 'feature' else ''
    result.save(target / f'{prefix}{name}.webp', quality=92, method=5)


def pilla_mark():
    wordmark = '''
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 174 46" fill="black">
      <path fill-rule="evenodd" d="M2 3h21c11 0 17 6 17 15S34 33 23 33H12v10H2zm10 9v12h11c4 0 7-2 7-6s-3-6-7-6z"/>
      <path d="M46 3h10v40H46zM65 3h10v31h20v9H65zM100 3h10v31h19v9h-29z"/>
      <path fill-rule="evenodd" d="M147 3h10l15 40h-11l-3-9h-13l-3 9h-10zm4 13-4 10h9z"/>
    </svg>'''
    with Image.open(BytesIO(resvg_py.svg_to_bytes(svg_string=wordmark, zoom=10))) as decoded:
        return decoded.convert('RGBA')


def render_cover():
    with Image.open(assets / 'studio-cover.png') as source:
        result = source.convert('RGBA')
    scale = result.width / 1160
    original = placement['feature']
    coordinates = {
        'center': tuple(round(value * scale) for value in original['center']),
        'size': tuple(round(value * scale) for value in original['size']),
        'angle': original['angle'],
    }
    overlay_mark(result, pilla_mark(), coordinates)
    left, top, right, bottom = result.getchannel('A').point(lambda value: 255 if value > 6 else 0).getbbox()
    result = result.crop((left - 24, top - 24, right + 24, bottom + 24))
    result.save(target / 'cover-pilla.webp', quality=94, method=6)


def main():
    target.mkdir(exist_ok=True)
    if sys.argv[1:] == ['--cover']:
        render_cover()
        return
    marks = {}
    for product in products():
        name, logo = product['id'], product['logo']
        if logo not in marks:
            marks[logo] = svg_mark(logo)
        mark = marks[logo]
        render('chip', product['tone'], name, mark)
        if name in feature_tones:
            render('feature', feature_tones[name], name, mark)

    mark = pilla_mark()
    render('chip', 'peach', 'pilla', mark)
    render('chip', 'gold', 'pilla-gold', mark)
    render('feature', 'peach', 'pilla', mark)


if __name__ == '__main__':
    main()

