import pymupdf as fitz
for name in ['scanned.pdf', 'cn-scanned.pdf']:
    doc = fitz.open('test-pdfs/' + name)
    text = ''.join(page.get_text() for page in doc)
    cjk = sum(1 for ch in text if '\u4e00' <= ch <= '\u9fff')
    imgs = sum(len(page.get_images()) for page in doc)
    print(name, '页', len(doc), '字符', len(text.strip()), '汉字', cjk, '图', imgs)
    print('  开头:', text.strip()[:80].replace('\n', ' | '))
