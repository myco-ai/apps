import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { themeMedia } from "../_lib/appearance";
import { effectiveLocked, type Kind, type SceneData, type SceneObject, type Vec } from "./domain";
import { inspectGLB } from "./glb";

export type TransformMode = "translate" | "rotate" | "scale";
export type Transform = Pick<SceneObject, "position" | "rotation" | "scale">;
type Options = { onSelect: (id: string) => void; onTransform: (id: string, pose: Transform, version: number) => void; onLost: () => void };
const geometry = (kind: Kind): THREE.BufferGeometry | null => {
  switch (kind) {
    case "box": return new THREE.BoxGeometry(1, 1, 1);
    case "sphere": return new THREE.SphereGeometry(.5, 24, 12);
    case "cylinder": return new THREE.CylinderGeometry(.5, .5, 1, 24);
    case "cone": return new THREE.ConeGeometry(.5, 1, 24);
    case "torus": return new THREE.TorusGeometry(.38, .12, 8, 24);
    case "plane": return new THREE.PlaneGeometry(2, 2);
    default: return null;
  }
};
function disposeGroup(group: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>(), materials = new Set<THREE.Material>();
  group.traverse(object => {
    const mesh = object as THREE.Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry);
    if (mesh.material) for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) materials.add(m);
  });
  for (const g of geometries) g.dispose(); for (const m of materials) m.dispose();
}
export class SceneEngine {
  readonly renderer: THREE.WebGLRenderer;
  private world = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(45, 1, .01, 100000);
  private orbit: OrbitControls;
  private transform: TransformControls;
  private content = new THREE.Group();
  private grid: THREE.GridHelper;
  private box = new THREE.BoxHelper(new THREE.Object3D());
  private nodes = new Map<string, THREE.Object3D>();
  private resize: ResizeObserver;
  private media = themeMedia();
  private frame = 0;
  private disposed = false;
  private preview: THREE.Group | null = null;
  private importGeneration = 0;
  private rowVersion = 0;
  private data: SceneData = { title: "", note: "", objects: [] };
  private selected = "";
  private editable = false;
  private dragVersion = 0;
  private down: { x: number; y: number; gizmo: boolean } | null = null;
  private dirty = true;
  private invalidate = () => { this.dirty = true; };
  constructor(readonly canvas: HTMLCanvasElement, private opts: Options) {
    const context = canvas.getContext("webgl2", { antialias: true, alpha: false });
    if (!context) throw Error("webgl_unavailable");
    this.renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.camera.position.set(5, 4, 7);
    this.orbit = new OrbitControls(this.camera, canvas); this.orbit.target.set(0, .5, 0);
    this.orbit.addEventListener("change", this.invalidate);
    this.orbit.enableDamping = true; this.orbit.maxDistance = 20000; this.orbit.minDistance = .1;
    this.transform = new TransformControls(this.camera, canvas);
    this.transform.addEventListener("change", this.invalidate);
    this.transform.setTranslationSnap(.1); this.transform.setRotationSnap(THREE.MathUtils.degToRad(5)); this.transform.setScaleSnap(.1);
    this.world.add(this.transform.getHelper(), this.content);
    this.grid = new THREE.GridHelper(40, 40); this.world.add(this.grid);
    this.box.material = new THREE.LineBasicMaterial({ color: 0x64748b }); this.box.visible = false; this.world.add(this.box);
    this.world.add(new THREE.HemisphereLight(0xffffff, 0x9aa5b1, 2.5));
    const sun = new THREE.DirectionalLight(0xffffff, 3); sun.position.set(5, 8, 4); this.world.add(sun);
    this.transform.addEventListener("dragging-changed", event => {
      this.orbit.enabled = !event.value;
      if (event.value) this.dragVersion = this.rowVersion;
      else if (this.transform.object && this.editable && this.dragVersion === this.rowVersion) {
        const object = this.transform.object;
        const vec = (array: number[]) => array.map(v => Math.round(v * 1000) / 1000) as Vec;
        this.opts.onTransform(String(object.userData.id), {
          position: vec(object.position.toArray()),
          rotation: vec([object.rotation.x, object.rotation.y, object.rotation.z].map(THREE.MathUtils.radToDeg)),
          scale: vec(object.scale.toArray()),
        }, this.dragVersion);
      }
    });
    canvas.addEventListener("pointerdown", this.pointerDown);
    canvas.addEventListener("pointerup", this.pointerUp);
    canvas.addEventListener("webglcontextlost", this.contextLost);
    this.resize = new ResizeObserver(this.measure); this.resize.observe(canvas.parentElement!);
    this.media.addEventListener("change", this.theme); this.theme(); this.measure();
    let counter = 0, rendered = 0, renderMs = 0;
    const animate = () => {
      if (this.disposed) return;
      this.frame = requestAnimationFrame(animate); this.orbit.update();
      if (this.dirty) {
        if (this.box.visible && this.nodes.has(this.selected)) this.box.setFromObject(this.nodes.get(this.selected)!);
        const start = performance.now(); this.renderer.render(this.world, this.camera);
        renderMs = performance.now() - start; rendered++; this.dirty = false;
      }
      if (++counter % 30 === 0) {
        canvas.dataset.renderMs = String(Math.round(renderMs * 100) / 100);
        canvas.dataset.triangles = String(this.renderer.info.render.triangles);
        canvas.dataset.draws = String(this.renderer.info.render.calls);
        canvas.dataset.frames = String(counter);
        canvas.dataset.rendered = String(rendered);
      }
    };
    animate();
  }
  private pointerDown = (event: PointerEvent) => { this.down = { x: event.clientX, y: event.clientY, gizmo: !!this.transform.axis }; };
  private pointerUp = (event: PointerEvent) => {
    if (!this.down || this.down.gizmo || this.preview || Math.hypot(event.clientX - this.down.x, event.clientY - this.down.y) > 5) { this.down = null; return; }
    this.down = null;
    const rect = this.canvas.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1), this.camera);
    const hits = ray.intersectObjects(this.content.children, true).filter(h => h.object.visible && this.isVisible(h.object));
    this.opts.onSelect(hits.length ? String(hits[0].object.userData.id || "") : "");
  };
  private isVisible(object: THREE.Object3D) { let p: THREE.Object3D | null = object; while (p) { if (!p.visible) return false; p = p.parent; } return true; }
  private contextLost = (event: Event) => { event.preventDefault(); this.dispose(); this.opts.onLost(); };
  private measure = () => {
    if (this.disposed) return;
    const rect = this.canvas.parentElement!.getBoundingClientRect();
    this.renderer.setSize(Math.max(1, rect.width), Math.max(1, rect.height), false);
    this.camera.aspect = Math.max(1, rect.width) / Math.max(1, rect.height); this.camera.updateProjectionMatrix();
    this.invalidate();
  };
  private theme = () => {
    this.world.background = new THREE.Color(this.media.matches ? "#202225" : "#f2f3f5");
    const materials = Array.isArray(this.grid.material) ? this.grid.material : [this.grid.material];
    for (const material of materials) (material as THREE.LineBasicMaterial).color.set(this.media.matches ? "#41464d" : "#ccd0d7");
    this.invalidate();
  };
  sync(scene: SceneData, version: number, selected: string, editable: boolean, mode: TransformMode, saving = false) {
    if (this.disposed) return;
    const changed = JSON.stringify(scene.objects) !== JSON.stringify(this.data.objects);
    if (changed) {
      this.transform.detach(); this.orbit.enabled = true;
      disposeGroup(this.content); this.content.clear(); this.nodes.clear();
      for (const item of scene.objects) {
        const shape = geometry(item.kind);
        const node = shape ? new THREE.Mesh(shape, new THREE.MeshStandardMaterial({ color: item.color, roughness: item.roughness, metalness: item.metalness, side: THREE.DoubleSide })) : new THREE.Group();
        node.name = item.name; node.userData.id = item.id;
        node.position.fromArray(item.position); node.rotation.set(...item.rotation.map(THREE.MathUtils.degToRad) as Vec);
        node.scale.fromArray(item.scale); node.visible = item.visible; this.nodes.set(item.id, node);
      }
      for (const item of scene.objects) (this.nodes.get(item.parent) || this.content).add(this.nodes.get(item.id)!);
    }
    this.data = scene; this.rowVersion = version; this.selected = selected; this.editable = editable;
    if (!changed && !this.transform.dragging && !saving) for (const item of scene.objects) {
      const node = this.nodes.get(item.id)!;
      node.position.fromArray(item.position); node.rotation.set(...item.rotation.map(THREE.MathUtils.degToRad) as Vec); node.scale.fromArray(item.scale);
    }
    this.transform.setMode(mode);
    const active = this.nodes.get(selected);
    if (active && editable && !this.preview && !effectiveLocked(scene, selected) && this.isVisible(active)) this.transform.attach(active); else this.transform.detach();
    this.box.visible = !!active && !this.preview && this.isVisible(active);
    if (active && this.box.visible) this.box.setFromObject(active);
    this.invalidate();
  }
  fit() {
    const root = this.preview || this.content;
    const box = new THREE.Box3().setFromObject(root);
    if (box.isEmpty()) { this.orbit.target.set(0, .5, 0); this.camera.position.set(5, 4, 7); return; }
    const center = box.getCenter(new THREE.Vector3()), size = Math.max(.5, box.getSize(new THREE.Vector3()).length());
    const vertical = THREE.MathUtils.degToRad(this.camera.fov), horizontal = 2 * Math.atan(Math.tan(vertical / 2) * this.camera.aspect);
    const distance = size / 2 / Math.sin(Math.min(vertical, horizontal) / 2) * 1.1;
    this.orbit.target.copy(center); this.camera.position.copy(center).add(new THREE.Vector3(.7, .5, 1).normalize().multiplyScalar(distance)); this.orbit.update(); this.invalidate();
  }
  async loadGLB(buffer: ArrayBuffer) {
    inspectGLB(buffer);
    const generation = ++this.importGeneration;
    const manager = new THREE.LoadingManager(); manager.setURLModifier(() => { throw Error("unsupported_glb"); });
    let loaded;
    try { loaded = await new GLTFLoader(manager).parseAsync(buffer, ""); }
    catch { throw Error("invalid_glb"); }
    try {
      loaded.scene.traverse(object => {
        const mesh = object as THREE.Mesh;
        if (!mesh.geometry) return;
        const positions = mesh.geometry.getAttribute("position");
        if (!positions) throw Error("invalid_glb");
        for (let i = 0; i < positions.count; i++) for (const n of [positions.getX(i), positions.getY(i), positions.getZ(i)]) if (!Number.isFinite(n) || Math.abs(n) > 1_000_000) throw Error("invalid_glb");
        for (const attribute of Object.values(mesh.geometry.attributes)) for (let i = 0; i < attribute.count; i++) {
          const values = [attribute.getX(i), attribute.getY(i), ...(attribute.itemSize > 2 ? [attribute.getZ(i)] : []), ...(attribute.itemSize > 3 ? [attribute.getW(i)] : [])];
          if (values.some(n => !Number.isFinite(n))) throw Error("invalid_glb");
        }
        const indices = mesh.geometry.getIndex();
        if (indices) for (let i = 0; i < indices.count; i++) if (indices.getX(i) >= positions.count) throw Error("invalid_glb");
        // Bounds supplied by a file are hints. Admission and camera fitting
        // must use the actual decoded vertices, including for shared geometry.
        mesh.geometry.computeBoundingBox(); mesh.geometry.computeBoundingSphere();
      });
      const bounds = new THREE.Box3().setFromObject(loaded.scene), size = bounds.getSize(new THREE.Vector3()).length();
      if (size <= 0) throw Error("empty_glb");
      if (!Number.isFinite(size) || size > 10000) throw Error("glb_limit");
      if (this.disposed || generation !== this.importGeneration) { disposeGroup(loaded.scene); return false; }
      this.clearPreview(); this.preview = loaded.scene; this.world.add(this.preview); this.content.visible = false;
      this.transform.detach(); this.box.visible = false; this.fit(); return true;
    } catch (error) { disposeGroup(loaded.scene); throw error; }
  }
  clearPreview() {
    this.importGeneration++;
    if (this.preview) { this.world.remove(this.preview); disposeGroup(this.preview); this.preview = null; }
    this.content.visible = true;
    this.invalidate();
  }
  png(): Promise<Blob> {
    this.renderer.render(this.world, this.camera);
    return new Promise((resolve, reject) => this.canvas.toBlob(blob => blob ? resolve(blob) : reject(Error("export_failed")), "image/png"));
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.importGeneration++; cancelAnimationFrame(this.frame);
    this.resize.disconnect(); this.media.removeEventListener("change", this.theme);
    this.canvas.removeEventListener("pointerdown", this.pointerDown); this.canvas.removeEventListener("pointerup", this.pointerUp); this.canvas.removeEventListener("webglcontextlost", this.contextLost);
    this.transform.detach(); this.transform.dispose(); this.orbit.dispose();
    disposeGroup(this.world); this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
