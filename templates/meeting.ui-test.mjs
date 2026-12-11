// Destructive actions use an in-app dialog, never a browser confirmation.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,existsSync,mkdirSync} from 'node:fs';
import {resolve,join,extname} from 'node:path';
import {chromium} from 'playwright';
import {hostPath} from './test-paths.mjs';
const root=resolve(process.env.MEETING_TEST_ROOT || 'dist/official/meeting'),shots=resolve(process.env.MEETING_SHOTS||'templates/meeting-shots');mkdirSync(shots,{recursive:true});
const host=readFileSync(hostPath('internal/console/pages.go'),'utf8'),csp=host.match(/const pageCSP = ([\s\S]*?)\n\n/)[1].match(/"[^"]*"/g).map(JSON.parse).join('');
function bridge(lang,theme,readonly,remote){return `<script>(()=>{
document.documentElement.dataset.mycoTheme=${JSON.stringify(theme)};document.documentElement.lang=${JSON.stringify(lang)};
const clone=v=>JSON.parse(JSON.stringify(v)),listeners=[],records={
'meetings/m1':{collection:'meetings',id:'m1',version:1,data:{title:${JSON.stringify(lang==='zh'?'产品讨论':'Product discussion')},started_at:'2026-12-10T09:00:00Z',status:'done',seconds:60,computer:${JSON.stringify(remote?'other-mac':'demo-mac')},dir:'~/Recordings/demo',files:{me:'~/Recordings/demo/me.wav'},speakers:{me:'Alex'}}},
'segments/s1':{collection:'segments',id:'s1',version:1,data:{meeting:'m1',track:'me',start:0,end:10,text:${JSON.stringify(lang==='zh'?'先用样例数据检查流程。':'Check the flow using sample data first.')}}}};let seq=0;
window.__records=records;window.__removed=[];window.__trash=[];window.__failRemove=false;window.__holdRemove=false;window.__release=()=>{};
window.__agentEdit=()=>{const r=records['meetings/m1'];r.version++;r.data.title+=' (updated)';listeners.forEach(f=>f({seq:++seq,collection:'meetings',record:'m1',op:'put',data:clone(r.data),version:r.version,by:'notes-agent'}));};
window.myco={features:['preferences','os'],preferences:{language:${JSON.stringify(lang)},theme:${JSON.stringify(theme)}},ready:Promise.resolve({page:{id:'pg_meeting',name:'Meetings'},me:{name:'alex',can_edit:${!readonly}}}),on:()=>()=>{},data:{list:async c=>({records:Object.values(records).filter(r=>!c||r.collection===c).map(clone),seq}),get:async(c,id)=>clone(records[c+'/'+id]),put:async(c,data,o)=>{const r={collection:c,id:o.id,version:(records[c+'/'+o.id]?.version||0)+1,data:clone(data)};records[c+'/'+o.id]=r;return clone(r);},remove:async(c,id,o)=>{if(window.__holdRemove){window.__holdRemove=false;await new Promise(r=>window.__release=r);}if(window.__failRemove)throw Error('Storage unavailable');const key=c+'/'+id;if(records[key]?.version!==o.ifVersion)throw Object.assign(Error('Conflict'),{code:'conflict'});delete records[key];window.__removed.push(key);},on:f=>{listeners.push(f);return()=>{};}},os:{system:{info:async()=>({hostname:'demo-mac',os:'darwin'})},list:async()=>({caps:[]}),fs:{stat:async()=>({size:100}),trash:async o=>window.__trash.push(o.path)},speech:{status:async()=>({ready:true,diarize:false})},mediaURL:()=>location.origin+'/silence.wav'}};
})();</script>`;}
// A tiny valid WAV allows local-player initialization without real recording.
const wav=Buffer.alloc(44);wav.write('RIFF');wav.writeUInt32LE(36,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);
const server=createServer((req,res)=>{const u=new URL(req.url,'http://local');if(u.pathname==='/silence.wav'){res.writeHead(200,{'Content-Type':'audio/wav'});res.end(wav);return;}const file=resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(root+'/')||!existsSync(file)){res.writeHead(404);res.end();return;}let body=readFileSync(file);if(file.endsWith('.html'))body=Buffer.from(body.toString().replace('<head>','<head>'+bridge(u.searchParams.get('myco_lang')||'zh',u.searchParams.get('theme')||'light',u.searchParams.has('readonly'),u.searchParams.has('remote'))));res.writeHead(200,{'Content-Type':{'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json'}[extname(file)]||'application/octet-stream','Content-Security-Policy':csp});res.end(body);});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch(),errors=[];
async function open(lang='zh',theme='light',width=1280,extra=''){const context=await browser.newContext({viewport:{width,height:860},deviceScaleFactor:Number(process.env.SHOT_SCALE||1)}),page=await context.newPage();page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});page.on('dialog',()=>errors.push('Native confirmation opened'));await page.goto(`http://127.0.0.1:${server.address().port}/?myco_lang=${lang}&theme=${theme}${extra}`);await page.locator('.mt-meeting').waitFor();return{page,context};}
async function menu(page,lang='zh'){await page.getByRole('button',{name:lang==='zh'?'更多':'More',exact:true}).click();await page.locator('.menu .is-danger').waitFor();}
async function request(page,lang='zh'){await menu(page,lang);await page.locator('.menu .is-danger').click();await page.locator('.mt-confirm[open]').waitFor();}
try{
for(const lang of (process.env.MEETING_LANGS||'zh,en').split(','))for(const theme of ['light','dark'])for(const width of [1280,390]){
const {page,context}=await open(lang,theme,width);await request(page,lang);
const dialog=page.locator('.mt-confirm');if(lang==='en'){assert(!/[\u3400-\u9fff]/u.test(await dialog.innerText()));assert.match(await dialog.innerText(),/recording will be moved to Trash/);}
assert.equal(await dialog.locator('.mt-confirm-foot .btn').first().evaluate(e=>e===document.activeElement),true,'cancel is the default focus');
assert(await dialog.evaluate(e=>e.getBoundingClientRect().right<=innerWidth&&e.getBoundingClientRect().left>=0),'dialog fits phone');
await page.screenshot({path:join(shots,`confirm-${lang}-${theme}-${width}.png`),fullPage:true});
await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});assert.deepEqual(await page.evaluate(()=>window.__removed),[]);
await request(page,lang);await page.locator('.mt-confirm-foot .btn').first().click();await dialog.waitFor({state:'detached'});assert.deepEqual(await page.evaluate(()=>window.__trash),[]);
await menu(page,lang);await page.getByRole('button',{name:lang==='zh'?'重新转写':'Transcribe again',exact:true}).click();await page.locator('.mt-confirm[open]').waitFor();await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});assert.equal(await page.evaluate(()=>window.__records['meetings/m1'].data.status),'done','cancelling retranscription keeps the transcript');
await request(page,lang);await page.evaluate(()=>window.__holdRemove=true);await page.locator('.mt-confirm-danger').evaluate(e=>{e.click();e.click();});await page.waitForFunction(()=>document.querySelector('.mt-confirm-danger')?.disabled);await page.evaluate(()=>window.__release());await page.locator('.mt-meeting').waitFor({state:'detached'});
assert.deepEqual(await page.evaluate(()=>window.__removed),['segments/s1','meetings/m1']);assert.deepEqual(await page.evaluate(()=>window.__trash),['~/Recordings/demo']);await context.close();}
{
const {page,context}=await open();await request(page);await page.evaluate(()=>window.__agentEdit());await page.locator('.mt-confirm-danger').click();await page.locator('.mt-confirm [role=alert]').waitFor();assert.deepEqual(await page.evaluate(()=>window.__removed),[]);await context.close();
}
{
const {page,context}=await open();await request(page);await page.evaluate(()=>window.__failRemove=true);await page.locator('.mt-confirm-danger').click();await page.locator('.mt-confirm [role=alert]').waitFor();assert(await page.evaluate(()=>!!window.__records['meetings/m1']));assert.deepEqual(await page.evaluate(()=>window.__trash),[]);await context.close();
}
{
const {page,context}=await open('zh','light',390,'&readonly=1');await menu(page);assert(await page.locator('.menu .is-danger').isDisabled());await context.close();
}
if((process.env.MEETING_LANGS||'zh,en').split(',').includes('en')){
const {page,context}=await open('en','dark',1280,'&remote=1');await request(page,'en');assert.match(await page.locator('.mt-confirm').innerText(),/another computer/i);await page.locator('.mt-confirm-danger').click();await page.locator('.mt-meeting').waitFor({state:'detached'});assert.deepEqual(await page.evaluate(()=>window.__trash),[]);await context.close();
}
assert.deepEqual(errors,[]);console.log('PASS meeting in-app confirmations: local/remote English, cancel/Escape, one-shot delete, readonly, conflict, failure, '+(process.env.MEETING_LANGS||'zh,en')+' light/dark desktop/phone');
}finally{await browser.close();await new Promise(r=>server.close(r));}
