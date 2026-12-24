// Loads the extension and checks panning, live updates, on/off switches and blob: frames.
const {chromium}=require('playwright');const ext=require('path').join(__dirname,'../extension');
(async()=>{const c=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,viewport:{width:1280,height:1480},args:['--no-proxy-server',`--disable-extensions-except=${ext}`,`--load-extension=${ext}`]});
const sw=c.serviceWorkers()[0]||await c.waitForEvent('serviceworker',{timeout:8000});await new Promise(r=>setTimeout(r,800));
const p=await c.newPage();p.on('pageerror',e=>console.log('ERR',e.message));p.on('console',m=>/squiggle/i.test(m.text())&&console.log(m.text()));
await p.goto('http://localhost:8123/index.html');await p.waitForTimeout(1500);
// pan+zoom perf, live updates
console.log('panning, ms per frame:',await p.evaluate(async()=>{const ts=C.timeScale();const real=requestAnimationFrame;let t=0,n=0;for(let i=0;i<60;i++){ts.setVisibleLogicalRange({from:i/3,to:200+i/3});await new Promise(r=>real(r));}const o=performance.now();let last=o;for(let i=0;i<60;i++){ts.setVisibleLogicalRange({from:20+i/3,to:120+i/3});await new Promise(r=>real(r));}return (performance.now()-o)/60}));
console.log('d3 update/resize:',await p.evaluate(async()=>{const w=()=>new Promise(r=>setTimeout(r,300));const e=document.querySelector('#d3areaviewBoxstretched');const f=()=>e.querySelectorAll('[data-squiggle]');const a=f()[0];upd();await w();const b=f()[0];e.querySelector('svg').setAttribute('width',400);await w();const cc=f()[0];const w3=cc.getBoundingClientRect().width;e.querySelector('.l').remove();await w();const left=f().length;return {redrawn:a!==b,resized:b!==cc,w3,afterLineRemoved:left}}));
await p.screenshot({path:'after.png'});
const count=()=>p.evaluate(()=>typeof __squiggle+' '+document.querySelectorAll('[data-squiggle]').length);
const set=v=>sw.evaluate(async v=>{await chrome.storage.local.set(v);await update()},v);
await set({offSites:['localhost']});await p.reload();await p.waitForTimeout(1500);console.log('site off:',await count());
await set({offSites:[],on:false});await p.reload();await p.waitForTimeout(1500);console.log('off:',await count());await p.screenshot({path:'off.png'});
await set({on:true});await p.goto('http://localhost:8123/frame.html');await p.waitForTimeout(2500);// The button on a chart, and that its choice is saved.
const swf=()=>sw.evaluate(()=>chrome.storage.local.get('controls'));
{const q=await c.newPage();await q.goto('http://localhost:8123/index.html');await q.waitForTimeout(1500);const bx=await q.locator('#lwcareavolume').boundingBox();await q.mouse.move(bx.x+200,bx.y+100);await q.waitForTimeout(200);await q.mouse.move(bx.x+528,bx.y+212);await q.waitForTimeout(300);await q.screenshot({path:'button.png',clip:{x:0,y:0,width:640,height:300}});await q.mouse.down();await q.mouse.up();await q.waitForTimeout(500);console.log('button off, saved:',JSON.stringify(await swf()));await q.reload();await q.waitForTimeout(1500);await q.mouse.move(bx.x+200,bx.y+100);const w=()=>q.evaluate(()=>document.querySelector('#lwcareavolume canvas[data-squiggle]').toDataURL());const a=await w();await q.mouse.down();await q.mouse.up();await q.waitForTimeout(300);console.log('after reload, click moves it:',a!==await w());await q.mouse.move(bx.x+528,bx.y+212);await q.waitForTimeout(200);await q.mouse.down();await q.mouse.up();await q.waitForTimeout(500);console.log('button on, saved:',JSON.stringify(await swf()));await q.close()}
console.log('blob frame:',await p.frames()[1].evaluate(()=>typeof __squiggle+' '+document.querySelectorAll('[data-squiggle]').length),p.frames()[1].url().slice(0,30));
await c.close()})()
