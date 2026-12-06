"""Trim the official Inter and Intel One Mono releases for the site.

Usage: python -I tools/fonts.py <dir with InterVariable.woff2> <dir with IntelOneMono-Regular.woff2>
Needs fonttools and brotli. Keeps every OpenType feature and Inter's
optical-size axis; limits Inter's weight axis to the weights the site
uses; keeps only the characters the site sets.
"""
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

OUT = Path(__file__).resolve().parent.parent / "public" / "fonts"
UNICODES = (
    "U+0020-007E,U+00A0-00FF,U+0131,U+0152-0153,U+02C6,U+02DA,U+02DC,"
    "U+2007-200B,U+2010-2027,U+202F,U+2030-203A,U+2044,U+20AC,U+2122,"
    "U+2190-2193,U+2212,U+2264-2265,U+2713,U+00D7"
)


def trim(src: Path, dest: Path, axes=None):
    font = TTFont(src)
    options = subset.Options()
    options.layout_features = ["*"]
    options.flavor = "woff2"
    options.name_IDs = ["*"]
    options.notdef_outline = True
    sub = subset.Subsetter(options)
    sub.populate(unicodes=subset.parse_unicodes(UNICODES))
    sub.subset(font)
    if axes:
        font = instancer.instantiateVariableFont(font, axes)
    OUT.mkdir(parents=True, exist_ok=True)
    font.flavor = "woff2"
    font.save(dest)
    print(dest.name, dest.stat().st_size, "bytes")


if __name__ == "__main__":
    inter_dir, mono_dir = map(Path, sys.argv[1:3])
    trim(inter_dir / "InterVariable.woff2", OUT / "inter.woff2", {"wght": (400, 650)})
    trim(mono_dir / "IntelOneMono-Regular.woff2", OUT / "intel-one-mono.woff2")
