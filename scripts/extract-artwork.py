#!/usr/bin/env python3
"""Extract the three distinct certificate artworks embedded in the original
single-file prototype (Freshman_Welcoming_Certificate_Maker__2.html) and save
them as reference-only PNGs under apps/web/public/assets/cert/original/.

Method: scan the HTML for `data:image/png;base64,` markers in file order.
The prototype embeds, in order:
  1. the coordinator edge-band pattern (a tall navy geometric strip),
  2. the coordinator watermark (the AASTU logo, shown at 8% opacity),
  3. the AASTU crest/logo three times (byte-identical copies; only the first
     is kept).

Usage (from the repo root):
    python3 scripts/extract-artwork.py [path/to/prototype.html]

The script verifies each decoded blob starts with the PNG magic bytes and
prints the SHA-256, dimensions and byte size of every file it writes.
Nothing here is used by the UI: see apps/web/public/assets/cert/original/README.md.
"""

import base64
import hashlib
import re
import struct
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = REPO_ROOT / "apps" / "web" / "public" / "assets" / "cert" / "original"

# (output filename, 1-based index among the PNG data URIs in the file)
TARGETS = [
    ("edge-background.png", 1),
    ("watermark.png", 2),
    ("crest.png", 3),
]


def png_dimensions(raw: bytes) -> tuple[int, int]:
    if raw[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("decoded blob is not a PNG")
    width, height = struct.unpack(">II", raw[16:24])
    return width, height


def main() -> int:
    prototype = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    if prototype is None:
        candidates = sorted(REPO_ROOT.parent.glob("**/Freshman_Welcoming_Certificate_Maker__2.html"))
        prototype = candidates[0] if candidates else None
    if prototype is None or not prototype.exists():
        print("error: prototype HTML file not found; pass its path as an argument", file=sys.stderr)
        return 1

    data = prototype.read_bytes()
    matches = list(re.finditer(rb"data:image/png;base64,", data))
    print(f"found {len(matches)} embedded PNG data URIs in {prototype.name}")
    if len(matches) < 3:
        print("error: expected at least 3 embedded PNGs", file=sys.stderr)
        return 1

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for filename, index in TARGETS:
        match = matches[index - 1]
        end = data.find(b'"', match.end())
        raw = base64.b64decode(data[match.end() : end])
        width, height = png_dimensions(raw)
        out_path = OUT_DIR / filename
        out_path.write_bytes(raw)
        sha = hashlib.sha256(raw).hexdigest()
        print(f"{filename}: {width}x{height}, {len(raw)} bytes, sha256 {sha}")

    # The crest is embedded three times; confirm the copies are identical.
    crest_blobs = []
    for match in matches[2:5]:
        end = data.find(b'"', match.end())
        crest_blobs.append(base64.b64decode(data[match.end() : end]))
    print(f"crest copies identical: {crest_blobs[0] == crest_blobs[1] == crest_blobs[2]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
