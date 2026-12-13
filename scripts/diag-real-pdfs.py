import pymupdf as fitz, os
base = os.path.join(os.environ['APPDATA'], 'Margin', 'data', 'pdfs')
for name in ['c73c5e67-9378-4484-870d-fe180bf2a637.pdf', '195473a3-0862-4b03-8f39-d356fb8e9ff2.pdf']:
    path = os.path.join(base, name)
    doc = fitz.open(path)
    print(name[:8], '页数', len(doc))
    for i, page in enumerate(doc):
        text = page.get_text()
        imgs = page.get_images(full=True)
        cover = 0.0
        for img in imgs:
            for rect in page.get_image_rects(img[0]):
                cover = max(cover, (rect.width * rect.height) / (page.rect.width * page.rect.height))
        fonts = {f[3] for f in page.get_fonts(full=True)}
        print(f'  p{i+1}: 字 {len(text.strip()):5d} 图 {len(imgs)} 覆盖 {cover:.2f} 字体 {len(fonts)} {list(fonts)[:2]}')
