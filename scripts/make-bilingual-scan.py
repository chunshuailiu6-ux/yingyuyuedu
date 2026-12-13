import pymupdf as fitz
src = fitz.open('test-pdfs/bilingual.pdf')
out = fitz.open()
for page in src:
    pix = page.get_pixmap(dpi=200)
    p = out.new_page(width=page.rect.width, height=page.rect.height)
    p.insert_image(p.rect, pixmap=pix)
out.save('test-pdfs/bilingual-scan.pdf')
print('bilingual-scan.pdf 页', len(out))
