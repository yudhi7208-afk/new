"""Regenerate the local Latin Manrope faces: python scripts/prepare-manrope.py

Build dependency: fonttools[woff] (tested with FontTools 4.65). Uses only the
original local TTFs; no font download and no changes to the full fallback faces.
"""

from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont


FONTS = Path(__file__).resolve().parents[1] / "public" / "assets" / "fonts"


def build():
    sources = {}
    for path in FONTS.glob("*.ttf"):
        with TTFont(path, lazy=True) as font:
            if font["name"].getBestFamilyName() != "Manrope":
                continue
            weight = font["OS/2"].usWeightClass
            if weight in sources:
                raise ValueError(f"Multiple Manrope sources for {weight}")
            sources[weight] = path
    if set(sources) != {400, 500, 600, 700, 800}:
        raise ValueError("Expected five local Manrope weights (400–800)")

    # Match the two unicode-range groups in the theme's main.css. Keep Latin-1,
    # punctuation, currency, arrows and common symbols in the initial downloads.
    latin = set(range(0x100)) | set(range(0x2000, 0x2300)) | {0x25CA, 0xFB01, 0xFB02}
    fallback = set(range(0x100, 0x1F00)) | set(range(0xE000, 0xE010))
    for weight, path in sorted(sources.items()):
        with TTFont(path, recalcTimestamp=False) as font:
            points = set(font.getBestCmap())
            if points - latin - fallback:
                raise ValueError("Update CSS ranges for new Manrope glyphs")
            job = subset.Subsetter()
            job.populate(unicodes=points & latin)
            job.subset(font)
            font.flavor = "woff2"
            output = FONTS / f"manrope-latin-{weight}.woff2"
            font.save(output)
        with TTFont(output) as result:
            if set(result.getBestCmap()) != points & latin or result["OS/2"].usWeightClass != weight:
                raise ValueError(f"Invalid subset for {weight}")
        print(f"{output.name}: {output.stat().st_size} bytes")


if __name__ == "__main__":
    build()
