// 通过 CDP 接上正在运行的「每日英语听力」，看它的文章页排版。
const PORT = 9222;

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
for (const t of targets) {
  console.log(t.type, '|', t.title, '|', t.url.slice(0, 90));
}

const page = targets.find((t) => t.type === 'page' && /ting|eusoft|index/i.test(t.url)) ||
  targets.find((t) => t.type === 'page');
if (!page) throw new Error('no page target');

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
  const r = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
  });
  if (r.result?.exceptionDetails) {
    return { error: r.result.exceptionDetails.exception?.description || 'eval error' };
  }
  return r.result?.result?.value;
};

console.log('url:', await evaluate('location.href'));
console.log('title:', await evaluate('document.title'));
console.log('text:', JSON.stringify(await evaluate('document.body.innerText.slice(0, 700)')));
globalThis.__cdp = { send, evaluate, ws };
await import('./ting-inspect-step.mjs').catch((err) => console.log('no step:', err.message));
