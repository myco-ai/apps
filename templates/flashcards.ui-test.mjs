// Production app under the pinned host CSP; no service or shared progress.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, join, extname } from 'node:path';
import { chromium } from 'playwright';
import { hostPath } from './test-paths.mjs';
const root = resolve(process.env.FLASHCARDS_TEST_ROOT || 'dist/official/flashcards');
const source = readFileSync(hostPath('internal/console/pages.go'), 'utf8');
const csp = source.match(/const pageCSP = ([\s\S]*?)\n\n/)[1].match(/"[^"]*"/g).map(s => JSON.parse(s)).join('');
const samples = { zh: JSON.parse(readFileSync(join(root,'sample.json'),'utf8')), en: JSON.parse(readFileSync('templates/src/flashcards/testdata/sample.en.json','utf8')) };
const shots = resolve(process.env.FLASHCARDS_SHOTS || 'templates/flashcards-shots'); mkdirSync(shots,{recursive:true});
function bridge(sample, language, theme, readonly) { return `<script>(()=>{
document.documentElement.dataset.mycoTheme=${JSON.stringify(theme)};document.documentElement.lang=${JSON.stringify(language==='en'?'en':'zh-CN')};
const clone=v=>JSON.parse(JSON.stringify(v)), records={}, listeners=[], privateData={};let seq=0;
for(const [collection,rows] of Object.entries(${JSON.stringify(sample)}))for(const {id,...data} of rows)records[collection+'/'+id]={collection,id,data,version:1};
window.__records=records;window.__private=privateData;window.__writes=[];window.__downloads=[];window.__sent=[];window.__spoken=[];window.__cancelled=0;window.__failPrivate=false;window.__failWrite=false;
window.__agentPut=(collection,id,data)=>{const r={collection,id,data,version:(records[collection+'/'+id]?.version||0)+1};records[collection+'/'+id]=r;listeners.forEach(f=>f({seq:++seq,collection,record:id,data,version:r.version,op:'put',by:'study-agent'}));};
window.SpeechSynthesisUtterance=class {constructor(text){this.text=text;}};
Object.defineProperty(window,'speechSynthesis',{value:{getVoices:()=>[{lang:'en-US',localService:true,name:'Local English'},{lang:'zh-CN',localService:true,name:'Local Chinese'}],cancel:()=>window.__cancelled++,speak:v=>window.__spoken.push({text:v.text,local:v.voice.localService,lang:v.lang})}});
window.myco={features:['preferences','data-query','page-handler'],preferences:{language:${JSON.stringify(language)},theme:${JSON.stringify(theme)}},ready:Promise.resolve({page:{id:'pg_study',name:'Study'},me:{name:'alex',can_edit:${!readonly}},preferences:{language:${JSON.stringify(language)},theme:${JSON.stringify(theme)}}}),on:()=>()=>{},
data:{list:async c=>({records:Object.values(records).filter(r=>!c||r.collection===c).map(clone),seq}),get:async(c,id)=>{if(!records[c+'/'+id])throw Error('not found');return clone(records[c+'/'+id]);},put:async(c,data,o)=>{if(window.__failWrite)throw Error('write unavailable');const key=c+'/'+o.id,old=records[key];if(o.ifVersion!==(old?.version||0))throw Object.assign(Error('conflict'),{code:'conflict'});const r={collection:c,id:o.id,data:clone(data),version:(old?.version||0)+1};records[key]=r;window.__writes.push([c,o.id]);return clone(r);},remove:async(c,id,o)=>{const key=c+'/'+id;if(o.ifVersion!==records[key]?.version)throw Object.assign(Error('conflict'),{code:'conflict'});delete records[key];window.__writes.push([c,id,'rm']);},on:f=>{listeners.push(f);return()=>{};}},
storage:{get:async key=>clone(privateData[key]||null),set:async(key,v)=>{if(window.__failPrivate)throw Error('private save unavailable');privateData[key]=clone(v);}},download:async(name,content)=>{window.__downloads.push({name,content});return{};},send:async body=>{window.__sent.push(body);return{id:'msg_demo'};}};
})();</script>`; }
const server=createServer((req,res)=>{const u=new URL(req.url,'http://local'),file=resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(root+'/')||!existsSync(file)){res.writeHead(404);res.end();return;}
let body=readFileSync(file);if(file.endsWith('.html'))body=Buffer.from(body.toString().replace('<head>','<head>'+bridge(samples[u.searchParams.get('myco_lang')||'zh'],u.searchParams.get('myco_lang')||'zh',u.searchParams.get('theme')||'light',u.searchParams.has('readonly'))));res.writeHead(200,{'Content-Type':{'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml'}[extname(file)]||'application/octet-stream','Content-Security-Policy':csp});res.end(body);});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch(), errors=[],outside=[];
console.log('Browser '+browser.version());
async function open(lang='zh',theme='light',width=1280,readonly=false){const context=await browser.newContext({viewport:{width,height:900},deviceScaleFactor:Number(process.env.SHOT_SCALE||1)});const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!r.url().startsWith('http://127.0.0.1')&&!r.url().startsWith('data:')&&!r.url().startsWith('blob:'))outside.push(r.url());});page.on('dialog',()=>errors.push('Unexpected browser dialog'));await page.goto(`http://127.0.0.1:${server.address().port}/?myco_lang=${lang}&theme=${theme}${readonly?'&readonly=1':''}`);await page.locator('.fc-card-row').first().waitFor();return{page,context};}
const button=(page,zh,en,lang='zh')=>page.getByRole('button',{name:lang==='en'?en:zh,exact:true});
try {
for(const lang of (process.env.FLASHCARDS_LANGS||'zh,en').split(','))for(const theme of ['light','dark'])for(const width of [1280,390]){
const {page,context}=await open(lang,theme,width);
assert.equal(await page.locator('.fc-card-row').count(),9);
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`${lang}/${theme}/${width} horizontal overflow`);
assert.equal(await page.locator('html').getAttribute('data-myco-theme'),theme);
if(lang==='en')assert(!/[\u3400-\u9fff]/u.test(await page.locator('body').innerText()),'English UI and sample must be English');
await page.screenshot({path:join(shots,`library-${lang}-${theme}-${width}.png`),fullPage:true});
await page.locator('.fc-start .btn-primary').click();
await page.locator('.fc-study-card').waitFor();
assert.equal(await page.locator('.fc-answer').count(),0,'answer concealed until recall');
await page.locator('.fc-speak').click();assert.deepEqual(await page.evaluate(()=>window.__spoken.at(-1)),{text:'recall',local:true,lang:'en-US'});
await page.locator('.fc-reveal').click();await page.locator('.fc-answer').waitFor();
assert.match(await page.locator('.fc-answer').innerText(),/Recall|回想|Bring/i);
await page.screenshot({path:join(shots,`review-${lang}-${theme}-${width}.png`),fullPage:true});
await page.evaluate(()=>window.__failPrivate=true);
await page.locator('.fc-ratings .btn').nth(2).click();await page.locator('.fc-error[role=alert]').waitFor();
assert.equal(await page.locator('.fc-study-card h1').innerText(),'recall','failed progress save must not advance');
await page.evaluate(()=>window.__failPrivate=false);await page.locator('.fc-ratings .btn').nth(2).click();
await page.waitForFunction(()=>document.querySelector('.fc-study-card h1')?.textContent==='curious');
assert.equal(await page.evaluate(()=>Object.values(window.__private)[0].reviews['word-1'].count),1);
assert.equal(await page.evaluate(()=>window.__writes.length),0,'ratings never write shared records');
assert((await page.evaluate(()=>window.__cancelled))>0);
await page.locator('.fc-review-header .btn').click();
await button(page,'每日目标','Daily goals',lang).click();await page.locator('dialog[open]').waitFor();
const goals=page.locator('dialog input[type=number]');await goals.first().fill('0');await goals.nth(1).fill('10');await page.locator('dialog .btn-primary').click();await page.locator('dialog').waitFor({state:'detached'});
assert.equal(await page.evaluate(()=>Object.values(window.__private)[0].goals.new),0);
await context.close();
}
// Stateful editing/import/export and conflict paths use one isolated fixture.
{
const {page,context}=await open();
await page.getByRole('button',{name:'编辑卡片',exact:true}).first().click();
await page.locator('dialog textarea').first().fill('recall changed locally');
await page.evaluate(()=>{const r=window.__records['cards/word-1'];window.__agentPut('cards','word-1',{...r.data,back:'Collaborator answer'});});
await page.locator('dialog .btn-primary').click();await page.locator('dialog [role=alert]').waitFor();
assert.equal(await page.evaluate(()=>window.__records['cards/word-1'].data.back),'Collaborator answer');
await page.keyboard.press('Escape');await page.locator('dialog').waitFor({state:'detached'});
await button(page,'导入','Import').click();
const csv='word,phonetic,meaning,example,deck,language\npattern,/ˈpætən/,A repeated form.,Notice the pattern.,Imported,en-GB\n';
await page.locator('input[type=file]').setInputFiles({name:'words.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
await page.locator('.fc-import-preview b').waitFor();assert.equal(await page.evaluate(()=>window.__writes.length),0,'preview has no side effects');
await button(page,'确认导入','Import cards').click();await page.locator('dialog').waitFor({state:'detached'});
const imported=await page.evaluate(()=>Object.values(window.__records).find(r=>r.data.front==='pattern'));
assert.equal(imported.data.phonetic,'/ˈpætən/');assert.equal(imported.data.example,'Notice the pattern.');assert.equal(imported.data.language,'en-GB');
await button(page,'导入','Import').click();await page.locator('input[type=file]').setInputFiles({name:'words.txt',mimeType:'text/plain',buffer:Buffer.from('#separator:tab\nfocus\tPay attention.\n')});await page.locator('.fc-import-preview b').waitFor();await button(page,'确认导入','Import cards').click();await page.locator('dialog').waitFor({state:'detached'});
assert(await page.evaluate(()=>Object.values(window.__records).some(r=>r.data.front==='focus')));
await button(page,'导出','Export').click();await page.locator('dialog .btn-primary').click();await page.waitForFunction(()=>window.__downloads.length===1);
const backup=await page.evaluate(()=>JSON.parse(window.__downloads[0].content));assert.equal(backup.cards.length,11);assert.equal(backup.personal,undefined,'progress opt-in is off');
await button(page,'讲解制卡','Make cards from an explanation').click();await page.locator('dialog textarea').fill('Explain active recall in two ideas.');await page.locator('dialog .btn-primary').click();await page.waitForFunction(()=>window.__sent.length===1);assert.match(await page.evaluate(()=>window.__sent[0]),/Explain active recall/);
// Create a deck and vocabulary card, preserve the optional fields, then
// cancel and confirm removal. Archived decks stay available in the library.
await button(page,'新建卡组','New deck').click();await page.locator('dialog input').first().fill('Practice');await page.locator('dialog .btn-primary').click();await page.locator('dialog').waitFor({state:'detached'});
await button(page,'添加卡片','Add card').click();await page.locator('dialog textarea').nth(0).fill('clarify');await page.locator('dialog textarea').nth(1).fill('Make an idea clear.');await page.locator('dialog textarea').nth(2).fill('Clarify the next step.');await page.locator('dialog label').filter({hasText:'音标（可选）'}).locator('input').fill('/ˈklærɪfaɪ/');await page.locator('dialog .btn-primary').click();await page.locator('dialog').waitFor({state:'detached'});
assert.equal(await page.locator('.fc-card-row').count(),1);
const clarified=await page.evaluate(()=>Object.values(window.__records).find(r=>r.data.front==='clarify'));assert.equal(clarified.data.example,'Clarify the next step.');
await button(page,'删除卡片','Delete card').click();await page.keyboard.press('Escape');await page.locator('dialog').waitFor({state:'detached'});assert.equal(await page.locator('.fc-card-row').count(),1);
await button(page,'删除卡片','Delete card').click();await page.locator('dialog .fc-danger').click();await page.locator('dialog').waitFor({state:'detached'});assert.equal(await page.locator('.fc-card-row').count(),0);
await button(page,'编辑卡组','Edit deck').click();await page.locator('dialog input[type=checkbox]').check();await page.locator('dialog .btn-primary').click();await page.locator('dialog').waitFor({state:'detached'});await page.locator('.fc-banner').waitFor();assert(await page.evaluate(()=>Object.values(window.__records).some(r=>r.data.title==='Practice'&&r.data.archived)));
await context.close();
}
{
const {page,context}=await open('zh','light',390,true);
assert(await button(page,'导入','Import').isDisabled());assert(await button(page,'添加卡片','Add card').isDisabled());
await page.locator('.fc-start .btn-primary').click();await page.locator('.fc-reveal').click();await page.locator('.fc-ratings .btn').nth(2).click();await page.waitForFunction(()=>Object.keys(window.__private).length>0);assert.equal(await page.evaluate(()=>window.__writes.length),0);await context.close();
}
assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);console.log('PASS flashcards browser recall, private persistence, CRUD conflicts, imports/export, readonly, '+(process.env.FLASHCARDS_LANGS||'zh,en')+' light/dark desktop/phone');
}finally{await browser.close();await new Promise(r=>server.close(r));}
