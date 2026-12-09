"""Coarse visual check without human eyes: colour blocks + luminance ASCII."""
import sys
from PIL import Image

W = 84
chars = " .:-=+*#%@"


def analyze(path):
    img = Image.open(path).convert("RGB")
    w, h = img.size
    print(f"\n=== {path}  {w}x{h} ===")

    # region colours
    regions = {
        "titlebar": (4, 4, w - 4, 34),
        "rail": (4, 60, 220, h - 80),
        "stage-top": (260, 50, w - 20, 80),
        "stage-left": (250, 200, 300, 400),
        "center": (w // 3, h // 3, 2 * w // 3, 2 * h // 3),
    }
    for name, box in regions.items():
        crop = img.crop(box)
        colors = crop.resize((1, 1), Image.LANCZOS).getpixel((0, 0))
        print(f"  {name:11s} avg rgb={colors}")

    # luminance ascii
    aspect = 2.1
    sh = max(1, int(W / aspect * h / w))
    small = img.convert("L").resize((W, sh), Image.LANCZOS)
    px = small.load()
    print("  " + "-" * W)
    for y in range(sh):
        row = "".join(chars[min(len(chars) - 1, (255 - px[x, y]) * len(chars) // 256)] for x in range(W))
        print("  " + row)
    print("  " + "-" * W)

    # ink coverage in the main reading column
    col = img.crop((int(w * 0.32), int(h * 0.3), int(w * 0.68), int(h * 0.85))).convert("L")
    hist = col.histogram()
    dark = sum(hist[:110]) / max(1, sum(hist))
    print(f"  dark pixel ratio in column: {dark:.3f}")


for p in sys.argv[1:]:
    analyze(p)
