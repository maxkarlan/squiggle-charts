// Loads the extension and photographs the sample charts in each type: node run.js mix,normal
const {chromium}=require('playwright');const ext=require('path').join(__dirname,'../extension');
(async()=>{const c=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,viewport:{width:1280,height:1480},args:['--no-proxy-server',`--disable-extensions-except=${ext}`,`--load-extension=${ext}`]});
const sw=c.serviceWorkers()[0]||await c.waitForEvent('serviceworker',{timeout:8000});await new Promise(r=>setTimeout(r,800));
const id=sw.url().split('/')[2];const p=await c.newPage();p.on('pageerror',e=>console.log('ERR',e.message));p.on('console',m=>/squiggle/i.test(m.text())&&console.log(m.text()));
for(const st of (process.argv[2]||'normal').split(',')){
 const q=await c.newPage();await q.goto(`chrome-extension://${id}/popup.html`);await q.setViewportSize({width:300,height:460});await q.click(`#styles label:nth-child(${['mix','normal','slinky','fuzzy','ribbed','bold','pipe','hyper'].indexOf(st)+1})`);await q.waitForTimeout(400);if(st=='mix')await q.screenshot({path:'popup.png'});await q.close();
 await p.goto('http://localhost:8123/index.html');await p.waitForTimeout(2500);await p.screenshot({path:st+'.png'});
 console.log(st,await p.evaluate(()=>({fo:document.querySelectorAll('[data-squiggle]').length,ctrl:document.querySelectorAll('#controlsmustnotchange [data-squiggle]').length})));}
await c.close()})()
