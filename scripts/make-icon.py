from PIL import Image, ImageDraw, ImageFont
import os

SIZE = 512
paper = (250, 245, 234, 255)
ink = (27, 23, 16, 255)
verm = (196, 68, 43, 255)

img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

# rounded paper card
pad = 26
radius = 58
d.rounded_rectangle([pad, pad, SIZE - pad, SIZE - pad], radius=radius, fill=paper, outline=ink, width=14)

# skewed highlighter bar near the bottom
bar_top = int(SIZE * 0.66)
bar_bottom = int(SIZE * 0.80)
d.polygon(
    [
        (pad + 54, bar_top + 12),
        (SIZE - pad - 54, bar_top - 16),
        (SIZE - pad - 54, bar_bottom - 16),
        (pad + 54, bar_bottom + 12),
    ],
    fill=verm,
)

# serif M
font = None
for candidate in [r"C:\Windows\Fonts\georgiab.ttf", r"C:\Windows\Fonts\timesbd.ttf"]:
    if os.path.exists(candidate):
        font = ImageFont.truetype(candidate, 260)
        break
if font is None:
    font = ImageFont.load_default()

text = "M"
bbox = d.textbbox((0, 0), text, font=font)
w = bbox[2] - bbox[0]
h = bbox[3] - bbox[1]
d.text(((SIZE - w) / 2 - bbox[0], (SIZE * 0.40) - h / 2 - bbox[1]), text, font=font, fill=ink)

os.makedirs("build", exist_ok=True)
img.save("build/icon.png")
img.resize((256, 256), Image.LANCZOS).save(
    "build/icon.ico", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
)
print("icon written")
