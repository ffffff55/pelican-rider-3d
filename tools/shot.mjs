// 用 Chrome DevTools Protocol 截图 + 抓控制台报错
// 用法: node tools/shot.mjs <url> <out.png> [waitMs] [evalJs]
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';

const [url, out, waitMsArg = '3500', evalJs = '', wArg = '1440', hArg = '900', mobileArg = '0'] = process.argv.slice(2);
const waitMs = Number(waitMsArg);
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const port = 9400 + Math.floor(Math.random() * 300);
const profile = `/tmp/cdp-profile-${port}`;

const proc = spawn(CHROME, [
  '--headless=new',
  '--remote-debugging-port=' + port,
  '--window-size=1440,900',
  '--hide-scrollbars',
  '--mute-audio',
  '--no-first-run',
  '--no-default-browser-check',
  '--enable-unsafe-swiftshader',
  '--use-angle=metal',
  '--user-data-dir=' + profile,
  '--allow-file-access-from-files',
  'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });

let stderr = '';
proc.stderr.on('data', d => { stderr += d.toString(); });

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getJSON(path) {
  for (let i = 0; i < 60; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}${path}`);
      if (r.ok) return await r.json();
    } catch (e) { /* not up yet */ }
    await sleep(200);
  }
  throw new Error('chrome not reachable on ' + port);
}

const logs = [];
let ws, msgId = 0;
const pending = new Map();

function send(method, params = {}) {
  const id = ++msgId;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((res, rej) => pending.set(id, { res, rej }));
}

try {
  const targets = await getJSON('/json/list');
  let page = targets.find(t => t.type === 'page');
  if (!page) throw new Error('no page target');

  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      if (m.error) p.rej(new Error(JSON.stringify(m.error)));
      else p.res(m.result);
      return;
    }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      logs.push('EXCEPTION: ' + (d.exception?.description || d.text) + ' @' + (d.url || '') + ':' + d.lineNumber);
    }
    if (m.method === 'Runtime.consoleAPICalled') {
      logs.push(m.params.type.toUpperCase() + ': ' + m.params.args.map(a => a.value ?? a.description ?? a.type).join(' '));
    }
    if (m.method === 'Log.entryAdded') {
      const e = m.params.entry;
      if (e.level === 'error' || e.level === 'warning') logs.push(e.level.toUpperCase() + ': ' + e.text + ' ' + (e.url || ''));
    }
  };

  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  const vw = Number(wArg), vh = Number(hArg), mob = mobileArg === '1';
  await send('Emulation.setDeviceMetricsOverride', {
    width: vw, height: vh, deviceScaleFactor: mob ? 2 : 1, mobile: mob,
  });
  if (mob) {
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await send('Emulation.setEmitTouchEventsForMouse', { enabled: true, configuration: 'mobile' });
    await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
  }
  await send('Page.navigate', { url });
  await sleep(waitMs);
  const fps = await send('Runtime.evaluate', { expression: 'window.__fps || 0', returnByValue: true });
  if (evalJs) {
    const r = await send('Runtime.evaluate', { expression: evalJs, returnByValue: true, awaitPromise: true });
    logs.push('EVAL: ' + JSON.stringify(r.result?.value ?? r.result?.description ?? null));
    await sleep(1200);
  }
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  await fs.writeFile(out, Buffer.from(shot.data, 'base64'));
  console.log('fps=' + (fps.result?.value ?? '?'));
  console.log(logs.length ? logs.join('\n') : 'no console errors');
  console.log('saved ' + out);
} catch (e) {
  console.error('FAILED', e.message);
  console.error(stderr.slice(-2000));
  process.exitCode = 1;
} finally {
  try { ws && ws.close(); } catch (e) {}
  proc.kill('SIGKILL');
}
