#!/usr/bin/env node
/**
 * Drive the running Nimbalyst renderer over the Chrome DevTools Protocol.
 * Dev mode exposes CDP on 127.0.0.1:9222.
 *
 *   node cdp.mjs open-board [out.png]   open the Foreman panel, wait for it, shoot
 *   node cdp.mjs eval <file.js> [png]   evaluate a JS file in the page
 *   node cdp.mjs shot <out.png>         screenshot whatever is on screen
 *   node cdp.mjs reload                 reload the renderer
 */
const [, , cmd, arg1, arg2] = process.argv;

const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const page = list.find((t) => t.type === 'page' && t.title === 'Nimbalyst');
if (!page) {
  console.error('Nimbalyst page not found. Is the app running with CDP on 9222?');
  process.exit(1);
}

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const myId = ++id;
    const onMessage = (e) => {
      const d = JSON.parse(e.data);
      if (d.id === myId) {
        ws.removeEventListener('message', onMessage);
        resolve(d.result);
      }
    };
    ws.addEventListener('message', onMessage);
    ws.send(JSON.stringify({ id: myId, method, params }));
  });

const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result?.value;
};

const shoot = async (out) => {
  await new Promise((r) => setTimeout(r, 800));
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  const { writeFileSync } = await import('node:fs');
  writeFileSync(out, Buffer.from(data, 'base64'));
  console.log('screenshot ->', out);
};

// Waits for the button and for the board to actually mount, so a slow hydrate
// does not produce a screenshot of a skeleton.
const OPEN_BOARD = `(async () => {
  const findBtn = () => [...document.querySelectorAll('button,[role="button"]')]
    .find(b => (b.getAttribute('title') || b.getAttribute('aria-label') || '').trim() === 'Foreman');
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline && !findBtn()) await new Promise(r => setTimeout(r, 500));
  const btn = findBtn();
  if (!btn) return { ok: false, reason: 'no Foreman button in the gutter' };
  btn.click();
  const d2 = Date.now() + 15000;
  while (Date.now() < d2 && !document.querySelector('.foreman-root')) {
    await new Promise(r => setTimeout(r, 300));
  }
  return {
    ok: true,
    tickets: document.querySelectorAll('.foreman-ticket').length,
    malformed: document.querySelectorAll('.foreman-ticket[data-malformed="true"]').length,
    banner: document.querySelector('.foreman-banner')?.textContent?.trim() || null,
    stamps: [...document.querySelectorAll('.foreman-stamp')].map(s => s.textContent),
  };
})()`;

try {
  if (cmd === 'open-board') {
    console.log(JSON.stringify(await evaluate(OPEN_BOARD), null, 2));
    if (arg1) await shoot(arg1);
  } else if (cmd === 'eval') {
    const { readFileSync } = await import('node:fs');
    console.log(JSON.stringify(await evaluate(readFileSync(arg1, 'utf8')), null, 2));
    if (arg2) await shoot(arg2);
  } else if (cmd === 'shot') {
    await shoot(arg1);
  } else if (cmd === 'reload') {
    await evaluate('location.reload()');
    console.log('reloading');
  } else {
    console.error('usage: cdp.mjs open-board|eval|shot|reload');
    process.exit(1);
  }
} finally {
  ws.close();
}
