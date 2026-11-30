import * as T from "three";
import {
  AHEAD, BEHIND, CHUNK, DEFAULT_SPEED, approachSpeed, regionAt, routeX, routeY, seeded, terrainY,
  type Light, type View,
} from "./route";

const WATER_Y = -2.3;
const WIDTH = 280;
const STEP = 8;
const TILE = 16;
const CAR_LENGTH = 11.2;

type Shared = ReturnType<typeof sharedMeshes>;

function sharedMeshes() {
  const water = new T.MeshPhongMaterial({ color: 0x498e95, shininess: 55, specular: 0xa9bacb });
  water.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 waterPoint;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nwaterPoint = (modelMatrix * vec4(position, 1.)).xz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 waterPoint;")
      .replace("#include <color_fragment>", `
        #include <color_fragment>
        vec2 p = waterPoint;
        float swell = sin(p.y * .8 + sin(p.x * .19) * 1.8) * sin(p.y * .37 - p.x * .018);
        float ripples = smoothstep(.70, 1., swell) * (.65 + .35 * sin(p.x * .24 + p.y * .23));
        diffuseColor.rgb *= .88 + .12 * sin(p.x * .05 + p.y * .03);
        diffuseColor.rgb += vec3(.032, .054, .065) * ripples;
      `);
  };
  return {
    cube: new T.BoxGeometry(),
    cone: new T.ConeGeometry(1, 1, 5),
    wheel: new T.CylinderGeometry(0.43, 0.43, 0.28, 12),
    trees: new T.MeshLambertMaterial({ color: 0xffffff, flatShading: true }),
    wood: new T.MeshLambertMaterial({ color: 0x71594d }),
    steel: new T.MeshLambertMaterial({ color: 0x909ba7 }),
    gravel: new T.MeshLambertMaterial({ color: 0x59656b }),
    rock: new T.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: T.DoubleSide }),
    water,
  };
}

function instances(group: T.Group, geometry: T.BufferGeometry, material: T.Material, count: number) {
  const mesh = new T.InstancedMesh(geometry, material, count);
  group.add(mesh);
  return mesh;
}

const object = new T.Object3D();
function place(mesh: T.InstancedMesh, index: number, x: number, y: number, z: number,
  width: number, height: number, length: number, yaw = 0) {
  object.position.set(x, y, z);
  object.rotation.set(0, yaw, 0);
  object.scale.set(width, height, length);
  object.updateMatrix();
  mesh.setMatrixAt(index, object.matrix);
}

function ground(start: number): T.BufferGeometry {
  const positions: number[] = [], colors: number[] = [], indices: number[] = [];
  const tint = new T.Color();
  const rock = new T.Color(0x667993), grass = new T.Color(0x8db1a0), snow = new T.Color(0xf3eef3);
  const rows = CHUNK / STEP;
  const outer = Array.from({ length: Math.floor(WIDTH / TILE) }, (_, i) => (i + 1) * TILE);
  const offsets = [-WIDTH, ...outer.map((x) => -x).reverse(), -4, 0, 4, ...outer, WIDTH];
  const columns = offsets.length - 1;
  for (let row = 0; row <= rows; row++) {
    const distance = start + row * STEP;
    for (let col = 0; col <= columns; col++) {
      const offset = offsets[col];
      const height = terrainY(offset, distance);
      positions.push(routeX(distance) + offset, height, -row * STEP);
      if (Math.abs(offset) < 7 && height < 2) tint.copy(rock);
      else tint.copy(grass).lerp(rock, 0.40 + 0.28 * Math.sin(col * 2.7 + distance / 17));
      tint.lerp(snow, T.MathUtils.smoothstep(height + 4 * Math.sin(distance / 15 + offset), 8, 40));
      colors.push(tint.r, tint.g, tint.b);
      if (row < rows && col < columns) {
        const i = row * (columns + 1) + col;
        indices.push(i, i + 1, i + columns + 1, i + 1, i + columns + 2, i + columns + 1);
      }
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  geo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

class Section {
  readonly group = new T.Group();
  private ground: T.BufferGeometry;
  constructor(index: number, assets: Shared) {
    const start = index * CHUNK;
    this.ground = ground(start);
    this.group.add(new T.Mesh(this.ground, assets.rock));
    const water = new T.Mesh(assets.cube, assets.water);
    water.position.set(routeX(start) + 145, WATER_Y - 0.25, -CHUNK / 2);
    water.scale.set(292, 0.5, CHUNK);
    this.group.add(water);
    const count = CHUNK / 2;
    const sleepers = instances(this.group, assets.cube, assets.wood, count);
    const rails = instances(this.group, assets.cube, assets.steel, count * 2);
    const gravel = instances(this.group, assets.cube, assets.gravel, count);
    for (let i = 0; i < count; i++) {
      const d = start + i * 2;
      const x = routeX(d), y = routeY(d), x2 = routeX(d + 2), y2 = routeY(d + 2);
      const yaw = -Math.atan2(x2 - x, 2);
      place(sleepers, i, x, y + 0.04, -i * 2, 2.65, 0.16, 0.38, yaw);
      place(gravel, i, (x + x2) / 2, y - 0.12, -i * 2 - 1, 3.75, 0.27, 2.04, yaw);
      for (let side = 0; side < 2; side++) {
        place(rails, i * 2 + side, (x + x2) / 2 + (side ? 0.82 : -0.82), (y + y2) / 2 + 0.16, -i * 2 - 1, 0.105, 0.11, 2.05, yaw);
      }
    }
    const masts = instances(this.group, assets.cube, assets.steel, 8);
    for (let i = 0; i < 4; i++) {
      const d = start + 16 + i * 32, y = routeY(d), x = routeX(d);
      place(masts, 2 * i, x - 3.5, y + 2.9, -(d - start), 0.16, 6.4, 0.16);
      place(masts, 2 * i + 1, x - 1.65, y + 5.5, -(d - start), 3.82, 0.10, 0.12);
    }

    const trees = instances(this.group, assets.cone, assets.trees, 120);
    const trunks = instances(this.group, assets.cube, assets.wood, 60);
    const rand = seeded(index);
    const forest = regionAt(start + CHUNK / 2) === "forest";
    let planted = 0;
    for (let i = 0; i < (forest ? 60 : 34); i++) {
      const d = start + rand() * CHUNK;
      const offset = (6 + rand() ** 2 * (forest ? 126 : 95)) * (rand() < 0.65 ? -1 : 1);
      const y = terrainY(offset, d), h = 3 + rand() * 6;
      if (y < WATER_Y + 0.3) continue;
      const x = routeX(d) + offset, z = start - d;
      place(trunks, planted, x, y + h * 0.24, z, 0.23, h * 0.54, 0.23);
      const color = new T.Color(rand() < 0.5 ? 0x3e6e69 : 0x254e54);
      for (let layer = 0; layer < 2; layer++) {
        const w = h * (layer ? 0.19 : 0.28);
        place(trees, planted * 2 + layer, x, y + h * (layer ? 0.74 : 0.49), z, w, h * 0.52, w, (rand() - 0.5) * Math.PI);
        trees.setColorAt(planted * 2 + layer, color);
      }
      planted++;
    }
    trees.count = planted * 2;
    trunks.count = planted;
  }
  dispose() {
    this.ground.dispose();
    for (const mesh of this.group.children) if (mesh instanceof T.InstancedMesh) mesh.dispose();
  }
}

function sky() {
  return new T.Mesh(new T.SphereGeometry(910, 24, 16), new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false,
    uniforms: {
      top: { value: new T.Color() }, horizon: { value: new T.Color() }, night: { value: 0 },
    },
    vertexShader: `
      varying vec3 ray;
      void main() { ray = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }
    `,
    fragmentShader: `
      varying vec3 ray;
      uniform vec3 top, horizon;
      uniform float night;
      void main() {
        vec3 n = normalize(ray);
        float elevation = max(n.y, 0.);
        vec3 color = mix(horizon, top, smoothstep(0., .72, elevation));
        float glow = max(0., dot(n, normalize(vec3(-.29, .25, .92))));
        float clouds = sin(n.y * 39. + sin(n.x * 8. + n.z * 6.)) + .37 * sin(n.y * 78. + n.x * 11.);
        float cloud = smoothstep(.65, 1.03, clouds) * smoothstep(.02, .17, elevation) * (1. - smoothstep(.28, .62, elevation));
        color = mix(color, vec3(.85, .58, .53), cloud * .31 * (1. - night * .78));
        color += vec3(.42, .31, .21) * pow(glow, 16.) * (1. - night * .75);
        color += vec3(1., .83, .65) * smoothstep(.99945, .99976, glow) * (1. - night * .63);
        vec2 skyUV = vec2(atan(n.x, n.z), elevation) * 220.;
        vec2 cell = floor(skyUV);
        float star = step(.98, fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453));
        color += vec3(.55,.76,1.) * star * (1. - smoothstep(.08,.21,length(fract(skyUV) - .5))) * night * smoothstep(0., .28, elevation);
        gl_FragColor = vec4(color, 1.);
        #include <colorspace_fragment>
      }
    `,
  }));
}

function buildTrain(assets: Shared) {
  const paint = (color: number) => new T.MeshLambertMaterial({ color });
  const cream = paint(0xf2e6cb), steel = paint(0x222c37), red = paint(0xc45235);
  const window = paint(0x29465d);
  const glass = new T.MeshLambertMaterial({ color: 0xecc286, emissive: 0xffa350 });
  const lamp = new T.MeshBasicMaterial({ color: 0xffe7ad });
  const box = (car: T.Group, material: T.Material, x: number, y: number, z: number, w: number, h: number, l: number) => {
    const mesh = new T.Mesh(assets.cube, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, l);
    car.add(mesh);
  };
  const cars = Array.from({ length: 5 }, (_, index) => {
    const car = new T.Group();
    box(car, steel, 0, .86, 0, 2.65, .31, 10.65);
    box(car, cream, 0, 2.18, 0, 2.77, 2.42, 10.65);
    box(car, steel, 0, 3.48, 0, 2.61, .28, 10.45);
    box(car, red, 0, 1.39, 0, 2.82, .49, 10.7);
    box(car, steel, 0, .83, 5.58, .55, .25, .78);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 6; i++) {
        const z = -4.05 + i * 1.6;
        box(car, steel, side * 1.397, 2.55, z, .04, .89, 1.37);
        box(car, index === 0 && i === 0 ? window : glass, side * 1.426, 2.55, z, .038, .71, 1.17);
      }
      for (const z of [-3.52, -2.47, 2.47, 3.52]) {
        const wheel = new T.Mesh(assets.wheel, steel);
        wheel.position.set(side * .84, .54, z);
        wheel.rotation.z = Math.PI / 2;
        car.add(wheel);
      }
    }
    if (index === 0) {
      box(car, red, 0, 1.75, -5.44, 2.64, 1.46, .38);
      box(car, window, 0, 2.73, -5.36, 2.38, .73, .19);
      for (const x of [-.85, .85]) box(car, lamp, x, 1.83, -5.65, .32, .23, .075);
      for (let n = 0; n < 2; n++) {
        const arm = new T.Mesh(assets.cube, steel);
        arm.position.set(0, 4.03, n ? 1.62 : 2.53);
        arm.scale.set(.15, .98, .13);
        arm.rotation.x = n ? .66 : -.66;
        car.add(arm);
      }
      box(car, steel, 0, 4.43, 2.08, 1.14, .11, .25);
    } else {
      box(car, window, 0, 2.18, 5.34, .68, 1.9, .08);
    }
    return car;
  });
  return { cars, materials: [cream, steel, red, window, glass, lamp], glass };
}

export class Ride {
  private readonly renderer: T.WebGLRenderer;
  private readonly world = new T.Scene();
  private readonly fog = new T.FogExp2(0x96a7b7, 0.0031);
  private readonly camera = new T.PerspectiveCamera(56, 1, .13, 970);
  private readonly atmosphere = sky();
  private readonly ambient = new T.HemisphereLight(0xf9e4d3, 0x658398, 2.1);
  private readonly sun = new T.DirectionalLight(0xffe0b9, 2.0);
  private readonly assets = sharedMeshes();
  private readonly train = buildTrain(this.assets);
  private readonly sections = new Map<number, Section>();
  private readonly observer: ResizeObserver;
  private frameId = 0;
  private segment = Number.NaN;
  private previous = 0;
  private lastStatus = -1;
  private dirty = true;
  private distance = 4;
  private speed = DEFAULT_SPEED;
  private target = DEFAULT_SPEED;
  private paused = false;
  private view: View = "exterior";
  private light: Light = "day";
  private look = new T.Vector3();

  onStatus?: (distance: number, speed: number) => void;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "low-power" });
    this.renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
    this.renderer.outputColorSpace = T.SRGBColorSpace;
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.world.fog = this.fog;
    this.sun.position.set(62, 46, -58);
    this.world.add(this.atmosphere, this.ambient, this.sun, ...this.train.cars);
    this.setLight("day");
    const resize = () => {
      this.renderer.setSize(Math.max(1, canvas.clientWidth), Math.max(1, canvas.clientHeight), false);
      this.camera.aspect = Math.max(1, canvas.clientWidth) / Math.max(1, canvas.clientHeight);
      this.camera.updateProjectionMatrix();
      this.dirty = true;
    };
    this.observer = new ResizeObserver(resize);
    this.observer.observe(canvas);
    resize();
  }

  configure(view: View, light: Light, paused: boolean, target: number) {
    if (this.light !== light) this.setLight(light);
    this.view = view;
    this.light = light;
    this.paused = paused;
    this.target = target;
    this.dirty = true;
  }

  private setLight(light: Light) {
    const night = light === "night";
    this.atmosphere.material.uniforms.night.value = Number(night);
    this.atmosphere.material.uniforms.top.value.setHex(night ? 0x122035 : 0x6286a5);
    this.atmosphere.material.uniforms.horizon.value.setHex(night ? 0x455872 : 0xe5ccb8);
    this.fog.color.setHex(night ? 0x495d75 : 0xb5bfc9);
    this.ambient.intensity = night ? 0.84 : 2.1;
    this.sun.intensity = night ? 0.22 : 2.0;
    this.train.glass.emissiveIntensity = night ? 1.2 : 0.18;
    this.assets.water.color.setHex(night ? 0x27465c : 0x498e95);
  }

  start() {
    if (this.frameId) return;
    this.previous = 0;
    this.dirty = true;
    this.frameId = requestAnimationFrame(this.frame);
  }
  stop() {
    cancelAnimationFrame(this.frameId);
    this.frameId = 0;
  }

  dispose() {
    this.stop();
    this.observer.disconnect();
    for (const section of this.sections.values()) section.dispose();
    for (const asset of Object.values(this.assets)) asset.dispose();
    for (const material of this.train.materials) material.dispose();
    this.atmosphere.geometry.dispose();
    this.atmosphere.material.dispose();
    this.renderer.dispose();
  }

  private stream() {
    const segment = Math.floor(this.distance / CHUNK);
    if (segment === this.segment) return;
    this.segment = segment;
    for (const [index, section] of this.sections) {
      if (index < segment - BEHIND || index > segment + AHEAD) {
        this.world.remove(section.group);
        section.dispose();
        this.sections.delete(index);
      }
    }
    for (let index = segment - BEHIND; index <= segment + AHEAD; index++) {
      if (this.sections.has(index)) continue;
      const section = new Section(index, this.assets);
      this.sections.set(index, section);
      this.world.add(section.group);
    }
  }

  private frame = (now: number) => {
    const dt = this.previous ? Math.min(.25, (now - this.previous) / 1000) : 0;
    this.previous = now;
    this.frameId = requestAnimationFrame(this.frame);
    if (!this.dirty && (this.paused || (this.speed === 0 && this.target === 0))) return;
    this.dirty = false;
    if (!this.paused) {
      this.speed = approachSpeed(this.speed, this.target, dt);
      this.distance += this.speed / 3.6 * dt;
    }
    this.stream();
    const d = this.distance;
    for (const [index, section] of this.sections) section.group.position.z = d - index * CHUNK;
    for (const [index, car] of this.train.cars.entries()) {
      const carD = d - index * CAR_LENGTH;
      car.position.set(routeX(carD), routeY(carD), index * CAR_LENGTH);
      car.rotation.y = -Math.atan2(routeX(carD + 1) - routeX(carD - 1), 2);
    }

    const x = routeX(d), y = routeY(d);
    const width = Math.min(1, this.camera.aspect / 1.45);
    if (this.view === "window") {
      const carD = d - CAR_LENGTH * 2;
      this.camera.position.set(routeX(carD) + 1.57, routeY(carD) + 2.53, d - carD);
      this.look.set(routeX(carD) + 82, routeY(carD) + 4, d - carD - 28);
    } else if (this.view === "front") {
      this.camera.position.set(routeX(d + 5), y + 3.65, -5.5);
      this.look.set(routeX(d + 56), routeY(d + 56) + 3.0, -56);
    } else {
      this.camera.position.set(x + 30 * width, y + 11.7, -32 - 18 * (1 - width));
      this.look.set(routeX(d - 11) + 1, y + 5.0, 9);
    }
    this.camera.lookAt(this.look);
    this.atmosphere.position.copy(this.camera.position);
    this.renderer.render(this.world, this.camera);
    if (this.paused || this.speed === 0 || now - this.lastStatus > 110) {
      this.lastStatus = now;
      this.onStatus?.(d - 4, this.paused ? 0 : this.speed);
    }
  };
}
