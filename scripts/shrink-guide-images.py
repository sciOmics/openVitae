"""Shrink the user guide's screenshots: a 256-colour palette keeps them sharp at under half the
size. frontend/e2e/docs-screenshots.spec.ts runs it after taking them:

    uv run --no-project --with pillow==11.3.0 python scripts/shrink-guide-images.py <folder>
"""

import sys
from pathlib import Path

from PIL import Image

for path in sorted(Path(sys.argv[1]).glob("*.png")):
    image = Image.open(path).convert("RGB")
    palette = image.quantize(256, Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    palette.save(path, optimize=True)
