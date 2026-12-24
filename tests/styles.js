// Each type on a jagged and a calm chart, at DPR 2.
const {chromium}=require('playwright');const E=require('path').join(__dirname,'../extension')+'/';
(async()=>{const b=await chromium.launch({args:['--no-proxy-server']});await Promise.all((process.argv[2]||'mix,normal,slinky,fuzzy,ribbed,bold,pipe,hyper').split(',').map(async st=>{const c=await b.newContext({viewport:{width:1280,height:1250},deviceScaleFactor:1});await c.addInitScript(`globalThis.__squiggleStyle='${st}'`);for(const f of ['squiggle','canvas','svg'])await c.addInitScript({path:E+f+'.js'});
const p=await c.newPage();p.on('pageerror',e=>console.log('ERR',st,e.message));await p.goto('http://localhost:8123/index.html');await p.waitForTimeout(2500);
await p.evaluate(()=>C.timeScale().setVisibleLogicalRange({from:20,to:130}));await p.waitForTimeout(300);
await p.screenshot({path:st+'.png'});
const ms=await p.evaluate(async()=>{const g=document.createElement('canvas');g.width=1200;g.height=800;document.body.append(g);const x=g.getContext('2d');const a=[];for(let i=0;i<300;i++)a.push(i*4,400+100*Math.sin(i/9)+(i*7919%40));const t0=performance.now();for(let i=0;i<20;i++)__squiggle.paint(x,a,16,1,__squiggle.hashFor(g,0));x.getImageData(0,0,1,1);const r=(performance.now()-t0)/20;g.remove();return r});console.log(st,'ms per full redraw (software)',ms.toFixed(1))}));await b.close()})()
