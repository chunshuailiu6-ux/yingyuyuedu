// 安装版（1.2.8）两栏排版验收：窗口放大、字号放大都是两栏，翻页正常。
import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

delete process.env.ELECTRON_RUN_AS_NODE;
const exe = path.join(process.env.LOCALAPPDATA, 'Programs', 'Margin', 'Margin.exe');
const profile = path.join(process.env.TEMP, 'margin-installed-cols');
fs.rmSync(profile, { recursive: true, force: true });
fs.mkdirSync(profile, { recursive: true });

const app = await electron.launch({ executablePath: exe, args: [`--user-data-dir=${profile}`], timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 25000 });
await page.waitForTimeout(1200);
await page.evaluate(async (txt) => {
  const files = await window.margin.readDropped([txt]);
  for (const file of files) {
    const paragraphs = file.paragraphs || String(file.text || '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    await window.margin.articles.create({ title: paragraphs[0].slice(0, 40), paragraphs, source: 'probe' });
  }
}, path.resolve('test-pdfs/long-article.txt'));

const resize = async (w, h) => {
  await app.evaluate(({ BrowserWindow }, s) => {
    const win = BrowserWindow.getAllWindows()[0];
    win.unmaximize();
    win.setSize(s[0], s[1]);
    win.center();
  }, [w, h]);
  await page.waitForTimeout(500);
};

const open = async () => {
  await page.reload();
  await page.waitForSelector('.card', { timeout: 20000 });
  await page.locator('.card').first().click();
  await page.waitForTimeout(2600);
};

const stat = () =>
  page.evaluate(async () => {
    const scroller = document.querySelector('.reader-scroll');
    const view = scroller.getBoundingClientRect();
    const article = document.querySelector('.article');
    const cs = getComputedStyle(article);
    const padL = parseFloat(cs.paddingLeft);
    const padR = parseFloat(cs.paddingRight);
    const left = view.left + padL;
    const right = view.left + scroller.clientWidth - padR;
    const sents = [...document.querySelectorAll('.article-body p.sent')];
    const onScreen = sents.filter((el) => {
      const b = el.getBoundingClientRect();
      return b.width > 0 && b.left >= left - 1 && b.right <= right + 1 && b.top >= view.top && b.bottom <= view.bottom;
    });
    const lefts = [...new Set(sents.map((el) => Math.round(el.getBoundingClientRect().left)))].sort((a, b) => a - b);
    const stride = lefts.length > 1 ? lefts[1] - lefts[0] : 0;
    const settings = await window.margin.settings.get();
    return {
      window: `${window.innerWidth}x${window.innerHeight}`,
      rail: Boolean(document.querySelector('.rail')),
      columns: cs.columnCount,
      colWidth: stride ? Math.round(stride - parseFloat(cs.columnGap)) : null,
      fontSize: settings.fontSize,
      pairsOnScreen: onScreen.length,
      pageLabel: [...document.querySelectorAll('.reader-sub span')].map((s) => s.textContent).join(' '),
    };
  });

for (const [w, h] of [
  [1440, 900],
  [1920, 1080],
  [2560, 1440],
]) {
  await resize(w, h);
  await open();
  console.log(JSON.stringify(await stat()));
}

await resize(1920, 1080);
await page.evaluate(async () => {
  await window.margin.settings.set({ fontSize: 26 });
});
await open();
console.log('字号 26:', JSON.stringify(await stat()));

await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].maximize());
await page.waitForTimeout(1800);
console.log('最大化阅读:', JSON.stringify(await stat()));

// 翻页 + 不重复
const first = [];
for (let i = 0; i < 3; i += 1) {
  first.push(
    await page.evaluate(() => {
      const scroller = document.querySelector('.reader-scroll');
      const view = scroller.getBoundingClientRect();
      const art = getComputedStyle(document.querySelector('.article'));
      const left = view.left + parseFloat(art.paddingLeft);
      const sents = [...document.querySelectorAll('.article-body p.sent')];
      const el = sents.find((s) => {
        const b = s.getBoundingClientRect();
        return b.left >= left - 1 && b.top >= view.top;
      });
      return {
        label: [...document.querySelectorAll('.reader-sub span')].map((s) => s.textContent).join(' '),
        first: el ? el.textContent.trim().slice(0, 24) : '',
      };
    })
  );
  await page.mouse.move(1000, 600);
  await page.mouse.wheel(0, 120);
  await page.waitForTimeout(500);
}
console.log('逐屏:', JSON.stringify(first));
await page.screenshot({ path: 'shots/56-installed-128.png', timeout: 30000 });
await app.close();
