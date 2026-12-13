import pymupdf as fitz

src = fitz.open("test-pdfs/print-article.pdf")
page = src[0]
pix = page.get_pixmap(dpi=200)
pix.save("test-pdfs/scan-page1.png")

# 造一个纯图片版 PDF（没有任何文字层）
out = fitz.open()
for i in range(min(2, src.page_count)):
    p = src[i]
    png = "test-pdfs/scan-page%d.png" % (i + 1)
    p.get_pixmap(dpi=200).save(png)
    np_ = out.new_page(width=p.rect.width, height=p.rect.height)
    np_.insert_image(np_.rect, filename=png)
out.save("test-pdfs/scanned.pdf")
print("pages:", out.page_count, "size:", round(len(open("test-pdfs/scanned.pdf","rb").read())/1024), "KB")
print("png:", pix.width, "x", pix.height)
