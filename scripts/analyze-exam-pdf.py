import pymupdf as fitz

doc = fitz.open(r"C:\Users\29120\AppData\Local\Temp\exam.pdf")
page = doc[1]
d = page.get_text("rawdict")
blocks = d["blocks"]
chars = []
for b in blocks:
    for line in b.get("lines", []):
        for span in line["spans"]:
            for ch in span["chars"]:
                chars.append((ch["c"], ch["origin"][0], ch["origin"][1], span["size"]))
print("页面字符数:", len(chars))
print("前 40 个字符与横坐标:")
prev = None
for c, x, y, size in chars[:40]:
    gap = None if prev is None else round(x - prev, 2)
    print(f"  {c!r} x={x:.2f} y={y:.2f} size={size:.1f} gap={gap}")
    prev = x
spans = []
for b in blocks:
    for line in b.get("lines", []):
        for span in line["spans"]:
            spans.append(span["text"][:40])
print("span 数:", len(spans))
print("前 5 个 span:", spans[:5])
