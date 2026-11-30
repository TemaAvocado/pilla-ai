"""Pack the transparent Blender turntable as a looping WebP."""

from pathlib import Path
from PIL import Image

root = Path(__file__).resolve().parents[1]
files = sorted((root / 'tools' / '.turntable-frames').glob('pilla-*.png'))
if len(files) != 144:
    raise SystemExit(f'Expected 144 rendered frames, found {len(files)}.')

frames = []
for file in files:
    with Image.open(file) as source:
        frames.append(source.convert('RGBA'))

bounds = [frame.getchannel('A').point(lambda value: 255 if value > 6 else 0).getbbox() for frame in frames]
crop = (
    max(0, min(box[0] for box in bounds) - 9),
    max(0, min(box[1] for box in bounds) - 9),
    min(frames[0].width, max(box[2] for box in bounds) + 9),
    min(frames[0].height, max(box[3] for box in bounds) + 9),
)
frames = [frame.crop(crop) for frame in frames]
artwork = root / 'frontend' / 'assets' / 'capsules'
frames[0].save(
    artwork / 'pilla-turntable.webp',
    save_all=True,
    append_images=frames[1:],
    duration=[62, 63] * 72,
    loop=0,
    quality=86,
    method=4,
    kmin=9,
    kmax=18,
)

