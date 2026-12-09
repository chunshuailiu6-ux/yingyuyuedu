import { _electron as electron } from 'playwright-core';

delete process.env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ args: ['.'], cwd: process.cwd(), timeout: 60000 });
const page = await app.firstWindow();
await page.waitForSelector('.rail', { timeout: 20000 });
await page.waitForTimeout(1200);

const count = await page.locator('.card').count();
for (let i = 0; i < count; i += 1) {
  await page.locator('.card').nth(i).click();
  await page.waitForSelector('.article-body .sent', { timeout: 30000 });
  await page.waitForTimeout(9000);
  const state = await page.evaluate(() => {
    const en = [...document.querySelectorAll('.article-body p.sent')].map((el) => el.textContent.trim());
    const zh = [...document.querySelectorAll('.article-body p.sent-zh')].map((el) => el.textContent.trim());
    return {
      title: document.querySelector('.article-title')?.textContent,
      sub: document.querySelector('.reader-sub')?.textContent?.replace(/\s+/g, ' '),
      sentences: en.length,
      zhFilled: zh.filter(Boolean).length,
      cjkInEnglish: en.filter((s) => /[\u4e00-\u9fff]/.test(s)).length,
      sampleEn: en[0]?.slice(0, 60),
      sampleZh: zh[0]?.slice(0, 40),
    };
  });
  console.log(JSON.stringify(state));
  await page.locator('.reader-top .icon-btn').first().click();
  await page.waitForTimeout(900);
}
await app.close();
