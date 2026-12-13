// 中文扫描页：不同宽度/语言组合识别出多少字
import { _electron as electron } from 'playwright-core';
import path from 'node:path';
import { prepareProfile, profileArgs } from './profile.mjs';

delete process.env.ELECTRON_RUN_AS_NODE;
const PROFILE = prepareProfile('scan-cn-quality');
const app = await electron.launch({ args: profileArgs(PROFILE), cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 25000 });
const out = await page.evaluate(async (p) => {
  const [imported] = await window.margin.readDropped([p]);
  const article = await window.margin.articles.create({ title: imported.title, paragraphs: imported.paragraphs, source: imported.name, pages: imported.pages, kind: imported.kind, pdfFile: imported.pdfFile });
  const payload = await window.margin.pdfData(article.id);
  const doc = await window.__marginPdf.openPdf(payload.data);
  const pdfPage = await doc.getPage(1);
  const results = [];
  for (const [lang, width] of [['eng+chi_sim', 1600], ['eng+chi_sim', 2400], ['chi_sim', 2400]]) {
    const base = pdfPage.getViewport({ scale: 1 });
    const scale = width / base.width;
    const viewport = pdfPage.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await pdfPage.render({ canvasContext: ctx, viewport }).promise;
    const blob = await new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
    const started = Date.now();
    const result = await window.margin.ocrPage({ articleId: article.id, page: 100 + results.length, image: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height, lang });
    const text = (result.words || []).map((w) => w.text).join(' ');
    results.push({ lang, width, ms: Date.now() - started, words: (result.words || []).length, chars: text.replace(/\s/g, '').length, head: text.slice(0, 70) });
  }
  return { articleId: article.id, results };
}, path.resolve('test-pdfs/cn-scanned.pdf'));
console.log(JSON.stringify(out.results, null, 1));
await app.close();
