import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve, join, extname } from "node:path";
import { chromium } from "playwright";
import * as THREE from "three";
import { hostPath } from "./test-paths.mjs";
const root = resolve("dist/official/scene-3d"), shots = resolve("templates/scene-3d-shots");
mkdirSync(shots, { recursive: true });
const samples = Object.fromEntries(["zh", "en"].map(lang => [lang, JSON.parse(readFileSync(lang === "en" ? "templates/src/scene-3d/testdata/sample.en.json" : join(root, "sample.json"), "utf8"))]));
const csp = readFileSync(hostPath("internal/console/pages.go"), "utf8").match(/const pageCSP = ([\s\S]*?)\n\n/)[1].match(/"[^"]*"/g).map(x => JSON.parse(x)).join("");
const fixture = (lang, theme, readonly, empty) => "<script>(" + function (data, language, theme, readonly) {
  const rows = {}, callbacks = [], clone = x => JSON.parse(JSON.stringify(x));
  for (const r of data.scenes) { const { id, ...value } = r; rows[id] = { collection: "scenes", id, version: 1, data: value }; }
  window.__rows = rows; window.__writes = []; window.__downloads = []; window.__failure = null; window.__holdWrite = false;
  const emit = (id, op = "put") => callbacks.forEach(f => f({ collection: "scenes", record: id, op, data: rows[id]?.data, version: rows[id]?.version || 2 }));
  window.__agentPut = (id, data) => { rows[id] = { collection: "scenes", id, version: (rows[id]?.version || 0) + 1, data }; emit(id); };
  window.__agentDelete = id => { delete rows[id]; emit(id, "delete"); };
  document.documentElement.dataset.mycoTheme = theme; document.documentElement.style.colorScheme = theme; document.documentElement.lang = language;
  const preferences = { language, theme };
  window.myco = { features: ["preferences"], preferences, ready: Promise.resolve({ preferences, page: { id: "pg_demo", name: "Demo scenes", url: "https://workspace.example/pages/pg_demo" }, me: { name: "alex", can_edit: !readonly } }), on: () => () => {},
    data: { list: async () => ({ records: clone(Object.values(rows)), seq: 0 }), get: async (_, id) => clone(rows[id]), on: f => { callbacks.push(f); return () => {}; },
      put: async (collection, data, opts) => {
        if (readonly) throw Object.assign(Error("readonly"), { code: "permission_denied" });
        if (window.__failure) { const code = window.__failure; window.__failure = null; throw Object.assign(Error("failed"), { code }); }
        if (window.__holdWrite) await new Promise(resolve => { window.__releaseWrite = () => { window.__holdWrite = false; resolve(); }; });
        const before = rows[opts.id]; if (opts.ifVersion !== (before?.version || 0)) throw Object.assign(Error("conflict"), { code: "conflict", latest: clone(before) });
        const row = { collection, id: opts.id, version: (before?.version || 0) + 1, data: clone(data) }; rows[opts.id] = row; window.__writes.push(clone(row)); return clone(row);
      }, remove: async (_, id, opts) => { if (readonly || rows[id]?.version !== opts.ifVersion) throw Error("conflict"); delete rows[id]; window.__writes.push({ id, deleted: true }); return true; } },
    download: async (name, content) => { if (content instanceof Blob) window.__lastBlob = content; window.__downloads.push({ name, text: typeof content === "string" ? content : null, size: content.size || content.byteLength || content.length }); return { path: "Downloads/" + name }; },
  };
}.toString() + ")(" + JSON.stringify(empty ? { scenes: [] } : samples[lang]).replaceAll("<", "\\u003c") + "," + JSON.stringify(lang) + "," + JSON.stringify(theme) + "," + readonly + ");</script>";
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://local"), path = resolve(root, "." + (url.pathname === "/" ? "/index.html" : url.pathname));
  if (url.pathname === "/favicon.ico") { res.writeHead(204).end(); return; }
  if (!path.startsWith(root + "/") || !existsSync(path)) { res.writeHead(404).end(); return; }
  let bytes = readFileSync(path);
  if (extname(path) === ".html") bytes = Buffer.from(bytes.toString().replace("<head>", "<head>" + fixture(url.searchParams.get("myco_lang") || "zh", url.searchParams.get("theme") || "light", url.searchParams.has("readonly"), url.searchParams.has("empty"))));
  res.writeHead(200, { "Content-Type": ({ ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" })[extname(path)] || "application/octet-stream", "Content-Security-Policy": csp }); res.end(bytes);
});
await new Promise(done => server.listen(0, "127.0.0.1", done));
const base = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const errors = [], outside = [];
async function open({ width = 1280, lang = "zh", theme = "light", readonly = false, empty = false, noGL = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 2, colorScheme: theme === "dark" ? "light" : "dark" }), page = await ctx.newPage();
  page.on("pageerror", e => errors.push(e.message));
  page.on("request", r => { if (!r.url().startsWith(base) && !r.url().startsWith("data:") && !r.url().startsWith("blob:")) outside.push(r.url()); });
  if (noGL) await page.addInitScript(() => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function(type, ...args) { return type === "webgl2" ? null : get.call(this, type, ...args); }; });
  await page.goto(base + "/?myco_lang=" + lang + "&theme=" + theme + (readonly ? "&readonly=1" : "") + (empty ? "&empty=1" : ""));
  await page.locator(".sc-header").waitFor();
  if (!noGL) await page.waitForFunction(() => Number(document.querySelector("canvas")?.dataset.frames) >= 30);
  return { page, ctx };
}
const button = (page, name) => page.getByRole("button", { name, exact: true });
const shot = (page, name) => page.screenshot({ path: join(shots, name + ".png") });
try {
  {
    const { page, ctx } = await open();
    await page.locator('[data-object="body"] .sc-node-name').click();
    await page.getByLabel("对象名称", { exact: true }).fill("Edited room");
    await page.getByLabel("位置 X", { exact: true }).fill("-2.5"); await page.keyboard.press("Tab");
    await button(page, "应用更改").click();
    await page.waitForFunction(() => window.__rows["scene-garden"].data.objects.find(n => n.id === "body").position[0] === -2.5);
    await button(page, "撤销").click();
    await page.waitForFunction(() => window.__rows["scene-garden"].data.objects.find(n => n.id === "body").position[0] === 0);
    await button(page, "重做").click();
    await page.waitForFunction(() => window.__rows["scene-garden"].data.objects.find(n => n.id === "body").name === "Edited room");
    await button(page, "显示或隐藏：Edited room").click();
    await page.waitForFunction(() => !window.__rows["scene-garden"].data.objects.find(n => n.id === "body").visible);
    await button(page, "锁定或解锁：Edited room").click();
    assert.equal(await page.getByLabel("对象名称", { exact: true }).isDisabled(), true);
    await button(page, "锁定或解锁：Edited room").click();
    await page.getByLabel("对象名称", { exact: true }).fill("Unfinished local name");
    await page.evaluate(() => { const data = structuredClone(window.__rows["scene-garden"].data); data.note = "Agent changed the scene"; window.__agentPut("scene-garden", data); });
    await page.getByRole("status").filter({ hasText: "内容刚被修改，请载入最新版本" }).waitFor();
    assert.equal(await button(page, "应用更改").isDisabled(), true);
    await button(page, "载入最新内容").click();
    await page.getByLabel("对象名称", { exact: true }).fill("Keep this draft");
    await page.evaluate(() => { window.__failure = "unavailable"; });
    await button(page, "应用更改").click();
    await page.getByText("没有保存成功，请检查连接后重试", { exact: true }).waitFor();
    assert.equal(await page.getByLabel("对象名称", { exact: true }).inputValue(), "Keep this draft", "failed writes retain the property draft");
    await button(page, "应用更改").click();
    await page.waitForFunction(() => window.__rows["scene-garden"].data.objects.find(n => n.id === "body").name === "Keep this draft");
    await button(page, "导出场景 JSON").click();
    await page.waitForFunction(()=>window.__downloads.at(-1)?.name==="scene.json");
    const exported = await page.evaluate(() => JSON.parse(window.__downloads.at(-1).text));
    assert.equal(exported.format, "myco-scene-3d");
    await button(page, "导出当前视图 PNG").click();
    await page.waitForFunction(()=>window.__downloads.at(-1)?.name==="scene.png" && window.__lastBlob instanceof Blob);
    assert((await page.evaluate(() => window.__downloads.at(-1).size)) > 1000);
    const colors=await page.evaluate(async()=>{const bmp=await createImageBitmap(window.__lastBlob),canvas=document.createElement("canvas");canvas.width=bmp.width;canvas.height=bmp.height;const context=canvas.getContext("2d");context.drawImage(bmp,0,0);bmp.close();const {data}=context.getImageData(0,0,canvas.width,canvas.height),colors=new Set();for(let y=0;y<canvas.height;y+=30)for(let x=0;x<canvas.width;x+=30){const i=(y*canvas.width+x)*4;colors.add(data[i]+","+data[i+1]+","+data[i+2])}return colors.size});
    assert(colors>10,"PNG export contains non-uniform scene pixels, not only an empty background");
    assert((await page.evaluate(() => window.__rows["scene-garden"].version)) > 1);
    await button(page,"删除场景").click();
    await page.evaluate(()=>{const data=structuredClone(window.__rows["scene-garden"].data);data.note="New content during delete confirmation";window.__agentPut("scene-garden",data)});
    await page.getByText("场景已被修改，请取消后重新确认删除",{exact:true}).waitFor();
    assert.equal(await button(page,"确认删除").isDisabled(),true);await button(page,"取消").click();
    await ctx.close();
  }
  console.log("PASS scene editing, numeric transforms, locks, CAS conflicts, failed drafts, undo/redo and rendered exports");
  {
    const { page, ctx } = await open({ readonly: true });
    await page.locator('[data-object="body"] .sc-node-name').click();
    assert.equal(await page.getByLabel("对象名称", { exact: true }).isDisabled(), true);
    assert.equal(await page.evaluate(() => window.__writes.length), 0);
    await ctx.close();
  }
  {
    const { page, ctx } = await open({ empty: true }); await page.getByText("从一个几何体开始", { exact: true }).waitFor();
    await button(page, "新建场景").last().click(); await page.waitForFunction(() => Object.keys(window.__rows).length === 1); await ctx.close();
  }
  {
    const {page,ctx}=await open();
    await page.evaluate(()=>{const data=structuredClone(window.__rows["scene-garden"].data),node=data.objects[0];data.objects=[{...node,id:"test-box",kind:"box",name:"Drag box",parent:"",position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],color:"#dd3333"}];window.__agentPut("scene-garden",data)});
    await page.locator('[data-object="test-box"] .sc-node-name').click();await button(page,"适合视图").click();
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const rect=await page.locator("canvas").boundingBox(),camera=new THREE.PerspectiveCamera(45,rect.width/rect.height,.01,100000);
    const fov=THREE.MathUtils.degToRad(45),horizontal=2*Math.atan(Math.tan(fov/2)*camera.aspect),distance=Math.sqrt(3)/2/Math.sin(Math.min(fov,horizontal)/2)*1.1;
    camera.position.copy(new THREE.Vector3(.7,.5,1).normalize().multiplyScalar(distance));camera.lookAt(0,0,0);camera.updateMatrixWorld();
    const factor=distance*1.9*Math.tan(fov/2)/4,point=new THREE.Vector3(factor*.45,0,0).project(camera);
    const center={x:rect.x+rect.width/2,y:rect.y+rect.height/2},start={x:rect.x+(point.x+1)*rect.width/2,y:rect.y+(1-point.y)*rect.height/2},dx=start.x-center.x,dy=start.y-center.y,len=Math.hypot(dx,dy);
    const redCenter = async () => {
      const count=await page.evaluate(()=>window.__downloads.length);await button(page,"导出当前视图 PNG").click();
      await page.waitForFunction(n=>window.__downloads.length>n,count);
      return page.evaluate(async()=>{const bmp=await createImageBitmap(window.__lastBlob),c=document.createElement("canvas");c.width=bmp.width;c.height=bmp.height;const ctx=c.getContext("2d");ctx.drawImage(bmp,0,0);bmp.close();const {data}=ctx.getImageData(0,0,c.width,c.height);let xSum=0,ySum=0,n=0;for(let y=0;y<c.height;y+=2)for(let x=0;x<c.width;x+=2){const i=(y*c.width+x)*4;if(data[i]>data[i+1]*1.4&&data[i]>data[i+2]*1.4){xSum+=x;ySum+=y;n++}}if(n<100)throw Error("missing red object pixels");return{x:xSum/n,y:ySum/n}});
    };
    const beforeDrag=await redCenter();await page.evaluate(()=>{window.__holdWrite=true});
    await page.screenshot({path:join(shots,"gizmo-before.png")});
    await page.mouse.move(start.x,start.y);await page.mouse.down();await page.mouse.move(start.x+dx/len*50,start.y+dy/len*50,{steps:10});await page.mouse.up();
    await page.screenshot({path:join(shots,"gizmo-after.png")});
    await page.waitForFunction(()=>typeof window.__releaseWrite==="function");
    assert.equal(await page.evaluate(()=>window.__rows["scene-garden"].data.objects[0].position[0]),0,"shared data stays confirmed while the write waits");
    const pendingDrag=await redCenter();assert(Math.hypot(pendingDrag.x-beforeDrag.x,pendingDrag.y-beforeDrag.y)>10,"the moved object stays visible while saving");
    await page.evaluate(()=>window.__releaseWrite());
    await page.waitForFunction(()=>Math.abs(window.__rows["scene-garden"].data.objects[0].position[0])>.01);
    const savedDrag=await redCenter();assert(Math.hypot(savedDrag.x-pendingDrag.x,savedDrag.y-pendingDrag.y)<4,"the object does not snap back while its CAS write is pending");
    assert.equal(await page.evaluate(()=>window.__writes.length),1,"gizmo drag makes one CAS write at drag end");await ctx.close();
  }
  console.log("PASS real pointer drag of the translation gizmo");
  // Measure the actual renderer at the supported maximum, including a 4x4x4
  // arrangement. Timing is reported as a reference, not a cross-GPU CI SLO.
  {
    const { page, ctx } = await open();
    await page.evaluate(() => {
      const data = structuredClone(window.__rows["scene-garden"].data), template = data.objects.find(n => n.kind === "sphere");
      data.objects = Array.from({ length: 64 }, (_, i) => ({ ...template, id: "sphere-" + i, name: "Sphere " + i, parent: "", position: [(i % 4 - 1.5) * 1.5, (Math.floor(i / 4) % 4) * 1.5 + .5, (Math.floor(i / 16) - 1.5) * 1.5], scale: [1, 1, 1] }));
      window.__agentPut("scene-garden", data);
    });
    await button(page, "适合视图").click();
    const c = page.locator("canvas"), rect = await c.boundingBox();
    await page.mouse.move(rect.x + rect.width * .6, rect.y + rect.height * .5);
    await page.mouse.down();
    const measuring = page.evaluate(async () => {
      const frames = []; let before = performance.now(); const c = document.querySelector("canvas"), start = Number(c.dataset.rendered);
      for (let i = 0; i < 100; i++) await new Promise(resolve => requestAnimationFrame(now => { if (i > 15) frames.push(now - before); before = now; resolve(); }));
      frames.sort((a, b) => a - b);
      return { objects: 64, triangles: Number(c.dataset.triangles), calls: Number(c.dataset.draws), render_ms: Number(c.dataset.renderMs), rendered_during_orbit: Number(c.dataset.rendered) - start, frame_p50_ms: frames[Math.floor(frames.length * .5)], frame_p95_ms: frames[Math.floor(frames.length * .95)], viewport: [c.clientWidth, c.clientHeight], renderer: "Chromium SwiftShader", device_pixel_ratio: devicePixelRatio };
    });
    for (let i = 0; i < 45; i++) { await page.mouse.move(rect.x + rect.width * .6 + Math.sin(i / 5) * 100, rect.y + rect.height * .5 + Math.cos(i / 5) * 50); await page.waitForTimeout(35); }
    await page.mouse.up(); const metrics = await measuring;
    assert(metrics.rendered_during_orbit > 20, "the benchmark really renders during mouse orbit");
    await page.waitForFunction(() => {
      const c=document.querySelector("canvas"),f=Number(c.dataset.frames),r=Number(c.dataset.rendered);
      const old=window.__settle||{frame:0,rendered:-1,stable:0};
      if(f!==old.frame)window.__settle={frame:f,rendered:r,stable:r===old.rendered?old.stable+f-old.frame:0};
      return window.__settle?.stable>=90;
    },null,{timeout:30000});
    const idle=await c.getAttribute("data-rendered"),frame=Number(await c.getAttribute("data-frames"));
    await page.waitForFunction(before=>Number(document.querySelector("canvas").dataset.frames)>=before+60,frame);
    assert.equal(await c.getAttribute("data-rendered"),idle,"idle scenes stop GPU rendering after orbit damping settles");
    assert(metrics.triangles >= 33792 && metrics.triangles < 40000); assert(metrics.calls < 75);
    writeFileSync(join(shots, "performance.json"), JSON.stringify(metrics, null, 2)); console.log("MEASURE", JSON.stringify(metrics));
    await ctx.close();
  }
  {
    // A self-contained, original triangle fixture; the file is never persisted.
    const makeGLB = (external = false, invalidName = false, outsize = false) => {
      const json = {asset:{version:"2.0"},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0}}]}],buffers:[{byteLength:36,...(external?{uri:"https://assets.example/model.bin"}:{})}],bufferViews:[{buffer:0,byteLength:36}],accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3",min:[0,0,0],max:[1,1,0]}]};
      if(invalidName)json.nodes[0].name={invalid:true};
      const text=Buffer.from(JSON.stringify(json)), padded=Buffer.alloc(Math.ceil(text.length/4)*4,32);text.copy(padded);
      const bin=Buffer.from(new Float32Array([0,0,0,outsize?20000:1,0,0,0,outsize?20000:1,0]).buffer), result=Buffer.alloc(28+padded.length+bin.length);
      result.writeUInt32LE(0x46546c67,0);result.writeUInt32LE(2,4);result.writeUInt32LE(result.length,8);result.writeUInt32LE(padded.length,12);result.writeUInt32LE(0x4e4f534a,16);padded.copy(result,20);result.writeUInt32LE(bin.length,20+padded.length);result.writeUInt32LE(0x004e4942,24+padded.length);bin.copy(result,28+padded.length);return result;
    };
    const {page,ctx}=await open(); const before=await page.evaluate(()=>JSON.stringify(window.__rows));
    await page.locator('input[accept=".glb"]').setInputFiles({name:"triangle.glb",mimeType:"model/gltf-binary",buffer:makeGLB()});
    await button(page,"退出预览").waitFor(); assert.equal(await button(page,"应用更改").isDisabled(),true);
    assert.equal(await page.evaluate(()=>JSON.stringify(window.__rows)),before);
    await button(page,"退出预览").click();
    // 62 instances x 800 triangles exercises both the draw and triangle limits.
    const gridGLB=(count)=>{
      const positions=[],indices=[];for(let y=0;y<=20;y++)for(let x=0;x<=20;x++)positions.push(x/10,Math.sin(x/4)*.1,y/10);
      for(let y=0;y<20;y++)for(let x=0;x<20;x++){const a=y*21+x;indices.push(a,a+1,a+21,a+1,a+22,a+21)}
      const vertices=Buffer.from(new Float32Array(positions).buffer),faces=Buffer.from(new Uint16Array(indices).buffer),bin=Buffer.concat([vertices,faces]);
      const json={asset:{version:"2.0"},scene:0,scenes:[{nodes:Array.from({length:count},(_,i)=>i)}],nodes:Array.from({length:count},(_,i)=>({mesh:0,translation:[i%8*2,0,Math.floor(i/8)*2]})),meshes:[{primitives:[{attributes:{POSITION:0},indices:1}]}],buffers:[{byteLength:bin.length}],bufferViews:[{buffer:0,byteOffset:0,byteLength:vertices.length},{buffer:0,byteOffset:vertices.length,byteLength:faces.length}],accessors:[{bufferView:0,componentType:5126,count:441,type:"VEC3",min:[0,-.1,0],max:[2,.1,2]},{bufferView:1,componentType:5123,count:indices.length,type:"SCALAR"}]};
      const text=Buffer.from(JSON.stringify(json)),padded=Buffer.alloc(Math.ceil(text.length/4)*4,32);text.copy(padded);const result=Buffer.alloc(28+padded.length+bin.length);
      result.writeUInt32LE(0x46546c67,0);result.writeUInt32LE(2,4);result.writeUInt32LE(result.length,8);result.writeUInt32LE(padded.length,12);result.writeUInt32LE(0x4e4f534a,16);padded.copy(result,20);result.writeUInt32LE(bin.length,20+padded.length);result.writeUInt32LE(0x004e4942,24+padded.length);bin.copy(result,28+padded.length);return result;
    };
    await page.locator('input[accept=".glb"]').setInputFiles({name:"bounded-grid.glb",mimeType:"model/gltf-binary",buffer:gridGLB(62)});
    await button(page,"退出预览").waitFor();await page.waitForFunction(()=>Number(document.querySelector("canvas").dataset.triangles)===49600);
    const rect=await page.locator("canvas").boundingBox();await page.mouse.move(rect.x+rect.width*.6,rect.y+rect.height*.5);await page.mouse.down();
    const start=await page.locator("canvas").getAttribute("data-rendered");for(let i=0;i<35;i++){await page.mouse.move(rect.x+rect.width*.6+Math.sin(i/6)*80,rect.y+rect.height*.5+Math.cos(i/6)*30);await page.waitForTimeout(30)}await page.mouse.up();
    const measured=await page.locator("canvas").evaluate((c,start)=>({triangles:Number(c.dataset.triangles),draws:Number(c.dataset.draws),render_ms:Number(c.dataset.renderMs),rendered_during_orbit:Number(c.dataset.rendered)-Number(start),renderer:"Chromium SwiftShader",nodes:62,bytes:0}),start);
    measured.bytes=gridGLB(62).length;assert.equal(measured.triangles,49600);assert(measured.draws<=64);assert(measured.rendered_during_orbit>15);
    writeFileSync(join(shots,"glb-performance.json"),JSON.stringify(measured,null,2));console.log("MEASURE GLB",JSON.stringify(measured));
    assert.equal(await page.evaluate(()=>JSON.stringify(window.__rows)),before);await button(page,"退出预览").click();
    await page.locator('input[accept=".glb"]').setInputFiles({name:"over-budget.glb",mimeType:"model/gltf-binary",buffer:gridGLB(63)});
    await page.getByText("模型超过预览限制：8 MiB、128 节点、64 绘制批次、5 万三角面",{exact:true}).waitFor();
    await page.locator('input[accept=".glb"]').setInputFiles({name:"external.glb",mimeType:"model/gltf-binary",buffer:makeGLB(true)});
    await page.getByText("此 GLB 含不支持的内容：仅接受无贴图、无扩展的自包含静态模型",{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>JSON.stringify(window.__rows)),before);assert.equal(await button(page,"退出预览").count(),0);
    await page.locator('input[accept=".glb"]').setInputFiles({name:"invalid.glb",mimeType:"model/gltf-binary",buffer:makeGLB(false,true)});
    await page.getByText("文件无效或不在支持范围内",{exact:true}).waitFor();
    await page.locator('input[accept=".glb"]').setInputFiles({name:"false-bounds.glb",mimeType:"model/gltf-binary",buffer:makeGLB(false,false,true)});
    await page.getByText("模型超过预览限制：8 MiB、128 节点、64 绘制批次、5 万三角面",{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>JSON.stringify(window.__rows)),before);
    await page.locator('input[accept=".json"]').setInputFiles({name:"copy.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify({format:"myco-scene-3d",version:1,scene:samples.zh.scenes[0]&&(({id,...data})=>data)(samples.zh.scenes[0])}))});
    await page.waitForFunction(()=>Object.keys(window.__rows).length===3);
    await ctx.close();
  }
  {
    const {page,ctx}=await open({noGL:true});await page.locator(".sc-fallback").waitFor();
    assert.equal(await button(page,"方块").isDisabled(),true);await button(page,"导出场景 JSON").click();
    assert.equal(await page.evaluate(()=>window.__downloads.length),1);assert.equal(await page.evaluate(()=>window.__writes.length),0);await ctx.close();
  }
  {
    const {page,ctx}=await open();await page.evaluate(()=>document.querySelector("canvas").getContext("webgl2").getExtension("WEBGL_lose_context").loseContext());
    await page.locator(".sc-fallback").waitFor();assert.equal(await button(page,"导出当前视图 PNG").isDisabled(),true);await ctx.close();
  }
  console.log("PASS local GLB preview without writes, external-resource rejection, JSON import, unavailable WebGL2 and context loss");
  for (const lang of ["zh", "en"]) for (const theme of ["light", "dark"]) for (const width of [1280, 390, 320]) {
    const { page, ctx } = await open({ lang, theme, width });
    assert.equal(await page.evaluate(() => document.querySelector(".sc-header").scrollWidth > innerWidth), false, "header fits narrow screens");
    assert.equal(await page.locator(".sc-work").evaluate(el => el.scrollWidth > el.clientWidth + 1), false, "workspace fits its viewport");
    if (width < 760) {
      await page.getByText(lang === "en" ? "Phone viewing mode: orbit the scene and preview models; use a wider screen to edit." : "手机浏览模式：可旋转视图和预览模型；编辑请使用宽屏。", { exact: true }).waitFor();
      await button(page, lang === "en" ? "Scenes and layers" : "场景与图层").click();
      await page.locator(".sc-node-name").first().click();
      assert.equal(await page.evaluate(() => window.__writes.length), 0, "phone browsing never writes scene data");
      await button(page, lang === "en" ? "Scenes and layers" : "场景与图层").click();
    }
    if (lang === "en") {
      const chrome = await page.locator(".sc-header,.sc-tools,.sc-add,.sc-inspector").allTextContents();
      assert.equal(chrome.some(t => /[\u3400-\u9fff]/.test(t)), false, "English chrome is translated");
    }
    await shot(page, (width < 760 ? "phone-" + width + "-" : "scene-") + lang + "-" + theme);
    await ctx.close();
  }
  assert.deepEqual(errors, []); assert.deepEqual(outside, []);
  console.log("PASS scene WebGL, read-only, mobile browsing, language/theme and bounded-load renderer");
} finally { await browser.close(); server.close(); }
