// 继续读「每日英语听力」文章页：分栏、行距、句子间距、元信息条。
const PORT = 9222;
const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = targets.find((t) => t.type === 'webview' && /tmp\/temp\/index\.html/.test(t.url));
if (!page) throw new Error('article webview not found');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => {
  ws.onopen = res;
  ws.onerror = rej;
});
let nextId = 1;
const pending = new Map();
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
};
const send = (method, params = {}) =>
  new Promise((res) => {
    const id = nextId++;
    pending.set(id, res);
    ws.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.result?.exceptionDetails) return { error: r.result.exceptionDetails.exception?.description };
  return r.result?.result?.value;
};

console.log(
  'layout:',
  JSON.stringify(
    await evaluate(`(() => {
  const pick = (sel, props) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const cs = getComputedStyle(el);
    const out = {};
    for (const p of props) out[p] = cs[p];
    const r = el.getBoundingClientRect();
    out.rect = [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)];
    return out;
  };
  const props = ['columnCount','columnWidth','columnGap','columnRule','fontSize','lineHeight','padding','margin','maxWidth','width','textAlign','hyphens','textJustify','wordBreak'];
  const ps = [...document.querySelectorAll('#article p.paragraph')];
  return {
    innerArticleDiv: pick('#article .article', props),
    basicInfo: pick('#article .basicInfo', ['fontSize','lineHeight','color','marginTop','marginBottom','padding','display','gap']),
    body: pick('body', ['fontSize','lineHeight','paddingRight','paddingLeft','margin']),
    paraCount: ps.length,
    paraTops: ps.slice(0, 6).map((p) => Math.round(p.getBoundingClientRect().top)),
    paraWidths: ps.slice(0, 3).map((p) => Math.round(p.getBoundingClientRect().width)),
  };
})()` ),
    null,
    1
  )
);

// 首屏能看到的句子数
console.log(
  'visible sentences:',
  await evaluate(`(() => {
  const ps = [...document.querySelectorAll('#article p.paragraph')];
  return ps.filter((p) => { const b = p.getBoundingClientRect(); return b.top >= 0 && b.bottom <= window.innerHeight; }).length;
})()`)
);

// 页面里跟「中文/译文」相关的元素
console.log(
  'translation nodes:',
  JSON.stringify(
    await evaluate(`(() => {
  const sels = ['.chinese','.trans','.dictChinese','#fullscreenChinese','.sentence .chinese'];
  const out = {};
  for (const s of sels) out[s] = document.querySelectorAll(s).length;
  return out;
})()`)
  )
);

// 工具栏/按钮文字，看看有没有「显示中文」开关
console.log(
  'controls:',
  JSON.stringify(
    await evaluate(`(() => {
  const nodes = [...document.querySelectorAll('body *')].filter((el) => {
    const t = (el.textContent || '').trim();
    return t && t.length < 12 && el.children.length === 0 && el.getBoundingClientRect().width > 0;
  });
  return [...new Set(nodes.map((n) => n.textContent.trim()))].slice(0, 60);
})()`)
  )
);
ws.close();
process.exit(0);
