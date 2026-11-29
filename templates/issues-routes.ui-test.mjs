import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
let host;
import {startFixture} from './database-fixture.mjs';
const f=await startFixture('issues');
fs.mkdirSync('artifacts/issues-routes',{recursive:true});
async function click(page,locator){const b=await locator.boundingBox();assert(b);await page.mouse.click(b.x+b.width/2,b.y+b.height/2);}
try {
 for(const [lang,theme,width] of [['zh','light',1200],['en','light',1200],['zh','dark',1200],['en','dark',1200],['zh','dark',760],['en','light',393]]){
  f.reset();
  for(const r of f.recs.values()){if(r.data.created)r.data.created='2026-01-01T09:00:00Z';if(r.data.at)r.data.at='2026-01-02T09:00:00Z';}
  if(lang==='en')for(const r of f.recs.values()){
   if(r.collection==='team')r.data.title='Demo tracker';
   if(r.collection==='issues'){r.data.title=Number(r.data.n)===1?'Add a product demo to the homepage':`Example task ${r.data.n}`;r.data.desc='Use fictional data to review the product experience.';r.data.labels=['Website'];}
   if(r.collection==='projects'){r.data.name='Example website';r.data.desc='A fictional project.';}
   if(r.collection==='comments')r.data.body='Review notes for this example task.';
  }
  const c=await f.browser.newContext({viewport:{width,height:900},deviceScaleFactor:2,colorScheme:theme}),p=await c.newPage(),errors=[];
  p.on('pageerror',e=>errors.push(e.message));const L=(zh,en)=>lang==='zh'?zh:en;
  // The initial route must wait for stores; even a remembered Projects view must not hide it.
  await p.addInitScript(()=>localStorage.setItem('myco-issues-view','projects'));
  await p.route('**/data?c=issues',async route=>{await new Promise(r=>setTimeout(r,100));await route.continue();});
  await p.goto(f.base+'?myco_lang='+lang+'#i1');
  await p.locator('.is-panel[aria-label="DEMO-1"]').waitFor();
  assert.equal(await p.evaluate(()=>location.hash),'#i1');
  const historyLength=await p.evaluate(()=>history.length);
  await click(p,p.getByRole('button',{name:L('复制链接','Copy link'),exact:true}));
  await p.waitForFunction(()=>window.__clipboard==='https://workspace.example/pages/pg_test#i1');
  if(width===1200)await p.screenshot({path:`artifacts/issues-routes/detail-${lang}-${theme}.png`});
  await p.evaluate(()=>window.__copyFail=true);
  await click(p,p.getByRole('button',{name:L('复制链接','Copy link'),exact:true}));
  await p.waitForFunction(()=>document.querySelector('.note')?.textContent.includes('App'));
  await p.evaluate(()=>window.__copyFail=false);
  // Switching through the keyboard uses replacement, like clicking another row.
  await p.keyboard.press('j');await p.waitForFunction(()=>location.hash!=='#i1');
  assert.equal(await p.evaluate(()=>location.hash),'#'+await p.locator('.is-row.is-open').getAttribute('data-issue'));
  await click(p,p.getByRole('button',{name:L('关闭','Close'),exact:true}));await p.locator('.is-panel').waitFor({state:'detached'});
  assert.equal(await p.evaluate(()=>location.hash),'');
  await click(p,p.locator('[data-issue="i2"] .is-title'));await p.locator('.is-panel[aria-label="DEMO-2"]').waitFor();
  assert.equal(await p.evaluate(()=>location.hash),'#i2');
  assert.equal(await p.evaluate(()=>history.length),historyLength,'opening/switching/closing details must not push history');
  await p.evaluate(()=>location.hash='#DEMO-1');await p.locator('.is-panel[aria-label="DEMO-1"]').waitFor();await p.waitForFunction(()=>location.hash==='#i1');
  await p.evaluate(()=>location.hash='#i99999');await p.getByText(L('找不到这个任务',"Couldn't find this task"),{exact:true}).waitFor();
  assert.equal(await p.locator('.is-panel').count(),0);assert.equal(await p.evaluate(()=>location.hash),'');
  await p.locator('[data-issue="i1"]').waitFor();assert.equal(f.writes.length,0,'routes and copying never write shared records');
  assert(await p.evaluate(w=>document.documentElement.scrollWidth<=w,width));assert.deepEqual(errors,[]);
  await c.close();
 }
 // A trusted desktop parent can deliberately reopen the same hash after the app replaces it.
 f.reset();const p=await f.browser.newPage();
 host=http.createServer((req,res)=>{res.setHeader('Content-Type','text/html');res.end(`<iframe src="${f.base}?myco_lang=en#i1" style="width:1000px;height:800px"></iframe>`);});
 await new Promise(r=>host.listen(0,'127.0.0.1',r));
 await p.goto(`http://127.0.0.1:${host.address().port}/`);const frame=p.frameLocator('iframe');await frame.locator('.is-panel[aria-label="DEMO-1"]').waitFor();
 await frame.getByRole('button',{name:'Close',exact:true}).click();
 await p.evaluate(()=>{const f=document.querySelector('iframe');f.contentWindow.postMessage({myco:'page-route',fragment:'#i1'},new URL(f.src).origin);});
 await frame.locator('.is-panel[aria-label="DEMO-1"]').waitFor();
 await p.evaluate(()=>{const f=document.querySelector('iframe');f.contentWindow.postMessage({myco:'page-route',fragment:'#'},new URL(f.src).origin);});
 await frame.locator('.is-panel').waitFor({state:'detached'});await p.close();
 console.log('PASS initial/missing/display-key routes, public copied URL and failure, replacement history, six layouts, desktop iframe fragment and repeated parent routes.');
}finally{await f.browser.close();if(host)await new Promise(r=>host.close(r));await new Promise(r=>f.server.close(r));}
