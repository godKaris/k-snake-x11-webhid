import test from 'node:test';
import assert from 'node:assert/strict';
import { COMMAND, buildQuery, bytesOf, matchesReply, parseReply, isSupportedDevice, selectPreferredDevice, FILTERS, ReadonlyMouse } from '../protocol.mjs';
// Synthetic fixtures for parser/transport testing. They are NOT readings from the user's mouse.
function reply(command) { const b = new Uint8Array(64); b.set([0xaa, command]); return b; }
function config() { const b = reply(COMMAND.CONFIG); b[10] = 4; b[11] = 6; b[12] = 3; [800,1200,1600,3200,5000,12000].forEach((d,i) => { b[13+i*2] = d & 255; b[14+i*2] = d >> 8; }); return b; }
function battery() { const b = reply(COMMAND.BATTERY); b[8] = 68; b[9] = 0; return b; }
test('only three 64-byte queries; exact tails and zero padding', () => {
  for (const c of Object.values(COMMAND)) { const b = buildQuery(c); assert.equal(b.length,64); assert.equal(b[0],0x55); assert.equal(b[1],c); assert.ok(b.slice(10).every(v=>v===0)); }
  assert.deepEqual(Array.from(buildQuery(COMMAND.BATTERY).slice(0,10)),[0x55,0x30,0xa5,0x0b,0x2e,1,1,0,0,0]);
  assert.deepEqual(Array.from(buildQuery(COMMAND.CONFIG).slice(2,10)),[0xa5,0x0b,0x2f,1,1,0,0,0]);
  assert.ok(buildQuery(COMMAND.VERSION).slice(2).every(v=>v===0));
  for (const forbidden of [0x0f,0x09,0x21,0x06,0xff]) assert.throws(()=>buildQuery(forbidden),RangeError);
});
test('DataView offsets, echoed requests, wrong commands and short replies', () => {
  const buf = new Uint8Array(80); buf.set(battery(),8);
  assert.equal(bytesOf(new DataView(buf.buffer,8,64))[8],68);
  assert.equal(parseReply(new DataView(buf.buffer,8,64),COMMAND.BATTERY).percent,68);
  assert.equal(matchesReply(buildQuery(COMMAND.BATTERY),COMMAND.BATTERY),false);
  assert.equal(parseReply(battery(),COMMAND.CONFIG),null);
  assert.equal(parseReply(new Uint8Array([0xaa,0x30]),COMMAND.BATTERY),null);
  assert.equal(parseReply(new Uint8Array(64),COMMAND.BATTERY),null);
});
test('battery boundaries and charging flags', () => {
  for (const percent of [0,1,99,100]) for (const charging of [0,1]) { const b=battery(); b[8]=percent;b[9]=charging; assert.deepEqual(parseReply(b,COMMAND.BATTERY),{percent,charging:charging===1}); }
  const b=battery();b[8]=101;assert.equal(parseReply(b,COMMAND.BATTERY),null);b[8]=68;b[9]=2;assert.equal(parseReply(b,COMMAND.BATTERY),null);
});
test('little-endian DPI, stage index and all polling indices', () => {
  assert.deepEqual(parseReply(config(),COMMAND.CONFIG),{stages:[800,1200,1600,3200,5000,12000],activeStage:3,dpi:1600,pollingRateHz:1000});
  for(const [i,hz] of [125,250,500,1000].entries()) { const b=config();b[10]=i+1;assert.equal(parseReply(b,COMMAND.CONFIG).pollingRateHz,hz); }
  for(const [offset,value] of [[10,0],[10,5],[11,0],[11,7],[12,0],[12,7],[13,0]]) { const b=config();b[offset]=value;if(offset===13)b[14]=0;assert.equal(parseReply(b,COMMAND.CONFIG),null); }
});
test('ASCII firmware digits only', () => {
  const b=reply(COMMAND.VERSION); b.set([0x32,0x31,0x37],23);assert.deepEqual(parseReply(b,COMMAND.VERSION),{version:'2.1.7'});
  b[24]=255;assert.equal(parseReply(b,COMMAND.VERSION),null);
  assert.equal(parseReply(b.slice(0,25),COMMAND.VERSION),null);
});
class FakeDevice extends EventTarget {
  vendorId=0xa8a5;productId=0x2255;collections=[{usagePage:0xff01,usage:0x10}];opened=false;sent=[];
  async open(){this.opened=true;}async close(){this.opened=false;}
  emit(raw, reportId=0){const e=new Event('inputreport');Object.assign(e,{reportId,data:new DataView(raw.buffer,raw.byteOffset,raw.byteLength)});this.dispatchEvent(e);}
  async sendReport(id,body){this.sent.push([id,body[1]]); if(this.answer) this.answer(body[1]);}
}
test('reject keyboard/mouse collections and other receivers',()=>{
  const d=new FakeDevice();assert.equal(isSupportedDevice(d),true);d.collections=[{usagePage:1,usage:2}];assert.equal(isSupportedDevice(d),false);assert.throws(()=>new ReadonlyMouse(d));
});
test('real exchange path filters report IDs and command, serializes calls',async()=>{
  const d=new FakeDevice();d.answer=c=>{d.emit(reply(c),1);d.emit(reply(COMMAND.VERSION));setTimeout(()=>d.emit(c===COMMAND.BATTERY?battery():config()),5);};
  const r=new ReadonlyMouse(d,{timeoutMs:100});const [b,c]=await Promise.all([r.query(COMMAND.BATTERY),r.query(COMMAND.CONFIG)]);
  assert.equal(b.value.percent,68);assert.equal(c.value.dpi,1600);assert.deepEqual(d.sent,[[0,0x30],[0,0x0e]]);await r.close();assert.equal(d.opened,false);
});
test('timeout bounded to two attempts and close cancels pending query',async()=>{
  const d=new FakeDevice(),r=new ReadonlyMouse(d,{timeoutMs:8,attempts:2});await assert.rejects(r.query(COMMAND.BATTERY),/未收到有效回复/);assert.equal(d.sent.length,2);await r.close();
  const d2=new FakeDevice(),r2=new ReadonlyMouse(d2,{timeoutMs:1000});const pending=r2.query(COMMAND.BATTERY);const checked=assert.rejects(pending,/连接已断开|Connection closed/);await new Promise(resolve=>setTimeout(resolve,5));await r2.close();await checked;
});

test('wired vendor collection is supported and both connection modes appear in filters', () => {
  const wired = new FakeDevice(); wired.vendorId = 0xa8a4;
  assert.equal(isSupportedDevice(wired), true);
  assert.doesNotThrow(() => new ReadonlyMouse(wired));
  assert.deepEqual(FILTERS.map(f => f.vendorId), [0xa8a4, 0xa8a5]);
  wired.collections = [{ usagePage: 1, usage: 2 }];
  assert.equal(isSupportedDevice(wired), false);
});
test('device preference never selects an unrelated or protected collection', () => {
  const wireless = new FakeDevice(), wired = new FakeDevice(); wired.vendorId = 0xa8a4;
  assert.equal(selectPreferredDevice([wireless, wired]), wired);
  wired.collections = [{ usagePage: 1, usage: 6 }];
  assert.equal(selectPreferredDevice([wired, wireless]), wireless);
  assert.equal(selectPreferredDevice([wired]), undefined);
});
