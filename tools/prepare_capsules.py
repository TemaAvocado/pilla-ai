from pathlib import Path

from PIL import Image

assets = Path(__file__).resolve().parents[1] / 'frontend' / 'assets'

variants = sorted([*assets.glob('feature-*.png'), *assets.glob('chip-*.png')])
for source in variants:
    with Image.open(source) as render:
        render.save(source.with_suffix('.webp'), quality=91, method=6)
