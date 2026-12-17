/**
 * Independent, status-query-only implementation of the documented K-Snake X11 wire format.
 * References: https://github.com/OpenMouse-Project/mouse-protocol/blob/main/src/ksnake/index.ts
 *             https://github.com/OpenMouse-Project/mouse-protocol/blob/main/src/drivers/ksnake/hid.ts
 * All offsets refer to the 64-byte body, WITHOUT a report-ID prefix.
 * No configuration, firmware, pairing, lighting, key-map or macro writes are implemented.
 */
export const COMMAND = Object.freeze({ VERSION: 0x03, CONFIG: 0x0e, BATTERY: 0x30 });
export const FILTERS = Object.freeze([
  Object.freeze({ vendorId: 0xa8a4, productId: 0x2255, usagePage: 0xff01, usage: 0x0010 }),
  Object.freeze({ vendorId: 0xa8a5, productId: 0x2255, usagePage: 0xff01, usage: 0x0010 })
]);
const RATES = [125, 250, 500, 1000];
const TAILS = new Map([
  [COMMAND.VERSION, []],
  [COMMAND.CONFIG, [0xa5, 0x0b, 0x2f, 0x01, 0x01, 0x00, 0x00, 0x00]],
  [COMMAND.BATTERY, [0xa5, 0x0b, 0x2e, 0x01, 0x01, 0x00, 0x00, 0x00]]
]);
export function buildQuery(command) {
  if (!TAILS.has(command)) throw new RangeError('Only version, configuration and battery queries are allowed.');
  const body = new Uint8Array(64);
  body.set([0x55, command]);
  body.set(TAILS.get(command), 2);
  return body;
}
export function bytesOf(data) {
  if (data instanceof Uint8Array) return new Uint8Array(data);
  if (data instanceof DataView) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
  if (data instanceof ArrayBuffer) return new Uint8Array(data).slice();
  throw new TypeError('Expected HID bytes.');
}
export function hex(data) {
  return Array.from(bytesOf(data), b => b.toString(16).padStart(2, '0')).join(' ');
}
export function matchesReply(data, command) {
  const b = bytesOf(data);
  return TAILS.has(command) && b.length >= 2 && b[0] === 0xaa && b[1] === command;
}
export function parseReply(data, command) {
  const b = bytesOf(data);
  if (!matchesReply(b, command)) return null;
  if (command === COMMAND.BATTERY) {
    if (b.length < 10 || b[8] > 100 || b[9] > 1) return null;
    return { percent: b[8], charging: b[9] === 1 };
  }
  if (command === COMMAND.CONFIG) {
    if (b.length < 25) return null;
    const count = b[11], active = b[12] - 1, rateIndex = b[10] - 1;
    if (count < 1 || count > 6 || active < 0 || active >= count || !RATES[rateIndex]) return null;
    const stages = Array.from({ length: count }, (_, i) => b[13 + i * 2] | (b[14 + i * 2] << 8));
    if (stages.some(dpi => dpi < 200 || dpi > 12000)) return null;
    return { stages, activeStage: active + 1, dpi: stages[active], pollingRateHz: RATES[rateIndex] };
  }
  if (command === COMMAND.VERSION) {
    if (b.length < 26 || [b[23], b[24], b[25]].some(v => v < 0x30 || v > 0x39)) return null;
    return { version: [b[23], b[24], b[25]].map(v => String.fromCharCode(v)).join('.') };
  }
  return null;
}
export function isSupportedDevice(device) {
  if (![0xa8a4, 0xa8a5].includes(device.vendorId) || device.productId !== 0x2255) return false;
  const contains = collections => (collections || []).some(c =>
    (c.usagePage === 0xff01 && c.usage === 0x10) || contains(c.children));
  return contains(device.collections);
}
export function selectPreferredDevice(devices) {
  // Prefer direct USB over a receiver that may retain battery telemetry from wireless mode.
  return devices.find(d => d.vendorId === 0xa8a4 && isSupportedDevice(d))
    || devices.find(isSupportedDevice);
}
export class ReadonlyMouse {
  constructor(device, { timeoutMs = 1200, attempts = 2, onLog = () => {} } = {}) {
    if (!isSupportedDevice(device)) throw new Error('Not the supported vendor HID collection.');
    this.device = device;
    this.timeoutMs = timeoutMs;
    this.attempts = Math.min(2, Math.max(1, attempts));
    this.onLog = onLog;
    this.queue = Promise.resolve();
    this.closed = false;
    this.cancelPending = null;
  }
  async open() {
    if (this.closed) throw new Error('Connection closed.');
    if (!this.device.opened) await this.device.open();
  }
  query(command) {
    buildQuery(command); // Reject every non-query before reaching the transport.
    const run = this.queue.then(async () => {
      let error;
      for (let attempt = 0; attempt < this.attempts; attempt++) {
        if (this.closed) throw new Error('Connection closed.');
        try { return await this.exchange(command); }
        catch (e) {
          error = e;
          if (!e.retryable || this.closed || attempt + 1 === this.attempts) throw e;
          this.onLog(`重试查询 0x${command.toString(16).padStart(2, '0')}`);
        }
      }
      throw error;
    });
    this.queue = run.catch(() => {});
    return run;
  }
  async exchange(command) {
    await this.open();
    if (this.closed) throw new Error('Connection closed.');
    return new Promise((resolve, reject) => {
      let finished = false;
      const done = (error, result) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        this.device.removeEventListener('inputreport', listener);
        this.cancelPending = null;
        if (error) reject(error); else resolve(result);
      };
      const listener = event => {
        if (event.reportId !== 0) return;
        const raw = bytesOf(event.data);
        this.onLog(`RX ${hex(raw)}`);
        if (!matchesReply(raw, command)) return;
        const value = parseReply(raw, command);
        if (!value) {
          this.onLog(`忽略 0x${command.toString(16)} 无效回复：长度或字段未通过校验`);
          return; // Keep waiting: an unsolicited report may share the command byte.
        }
        done(null, { value, raw: hex(raw), receivedAt: new Date().toISOString() });
      };
      const timer = setTimeout(() => {
        const error = new Error('未收到有效回复：鼠标可能休眠、离线或固件格式不同。');
        error.retryable = true;
        done(error);
      }, this.timeoutMs);
      this.cancelPending = () => done(new Error('连接已断开。'));
      this.device.addEventListener('inputreport', listener);
      const body = buildQuery(command);
      this.onLog(`TX report=0 ${hex(body)}`);
      Promise.resolve().then(() => this.device.sendReport(0, body)).catch(error => done(error));
    });
  }
  async close() {
    this.closed = true;
    this.cancelPending?.();
    await this.queue;
    if (this.device.opened) await this.device.close();
  }
}
