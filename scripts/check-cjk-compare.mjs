import { _electron as electron } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

delete process.env.ELECTRON_RUN_AS_NODE;
const usePackaged = process.argv.includes('--packaged');
const profile = path.join(process.env.TEMP, usePackaged ? 'cmp-packed' : 'cmp-dev');
fs.rmSync(profile, { recursive: true, force: true });
fs.mkdirSync(profile, { recursive: true });
fs.cpSync(path.join(process.env.APPDATA, 'Margin', 'data'), path.join(profile, 'data'), { recursive: true });

const app = await electron.launch(
  usePackaged
    ? { executablePath: path.join(process.env.LOCALAPPDATA, 'Programs', 'Margin', 'Margin.exe'), args: [`--user-data-dir=${profile}`], timeout: 60000 }
    : { args: ['.', `--user-data-dir=${profile}`], cwd: process.cwd(), timeout: 60000 }
);
const page = await app.firstWindow();
await page.waitForSelector('.card', { timeout: 25000 });
await page.waitForTimeout(1200);
await page.locator('.card').first().click();
await page.waitForTimeout(4000);
const info = await page.evaluate(() => {
  const lines = [...document.querySelectorAll('.pdf-line')].map((el) => el.textContent);
  return {
    total: lines.length,
    withSpaceBetweenCjk: lines.filter((t) => /[\u4e00-\u9fff] [\u4e00-\u9fff]/.test(t)).length,
    samples: lines.filter((t) => /[\u4e00-\u9fff] [\u4e00-\u9fff]/.test(t)).slice(0, 6),
  };
});
console.log(usePackaged ? 'PACKAGED' : 'DEV', JSON.stringify(info, null, 0).slice(0, 900));
await app.close();
