import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
delete process.env.ELECTRON_RUN_AS_NODE;
const dir = process.env.APPDATA + '/Margin/data';
const favs = JSON.parse(fs.readFileSync(dir + '/favorites.json', 'utf8'));
console.log('favorites on disk:', favs.map((f) => f.term + ' => ' + (f.translation || '').slice(0, 20)));
const files = fs.readdirSync(dir + '/articles');
for (const f of files) {
  const a = JSON.parse(fs.readFileSync(dir + '/articles/' + f, 'utf8'));
  console.log('article:', a.title, '| highlights:', a.highlights.length, '| notes:', a.highlights.filter((h) => h.note).length, '| progress:', a.progress?.toFixed?.(3));
}
const app = await electron.launch({ args: ['.'], cwd: process.cwd() });
const page = await app.firstWindow();
await page.waitForSelector('.rail');
await page.locator('.card').nth(2).click();
await page.waitForSelector('mark.hl', { timeout: 8000 });
console.log('marks rendered:', await page.locator('mark.hl').count(), '| note dots:', await page.locator('.hl-note-dot').count());
await page.locator('.rail-nav .nav-item').nth(2).click();
await page.waitForTimeout(1200);
console.log('notes view items:', await page.locator('.note-item').count(), '| groups:', await page.locator('.notes-group').count());
await app.close();
