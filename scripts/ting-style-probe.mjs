// 读「每日英语听力」文章页真实排版：DOM 结构 + 计算样式。
const PORT = 9222;

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = targets.find((t) => t.type === 'webview' && /tmp\/temp\/index\.html/.test(t.url));
if (!page) {
  console.log('targets:', targets.map((t) => `${t.type} ${t.url.slice(0, 60)}`));
  throw new Error('article webview not found');
}
console.log('target:', page.title);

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

const info = await evaluate(`(() => {
  const pick = (el, props) => {
    if (!el) return null;
    const cs = getComputedStyle(el);
    const out = {};
    for (const p of props) out[p] = cs[p];
    const r = el.getBoundingClientRect();
    out.rect = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
    out.text = (el.innerText || '').trim().slice(0, 60);
    return out;
  };
  const props = ['fontSize','lineHeight','fontFamily','fontWeight','color','marginTop','marginBottom','marginLeft','marginRight','paddingTop','paddingBottom','paddingLeft','paddingRight','textIndent','letterSpacing','wordSpacing','textAlign','maxWidth','width','display','borderLeft'];
  const article = document.querySelector('#article');
  const p = article.querySelector('p.paragraph');
  const sentence = p ? p.querySelector('.sentence') : null;
  const chinese = p ? p.querySelector('.chinese') : null;
  const h1 = document.querySelector('#article h1');
  const wrap = document.querySelector('.wrap');
  return {
    viewport: { w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio },
    bodyClass: document.body.className,
    children: article ? [...article.children].slice(0, 6).map((c) => c.tagName + '.' + c.className) : null,
    wrap: pick(wrap, props),
    article: pick(article, props),
    h1: pick(h1, props),
    paragraph: pick(p, props),
    sentence: pick(sentence, props),
    sentenceHTML: sentence ? sentence.innerHTML.slice(0, 300) : null,
    chinese: pick(chinese, props),
    chineseHTML: chinese ? chinese.innerHTML.slice(0, 200) : null,
    firstParagraphChildren: p ? [...p.children].map((c) => c.tagName + '.' + c.className + ' :: ' + (c.innerText||'').trim().slice(0,40)) : null,
  };
})()`);

console.log(JSON.stringify(info, null, 2));

// 中英文之间的垂直间距
const gaps = await evaluate(`(() => {
  const ps = [...document.querySelectorAll('#article p.paragraph')].slice(0, 4);
  return ps.map((p) => {
    const en = p.querySelector('.sentence');
    const cn = p.querySelector('.chinese') || p.querySelector('.trans');
    if (!en) return null;
    const eb = en.getBoundingClientRect();
    const cb = cn ? cn.getBoundingClientRect() : null;
    const pb = p.getBoundingClientRect();
    return {
      paraTop: Math.round(pb.top),
      paraHeight: Math.round(pb.height),
      enHeight: Math.round(eb.height),
      cnHeight: cb ? Math.round(cb.height) : null,
      enToCn: cb ? Math.round(cb.top - eb.bottom) : null,
      paraGap: null,
    };
  });
})()`);
console.log('gaps:', JSON.stringify(gaps, null, 1));
console.log('para margins:', await evaluate(`(() => {
  const ps = [...document.querySelectorAll('#article p.paragraph')].slice(0, 3);
  return ps.map((p) => { const cs = getComputedStyle(p); return cs.marginTop + ' / ' + cs.marginBottom + ' / lineheight ' + cs.lineHeight + ' / font ' + cs.fontSize; });
})()`));
ws.close();
process.exit(0);
