import pymupdf as fitz

doc = fitz.open()
page = doc.new_page(width=595, height=842)
page.insert_text((72, 100), "2020 年全国硕士研究生招生考试", fontsize=20, fontname="china-s")
page.insert_text((72, 140), "英语（一）试题", fontsize=16, fontname="china-s")
y = 190
lines = [
    "第一部分 完形填空",
    "阅读下面的短文，从每题所给的四个选项中选出最佳答案。",
    "人们常说，语言是思维的边界。",
    "但真正决定阅读速度的，是眼睛回到同一行的次数。",
    "本题共二十分，每题二分。",
]
for text in lines:
    page.insert_text((72, y), text, fontsize=12, fontname="china-s")
    y += 28
doc.save("test-pdfs/cn-text.pdf")

# 转成纯图片扫描件
src = fitz.open("test-pdfs/cn-text.pdf")
out = fitz.open()
p = src[0]
p.get_pixmap(dpi=200).save("test-pdfs/cn-scan.png")
np_ = out.new_page(width=p.rect.width, height=p.rect.height)
np_.insert_image(np_.rect, filename="test-pdfs/cn-scan.png")
out.save("test-pdfs/cn-scanned.pdf")
print("ok", round(len(open("test-pdfs/cn-scanned.pdf","rb").read())/1024), "KB")
