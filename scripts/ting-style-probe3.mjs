const PORT = 9222;
const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = targets.find((t) => t.type === 'webview' && /tmp\/temp\/index\.html/.test(t.url));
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
  JSON.stringify(
    await evaluate(`(() => {
  const pick = (el, props) => {
    if (!el) return null;
    const cs = getComputedStyle(el);
    const out = {};
    for (const p of props) out[p] = cs[p];
    const r = el.getBoundingClientRect();
    out.rect = [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)];
    out.text = (el.innerText || '').trim().slice(0, 60);
    return out;
  };
  const props = ['fontSize','lineHeight','color','marginTop','marginBottom','paddingTop','paddingLeft','display','opacity','textAlign','fontFamily','borderLeft'];
  const first = document.querySelector('#article p.paragraph');
  const cn = document.querySelector('#article .chinese');
  return {
    paraHTML: first ? first.outerHTML.slice(0, 700) : null,
    cnParent: cn ? cn.parentElement.tagName + '.' + cn.parentElement.className : null,
    cnPrev: cn ? (cn.previousElementSibling ? cn.previousElementSibling.tagName + '.' + cn.previousElementSibling.className : null) : null,
    cn: pick(cn, props),
    cnRect: cn ? [Math.round(cn.getBoundingClientRect().x), Math.round(cn.getBoundingClientRect().y)] : null,
    bodyHide: getComputedStyle(document.body).getPropertyValue('--hide-chinese'),
    bodyClass: document.body.className,
    secondParaHTML: document.querySelectorAll('#article p.paragraph')[1]?.outerHTML.slice(0, 500) || null,
  };
})()`),
    null,
    1
  )
);
ws.close();
process.exit(0);
