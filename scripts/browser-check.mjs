// Local diagnostics for the dedicated test Chrome only; never grants device permission.
import { writeFile } from 'node:fs/promises';
const mode = process.argv[2] || 'inspect';
const targets = await (await fetch('http://127.0.0.1:9222/json/list')).json();
const target = targets.find(t => t.type === 'page' && t.url === 'http://127.0.0.1:8765/');
if (!target) throw new Error('Mouse page not found in the dedicated test browser.');
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true}); });
let seq = 0;
const pending = new Map(), errors = [];
let deliver;
const actualReadings = new Promise(resolve => { deliver = resolve; });
socket.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id);pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(new Error(JSON.stringify(m.error))):p.resolve(m.result); }
  else if (m.method === 'Runtime.bindingCalled' && m.params.name === '__mouseInspectorReady') {
    const data=JSON.parse(m.params.payload);if(data.connection==='responding')deliver(data);
  }
  else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails);
  else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args);
});
function send(method,params={}) {
  return new Promise((resolve,reject) => { const id=++seq;const timer=setTimeout(()=>{pending.delete(id);reject(new Error(`CDP timeout: ${method}`));},10000);pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params})); });
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate',{expression,returnByValue:true});
  if(result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
  return result.result.value;
}
try {
  await send('Runtime.enable');await send('Page.enable');
  const initial = await evaluate(`({title:document.title,secure:window.isSecureContext,webhid:'hid' in navigator,state:document.getElementById('state-text').textContent,connectDisabled:document.getElementById('connect').disabled,moduleLoaded:!!window.mouseInspector,snapshot:window.mouseInspector?.getSnapshot(),logs:window.mouseInspector?.getLogs()})`);
  console.log(JSON.stringify(initial,null,2));
  if (!initial.moduleLoaded) throw new Error('Page module did not load.');
  if (mode === 'screenshot') {
    const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    const path=process.argv[3];if(!path)throw new Error('Provide screenshot output path.');
    await writeFile(path,Buffer.from(shot.data,'base64'));console.log('Screenshot: '+path);
  } else if(mode === 'connect') {
    const point=await evaluate(`(()=>{const r=document.getElementById('connect').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
    console.log('Clicked connection button; native device chooser requires the user to confirm.');
  } else if(mode === 'wait') {
    await send('Runtime.addBinding',{name:'__mouseInspectorReady'});
    const installed=await send('Page.addScriptToEvaluateOnNewDocument',{source:`
      window.addEventListener('DOMContentLoaded',()=>{
        const emit=()=>{
          const state=document.getElementById('state-text')?.textContent;
          if(!state?.startsWith('已连接 · ') || !(state.endsWith('参数已更新') || state.endsWith('部分参数可用')))return;
          const data=window.mouseInspector?.getSnapshot();
          if(data?.connection==='responding')window.__mouseInspectorReady(JSON.stringify({...data,log:window.mouseInspector.getLogs()}));
        };
        window.__mouseInspectorObserver=new MutationObserver(emit);
        window.__mouseInspectorObserver.observe(document.getElementById('state-text'),{childList:true,subtree:true});
        emit();
      },{once:true});
    `});
    await send('Page.reload');
    console.log(`Waiting up to ${(Number(process.argv[3]) || 600000) / 1000} seconds for genuine mouse replies.`);
    let timer;
    const result=await Promise.race([actualReadings,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),Number(process.argv[3]) || 600000);})]);
    clearTimeout(timer);
    await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:installed.identifier});
    await evaluate('window.__mouseInspectorObserver?.disconnect()');
    console.log(result ? 'ACTUAL_MOUSE_READINGS '+JSON.stringify(result,null,2) : 'NO_ACTUAL_READINGS: device permissions or browser authorization still need attention.');
  } else if(mode === 'refresh') {
    const point=await evaluate(`(()=>{const r=document.getElementById('refresh').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});
    console.log('Clicked refresh; inspect after the serial queries finish.');
  }
  console.log('Observed JS errors: '+JSON.stringify(errors));
} finally { socket.close(); }
