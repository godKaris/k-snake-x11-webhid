import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { COMMAND, FILTERS, isSupportedDevice, selectPreferredDevice } from '../protocol.mjs';
// Runs the actual page logic against synthetic DOM/HID stubs; never grants or opens real hardware.
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const source = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1]
  .replace(/^import .* from '\.\/protocol\.mjs';\s*$/m, '');
function device(name, { supported = true, fail = false, wired = false, battery = 37 } = {}) {
  return { productName: name, vendorId: supported ? (wired ? 0xa8a4 : 0xa8a5) : 0x1234, productId: 0x2255,
    collections: [{ usagePage: 0xff01, usage: 0x10 }], opens: 0, closes: 0, queries: 0, fail, battery };
}
function mount({ granted = [], manual = [], listError = false, queryError = false } = {}) {
  const elements = new Map(), calls = { get: 0, request: 0 }, windowEvents = {}, hidEvents = {};
  const getElement = id => {
    if (!elements.has(id)) elements.set(id, { textContent: '', dataset: {}, checked: false, disabled: false,
      handlers: {}, addEventListener(type, fn) { this.handlers[type] = fn; } });
    return elements.get(id);
  };
  class SyntheticReader {
    constructor(d) { this.device = d; }
    async open() { this.device.opens++; await this.device.openGate; if (this.device.fail) throw new Error('synthetic permission failure'); }
    async close() { this.device.closes++; }
    async query(command) {
      this.device.queries++;
      await this.device.queryGate;
      if (queryError) throw new Error('synthetic mouse sleeping');
      const values = { [COMMAND.BATTERY]: { percent: this.device.battery, charging: false },
        [COMMAND.CONFIG]: { stages: [800, 1200], activeStage: 1, dpi: 800, pollingRateHz: 125 },
        [COMMAND.VERSION]: { version: '0.0.1' } };
      return { value: values[command], raw: 'synthetic-test-only', receivedAt: new Date().toISOString() };
    }
  }
  const window = { isSecureContext: true, addEventListener(type, handler) { windowEvents[type] = handler; } };
  const navigator = { hid: { async getDevices() { calls.get++; if (listError) throw new Error('synthetic enumeration failure'); return granted; },
    async requestDevice() { calls.request++; return manual; },
    addEventListener(type, handler) { hidEvents[type] = handler; } } };
  vm.runInNewContext(source, { window, navigator, document: { hidden: false, getElementById: getElement, addEventListener() {} },
    COMMAND, FILTERS, isSupportedDevice, selectPreferredDevice, ReadonlyMouse: SyntheticReader, structuredClone, setInterval, clearInterval,
    console, Date }, { filename: 'index.html inline module (synthetic test)' });
  return { window, calls, getElement, windowEvents, emitHid(type, device) { hidEvents[type]({ device }); } };
}
async function waitFor(condition) {
  const end = Date.now() + 1000;
  while (!condition()) { if (Date.now() > end) throw new Error('Synthetic page test timed out'); await new Promise(setImmediate); }
}
test('page load connects only first granted matching device, no chooser, manual button remains enabled', async () => {
  const bad = device('unrelated', { supported: false }), first = device('first'), second = device('second');
  const app = mount({ granted: [bad, first, second] });
  await waitFor(() => app.window.mouseInspector.getSnapshot().connection === 'responding');
  assert.equal(first.opens, 1); assert.equal(second.opens, 0); assert.equal(bad.opens, 0);
  assert.equal(app.calls.get, 1); assert.equal(app.calls.request, 0);
  assert.equal(app.window.mouseInspector.getSnapshot().receiver.productName, 'first');
  assert.equal(app.getElement('connect').disabled, false);
  assert.equal(app.getElement('connection-state').dataset.state, 'connected');
  assert.equal(app.getElement('state-text').textContent, '已连接 · 2.4GHz · 参数已更新');
});
test('no previously granted mouse waits for a manual user action without showing chooser', async () => {
  const d = device('manual'); const app = mount({ manual: [d] });
  await waitFor(() => app.getElement('message').textContent.includes('未找到已授权'));
  assert.equal(app.calls.request, 0); assert.equal(app.getElement('connect').disabled, false);
  app.getElement('connect').handlers.click();
  await waitFor(() => app.window.mouseInspector.getSnapshot().connection === 'responding');
  assert.equal(app.calls.request, 1); assert.equal(d.opens, 1);
});
test('automatic permission failure leaves manual retry available', async () => {
  const app = mount({ granted: [device('denied', { fail: true })] });
  await waitFor(() => app.getElement('state-text').textContent === '连接失败');
  assert.equal(app.getElement('connect').disabled, false);
  assert.equal(app.calls.request, 0);
  assert.equal(app.window.mouseInspector.getSnapshot().connection, 'disconnected');
  assert.equal(app.getElement('connection-state').dataset.state, 'error');
});
test('canceling manual selection preserves the established connection', async () => {
  const d = device('existing'), app = mount({ granted: [d], manual: [] });
  await waitFor(() => app.window.mouseInspector.getSnapshot().connection === 'responding');
  app.getElement('connect').handlers.click();
  await waitFor(() => app.getElement('message').textContent.includes('原有连接保持'));
  assert.equal(d.closes, 0); assert.equal(d.opens, 1);
  assert.equal(app.window.mouseInspector.getSnapshot().connection, 'responding');
});
test('manual selection can switch devices, and explicit disconnect does not auto-reconnect', async () => {
  const a = device('old'), b = device('new'), app = mount({ granted: [a], manual: [b] });
  await waitFor(() => app.window.mouseInspector.getSnapshot().connection === 'responding');
  app.getElement('connect').handlers.click();
  await waitFor(() => app.window.mouseInspector.getSnapshot().receiver?.productName === 'new'
    && app.window.mouseInspector.getSnapshot().connection === 'responding');
  assert.equal(a.closes, 1); assert.equal(b.opens, 1);
  app.getElement('disconnect').handlers.click();
  await waitFor(() => app.getElement('message').textContent.includes('连接已断开'));
  assert.equal(b.closes, 1); assert.equal(app.calls.get, 1);
  assert.equal(app.window.mouseInspector.getSnapshot().connection, 'disconnected');
});
test('getDevices rejection does not fall back to an unauthorized automatic chooser', async () => {
  const app = mount({ listError: true });
  await waitFor(() => app.getElement('state-text').textContent === '连接失败');
  assert.equal(app.calls.request, 0); assert.equal(app.getElement('connect').disabled, false);
});

test('an open receiver with no valid replies shows warning, not a falsely online mouse', async () => {
  const app = mount({ granted: [device('sleeping')], queryError: true });
  await waitFor(() => app.window.mouseInspector.getSnapshot().connection === 'receiver-open-no-valid-reply');
  assert.equal(app.getElement('connection-state').dataset.state, 'warning');
  assert.equal(app.getElement('state-text').textContent, '接收器已连接 · 鼠标暂无响应');
  assert.equal(app.getElement('battery').textContent, '未知');
  assert.equal(app.getElement('connect').disabled, false);
});
test('back/forward cache restoration automatically reconnects, initial pageshow does not duplicate', async () => {
  const d = device('returning'), app = mount({ granted: [d] });
  await waitFor(() => app.window.mouseInspector.getSnapshot().connection === 'responding');
  await app.windowEvents.pageshow({ persisted: false });
  assert.equal(app.calls.get, 1);
  app.windowEvents.pagehide();
  assert.equal(app.window.mouseInspector.getSnapshot().connection, 'disconnected');
  await app.windowEvents.pageshow({ persisted: true });
  assert.equal(app.calls.get, 2); assert.equal(d.opens, 2); assert.equal(d.closes, 1);
  assert.equal(app.window.mouseInspector.getSnapshot().connection, 'responding');
  assert.equal(app.getElement('connection-state').dataset.state, 'connected');
  assert.equal(app.calls.request, 0);
});

test('wired device is preferred over receiver and source is explicitly displayed', async () => {
  const wireless = device('USB Receiver'), wired = device('USB MOUSE', { wired: true });
  const app = mount({ granted: [wireless, wired] });
  await waitFor(() => app.window.mouseInspector.getSnapshot().connection === 'responding');
  assert.equal(wired.opens, 1); assert.equal(wireless.opens, 0);
  assert.equal(app.getElement('data-source').textContent, 'USB 有线直连');
  assert.equal(app.getElement('state-text').textContent, '已连接 · USB 有线 · 参数已更新');
  assert.equal(app.getElement('charging').textContent, '设备未报告充电');
});
test('receiver readings warn about caching rather than proving current charge state', async () => {
  const app = mount({ granted: [device('USB Receiver')] });
  await waitFor(() => app.window.mouseInspector.getSnapshot().connection === 'responding');
  assert.equal(app.getElement('data-source').textContent, '2.4GHz 无线接收器');
  assert.match(app.getElement('battery-warning').textContent, /缓存电量/);
  assert.equal(app.getElement('charging').textContent, '设备未报告充电');
});
test('automatic refresh is enabled in the real page markup', () => {
  assert.match(html, /id="auto-refresh" checked/);
});

function respondsFrom(app, device) {
  const { connection, receiver } = app.window.mouseInspector.getSnapshot();
  return connection === 'responding' && receiver?.productName === device.productName;
}
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}
test('hot-plug switches wireless → authorized wired → wireless and resets readings by source', async () => {
  const wireless = device('receiver', { battery: 62 });
  const wired = device('wired', { wired: true, battery: 91 });
  const granted = [wireless], app = mount({ granted });
  await waitFor(() => respondsFrom(app, wireless));
  assert.equal(app.getElement('battery').textContent, '62%');
  granted.push(wired);
  app.emitHid('connect', wired);
  await waitFor(() => respondsFrom(app, wired));
  assert.equal(app.getElement('battery').textContent, '91%');
  assert.equal(app.getElement('data-source').textContent, 'USB 有线直连');
  assert.equal(wireless.closes, 1);
  granted.pop();
  app.emitHid('disconnect', wired);
  assert.equal(app.window.mouseInspector.getSnapshot().readings.battery.stale, true);
  await waitFor(() => respondsFrom(app, wireless));
  assert.equal(app.getElement('battery').textContent, '62%');
  assert.equal(app.getElement('data-source').textContent, '2.4GHz 无线接收器');
  assert.equal(wired.closes, 1);
  assert.equal(app.calls.request, 0);
});
test('a preferred device that cannot be opened does not replace the existing working receiver', async () => {
  const wireless = device('receiver'), wired = device('USB MOUSE', { wired: true, fail: true });
  const granted = [wireless], app = mount({ granted });
  await waitFor(() => respondsFrom(app, wireless));
  granted.push(wired);
  app.emitHid('connect', wired);
  await waitFor(() => app.getElement('message').textContent.includes('已保留当前连接'));
  assert.equal(wired.opens, 1);
  assert.equal(wireless.opens, 1);
  assert.equal(wireless.closes, 0);
  assert.equal(app.getElement('connection-state').dataset.state, 'connected');
});
test('initial scan falls back to wireless if the already authorized wired device cannot open', async () => {
  const wired = device('denied wired', { wired: true, fail: true }), wireless = device('receiver');
  const app = mount({ granted: [wired, wireless] });
  await waitFor(() => respondsFrom(app, wireless));
  assert.equal(wired.opens, 1);
  assert.equal(wireless.opens, 1);
  assert.equal(app.calls.request, 0);
});
test('an open that finishes after unplug cannot publish the removed device', async () => {
  const wireless = device('receiver'), wired = device('slow USB', { wired: true });
  const gate = deferred();
  wired.openGate = gate.promise;
  const granted = [wireless], app = mount({ granted });
  await waitFor(() => respondsFrom(app, wireless));
  granted.push(wired);
  app.emitHid('connect', wired);
  await waitFor(() => wired.opens === 1);
  granted.pop();
  app.emitHid('disconnect', wired);
  gate.resolve();
  await waitFor(() => wired.closes === 1 && app.calls.get === 3 && !app.getElement('connect').disabled);
  assert.equal(wired.queries, 0);
  assert.equal(wireless.closes, 0);
  assert.equal(respondsFrom(app, wireless), true);
});
test('hot-plug during a refresh is queued and old serial queries cannot overwrite the new source', async () => {
  const wireless = device('receiver', { battery: 62 }), wired = device('USB MOUSE', { wired: true, battery: 91 });
  const grant = [wireless], app = mount({ granted: grant });
  await waitFor(() => respondsFrom(app, wireless));
  const gate = deferred();
  wireless.queryGate = gate.promise;
  app.getElement('refresh').handlers.click();
  await waitFor(() => wireless.queries === 4);
  grant.push(wired);
  app.emitHid('connect', wired);
  grant.shift();
  app.emitHid('disconnect', wireless);
  gate.resolve();
  await waitFor(() => respondsFrom(app, wired));
  assert.equal(app.getElement('battery').textContent, '91%');
  assert.equal(wireless.queries, 4);
  assert.equal(wireless.closes, 1);
  assert.equal(app.calls.request, 0);
});
test('an explicit disconnect pauses transitions even when a newly granted device is inserted', async () => {
  const wireless = device('receiver'), wired = device('USB MOUSE', { wired: true });
  const grant = [wireless], app = mount({ granted: grant, manual: [wired] });
  await waitFor(() => respondsFrom(app, wireless));
  app.getElement('disconnect').handlers.click();
  grant.push(wired);
  app.emitHid('connect', wired);
  await new Promise(setImmediate);
  assert.equal(app.calls.get, 1);
  assert.equal(wired.opens, 0);
  assert.equal(app.getElement('state-text').textContent, '已断开');
  app.getElement('connect').handlers.click();
  await waitFor(() => respondsFrom(app, wired));
  assert.equal(app.calls.request, 1);
});
test('a replugged wired device without a WebHID grant is not opened or silently granted', async () => {
  const wireless = device('receiver'), wired = device('USB MOUSE', { wired: true });
  const granted = [wireless, wired], app = mount({ granted, manual: [wired] });
  await waitFor(() => respondsFrom(app, wired));
  granted.pop();
  app.emitHid('disconnect', wired);
  await waitFor(() => respondsFrom(app, wireless));
  // Chromium suppresses connect events for ungranted devices; even if another event causes
  // a rescan, getDevices() still excludes the replugged wired interface.
  app.emitHid('connect', wireless);
  await waitFor(() => app.calls.get === 3 && !app.getElement('connect').disabled);
  assert.equal(wired.opens, 1);
  assert.equal(app.calls.request, 0);
  app.getElement('connect').handlers.click();
  await waitFor(() => respondsFrom(app, wired));
  assert.equal(wired.opens, 2);
});
