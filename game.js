'use strict';
/* Saltline game: rendering, player, weapons, abilities, HUD, menus and the round loop. */
const $ = id => document.getElementById(id);
const C = h => new THREE.Color(h).convertSRGBToLinear();
const inArtifact = () => !!(window.claude && typeof window.claude.use === 'function');

const SET = Object.assign({ sens: 1, fov: 74, vol: 0.6, xhc: '#7dffb2', diff: 'normal', hero: 0, name: '', prim: 2, side: 0, gfx: 'auto', map: 0, skins: {}, keys: {} }, store('set') || {});
if (!SET.skins || typeof SET.skins !== 'object') SET.skins = {};
if (!SET.keys || typeof SET.keys !== 'object') SET.keys = {};
if (!(SET.hero >= 0 && SET.hero < HEROES.length)) SET.hero = 0;
if (!(SET.prim >= 1 && SET.prim < WEAPONS.length) || WEAPONS[SET.prim].side) SET.prim = 2;
if (!(WEAPONS[SET.side] && WEAPONS[SET.side].side)) SET.side = 0;
if (!['auto', 'high', 'balanced', 'low'].includes(SET.gfx)) SET.gfx = 'auto';
if (!Number.isInteger(SET.map) || !MAPS[SET.map]) SET.map = 0;
if (!SET.name) SET.name = 'Agent ' + Math.floor(rnd(100, 999));
const saveSet = () => store('set', SET);

/* ================= renderer, scene, lights ================= */
const cv = $('c');
let renderer = null;
try { renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' }); } catch (e) { renderer = null; }
if (!renderer) { $('nogl').hidden = false; $('menu').hidden = true; throw new Error('WebGL unavailable'); }
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(innerWidth, innerHeight, false);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.08;
renderer.autoClear = false;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(C('#e2c9ac'), 70, 190);
const camera = new THREE.PerspectiveCamera(SET.fov, innerWidth / innerHeight, 0.05, 900);
camera.rotation.order = 'YXZ';
const vmScene = new THREE.Scene();
const vmCam = new THREE.PerspectiveCamera(54, innerWidth / innerHeight, 0.01, 10);

const hemi = new THREE.HemisphereLight(C('#d3e6ff'), C('#9a7b5c'), 0.62); scene.add(hemi);
const sun = new THREE.DirectionalLight(C('#ffe9cf'), 1.35);
sun.position.set(-26, 42, 16); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
// graphics quality: Low keeps slower laptops and Chromebooks smooth
const PERF = { t: 0, n: 0, lvl: null };
function gfxLevel() {
  if (SET.gfx !== 'auto') return SET.gfx;
  if (PERF.lvl) return PERF.lvl;
  return /CrOS/.test(navigator.userAgent) || (navigator.hardwareConcurrency || 8) <= 4 ? 'balanced' : 'high';
}
function previewRatio() { return Math.min(window.devicePixelRatio || 1, gfxLevel() === 'high' ? 2 : 1); }
function applyGfx() {
  const L = gfxLevel(), dpr = window.devicePixelRatio || 1;
  renderer.setPixelRatio(L === 'low' ? Math.min(dpr, 1) * 0.75 : L === 'balanced' ? Math.min(dpr, 1.25) : Math.min(dpr, 2));
  renderer.setSize(innerWidth, innerHeight, false);
  const sh = L !== 'low', type = L === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap, size = L === 'high' ? 2048 : 1024;
  if (renderer.shadowMap.enabled !== sh || renderer.shadowMap.type !== type) {
    renderer.shadowMap.enabled = sh; renderer.shadowMap.type = type;
    scene.traverse(o => { if (o.material) [].concat(o.material).forEach(m => { m.needsUpdate = true; }); });
  }
  if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
}
function perfTick(dt) {
  if (SET.gfx !== 'auto' || document.hidden || !inGame() || G.paused) { PERF.t = PERF.n = 0; return; }
  PERF.t += dt; PERF.n++;
  if (PERF.t >= 4) {
    const fps = PERF.n / PERF.t, cur = gfxLevel(); PERF.t = PERF.n = 0;
    if (fps < 40 && cur !== 'low') { PERF.lvl = cur === 'high' ? 'balanced' : 'low'; applyGfx(); toast('Lowered graphics for smoother play (Settings › Graphics)', 2.6); }
  }
}
applyGfx();
Object.assign(sun.shadow.camera, { left: -64, right: 64, top: 46, bottom: -46, near: 1, far: 180 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
scene.add(sun); scene.add(sun.target);
const rimL = new THREE.DirectionalLight(C('#9fd4ff'), 0.45); rimL.position.set(26, 18, -16); scene.add(rimL);
const lMuzzle = new THREE.PointLight(C('#ffc070'), 0, 9, 2); scene.add(lMuzzle);
const lFx = new THREE.PointLight(C('#fff1d0'), 0, 18, 2); scene.add(lFx);
const lFire = new THREE.PointLight(C('#ff8a2a'), 0, 10, 2); scene.add(lFire);
const vmHemi = new THREE.HemisphereLight(C('#e6f0ff'), C('#8a6f55'), 0.9); vmScene.add(vmHemi);
const vmSun = new THREE.DirectionalLight(C('#fff1dc'), 1.1); vmSun.position.set(-1, 2, 1); vmScene.add(vmSun);
const vmFlashLight = new THREE.PointLight(C('#ffc070'), 0, 2, 2); vmFlashLight.position.set(0.1, -0.05, -0.7); vmScene.add(vmFlashLight);

const sky = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false,
  uniforms: { top: { value: new THREE.Color('#4f86c6') }, mid: { value: new THREE.Color('#f3c99c') }, bot: { value: new THREE.Color('#e7d5bd') }, sd: { value: sun.position.clone().normalize() }, sc: { value: new THREE.Color('#ffd9a0') }, sg: { value: 1 }, stars: { value: 0 } },
  vertexShader: 'varying vec3 vP;void main(){vP=normalize(position);vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.0);gl_Position=p.xyww;}',
  fragmentShader: 'uniform vec3 top,mid,bot,sd,sc;uniform float sg,stars;varying vec3 vP;float h3(vec3 p){return fract(sin(dot(p,vec3(12.9898,78.233,45.164)))*43758.5453);}void main(){float h=vP.y;vec3 c=h>0.0?mix(mid,top,pow(clamp(h*1.6,0.0,1.0),0.7)):mix(mid,bot,clamp(-h*6.0,0.0,1.0));float s=max(dot(normalize(vP),normalize(sd)),0.0);c+=sc*(pow(s,350.0)*1.5+pow(s,8.0)*0.22*sg);if(stars>0.0){vec3 q=floor(normalize(vP)*260.0);c+=vec3(0.9,0.95,1.0)*stars*step(0.9965,h3(q))*smoothstep(0.02,0.35,h)*(0.4+0.6*h3(q+1.0));}gl_FragColor=vec4(c,1.0);}'
}));
sky.frustumCulled = false; sky.renderOrder = -1; scene.add(sky);

/* ================= procedural textures ================= */
function canvasTex(sz, draw) {
  const c = document.createElement('canvas'); c.width = c.height = sz;
  const g = c.getContext('2d'); draw(g, sz);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy()); return t;
}
function speckle(g, s, n, cols, a, mx) { for (let i = 0; i < n; i++) { g.globalAlpha = Math.random() * a; g.fillStyle = cols[i % cols.length]; const w = 1 + Math.random() * (mx || 3); g.fillRect(Math.random() * s, Math.random() * s, w, w); } g.globalAlpha = 1; }
const TX = {
  concrete: canvasTex(256, (g, s) => {
    g.fillStyle = '#c9bca9'; g.fillRect(0, 0, s, s); speckle(g, s, 2200, ['#ab9d8a', '#dcd1c1'], 0.12, 2);
    const gr = g.createLinearGradient(0, 0, 0, s); gr.addColorStop(0, 'rgba(255,255,255,.05)'); gr.addColorStop(1, 'rgba(60,45,30,.06)'); g.fillStyle = gr; g.fillRect(0, 0, s, s);
  }),
  salt: canvasTex(256, (g, s) => {
    g.fillStyle = '#f1ece3'; g.fillRect(0, 0, s, s); speckle(g, s, 2500, ['#ffffff', '#ddd6ca'], 0.22, 2);
  }),
  crate: canvasTex(256, (g, s) => {
    g.fillStyle = '#e0713a'; g.fillRect(0, 0, s, s); speckle(g, s, 1200, ['#c45f2c', '#ee8a56'], 0.12, 2);
  }),
  metal: canvasTex(256, (g, s) => {
    g.fillStyle = '#2f8580'; g.fillRect(0, 0, s, s);
    for (let x = 0; x < s; x += 32) { g.fillStyle = 'rgba(255,255,255,.05)'; g.fillRect(x, 0, 14, s); }
    speckle(g, s, 800, ['#26706c', '#4fa29c'], 0.15, 2);
  }),
  floor: canvasTex(512, (g, s) => {
    g.fillStyle = '#d3c2a8'; g.fillRect(0, 0, s, s); speckle(g, s, 5000, ['#b8a78f', '#e3d6c3'], 0.14, 2);
    for (let i = 0; i < 4; i++) { const x = Math.random() * s, y = Math.random() * s, r = rnd(60, 120), gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(110,90,65,.06)'); gr.addColorStop(1, 'rgba(110,90,65,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
    g.strokeStyle = 'rgba(100,85,66,.12)'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, 1); g.lineTo(s, 1); g.moveTo(1, 0); g.lineTo(1, s); g.stroke();
  }),
  plat: canvasTex(256, (g, s) => {
    g.fillStyle = '#b3a590'; g.fillRect(0, 0, s, s); speckle(g, s, 1500, ['#998b77', '#c9bdab'], 0.14, 2);
    g.fillStyle = 'rgba(255,198,92,.8)'; g.fillRect(0, 0, s, 10);
  }),
  flash: canvasTex(64, (g, s) => {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,235,1)'); gr.addColorStop(0.22, 'rgba(255,210,110,.95)'); gr.addColorStop(1, 'rgba(255,120,30,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    g.globalCompositeOperation = 'lighter'; g.fillStyle = 'rgba(255,230,160,.8)';
    for (let i = 0; i < 6; i++) { g.save(); g.translate(32, 32); g.rotate(i * Math.PI / 3); g.beginPath(); g.moveTo(0, -3); g.lineTo(30, 0); g.lineTo(0, 3); g.fill(); g.restore(); }
  })
};
const MAT = {
  bound: new THREE.MeshStandardMaterial({ map: TX.concrete, color: C('#ebe1d2'), roughness: 0.95 }),
  wall: new THREE.MeshStandardMaterial({ map: TX.concrete, roughness: 0.92 }),
  salt: new THREE.MeshStandardMaterial({ map: TX.salt, roughness: 0.85 }),
  crate: new THREE.MeshStandardMaterial({ map: TX.crate, roughness: 0.75 }),
  metal: new THREE.MeshStandardMaterial({ map: TX.metal, roughness: 0.55, metalness: 0.35 }),
  plat: new THREE.MeshStandardMaterial({ map: TX.plat, roughness: 0.9 })
};
MAT.step = MAT.plat;
const TS = { bound: 4, wall: 3, salt: 2.4, crate: 2, metal: 2.6, plat: 2.5, step: 2.5 };
const RAD = { bound: 0.16, wall: 0.14, salt: 0.12, crate: 0.09, metal: 0.07, plat: 0.06, step: 0.04 };
/* Rounded box: a segmented box whose vertices are pushed onto a rounded shell.
   r is the corner radius, seg the number of bevel steps per edge. With ts set,
   UVs are in world units (one texture tile per ts metres), otherwise 0..1 per face. */
function rbox(w, h, d, r, seg, ts) {
  r = Math.max(0, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4));
  const n = (seg || 3) * 2 + 1;
  const g = new THREE.BoxGeometry(1, 1, 1, n, n, n);
  const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
  const hw = w / 2 - r, hh = h / 2 - r, hd = d / 2 - r, half = 0.5 / n;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const fx = nor.getX(i), fy = nor.getY(i), fz = nor.getZ(i);
    // offset from the inner box, so the middle segment stays flat and the outer ones curve
    v.set(x - Math.sign(x) * half, y - Math.sign(y) * half, z - Math.sign(z) * half);
    if (v.lengthSq() < 1e-10) v.set(fx, fy, fz); else v.normalize();
    const px = Math.sign(x) * hw + v.x * r, py = Math.sign(y) * hh + v.y * r, pz = Math.sign(z) * hd + v.z * r;
    pos.setXYZ(i, px, py, pz); nor.setXYZ(i, v.x, v.y, v.z);
    if (ts) {
      let u, t;
      if (fx) { u = -fx * pz; t = py; } else if (fy) { u = px; t = -fy * pz; } else { u = fz * px; t = py; }
      uv.setXY(i, u / ts, t / ts);
    }
  }
  pos.needsUpdate = nor.needsUpdate = uv.needsUpdate = true;
  g.computeBoundingSphere(); g.computeBoundingBox();
  return g;
}
function boxGeom(sx, sy, sz, ts, r) { return rbox(sx, sy, sz, r == null ? 0.1 : r, 2, ts); }
/* Soft part for characters, guns and arms: radius scales with the thinnest side. */
const soft = (w, h, d, k) => rbox(w, h, d, Math.min(w, h, d) * (k == null ? 0.42 : k), 3);

/* ================= world ================= */
const barrierMeshes = [];
function letterTex(ch, col) {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  g.strokeStyle = col || 'rgba(31,111,107,.75)'; g.lineWidth = 10; g.strokeRect(14, 14, 228, 228);
  g.fillStyle = col || 'rgba(31,111,107,.75)'; g.font = '800 170px "Saira Condensed",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(ch, 128, 140);
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
}
/* ================= maps and themes ================= */
const THEMES = {
  salt: { fog: ['#e2c9ac', 90, 260], hemi: ['#d3e6ff', '#9a7b5c', 0.62], sun: ['#ffe9cf', 1.35], sunP: [-26, 42, 16], rim: ['#9fd4ff', 0.45], exp: 1.08,
    sky: ['#4f86c6', '#f3c99c', '#e7d5bd'], sc: '#ffd9a0', sg: 1, stars: 0, vm: ['#e6f0ff', '#8a6f55', 0.9, 1.1],
    pad: '#ffb347', strip: [['#fff4dc', '#ffe2b0']], stripKinds: ['wall'], stripMin: 4, letter: 'rgba(31,111,107,.75)', mini: 'rgba(205,185,157,.22)',
    amb: { mode: 'dust', col: '#fff2d8', n: 220, size: 0.07, op: 0.35 } },
  harbor: { fog: ['#141a33', 45, 180], hemi: ['#8a94ff', '#24143a', 0.7], sun: ['#b4c4ff', 0.8], sunP: [30, 46, -22], rim: ['#ff4fd8', 0.75], exp: 1.22,
    sky: ['#04060f', '#2a1550', '#120c24'], sc: '#cfd8ff', sg: 0.45, stars: 1, vm: ['#c4ccff', '#3a2050', 0.9, 0.85],
    pad: '#2fe6ff', strip: [['#ff3fd0', '#ff3fd0'], ['#2fe6ff', '#2fe6ff']], stripKinds: ['wall', 'metal'], stripMin: 2.4, letter: 'rgba(47,230,255,.85)', mini: 'rgba(60,70,130,.35)',
    amb: { mode: 'rain', col: '#a9c8ff', n: 1100, op: 0.32 } },
  glacier: { fog: ['#c9d9ea', 50, 200], hemi: ['#dfeeff', '#6d8299', 0.62], sun: ['#fff3e4', 1.2], sunP: [22, 30, 26], rim: ['#a8d8ff', 0.5], exp: 0.9,
    sky: ['#5f8fd0', '#dfe9f3', '#eef3f7'], sc: '#fff3e0', sg: 0.8, stars: 0, vm: ['#eef6ff', '#8a9bb0', 0.95, 1.0],
    pad: '#5fd0ff', strip: [['#d8f2ff', '#9fdcff']], stripKinds: ['wall'], stripMin: 4, letter: 'rgba(40,110,170,.7)', mini: 'rgba(200,225,245,.3)',
    amb: { mode: 'snow', col: '#ffffff', n: 1400, size: 0.11, op: 0.9 } },
  ember: { fog: ['#3a1a12', 45, 180], hemi: ['#ffae80', '#2a0e08', 0.6], sun: ['#ffb070', 1.25], sunP: [-30, 24, -12], rim: ['#ff5a2a', 0.8], exp: 1.12,
    sky: ['#1a0b10', '#c2461f', '#4a1a10'], sc: '#ff9a50', sg: 1.3, stars: 0.35, vm: ['#ffd0b0', '#5a2010', 0.9, 1.0],
    pad: '#ff7a2a', strip: [['#ff8a3a', '#ff6a1a']], stripKinds: ['wall', 'plat'], stripMin: 1, letter: 'rgba(255,140,60,.85)', mini: 'rgba(120,50,30,.35)',
    amb: { mode: 'embers', col: '#ffb060', n: 420, size: 0.1, op: 0.95 } }
};
const KIND = {
  harbor: { bound: { t: { base: '#2a3044', style: 'ribs' }, rough: 0.7 }, wall: { t: { base: '#3b4160', style: 'bricks' }, rough: 0.85 }, salt: { t: { base: '#9298ab' }, rough: 0.85 },
    crate: { t: { base: '#cfd3dc', style: 'ribs' }, rough: 0.5, vary: ['#3567c9', '#2fa37a'] },
    metal: { t: { base: '#d8d8d8', style: 'ribs' }, rough: 0.45, met: 0.3, vary: ['#b8323f', '#1f7f8a', '#d9722a', '#33407a'] },
    plat: { t: { base: '#5a4636', style: 'planks' }, rough: 0.8 } },
  glacier: { bound: { t: { base: '#6f8199', style: 'bricks' }, rough: 0.9 }, wall: { t: { base: '#7a879b', style: 'bricks' }, rough: 0.9 },
    salt: { t: { base: '#a8d8f0', style: 'ice' }, rough: 0.12, met: 0.1, em: ['#5ab8e8', 0.2] },
    crate: { t: { base: '#9a6a40', style: 'planks' }, rough: 0.8 }, metal: { t: { base: '#6b4630', style: 'planks' }, rough: 0.85 },
    plat: { t: { base: '#9aa6b5', style: 'bricks' }, rough: 0.9 } },
  ember: { bound: { t: { base: '#2b1d1a', style: 'bricks' }, rough: 0.95 }, wall: { t: { base: '#4e3329', style: 'bricks' }, rough: 0.9 },
    salt: { t: { base: '#6b4a3a', style: 'bricks' }, rough: 0.9 }, crate: { t: { base: '#9a4f2c' }, rough: 0.55 },
    metal: { t: { base: '#b07a32', style: 'ribs' }, rough: 0.35, met: 0.65 }, plat: { t: { base: '#5c3d32', style: 'bricks' }, rough: 0.9 } }
};
const FLOOR = {
  harbor: { t: { base: '#1c2131', sp: ['#141826', '#2a3045'], style: 'tiles', line: 'rgba(120,140,200,.14)', size: 512, n: 5000 }, rough: 0.3, met: 0.15, outer: { col: '#06101f', rough: 0.12, met: 0.6, y: -0.6 } },
  glacier: { t: { base: '#dde8f3', sp: ['#ffffff', '#b9cbe0'], size: 512, n: 7000, a: 0.3 }, rough: 0.85, outer: { col: '#f2f7fc', rough: 0.9, y: -0.03 } },
  ember: { t: { base: '#2a211f', sp: ['#1c1514', '#3a2c28'], style: 'tiles', line: 'rgba(0,0,0,.45)', size: 512, n: 5000 }, rough: 0.8, crack: true, outer: { lava: true, y: -0.8 } }
};
const texCache = {}, matCache = {};
function surfTex(key, st) {
  if (texCache[key]) return texCache[key];
  return (texCache[key] = canvasTex(st.size || 256, (g, s) => {
    g.fillStyle = st.base; g.fillRect(0, 0, s, s); speckle(g, s, st.n || 1600, st.sp || ['#000000', '#ffffff'], st.a || 0.1, 2);
    g.fillStyle = st.line || 'rgba(0,0,0,.22)';
    if (st.style === 'ribs') for (let x = 0; x < s; x += 32) { g.fillStyle = 'rgba(255,255,255,.08)'; g.fillRect(x, 0, 13, s); g.fillStyle = 'rgba(0,0,0,.13)'; g.fillRect(x + 13, 0, 3, s); }
    if (st.style === 'planks') { for (let y = 0; y < s; y += 43) g.fillRect(0, y, s, 3); for (let i = 0; i < 10; i++) g.fillRect(Math.random() * s, Math.floor(Math.random() * 6) * 43, 3, 43); }
    if (st.style === 'bricks') for (let r = 0; r < 8; r++) { g.fillRect(0, r * 32, s, 3); for (let c = 0; c < 4; c++) g.fillRect((c * 64 + (r % 2) * 32) % s, r * 32, 3, 32); }
    if (st.style === 'tiles') for (let i = 0; i < s; i += s / 4) { g.fillRect(i, 0, 2, s); g.fillRect(0, i, s, 2); }
    if (st.style === 'ice') { g.strokeStyle = 'rgba(255,255,255,.45)'; for (let i = 0; i < 16; i++) { g.lineWidth = 1 + Math.random() * 2; g.beginPath(); let x = Math.random() * s, y = Math.random() * s; g.moveTo(x, y); for (let k = 0; k < 4; k++) { x += rnd(-40, 40); y += rnd(-40, 40); g.lineTo(x, y); } g.stroke(); } }
  }));
}
function crackTex() {
  return texCache.crack || (texCache.crack = canvasTex(512, (g, s) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, s, s); g.lineCap = 'round';
    for (let i = 0; i < 22; i++) {
      let x = Math.random() * s, y = Math.random() * s, a = Math.random() * TAU;
      for (let k = 0; k < 9; k++) {
        const nx = x + Math.cos(a) * rnd(14, 34), ny = y + Math.sin(a) * rnd(14, 34);
        g.strokeStyle = 'rgba(255,110,30,.35)'; g.lineWidth = 8; g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
        g.strokeStyle = '#ffb347'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke();
        x = nx; y = ny; a += rnd(-0.8, 0.8);
      }
    }
  }));
}
function lavaTex() {
  return texCache.lava || (texCache.lava = canvasTex(256, (g, s) => {
    g.fillStyle = '#3a0a02'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 70; i++) { const x = Math.random() * s, y = Math.random() * s, r = rnd(10, 46), gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, Math.random() < 0.5 ? 'rgba(255,200,80,.9)' : 'rgba(255,90,20,.8)'); gr.addColorStop(1, 'rgba(255,60,0,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
  }));
}
function windowTex() {
  return texCache.win || (texCache.win = canvasTex(128, (g, s) => {
    g.fillStyle = '#0a0d18'; g.fillRect(0, 0, s, s);
    for (let y = 4; y < s; y += 12) for (let x = 4; x < s; x += 10) if (Math.random() < 0.45) { g.globalAlpha = rnd(0.45, 1); g.fillStyle = ['#ffd38a', '#8fe8ff', '#ff8ad8', '#fff2cc'][Math.random() * 4 | 0]; g.fillRect(x, y, 6, 7); }
    g.globalAlpha = 1;
  }));
}
function dotTex() {
  return texCache.dot || (texCache.dot = canvasTex(32, g => { const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 32, 32); }));
}
function signTex(txt, col) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d');
  g.font = '800 82px "Saira Condensed",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = col; g.shadowBlur = 26; g.fillStyle = col; g.fillText(txt, 256, 66); g.shadowBlur = 6; g.fillStyle = '#ffffff'; g.globalAlpha = 0.75; g.fillText(txt, 256, 66);
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
}
function kindMat(th, kind, b) {
  if (th === 'salt') return MAT[kind] || MAT.wall;
  const k = kind === 'step' ? 'plat' : kind, K = KIND[th][k] || KIND[th].wall;
  let col = '#ffffff';
  if (K.vary) col = K.vary[Math.abs(Math.round(b.min[0] * 7 + b.min[2] * 13 + b.min[1] * 3)) % K.vary.length];
  const key = th + k + col;
  if (!matCache[key]) {
    const o = { map: surfTex(th + ':' + k, K.t), color: C(col), roughness: K.rough, metalness: K.met || 0 };
    if (K.em) { o.emissive = C(K.em[0]); o.emissiveIntensity = K.em[1]; }
    matCache[key] = new THREE.MeshStandardMaterial(o);
  }
  return matCache[key];
}
function applyTheme(T) {
  scene.fog.color.copy(C(T.fog[0])); scene.fog.near = T.fog[1]; scene.fog.far = T.fog[2];
  hemi.color.copy(C(T.hemi[0])); hemi.groundColor.copy(C(T.hemi[1])); hemi.intensity = T.hemi[2];
  sun.color.copy(C(T.sun[0])); sun.intensity = T.sun[1]; sun.position.set(T.sunP[0], T.sunP[1], T.sunP[2]);
  rimL.color.copy(C(T.rim[0])); rimL.intensity = T.rim[1];
  renderer.toneMappingExposure = T.exp;
  const u = sky.material.uniforms;
  u.top.value.set(T.sky[0]); u.mid.value.set(T.sky[1]); u.bot.value.set(T.sky[2]); u.sd.value.copy(sun.position).normalize();
  u.sc.value.set(T.sc); u.sg.value = T.sg; u.stars.value = T.stars;
  vmHemi.color.copy(C(T.vm[0])); vmHemi.groundColor.copy(C(T.vm[1])); vmHemi.intensity = T.vm[2]; vmSun.intensity = T.vm[3];
}
let worldG = null, AMB = null;
const mapAnims = [];
function loadMap(i) {
  if (!MAPS[i]) i = 0;
  if (worldG) { scene.remove(worldG); worldG.traverse(o => { if (o.geometry && !o.geometry.userData.keep) o.geometry.dispose(); }); }
  mapAnims.length = 0; barrierMeshes.length = 0;
  setMapData(i); rebuildSolids(); NAV = null;
  const M = MAPS[MAP_I], th = M.theme, T = THEMES[th];
  applyTheme(T);
  const root = worldG = new THREE.Group(); scene.add(root);
  // boxes, with neon or glowing trim and (on Glacier Pass) snow caps
  const strips = T.strip.map(c => new THREE.MeshStandardMaterial({ color: C(c[0]), emissive: C(c[1]), emissiveIntensity: 1.4 }));
  const snow = th === 'glacier' ? new THREE.MeshStandardMaterial({ color: C('#f7fbff'), roughness: 0.8 }) : null;
  let si = 0;
  for (const b of BOXES) {
    const sx = b.max[0] - b.min[0], sy = b.max[1] - b.min[1], sz = b.max[2] - b.min[2];
    const m = new THREE.Mesh(boxGeom(sx, sy, sz, TS[b.kind] || 3, RAD[b.kind] == null ? 0.1 : RAD[b.kind]), kindMat(th, b.kind, b));
    m.position.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
    m.castShadow = true; m.receiveShadow = true; root.add(m);
    if (b.kind !== 'bound' && T.stripKinds.includes(b.kind) && sy >= T.stripMin) {
      const st = new THREE.Mesh(rbox(sx > sz ? sx - 0.3 : sx + 0.04, 0.07, sx > sz ? sz + 0.04 : sz - 0.3, 0.03, 2), strips[si++ % strips.length]);
      st.position.set(m.position.x, b.max[1] - (sy >= 4 ? 0.35 : 0.14), m.position.z); root.add(st);
    }
    if (snow && b.kind !== 'bound') { const c = new THREE.Mesh(rbox(sx + 0.08, 0.12, sz + 0.08, 0.055, 2), snow); c.position.set(m.position.x, b.max[1] - 0.04, m.position.z); c.receiveShadow = true; root.add(c); }
  }
  // floor and the ground beyond the walls
  let floorMat;
  if (th === 'salt') { const ft = TX.floor; ft.repeat.set((2 * ARENA.x + 2) / 8, (2 * ARENA.z + 2) / 8); floorMat = new THREE.MeshStandardMaterial({ map: ft, roughness: 0.95 }); }
  else {
    const F = FLOOR[th], ft = surfTex(th + ':floor', F.t); ft.repeat.set((2 * ARENA.x + 2) / 8, (2 * ARENA.z + 2) / 8);
    const fo = { map: ft, roughness: F.rough, metalness: F.met || 0 };
    if (F.crack) { const ct = crackTex(); ct.repeat.set((2 * ARENA.x + 2) / 12, (2 * ARENA.z + 2) / 12); fo.emissive = C('#ff6a1a'); fo.emissiveMap = ct; fo.emissiveIntensity = 1.3; }
    floorMat = new THREE.MeshStandardMaterial(fo);
    if (F.crack) mapAnims.push(t => { floorMat.emissiveIntensity = 1.15 + Math.sin(t * 1.7) * 0.3; });
  }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry((2 * ARENA.x + 2), (2 * ARENA.z + 2)), floorMat); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; root.add(floor);
  let outerMat;
  if (th === 'salt') outerMat = new THREE.MeshStandardMaterial({ color: C('#eadfcd'), roughness: 1 });
  else if (FLOOR[th].outer.lava) { const lt = lavaTex(); lt.repeat.set(30, 30); outerMat = new THREE.MeshBasicMaterial({ map: lt }); mapAnims.push(t => { lt.offset.set(t * 0.012, t * 0.007); }); }
  else outerMat = new THREE.MeshStandardMaterial({ color: C(FLOOR[th].outer.col), roughness: FLOOR[th].outer.rough, metalness: FLOOR[th].outer.met || 0 });
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(1000, 1000), outerMat); outer.rotation.x = -Math.PI / 2; outer.position.y = th === 'salt' ? -0.03 : FLOOR[th].outer.y; root.add(outer);
  // bomb sites: a big letter and a painted border around the area you can plant in
  const siteM = new THREE.MeshBasicMaterial({ color: C('#ff5a3c'), transparent: true, opacity: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, toneMapped: false });
  for (const S of SITES) {
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(7, 7), new THREE.MeshStandardMaterial({ map: letterTex(S.n, T.letter), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, emissive: C(th === 'harbor' ? '#2fe6ff' : '#000000'), emissiveIntensity: 0.6 }));
    pl.rotation.x = -Math.PI / 2; pl.rotation.z = -Math.PI / 2; pl.position.set(S.cx, 0.015, S.cz); root.add(pl);
    const w = S.x1 - S.x0, d = S.z1 - S.z0;
    [[S.cx, S.z0, w, 0.25], [S.cx, S.z1, w, 0.25], [S.x0, S.cz, 0.25, d], [S.x1, S.cz, 0.25, d]].forEach(([x, z, a, b]) => {
      const e = new THREE.Mesh(new THREE.PlaneGeometry(a, b), siteM); e.rotation.x = -Math.PI / 2; e.position.set(x, 0.02, z); root.add(e);
    });
  }
  // jump pads
  for (const pd of PADS) {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.85, 40), aMat(T.pad, 0.5)); disc.rotation.x = -Math.PI / 2; disc.position.set(pd.x, pd.y + 0.025, pd.z); root.add(disc);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.07, 10, 44), new THREE.MeshStandardMaterial({ color: C('#2a2d35'), emissive: C(T.pad), emissiveIntensity: 0.9, roughness: 0.4, metalness: 0.5 }));
    rim.rotation.x = Math.PI / 2; rim.position.set(pd.x, pd.y + 0.05, pd.z); root.add(rim);
    const rings = [];
    for (let k = 0; k < 3; k++) { const r = new THREE.Mesh(AFX.ring, aMat(T.pad, 0.6)); r.rotation.x = -Math.PI / 2; root.add(r); rings.push(r); }
    mapAnims.push(t => {
      rings.forEach((r, k) => { const u = (t * 0.8 + k / 3) % 1; r.position.set(pd.x, pd.y + 0.06 + u * 2.6, pd.z); r.scale.setScalar(0.8 - u * 0.4); r.material.opacity = 0.6 * (1 - u); });
      disc.material.opacity = 0.42 + Math.sin(t * 4) * 0.12;
    });
  }
  // spawn barriers (shown in buy phase)
  const bm = new THREE.MeshBasicMaterial({ color: C('#ff6a3d'), transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false });
  for (const b of BARRIERS) {
    const alongZ = b.max[2] - b.min[2] > b.max[0] - b.min[0], len = alongZ ? b.max[2] - b.min[2] : b.max[0] - b.min[0];
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, 7), bm); if (alongZ) m.rotation.y = Math.PI / 2;
    m.position.set((b.min[0] + b.max[0]) / 2, 3.5, (b.min[2] + b.max[2]) / 2); m.visible = !!WORLD.barrier; root.add(m); barrierMeshes.push(m);
  }
  DECOR[th](root, T);
  setAmbient(T.amb);
  drawMiniBase();
  if ($('maps')) renderMaps();
}
const DECOR = {
  salt(root) {
    const paint = new THREE.MeshStandardMaterial({ color: C('#1f6f6b'), roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 });
    for (const z of [-3.6, 3.6]) { const l = new THREE.Mesh(new THREE.PlaneGeometry(60, 0.18), paint); l.rotation.x = -Math.PI / 2; l.position.set(-8, 0.01, z * 2.2); root.add(l); }
  // skyline: salt silos, salt mounds, a gantry crane over mid
  const saltWhite = new THREE.MeshStandardMaterial({ color: C('#f1ebe0'), roughness: 0.9 });
  const tealBand = new THREE.MeshStandardMaterial({ color: C('#1f6f6b'), roughness: 0.7 });
  [[-84, -48, 7, 30], [-60, -60, 6, 24], [80, 50, 7, 32], [60, 62, 5.5, 22], [-86, 52, 6, 26], [88, -44, 6, 28]].forEach(([x, z, r, h]) => {
    const s = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 28), saltWhite); s.position.set(x, h / 2, z); s.castShadow = true; root.add(s);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(r * 1.02, r * 0.6, 28), saltWhite); cap.position.set(x, h + r * 0.3, z); root.add(cap);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.01, r * 1.01, 1.4, 28), tealBand); band.position.set(x, h * 0.72, z); root.add(band);
  });
  [[0, -100, 30, 18], [-110, 6, 24, 15], [112, -8, 26, 16], [8, 104, 28, 15]].forEach(([x, z, r, h]) => {
    const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 40), saltWhite); m.position.set(x, h / 2 - 0.5, z); root.add(m);
  });
  const orange = new THREE.MeshStandardMaterial({ color: C('#e0662a'), roughness: 0.6, metalness: 0.3 });
  for (const x of [-10, 10]) {
    for (const z of [-41, 41]) { const leg = new THREE.Mesh(rbox(1, 18, 1, 0.3, 3), orange); leg.position.set(x, 9, z); leg.castShadow = true; root.add(leg); }
    const beam = new THREE.Mesh(rbox(1.2, 1.4, 84, 0.35, 3), orange); beam.position.set(x, 17.5, 0); beam.castShadow = true; root.add(beam);
  }
  const cross = new THREE.Mesh(rbox(21, 1.2, 1.6, 0.35, 3), orange); cross.position.set(0, 16.6, 4); cross.castShadow = true; root.add(cross);
  const hook = new THREE.Mesh(rbox(2.4, 2.6, 6, 0.5, 3), new THREE.MeshStandardMaterial({ map: TX.metal, roughness: 0.6, metalness: 0.3 }));
  hook.position.set(0, 12.6, 4); hook.castShadow = true; root.add(hook);
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.6, 8), new THREE.MeshStandardMaterial({ color: C('#222') }));
  cable.position.set(0, 15.2, 4); root.add(cable);
  },
  harbor(root) {
    // city skyline with lit windows and blinking antenna lights
    const wt = windowTex(), poleM = new THREE.MeshStandardMaterial({ color: C('#151a2c'), roughness: 0.8 });
    for (let i = 0; i < 46; i++) {
      const a = i / 46 * TAU + rnd(-0.05, 0.05), r = rnd(80, 150), w = rnd(10, 22), h = rnd(22, 85), d = rnd(10, 22);
      const tex = wt.clone(); tex.needsUpdate = true; tex.repeat.set(Math.max(1, Math.round(w / 6)), Math.max(1, Math.round(h / 7)));
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: C('#1a2035'), map: tex, emissive: C('#ffffff'), emissiveMap: tex, emissiveIntensity: 0.9, roughness: 0.7 }));
      m.position.set(Math.cos(a) * r, h / 2 - 1, Math.sin(a) * r * 0.8); m.lookAt(0, h / 2 - 1, 0); root.add(m);
      if (Math.random() < 0.35) {
        const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 8, 6), poleM); ant.position.set(m.position.x, h + 3, m.position.z); root.add(ant);
        const lt = new THREE.Mesh(AFX.sph, new THREE.MeshBasicMaterial({ color: C('#ff2a3a'), toneMapped: false })); lt.scale.setScalar(0.55); lt.position.set(m.position.x, h + 7.2, m.position.z); root.add(lt);
        const ph = Math.random() * TAU; mapAnims.push(t => { lt.visible = Math.sin(t * 2.5 + ph) > 0.2; });
      }
    }
    // two dock cranes
    const craneM = new THREE.MeshStandardMaterial({ color: C('#d9722a'), roughness: 0.6, metalness: 0.3 });
    for (const sg of [-1, 1]) {
      const gq = new THREE.Group(); gq.position.set(72 * sg, 0, 56 * sg); gq.rotation.y = sg > 0 ? Math.PI * 0.8 : -Math.PI * 0.2; root.add(gq);
      for (const [lx, lz] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) { const l = new THREE.Mesh(rbox(0.9, 26, 0.9, 0.25, 2), craneM); l.position.set(lx, 13, lz); gq.add(l); }
      const top = new THREE.Mesh(rbox(10, 2.4, 10, 0.4, 2), craneM); top.position.y = 27; gq.add(top);
      const boom = new THREE.Mesh(rbox(1.4, 1.6, 46, 0.4, 2), craneM); boom.position.set(0, 29, -14); gq.add(boom);
      const cab = new THREE.Mesh(rbox(3, 2.6, 3.4, 0.5, 2), new THREE.MeshStandardMaterial({ color: C('#e8e8e8'), emissive: C('#8fe8ff'), emissiveIntensity: 0.3 })); cab.position.set(0, 25, 4.5); gq.add(cab);
      const bl = new THREE.Mesh(AFX.sph, new THREE.MeshBasicMaterial({ color: C('#ff2a3a'), toneMapped: false })); bl.scale.setScalar(0.45); bl.position.set(0, 30.2, -36); gq.add(bl);
      mapAnims.push(t => { bl.visible = (t * 1.2 + sg) % 1 < 0.5; });
    }
    // neon signs on the inside of the dock walls
    [['DOCK 9', '#ff3fd0', -14, -ARENA.z + 0.04, 0], ['NIGHT MARKET', '#2fe6ff', 14, ARENA.z - 0.04, Math.PI], ['NOODLES', '#ffd23c', 32, -ARENA.z + 0.04, 0], ['PIER B', '#7dffb2', -32, ARENA.z - 0.04, Math.PI], ['SITE A', '#2fe6ff', 26, ARENA.z - 0.04, Math.PI], ['SITE B', '#ff3fd0', 26, -ARENA.z + 0.04, 0]].forEach(([txt, col, x, z, ry], k) => {
      const sgn = new THREE.Mesh(new THREE.PlaneGeometry(9, 2.25), new THREE.MeshBasicMaterial({ map: signTex(txt, col), transparent: true, depthWrite: false, toneMapped: false }));
      sgn.position.set(x, 6.4, z); sgn.rotation.y = ry; root.add(sgn);
      if (k === 2) mapAnims.push(t => { sgn.material.opacity = Math.sin(t * 13) > -0.85 || Math.sin(t * 0.9) < 0.6 ? 1 : 0.25; });
    });
    const l1 = new THREE.PointLight(C('#ff3fd0'), 1.1, 34, 2); l1.position.set(26, 7, -26); root.add(l1);
    const l2 = new THREE.PointLight(C('#2fe6ff'), 1.1, 34, 2); l2.position.set(26, 7, 26); root.add(l2);
  },
  glacier(root) {
    // mountains with snowy peaks
    for (let i = 0; i < 14; i++) {
      const a = i / 14 * TAU + rnd(-0.1, 0.1), r = rnd(150, 240), h = rnd(45, 110), rad = rnd(45, 85);
      const geo = new THREE.ConeGeometry(rad, h, 28, 8), pos = geo.attributes.position, cols = [];
      for (let k = 0; k < pos.count; k++) {
        const y = pos.getY(k), f = (y + h / 2) / h;
        if (f > 0.02 && f < 0.98) { const j = 1 + rnd(-0.09, 0.09); pos.setX(k, pos.getX(k) * j); pos.setZ(k, pos.getZ(k) * j); }
        const c = f > 0.55 + rnd(-0.06, 0.06) ? C('#f4f8fc') : C('#7d8da2').lerp(C('#a9b8ca'), f); cols.push(c.r, c.g, c.b);
      }
      geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
      m.position.set(Math.cos(a) * r, h / 2 - 2, Math.sin(a) * r * 0.85); root.add(m);
    }
    // snowy pine forest (instanced, cheap to draw)
    const N = 120, dm = new THREE.Object3D();
    const parts = [
      [new THREE.CylinderGeometry(0.22, 0.32, 2.6, 8), '#5b3d2a', 1.3], [new THREE.ConeGeometry(2.2, 3.2, 14), '#1f4a3a', 3.4],
      [new THREE.ConeGeometry(1.7, 2.8, 14), '#235441', 5.0], [new THREE.ConeGeometry(1.1, 2.4, 14), '#28604a', 6.5], [new THREE.ConeGeometry(0.62, 1.1, 14), '#f4f8fc', 7.5]
    ].map(([g, c, y]) => ({ y, im: new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: C(c), roughness: 0.9 }), N) }));
    for (let i = 0; i < N; i++) {
      let x, z; do { x = rnd(-125, 125); z = rnd(-95, 95); } while (Math.abs(x) < 60 && Math.abs(z) < 42);
      const sc = rnd(0.9, 1.8), ry = rnd(0, TAU);
      for (const pt of parts) { dm.position.set(x, pt.y * sc, z); dm.rotation.set(0, ry, 0); dm.scale.setScalar(sc); dm.updateMatrix(); pt.im.setMatrixAt(i, dm.matrix); }
    }
    for (const pt of parts) { pt.im.castShadow = false; root.add(pt.im); }
  },
  ember(root) {
    // volcano with a glowing crater
    const vh = 85, geo = new THREE.CylinderGeometry(18, 110, vh, 48, 8, true), pos = geo.attributes.position, cols = [];
    for (let k = 0; k < pos.count; k++) {
      const f = (pos.getY(k) + vh / 2) / vh;
      if (f > 0.02 && f < 0.98) { const j = 1 + rnd(-0.07, 0.07); pos.setX(k, pos.getX(k) * j); pos.setZ(k, pos.getZ(k) * j); }
      const c = C('#24150f').lerp(C('#5a2414'), f * f); cols.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); geo.computeVertexNormals();
    const vol = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })); vol.position.set(-170, vh / 2 - 3, -90); root.add(vol);
    const crater = new THREE.Mesh(new THREE.CircleGeometry(18, 40), new THREE.MeshBasicMaterial({ color: C('#ff8a2a'), toneMapped: false })); crater.rotation.x = -Math.PI / 2; crater.position.set(-170, vh - 3.2, -90); root.add(crater);
    if (!flareMat) flareMat = new THREE.SpriteMaterial({ map: TX.flash, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const glow = new THREE.Sprite(flareMat.clone()); glow.material.color.copy(C('#ff7a2a')); glow.scale.setScalar(90); glow.position.set(-170, vh + 6, -90); root.add(glow);
    mapAnims.push(t => { glow.material.opacity = 0.75 + Math.sin(t * 1.3) * 0.2; });
    // broken columns outside the walls
    const colM = kindMat('ember', 'wall', { min: [0, 0, 0] });
    for (let i = 0; i < 16; i++) {
      let x, z; do { x = rnd(-105, 105); z = rnd(-80, 80); } while (Math.abs(x) < 60 && Math.abs(z) < 42);
      const h = rnd(8, 24), c = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.7, h, 20), colM); c.position.set(x, h / 2, z); c.rotation.z = rnd(-0.06, 0.06); root.add(c);
      const cap = new THREE.Mesh(rbox(4, 1, 4, 0.3, 2), colM); cap.position.set(x, h + 0.5, z); cap.rotation.y = rnd(0, TAU); if (Math.random() < 0.5) root.add(cap);
    }
    // braziers on the wall corners
    const bowlM = new THREE.MeshStandardMaterial({ color: C('#6a4a2a'), roughness: 0.4, metalness: 0.7 });
    [[-55.4, -37.4], [55.4, 37.4], [-55.4, 37.4], [55.4, -37.4]].forEach(([x, z], k) => {
      const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.9, 20, 10, 0, TAU, Math.PI / 2, Math.PI / 2), bowlM); bowl.position.set(x, 9.9, z); root.add(bowl);
      const fl = [];
      for (let j = 0; j < 3; j++) { const f = new THREE.Mesh(new THREE.ConeGeometry(0.55 - j * 0.12, 1.6 + j * 0.4, 14), aMat(j ? '#ffb347' : '#ff5a1a', 0.75)); f.position.set(x, 10.6 + j * 0.15, z); root.add(f); fl.push(f); }
      mapAnims.push(t => { fl.forEach((f, j) => { const w = 1 + Math.sin(t * (9 + j * 3) + k) * 0.12; f.scale.set(w, 1 + Math.sin(t * (7 + j * 2) + k * 2) * 0.18, w); }); });
      if (k < 2) { const L = new THREE.PointLight(C('#ff8a3a'), 2, 30, 2); L.position.set(x * 0.9, 9, z * 0.9); root.add(L); mapAnims.push(t => { L.intensity = 1.8 + Math.sin(t * 11 + k) * 0.25 + Math.random() * 0.2; }); }
    });
  }
};
// ambient weather: dust, rain, snow or rising embers
function setAmbient(a) {
  if (AMB) { scene.remove(AMB.obj); AMB.obj.geometry.dispose(); AMB.obj.material.dispose(); AMB = null; }
  if (!a) return;
  const n = gfxLevel() === 'low' ? a.n >> 1 : a.n, rain = a.mode === 'rain', pos = new Float32Array(n * (rain ? 6 : 3));
  for (let i = 0; i < n; i++) {
    const x = rnd(-30, 30), y = rnd(0, 18), z = rnd(-30, 30);
    if (rain) pos.set([x, y, z, x + 0.05, y - 0.55, z], i * 6); else pos.set([x, y, z], i * 3);
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const obj = rain
    ? new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: C(a.col), transparent: true, opacity: a.op, depthWrite: false }))
    : new THREE.Points(geo, new THREE.PointsMaterial({ color: C(a.col), size: a.size, map: dotTex(), transparent: true, opacity: a.op, depthWrite: false, blending: a.mode === 'embers' ? THREE.AdditiveBlending : THREE.NormalBlending }));
  obj.frustumCulled = false; scene.add(obj); AMB = { obj, a, n };
}
const wrapOff = d => d > 30 ? -60 : d < -30 ? 60 : 0;
function updateMap(dt) {
  const t = G.time;
  for (const f of mapAnims) f(t, dt);
  if (!AMB) return;
  const at = AMB.obj.geometry.attributes.position, A = at.array, m = AMB.a.mode;
  if (m === 'rain') {
    for (let i = 0; i < AMB.n; i++) { const j = i * 6, v = (17 + (i % 5)) * dt; A[j + 1] -= v; A[j + 4] -= v; A[j] += 1.2 * dt; A[j + 3] += 1.2 * dt; if (A[j + 4] < 0) { const x = camera.position.x + rnd(-30, 30), z = camera.position.z + rnd(-30, 30); A[j] = x; A[j + 1] = 18; A[j + 2] = z; A[j + 3] = x + 0.05; A[j + 4] = 17.45; A[j + 5] = z; }
      const ox = wrapOff(A[j] - camera.position.x), oz = wrapOff(A[j + 2] - camera.position.z); if (ox || oz) { A[j] += ox; A[j + 3] += ox; A[j + 2] += oz; A[j + 5] += oz; } }
  } else {
    for (let i = 0; i < AMB.n; i++) {
      const j = i * 3;
      if (m === 'snow') { A[j + 1] -= (1.1 + (i % 7) * 0.12) * dt; A[j] += Math.sin(t * 0.7 + i) * 0.45 * dt; if (A[j + 1] < 0) A[j + 1] = 18; }
      else if (m === 'embers') { A[j + 1] += (0.9 + (i % 5) * 0.25) * dt; A[j] += Math.sin(t * 1.3 + i) * 0.5 * dt; A[j + 2] += Math.cos(t * 1.1 + i * 0.7) * 0.4 * dt; if (A[j + 1] > 16) A[j + 1] = 0; }
      else { A[j + 1] += Math.sin(t * 0.5 + i) * 0.15 * dt; A[j] += 0.3 * dt; }
      A[j] += wrapOff(A[j] - camera.position.x); A[j + 2] += wrapOff(A[j + 2] - camera.position.z);
    }
  }
  at.needsUpdate = true;
}
function renderMaps() {
  const box = $('maps'); if (!box) return; box.textContent = '';
  MAPS.forEach((M, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = i === MAP_I ? 'on' : ''; b.style.setProperty('--mc', THEMES[M.theme].pad);
    b.setAttribute('aria-pressed', i === MAP_I ? 'true' : 'false');
    const bar = document.createElement('i'), n = document.createElement('span'); n.textContent = M.name; b.append(bar, n);
    b.addEventListener('click', () => { if (G.phase !== 'menu') return; SET.map = i; saveSet(); loadMap(i); });
    box.appendChild(b);
  });
  $('mapNote').textContent = MAPS[MAP_I].blurb + ' In a duel you both play the same map.';
}

/* ================= shared shapes ================= */
const GEO = new Map();
function keepGeo(key, make) { let g = GEO.get(key); if (!g) { g = make(); g.userData.keep = true; GEO.set(key, g); } return g; }
function disposeTree(o) { o.traverse(n => { if (n.geometry && !n.geometry.userData.keep) n.geometry.dispose(); }); }
// tapered capsule along +Y: radius r0 at y=0, r1 at y=len
function capsule(len, r0, r1, rs) {
  r1 = r1 == null ? r0 : r1;
  return keepGeo('cap' + [len, r0, r1, rs].join(), () => {
    const pts = [], n = 9;
    for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 + i / n * Math.PI / 2; pts.push(new THREE.Vector2(Math.max(1e-4, Math.cos(a) * r0), Math.sin(a) * r0)); }
    for (let i = 0; i <= n; i++) { const a = i / n * Math.PI / 2; pts.push(new THREE.Vector2(Math.max(1e-4, Math.cos(a) * r1), len + Math.sin(a) * r1)); }
    return new THREE.LatheGeometry(pts, rs || 22);
  });
}
const ball = (r, ws, hs) => keepGeo('ball' + [r, ws, hs].join(), () => new THREE.SphereGeometry(r, ws || 28, hs || 18));
const cylZ = (r0, r1, len, seg) => keepGeo('cz' + [r0, r1, len, seg].join(), () => new THREE.CylinderGeometry(r0, r1, len, seg || 24).rotateX(Math.PI / 2));
const ring = (r, t, seg) => keepGeo('ring' + [r, t, seg].join(), () => new THREE.TorusGeometry(r, t, 12, seg || 32));
const rb = (w, h, d, k) => keepGeo('rb' + [w, h, d, k].join(), () => rbox(w, h, d, Math.min(w, h, d) * (k == null ? 0.4 : k), 3));
const torsoGeo = () => keepGeo('torso', () => new THREE.LatheGeometry(
  [[1e-4, 0], [0.14, 0.01], [0.165, 0.1], [0.19, 0.25], [0.225, 0.4], [0.225, 0.48], [0.19, 0.56], [0.1, 0.61], [1e-4, 0.62]].map(p => new THREE.Vector2(p[0], p[1])), 32));
const _up = new THREE.Vector3(0, 1, 0), _dv = new THREE.Vector3(), _pv = new THREE.Vector3(), _hv = new THREE.Vector3();
function orient(mesh, a, b) { mesh.position.copy(a); _dv.subVectors(b, a).normalize(); mesh.quaternion.setFromUnitVectors(_up, _dv); }
// two-bone reach: shoulder S to hand target H, upper length a, lower length b, elbow bends toward pole
function ik2(S, H, a, b, pole, out) {
  _dv.subVectors(H, S); let d = _dv.length(); _dv.divideScalar(d || 1);
  d = clamp(d, Math.abs(a - b) + 1e-3, a + b - 1e-3);
  const x = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - x * x));
  _pv.copy(pole).addScaledVector(_dv, -pole.dot(_dv)).normalize();
  return out.copy(S).addScaledVector(_dv, x).addScaledVector(_pv, h);
}
function makeArm(parent, sleeve, cuff, glove, a, b, r) {
  const arm = { a, b, E: new THREE.Vector3(), H: new THREE.Vector3() };
  arm.sh = new THREE.Mesh(ball(r * 1.25), sleeve);
  arm.up = new THREE.Mesh(capsule(a, r * 1.05, r * 0.9), sleeve);
  arm.fo = new THREE.Mesh(capsule(b, r * 0.9, r * 0.72), cuff);
  arm.hand = new THREE.Mesh(capsule(r * 1.3, r * 0.95, r * 0.8), glove);
  for (const k of ['sh', 'up', 'fo', 'hand']) { arm[k].castShadow = true; parent.add(arm[k]); }
  return arm;
}
function solveArm(arm, S, H, pole) {
  ik2(S, H, arm.a, arm.b, pole, arm.E);
  orient(arm.up, S, arm.E);
  _hv.subVectors(H, arm.E).normalize();
  arm.H.copy(arm.E).addScaledVector(_hv, arm.b);
  orient(arm.fo, arm.E, arm.H);
  arm.hand.position.copy(arm.H).addScaledVector(_hv, -0.01); arm.hand.quaternion.copy(arm.fo.quaternion);
  arm.sh.position.copy(S);
}

/* ================= gun skins ================= */
const SKINS = [
  { name: 'Factory', paint: '#3a404a', met: 0.6, rough: 0.38, sw: 'linear-gradient(135deg,#4a515c,#23272e)' },
  { name: 'Tidewater', tex: 'tide', met: 0.35, rough: 0.3, trim: '#ff6a3d', sw: 'linear-gradient(160deg,#e9f4ee,#2a8c86 55%,#0d3b3a)' },
  { name: 'Ember Camo', tex: 'camo', met: 0.1, rough: 0.62, trim: '#ffb347', sw: 'radial-gradient(circle at 30% 30%,#ff7a1a 0 22%,transparent 23%),radial-gradient(circle at 70% 65%,#a33b14 0 26%,transparent 27%),#2a1a12' },
  { name: 'Carbon', tex: 'carbon', met: 0.45, rough: 0.32, trim: '#ff3b4e', glow: 0.7, sw: 'repeating-linear-gradient(45deg,#1b1d22 0 5px,#30343c 5px 10px)' },
  { name: 'Gilded', paint: '#d9a441', met: 1, rough: 0.2, trim: '#1d1f24', sw: 'linear-gradient(135deg,#fff1b8,#d9a441 45%,#8a5a12)' },
  { name: 'Neon Rift', tex: 'neon', met: 0.3, rough: 0.28, trim: '#38f2ff', glow: 1.8, emis: true, sw: 'linear-gradient(135deg,#14121f 30%,#38f2ff 31% 36%,#14121f 37% 62%,#ff4fd8 63% 68%,#14121f 69%)' },
  { name: 'Frostbite', tex: 'frost', met: 0.25, rough: 0.2, trim: '#7fd8ff', glow: 0.5, sw: 'linear-gradient(160deg,#ffffff,#bfe8ff 50%,#5aa7d6)' },
  { name: 'Salt Bloom', tex: 'bloom', met: 0.15, rough: 0.45, trim: '#ffffff', sw: 'radial-gradient(circle at 35% 40%,#fff 0 12%,transparent 13%),linear-gradient(160deg,#ffd6e4,#ff7aa8)' }
];
const SKTX = {};
function skinTex(id) {
  if (SKTX[id]) return SKTX[id];
  const draw = {
    tide: (g, s) => {
      const gr = g.createLinearGradient(0, 0, 0, s); gr.addColorStop(0, '#e9f4ee'); gr.addColorStop(0.45, '#2a8c86'); gr.addColorStop(1, '#0d3b3a'); g.fillStyle = gr; g.fillRect(0, 0, s, s);
      g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 3;
      for (let y = 30; y < s; y += 34) { g.beginPath(); for (let x = 0; x <= s; x += 8) g.lineTo(x, y + Math.sin(x / 20 + y) * 6); g.stroke(); }
    },
    camo: (g, s) => {
      g.fillStyle = '#2a1a12'; g.fillRect(0, 0, s, s);
      for (const [c, n, r] of [['#a33b14', 14, 38], ['#ff7a1a', 12, 28], ['#120b08', 10, 22]]) { g.fillStyle = c; for (let i = 0; i < n; i++) { const x = Math.random() * s, y = Math.random() * s; g.beginPath(); for (let k = 0; k < 7; k++) { const a = k / 7 * TAU, rr = r * rnd(0.6, 1.2); g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } g.fill(); } }
    },
    carbon: (g, s) => {
      for (let y = 0; y < s; y += 16) for (let x = 0; x < s; x += 16) { const o = ((x + y) / 16) % 2; const gr = g.createLinearGradient(x, y, x + (o ? 16 : 0), y + (o ? 0 : 16)); gr.addColorStop(0, '#16181c'); gr.addColorStop(0.5, '#3a3f48'); gr.addColorStop(1, '#16181c'); g.fillStyle = gr; g.fillRect(x, y, 16, 16); }
    },
    neon: (g, s, glowOnly) => {
      g.fillStyle = glowOnly ? '#000' : '#14121f'; g.fillRect(0, 0, s, s);
      g.lineWidth = 4; g.lineCap = 'round';
      for (let i = 0; i < 9; i++) {
        g.strokeStyle = i % 2 ? '#ff4fd8' : '#38f2ff'; g.beginPath(); let x = Math.random() * s, y = Math.random() * s; g.moveTo(x, y);
        for (let k = 0; k < 4; k++) { if (k % 2) x += rnd(-70, 70); else y += rnd(-70, 70); g.lineTo(x, y); }
        g.stroke(); g.fillStyle = g.strokeStyle; g.beginPath(); g.arc(x, y, 6, 0, TAU); g.fill();
      }
    },
    frost: (g, s) => {
      const gr = g.createLinearGradient(0, 0, s, s); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.5, '#bfe8ff'); gr.addColorStop(1, '#5aa7d6'); g.fillStyle = gr; g.fillRect(0, 0, s, s);
      g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 2;
      for (let i = 0; i < 26; i++) { const x = Math.random() * s, y = Math.random() * s, r = rnd(10, 34); g.beginPath(); for (let k = 0; k < 6; k++) { g.moveTo(x, y); g.lineTo(x + Math.cos(k / 6 * TAU) * r, y + Math.sin(k / 6 * TAU) * r); } g.stroke(); }
    },
    bloom: (g, s) => {
      const gr = g.createLinearGradient(0, 0, 0, s); gr.addColorStop(0, '#ffe3ec'); gr.addColorStop(1, '#ff7aa8'); g.fillStyle = gr; g.fillRect(0, 0, s, s);
      for (let i = 0; i < 16; i++) { const x = Math.random() * s, y = Math.random() * s, r = rnd(8, 16); g.fillStyle = 'rgba(255,255,255,.85)'; for (let k = 0; k < 5; k++) { g.beginPath(); g.ellipse(x + Math.cos(k / 5 * TAU) * r, y + Math.sin(k / 5 * TAU) * r, r * 0.75, r * 0.45, k / 5 * TAU, 0, TAU); g.fill(); } g.fillStyle = '#ffd23c'; g.beginPath(); g.arc(x, y, r * 0.35, 0, TAU); g.fill(); }
    }
  }[id];
  const t = canvasTex(256, (g, s) => draw(g, s, false));
  SKTX[id] = t; return t;
}
const skinOf = w => { const v = SET.skins && SET.skins[w]; return Number.isInteger(v) && SKINS[v] ? v : 0; };

/* ================= guns ================= */
function buildGun(model, mats, accent, sk) {
  const g = new THREE.Group(), S = SKINS[sk] || SKINS[0];
  const M = o => { const m = new THREE.MeshStandardMaterial(o); if (o.transparent) m.userData.op = o.opacity; mats.push(m); return m; };
  const po = { color: C(S.paint || '#ffffff'), roughness: S.rough, metalness: S.met };
  if (S.tex) { po.map = skinTex(S.tex); if (S.emis) { po.emissive = C('#ffffff'); po.emissiveMap = po.map; po.emissiveIntensity = 0.9; } }
  const paint = M(po);
  const tc = S.trim || accent || '#ff6a3d';
  const trim = M({ color: C(tc), roughness: 0.4, metalness: 0.3, emissive: C(S.glow ? tc : '#000000'), emissiveIntensity: S.glow || 0 });
  const metal = M({ color: C('#40464f'), roughness: 0.3, metalness: 0.8 });
  const dark = M({ color: C('#202328'), roughness: 0.65, metalness: 0.2 });
  const lens = M({ color: C('#8fd3ff'), emissive: C('#2a6c9a'), emissiveIntensity: 0.9, roughness: 0.1, metalness: 0.4 });
  const add = (geo, m, x, y, z, rx, p) => { const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); if (rx) me.rotation.x = rx; me.castShadow = true; (p || g).add(me); return me; };
  const R = (w, h, d, m, x, y, z, rx, p) => add(rb(r3(w * 0.84), r3(h * 0.94), d, 0.46), m, x, y, z, rx, p);
  const Cy = (r, len, m, x, y, z, p, r1) => add(cylZ(r, r1 == null ? r : r1, len), m, x, y, z, 0, p);
  const mark = (p, x, y, z) => { const o = new THREE.Object3D(); o.position.set(x, y, z); p.add(o); return o; };
  const glassM = M({ color: C('#d4f0ff'), roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.14, depthWrite: false });
  const dotM = new THREE.MeshBasicMaterial({ color: C('#ff2d3c'), toneMapped: false }); mats.push(dotM);
  let mz = -0.3, my = 0.025, mag = null, slide = null, pump = null, grip, fore, magHand, sight = null, optic = 'iron', eyeD = 0.4;
  // red dot (round hoop) or holo (square hood with a ring reticle); the dot sits on the sight line
  const reflex = (y, z, holo, p) => {
    optic = holo ? 'holo' : 'dot'; eyeD = 0.38; p = p || g;
    if (holo) {
      R(0.034, 0.02, 0.085, dark, 0, y - 0.036, z + 0.012, 0, p);
      R(0.008, 0.052, 0.07, paint, -0.03, y, z + 0.012, 0, p); R(0.008, 0.052, 0.07, paint, 0.03, y, z + 0.012, 0, p);
      R(0.068, 0.009, 0.07, paint, 0, y + 0.028, z + 0.012, 0, p);
      add(keepGeo('holoGlass', () => new THREE.PlaneGeometry(0.052, 0.048)), glassM, 0, y, z - 0.012, 0, p);
      add(ring(0.011, 0.0011, 28), dotM, 0, y, z - 0.01, 0, p); add(ball(0.0017, 8, 6), dotM, 0, y, z - 0.01, 0, p);
    } else {
      R(0.03, 0.02, 0.055, dark, 0, y - 0.034, z + 0.01, 0, p);
      add(ring(0.024, 0.0048, 30), paint, 0, y, z, 0, p);
      add(cylZ(0.022, 0.022, 0.003), glassM, 0, y, z, 0, p);
      add(ball(0.0021, 8, 6), dotM, 0, y, z + 0.004, 0, p);
    }
    sight = mark(p, 0, y, z);
  };
  // iron sights: a glowing front post and a rear aperture/notch, both topping out at y
  const irons = (y, zf, zr, p, notch) => {
    p = p || g; optic = 'iron';
    R(0.006, 0.018, 0.01, trim, 0, y - 0.0085, zf, 0, p);
    if (notch) { R(0.011, 0.014, 0.012, dark, -0.011, y - 0.004, zr, 0, p); R(0.011, 0.014, 0.012, dark, 0.011, y - 0.004, zr, 0, p); }
    else { R(0.022, 0.016, 0.014, dark, 0, y - 0.018, zr, 0, p); add(ring(0.0085, 0.0026, 20), dark, 0, y, zr, 0, p); }
    sight = mark(p, 0, y, zf);
  };
  const guard = (z) => { const t = add(ring(0.024, 0.005, 16), dark, 0, -0.03, z); t.rotation.y = Math.PI / 2; t.scale.set(1, 0.8, 1.3); };
  switch (model) {
    case 'pistol': {
      slide = R(0.042, 0.05, 0.2, paint, 0, 0.045, -0.05);
      irons(0.033, -0.085, 0.085, slide, true); eyeD = 0.56;
      R(0.038, 0.03, 0.17, dark, 0, 0.01, -0.04); Cy(0.011, 0.03, metal, 0, 0.045, -0.16);
      R(0.036, 0.11, 0.05, dark, 0, -0.05, 0.03, -0.22);
      mag = new THREE.Group(); mag.position.set(0, -0.05, 0.035); mag.rotation.x = -0.22; g.add(mag);
      R(0.03, 0.1, 0.04, dark, 0, 0, 0, 0, mag); R(0.038, 0.016, 0.05, trim, 0, -0.055, 0, 0, mag);
      guard(-0.035); grip = mark(g, 0, -0.045, 0.03); fore = mark(g, -0.03, -0.065, 0.015); magHand = mark(mag, 0, -0.07, 0);
      mz = -0.18; my = 0.045; break;
    }
    case 'smg': {
      R(0.055, 0.08, 0.3, paint, 0, 0.02, -0.06); R(0.03, 0.014, 0.2, trim, 0, 0.067, -0.06);
      Cy(0.024, 0.13, dark, 0, 0.025, -0.27); Cy(0.014, 0.06, metal, 0, 0.025, -0.36);
      mag = new THREE.Group(); mag.position.set(0, -0.06, -0.1); mag.rotation.x = 0.12; g.add(mag);
      R(0.032, 0.16, 0.045, dark, 0, -0.05, 0, 0, mag);
      R(0.036, 0.1, 0.045, dark, 0, -0.06, 0.05, -0.25); guard(-0.01);
      Cy(0.007, 0.2, metal, 0, 0.045, 0.17); Cy(0.007, 0.2, metal, 0, 0.0, 0.17); R(0.03, 0.08, 0.025, dark, 0, 0.022, 0.27);
      irons(0.092, -0.19, 0.06); eyeD = 0.44;
      grip = mark(g, 0, -0.055, 0.05); fore = mark(g, 0, -0.02, -0.22); magHand = mark(mag, 0, -0.12, 0);
      mz = -0.39; break;
    }
    case 'rifle': {
      R(0.06, 0.09, 0.34, paint, 0, 0.02, -0.06); R(0.032, 0.014, 0.26, trim, 0, 0.072, -0.08);
      Cy(0.036, 0.24, paint, 0, 0.015, -0.35, null, 0.032); Cy(0.013, 0.16, metal, 0, 0.02, -0.54); Cy(0.022, 0.055, dark, 0, 0.02, -0.63);
      for (const z of [-0.28, -0.35, -0.42]) add(ring(0.036, 0.004, 18), trim, 0, 0.015, z);
      mag = new THREE.Group(); mag.position.set(0, -0.05, -0.1); g.add(mag);
      R(0.04, 0.11, 0.065, dark, 0, -0.04, 0, 0.15, mag); R(0.04, 0.1, 0.06, dark, 0, -0.12, 0.025, 0.45, mag);
      R(0.04, 0.11, 0.05, dark, 0, -0.07, 0.06, -0.3); guard(0.0);
      R(0.05, 0.1, 0.22, paint, 0, 0, 0.23); R(0.054, 0.12, 0.03, dark, 0, -0.005, 0.345);
      reflex(0.108, -0.07);
      grip = mark(g, 0, -0.065, 0.06); fore = mark(g, 0, -0.025, -0.33); magHand = mark(mag, 0, -0.17, 0.04);
      mz = -0.67; my = 0.02; break;
    }
    case 'rifle2': {
      R(0.068, 0.11, 0.48, paint, 0, 0.02, -0.05); R(0.072, 0.02, 0.3, trim, 0, 0.074, -0.05);
      Cy(0.03, 0.16, dark, 0, 0.03, -0.37); Cy(0.012, 0.1, metal, 0, 0.03, -0.49); Cy(0.025, 0.12, dark, 0, 0.03, -0.6, null, 0.022);
      mag = new THREE.Group(); mag.position.set(0, -0.06, -0.12); mag.rotation.x = 0.1; g.add(mag);
      R(0.042, 0.18, 0.06, trim, 0, -0.05, 0, 0, mag);
      R(0.04, 0.11, 0.05, dark, 0, -0.07, 0.05, -0.25); guard(-0.005);
      Cy(0.022, 0.12, dark, 0, 0.115, -0.08); Cy(0.027, 0.03, dark, 0, 0.115, -0.15, null, 0.022); Cy(0.026, 0.004, lens, 0, 0.115, -0.166); Cy(0.025, 0.035, dark, 0, 0.115, -0.005, null, 0.021); Cy(0.02, 0.003, lens, 0, 0.115, 0.013);
      R(0.02, 0.04, 0.03, dark, 0, 0.085, -0.08); add(ring(0.023, 0.004, 22), trim, 0, 0.115, -0.11);
      optic = 'mid'; sight = mark(g, 0, 0.115, 0.013); eyeD = 0.12;
      grip = mark(g, 0, -0.065, 0.05); fore = mark(g, 0, -0.025, -0.33); magHand = mark(mag, 0, -0.14, 0);
      mz = -0.67; my = 0.03; break;
    }
    case 'shotgun': {
      R(0.065, 0.09, 0.24, paint, 0, 0.02, 0); Cy(0.022, 0.6, metal, 0, 0.045, -0.38); Cy(0.019, 0.46, dark, 0, -0.0, -0.32);
      Cy(0.027, 0.02, trim, 0, 0.045, -0.67);
      pump = new THREE.Group(); pump.position.set(0, 0, -0.34); g.add(pump); mag = pump;
      Cy(0.033, 0.17, trim, 0, 0, 0, pump, 0.03); for (const z of [-0.05, 0, 0.05]) add(ring(0.033, 0.004, 18), dark, 0, 0, z, 0, pump);
      R(0.04, 0.1, 0.05, dark, 0, -0.06, 0.1, -0.3); guard(0.05);
      R(0.05, 0.11, 0.26, paint, 0, -0.02, 0.26); R(0.054, 0.13, 0.03, dark, 0, -0.025, 0.39);
      add(ball(0.0065, 10, 8), trim, 0, 0.071, -0.66); sight = mark(g, 0, 0.0775, -0.66); eyeD = 0.98;
      grip = mark(g, 0, -0.055, 0.1); fore = mark(pump, 0, -0.035, 0); magHand = mark(g, 0, -0.04, -0.03);
      mz = -0.69; my = 0.045; break;
    }
    case 'sniper': {
      R(0.06, 0.09, 0.42, paint, 0, 0.02, -0.02); Cy(0.016, 0.55, metal, 0, 0.03, -0.48, null, 0.013); Cy(0.026, 0.08, dark, 0, 0.03, -0.77);
      Cy(0.03, 0.3, dark, 0, 0.115, -0.05); Cy(0.04, 0.07, dark, 0, 0.115, -0.21, null, 0.03); Cy(0.036, 0.06, dark, 0, 0.115, 0.11, null, 0.03);
      Cy(0.036, 0.004, lens, 0, 0.115, -0.247); add(ring(0.031, 0.006, 18), trim, 0, 0.115, -0.05);
      R(0.02, 0.04, 0.03, dark, 0, 0.075, -0.12); R(0.02, 0.04, 0.03, dark, 0, 0.075, 0.03);
      mag = new THREE.Group(); mag.position.set(0, -0.04, -0.03); g.add(mag); R(0.04, 0.08, 0.08, trim, 0, -0.03, 0, 0, mag);
      R(0.04, 0.11, 0.05, dark, 0, -0.07, 0.09, -0.3); guard(0.035);
      R(0.06, 0.13, 0.32, paint, 0, -0.01, 0.3); R(0.062, 0.03, 0.18, trim, 0, 0.05, 0.28); R(0.064, 0.15, 0.03, dark, 0, -0.015, 0.46);
      slide = new THREE.Group(); slide.position.set(0.04, 0.04, 0.12); g.add(slide);
      add(capsule(0.05, 0.007), metal, 0, 0, 0, 0, slide).rotation.z = -Math.PI / 2; add(ball(0.016), dark, 0.055, 0, 0, 0, slide);
      grip = mark(g, 0, -0.065, 0.09); fore = mark(g, 0, -0.02, -0.3); magHand = mark(mag, 0, -0.08, 0);
      mark(slide, 0.055, 0, 0); Cy(0.03, 0.003, lens, 0, 0.115, 0.141);
      optic = 'scope'; sight = mark(g, 0, 0.115, 0.141); eyeD = 0.1; mz = -0.82; my = 0.03; break;
    }
    case 'knife': {
      const hd = add(capsule(0.11, 0.017, 0.015), dark, 0, 0, 0.1); hd.rotation.x = -Math.PI / 2;
      for (const z of [0.025, 0.055, 0.085]) add(ring(0.0175, 0.0035, 18), trim, 0, 0, z);
      add(ball(0.021), trim, 0, 0, 0.108);
      R(0.075, 0.018, 0.022, metal, 0, 0, -0.012);
      const bl = add(keepGeo('knifeBlade', () => {
        const sh = new THREE.Shape(); sh.moveTo(0, -0.013); sh.lineTo(0.165, -0.013); sh.quadraticCurveTo(0.205, -0.01, 0.222, 0.007); sh.quadraticCurveTo(0.16, 0.026, 0.0, 0.024); sh.lineTo(0, -0.013);
        const gg = new THREE.ExtrudeGeometry(sh, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.0022, bevelSize: 0.0016, bevelSegments: 2, curveSegments: 14 });
        gg.rotateY(Math.PI / 2); gg.translate(-0.002, 0, -0.02); return gg;
      }), paint, 0, 0, 0);
      R(0.012, 0.005, 0.14, trim, 0, 0.008, -0.095);
      grip = mark(g, 0, -0.01, 0.06); fore = mark(g, -0.06, -0.09, 0.14); magHand = null; mz = -0.24; my = 0; eyeD = 0.4; break;
    }
    case 'mpistol': {
      slide = R(0.044, 0.05, 0.22, paint, 0, 0.045, -0.06);
      irons(0.033, -0.095, 0.09, slide, true); eyeD = 0.56;
      R(0.04, 0.032, 0.2, dark, 0, 0.01, -0.05); Cy(0.013, 0.05, metal, 0, 0.045, -0.19); Cy(0.019, 0.04, trim, 0, 0.045, -0.23, null, 0.016);
      R(0.038, 0.11, 0.05, dark, 0, -0.05, 0.03, -0.22);
      mag = new THREE.Group(); mag.position.set(0, -0.05, 0.035); mag.rotation.x = -0.22; g.add(mag);
      R(0.03, 0.21, 0.04, trim, 0, -0.055, 0, 0, mag); R(0.038, 0.016, 0.05, dark, 0, -0.16, 0, 0, mag);
      R(0.024, 0.075, 0.03, dark, 0, -0.04, -0.13, 0.15);
      guard(-0.035); grip = mark(g, 0, -0.045, 0.03); fore = mark(g, 0, -0.075, -0.13); magHand = mark(mag, 0, -0.17, 0);
      mz = -0.255; my = 0.045; break;
    }
    case 'revolver': {
      R(0.04, 0.064, 0.15, paint, 0, 0.03, -0.01); Cy(0.015, 0.22, metal, 0, 0.052, -0.19); R(0.013, 0.02, 0.23, paint, 0, 0.069, -0.18);
      Cy(0.011, 0.14, dark, 0, 0.024, -0.15);
      irons(0.087, -0.285, -0.075, g, true); eyeD = 0.66;
      mag = new THREE.Group(); mag.position.set(0, 0.032, -0.035); g.add(mag);
      Cy(0.032, 0.065, metal, 0, 0, 0, mag); for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; Cy(0.0065, 0.067, dark, Math.cos(a) * 0.02, Math.sin(a) * 0.02, 0, mag); }
      R(0.012, 0.032, 0.022, dark, 0, 0.072, 0.065, 0.5);
      R(0.04, 0.12, 0.056, dark, 0, -0.06, 0.06, -0.35); R(0.044, 0.02, 0.06, trim, 0, -0.115, 0.082, -0.35);
      guard(0.0); grip = mark(g, 0, -0.05, 0.055); fore = mark(g, -0.03, -0.072, 0.04); magHand = mark(mag, -0.035, 0, 0);
      mz = -0.3; my = 0.052; break;
    }
    case 'pistol2': {
      slide = R(0.04, 0.048, 0.25, paint, 0, 0.045, -0.065);
      R(0.006, 0.01, 0.012, trim, 0, 0.026, -0.11, 0, slide);
      reflex(0.052, 0.035, false, slide); eyeD = 0.46;
      R(0.036, 0.03, 0.21, dark, 0, 0.01, -0.06); Cy(0.011, 0.03, metal, 0, 0.045, -0.2);
      R(0.036, 0.11, 0.05, dark, 0, -0.05, 0.03, -0.22);
      mag = new THREE.Group(); mag.position.set(0, -0.05, 0.035); mag.rotation.x = -0.22; g.add(mag);
      R(0.03, 0.1, 0.04, dark, 0, 0, 0, 0, mag); R(0.038, 0.016, 0.05, trim, 0, -0.055, 0, 0, mag);
      guard(-0.04); grip = mark(g, 0, -0.045, 0.03); fore = mark(g, -0.03, -0.065, 0.015); magHand = mark(mag, 0, -0.07, 0);
      mz = -0.22; my = 0.045; break;
    }
    case 'smg2': {
      R(0.052, 0.085, 0.26, paint, 0, 0.02, -0.04); R(0.056, 0.03, 0.12, trim, 0, -0.024, -0.1);
      Cy(0.022, 0.1, dark, 0, 0.025, -0.22); Cy(0.027, 0.04, trim, 0, 0.025, -0.29, null, 0.024); Cy(0.012, 0.03, metal, 0, 0.025, -0.325);
      mag = new THREE.Group(); mag.position.set(0, -0.06, -0.02); mag.rotation.x = 0.05; g.add(mag);
      R(0.03, 0.13, 0.04, dark, 0, -0.04, 0, 0, mag);
      R(0.036, 0.1, 0.045, dark, 0, -0.06, 0.07, -0.25); guard(0.03);
      R(0.022, 0.06, 0.16, dark, 0, 0.0, 0.18); R(0.03, 0.08, 0.022, trim, 0, -0.005, 0.265);
      R(0.024, 0.07, 0.03, dark, 0, -0.06, -0.16, 0.1);
      reflex(0.106, -0.05, true);
      grip = mark(g, 0, -0.055, 0.07); fore = mark(g, 0, -0.085, -0.16); magHand = mark(mag, 0, -0.11, 0);
      mz = -0.345; break;
    }
    case 'smg3': {
      R(0.058, 0.09, 0.36, paint, 0, 0.02, -0.07); R(0.06, 0.016, 0.26, trim, 0, 0.068, -0.07);
      Cy(0.03, 0.12, dark, 0, 0.02, -0.3); for (const z of [-0.27, -0.31]) add(ring(0.031, 0.004, 18), trim, 0, 0.02, z);
      Cy(0.014, 0.06, metal, 0, 0.02, -0.39); Cy(0.021, 0.035, dark, 0, 0.02, -0.43, null, 0.018);
      mag = new THREE.Group(); mag.position.set(0, -0.06, -0.12); mag.rotation.x = 0.18; g.add(mag);
      R(0.034, 0.2, 0.05, dark, 0, -0.07, 0, 0, mag); R(0.036, 0.02, 0.055, trim, 0, -0.17, 0, 0, mag);
      R(0.038, 0.1, 0.048, dark, 0, -0.065, 0.05, -0.25); guard(0.0);
      R(0.05, 0.08, 0.18, paint, 0, 0.0, 0.2); R(0.054, 0.1, 0.025, dark, 0, -0.005, 0.3);
      reflex(0.113, -0.08);
      grip = mark(g, 0, -0.06, 0.05); fore = mark(g, 0, -0.03, -0.29); magHand = mark(mag, 0, -0.18, 0);
      mz = -0.45; my = 0.02; break;
    }
  }
  const muzzle = mark(g, 0, my, mz);
  return { g, muzzle, mag, slide, pump, grip, fore, magHand, bolt: slide && model === 'sniper' ? slide.children[2] : null,
    magP: mag ? mag.position.clone() : null, slideP: slide ? slide.position.clone() : null, model, sight, optic, eyeD,
    pist: model === 'pistol' || model === 'mpistol' || model === 'pistol2', melee: model === 'knife' };
}
const flashMat = new THREE.MeshBasicMaterial({ map: TX.flash, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
function makeFlash(parent, scale) {
  const f = new THREE.Group();
  const a = new THREE.Mesh(new THREE.PlaneGeometry(0.28 * scale, 0.28 * scale), flashMat);
  const b = new THREE.Mesh(new THREE.PlaneGeometry(0.16 * scale, 0.5 * scale), flashMat); b.rotation.set(Math.PI / 2, 0, 0); b.position.z = -0.2 * scale;
  const c = b.clone(); c.rotation.set(Math.PI / 2, Math.PI / 2, 0);
  f.add(a, b, c); f.visible = false; parent.add(f); return f;
}

/* ================= agents ================= */
/* Each agent has its own build and movement style (keyed by their gear):
   w torso width, limb thickness, sh shoulder half-width, idle style, freq stride cadence,
   stride leg swing, bob hip bounce, lean forward lean, sway side roll, hover float height */
const LOOK = {
  scarf:  { w: 0.9, limb: 0.82, sh: 0.185, idle: 'bounce', freq: 1.2, stride: 0.72, bob: 0.045, lean: 0.12, sway: 0.03 },
  hood:   { w: 0.98, limb: 0.9, sh: 0.19, idle: 'breathe', freq: 0.95, stride: 0.5, bob: 0.022, lean: 0.02, sway: 0.02 },
  visor:  { w: 0.92, limb: 0.85, sh: 0.19, idle: 'scan', freq: 1.08, stride: 0.62, bob: 0.03, lean: 0.09, sway: 0 },
  pads:   { w: 1.06, limb: 1.05, sh: 0.21, idle: 'flex', freq: 0.95, stride: 0.55, bob: 0.035, lean: 0.05, sway: 0.05 },
  halo:   { w: 0.92, limb: 0.85, sh: 0.185, idle: 'float', freq: 0.75, stride: 0.28, bob: 0, lean: 0, sway: 0, hover: 0.09 },
  plates: { w: 1.22, limb: 1.3, sh: 0.25, idle: 'stomp', freq: 0.78, stride: 0.42, bob: 0.055, lean: 0.03, sway: 0.07 },
  horns:  { w: 0.86, limb: 0.8, sh: 0.18, idle: 'sway', freq: 1.0, stride: 0.6, bob: 0.02, lean: 0.24, sway: 0.04 },
  cap:    { w: 0.98, limb: 0.92, sh: 0.195, idle: 'tap', freq: 1.12, stride: 0.6, bob: 0.035, lean: 0.06, sway: 0.02 }
};
const coatGeo = (key, r0, r1, len, open) => keepGeo(key, () => new THREE.LatheGeometry(
  [[r0, 0], [r0 * 1.05, -len * 0.3], [(r0 + r1) / 2 * 1.04, -len * 0.65], [r1, -len]].map(p => new THREE.Vector2(p[0], p[1])), 28,
  open ? Math.PI + open : 0, open ? TAU - open * 2 : TAU));
function buildHero(hi) {
  const H = HEROES[hi] || HEROES[0], L = LOOK[H.gear] || LOOK.cap, mats = [];
  const reg = m => { mats.push(m); return m; };
  const armor = reg(new THREE.MeshPhysicalMaterial({ color: C(H.col), roughness: 0.34, metalness: 0.12, clearcoat: 0.8, clearcoatRoughness: 0.22 }));
  const suit = reg(new THREE.MeshStandardMaterial({ color: C('#23262d'), roughness: 0.62, metalness: 0.15 }));
  const acc = reg(new THREE.MeshPhysicalMaterial({ color: C(H.acc), roughness: 0.4, metalness: 0.2, clearcoat: 0.5 }));
  const skin = reg(new THREE.MeshStandardMaterial({ color: C('#d9a27e'), roughness: 0.6 }));
  const glass = reg(new THREE.MeshPhysicalMaterial({ color: C('#0d1117'), roughness: 0.05, metalness: 0.6, clearcoat: 1 }));
  const boot = reg(new THREE.MeshStandardMaterial({ color: C('#16181c'), roughness: 0.7 }));
  const glow = reg(new THREE.MeshStandardMaterial({ color: C(H.col), emissive: C(H.col), emissiveIntensity: 1.6 }));
  const cloth = reg(new THREE.MeshStandardMaterial({ color: C(H.col), roughness: 0.85, side: THREE.DoubleSide }));
  const dcloth = reg(new THREE.MeshStandardMaterial({ color: C(H.acc), roughness: 0.85, side: THREE.DoubleSide }));
  const g = new THREE.Group(); g.rotation.order = 'YXZ';
  const fx = [];
  const add = (geo, m, p, x, y, z) => { const me = new THREE.Mesh(geo, m); me.position.set(x || 0, y || 0, z || 0); me.castShadow = true; p.add(me); return me; };
  const grp = (p, x, y, z) => { const o = new THREE.Group(); o.position.set(x || 0, y || 0, z || 0); p.add(o); return o; };
  const lr = L.limb;
  const hips = grp(g, 0, 0.97, 0);
  add(ball(0.16), suit, hips, 0, 0.03, 0).scale.set(1.12 * L.w, 0.72, 0.85 * Math.min(1.15, L.w));
  const legs = [];
  for (const s of [-1, 1]) {
    const thigh = grp(hips, 0.1 * s * Math.min(1.2, L.w), -0.02, 0);
    add(capsule(0.45, 0.085 * lr, 0.064 * lr), suit, thigh).rotation.x = Math.PI;
    add(capsule(0.2, 0.09 * lr, 0.075 * lr), armor, thigh, 0, -0.04, -0.005).rotation.x = Math.PI; // thigh guard
    const knee = grp(thigh, 0, -0.45, 0);
    add(capsule(0.43, 0.062 * lr, 0.045 * lr), suit, knee).rotation.x = Math.PI;
    add(ball(0.062 * lr), armor, knee, 0, 0, -0.03).scale.set(1, 1.1, 0.6);
    add(capsule(0.22, 0.066 * lr, 0.05 * lr), armor, knee, 0, -0.18, -0.01).rotation.x = Math.PI; // shin guard
    const foot = grp(knee, 0, -0.45, 0);
    add(rb(0.11 * Math.max(1, lr * 0.9), 0.08, 0.25, 0.48), boot, foot, 0, -0.01, -0.06);
    legs.push({ thigh, knee, foot, s });
  }
  const spine = grp(hips, 0, 0.04, 0);
  const torso = add(torsoGeo(), armor, spine); torso.scale.set(L.w, 1, 0.62 * Math.min(1.2, L.w));
  add(ball(0.16), acc, spine, 0, 0.36, -0.07 * Math.min(1.2, L.w)).scale.set(L.w, 0.72, 0.42);
  { const b = add(ring(0.15, 0.022, 32), suit, spine, 0, 0.07, 0); b.rotation.x = Math.PI / 2; b.scale.set(L.w, 0.66 * Math.min(1.2, L.w), 1); }
  add(capsule(0.08, 0.05), skin, spine, 0, 0.56, 0);
  const head = grp(spine, 0, 0.62, 0);
  const aim = grp(spine, 0, 0.5, 0);
  const gunHold = grp(aim, 0.1, -0.13, -0.2);
  const armLen = 0.33 + (L.sh - 0.19) * 1.2;
  const armR = makeArm(aim, armor, suit, suit, armLen, armLen, 0.05 * lr), armL = makeArm(aim, armor, suit, suit, armLen, armLen, 0.05 * lr);
  let SK = [0.95, 1.08, 1];
  const skull = (m, sx, sy, sz) => { SK = [sx || 0.95, sy || 1.08, sz || 1]; return add(ball(0.14), m || skin, head, 0, 0.03, 0).scale.set(SK[0], SK[1], SK[2]); };
  const visorBand = m => add(keepGeo('visor', () => new THREE.SphereGeometry(0.147, 26, 6, 1.5 * Math.PI - 0.95, 1.9, 1.3, 0.36)), m, head, 0, 0.03, 0).scale.set(SK[0], SK[1], SK[2]);
  const helm = (m, th) => add(keepGeo('helm' + th, () => new THREE.SphereGeometry(0.152, 26, 12, 0, TAU, 0, th)), m, head, 0, 0.035, 0.005).scale.set(0.97, 1.08, 1.02);
  const hoodGeo = () => keepGeo('hood', () => new THREE.SphereGeometry(0.18, 26, 14, 1.5 * Math.PI + 0.85, TAU - 1.7, 0, 1.8));
  const eyes = (m, y, z) => { for (const s of [-1, 1]) add(ball(0.024, 12, 8), m, head, 0.048 * s, y, z).scale.set(1.4, 0.55, 0.6); };
  const visorGlow = () => { const r = add(ring(0.142, 0.006, 40), glow, head, 0, 0.0, 0); r.rotation.x = Math.PI / 2; r.scale.set(SK[0], SK[2], 1); };
  const pad = (m, sc) => { const out = []; for (const s of [-1, 1]) { const p = add(ball(0.1), m, spine, L.sh * s * 1.08, 0.5, 0); p.scale.set(sc[0], sc[1], sc[2]); out.push(p); } return out; };
  const tail = (p, x, y, z, len, r, m, base) => { const t = grp(p, x, y, z); const seg = add(capsule(len, r, r * 0.45), m, t); seg.rotation.x = Math.PI; seg.scale.z = 0.35; t.rotation.x = base; fx.push({ o: t, k: 'tail', base, ph: Math.random() * 6 }); return t; };
  switch (H.gear) {
    case 'scarf': { // Zephyr: sleek wind helmet with a swept fin, a long scarf that streams behind
      skull(armor, 0.97, 1.1, 1.12); visorBand(glass); visorGlow();
      const fin = add(capsule(0.24, 0.035, 0.004), acc, head, 0, 0.15, 0.06); fin.rotation.x = -2.1; fin.scale.x = 0.35;
      for (const s of [-1, 1]) { const f = add(capsule(0.12, 0.02, 0.003), acc, head, 0.12 * s, 0.06, 0.04); f.rotation.set(-2.2, 0, 0.4 * s); f.scale.x = 0.4; }
      { const r = add(ring(0.085, 0.04, 24), acc, spine, 0, 0.56, 0); r.rotation.x = Math.PI / 2; }
      tail(spine, 0.05, 0.56, 0.08, 0.55, 0.05, dcloth, -0.5); tail(spine, -0.04, 0.55, 0.08, 0.42, 0.045, dcloth, -0.35);
      break;
    }
    case 'hood': { // Aegis: hooded guardian in a long open coat, a crystal circling the shoulder
      skull(); eyes(glow, 0.04, -0.13); add(hoodGeo(), cloth, head, 0, 0.04, 0.025).scale.set(1, 1.05, 1.05);
      const coat = add(coatGeo('coatA', 0.19, 0.3, 0.58, 0.55), cloth, hips, 0, 0.06, 0); coat.scale.z = 0.85; fx.push({ o: coat, k: 'skirt' });
      { const r = add(ring(0.13, 0.035, 24), cloth, spine, 0, 0.56, 0.02); r.rotation.x = Math.PI / 2; }
      const cr = add(keepGeo('crystal', () => new THREE.OctahedronGeometry(0.07, 0)), glow, spine, 0.3, 0.75, 0.05); cr.scale.y = 1.8;
      fx.push({ o: cr, k: 'orbit', r: 0.32, y: 0.75 });
      break;
    }
    case 'visor': { // Strix: storm scout with a feather crest, wing fins and a scanning visor
      skull(armor, 0.95, 1.05, 1.08); visorBand(glass); visorGlow();
      for (let i = 0; i < 3; i++) { const f = add(capsule(0.16 - i * 0.03, 0.022, 0.003), acc, head, 0, 0.16 - i * 0.03, 0.03 + i * 0.05); f.rotation.x = -1.9 - i * 0.25; f.scale.x = 0.4; }
      add(capsule(0.2, 0.008), suit, head, 0.1, 0.1, 0.04); add(ball(0.022), glow, head, 0.1, 0.32, 0.04);
      for (const s of [-1, 1]) { const w = grp(spine, 0.1 * s, 0.5, 0.13); for (let i = 0; i < 3; i++) { const f = add(capsule(0.46 - i * 0.09, 0.05, 0.008), i ? armor : acc, w, 0.02 * s * i, 0, 0.01 * i); f.rotation.set(Math.PI - 0.45 - i * 0.18, 0, (0.38 + i * 0.16) * s); f.scale.z = 0.28; } fx.push({ o: w, k: 'wing', s }); }
      break;
    }
    case 'pads': { // Pyra: armoured fire-tamer, flame crest, big glowing pauldrons, fuel tanks
      skull(); helm(armor, 1.35); visorBand(glass);
      for (let i = 0; i < 4; i++) { const c = add(new THREE.ConeGeometry(0.03, 0.12 - i * 0.015, 14), glow, head, 0, 0.2 - i * 0.015, -0.04 + i * 0.06); c.rotation.x = -0.3 - i * 0.2; fx.push({ o: c, k: 'flicker', i }); }
      for (const p of pad(acc, [1.25, 0.8, 1.2])) { const r = add(ring(0.12, 0.012, 28), glow, spine, p.position.x, 0.47, 0); r.rotation.x = Math.PI / 2; }
      for (const s of [-1, 1]) { add(capsule(0.3, 0.07), suit, spine, 0.08 * s, 0.14, 0.17); add(ball(0.05), glow, spine, 0.08 * s, 0.52, 0.17); }
      fx.push({ o: glow, k: 'pulse', base: 1.6 });
      break;
    }
    case 'halo': { // Nyx: faceless shadow in a floor-length robe, hovering, with a turning halo
      add(ball(0.14), suit, head, 0, 0.03, 0).scale.set(0.95, 1.08, 1); eyes(glow, 0.05, -0.13);
      add(hoodGeo(), cloth, head, 0, 0.04, 0.025).scale.set(1.02, 1.08, 1.08);
      const robe = add(coatGeo('robeN', 0.2, 0.34, 0.92, 0), cloth, hips, 0, 0.08, 0); robe.scale.z = 0.85; fx.push({ o: robe, k: 'skirt' });
      { const t = add(ring(0.2, 0.018, 40), glow, head, 0, 0.42, 0.05); t.rotation.x = Math.PI / 2 - 0.25; fx.push({ o: t, k: 'spin' }); }
      tail(spine, 0, 0.5, 0.12, 0.7, 0.13, cloth, -0.1);
      break;
    }
    case 'plates': { // Monolith: stone tank, slab helmet with a slit, huge pauldrons, chest plate
      add(rb(0.3, 0.32, 0.31, 0.4), armor, head, 0, 0.04, 0); add(rb(0.24, 0.035, 0.04, 0.5), glow, head, 0, 0.06, -0.15);
      add(ball(0.24), acc, spine, 0, 0.33, -0.02).scale.set(1.15, 0.95, 0.72);
      pad(acc, [1.55, 1.0, 1.4]);
      for (const s of [-1, 1]) add(rb(0.05, 0.12, 0.05, 0.5), glow, spine, L.sh * s * 1.08, 0.55, -0.1);
      break;
    }
    case 'horns': { // Vex: hunched hex assassin, curling horns, glowing eyes, ragged coat tails
      add(ball(0.14), suit, head, 0, 0.03, 0).scale.set(0.92, 1.1, 1); eyes(glow, 0.05, -0.13);
      add(hoodGeo(), dcloth, head, 0, 0.04, 0.025).scale.set(1, 1.05, 1.05);
      for (const s of [-1, 1]) {
        const h1 = grp(head, 0.085 * s, 0.15, 0.02); h1.rotation.set(-0.35, 0, -0.75 * s);
        add(capsule(0.12, 0.034, 0.026), glow, h1);
        const h2 = grp(h1, 0, 0.12, 0); h2.rotation.set(-0.3, 0, -1.0 * s); add(capsule(0.11, 0.026, 0.016), glow, h2);
        const h3 = grp(h2, 0, 0.11, 0); h3.rotation.set(-0.2, 0, -1.1 * s); add(capsule(0.08, 0.016, 0.003), glow, h3);
      }
      for (const s of [-1, 1]) tail(hips, 0.08 * s, 0.05, 0.13, 0.62, 0.09, dcloth, -0.15);
      break;
    }
    case 'cap': { // Ruse: trickster with a cap and goggles, a gadget pack with a blinking antenna
      skull(); visorBand(glass);
      add(keepGeo('capTop', () => new THREE.SphereGeometry(0.158, 26, 10, 0, TAU, 0, 1.15)), acc, head, 0, 0.05, 0);
      add(keepGeo('brim', () => new THREE.CylinderGeometry(0.12, 0.13, 0.014, 28)), acc, head, 0, 0.09, -0.1).scale.set(0.95, 1, 0.8);
      for (const s of [-1, 1]) { const g2 = add(cylZ(0.035, 0.035, 0.03, 18), glass, head, 0.05 * s, 0.16, -0.1); g2.rotation.x = 0.5; }
      add(rb(0.3, 0.36, 0.15, 0.45), suit, spine, 0, 0.34, 0.19);
      add(capsule(0.3, 0.008), suit, spine, 0.1, 0.5, 0.22);
      const blink = add(ball(0.022), glow, spine, 0.1, 0.81, 0.22); fx.push({ o: blink, k: 'blink' });
      for (const s of [-1, 1]) add(rb(0.07, 0.08, 0.05, 0.4), acc, spine, 0.12 * s, 0.06, -0.12);
      break;
    }
  }
  g.traverse(n => { if (n.isMesh) n.castShadow = true; });
  return { g, hips, spine, legs, head, aim, gunHold, armR, armL, mats, gmats: [], fx, L, SR: new THREE.Vector3(L.sh, 0, 0), SL: new THREE.Vector3(-L.sh, 0, 0),
    hi, w: -1, sk: -1, gun: null, flash: null, ck: false, xr: false, dead: 0, ph: 0, br: Math.random() * 9, air: 0, ly: null, kick: 0 };
}
function setHeroGun(m, w, sk) {
  sk = sk | 0; if (!SKINS[sk]) sk = 0;
  if (m.w === w && m.sk === sk) return;
  if (m.gun) { m.gunHold.remove(m.gun.g); disposeTree(m.gun.g); }
  m.gmats.length = 0;
  const gun = buildGun(WEAPONS[w].model, m.gmats, HEROES[m.hi].acc, sk);
  gun.g.scale.setScalar(1.15); m.gunHold.add(gun.g); m.gun = gun; m.w = w; m.sk = sk; m.flash = makeFlash(gun.muzzle, 1.2);
  if (m.ck || m.xr) { const ck = m.ck, xr = m.xr; m.ck = m.xr = false; setLook(m, ck, xr); }
}
function setLook(m, ck, xr) {
  if (m.ck === ck && m.xr === xr) return;
  m.ck = ck; m.xr = xr;
  for (const mat of m.mats.concat(m.gmats)) {
    const op = mat.userData.op || 1;
    mat.transparent = ck || xr || op < 1; mat.opacity = op * (ck ? 0.06 : xr ? 0.85 : 1);
    mat.depthTest = !xr; mat.depthWrite = !ck && !xr;
    if (xr) { if (!mat.userData.e) mat.userData.e = mat.emissive.clone(); mat.emissive.set('#ff2840'); }
    else if (mat.userData.e) { mat.emissive.copy(mat.userData.e); }
    mat.needsUpdate = true;
  }
  m.g.traverse(n => { if (n.isMesh) n.renderOrder = xr ? 10 : 0; });
}
const _gp = new THREE.Vector3(), _lp = new THREE.Vector3();
const _poleR = new THREE.Vector3(0.8, -1, 0.3), _poleL = new THREE.Vector3(-0.8, -1, 0);
// a gun marker in the aim group's space
function holdPoint(m, o, out) {
  out.copy(o.position);
  let p = o.parent;
  while (p && p !== m.aim) { out.multiply(p.scale).applyQuaternion(p.quaternion).add(p.position); p = p.parent; }
  return out;
}
function poseHero(m, dt, s) {
  // s: {x,y,z,yaw,pitch,c,speed,dead,rl}
  const L = m.L;
  m.g.position.set(s.x, s.y, s.z); m.g.rotation.y = s.yaw;
  const c = clamp(s.c || 0, 0, 1);
  const vy = dt > 0 && m.ly != null ? (s.y - m.ly) / dt : 0; m.ly = s.y;
  m.air = damp(m.air, Math.abs(vy) > 1 ? 1 : 0, 10, dt);
  m.dead = damp(m.dead, s.dead ? 1 : 0, 5, dt);
  const live = 1 - m.dead, spd = clamp(s.speed / 6, 0, 1);
  const amt = spd * (1 - m.air) * live;
  m.ph += dt * s.speed * 1.75 * L.freq; m.br += dt;
  const br = m.br, idle = (1 - amt) * live * (1 - m.air);
  // hips: crouch, stride bounce, per-agent idle and hover
  let hipY = 0.97 - 0.47 * c - L.bob * amt * Math.abs(Math.cos(m.ph)) - 0.25 * m.dead;
  if (L.idle === 'bounce') hipY -= 0.018 * idle * Math.abs(Math.sin(br * 4.2));
  if (L.idle === 'stomp') hipY -= 0.012 * idle * (1 + Math.sin(br * 1.1));
  const hover = (L.hover || 0) * live * (1 + 0.35 * Math.sin(br * 2));
  m.hips.position.y = hipY + hover;
  const reach = clamp((hipY - 0.08) / 0.9, 0.2, 1), bend = Math.acos(reach);
  for (const g of m.legs) {
    const p = m.ph + (g.s > 0 ? Math.PI : 0), sw = Math.sin(p), lift = Math.max(0, Math.cos(p));
    let th = bend + L.stride * amt * sw + 0.55 * m.air + 0.5 * m.dead, kn = -2 * bend - 0.95 * amt * lift * (L.stride / 0.6) - 1.0 * m.air - 0.6 * m.dead, ft = bend + 0.1 * amt * sw + 0.4 * m.air;
    if (L.hover) { th = 0.12 + 0.08 * Math.sin(br * 2 + g.s) + 0.3 * amt * sw; kn = -0.3 - 0.1 * Math.sin(br * 2); ft = 0.5; }
    if (L.idle === 'tap' && g.s > 0) ft += idle * Math.max(0, Math.sin(br * 9)) * 0.3 * (Math.sin(br * 0.7) > 0 ? 1 : 0);
    g.thigh.rotation.x = th; g.knee.rotation.x = kn; g.foot.rotation.x = ft;
    g.thigh.rotation.z = (L.idle === 'stomp' ? 0.09 : 0.03) * g.s;
  }
  // spine: lean, stride twist and roll, idle motion
  let sx = -0.22 * c - L.lean * (0.4 + 0.6 * amt), sy = Math.sin(m.ph) * 0.07 * amt, sz = Math.sin(m.ph) * L.sway * amt;
  let hx = 0, hy = 0, hz = 0;
  switch (L.idle) {
    case 'breathe': sx += Math.sin(br * 1.6) * 0.025 * idle; hx += Math.sin(br * 0.8) * 0.05 * idle; break;
    case 'scan': { const k = Math.sin(br * 0.7); hy = Math.sign(k) * Math.pow(Math.abs(k), 0.4) * 0.55 * idle; hz = Math.sin(br * 1.4) * 0.06 * idle; break; }
    case 'flex': sz += Math.sin(br * 1.3) * 0.06 * idle; sy += Math.sin(br * 0.65) * 0.05 * idle; break;
    case 'float': sx += Math.sin(br * 2) * 0.02; break;
    case 'stomp': sx += Math.sin(br * 1.1) * 0.04 * idle; break;
    case 'sway': sz += Math.sin(br * 1.2) * 0.07 * idle; hz -= Math.sin(br * 1.2) * 0.1 * idle; break;
    case 'bounce': hz = Math.sin(br * 2.1) * 0.06 * idle; break;
    case 'tap': hx += Math.max(0, Math.sin(br * 9)) * 0.03 * idle; hy = Math.sin(br * 0.5) * 0.2 * idle; break;
  }
  m.spine.rotation.set(sx * live, sy, sz);
  m.spine.position.y = 0.04 + Math.sin(br * 1.6) * 0.004 * live;
  // aim: undo the spine so the gun still points where they look; recoil kicks it up
  m.kick = damp(m.kick || 0, 0, 12, dt);
  const pitch = clamp(s.pitch, -1.2, 1.2);
  m.aim.rotation.set(lerp(pitch - m.spine.rotation.x + m.kick * 0.12, -1.1, m.dead), -m.spine.rotation.y, -m.spine.rotation.z);
  m.head.rotation.set(clamp(pitch * 0.55 - m.spine.rotation.x * 0.5 + hx, -0.7, 0.7) * live - 0.3 * m.dead, hy * live, hz * live);
  // reload: roll the gun, left hand pulls the mag
  const rl = live > 0.5 && s.rl > 0 ? s.rl : 0, rc = Math.sin(clamp(rl, 0, 1) * Math.PI);
  m.gunHold.rotation.set(-0.35 * rc, 0, 0.6 * rc);
  m.gunHold.position.set(0.1, -0.13 - 0.05 * rc, -0.2 + 0.05 * m.kick);
  const gun = m.gun;
  if (gun && gun.mag && gun.magP) gun.mag.position.y = gun.magP.y - (rl > 0.15 && rl < 0.7 ? 0.25 * Math.sin((rl - 0.15) / 0.55 * Math.PI) : 0);
  if (gun) {
    holdPoint(m, gun.grip, _gp);
    holdPoint(m, rl > 0.1 && rl < 0.75 && gun.magHand ? gun.magHand : gun.fore, _lp);
    solveArm(m.armR, m.SR, _gp, _poleR); solveArm(m.armL, m.SL, _lp, _poleL);
  }
  // accessories
  for (const f of m.fx) {
    switch (f.k) {
      case 'tail': f.o.rotation.x = f.base - 0.9 * spd * live - 0.5 * m.air + Math.sin(br * (3 + 5 * spd) + f.ph) * (0.06 + 0.12 * spd); f.o.rotation.z = Math.sin(br * 2.3 + f.ph) * 0.08; break;
      case 'skirt': f.o.rotation.x = -0.18 * amt - 0.2 * m.air + Math.sin(br * 1.7) * 0.02; f.o.rotation.z = Math.sin(m.ph) * 0.05 * amt; break;
      case 'orbit': f.o.position.set(Math.cos(br * 1.6) * f.r, f.y + Math.sin(br * 2.4) * 0.05, Math.sin(br * 1.6) * f.r); f.o.rotation.y += dt * 3; break;
      case 'spin': f.o.rotation.z += dt * 1.8; break;
      case 'wing': f.o.rotation.z = (0.08 + 0.5 * m.air + Math.sin(br * (m.air > 0.5 ? 18 : 1.5)) * (0.03 + 0.15 * m.air)) * f.s; f.o.rotation.x = 0.25 * spd; break;
      case 'flicker': f.o.scale.y = 1 + Math.sin(br * 14 + f.i * 1.7) * 0.25; break;
      case 'pulse': f.o.emissiveIntensity = f.base * (0.75 + 0.35 * Math.sin(br * 6)); break;
      case 'blink': f.o.visible = (br % 1.2) < 0.35; break;
    }
  }
  m.g.rotation.x = m.dead * 1.4;
}

/* ================= viewmodel ================= */
let VM = null;
const _vS = { R: new THREE.Vector3(0.3, -0.36, 0.08), L: new THREE.Vector3(-0.24, -0.4, -0.12) };
const _vPole = { R: new THREE.Vector3(1, -1, 0.2), L: new THREE.Vector3(-1, -1.2, 0.2) };
function buildVM() {
  if (VM) { vmScene.remove(VM.root); vmScene.remove(VM.arms); disposeTree(VM.root); disposeTree(VM.arms); if (VM.aw) { vmScene.remove(VM.aw); disposeTree(VM.aw); } }
  const W = curW(), H = HEROES[G.hero];
  const root = new THREE.Group(), mats = [], arms = new THREE.Group();
  const gun = buildGun(W.model, mats, H.acc, skinOf(P.weps[P.slot].w)); root.add(gun.g);
  const sleeve = new THREE.MeshPhysicalMaterial({ color: C(H.col), roughness: 0.34, metalness: 0.12, clearcoat: 0.8, clearcoatRoughness: 0.22 });
  const cuff = new THREE.MeshStandardMaterial({ color: C(H.col).multiplyScalar(0.45), roughness: 0.5, metalness: 0.2 });
  const glove = new THREE.MeshPhysicalMaterial({ color: C('#4a5162'), roughness: 0.5, metalness: 0.1, clearcoat: 0.4, clearcoatRoughness: 0.4 });
  const armR = makeArm(arms, sleeve, cuff, glove, 0.34, 0.33, 0.035), armL = makeArm(arms, sleeve, cuff, glove, 0.45, 0.42, 0.035);
  const pistol = !!W.side;
  // aim down sights: put the sight's mark exactly on the screen centre, eyeD in front of the eye
  root.updateMatrixWorld(true);
  const sp = gun.sight ? gun.sight.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(0, 0.1, -0.3);
  const orb = new THREE.Mesh(AFX.sph, aMat(H.col, 1)); orb.visible = false; arms.add(orb);
  const halo = new THREE.Mesh(AFX.sph, aMat(H.acc, 0.35)); halo.scale.setScalar(1.9); orb.add(halo);
  const awKind = [H.q.k, H.e.k].map(k => AW[k]).find(Boolean), awMats = [];
  const awG = awKind ? buildAbilityWeapon(awKind, H, awMats) : null;
  if (awG) { awG.g.visible = false; if (awKind === 'launcher') awG.g.scale.setScalar(0.7); vmScene.add(awG.g); }
  VM = {
    aw: awG ? awG.g : null, awG, awOff: awKind === 'launcher' ? [0.05, -0.035, 0.03] : [0, 0, 0], awT: -1, awKick: 0, awFired: false,
    root, arms, gun, armR, armL, flash: makeFlash(gun.muzzle, 1), orb,
    mats: mats.concat([sleeve, cuff, glove], awMats), ck: false,
    base: W.melee ? new THREE.Vector3(0.15, -0.14, -0.33) : new THREE.Vector3(pistol ? 0.16 : 0.18, pistol ? -0.17 : -0.19, pistol ? -0.42 : -0.52), swing: -1, swingK: 'slash', swingSide: 1,
    adsP: new THREE.Vector3(-sp.x, -sp.y, -gun.eyeD - sp.z),
    sx: 0, sy: 0, bob: 0, bobA: 0, kick: 0, flashT: 0, slideK: 0, pumpT: 0, insp: -1, cast: -1, castThrow: false, cyl: 0, cylT: 0
  };
  vmScene.add(root); vmScene.add(arms);
}

/* ================= effects ================= */
const FX = { parts: [], pool: [], tracers: [], decals: [], di: 0, anims: [], nums: [] };
const partGeo = new THREE.IcosahedronGeometry(0.62, 0);
const partMats = new Map();
function pmat(c) { if (!partMats.has(c)) partMats.set(c, new THREE.MeshBasicMaterial({ color: C(c), toneMapped: false })); return partMats.get(c); }
function spark(p, n, color, spd, life, size, grav) {
  for (let i = 0; i < n && FX.parts.length < 320; i++) {
    const m = FX.pool.pop() || new THREE.Mesh(partGeo, pmat(color));
    m.material = pmat(color); m.position.set(p[0], p[1], p[2]); scene.add(m);
    const s = spd || 4, d = coneDir([0, 1, 0], Math.PI);
    FX.parts.push({ m, vx: d[0] * s * rnd(0.3, 1), vy: d[1] * s * rnd(0.3, 1) + (grav === 0 ? 0 : 1), vz: d[2] * s * rnd(0.3, 1), life: (life || 0.35) * rnd(0.6, 1.2), max: life || 0.35, size: size || 0.04, grav: grav == null ? 9 : grav });
  }
}
const trGeo = new THREE.BoxGeometry(1, 1, 1); trGeo.translate(0, 0, 0.5);
function tracer(a, b, col) {
  let t = FX.tracers.find(o => !o.on);
  if (!t) { if (FX.tracers.length > 30) return; const m = new THREE.Mesh(trGeo, new THREE.MeshBasicMaterial({ color: C('#fff0c0'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); scene.add(m); t = { m, on: false }; FX.tracers.push(t); }
  const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); if (len < 0.5) return;
  t.on = true; t.a = a; t.d = [(b[0] - a[0]) / len, (b[1] - a[1]) / len, (b[2] - a[2]) / len]; t.len = len; t.t = 0;
  t.m.material.color.copy(C(col || '#fff0c0')); t.m.visible = true;
}
const decGeo = new THREE.CircleGeometry(0.055, 10);
const decMat = new THREE.MeshBasicMaterial({ color: C('#2a2018'), transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
function decal(p, n) {
  let m = FX.decals[FX.di % 64];
  if (!m) { m = new THREE.Mesh(decGeo, decMat); scene.add(m); FX.decals.push(m); }
  FX.di++;
  m.position.set(p[0] + n[0] * 0.01, p[1] + n[1] * 0.01, p[2] + n[2] * 0.01);
  m.lookAt(p[0] + n[0], p[1] + n[1], p[2] + n[2]); m.rotation.z = Math.random() * TAU;
}
function anim(dur, fn, done) { FX.anims.push({ t: 0, dur, fn, done }); }
function fxLight(p, intensity, color, dur) {
  lFx.position.set(p[0], p[1] + 0.5, p[2]); lFx.color.copy(C(color || '#fff1d0')); lFx.intensity = intensity; FX.fxDur = dur || 0.25; FX.fxI = intensity;
}
/* ---------- ability effects ---------- */
const AFX = { ring: new THREE.RingGeometry(0.9, 1, 64), sph: new THREE.SphereGeometry(1, 24, 16), cyl: new THREE.CylinderGeometry(1, 1, 1, 40, 1, true), seg: new THREE.CylinderGeometry(1, 1, 1, 5, 1, true).translate(0, 0.5, 0), oct: new THREE.OctahedronGeometry(1, 0) };
for (const k in AFX) AFX[k].userData.keep = true;
const easeO = k => 1 - Math.pow(1 - clamp(k, 0, 1), 3);
function aMat(col, op) { return new THREE.MeshBasicMaterial({ color: C(col), transparent: true, opacity: op == null ? 1 : op, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }); }
function aMesh(geo, col, p, op) { const m = new THREE.Mesh(geo, aMat(col, op)); m.position.set(p[0], p[1], p[2]); scene.add(m); return m; }
function aKill(m) { scene.remove(m); m.material.dispose(); }
// an expanding ring, flat on the ground unless a facing direction is given
function ringFx(p, col, r, dur, o) {
  o = o || {}; const m = aMesh(AFX.ring, col, p, 1), r0 = o.r0 || 0.2, op = o.op || 1;
  if (o.face) m.lookAt(p[0] + o.face[0], p[1] + o.face[1], p[2] + o.face[2]); else m.rotation.x = -Math.PI / 2;
  anim(dur, k => { const sc = r0 + (r - r0) * easeO(k); m.scale.set(sc, sc, sc); m.material.opacity = op * (1 - k); if (o.rise) m.position.y = p[1] + o.rise * easeO(k); }, () => aKill(m));
}
function pillarFx(p, col, r, h, dur, op) {
  op = op || 0.6; const m = aMesh(AFX.cyl, col, p, op);
  anim(dur, k => { const e = easeO(k * 2.2), w = r * (1 - 0.5 * k); m.scale.set(w, Math.max(0.01, h * e), w); m.position.y = p[1] + h * e / 2; m.material.opacity = op * (1 - k) * (1 - k); }, () => aKill(m));
}
function orbFx(p, col, r, dur, op) {
  op = op || 0.9; const m = aMesh(AFX.sph, col, p, op);
  anim(dur, k => { m.scale.setScalar(0.1 + r * easeO(k)); m.material.opacity = op * (1 - k); }, () => aKill(m));
}
// motes spiralling upward around a point
function swirlFx(p, col, n, r, h, dur) {
  const ms = [];
  for (let i = 0; i < n; i++) { const m = aMesh(AFX.oct, col, p, 1); m.userData.a = i / n * TAU; m.userData.d = Math.random() * 0.3; ms.push(m); }
  anim(dur, k => {
    for (const m of ms) {
      const u = clamp((k - m.userData.d) / (1 - m.userData.d), 0, 1), a = m.userData.a + u * 6, rr = r * (1 - 0.45 * u);
      m.position.set(p[0] + Math.cos(a) * rr, p[1] + 0.1 + h * easeO(u), p[2] + Math.sin(a) * rr);
      m.scale.setScalar(u <= 0 ? 0.001 : 0.055 * (1 - u) + 0.008); m.rotation.y = a * 2; m.material.opacity = 1 - u;
    }
  }, () => ms.forEach(aKill));
}
const _sq = new THREE.Vector3(), _upV = new THREE.Vector3(0, 1, 0);
function segMesh(a, b, col, w) {
  const m = aMesh(AFX.seg, col, a, 1); _sq.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const L = Math.max(0.01, _sq.length()); m.scale.set(w, L, w); m.quaternion.setFromUnitVectors(_upV, _sq.normalize()); return m;
}
// jagged lightning forks out of a point
function arcFx(p, col, r, n, dur) {
  const ms = [];
  for (let i = 0; i < n; i++) {
    let a = [p[0], p[1], p[2]]; const d = coneDir([0, 1, 0], Math.PI * 0.75);
    for (let j = 0; j < 4; j++) {
      const b = [a[0] + (d[0] + rnd(-0.7, 0.7)) * r / 4, a[1] + (d[1] * 0.4 + rnd(-0.5, 0.5)) * r / 4, a[2] + (d[2] + rnd(-0.7, 0.7)) * r / 4];
      ms.push(segMesh(a, b, col, 0.02 - j * 0.004)); a = b;
    }
  }
  anim(dur, k => { for (const m of ms) { m.visible = Math.random() > 0.3; m.material.opacity = 1 - k; } }, () => ms.forEach(aKill));
}
let flareMat = null;
function flareFx(p, col, size, dur) {
  if (!flareMat) flareMat = new THREE.SpriteMaterial({ map: TX.flash, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const sp = new THREE.Sprite(flareMat.clone()); sp.material.color.copy(C(col)); sp.position.set(p[0], p[1], p[2]); scene.add(sp);
  anim(dur, k => { sp.scale.setScalar(0.4 + size * easeO(k)); sp.material.opacity = 1 - k; sp.material.rotation = k * 1.2; }, () => { scene.remove(sp); sp.material.dispose(); });
}
// coloured screen-edge glow when you cast
function screenFx(col, dur, str) {
  const el = $('cast'); if (!el) return; el.style.setProperty('--cc', col);
  anim(dur, k => { el.style.opacity = String((str || 0.8) * (1 - k) * (1 - k)); }, () => { el.style.opacity = '0'; });
}
const FXK = ['updraft', 'dash', 'mend', 'blink', 'bulwark', 'cloak'];
// world effects for self-buff abilities; they are sent to the opponent too
function abilityFx(kind, p, hi, q, self) {
  const H = HEROES[hi] || HEROES[0], c = H.col, a = H.acc, f = [p[0], p[1] + 0.05, p[2]];
  switch (kind) {
    case 'updraft':
      ringFx(f, a, 2.8, 0.6); ringFx(f, '#ffffff', 1.4, 0.5, { rise: 1.4, op: 0.8 }); ringFx(f, c, 2, 0.7, { rise: 2.6, op: 0.6 });
      swirlFx(p, a, 20, 0.85, 3.4, 0.9); if (!self) pillarFx(p, a, 0.55, 4, 0.6, 0.35); break;
    case 'dash':
      if (q) ringFx([p[0], p[1] + 0.95, p[2]], c, 1.3, 0.35, { face: [q[0], 0, q[1]], op: 0.9 });
      spark([p[0], p[1] + 0.9, p[2]], 16, c, 4, 0.35, 0.05, 0); break;
    case 'mend':
      swirlFx(p, '#2fd4a8', 24, 0.75, 2.2, 1.5); ringFx(f, '#2fd4a8', 1.7, 0.8); ringFx(f, '#bfffe9', 1.2, 0.9, { rise: 1.8, op: 0.6 });
      if (!self) pillarFx(p, '#2fd4a8', 0.6, 2.4, 1.0, 0.25); break;
    case 'blink':
      if (!self) orbFx([p[0], p[1] + 1, p[2]], '#8ea6ff', 1.1, 0.4, 0.7);
      ringFx(f, '#8ea6ff', 2, 0.5); spark([p[0], p[1] + 1, p[2]], 24, '#b8a6ff', 4, 0.5, 0.06, 0);
      if (q) {
        if (!self) orbFx([q[0], q[1] + 1, q[2]], '#d0c4ff', 0.9, 0.35, 0.6);
        ringFx([q[0], q[1] + 0.05, q[2]], '#b8a6ff', 2.2, 0.55); swirlFx(q, '#8ea6ff', 12, 0.6, 2, 0.6);
        for (let i = 1; i < 10; i++) { const t = i / 10; spark([lerp(p[0], q[0], t), lerp(p[1], q[1], t) + 1, lerp(p[2], q[2], t)], 2, '#8ea6ff', 0.6, 0.5, 0.05, 0); }
      }
      break;
    case 'bulwark':
      ringFx(f, '#ffb347', 2.4, 0.6); swirlFx(p, '#ffd08a', 16, 0.9, 1.9, 1.0);
      if (!self) orbFx([p[0], p[1] + 1, p[2]], '#ffcf7a', 1.2, 0.45, 0.35); break;
    case 'cloak':
      if (!self) orbFx([p[0], p[1] + 1, p[2]], '#b06bff', 1.0, 0.5, 0.5);
      ringFx(f, '#9a6bff', 1.8, 0.6); spark([p[0], p[1] + 1, p[2]], 22, '#7a4dff', 2.5, 0.6, 0.05, -1); break;
  }
}
function selfFx(kind, q) { const e = [12, FXK.indexOf(kind), r2(P.x), r2(P.y), r2(P.z)]; if (q) e.push(r2(q[0]), r2(q[1]), r2(q[2])); emitUtil(e); }
function dmgNumber(p, v, head) {
  const el = document.createElement('div'); el.className = 'dn' + (head ? ' h' : ''); el.textContent = String(v);
  $('nums').appendChild(el); FX.nums.push({ el, p: [p[0] + rnd(-0.2, 0.2), p[1], p[2] + rnd(-0.2, 0.2)], t: 0 });
}
const v3 = new THREE.Vector3();
function updateFX(dt) {
  for (let i = FX.parts.length - 1; i >= 0; i--) {
    const p = FX.parts[i]; p.life -= dt;
    if (p.life <= 0) { scene.remove(p.m); FX.pool.push(p.m); FX.parts.splice(i, 1); continue; }
    p.vy -= p.grav * dt; p.m.position.x += p.vx * dt; p.m.position.y += p.vy * dt; p.m.position.z += p.vz * dt;
    if (p.m.position.y < 0.02) { p.m.position.y = 0.02; p.vy *= -0.3; p.vx *= 0.6; p.vz *= 0.6; }
    p.m.scale.setScalar(p.size * Math.min(1, p.life / p.max * 1.6));
  }
  for (const t of FX.tracers) {
    if (!t.on) continue;
    t.t += dt; const head = t.t * 330, L = Math.min(3.5, t.len), tail = Math.max(0, head - L);
    if (tail >= t.len) { t.on = false; t.m.visible = false; continue; }
    const h = Math.min(head, t.len);
    t.m.position.set(t.a[0] + t.d[0] * tail, t.a[1] + t.d[1] * tail, t.a[2] + t.d[2] * tail);
    t.m.lookAt(t.a[0] + t.d[0] * (h + 1), t.a[1] + t.d[1] * (h + 1), t.a[2] + t.d[2] * (h + 1));
    t.m.scale.set(0.014, 0.014, Math.max(0.01, h - tail)); t.m.material.opacity = 0.9;
  }
  for (let i = FX.anims.length - 1; i >= 0; i--) {
    const a = FX.anims[i]; a.t += dt; const k = Math.min(1, a.t / a.dur); a.fn(k, dt);
    if (k >= 1) { if (a.done) a.done(); FX.anims.splice(i, 1); }
  }
  if (lFx.intensity > 0) { lFx.intensity = Math.max(0, lFx.intensity - FX.fxI * dt / FX.fxDur); }
  if (lMuzzle.intensity > 0) lMuzzle.intensity = Math.max(0, lMuzzle.intensity - dt * 60);
  for (let i = FX.nums.length - 1; i >= 0; i--) {
    const n = FX.nums[i]; n.t += dt;
    if (n.t > 0.9) { n.el.remove(); FX.nums.splice(i, 1); continue; }
    v3.set(n.p[0], n.p[1] + n.t * 0.8, n.p[2]).project(camera);
    if (v3.z > 1) { n.el.style.opacity = 0; continue; }
    n.el.style.left = ((v3.x + 1) / 2 * innerWidth) + 'px'; n.el.style.top = ((1 - v3.y) / 2 * innerHeight) + 'px';
    n.el.style.opacity = String(Math.min(1, (0.9 - n.t) * 4));
  }
}

/* ================= game state ================= */
const G = {
  phase: 'menu', mode: null, net: null, bot: null, sid: Math.random().toString(36).slice(2, 10), code: null,
  name: SET.name, hero: SET.hero, mi: 0, myD: 0, lastR: 0, phaseT: 0, liveT: 0, prevMyD: 0, prevOppD: 0,
  opp: null, oppSid: null, oppLast: 0, buf: [], delay: 110, seen: { sh: 0, hit: 0, u: 0, trig: 0 }, lastOppD: 0,
  oppPos: null, oppC: 0, oppYaw: 0, oppVis: false, revealT: 0,
  out: { sh: [], hit: [], u: [], trig: [] }, ids: 0, sendT: 0, hb: 0,
  lmb: false, rmb: false, semiLock: false, locked: false, fallback: false, paused: false, leaving: false, buyOpen: false,
  time: 0, lastT: 0, mdx: 0, mdy: 0, rematchReq: false,
  stats: { shots: 0, hits: 0, heads: 0, dmg: 0, kills: 0 },
  utils: [], zones: [], mines: [], decoys: [], walls: []
};
const P = {
  x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ground: true, r: CFG.rad, h: CFG.hStand, yaw: 0, pitch: 0,
  crouch: 0, crouching: false, hp: 100, ar: 50, dead: false,
  weps: [{ w: 0, ammo: 12 }, { w: 2, ammo: 25 }, { w: 11, ammo: 1 }], slot: 1, fireT: 0, reloadT: 0, switchT: 0, boltT: 0,
  spray: 0, recP: 0, recY: 0, lastShot: -9, ads: false, adsK: 0,
  viewY: 0, jumpBuf: 0, coyote: 0, padT: 0, meleePend: null, slowT: 0, blindT: 0, blindD: 1, healT: 0, dashT: 0, dashDir: [0, 0], cloakT: 0,
  ab: { q: 0, e: 0 }, cd: { q: 0, e: 0 }, kw: null, stepAcc: 0, landK: 0, hurtT: 0, deadT: 0
};
const curW = () => WEAPONS[P.weps[P.slot].w];
const eyeH = () => lerp(CFG.eyeStand, CFG.eyeCrouch, P.crouch);
const eyePos = () => [P.x, P.y + eyeH(), P.z];
const aimYaw = () => P.yaw + P.recY;
const aimPitch = () => clamp(P.pitch + P.recP, -1.55, 1.55);
const aimDir = () => dirFrom(aimYaw(), aimPitch());
const oppPresent = () => !!(G.net && G.opp && G.net.present() && performance.now() - G.oppLast < 8000);
const sameMatch = () => oppPresent() && G.opp.mi === G.mi;
const oppName = () => (G.opp && typeof G.opp.n === 'string' ? G.opp.n.slice(0, 16) : 'Opponent');
const canShoot = () => G.phase === 'live' || G.phase === 'wait';

const meV = {
  isMe: true,
  alive: () => !P.dead && G.phase === 'live',
  pos: () => [P.x, P.y, P.z],
  eye: () => eyePos(),
  dir: () => aimDir(),
  damage: (d, src) => meDamage(d, src, 0, null),
  slow: t => { P.slowT = Math.max(P.slowT, t); },
  blind: t => { if (t > P.blindT) { P.blindT = t; P.blindD = t; } }
};
const enemiesOf = owner => owner === 'opp' ? [meV] : (G.bot ? [G.bot.victim] : []);
const everyone = () => G.bot ? [meV, G.bot.victim] : [meV];

/* ================= HUD helpers ================= */
const hud = {};
['hud', 'scMe', 'scOpp', 'nmMe', 'nmOpp', 'rlabel', 'rtime', 'feed', 'status', 'xh', 'hm', 'dd', 'banner', 'bt', 'bs', 'toast', 'hp', 'ar', 'hpb', 'arb', 'vname', 'vimg', 'abil', 'wn', 'mag', 'rl', 'buy', 'buyList', 'scope', 'flash', 'hurt', 'tint', 'storm', 'deadv', 'mini', 'obj', 'act', 'actL', 'actB', 'hint'].forEach(k => { hud[k] = $(k); });
const setT = (el, v) => { if (el._v !== v) { el._v = v; el.textContent = v; } };
const setO = (el, v) => { v = Math.round(v * 100) / 100; if (el._o !== v) { el._o = v; el.style.opacity = v; } };
let bannerT = 0, toastT = 0, hmT = 0, ddT = 0;
function banner(t, s, dur) { hud.bt.textContent = t; hud.bs.textContent = s || ''; bannerT = dur || 1.8; }
function toast(t, dur) { hud.toast.textContent = t; toastT = dur || 2.2; }
function feed(killer, src, victim, head, mine) {
  const el = document.createElement('div'); el.className = 'kf' + (mine ? ' mine' : '');
  const a = document.createElement('span'); a.textContent = killer;
  const i = document.createElement('i'); i.textContent = (src || '') + (head ? ' · head' : '');
  const b = document.createElement('span'); b.textContent = victim;
  el.append(a, i, b); hud.feed.prepend(el);
  while (hud.feed.children.length > 4) hud.feed.lastChild.remove();
  setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 500); }, 5000);
}
function hitmarker(head) { hud.hm.className = head ? 'head' : ''; hmT = 0.22; }
function dmgDir(fx, fz) {
  const ang = Math.atan2(-(fx - P.x), -(fz - P.z));
  hud.dd.style.transform = 'rotate(' + (-wrapA(ang - P.yaw)) + 'rad)'; ddT = 1.1;
}

/* ================= networking glue ================= */
function pushOut(key, arr) {
  const e = [++G.ids].concat(arr); G.out[key].push(e);
  const lim = { sh: 4, hit: 10, u: 6, trig: 4, bm: 4 }[key];
  while (G.out[key].length > lim) G.out[key].shift();
  return e;
}
function buildState() {
  return {
    sid: G.sid, hc: G.creator ? 1 : 0, n: G.name, h: G.hero, mi: G.mi, d: G.myD, dc: G.myDc, hb: ++G.hb, mp: MAP_I,
    p: [r2(P.x), r2(P.y), r2(P.z)], r: [r3(wrapA(aimYaw())), r3(aimPitch())], c: r2(P.crouch), w: P.weps[P.slot].w, sk: skinOf(P.weps[P.slot].w),
    rl: P.reloadT > 0 ? r2(1 - P.reloadT / curW().reload) : 0,
    hp: Math.max(0, Math.ceil(P.hp)), ar: Math.ceil(P.ar), dead: P.dead ? 1 : 0, ck: P.cloakT > 0 ? 1 : 0,
    sh: G.out.sh.slice(), hit: G.out.hit.slice(), u: G.out.u.slice(), trig: G.out.trig.slice(), bm: G.out.bm.slice(), ac: ACT.k ? [ACT.k, r2(ACT.p)] : 0, kw: P.kw
  };
}
function sendState(dt) {
  if (!G.net) return;
  G.sendT -= dt;
  if (!G.bot && G.sendT > 0) return;
  G.sendT = 1 / 30; G.sentAt = performance.now();
  G.net.send(buildState());
}
// browsers pause the game loop in hidden tabs; keep telling the opponent we are here meanwhile
setInterval(() => { if (G.net && !G.bot && G.mode === 'duel' && !(performance.now() - (G.sentAt || 0) < 900)) { G.sentAt = performance.now(); try { G.net.send(buildState()); } catch (e) { /* ignore */ } } }, 1000);
function onNetState(s) {
  if (!s || typeof s !== 'object' || typeof s.sid !== 'string') return;
  const now = performance.now();
  if (s.sid !== G.oppSid) newOpponent(s);
  G.opp = s; G.oppLast = now;
  if (!G.bot && G.net && G.net.side() === 1 && Number.isInteger(s.mp) && MAPS[s.mp] && s.mp !== MAP_I && (G.phase === 'wait' || G.phase === 'buy')) {
    loadMap(s.mp); clearWorldFx(); resetPlayer(SPAWNS[1]); toast('Map: ' + MAPS[s.mp].name, 2.4);
  }
  if (Array.isArray(s.p) && s.p.length === 3 && s.p.every(fin) && Array.isArray(s.r) && fin(s.r[0]) && fin(s.r[1])) {
    G.buf.push({ t: now, x: s.p[0], y: s.p[1], z: s.p[2], yaw: s.r[0], pitch: s.r[1], c: clamp(+s.c || 0, 0, 1) });
    if (G.buf.length > 40) G.buf.shift();
  }
  processList(s.sh, 'sh', onOppShot);
  processList(s.hit, 'hit', onOppHit);
  processList(s.u, 'u', e => spawnUtil('opp', e));
  processList(s.trig, 'trig', onOppTrig);
  processList(s.bm, 'bm', onOppBomb);
  const d = fin(s.dc) ? s.dc : 0;
  if (s.mi === G.mi && d > G.lastOppD) {
    const kw = Array.isArray(s.kw) ? s.kw : ['', 0];
    const src = typeof kw[0] === 'string' ? kw[0] : '';
    feed(src === 'Salt storm' ? 'Storm' : G.name, src, oppName(), kw[1], true);
    if (src !== 'Salt storm') { G.stats.kills++; AU.kill(); }
  }
  G.lastOppD = d;
}
function processList(arr, key, fn) {
  if (!Array.isArray(arr)) return;
  let mx = G.seen[key];
  for (const e of arr) {
    if (!Array.isArray(e) || !fin(e[0]) || e[0] <= G.seen[key]) continue;
    try { fn(e); } catch (err) { console.warn('bad event', err); }
    if (e[0] > mx) mx = e[0];
  }
  G.seen[key] = mx;
}
function newOpponent(s) {
  const first = G.oppSid === null;
  G.oppSid = s.sid; G.buf.length = 0;
  G.seen = { sh: maxId(s.sh), hit: maxId(s.hit), u: maxId(s.u), trig: maxId(s.trig), bm: maxId(s.bm) };
  G.lastOppD = fin(s.dc) ? s.dc : 0;
  G.mi = 0; G.myD = 0; G.myDc = 0; G.lastR = 0; G.rematchReq = false;
  G.stats = { shots: 0, hits: 0, heads: 0, dmg: 0, kills: 0 };
  if (G.phase !== 'menu') { $('over').hidden = true; enterWait(); }
  toast((typeof s.n === 'string' ? s.n.slice(0, 16) : 'Opponent') + (first ? ' joined the duel' : ' reconnected'), 2.6);
  AU.ping(880);
}
function onOppShot(e) {
  const end = [e[1], e[2], e[3]], w = WEAPONS[e[4]] ? e[4] : 2;
  if (!end.every(fin)) return;
  let start = G.oppPos ? [G.oppPos[0], G.oppPos[1] + 1.4, G.oppPos[2]] : end;
  if (OM && OM.gun && OM.g.visible) { OM.gun.muzzle.getWorldPosition(v3); start = [v3.x, v3.y, v3.z]; OM.kick = 1; if (OM.flash) { OM.flash.visible = true; OM.flashT = 0.05; OM.flash.rotation.z = Math.random() * TAU; } }
  tracer(start, end, '#ffd9a0');
  spark(end, 3, '#e9d8b8', 3, 0.25, 0.035);
  AU.gun(w, start);
}
function onOppHit(e) {
  const dmg = clamp(+e[1] || 0, 0, 400), w = WEAPONS[e[3]];
  meDamage(dmg, w ? w.name : 'Gun', e[2] ? 1 : 0, fin(e[4]) && fin(e[5]) ? [e[4], e[5]] : null);
}
function onOppBomb(e) {
  if (G.phase !== 'live') return;
  if (e[1] === 1 && [e[2], e[3], e[4]].every(fin) && SITES[e[5]]) plantBomb([e[2], e[3], e[4]], e[5], false);
  else if (e[1] === 2) defuseBomb(false);
}
function onOppTrig(e) {
  const id = e[1], i = G.mines.findIndex(m => m.owner === 'me' && m.id === id);
  if (i >= 0) { removeMine(i); G.revealT = 2.5; toast('Tripwire caught them', 1.8); AU.ping(1400); }
}

/* ================= damage, death ================= */
function meDamage(d, src, head, from) {
  if (G.phase !== 'live' || P.dead || !(d > 0)) return;
  applyDmg(P, d); P.hurtT = 0.4; AU.hurt();
  if (from) dmgDir(from[0], from[1]);
  if (P.hp <= 0) { P.hp = 0; die(src, head); }
}
function die(src, head) {
  P.dead = true; G.myDc++; P.kw = [String(src).slice(0, 24), head ? 1 : 0]; P.cloakT = 0; P.deadT = 0; ACT.k = 0; ACT.p = 0; P.awPend = null;
  // a dead attacker can still win if the bomb is down
  if (myRole() === 'def' || !BOMB.planted) loseRound();
  G.lmb = false; P.ads = false; P.healT = 0;
  feed(src === 'Salt storm' ? 'Storm' : oppName(), src, G.name, head, false);
}

/* ================= round flow ================= */
function clearWorldFx() {
  for (const u of G.utils) scene.remove(u.mesh);
  for (const z of G.zones) for (const m of z.meshes) { scene.remove(m); if (m.geometry) m.geometry.dispose(); }
  for (const m of G.mines) scene.remove(m.mesh);
  for (const d of G.decoys) { scene.remove(d.model.g); disposeTree(d.model.g); }
  for (const w of G.walls) scene.remove(w.mesh);
  G.utils = []; G.zones = []; G.mines = []; G.decoys = []; G.walls = [];
  WORLD.dyn = []; WORLD.smokes = []; rebuildSolids(); lFire.intensity = 0;
}
function resetPlayer(sp, keepPos) {
  const H = HEROES[G.hero];
  if (!keepPos) { P.x = sp.x; P.z = sp.z; P.y = 0; P.yaw = sp.yaw; P.pitch = 0; }
  P.vx = P.vy = P.vz = 0; P.ground = true; P.viewY = P.y;
  P.hp = CFG.hp; P.ar = CFG.armor; P.dead = false; P.kw = null; P.crouch = 0; P.crouching = false; P.h = CFG.hStand;
  P.weps[0] = { w: SET.side, ammo: WEAPONS[SET.side].mag }; P.weps[1] = { w: SET.prim, ammo: WEAPONS[SET.prim].mag }; P.weps[2] = { w: KNIFE, ammo: 1 };
  P.mantle = null; P.padT = 0; P.meleePend = null;
  P.fireT = P.reloadT = P.switchT = P.boltT = 0; P.spray = P.recP = P.recY = 0;
  P.slowT = P.blindT = P.healT = P.dashT = P.cloakT = P.hurtT = 0;
  P.ab.q = H.q.c; P.ab.e = H.e.c; P.cd.q = 0; P.cd.e = 0;
  if (P.slot !== 1) { P.slot = 1; }
  buildVM();
}
function startRound() {
  const side = mySide();
  G.lastR = G.myD + (G.opp ? G.opp.d | 0 : 0);
  G.atk = G.lastR < CFG.half ? 0 : 1; assignSpawns(G.atk); resetBomb(); G.lost = false;
  clearWorldFx();
  resetPlayer(SPAWNS[side]);
  P.z += (G.myD + (G.opp ? G.opp.d | 0 : 0)) % 2 ? 1.5 : -1.5;
  WORLD.barrier = true; rebuildSolids(); barrierMeshes.forEach(m => { m.visible = true; });
  G.phase = 'buy'; G.phaseT = CFG.buyTime; G.liveT = 0; G.revealT = 0;
  G.lastR = G.myD + (G.opp ? G.opp.d | 0 : 0); G.rematchReq = false;
  G.prevMyD = G.myD; G.prevOppD = G.opp ? G.opp.d | 0 : 0;
  closeBuy();
  banner('Round ' + (G.lastR + 1) + (G.lastR === CFG.half ? ' · switching sides' : ''), (myRole() === 'atk' ? 'You attack: plant the bomb at A or B' : 'You defend: stop the bomb plant') + ' · ' + kn('shop') + ' to shop', 2.8);
  AU.beep(660, 0.15);
  if (G.bot) G.bot.onRound(1 - side);
}
function enterWait() {
  resetBomb(); G.lost = false;
  G.phase = 'wait'; WORLD.barrier = false; rebuildSolids(); barrierMeshes.forEach(m => { m.visible = false; });
  if (P.dead) resetPlayer(SPAWNS[G.net ? G.net.side() : 0]);
  else { P.hp = CFG.hp; P.ar = CFG.armor; }
  closeBuy();
}
function enterEnd() {
  const myD = G.myD, oppD = G.opp ? G.opp.d | 0 : 0;
  const won = oppD > G.prevOppD, lost = myD > G.prevMyD;
  G.phase = 'end'; G.phaseT = CFG.endTime; closeBuy(); G.lmb = false; ACT.k = 0; ACT.p = 0;
  const why = BOMB.defused ? 'Bomb defused' : BOMB.exploded ? 'Bomb detonated' : !BOMB.planted && G.liveT >= CFG.roundTime - 0.3 ? 'Time ran out' : 'Elimination';
  banner(won && lost ? 'Traded' : won ? 'Round won' : 'Round lost', why + ' · ' + oppD + ' – ' + myD, 2.6);
  if (won && !lost) AU.win(); else if (lost && !won) AU.lose();
}
function enterOver(win) {
  G.phase = 'over'; closeBuy();
  const me = G.opp ? G.opp.d | 0 : 0, them = G.myD;
  $('ovT').textContent = win ? 'Victory' : 'Defeat';
  $('ovS').textContent = G.name + ' ' + me + ' – ' + them + ' ' + oppName();
  const s = G.stats, acc = s.shots ? Math.round(s.hits / s.shots * 100) : 0, hs = s.hits ? Math.round(s.heads / s.hits * 100) : 0;
  const st = $('ovStats'); st.textContent = '';
  [[s.kills, 'kills'], [acc + '%', 'accuracy'], [hs + '%', 'headshots'], [Math.round(s.dmg), 'damage'], [s.shots, 'shots'], [HEROES[G.hero].name, 'agent']].forEach(([v, l]) => {
    const d = document.createElement('div'), b = document.createElement('b'), sp = document.createElement('span');
    b.textContent = String(v); sp.textContent = l; d.append(b, sp); st.appendChild(d);
  });
  $('rematch').textContent = 'Rematch'; $('ovNote').textContent = '';
  $('over').hidden = false; G.leaving = true;
  if (document.pointerLockElement) document.exitPointerLock();
  if (win) AU.win(); else AU.lose();
}
function updatePhase(dt) {
  G.phaseT -= dt;
  if (!oppPresent()) {
    if (G.phase !== 'wait' && G.phase !== 'over') { toast(oppName() + ' left the duel', 3); enterWait(); }
    return;
  }
  if (!sameMatch()) {
    if (G.phase === 'over') {
      if (G.opp.mi > G.mi) { $('rematch').textContent = 'Accept rematch'; $('ovNote').textContent = oppName() + ' wants a rematch.'; }
    } else if (G.phase !== 'wait') enterWait();
    else if (!G.rematchReq) { G.mi = G.opp.mi; G.myD = 0; G.myDc = 0; }
    return;
  }
  const R = G.myD + (G.opp.d | 0);
  if (G.phase === 'wait') { startRound(); return; }
  if (G.phase === 'over') return;
  if (R !== G.lastR) { G.lastR = R; enterEnd(); return; }
  if (G.phase === 'buy') {
    const s = Math.ceil(G.phaseT);
    if (s !== G.lastBeep && s <= 3 && s > 0) { G.lastBeep = s; AU.beep(520, 0.08); }
    if (G.phaseT <= 0) {
      G.phase = 'live'; G.liveT = 0; WORLD.barrier = false; rebuildSolids(); barrierMeshes.forEach(m => { m.visible = false; });
      closeBuy(false); banner('Fight', '', 0.9); AU.beep(990, 0.25);
    }
  } else if (G.phase === 'live') {
    G.liveT += dt;
  } else if (G.phase === 'end' && G.phaseT <= 0) {
    const me = G.opp.d | 0, them = G.myD;
    if (me >= CFG.win || them >= CFG.win) enterOver(me > them); else startRound();
  }
}

/* ================= the bomb ================= */
const BOMB = { planted: false, site: -1, pos: null, t: 0, defused: false, exploded: false, mesh: null, beepT: 0, flash: 0 };
const ACT = { k: 0, p: 0, tick: 0 }; // what I am doing: 1 planting, 2 defusing
const mySide = () => G.net ? G.net.side() : 0;
const myRole = () => (G.atk || 0) === mySide() ? 'atk' : 'def';
function loseRound() { if (G.lost) return; G.lost = true; G.myD++; }
function resetBomb() {
  if (BOMB.mesh) { scene.remove(BOMB.mesh); disposeTree(BOMB.mesh); }
  Object.assign(BOMB, { planted: false, site: -1, pos: null, t: 0, defused: false, exploded: false, mesh: null, beepT: 0, flash: 0 });
  ACT.k = 0; ACT.p = 0;
}
function buildBombMesh() {
  const g = new THREE.Group();
  const shell = new THREE.MeshStandardMaterial({ color: C('#2a2d35'), roughness: 0.35, metalness: 0.7 });
  const glow = new THREE.MeshStandardMaterial({ color: C('#ff3b4e'), emissive: C('#ff3b4e'), emissiveIntensity: 1.2, roughness: 0.3 });
  const add = (geo, m, x, y, z) => { const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); me.castShadow = true; g.add(me); return me; };
  add(new THREE.CylinderGeometry(0.17, 0.22, 0.34, 24), shell, 0, 0.17, 0);
  add(new THREE.SphereGeometry(0.17, 24, 12, 0, TAU, 0, Math.PI / 2), shell, 0, 0.34, 0);
  for (const y of [0.1, 0.26]) { const r = add(ring(0.2, 0.022, 36), glow, 0, y, 0); r.rotation.x = Math.PI / 2; }
  for (let i = 0; i < 4; i++) {
    const a = i / 4 * TAU + 0.4, sp = add(new THREE.ConeGeometry(0.035, 0.24, 12), shell, Math.cos(a) * 0.2, 0.24, Math.sin(a) * 0.2);
    sp.rotation.set(Math.sin(a) * 1.1, 0, -Math.cos(a) * 1.1);
  }
  const light = add(ball(0.055), new THREE.MeshBasicMaterial({ color: C('#ff3b4e'), toneMapped: false }), 0, 0.53, 0);
  const halo = new THREE.Mesh(AFX.sph, aMat('#ff3b4e', 0.35)); halo.scale.setScalar(2.6); light.add(halo);
  g.userData = { light, halo, glow };
  return g;
}
function plantBomb(pos, site, mine) {
  if (BOMB.planted) return;
  Object.assign(BOMB, { planted: true, pos, site, t: CFG.bombTime, beepT: 0 });
  BOMB.mesh = buildBombMesh(); BOMB.mesh.position.set(pos[0], pos[1], pos[2]); scene.add(BOMB.mesh);
  const S = SITES[site] ? SITES[site].n : '?';
  banner('Bomb planted on ' + S, myRole() === 'atk' ? 'Guard it for ' + CFG.bombTime + ' seconds' : 'Find it and hold ' + kn('spike') + ' to defuse', 2.4);
  ringFx([pos[0], pos[1] + 0.05, pos[2]], '#ff3b4e', 3.2, 0.6); spark([pos[0], pos[1] + 0.4, pos[2]], 14, '#ff6a5a', 2.5, 0.4, 0.05, 2); AU.beep(880, 0.25);
  if (mine) pushOut('bm', [1, r2(pos[0]), r2(pos[1]), r2(pos[2]), site]);
}
function defuseBomb(mine) {
  if (!BOMB.planted || BOMB.defused || BOMB.exploded) return;
  BOMB.defused = true; banner('Bomb defused', '', 1.8); AU.ping(1250);
  if (BOMB.mesh) { const u = BOMB.mesh.userData; u.light.material.color.copy(C('#4fd1ff')); u.halo.material.color.copy(C('#4fd1ff')); u.glow.emissive.copy(C('#4fd1ff')); u.glow.color.copy(C('#4fd1ff')); }
  if (BOMB.pos) ringFx([BOMB.pos[0], BOMB.pos[1] + 0.05, BOMB.pos[2]], '#4fd1ff', 3, 0.7);
  if (mine) { pushOut('bm', [2]); G.lost = true; } // a defuse can't be undone
}
function explodeBomb() {
  BOMB.exploded = true; const p = BOMB.pos, R = CFG.bombR;
  if (BOMB.mesh) BOMB.mesh.visible = false;
  const core = aMesh(AFX.sph, '#fff1c2', [p[0], p[1] + 1, p[2]], 1), ball2 = aMesh(AFX.sph, '#ff7a2a', [p[0], p[1] + 1, p[2]], 0.8);
  anim(0.5, k => { core.scale.setScalar(1 + easeO(k) * R * 0.6); core.material.opacity = 1 - k; }, () => aKill(core));
  anim(1.6, k => { ball2.scale.setScalar(1 + easeO(k) * R); ball2.material.opacity = 0.8 * (1 - k); }, () => aKill(ball2));
  ringFx([p[0], p[1] + 0.1, p[2]], '#ff9a3a', R, 1.1); ringFx([p[0], p[1] + 0.1, p[2]], '#fff1c2', R * 0.6, 0.6);
  pillarFx([p[0], p[1], p[2]], '#ff7a2a', 3, 24, 1.4, 0.7);
  spark([p[0], p[1] + 1, p[2]], 70, '#ffb347', 14, 1.2, 0.12, 6); spark([p[0], p[1] + 1, p[2]], 40, '#3a2a22', 8, 1.6, 0.16, 2);
  fxLight([p[0], p[1] + 2.5, p[2]], 14, '#ff9a3a', 1.2);
  AU.boom(p); AU.boom(null);
  G.shake = Math.max(G.shake || 0, clamp(1.4 - Math.hypot(P.x - p[0], P.z - p[2]) / 60, 0.2, 1.4));
  if (!P.dead && Math.hypot(P.x - p[0], P.y - p[1], P.z - p[2]) < R) meDamage(999, 'Bomb', 0, null);
  if (G.bot && G.bot.active && !G.bot.dead) { const e = G.bot.e; if (Math.hypot(e.x - p[0], e.y - p[1], e.z - p[2]) < R) G.bot.victim.damage(999, 'Bomb'); }
  if (myRole() === 'def') loseRound(); else G.lost = true;
}
function updateBomb(dt) {
  if (BOMB.mesh && BOMB.mesh.visible) {
    const u = BOMB.mesh.userData; BOMB.flash = Math.max(0, BOMB.flash - dt * 5);
    u.light.scale.setScalar(1 + BOMB.flash * 0.8); u.halo.material.opacity = 0.25 + 0.5 * BOMB.flash; u.glow.emissiveIntensity = 0.8 + 2 * BOMB.flash;
  }
  if (G.phase !== 'live') { ACT.k = 0; ACT.p = 0; return; }
  const role = myRole();
  // holding the bomb key plants on a site (attackers) or defuses next to the bomb (defenders)
  let want = 0;
  if (!P.dead && !G.paused && !G.buyOpen && P.ground && A.spike) {
    if (role === 'atk' && !BOMB.planted && siteAt(P.x, P.z) >= 0) want = 1;
    else if (role === 'def' && BOMB.planted && !BOMB.defused && !BOMB.exploded && Math.hypot(P.x - BOMB.pos[0], P.z - BOMB.pos[2]) < 1.7 && Math.abs(P.y - BOMB.pos[1]) < 1.3) want = 2;
  }
  if (want !== ACT.k) { ACT.k = want; ACT.p = 0; ACT.tick = 0; }
  if (ACT.k) {
    ACT.p += dt / (ACT.k === 1 ? CFG.plantTime : CFG.defuseTime);
    ACT.tick -= dt; if (ACT.tick <= 0) { ACT.tick = 0.45; AU.beep(ACT.k === 1 ? 620 : 940, 0.04); }
    if (ACT.p >= 1) { const k = ACT.k; ACT.k = 0; ACT.p = 0; if (k === 1) plantBomb([r2(P.x), r2(P.y), r2(P.z)], siteAt(P.x, P.z), true); else defuseBomb(true); }
  }
  if (BOMB.planted && !BOMB.defused && !BOMB.exploded) {
    BOMB.t -= dt; BOMB.beepT -= dt;
    if (BOMB.beepT <= 0) { BOMB.beepT = clamp(BOMB.t / CFG.bombTime, 0.09, 1); BOMB.flash = 1; AU.beep(BOMB.t < 10 ? 1400 : 1050, 0.05); }
    if (BOMB.t <= 0) explodeBomb();
  }
  if (role === 'atk' && (BOMB.defused || (!BOMB.planted && G.liveT >= CFG.roundTime))) loseRound();
}

/* ================= buy menu ================= */
function openBuy() {
  if (!(G.phase === 'buy' || G.phase === 'wait') || P.dead) return;
  G.buyOpen = true; hud.buy.hidden = false; renderBuy();
  clearInput();
  P.vx = P.vz = 0;
  if (document.pointerLockElement) document.exitPointerLock(); // the cursor comes back so you can click
  AU.swap();
}
function closeBuy(relock) {
  if (!G.buyOpen) return;
  G.buyOpen = false; hud.buy.hidden = true;
  if (relock && inGame() && !G.paused && G.phase !== 'over') lock();
  else if (inGame() && !G.locked && !G.fallback && G.phase !== 'over' && G.phase !== 'menu') toast('Click to keep playing', 2);
}
function subHead(txt) { const d = document.createElement('div'); d.className = 'sub'; d.textContent = txt; return d; }
function skinRow(w, onPick) {
  const box = document.createElement('div'); box.className = 'skins';
  SKINS.forEach((S, i) => {
    const b = document.createElement('button'); b.className = 'sk' + (skinOf(w) === i ? ' on' : ''); b.style.setProperty('--sw', S.sw);
    b.setAttribute('aria-pressed', skinOf(w) === i ? 'true' : 'false');
    const sw = document.createElement('i'); const n = document.createElement('span'); n.textContent = S.name;
    b.append(sw, n); b.addEventListener('click', () => onPick(i)); box.appendChild(b);
  });
  return box;
}
function renderBuy() {
  const L = hud.buyList; L.textContent = '';
  $('buyHint').textContent = 'Swap agent, pick a primary (or press 1–' + PRIMS.length + '), choose a free sidearm and a skin. ' + kn('shop') + ' or Esc closes the shop.';
  L.appendChild(subHead('Agent'));
  const ag = document.createElement('div'); ag.className = 'agents';
  HEROES.forEach((H, i) => {
    const b = document.createElement('button'); b.className = 'ag' + (i === G.hero ? ' on' : ''); b.style.setProperty('--hc', H.col);
    b.title = H.name + ' · ' + H.role; b.setAttribute('aria-pressed', i === G.hero ? 'true' : 'false');
    if (PORTRAITS[i]) { const img = document.createElement('img'); img.src = PORTRAITS[i]; img.alt = ''; b.appendChild(img); }
    const sp = document.createElement('span'); sp.textContent = H.name; b.appendChild(sp);
    b.addEventListener('click', () => changeHero(i)); ag.appendChild(b);
  });
  L.appendChild(ag);
  const gunRow = (i, key) => {
    const W = WEAPONS[i], row = document.createElement('button'); row.className = 'wr' + (P.weps[W.side ? 0 : 1].w === i ? ' on' : '');
    row.addEventListener('click', () => { buyWeapon(i); if (!W.side) closeBuy(true); });
    const k = document.createElement('kbd'); k.textContent = key;
    const n = document.createElement('div'); n.textContent = W.name + ' '; const sm = document.createElement('small'); sm.textContent = W.kind + (W.optic ? ' · ' + OPTIC[W.optic] : '') + (W.auto ? ' · auto' : ''); n.appendChild(sm);
    const st = document.createElement('small'); st.textContent = (W.pellets > 1 ? W.pellets + '×' + W.dmg : W.dmg) + ' body · ' + Math.round(W.dmg * W.head * W.pellets) + ' head · ' + W.mag + ' rounds';
    row.append(k, n, st); return row;
  };
  L.appendChild(subHead('Primary'));
  PRIMS.forEach((i, n) => L.appendChild(gunRow(i, String(n + 1))));
  L.appendChild(subHead('Sidearm · free'));
  SIDES.forEach(i => L.appendChild(gunRow(i, 'S')));
  const w = P.weps[P.slot].w;
  L.appendChild(subHead('Skin · ' + WEAPONS[w].name));
  L.appendChild(skinRow(w, i => { setSkin(w, i); renderBuy(); }));
}
const SIDES = WEAPONS.map((W, i) => i).filter(i => WEAPONS[i].side);
const PRIMS = [1, 9, 10, 2, 3, 4, 5].filter(i => WEAPONS[i] && !WEAPONS[i].side);
const OPTIC = { dot: 'red dot', holo: 'holo sight', mid: '2× scope', scope: 'sniper scope' };
function buyWeapon(i) {
  const W = WEAPONS[i]; if (!W) return;
  if (W.side) { SET.side = i; P.weps[0] = { w: i, ammo: W.mag }; P.slot = 0; }
  else { SET.prim = i; P.weps[1] = { w: i, ammo: W.mag }; P.slot = 1; }
  saveSet(); P.reloadT = 0; P.switchT = 0.3; P.spray = 0; P.boltT = 0; G.zoom2 = false;
  buildVM(); renderBuy(); AU.buy();
}
function buyByKey(n) { const i = PRIMS[n - 1]; if (i != null) { buyWeapon(i); closeBuy(true); } }
function setSkin(w, i) {
  if (!WEAPONS[w] || !SKINS[i]) return;
  SET.skins[w] = i; saveSet(); if (HP && HP.m) setPreviewHero(SET.hero);
  if (inGame() && P.weps[P.slot].w === w) { buildVM(); if (!G.buyOpen && !G.paused) startInspect(); }
}
function changeHero(i) {
  if (!HEROES[i] || i === G.hero) return;
  if (!(G.phase === 'buy' || G.phase === 'wait') || P.dead) { AU.deny(); toast('You can swap agents during the buy phase', 2); return; }
  G.hero = i; SET.hero = i; saveSet();
  const H = HEROES[i];
  P.ab.q = H.q.c; P.ab.e = H.e.c; P.cd.q = P.cd.e = 0; P.cloakT = P.healT = P.dashT = 0;
  buildAbilityHUD(); buildVM(); renderBuy(); renderHeroes();
  toast('Now playing ' + H.name, 1.6); AU.buy();
}
$('buyClose').addEventListener('click', () => closeBuy(true));

/* ================= player ================= */
function updatePlayer(dt) {
  const H = HEROES[G.hero];
  const input = !P.dead && !G.paused && !G.buyOpen && G.phase !== 'over' && !ACT.k;
  let f = 0, s = 0;
  if (input) { if (A.fwd) f += 1; if (A.back) f -= 1; if (A.right) s += 1; if (A.left) s -= 1; }
  // crouch
  const wantC = (input && A.crouch) || ACT.k > 0;
  if (wantC) P.crouching = true;
  else if (P.crouching && !overlapAt(P.x, P.y + 0.01, P.z, P.r, CFG.hStand)) P.crouching = false;
  P.crouch = damp(P.crouch, P.crouching ? 1 : 0, 14, dt);
  P.h = P.crouching ? CFG.hCrouch : CFG.hStand;
  const walk = A.walk;
  let speed = P.crouching ? CFG.crouchSpd : walk ? CFG.walk : CFG.run;
  speed *= curW().mv * (P.ads ? 0.8 : 1) * (P.slowT > 0 ? 0.5 : 1);
  const sy = Math.sin(P.yaw), cy = Math.cos(P.yaw);
  let wx = -sy * f + cy * s, wz = -cy * f - sy * s; const wl = Math.hypot(wx, wz);
  if (wl > 0) { wx /= wl; wz /= wl; }
  if (P.dead) { P.vx = damp(P.vx, 0, 8, dt); P.vz = damp(P.vz, 0, 8, dt); }
  else if (P.dashT > 0) { P.dashT -= dt; P.vx = P.dashDir[0] * 17; P.vz = P.dashDir[1] * 17; spark([P.x - P.dashDir[0] * 0.6, P.y + 0.9, P.z - P.dashDir[1] * 0.6], 2, H.col, 0.6, 0.3, 0.05, 0); if (P.dashT <= 0) { P.vx *= 0.35; P.vz *= 0.35; } }
  else if (P.ground) {
    const tx = wx * speed, tz = wz * speed, a = (wl > 0 ? CFG.gAccel : CFG.gDecel) * dt;
    const ddx = tx - P.vx, ddz = tz - P.vz, dd = Math.hypot(ddx, ddz);
    if (dd <= a) { P.vx = tx; P.vz = tz; } else { P.vx += ddx / dd * a; P.vz += ddz / dd * a; }
  } else if (wl > 0) {
    const before = Math.hypot(P.vx, P.vz);
    P.vx += wx * CFG.aAccel * dt; P.vz += wz * CFG.aAccel * dt;
    const after = Math.hypot(P.vx, P.vz), cap = Math.max(before, speed);
    if (after > cap) { P.vx *= cap / after; P.vz *= cap / after; }
  }
  // jump with buffer and coyote time
  P.jumpBuf -= dt;
  if (P.ground) P.coyote = 0.1; else P.coyote -= dt;
  if (input && P.jumpBuf > 0 && P.coyote > 0 && !P.mantle) { P.vy = CFG.jumpV; P.ground = false; P.coyote = 0; P.jumpBuf = 0; AU.step(null, 0.25); }

  // jumping at a ledge you can reach climbs onto it
  if (!P.mantle && !P.dead && input && wl > 0 && !P.ground) tryMantle(wx, wz);
  const was = P.ground, vyBefore = P.vy;
  if (P.mantle) {
    const m = P.mantle; m.t += dt; const k = clamp(m.t / m.dur, 0, 1), up = smooth(k / 0.62), fw = smooth((k - 0.32) / 0.68);
    P.x = lerp(m.a[0], m.b[0], fw); P.z = lerp(m.a[2], m.b[2], fw); P.y = lerp(m.a[1], m.b[1], up);
    P.vx = P.vz = P.vy = 0; P.ground = false; P.viewY = P.y;
    if (k >= 1) { P.mantle = null; P.y = m.b[1]; P.ground = true; P.vx = m.d[0] * 3; P.vz = m.d[1] * 3; P.landK = 0.35; AU.step(null, 0.3); }
  } else moveBody(P, dt);
  // jump pads
  P.padT -= dt;
  if (P.ground && P.padT <= 0 && !P.dead) for (const pd of PADS) {
    if (Math.hypot(P.x - pd.x, P.z - pd.z) < 0.9 && Math.abs(P.y - pd.y) < 0.25) {
      P.vy = pd.vy; P.vx = pd.dx + P.vx * 0.25; P.vz = pd.dz + P.vz * 0.25; P.ground = false; P.coyote = 0; P.padT = 0.5;
      AU.whoosh(null); G.fovKick = 9; ringFx([pd.x, pd.y + 0.05, pd.z], THEMES[MAPS[MAP_I].theme].pad, 1.8, 0.45); spark([pd.x, pd.y + 0.3, pd.z], 12, THEMES[MAPS[MAP_I].theme].pad, 3, 0.4, 0.05, 2);
      break;
    }
  }
  if (!was && P.ground && vyBefore < -5.5) { P.landK = Math.min(1, -vyBefore / 12); AU.land(); }
  // smooth the camera over steps
  if (!P.ground || Math.abs(P.y - P.viewY) > 0.8) P.viewY = P.y;
  else P.viewY = damp(P.viewY, P.y, 18, dt);
  // footsteps
  const hs = Math.hypot(P.vx, P.vz);
  if (P.ground && hs > 4.3) { P.stepAcc += hs * dt; if (P.stepAcc > 2.3) { P.stepAcc = 0; AU.step(null, 0.18); } } else P.stepAcc = Math.min(P.stepAcc, 1.5);
  // timers
  P.landK = damp(P.landK, 0, 7, dt);
  P.slowT -= dt; P.blindT = Math.max(0, P.blindT - dt); P.hurtT -= dt; P.cloakT -= dt;
  if (P.healT > 0 && !P.dead) { P.healT -= dt; P.hp = Math.min(CFG.hp, P.hp + 20 * dt); }
  for (const k of ['q', 'e']) {
    const A = H[k];
    if (A.cd && P.ab[k] < A.c) { P.cd[k] -= dt; if (P.cd[k] <= 0) { P.ab[k]++; P.cd[k] = P.ab[k] < A.c ? A.cd : 0; AU.ping(1500); } }
  }
  if (P.dead) P.deadT += dt;
  if (P.y < -5) { P.y = 0; P.vy = 0; }
}

function tryMantle(dx, dz) {
  const reach = P.r + 0.3, px = P.x + dx * reach, pz = P.z + dz * reach;
  let best = null;
  for (const b of SOL) {
    if (b.kind === 'bound' || b.kind === 'barrier') continue;
    if (px < b.min[0] - 0.02 || px > b.max[0] + 0.02 || pz < b.min[2] - 0.02 || pz > b.max[2] + 0.02) continue;
    const top = b.max[1], rise = top - P.y;
    if (rise < 0.3 || rise > CFG.mantle || b.min[1] > P.y + 0.6) continue;
    if (best && top <= best.top) continue;
    best = { top, rise };
  }
  if (!best) return false;
  const tx = P.x + dx * (P.r * 2 + 0.22), tz = P.z + dz * (P.r * 2 + 0.22);
  if (overlapAt(tx, best.top + 0.02, tz, P.r, CFG.hStand)) return false;                    // no room on top
  if (overlapAt(P.x, P.y + 0.02, P.z, P.r * 0.8, best.rise + CFG.hStand)) return false;     // ceiling in the way
  P.mantle = { a: [P.x, P.y, P.z], b: [tx, best.top + 0.001, tz], d: [dx, dz], t: 0, dur: 0.2 + best.rise * 0.13 };
  P.vy = 0; P.jumpBuf = 0; AU.step(null, 0.35);
  return true;
}

/* ================= weapons ================= */
function curSpread() {
  const W = curW(), sp = Math.hypot(P.vx, P.vz), mf = clamp((sp - 0.9) / (CFG.run - 0.9), 0, 1);
  let s = W.scope && P.ads && P.adsK > 0.9 ? W.scopedSpread : W.spread;
  s += W.move * mf + (P.ground ? 0 : W.air) + W.bloom * Math.min(P.spray, 10);
  if (P.crouch > 0.6 && P.ground) s *= 0.8;
  if (P.ads && !W.scope) s *= W.optic === 'mid' ? 0.6 : W.optic ? 0.75 : 0.85;
  return s;
}
function startReload() {
  const sl = P.weps[P.slot], W = WEAPONS[sl.w];
  if (P.reloadT > 0 || P.dead || sl.ammo >= W.mag) return;
  P.reloadT = W.reload; AU.reload(W.reload);
}
function switchSlot(s) {
  if (s === P.slot || P.dead) return;
  P.slot = s; P.reloadT = 0; P.switchT = 0.32; P.spray = 0; P.boltT = 0; G.zoom2 = false;
  buildVM(); AU.swap();
}
function castShot(eye, d, W) {
  const maxT = 300, h = raycastWorld(eye, d, maxT);
  const r = { t: h.hit ? h.t : maxT, kind: h.hit ? 'world' : 'none', head: 0, n: h.hit ? h.n.slice() : null, decoy: null };
  if (G.oppPos && G.opp && !G.opp.dead && oppPresent()) {
    const hb = charBoxes(G.oppPos[0], G.oppPos[1], G.oppPos[2], G.oppC);
    const th = rayBox(eye, d, hb.head, r.t), tb = rayBox(eye, d, hb.body, r.t);
    if (th >= 0 && (tb < 0 || th <= tb)) { r.t = th; r.kind = 'opp'; r.head = 1; r.n = null; }
    else if (tb >= 0) { r.t = tb; r.kind = 'opp'; r.head = 0; r.n = null; }
  }
  for (const dc of G.decoys) {
    if (dc.owner !== 'opp' || dc.gone) continue;
    const hb = charBoxes(dc.e.x, dc.e.y, dc.e.z, 0);
    const th = rayBox(eye, d, hb.head, r.t), tb = rayBox(eye, d, hb.body, r.t);
    const t = th >= 0 && (tb < 0 || th < tb) ? th : tb;
    if (t >= 0) { r.t = t; r.kind = 'decoy'; r.decoy = dc; r.n = null; }
  }
  return r;
}
function muzzleWorld() {
  if (!VM) return eyePos();
  VM.root.updateMatrixWorld(true);
  VM.gun.muzzle.getWorldPosition(v3); // vmScene space == camera space
  v3.applyMatrix4(camera.matrixWorld);
  return [v3.x, v3.y, v3.z];
}
function tryFire() {
  if (ACT.k) return;
  const sl = P.weps[P.slot], W = WEAPONS[sl.w];
  if (W.melee) { melee(false); return; }
  if (P.dead || P.fireT > 0 || P.reloadT > 0 || P.switchT > 0 || G.paused || G.buyOpen) return;
  if (!canShoot()) return;
  if (!W.auto && G.semiLock) return;
  if (sl.ammo <= 0) { if (!G.semiLock) AU.click(); G.semiLock = true; startReload(); return; }
  G.semiLock = true; sl.ammo--; P.fireT = W.rate; P.cloakT = 0; G.stats.shots++;
  const eye = eyePos(), base = aimDir(), spr = curSpread() * Math.PI / 180, mz = muzzleWorld();
  let tot = 0, head = 0, hitOpp = false, firstEnd = null;
  for (let i = 0; i < W.pellets; i++) {
    const d = coneDir(base, spr), r = castShot(eye, d, W);
    const end = [eye[0] + d[0] * r.t, eye[1] + d[1] * r.t, eye[2] + d[2] * r.t];
    if (!firstEnd) firstEnd = end;
    if (r.kind === 'opp') {
      tot += W.dmg * (r.head ? W.head : 1) * (r.t > W.range ? W.fall : 1); if (r.head) head = 1; hitOpp = true;
      spark(end, 5, HEROES[G.opp && HEROES[G.opp.h] ? G.opp.h : 0].col, 3, 0.3, 0.05);
    } else if (r.kind === 'decoy') { popDecoy(r.decoy); hitmarker(0); }
    else if (r.kind === 'world' && r.n) { decal(end, r.n); spark(end, 4, '#efe3cc', 3.5, 0.3, 0.035); }
    if (i < 4) tracer(mz, end);
  }
  pushOut('sh', [r2(firstEnd[0]), r2(firstEnd[1]), r2(firstEnd[2]), sl.w]);
  if (hitOpp) {
    const dmg = Math.round(tot);
    pushOut('hit', [dmg, head, sl.w, r2(P.x), r2(P.z)]);
    hitmarker(head); AU.hit(head);
    if (G.oppPos) dmgNumber([G.oppPos[0], G.oppPos[1] + (head ? 1.9 : 1.3), G.oppPos[2]], dmg, head);
    G.stats.hits++; G.stats.heads += head; G.stats.dmg += dmg;
  }
  // recoil: the view climbs and drifts, then settles back when you stop firing
  const k = W.kick * Math.PI / 180;
  P.recP = Math.min(P.recP + k * (P.spray < 2 ? 0.7 : 1), k * 12);
  P.recY += W.kickYaw * Math.PI / 180 * (P.spray < 4 ? rnd(-0.4, 0.4) : Math.sin(P.spray * 0.55) * 1.6 + rnd(-0.3, 0.3));
  P.spray++; P.lastShot = G.time;
  if (VM) { VM.slideK = 1; VM.cylT += TAU / 6; if (W.pellets > 1) VM.pumpT = 0; VM.insp = -1; VM.kick = Math.min(1.4, VM.kick + (W.pellets > 1 || W.scope ? 1.4 : 0.8)); VM.flash.visible = true; VM.flashT = 0.045; VM.flash.rotation.z = Math.random() * TAU; }
  lMuzzle.position.set(mz[0], mz[1], mz[2]); lMuzzle.intensity = 3; vmFlashLight.intensity = 2.5;
  AU.gun(sl.w, null);
  if (W.scope) { P.boltT = W.rate; }
  if (sl.ammo === 0) setTimeout(() => { if (P.weps[P.slot] === sl && sl.ammo === 0) startReload(); }, 250);
}
function updateWeapon(dt) {
  const sl = P.weps[P.slot], W = WEAPONS[sl.w];
  P.fireT -= dt; P.boltT -= dt;
  if (P.switchT > 0) P.switchT -= dt;
  if (P.reloadT > 0) { P.reloadT -= dt; if (P.reloadT <= 0) { P.reloadT = 0; sl.ammo = W.mag; } }
  P.ads = G.rmb && !W.melee && !P.dead && P.reloadT <= 0 && P.switchT <= 0 && P.boltT <= 0 && !G.paused;
  if (W.melee) { if (G.rmb && !G.rmbLock) { G.rmbLock = true; melee(true); } if (!G.rmb) G.rmbLock = false; }
  if (P.meleePend) { P.meleePend.t -= dt; if (P.meleePend.t <= 0) { const h = P.meleePend.heavy; P.meleePend = null; if (!P.dead && WEAPONS[P.weps[P.slot].w].melee) resolveMelee(h); } }
  P.adsK = damp(P.adsK, P.ads ? 1 : 0, 16, dt);
  if (!P.ads) G.zoom2 = false;
  if (G.lmb) tryFire();
  if (G.time - P.lastShot > W.rate + 0.05) {
    P.recP = damp(P.recP, 0, 9, dt); P.recY = damp(P.recY, 0, 9, dt);
    P.spray = Math.max(0, P.spray - dt * 14);
  }
}

/* ================= knife ================= */
// left click slashes (45, 90 from behind); right click is a slower stab (80, 150 from behind)
function melee(heavy) {
  if (P.dead || P.fireT > 0 || P.switchT > 0 || G.paused || G.buyOpen || !canShoot()) return;
  P.fireT = heavy ? 0.95 : WEAPONS[KNIFE].rate; P.cloakT = 0;
  if (VM) { VM.swing = 0; VM.swingSide = -(VM.swingSide || 1); VM.swingK = heavy ? 'stab' : 'slash'; VM.insp = -1; }
  AU.whoosh(null);
  P.meleePend = { t: heavy ? 0.2 : 0.09, heavy };
}
function resolveMelee(heavy) {
  const W = WEAPONS[KNIFE], eye = eyePos(), base = aimDir(), range = heavy ? 2.1 : 2.5;
  const rt = [Math.cos(aimYaw()), 0, -Math.sin(aimYaw())];
  let best = null;
  for (const [ox, oy] of [[0, 0], [0.13, 0], [-0.13, 0], [0, 0.1], [0, -0.14]]) {
    const d = [base[0] + rt[0] * ox, base[1] + oy, base[2] + rt[2] * ox], l = Math.hypot(d[0], d[1], d[2]); d[0] /= l; d[1] /= l; d[2] /= l;
    const r = castShot(eye, d, W);
    if (r.t > range || r.kind === 'none') continue;
    if (!best || (r.kind === 'opp' && best.kind !== 'opp') || (r.kind === best.kind && r.t < best.t)) best = Object.assign({ d }, r);
  }
  if (!best) return;
  const end = [eye[0] + best.d[0] * best.t, eye[1] + best.d[1] * best.t, eye[2] + best.d[2] * best.t];
  if (best.kind === 'opp') {
    const oy = G.oppYaw || 0, fx = -Math.sin(oy), fz = -Math.cos(oy), vx = P.x - G.oppPos[0], vz = P.z - G.oppPos[2], vl = Math.hypot(vx, vz) || 1;
    const back = (fx * vx + fz * vz) / vl < -0.3;
    let dmg = heavy ? (back ? 150 : 80) : (back ? 90 : 45);
    const head = best.head && !back ? 1 : 0; if (head) dmg = Math.min(150, Math.round(dmg * W.head));
    pushOut('hit', [dmg, head, KNIFE, r2(P.x), r2(P.z)]);
    hitmarker(head); AU.hit(head); dmgNumber([G.oppPos[0], G.oppPos[1] + (head ? 1.9 : 1.3), G.oppPos[2]], dmg, head);
    G.stats.hits++; G.stats.heads += head; G.stats.dmg += dmg; G.stats.shots++;
    spark(end, 10, '#ff5a6a', 3, 0.3, 0.05); if (back) toast('Backstab!', 1);
  } else if (best.kind === 'decoy') { popDecoy(best.decoy); hitmarker(0); }
  else { spark(end, 6, '#fff0c8', 3, 0.25, 0.035); if (best.n) decal(end, best.n); AU.step(null, 0.5); }
}

/* ================= abilities ================= */
function useAbility(k) {
  const A = HEROES[G.hero][k];
  if (P.dead || !(G.phase === 'live' || G.phase === 'wait') || G.paused || G.buyOpen || ACT.k || P.awPend) return;
  if (P.ab[k] <= 0) { AU.deny(); return; }
  if (!doAbility(A.k)) { AU.deny(); return; }
  P.ab[k]--;
  if (VM && AW[A.k] && VM.aw) { VM.awT = 0; VM.awFired = false; VM.insp = -1; }
  else if (VM) { VM.cast = 0; VM.castThrow = THROWN.includes(A.k); VM.insp = -1; VM.orb.material.color.copy(C(HEROES[G.hero].col)); VM.orb.children[0].material.color.copy(C(HEROES[G.hero].acc)); }
  if (A.cd && P.cd[k] <= 0) P.cd[k] = A.cd;
}
const THROWN = ['shock', 'fire', 'flare', 'smoke', 'tar', 'hex', 'mine', 'decoy', 'wall', 'pulse'];
const AW = { shock: 'bow', pulse: 'bow', fire: 'launcher' };
function emitUtil(arr) { const e = pushOut('u', arr); spawnUtil('me', e); }
function throwU(type, up) {
  const T = UT[type], eye = eyePos(), d = aimDir();
  let o = [eye[0] + d[0] * 0.5, eye[1] + d[1] * 0.5 - 0.1, eye[2] + d[2] * 0.5];
  const h = raycastWorld(eye, d, 0.6); if (h.hit) { const t = Math.max(0, h.t - 0.15); o = [eye[0] + d[0] * t, eye[1] + d[1] * t, eye[2] + d[2] * t]; }
  emitUtil([type, r3(o[0]), r3(o[1]), r3(o[2]), r3(d[0] * T.speed + P.vx * 0.4), r3(d[1] * T.speed + (up == null ? 2.5 : up)), r3(d[2] * T.speed + P.vz * 0.4)]);
  return true;
}
function doAbility(kind) {
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
  switch (kind) {
    case 'updraft': P.mantle = null; P.vy = 9.6; P.ground = false; P.coyote = 0; AU.whoosh(null); selfFx('updraft'); G.fovKick = 10; screenFx(HEROES[G.hero].acc, 0.55, 0.55); return true;
    case 'dash': {
      let dx = 0, dz = 0; const sy = Math.sin(P.yaw), cy = Math.cos(P.yaw);
      if (A.fwd) { dx -= sy; dz -= cy; } if (A.back) { dx += sy; dz += cy; } if (A.right) { dx += cy; dz -= sy; } if (A.left) { dx -= cy; dz += sy; }
      const l = Math.hypot(dx, dz); if (l < 0.1) { dx = fx; dz = fz; } else { dx /= l; dz /= l; }
      P.mantle = null; P.dashT = 0.18; P.dashDir = [dx, dz]; AU.whoosh(null); selfFx('dash', [dx, dz, 0]); G.fovKick = 16; screenFx(HEROES[G.hero].col, 0.4, 0.6); return true;
    }
    case 'wall': {
      const cx = P.x + fx * 3.2, cz = P.z + fz * 3.2;
      if (Math.abs(cx) > ARENA.x - 0.5 || Math.abs(cz) > ARENA.z - 0.5) return false;
      const orient = Math.abs(fx) > Math.abs(fz) ? 1 : 0;
      emitUtil([1, r2(cx), r2(groundAt(cx, cz, P.y + 0.6)), r2(cz), orient]); return true;
    }
    case 'mend': if (P.hp >= CFG.hp) return false; P.healT = 3; AU.ping(980); selfFx('mend'); screenFx('#2fd4a8', 1.1, 0.7); return true;
    case 'pulse': case 'shock': case 'fire': P.awPend = { kind, t: 0.3 }; return true; // fired when the weapon is up
    case 'flare': return throwU(4);
    case 'smoke': return throwU(5);
    case 'tar': return throwU(6);
    case 'hex': return throwU(7);
    case 'blink':
      for (let d = 7; d >= 1.5; d -= 0.5) {
        const tx = P.x + fx * d, tz = P.z + fz * d;
        if (Math.abs(tx) > ARENA.x - 0.4 || Math.abs(tz) > ARENA.z - 0.4) continue;
        const gy = groundAt(tx, tz, P.y + 0.6);
        if (overlapAt(tx, gy + 0.01, tz, P.r, P.h)) continue;
        const h = raycastWorld([P.x, P.y + 1.0, P.z], [fx, 0, fz], d);
        if (h.hit && h.t < d - 0.3) continue;
        selfFx('blink', [tx, gy, tz]); G.fovKick = 18; screenFx('#8ea6ff', 0.45, 0.9);
        P.mantle = null; P.x = tx; P.z = tz; P.y = gy; P.viewY = gy; P.vx *= 0.3; P.vz *= 0.3; AU.whoosh(null);
        return true;
      }
      return false;
    case 'bulwark': if (P.ar >= 100) return false; P.ar = Math.min(100, P.ar + 50); AU.wall(null); selfFx('bulwark'); screenFx('#ffb347', 0.7, 0.7); return true;
    case 'cloak': P.cloakT = 4.5; AU.hiss(null); selfFx('cloak'); screenFx('#7a4dff', 0.7, 0.85); return true;
    case 'mine': {
      const eye = eyePos(), d = aimDir(), h = raycastWorld(eye, d, 8), t = h.hit ? h.t : 8;
      const px = eye[0] + d[0] * t - (h.hit ? d[0] * 0.2 : 0), pz = eye[2] + d[2] * t - (h.hit ? d[2] * 0.2 : 0), py = eye[1] + d[1] * t;
      if (Math.abs(px) > ARENA.x - 0.4 || Math.abs(pz) > ARENA.z - 0.4) return false;
      emitUtil([8, r2(px), r2(groundAt(px, pz, py + 0.3)), r2(pz)]); return true;
    }
    case 'decoy': emitUtil([9, r2(P.x), r2(P.y), r2(P.z), r3(P.yaw)]); return true;
  }
  return false;
}

function updateAbilityWeapon(dt) {
  if (!P.awPend) return;
  if (P.dead || !(G.phase === 'live' || G.phase === 'wait')) { P.awPend = null; return; }
  P.awPend.t -= dt; if (P.awPend.t > 0) return;
  const kind = P.awPend.kind; P.awPend = null;
  if (VM) { VM.awKick = 1; VM.awFired = true; }
  if (kind === 'shock') { throwU(2, 0.8); AU.click(); AU.whoosh(null); }
  else if (kind === 'fire') { throwU(3, 3.2); AU.pop(null); AU.boom(null); }
  else {
    // recon bolt: flies to the first surface, then pulses from there
    const eye = eyePos(), d = aimDir(), h = raycastWorld(eye, d, 35), t = h.hit ? Math.max(0.4, h.t - 0.06) : 35;
    const x = eye[0] + d[0] * t, y = eye[1] + d[1] * t, z = eye[2] + d[2] * t;
    tracer([eye[0] + d[0] * 0.6, eye[1] - 0.12, eye[2] + d[2] * 0.6], [x, y, z], '#ffc929');
    AU.click(); AU.whoosh(null);
    emitUtil([11, r2(x), r2(Math.max(0, y - 0.6)), r2(z)]);
  }
}
function buildAbilityWeapon(kind, H, mats) {
  const g = new THREE.Group();
  const M = o => { const m = new THREE.MeshStandardMaterial(o); mats.push(m); return m; };
  const body = M({ color: C('#2b2f36'), roughness: 0.45, metalness: 0.5 }), acc = M({ color: C(H.col), roughness: 0.35, metalness: 0.3 });
  const glow = M({ color: C(H.col), emissive: C(H.col), emissiveIntensity: 1.6, roughness: 0.3 }), metal = M({ color: C('#8a919c'), roughness: 0.25, metalness: 0.9 });
  const add = (geo, m, x, y, z, rx) => { const me = new THREE.Mesh(geo, m); me.position.set(x, y, z); if (rx) me.rotation.x = rx; g.add(me); return me; };
  const seg = (geo, m, a, b) => { const me = new THREE.Mesh(geo, m); orient(me, new THREE.Vector3(...a), new THREE.Vector3(...b)); g.add(me); return me; };
  const mark = (x, y, z) => { const o = new THREE.Object3D(); o.position.set(x, y, z); g.add(o); return o; };
  const fwd = -Math.PI / 2; // capsules run along +Y; this turns them to point forward
  let bolt = null;
  if (kind === 'bow') {
    add(capsule(0.3, 0.026, 0.02), body, 0, 0, 0.18, fwd);             // stock
    add(capsule(0.34, 0.012), metal, 0, 0.03, 0, fwd);                  // rail
    for (const sx of [-1, 1]) add(capsule(0.12, 0.004), glow, 0.026 * sx, 0.004, 0.12, fwd);
    add(ball(0.034), acc, 0, 0.02, -0.3);                                // prod
    const tips = [];
    for (const sx of [-1, 1]) { const tip = [0.22 * sx, 0.03, -0.2]; seg(capsule(0.24, 0.014, 0.008), acc, [0.02 * sx, 0.02, -0.3], tip); add(ball(0.012), glow, ...tip); tips.push(tip); }
    for (const tip of tips) seg(capsule(Math.hypot(tip[0], tip[2] + 0.06), 0.0022), metal, tip, [0, 0.035, -0.06]);
    bolt = new THREE.Group(); g.add(bolt);
    const shaft = new THREE.Mesh(capsule(0.3, 0.006), metal); shaft.position.set(0, 0.045, -0.06); shaft.rotation.x = fwd; bolt.add(shaft);
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.05, 12), glow); head.position.set(0, 0.045, -0.385); head.rotation.x = fwd; bolt.add(head);
    add(ring(0.016, 0.004), acc, 0, 0.08, -0.04); seg(capsule(0.03, 0.005), body, [0, 0.035, -0.04], [0, 0.065, -0.04]);
    seg(capsule(0.1, 0.018, 0.015), body, [0, -0.01, 0.07], [0, -0.11, 0.11]);
    add(ring(0.02, 0.004), metal, 0, -0.03, 0.03).rotation.y = Math.PI / 2;
    return { g, grip: mark(0, -0.05, 0.09), fore: mark(0, -0.03, -0.16), bolt };
  }
  // launcher: stubby barrel, ammo drum with glowing shells, stock and two grips
  add(capsule(0.36, 0.042), body, 0, 0, 0.06, fwd);
  add(ring(0.046, 0.009), metal, 0, 0, -0.31);
  for (const z of [-0.06, -0.19]) add(ring(0.044, 0.006), glow, 0, 0, z);
  add(cylZ(0.062, 0.062, 0.11), acc, 0, -0.012, 0.1);
  for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; add(ball(0.016), glow, Math.cos(a) * 0.06, -0.012 + Math.sin(a) * 0.06, 0.1); }
  add(capsule(0.14, 0.022, 0.026), body, 0, -0.012, 0.15, Math.PI / 2);
  seg(capsule(0.1, 0.018, 0.015), body, [0, -0.03, 0.06], [0, -0.13, 0.095]);
  seg(capsule(0.08, 0.016), body, [0, -0.04, -0.15], [0, -0.12, -0.16]);
  add(ball(0.012), glow, 0, 0.056, -0.2); seg(capsule(0.012, 0.005), metal, [0, 0.04, -0.2], [0, 0.052, -0.2]);
  return { g, grip: mark(0, -0.07, 0.075), fore: mark(0, -0.09, -0.155), bolt: null };
}

/* ================= utility objects ================= */
const wallMat = new THREE.MeshStandardMaterial({ color: C('#dff7f2'), roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.9, emissive: C('#2fd4a8'), emissiveIntensity: 0.18 });
function spawnUtil(owner, e) {
  const t = e[1];
  if (t === 1) {
    const x = e[2], y = e[3], z = e[4], o = e[5];
    if (![x, y, z].every(fin)) return;
    const sx = o ? 0.5 : 6, sz = o ? 6 : 0.5, sy = 3.2;
    const box = { min: [x - sx / 2, y, z - sz / 2], max: [x + sx / 2, y + sy, z + sz / 2], kind: 'uwall' };
    const mesh = new THREE.Mesh(boxGeom(sx, sy, sz, 2), wallMat); mesh.position.set(x, y + sy / 2, z); mesh.castShadow = true; mesh.scale.y = 0.01; scene.add(mesh);
    // crystal spikes along the top edge and a ripple along the base
    const len = o ? sz : sx;
    for (let i = 0; i < 7; i++) {
      const u = (i + 0.5) / 7 - 0.5, h = rnd(0.35, 0.75), cr = new THREE.Mesh(AFX.oct, wallMat);
      cr.position.set(o ? 0 : u * len, sy / 2 + h * 0.3, o ? u * len : 0); cr.scale.set(0.22, h, 0.22); cr.rotation.y = rnd(0, TAU); mesh.add(cr);
    }
    for (let i = 0; i <= 8; i++) { const u = i / 8 - 0.5; spark([x + (o ? 0 : u * len), y + 0.1, z + (o ? u * len : 0)], 2, '#9ff5e3', 2.5, 0.5, 0.05, 3); }
    ringFx([x, y + 0.05, z], '#2fd4a8', 3.4, 0.5);
    G.walls.push({ box, mesh, life: 12, t: 0 }); WORLD.dyn.push(box); rebuildSolids();
    unstick(P); if (G.bot) unstick(G.bot.e);
    AU.wall([x, y + 1, z]);
  } else if (t >= 2 && t <= 7) {
    const T = UT[t], o = [e[2], e[3], e[4]], v = [e[5], e[6], e[7]];
    if (![...o, ...v].every(fin)) return;
    const sim = simThrow(o, v, T.fuse, T.pop);
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshStandardMaterial({ color: C(T.color), emissive: C(T.color), emissiveIntensity: 1.2 }));
    if (T.bolt) mesh.scale.set(0.4, 0.4, 2.8);
    mesh.position.set(o[0], o[1], o[2]); scene.add(mesh);
    const halo = new THREE.Mesh(AFX.sph, aMat(T.color, 0.3)); halo.scale.setScalar(2.4); mesh.add(halo);
    G.utils.push({ owner, type: t, sim, t: 0, seg: 0, mesh, trailT: 0 });
    AU.throwS(o);
  } else if (t === 8) {
    const x = e[2], y = e[3], z = e[4]; if (![x, y, z].every(fin)) return;
    const g = new THREE.Group();
    const puck = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.07, 16), new THREE.MeshStandardMaterial({ color: C('#23262c'), roughness: 0.6 }));
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshBasicMaterial({ color: C(owner === 'me' ? '#7dffb2' : '#ff3b4e'), toneMapped: false }));
    lamp.position.y = 0.06; g.add(puck, lamp); g.position.set(x, y + 0.035, z); scene.add(g);
    ringFx([x, y + 0.04, z], owner === 'me' ? '#7dffb2' : '#ff3b4e', 2.2, 0.5);
    G.mines.push({ id: e[0], owner, x, y, z, t: 0, mesh: g, lamp });
  } else if (t === 9) {
    const x = e[2], y = e[3], z = e[4], yaw = e[5]; if (![x, y, z, yaw].every(fin)) return;
    const hi = owner === 'me' ? G.hero : (G.opp && HEROES[G.opp.h] ? G.opp.h : 0);
    const model = buildHero(hi); if (owner === 'me') setHeroGun(model, P.weps[P.slot].w, skinOf(P.weps[P.slot].w)); else setHeroGun(model, G.opp && WEAPONS[G.opp.w] ? G.opp.w : 2, G.opp && Number.isInteger(G.opp.sk) ? G.opp.sk : 0);
    scene.add(model.g); orbFx([x, y + 1, z], HEROES[hi].col, 0.9, 0.35, 0.5); spark([x, y + 1, z], 16, HEROES[hi].acc, 3, 0.4, 0.05, 1);
    G.decoys.push({ owner, model, yaw, e: { x, y, z, vx: 0, vy: 0, vz: 0, ground: true, r: CFG.rad, h: CFG.hStand }, t: 0, life: 4.2, gone: false });
  } else if (t === 11) {
    const x = e[2], y = e[3], z = e[4]; if (![x, y, z].every(fin)) return;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 6, 64), new THREE.MeshBasicMaterial({ color: C('#ffc929'), transparent: true, toneMapped: false }));
    ring.rotation.x = Math.PI / 2; ring.position.set(x, y + 0.6, z); scene.add(ring);
    anim(1.2, k => { ring.scale.setScalar(1 + k * 29); ring.material.opacity = 1 - k; }, () => { scene.remove(ring); ring.geometry.dispose(); });
    const stuck = new THREE.Mesh(capsule(0.34, 0.012), new THREE.MeshStandardMaterial({ color: C('#ffc929'), emissive: C('#ffc929'), emissiveIntensity: 1.4 }));
    stuck.position.set(x, y + 0.45, z); stuck.rotation.z = 0.5; scene.add(stuck); anim(3, () => {}, () => scene.remove(stuck));
    pillarFx([x, y, z], '#ffc929', 0.5, 9, 1.0, 0.5); ringFx([x, y + 0.05, z], '#fff2b0', 5, 0.7); swirlFx([x, y, z], '#ffe27a', 14, 0.7, 3, 0.9);
    if (owner === 'me') screenFx('#ffc929', 0.6, 0.5);
    AU.pop([x, y + 1, z]);
    if (owner === 'me') {
      if (G.oppPos && Math.hypot(G.oppPos[0] - x, G.oppPos[2] - z) < 30 && oppPresent() && !G.opp.dead) { G.revealT = 3; toast('Enemy revealed', 1.6); AU.ping(1600); }
      else toast('No enemy within 30 m', 1.6);
    } else if (Math.hypot(P.x - x, P.z - z) < 30) { toast('You were revealed by a Seeker Pulse', 2); AU.ping(500); }
  }
  else if (t === 12) {
    const kind = FXK[e[2]], p = [e[3], e[4], e[5]], q = e.length >= 9 ? [e[6], e[7], e[8]] : null;
    if (!kind || !p.every(fin) || (q && !q.every(fin))) return;
    const hi = owner === 'me' ? G.hero : (G.opp && HEROES[G.opp.h] ? G.opp.h : 0);
    abilityFx(kind, p, hi, q, owner === 'me');
    if (owner !== 'me') { if (kind === 'blink' || kind === 'dash' || kind === 'updraft') AU.whoosh(p); else if (kind === 'mend') AU.ping(980); }
  }
}
function removeMine(i) { const m = G.mines[i]; scene.remove(m.mesh); G.mines.splice(i, 1); }
function popDecoy(dc) {
  dc.gone = true; spark([dc.e.x, dc.e.y + 1, dc.e.z], 20, HEROES[dc.model.hi].col, 4, 0.5, 0.06, 2);
  scene.remove(dc.model.g); AU.pop([dc.e.x, dc.e.y + 1, dc.e.z]);
}
function detonate(u) {
  const [x, y, z] = u.sim.end, p = [x, y, z];
  if (u.type === 2) {
    const zone = { type: 'shock', x, y, z, t: 0, life: 0.5, owner: u.owner, meshes: [] }; G.zones.push(zone);
    spark(p, 10, '#ffd23c', 3, 0.5, 0.04, 0); arcFx(p, '#ffe066', 1.4, 5, 0.5); orbFx(p, '#ffd23c', 0.5, 0.5, 0.5);
  } else if (u.type === 3) {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(3.2, 28), new THREE.MeshBasicMaterial({ color: C('#ff7a1a'), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    disc.rotation.x = -Math.PI / 2; disc.position.set(x, y + 0.04, z); scene.add(disc);
    G.zones.push({ type: 'fire', x, y, z, r: 3.2, t: 0, life: 4.5, owner: u.owner, meshes: [disc] }); AU.boom(p);
    ringFx([x, y + 0.06, z], '#ff8a1f', 3.6, 0.55); pillarFx(p, '#ff7a1a', 0.9, 3.2, 0.6, 0.5); spark(p, 28, '#ffb347', 6, 0.6, 0.06, 6); flareFx([x, y + 0.4, z], '#ff9a3c', 3, 0.35);
  } else if (u.type === 4 || u.type === 7) {
    const dur = u.type === 4 ? 2.2 : 1.6;
    for (const v of everyone()) {
      if (!v.alive() && G.phase !== 'wait') continue;
      const eye = v.eye(), dir = v.dir(), dx = x - eye[0], dy = y - eye[1], dz = z - eye[2], dist = Math.hypot(dx, dy, dz);
      if (dist > 45 || !losClear(eye, p)) continue;
      const dot = (dx * dir[0] + dy * dir[1] + dz * dir[2]) / Math.max(dist, 0.01);
      if (dot > 0.25) v.blind(dur * (0.6 + 0.4 * dot)); else if (dot > -0.3) v.blind(0.45);
    }
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.4, 12, 8), new THREE.MeshBasicMaterial({ color: C('#ffffff'), transparent: true, toneMapped: false }));
    s.position.set(x, y, z); scene.add(s);
    anim(0.3, k => { s.scale.setScalar(1 + k * 5); s.material.opacity = 1 - k; }, () => { scene.remove(s); s.geometry.dispose(); });
    fxLight(p, 8, '#ffffff', 0.3); AU.pop(p);
    flareFx(p, u.type === 4 ? '#fff6d8' : '#e2b8ff', 6, 0.4); ringFx(p, u.type === 4 ? '#ffffff' : '#d59bff', 3, 0.35, { face: [0, 0, 1] }); spark(p, 16, u.type === 4 ? '#fff2c8' : '#d59bff', 5, 0.35, 0.04, 0);
  } else if (u.type === 5) {
    const r = 4.2, mats = [], meshes = [];
    const mat = new THREE.MeshStandardMaterial({ color: C('#c7cfe6'), roughness: 1, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
    mats.push(mat);
    const offs = [[0, 0, 0, 1], [0.45, 0.2, 0, 0.62], [-0.45, 0.1, 0.2, 0.6], [0, 0.35, 0.45, 0.6], [0.1, -0.1, -0.5, 0.62], [0, 0.6, 0, 0.55]];
    for (const o of offs) { const m = new THREE.Mesh(new THREE.SphereGeometry(r * o[3], 22, 16), mat); m.position.set(x + o[0] * r, y + 1.2 + o[1] * r, z + o[2] * r); scene.add(m); meshes.push(m); }
    const sm = { x, y: y + 1.2, z, r: r * 0.95 }; WORLD.smokes.push(sm);
    for (const m of meshes) m.scale.setScalar(0.2);
    G.zones.push({ type: 'smoke', x, y, z, r, t: 0, life: 14, owner: u.owner, meshes, mat, sm }); AU.hiss(p);
    ringFx([x, y + 0.06, z], '#8ea6ff', 4.6, 0.7); spark([x, y + 0.6, z], 20, '#c7cfe6', 4, 0.7, 0.07, -0.5);
  } else if (u.type === 6) {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(4.5, 32), new THREE.MeshStandardMaterial({ color: C('#3b2a5c'), roughness: 0.15, metalness: 0.4, transparent: true, opacity: 0.85, emissive: C('#4b2aa0'), emissiveIntensity: 0.35, depthWrite: false }));
    disc.rotation.x = -Math.PI / 2; disc.position.set(x, y + 0.03, z); scene.add(disc);
    const swirl = [disc];
    for (let i = 0; i < 3; i++) { const rg = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 48), aMat('#a98bff', 0.5)); rg.rotation.x = -Math.PI / 2; rg.position.set(x, y + 0.05 + i * 0.002, z); scene.add(rg); swirl.push(rg); }
    G.zones.push({ type: 'tar', x, y, z, r: 4.5, t: 0, life: 7, owner: u.owner, meshes: swirl }); AU.hiss(p);
    ringFx([x, y + 0.06, z], '#7b5cff', 4.8, 0.5);
  }
}
function inZone(v, z, r) { const p = v.pos(); return Math.hypot(p[0] - z.x, p[2] - z.z) < r && Math.abs(p[1] - z.y) < 1.7; }
function updateUtils(dt) {
  for (let i = G.utils.length - 1; i >= 0; i--) {
    const u = G.utils[i]; u.t += dt; const pts = u.sim.pts;
    while (u.seg < pts.length - 2 && pts[u.seg + 1][3] <= u.t) u.seg++;
    const a = pts[u.seg], b = pts[Math.min(u.seg + 1, pts.length - 1)];
    const k = b[3] > a[3] ? clamp((u.t - a[3]) / (b[3] - a[3]), 0, 1) : 1;
    const px = u.mesh.position.x, py = u.mesh.position.y, pz = u.mesh.position.z;
    u.mesh.position.set(lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k));
    if (UT[u.type].bolt) { const m = u.mesh.position; if (Math.hypot(m.x - px, m.y - py, m.z - pz) > 1e-4) u.mesh.lookAt(2 * m.x - px, 2 * m.y - py, 2 * m.z - pz); }
    else u.mesh.rotation.x += dt * 14;
    u.trailT -= dt;
    if (u.trailT <= 0) { u.trailT = 0.025; const mp = u.mesh.position; spark([mp.x, mp.y, mp.z], 1, UT[u.type].color, 0.25, 0.4, 0.04, 0); }
    if (u.t >= u.sim.t) { scene.remove(u.mesh); u.mesh.geometry.dispose(); for (const c of u.mesh.children) c.material.dispose(); G.utils.splice(i, 1); detonate(u); }
  }
  let fireNear = null, fireD = 1e9;
  for (let i = G.zones.length - 1; i >= 0; i--) {
    const z = G.zones[i]; z.t += dt;
    if (z.type === 'shock' && z.t >= z.life) {
      for (const v of enemiesOf(z.owner)) {
        if (!v.alive()) continue;
        const p = v.pos(), d = Math.hypot(p[0] - z.x, p[1] + 0.9 - z.y, p[2] - z.z);
        if (d < 3.6) v.damage(70 * (1 - 0.55 * d / 3.6), 'Arc Dart');
      }
      const s = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: C('#ffe066'), transparent: true, toneMapped: false, depthWrite: false }));
      s.position.set(z.x, z.y + 0.3, z.z); scene.add(s);
      anim(0.35, k => { s.scale.setScalar(0.3 + k * 3.6); s.material.opacity = 0.8 * (1 - k); }, () => { scene.remove(s); s.geometry.dispose(); });
      fxLight([z.x, z.y, z.z], 7, '#ffd23c', 0.35); spark([z.x, z.y + 0.3, z.z], 24, '#ffd23c', 7, 0.5, 0.05); AU.boom([z.x, z.y, z.z]);
      arcFx([z.x, z.y + 0.3, z.z], '#fff3a0', 3.6, 8, 0.45); ringFx([z.x, z.y + 0.06, z.z], '#ffd23c', 3.8, 0.45);
      G.zones.splice(i, 1); continue;
    }
    if (z.type === 'fire') {
      for (const v of enemiesOf(z.owner)) if (v.alive() && inZone(v, z, z.r)) v.damage(55 * dt, 'Magma Pot');
      if (Math.random() < dt * 40) spark([z.x + rnd(-1, 1) * z.r * 0.7, z.y + 0.1, z.z + rnd(-1, 1) * z.r * 0.7], 1, Math.random() < 0.5 ? '#ffb347' : '#ff5a1a', 1.2, 0.7, 0.07, -3);
      z.meshes[0].material.opacity = 0.45 + Math.sin(z.t * 30) * 0.08 + Math.random() * 0.05;
      const d = Math.hypot(camera.position.x - z.x, camera.position.z - z.z); if (d < fireD) { fireD = d; fireNear = z; }
    }
    if (z.type === 'tar') {
      for (const v of enemiesOf(z.owner)) if (v.alive() && inZone(v, z, z.r)) v.slow(0.25);
      const fade = clamp((z.life - z.t) / 0.8, 0, 1);
      for (let j = 1; j < z.meshes.length; j++) { const u = (z.t * 0.55 + j / 3) % 1, m = z.meshes[j]; m.scale.setScalar(z.r * (1 - u) + 0.15); m.material.opacity = 0.55 * Math.sin(u * Math.PI) * fade; }
      z.meshes[0].material.opacity = 0.85 * fade;
    }
    if (z.type === 'smoke') {
      const fadeIn = clamp(z.t / 0.6, 0, 1), fadeOut = clamp((z.life - z.t) / 1.2, 0, 1);
      z.mat.opacity = 0.97 * Math.min(fadeIn, fadeOut);
      z.sm.r = z.r * 0.95 * Math.min(1, fadeOut + 0.2);
      const grow = 0.2 + 0.8 * easeO(z.t / 0.9);
      for (const m of z.meshes) { m.rotation.y += dt * 0.1; m.scale.setScalar(grow); }
    }
    if (z.t >= z.life) {
      for (const m of z.meshes) { scene.remove(m); m.geometry.dispose(); }
      if (z.sm) WORLD.smokes.splice(WORLD.smokes.indexOf(z.sm), 1);
      G.zones.splice(i, 1);
    }
  }
  if (fireNear) { lFire.position.set(fireNear.x, fireNear.y + 0.8, fireNear.z); lFire.intensity = 2.2 + Math.random() * 0.8; } else lFire.intensity = 0;
  for (let i = G.walls.length - 1; i >= 0; i--) {
    const w = G.walls[i]; w.t += dt;
    w.mesh.scale.y = Math.min(1, w.t / 0.3); w.mesh.position.y = w.box.min[1] + (w.box.max[1] - w.box.min[1]) * w.mesh.scale.y / 2;
    if (w.t > w.life) { scene.remove(w.mesh); w.mesh.geometry.dispose(); WORLD.dyn.splice(WORLD.dyn.indexOf(w.box), 1); rebuildSolids(); G.walls.splice(i, 1); }
  }
  for (let i = G.mines.length - 1; i >= 0; i--) {
    const m = G.mines[i]; m.t += dt;
    m.lamp.visible = Math.sin(m.t * 8) > 0;
    if (m.t < 1) continue;
    if (m.owner === 'opp') {
      if (meV.alive() && Math.hypot(P.x - m.x, P.z - m.z) < 2.2 && Math.abs(P.y - m.y) < 1.6) {
        pushOut('trig', [m.id]); removeMine(i);
        meDamage(50, 'Tripwire', 0, null); P.slowT = Math.max(P.slowT, 2); toast('Tripwire! You are revealed', 2); AU.boom([m.x, m.y, m.z]);
      }
    } else if (G.bot && G.bot.victim.alive()) {
      const b = G.bot.e;
      if (Math.hypot(b.x - m.x, b.z - m.z) < 2.2 && Math.abs(b.y - m.y) < 1.6) {
        removeMine(i); G.bot.victim.damage(50, 'Tripwire'); G.bot.victim.slow(2); G.revealT = 2.5; toast('Tripwire caught them', 1.8); AU.boom([m.x, m.y, m.z]);
      }
    }
  }
  for (let i = G.decoys.length - 1; i >= 0; i--) {
    const d = G.decoys[i]; d.t += dt;
    if (d.gone || d.t > d.life) {
      if (!d.gone) { spark([d.e.x, d.e.y + 1, d.e.z], 12, HEROES[d.model.hi].col, 3, 0.4, 0.05, 1); scene.remove(d.model.g); }
      disposeTree(d.model.g); G.decoys.splice(i, 1); continue;
    }
    d.e.vx = -Math.sin(d.yaw) * 5; d.e.vz = -Math.cos(d.yaw) * 5; moveBody(d.e, dt);
    poseHero(d.model, dt, { x: d.e.x, y: d.e.y, z: d.e.z, yaw: d.yaw, pitch: 0, c: 0, speed: 5, dead: false });
    d.stepAcc = (d.stepAcc || 0) + 5 * dt; if (d.stepAcc > 2.3 && d.owner === 'opp') { d.stepAcc = 0; AU.step([d.e.x, d.e.y, d.e.z], 0.5); }
  }
}

/* ================= opponent ================= */
let OM = null;
function interp() {
  const buf = G.buf; if (!buf.length) return null;
  const rt = performance.now() - G.delay;
  let i = buf.length - 1; while (i > 0 && buf[i].t > rt) i--;
  const a = buf[i], b = buf[Math.min(i + 1, buf.length - 1)];
  if (a === b || rt <= a.t) return a;
  const k = clamp((rt - a.t) / Math.max(1, b.t - a.t), 0, 1);
  if (Math.hypot(b.x - a.x, b.z - a.z) > 4) return k < 0.5 ? a : b;
  return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), z: lerp(a.z, b.z, k), yaw: a.yaw + wrapA(b.yaw - a.yaw) * k, pitch: lerp(a.pitch, b.pitch, k), c: lerp(a.c, b.c, k) };
}
function updateOpp(dt) {
  const s = G.opp;
  if (!oppPresent()) { if (OM) OM.g.visible = false; G.oppPos = null; G.oppVis = false; return; }
  const hi = Number.isInteger(s.h) && HEROES[s.h] ? s.h : 0;
  if (!OM || OM.hi !== hi) { if (OM) { scene.remove(OM.g); disposeTree(OM.g); } OM = buildHero(hi); scene.add(OM.g); }
  const w = Number.isInteger(s.w) && WEAPONS[s.w] ? s.w : 2;
  setHeroGun(OM, w, Number.isInteger(s.sk) ? s.sk : 0);
  const q = interp(); if (!q) { OM.g.visible = false; return; }
  const prev = G.oppPos;
  const speed = prev ? Math.min(12, Math.hypot(q.x - prev[0], q.z - prev[2]) / Math.max(dt, 1e-3)) : 0;
  G.oppSpeed = damp(G.oppSpeed || 0, speed, 12, dt);
  G.oppPos = [q.x, q.y, q.z]; G.oppC = q.c; G.oppYaw = q.yaw;
  OM.g.visible = true;
  poseHero(OM, dt, { x: q.x, y: q.y, z: q.z, yaw: q.yaw, pitch: q.pitch, c: q.c, speed: G.oppSpeed, dead: !!s.dead, rl: fin(s.rl) ? clamp(s.rl, 0, 1) : 0 });
  if (OM.flashT > 0) { OM.flashT -= dt; if (OM.flashT <= 0 && OM.flash) OM.flash.visible = false; }
  // footsteps you can hear through walls
  if (!s.dead && G.oppSpeed > 4.3 && q.y < 3.5) { G.oppStep = (G.oppStep || 0) + G.oppSpeed * dt; if (G.oppStep > 2.3) { G.oppStep = 0; AU.step([q.x, q.y, q.z], 0.9); } }
  const chest = [q.x, q.y + 1.2 - 0.4 * q.c, q.z];
  G.oppVis = !s.dead && !s.ck && losClear([camera.position.x, camera.position.y, camera.position.z], chest);
  setLook(OM, !!s.ck && !s.dead, G.revealT > 0 && !s.dead);
}

/* ================= camera, viewmodel, HUD ================= */
function updateCamera(dt) {
  const W = curW();
  const eye = eyePos(); eye[1] = P.viewY + eyeH() - P.landK * 0.06;
  if (P.dead) { eye[1] = P.viewY + damp(eyeH(), 0.45, 1, Math.min(P.deadT, 3)); }
  camera.position.set(eye[0], eye[1], eye[2]);
  camera.rotation.set(aimPitch(), aimYaw(), P.dead ? Math.min(0.35, P.deadT * 0.4) : 0);
  if (P.mantle) camera.rotation.x -= 0.05 * Math.sin(clamp(P.mantle.t / P.mantle.dur, 0, 1) * Math.PI);
  if (G.shake > 0) { G.shake = Math.max(0, G.shake - dt * 1.3); camera.rotation.x += rnd(-1, 1) * 0.02 * G.shake; camera.rotation.y += rnd(-1, 1) * 0.02 * G.shake; }
  G.fovKick = damp(G.fovKick || 0, 0, 5, dt);
  const wantFov = (P.ads ? SET.fov * zoomOf(W) : SET.fov) + G.fovKick;
  const nf = damp(camera.fov, wantFov, P.ads && W.optic === 'scope' ? 24 : 16, dt);
  if (Math.abs(nf - camera.fov) > 0.01) { camera.fov = nf; camera.updateProjectionMatrix(); }
  sky.position.copy(camera.position);
  const d = aimDir(); AU.lis(eye[0], eye[1], eye[2], d[0], d[1], d[2]);
}
const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
function zoomOf(W) { return W.zoom2 && G.zoom2 ? W.zoom2 : W.zoom || 0.82; }
function isScope(W) { return W.optic === 'scope' || W.optic === 'mid'; }
function scopedView() { return isScope(curW()) && P.adsK > 0.78 && !P.dead; }
// inspect keyframes: [time, rx, ry, rz, x, y, z]
const INSPECT = [[0, 0, 0, 0, 0, 0, 0], [0.45, 0.22, 0.95, 0.4, -0.1, 0.04, 0.09], [1.25, 0.18, 1.05, 0.32, -0.1, 0.05, 0.09], [1.7, 0.55, -0.45, -0.22, -0.04, 0.06, 0.05], [2.3, 0.5, -0.55, -0.26, -0.04, 0.06, 0.05], [2.75, 0, 0, 0, 0, 0, 0]];
const _ip = [0, 0, 0, 0, 0, 0];
function inspectPose(t) {
  for (let i = 0; i < INSPECT.length - 1; i++) {
    const a = INSPECT[i], b = INSPECT[i + 1];
    if (t <= b[0]) { const k = smooth((t - a[0]) / (b[0] - a[0])); for (let j = 1; j < 7; j++) _ip[j - 1] = lerp(a[j], b[j], k); return _ip; }
  }
  _ip.fill(0); return _ip;
}
function startInspect() { if (!VM || P.dead || P.reloadT > 0 || P.switchT > 0 || P.ads || G.buyOpen) return; VM.insp = 0; }
const _vg = new THREE.Vector3(), _vl = new THREE.Vector3(), _vm = new THREE.Vector3();
function updateVM(dt) {
  if (!VM) return;
  const W = curW(), gun = VM.gun, sl = P.weps[P.slot];
  VM.sx = damp(VM.sx, clamp(-G.mdx * 0.00035, -0.05, 0.05), 9, dt);
  VM.sy = damp(VM.sy, clamp(G.mdy * 0.00035, -0.04, 0.04), 9, dt);
  G.mdx = 0; G.mdy = 0;
  const sp = Math.hypot(P.vx, P.vz);
  VM.bob += dt * sp * 1.9; VM.bobA = damp(VM.bobA, P.ground ? Math.min(sp / 6, 1) : 0.15, 8, dt);
  VM.kick = damp(VM.kick, 0, 16, dt);
  const ads = P.adsK, k = VM.kick, t = G.time;
  const p = VM.root.position;
  p.copy(VM.base);
  p.x += VM.sx + Math.sin(VM.bob) * 0.012 * VM.bobA;
  p.y += VM.sy - Math.abs(Math.cos(VM.bob)) * 0.012 * VM.bobA - P.landK * 0.05 + Math.sin(t * 1.7) * 0.002;
  p.lerp(VM.adsP, ads);
  p.z += k * (0.06 - 0.03 * ads);
  const calm = 1 - 0.85 * ads;
  let rx = k * (0.1 - 0.06 * ads) + (-VM.sy * 1.5 + Math.sin(t * 1.3) * 0.004) * calm, rz = (-VM.sx * 1.2 + (P.ground ? 0 : 0.05)) * calm, ry = VM.sx * 0.6 * calm;
  if (gun.melee) {
    rx += 0.35; rz -= 0.15; ry += 0.1;
    if (VM.swing >= 0) {
      VM.swing += dt / (VM.swingK === 'stab' ? 0.55 : 0.34);
      if (VM.swing >= 1) VM.swing = -1;
      else {
        const u = VM.swing, w = smooth(u / 0.22) * (1 - smooth((u - 0.22) / 0.15)), kk = smooth((u - 0.2) / 0.18) * (1 - smooth((u - 0.55) / 0.45)), sd = VM.swingSide;
        if (VM.swingK === 'stab') { p.z += 0.08 * w - 0.3 * kk; p.x -= 0.08 * kk; p.y += 0.03 * w + 0.03 * kk; rx += 0.3 * w - 0.55 * kk; }
        else { p.x += sd * (0.1 * w - 0.22 * kk); p.y += 0.06 * w - 0.04 * kk; p.z -= 0.06 * kk; ry += sd * (-0.5 * w + 0.9 * kk); rz += sd * (-0.7 * w + 1.0 * kk); rx += 0.2 * w - 0.4 * kk; }
      }
    }
  }
  // mantling: gun tips away while the free hand grabs the ledge
  let mk = 0;
  if (P.mantle) { mk = Math.sin(clamp(P.mantle.t / P.mantle.dur, 0, 1) * Math.PI); p.y -= 0.1 * mk; rx -= 0.3 * mk; rz -= 0.3 * mk; p.x += 0.03 * mk; }
  // casting: gun dips, the off hand pushes out a glowing orb
  let cast = 0;
  if (VM.cast >= 0) { VM.cast += dt / 0.55; if (VM.cast >= 1) VM.cast = -1; else { cast = Math.sin(VM.cast * Math.PI); p.y -= 0.06 * cast; rz -= 0.28 * cast; rx += 0.12 * cast; p.x += 0.04 * cast; } }
  // draw: the gun swings up from below
  if (P.switchT > 0) { const d = smooth(P.switchT / 0.32); p.y -= 0.3 * d; rx -= 0.9 * d; rz += 0.4 * d; }
  // reload: tilt, drop the mag, seat a new one, slap
  let q = -1;
  if (P.reloadT > 0) {
    q = clamp(1 - P.reloadT / W.reload, 0, 1);
    const c = smooth(q / 0.15) * smooth((1 - q) / 0.12);
    rx += 0.2 * c; rz += 0.55 * c; ry += 0.12 * c; p.y -= 0.05 * c; p.x -= 0.03 * c;
    if (q > 0.72 && q < 0.8) { const s = Math.sin((q - 0.72) / 0.08 * Math.PI); rx += 0.07 * s; p.y += 0.012 * s; }
  }
  // inspect
  if (VM.insp >= 0) {
    if (P.ads || G.lmb || P.reloadT > 0 || P.switchT > 0 || P.dead) VM.insp = -1;
    else { VM.insp += dt; const o = inspectPose(VM.insp); rx += o[0]; ry += o[1]; rz += o[2]; p.x += o[3]; p.y += o[4]; p.z += o[5]; if (VM.insp > 2.75) VM.insp = -1; }
  }
  let bolt = 0;
  if (W.scope && P.boltT > 0) { bolt = Math.sin(clamp(1 - P.boltT / W.rate, 0, 1) * Math.PI); rz += 0.25 * bolt; p.y -= 0.03 * bolt; }
  let aw = 0;
  if (VM.aw && VM.awT >= 0) {
    VM.awT += dt / 0.95; if (VM.awT >= 1) VM.awT = -1;
    else { const u = VM.awT; aw = smooth(u / 0.22) * (1 - smooth((u - 0.72) / 0.28)); p.y -= 0.34 * aw; rx -= 0.8 * aw; }
  }
  // planting or defusing: the gun lowers while your hands work on the bomb
  G.actK = damp(G.actK || 0, ACT.k ? 1 : 0, 10, dt); p.y -= 0.24 * G.actK; rx -= 0.6 * G.actK;
  VM.root.rotation.set(rx, ry, rz);
  // moving parts
  if (gun.model === 'shotgun') {
    if (VM.pumpT >= 0) { VM.pumpT += dt / 0.6; if (VM.pumpT > 1) VM.pumpT = -1; }
    let pk = VM.pumpT >= 0 ? Math.sin(clamp((VM.pumpT - 0.25) / 0.75, 0, 1) * Math.PI) : 0;
    if (q > 0.86) pk = Math.max(pk, Math.sin(clamp((q - 0.86) / 0.12, 0, 1) * Math.PI));
    gun.pump.position.z = gun.magP.z + 0.09 * pk;
  } else if (gun.mag && gun.magP && gun.model !== 'revolver') {
    let off = 0;
    if (q >= 0) { if (q > 0.15 && q < 0.42) off = -0.38 * smooth((q - 0.15) / 0.27); else if (q >= 0.42 && q < 0.5) off = -0.38; else if (q >= 0.5 && q < 0.72) off = -0.38 * (1 - smooth((q - 0.5) / 0.22)); }
    gun.mag.position.set(gun.magP.x, gun.magP.y + off, gun.magP.z - off * 0.12);
  }
  VM.slideK = damp(VM.slideK, gun.pist && sl.ammo === 0 && q < 0.8 ? 1 : 0, 22, dt);
  if (gun.slide && gun.pist) gun.slide.position.z = gun.slideP.z + 0.035 * VM.slideK;
  if (gun.model === 'revolver' && gun.mag) {
    const sw = q >= 0 ? smooth(q / 0.18) * smooth((0.85 - q) / 0.12) : 0;
    VM.cyl = damp(VM.cyl, VM.cylT, 18, dt);
    gun.mag.position.set(gun.magP.x - 0.045 * sw, gun.magP.y - 0.01 * sw, gun.magP.z); gun.mag.rotation.set(0, 0, 0.9 * sw + VM.cyl);
  }
  if (gun.slide && gun.model === 'sniper') { gun.slide.rotation.z = 1.1 * smooth(bolt * 2); gun.slide.position.z = gun.slideP.z + 0.07 * smooth(bolt * 2 - 1); }
  // hands follow the gun
  VM.root.updateMatrixWorld(true);
  gun.grip.getWorldPosition(_vg);
  if (bolt > 0 && gun.bolt) { gun.bolt.getWorldPosition(_vm); _vg.lerp(_vm, smooth(bolt * 1.6)); }
  gun.fore.getWorldPosition(_vl);
  if (q >= 0 && gun.magHand) {
    gun.magHand.getWorldPosition(_vm);
    const w = gun.model === 'shotgun' ? (q > 0.1 && q < 0.85 ? Math.abs(Math.sin((q - 0.1) / 0.75 * Math.PI * 3)) : 0) : smooth((q - 0.08) / 0.08) * smooth((0.82 - q) / 0.08);
    _vl.lerp(_vm, w);
  }
  if (gun.melee) _vl.set(-0.3, -0.42, -0.22);
  if (mk > 0) { _vm.set(-0.2, -0.24 + 0.08 * mk, -0.46); _vl.lerp(_vm, mk); }
  if (cast > 0) {
    const u = VM.cast, reach = VM.castThrow ? smooth(u / 0.45) * (1 - smooth((u - 0.75) / 0.25)) : cast;
    _vm.set(-0.13 + 0.03 * reach, -0.1 + 0.06 * reach, -0.3 - 0.16 * reach); _vl.lerp(_vm, Math.min(1, cast * 1.7));
    VM.orb.visible = !VM.castThrow || u < 0.55; VM.orb.position.set(_vl.x + 0.01, _vl.y + 0.035, _vl.z - 0.03);
    VM.orb.scale.setScalar(0.014 + 0.016 * cast + 0.003 * Math.sin(t * 40)); VM.orb.material.opacity = Math.min(1, cast * 2);
  } else VM.orb.visible = false;
  const ck = P.cloakT > 0;
  if (VM.ck !== ck) { VM.ck = ck; for (const m of VM.mats) { const op = m.userData.op || 1; m.transparent = ck || op < 1; m.opacity = op * (ck ? 0.28 : 1); m.needsUpdate = true; } }
  if (VM.aw) {
    VM.aw.visible = aw > 0.01 && !P.dead && !scopedView();
    if (VM.aw.visible) {
      VM.awKick = damp(VM.awKick, 0, 9, dt);
      VM.aw.position.set(0.17 + VM.awOff[0] + VM.sx, -0.17 + VM.awOff[1] - 0.32 * (1 - aw) + VM.sy, -0.5 + VM.awOff[2] + 0.08 * VM.awKick);
      VM.aw.rotation.set(-0.6 * (1 - aw) + 0.16 * VM.awKick + 0.03, VM.awOff[0] ? 0.22 : 0.1, -0.05 * VM.awKick - 0.06);
      VM.aw.updateMatrixWorld(true);
      const w = Math.min(1, aw * 1.4);
      VM.awG.grip.getWorldPosition(_vm); _vg.lerp(_vm, w);
      VM.awG.fore.getWorldPosition(_vm); _vl.lerp(_vm, w);
      if (VM.awG.bolt) VM.awG.bolt.visible = !VM.awFired;
    }
  }
  solveArm(VM.armR, _vS.R, _vg, _vPole.R); solveArm(VM.armL, _vS.L, _vl, _vPole.L);
  if (VM.flashT > 0) { VM.flashT -= dt; if (VM.flashT <= 0) VM.flash.visible = false; }
  vmFlashLight.intensity = Math.max(0, vmFlashLight.intensity - dt * 50);
  VM.root.visible = VM.arms.visible = !P.dead && !scopedView();
}
const mctx = hud.mini.getContext('2d');
const mmBase = document.createElement('canvas'); mmBase.width = 200; mmBase.height = 128;
const MS = 1.64, MM = (x, z) => [100 + x * MS, 64 + z * MS];
function drawMiniBase() {
  const g = mmBase.getContext('2d'); g.clearRect(0, 0, 200, 128);
  g.fillStyle = THEMES[MAPS[MAP_I].theme].mini; g.fillRect(MM(-ARENA.x, 0)[0], MM(0, -ARENA.z)[1], 2 * ARENA.x * MS, 2 * ARENA.z * MS);
  for (const S of SITES) { const a = MM(S.x0, S.z0); g.fillStyle = 'rgba(255,90,60,.22)'; g.fillRect(a[0], a[1], (S.x1 - S.x0) * MS, (S.z1 - S.z0) * MS); }
  for (const b of BOXES) {
    if (b.kind === 'bound') continue;
    const a = MM(b.min[0], b.min[2]), c = MM(b.max[0], b.max[2]);
    g.fillStyle = b.kind === 'wall' ? 'rgba(244,239,230,.85)' : b.kind === 'plat' || b.kind === 'step' ? 'rgba(255,198,92,.6)' : 'rgba(244,239,230,.5)';
    g.fillRect(a[0], a[1], c[0] - a[0], c[1] - a[1]);
  }
  g.fillStyle = 'rgba(42,140,134,.9)'; g.font = '700 13px "Saira Condensed",sans-serif'; g.textAlign = 'center';
  g.fillStyle = 'rgba(255,120,90,.95)'; for (const S of SITES) { const c = MM(S.cx, S.cz); g.fillText(S.n, c[0], c[1] + 5); }
  g.fillStyle = THEMES[MAPS[MAP_I].theme].pad; for (const pd of PADS) { const c = MM(pd.x, pd.z); g.beginPath(); g.arc(c[0], c[1], 2.6, 0, TAU); g.fill(); }
}
function drawMini() {
  const g = mctx; g.clearRect(0, 0, 200, 128); g.drawImage(mmBase, 0, 0);
  for (const w of G.walls) { const a = MM(w.box.min[0], w.box.min[2]), c = MM(w.box.max[0], w.box.max[2]); g.fillStyle = '#9ff5e3'; g.fillRect(a[0], a[1], c[0] - a[0], c[1] - a[1]); }
  for (const z of G.zones) {
    const c = MM(z.x, z.z); g.beginPath(); g.arc(c[0], c[1], (z.r || 1) * 2.95, 0, TAU);
    g.fillStyle = z.type === 'smoke' ? 'rgba(199,207,230,.7)' : z.type === 'fire' ? 'rgba(255,122,26,.55)' : z.type === 'tar' ? 'rgba(123,92,255,.45)' : 'rgba(255,210,60,.5)'; g.fill();
  }
  if (BOMB.planted && !BOMB.defused) { const c = MM(BOMB.pos[0], BOMB.pos[2]); g.beginPath(); g.arc(c[0], c[1], 3.5 + 1.5 * (BOMB.flash || 0), 0, TAU); g.fillStyle = BOMB.exploded ? '#ff9a3a' : '#ff3b4e'; g.fill(); }
  for (const m of G.mines) { if (m.owner !== 'me') continue; const c = MM(m.x, m.z); g.fillStyle = '#7dffb2'; g.fillRect(c[0] - 2, c[1] - 2, 4, 4); }
  if (G.oppPos && (G.oppVis || G.revealT > 0) && G.opp && !G.opp.dead) {
    const c = MM(G.oppPos[0], G.oppPos[2]); g.beginPath(); g.arc(c[0], c[1], 4, 0, TAU); g.fillStyle = '#ff3b4e'; g.fill();
  }
  const c = MM(P.x, P.z), fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
  g.save(); g.translate(c[0], c[1]); g.rotate(Math.atan2(fz, fx)); g.beginPath(); g.moveTo(7, 0); g.lineTo(-4, 4); g.lineTo(-2, 0); g.lineTo(-4, -4); g.closePath();
  g.fillStyle = '#7dffb2'; g.fill(); g.restore();
}
function fmtT(s) { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
function updateHUD(dt) {
  const W = curW(), sl = P.weps[P.slot], H = HEROES[G.hero];
  setT(hud.hp, String(Math.ceil(P.hp))); hud.hpb.firstChild.style.width = clamp(P.hp, 0, 100) + '%';
  setT(hud.ar, Math.ceil(P.ar) + ' shield'); hud.arb.firstChild.style.width = clamp(P.ar, 0, 100) + '%';
  setT(hud.wn, W.name + ' · ' + W.kind);
  if (W.melee) { if (hud.mag._a !== -9) { hud.mag._a = -9; hud.mag._m = -9; hud.mag.textContent = '∞'; } }
  else if (hud.mag._a !== sl.ammo || hud.mag._m !== W.mag) { hud.mag._a = sl.ammo; hud.mag._m = W.mag; hud.mag.textContent = String(sl.ammo); const sm = document.createElement('small'); sm.textContent = '/ ' + W.mag; hud.mag.appendChild(sm); }
  hud.rl.firstChild.style.width = (P.reloadT > 0 ? (1 - P.reloadT / W.reload) * 100 : 0) + '%';
  for (const k of ['q', 'e']) {
    const el = hud['ab' + k]; if (!el) continue; const A = H[k];
    const pips = el.querySelectorAll('.pp i'); pips.forEach((p, i) => { p.className = i < P.ab[k] ? 'on' : ''; });
    el.classList.toggle('empty', P.ab[k] <= 0);
    el.querySelector('.cdv').style.width = (A.cd && P.ab[k] < A.c ? (1 - P.cd[k] / A.cd) * 100 : 0) + '%';
  }
  const opp = sameMatch() ? G.opp : null;
  setT(hud.scMe, String(opp ? opp.d | 0 : 0)); setT(hud.scOpp, String(G.myD));
  setT(hud.nmMe, G.name); setT(hud.nmOpp, oppPresent() ? oppName() : 'Waiting…');
  let rl = 'Warm-up', rt = '–', storm = false;
  if (G.phase === 'buy') { rl = 'Round ' + (G.lastR + 1) + ' · buy'; rt = fmtT(G.phaseT); }
  else if (G.phase === 'live') { rl = 'Round ' + (G.lastR + 1); if (BOMB.planted && !BOMB.defused && !BOMB.exploded) { storm = true; rt = 'Bomb ' + fmtT(BOMB.t); } else rt = fmtT(CFG.roundTime - G.liveT); }
  else if (G.phase === 'end') { rl = 'Round ' + (G.lastR) + ' over'; rt = fmtT(G.phaseT); }
  else if (G.phase === 'over') { rl = 'Match over'; rt = '–'; }
  setT(hud.rlabel, rl); setT(hud.rtime, rt); hud.rtime.classList.toggle('bomb', storm);
  // objective, plant/defuse progress and what the bomb key does here
  const playing = G.phase === 'buy' || G.phase === 'live', role = myRole();
  let obj = '';
  if (playing) obj = role === 'atk' ? (BOMB.planted ? (BOMB.defused ? 'Bomb defused' : 'Attack · guard the bomb') : 'Attack · plant at A or B') : (BOMB.planted ? (BOMB.defused ? 'Bomb defused' : 'Defend · defuse the bomb') : 'Defend · hold A and B');
  setT(hud.obj, obj); hud.obj.className = role;
  setO(hud.act, ACT.k ? 1 : 0);
  if (ACT.k) { setT(hud.actL, ACT.k === 1 ? 'Planting the bomb…' : 'Defusing…'); hud.actB.firstChild.style.width = clamp(ACT.p * 100, 0, 100) + '%'; }
  let hint = '', warn = false;
  if (G.phase === 'live' && !P.dead && !ACT.k) {
    if (role === 'atk' && !BOMB.planted && siteAt(P.x, P.z) >= 0) hint = 'Hold ' + kn('spike') + ' to plant the bomb';
    else if (role === 'def' && BOMB.planted && !BOMB.defused && !BOMB.exploded && Math.hypot(P.x - BOMB.pos[0], P.z - BOMB.pos[2]) < 1.7) hint = 'Hold ' + kn('spike') + ' to defuse';
    else if (opp && Array.isArray(opp.ac) && !opp.dead && !G.bot) { hint = opp.ac[0] === 1 ? oppName() + ' is planting the bomb!' : oppName() + ' is defusing!'; warn = true; }
  }
  setT(hud.hint, hint); hud.hint.classList.toggle('warn', warn); setO(hud.hint, hint ? 1 : 0);
  // status line
  let st = '';
  if (G.net && G.net.status) st = G.net.status;
  else if (G.phase === 'wait' && G.mode === 'duel') {
    if (oppPresent() && G.rematchReq) st = 'Waiting for ' + oppName() + ' to accept the rematch';
    else if (!oppPresent()) st = 'Waiting for your opponent. Code ' + (G.code || '') + ' · press Esc for the invite';
  }
  setT(hud.status, st);
  // crosshair
  const scoped = scopedView(), gap = Math.round(3 + clamp(curSpread(), 0, 8) * 3.2);
  if (hud.xh._g !== gap) {
    hud.xh._g = gap; const [t, b, l, r] = hud.xh.children;
    t.style.top = (-gap - 7) + 'px'; b.style.top = gap + 'px'; l.style.left = (-gap - 7) + 'px'; r.style.left = gap + 'px';
  }
  // aiming uses the gun's own sight, so the crosshair steps aside
  hud.xh.style.display = scoped || P.dead || P.adsK > 0.55 ? 'none' : '';
  if (W.scope && !P.dead) { for (let i = 0; i < 4; i++) hud.xh.children[i].style.display = 'none'; } else for (let i = 0; i < 4; i++) hud.xh.children[i].style.display = '';
  const sk = scoped ? clamp((P.adsK - 0.78) / 0.22, 0, 1) : 0;
  setO(hud.scope, scoped ? 0.35 + 0.65 * sk : 0); setO($('cloakv'), P.cloakT > 0 && !P.dead ? 1 : 0);
  if (scoped) {
    const mode = W.optic === 'mid' ? 'mid' : 'snipe';
    if (hud.scope._m !== mode) { hud.scope._m = mode; hud.scope.className = mode; }
    hud.scope.style.transform = 'translate(' + (VM ? VM.sx * -900 : 0).toFixed(1) + 'px,' + (VM ? VM.sy * 900 : 0).toFixed(1) + 'px) scale(' + (1.25 - 0.25 * sk).toFixed(3) + ')';
    const z = (Math.tan(SET.fov * Math.PI / 360) / Math.tan(SET.fov * zoomOf(W) * Math.PI / 360)).toFixed(1) + '×' + (W.zoom2 ? '  ·  scroll to zoom' : '');
    setT($('zl'), z);
  }
  hmT -= dt; setO(hud.hm, Math.max(0, hmT / 0.22));
  ddT -= dt; setO(hud.dd, clamp(ddT, 0, 1));
  bannerT -= dt; setO(hud.banner, clamp(bannerT * 3, 0, 1));
  toastT -= dt; setO(hud.toast, clamp(toastT * 4, 0, 1));
  setO(hud.flash, P.blindT > 0 ? clamp(P.blindT / Math.max(0.3, P.blindD * 0.35), 0, 1) : 0);
  setO(hud.hurt, clamp(P.hurtT * 2, 0, 0.9) + (P.hp < 30 && !P.dead ? 0.25 : 0));
  let inSmoke = 0; for (const s of WORLD.smokes) if (Math.hypot(camera.position.x - s.x, camera.position.y - s.y, camera.position.z - s.z) < s.r) inSmoke = 0.93;
  setO(hud.tint, inSmoke);
  setO(hud.storm, 0);
  setO(hud.deadv, P.dead ? 1 : 0);
  drawMini();
}

/* ================= input ================= */
/* actions and keybinds: every control is an action; SET.keys maps action -> key or mouse button code */
const ACTIONS = [
  ['fwd', 'Move forward', 'KeyW'], ['back', 'Move back', 'KeyS'], ['left', 'Strafe left', 'KeyA'], ['right', 'Strafe right', 'KeyD'],
  ['jump', 'Jump', 'Space'], ['crouch', 'Crouch', 'KeyC'], ['walk', 'Walk quietly', 'ShiftLeft'],
  ['fire', 'Fire', 'Mouse0'], ['aim', 'Aim / scope', 'Mouse2'], ['reload', 'Reload', 'KeyR'],
  ['prim', 'Primary weapon', 'Digit1'], ['side', 'Sidearm', 'Digit2'], ['knife', 'Knife', 'Digit3'], ['spike', 'Plant / defuse bomb (hold)', 'Digit4'], ['inspect', 'Inspect gun', 'KeyF'],
  ['q', 'Ability 1', 'KeyQ'], ['e', 'Ability 2', 'KeyE'], ['shop', 'Shop and agent swap', 'KeyB']
];
const A = {};
let CODE2ACT = {};
const keyOf = id => (typeof SET.keys[id] === 'string' && SET.keys[id]) || ACTIONS.find(a => a[0] === id)[2];
function rebuildBinds() { CODE2ACT = {}; for (const a of ACTIONS) CODE2ACT[keyOf(a[0])] = a[0]; }
rebuildBinds();
function keyName(code) {
  if (!code) return '–';
  const mouse = { Mouse0: 'Left click', Mouse1: 'Middle click', Mouse2: 'Right click', Mouse3: 'Mouse 4', Mouse4: 'Mouse 5' };
  if (mouse[code]) return mouse[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad\d$/.test(code)) return 'Num ' + code.slice(6);
  const named = { Space: 'Space', ShiftLeft: 'L-Shift', ShiftRight: 'R-Shift', ControlLeft: 'L-Ctrl', ControlRight: 'R-Ctrl', AltLeft: 'L-Alt', AltRight: 'R-Alt', Tab: 'Tab', CapsLock: 'Caps', Backquote: '`', Enter: 'Enter', Backspace: 'Backspace', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
  return named[code] || code.replace(/^(Key|Digit)/, '');
}
const kn = id => keyName(keyOf(id));
function clearInput() { for (const k in A) A[k] = false; G.lmb = G.rmb = false; G.semiLock = false; }
function inGame() { return G.phase !== 'menu'; }
function lock() {
  if (G.fallback) return;
  try { const p = cv.requestPointerLock(); if (p && p.catch) p.catch(() => onLockFail()); } catch (e) { onLockFail(); }
}
function onLockFail() {
  if (G.everLocked) { if (inGame() && G.phase !== 'over') { G.paused = false; showPause(); } return; }
  if (G.fallback) return; G.fallback = true; hidePause(); toast('Mouse lock is blocked here. Aim by moving the mouse; Esc pauses.', 4); }
document.addEventListener('pointerlockchange', () => {
  G.locked = document.pointerLockElement === cv;
  if (G.locked) { G.everLocked = true; G.leaving = false; hidePause(); }
  else if (inGame() && G.phase !== 'over' && !G.leaving && !G.buyOpen) showPause();
});
document.addEventListener('pointerlockerror', onLockFail);
function actDown(id) {
  A[id] = true;
  switch (id) {
    case 'fire': G.lmb = true; break;
    case 'aim': G.rmb = true; break;
    case 'jump': P.jumpBuf = 0.12; break;
    case 'reload': startReload(); break;
    case 'q': useAbility('q'); break;
    case 'e': useAbility('e'); break;
    case 'shop': openBuy(); break;
    case 'prim': switchSlot(1); break;
    case 'side': switchSlot(0); break;
    case 'knife': switchSlot(2); break;
    case 'inspect': startInspect(); break;
  }
}
function actUp(id) {
  A[id] = false;
  if (id === 'fire') { G.lmb = false; G.semiLock = false; }
  if (id === 'aim') G.rmb = false;
}
addEventListener('keydown', e => {
  const tag = e.target && e.target.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  if (!inGame()) return;
  const c = e.code, act = CODE2ACT[c];
  if (act || c === 'Tab' || c === 'Space') e.preventDefault();
  if (c === 'Escape' && G.buyOpen) { closeBuy(false); return; }
  if (c === 'Escape') { if (G.fallback && G.phase !== 'over') { if (G.paused) resume(); else showPause(); } return; }
  if (G.paused || G.phase === 'over') return;
  if (G.buyOpen) {
    if (e.repeat) return;
    if (act === 'shop') closeBuy(true);
    else if (/^Digit[1-9]$/.test(c)) { buyByKey(+c.slice(5)); }
    return;
  }
  if (!act || (e.repeat && A[act])) return;
  actDown(act);
});
addEventListener('keyup', e => { const act = CODE2ACT[e.code]; if (act) actUp(act); });
addEventListener('blur', clearInput);
cv.addEventListener('mousedown', e => {
  if (!inGame() || G.paused || G.buyOpen || G.phase === 'over') return;
  AU.init();
  if (!G.locked && !G.fallback) { lock(); return; }
  const act = CODE2ACT['Mouse' + e.button]; if (act) { e.preventDefault(); actDown(act); }
});
addEventListener('mouseup', e => { const act = CODE2ACT['Mouse' + e.button]; if (act) actUp(act); if (e.button > 2 && inGame()) e.preventDefault(); });
addEventListener('mousemove', e => {
  if (!inGame() || G.paused || G.buyOpen || G.phase === 'over' || !(G.locked || G.fallback)) return;
  const dx = clamp(e.movementX || 0, -300, 300), dy = clamp(e.movementY || 0, -300, 300);
  const k = SET.sens * 0.0022 * (camera.fov / SET.fov);
  P.yaw = wrapA(P.yaw - dx * k); P.pitch = clamp(P.pitch - dy * k, -1.5, 1.5);
  G.mdx += dx; G.mdy += dy;
});
cv.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('wheel', e => {
  if (!(inGame() && !G.paused && !G.buyOpen && G.phase !== 'over')) return;
  if (curW().zoom2 && P.ads) { G.zoom2 = !G.zoom2; AU.click(); return; } // sniper: scroll flips between two zoom levels
  switchSlot(P.slot === 1 ? 0 : 1);
}, { passive: true });
addEventListener('resize', () => {
  applyGfx();
  camera.aspect = vmCam.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); vmCam.updateProjectionMatrix();
});

/* ================= menus ================= */
const PORTRAITS = [];
function makePortraits() {
  let r;
  try { r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); } catch (e) { return; }
  r.setSize(200, 250, false); r.outputEncoding = THREE.sRGBEncoding; r.toneMapping = THREE.ACESFilmicToneMapping;
  const sc = new THREE.Scene(); sc.add(new THREE.HemisphereLight(C('#ffffff'), C('#5a4a3a'), 0.9));
  const dl = new THREE.DirectionalLight(C('#fff2e0'), 1.3); dl.position.set(1.5, 3, -3); sc.add(dl);
  const rim = new THREE.DirectionalLight(C('#9fd8ff'), 0.6); rim.position.set(-2, 2, 3); sc.add(rim);
  const cam = new THREE.PerspectiveCamera(30, 200 / 250, 0.1, 20); cam.position.set(0.7, 1.45, -2.4); cam.lookAt(0, 1.22, 0);
  for (let i = 0; i < HEROES.length; i++) {
    const m = buildHero(i); setHeroGun(m, 2, 0); poseHero(m, 0, { x: 0, y: 0, z: 0, yaw: -0.55, pitch: -0.4, c: 0, speed: 0, dead: false, rl: 0 }); sc.add(m.g);
    r.render(sc, cam); PORTRAITS[i] = r.domElement.toDataURL('image/png');
    sc.remove(m.g); disposeTree(m.g);
  }
  r.dispose(); if (r.forceContextLoss) r.forceContextLoss();
}
const BIO = {
  scarf: 'Rides the salt winds. Light on her feet, never where you aimed.',
  hood: 'Grows crystal from brine. Holds the line and patches the cracks.',
  visor: 'Reads the storm before it breaks. Finds you, then shocks you.',
  pads: 'Walks through the furnace vents. Burns every corner you hide in.',
  halo: 'A shape in the haze. Drifts above the floor and steps through shadow.',
  plates: 'Carved from the quarry wall. Slow, heavy and very hard to drop.',
  horns: 'Hunts from the edge of sight. Hexes your eyes, then vanishes.',
  cap: 'Never fights fair. Wires every doorway and sends a double first.'
};
/* live 3D preview of the selected agent in the menu, playing their own idle, walk and reload */
let HP = null;
function heroPreview() {
  if (HP) return HP;
  const c = document.createElement('canvas'); c.id = 'heroC'; c.setAttribute('aria-hidden', 'true');
  let r = null; try { r = new THREE.WebGLRenderer({ canvas: c, antialias: true, alpha: true }); } catch (e) { r = null; }
  HP = { c, r, m: null, i: -1, t: 0, spd: 0 };
  if (!r) return HP;
  r.setPixelRatio(previewRatio()); r.outputEncoding = THREE.sRGBEncoding; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.1;
  HP.sc = new THREE.Scene();
  HP.sc.add(new THREE.HemisphereLight(C('#ffffff'), C('#3a4a48'), 0.8));
  const k = new THREE.DirectionalLight(C('#fff2e0'), 1.35); k.position.set(-1.5, 3, -3); HP.sc.add(k);
  const rim = new THREE.DirectionalLight(C('#7fe0ff'), 1.1); rim.position.set(2, 2, 3); HP.sc.add(rim);
  const fl = new THREE.Mesh(new THREE.CircleGeometry(0.75, 40), new THREE.MeshBasicMaterial({ color: C('#000000'), transparent: true, opacity: 0.28 }));
  fl.rotation.x = -Math.PI / 2; fl.position.y = 0.002; HP.sc.add(fl);
  HP.cam = new THREE.PerspectiveCamera(26, 0.8, 0.1, 20); HP.cam.position.set(0.35, 1.25, -4.1); HP.cam.lookAt(0, 0.95, 0);
  return HP;
}
function setPreviewHero(i) {
  const h = heroPreview(); if (!h.r) return;
  if (h.m && h.i === i && h.m.w === SET.prim && h.m.sk === skinOf(SET.prim)) return;
  if (h.m) { h.sc.remove(h.m.g); disposeTree(h.m.g); h.m.mats.concat(h.m.gmats).forEach(m => m.dispose()); }
  h.m = buildHero(i); setHeroGun(h.m, SET.prim, skinOf(SET.prim)); h.sc.add(h.m.g); h.i = i; h.t = 0;
}
function heroPreviewTick(dt) {
  const h = HP; if (!h || !h.r || !h.m || $('menu').hidden || !h.c.isConnected) return;
  h.t += dt; const cyc = h.t % 11;
  h.spd = damp(h.spd, cyc > 4 && cyc < 7.5 ? 5.2 : 0, 4, dt);
  const rl = cyc > 8.6 && cyc < 10.6 ? (cyc - 8.6) / 2 : 0;
  poseHero(h.m, dt, { x: 0, y: 0, z: 0, yaw: 0.3 + Math.sin(h.t * 0.35) * 0.6, pitch: -0.12, c: 0, speed: h.spd, dead: false, rl });
  const c = h.c, w = c.clientWidth, ht = c.clientHeight, pr = h.r.getPixelRatio();
  if (w && ht && (c.width !== Math.round(w * pr) || c.height !== Math.round(ht * pr))) { h.r.setSize(w, ht, false); h.cam.aspect = w / ht; h.cam.updateProjectionMatrix(); }
  h.r.render(h.sc, h.cam);
}
function renderHeroes() {
  const box = $('heroes'); box.textContent = '';
  HEROES.forEach((H, i) => {
    const b = document.createElement('button'); b.className = 'hero' + (i === SET.hero ? ' on' : ''); b.style.setProperty('--hc', H.col);
    b.setAttribute('aria-pressed', i === SET.hero ? 'true' : 'false');
    if (PORTRAITS[i]) { const img = document.createElement('img'); img.src = PORTRAITS[i]; img.alt = ''; b.appendChild(img); }
    const s = document.createElement('span'); s.textContent = H.name; const sm = document.createElement('small'); sm.textContent = H.role; s.appendChild(sm); b.appendChild(s);
    b.addEventListener('click', () => { SET.hero = i; saveSet(); renderHeroes(); });
    box.appendChild(b);
  });
  const H = HEROES[SET.hero], info = $('heroInfo'); info.textContent = '';
  info.appendChild(heroPreview().c); setPreviewHero(SET.hero);
  const h4 = document.createElement('h4'); h4.textContent = H.name; const sm = document.createElement('small'); sm.textContent = H.role; h4.appendChild(sm); info.appendChild(h4);
  const bio = document.createElement('p'); bio.className = 'bio'; bio.textContent = BIO[H.gear] || ''; info.appendChild(bio);
  for (const k of ['q', 'e']) {
    const A = H[k], d = document.createElement('div'); d.className = 'abi';
    const b = document.createElement('b'); b.textContent = k.toUpperCase() + ' · ' + A.n + (A.c > 1 ? ' ×' + A.c : '');
    const p = document.createElement('p'); p.textContent = A.d; d.append(b, p); info.appendChild(d);
  }
}
function buildAbilityHUD() {
  const H = HEROES[G.hero], box = hud.abil; box.textContent = '';
  for (const k of ['q', 'e']) {
    const A = H[k], el = document.createElement('div'); el.className = 'ab'; el.style.setProperty('--hc', H.col);
    const kk = document.createElement('div'); kk.className = 'ak'; kk.textContent = kn(k);
    const n = document.createElement('div'); n.className = 'an'; n.textContent = A.n;
    const pp = document.createElement('div'); pp.className = 'pp'; for (let i = 0; i < A.c; i++) pp.appendChild(document.createElement('i'));
    const cd = document.createElement('div'); cd.className = 'cdv';
    el.append(kk, n, pp, cd); box.appendChild(el); hud['ab' + k] = el;
  }
  hud.vimg.src = PORTRAITS[G.hero] || ''; hud.vimg.parentElement.style.setProperty('--hc', H.col);
  setT(hud.vname, H.name + ' · ' + G.name);
  $('wk').textContent = kn('prim') + ' primary · ' + kn('side') + ' sidearm · ' + kn('knife') + ' knife · ' + kn('inspect') + ' inspect';
}
function makeCode() { const a = 'abcdefghjkmnpqrstuvwxyz23456789'; let s = 'duel-'; for (let i = 0; i < 5; i++) s += a[Math.floor(Math.random() * a.length)]; return s; }
const CODE_RE = /^duel-[a-z0-9]{4,10}$/;
function cleanCode(v) { v = String(v || '').trim().toLowerCase(); if (/^[a-z0-9]{4,10}$/.test(v)) v = 'duel-' + v; return CODE_RE.test(v) ? v : null; }
function makeNet(code) {
  if (/[?&]bc\b/.test(location.search)) return new BCNet(code);
  if (inArtifact()) return new RoomNet(code);
  return new PeerNet(code);
}
function inviteHTML(target) {
  target.textContent = '';
  if (G.mode !== 'duel' || !G.code) return;
  const box = document.createElement('div'); box.className = 'inv';
  const t = document.createElement('div'); t.textContent = 'Duel code'; const c = document.createElement('div'); c.className = 'code'; c.textContent = G.code;
  box.append(t, c);
  const copy = (txt, btn) => { try { navigator.clipboard.writeText(txt).then(() => { btn.textContent = 'Copied'; }, () => { btn.textContent = 'Copy blocked'; }); } catch (e) { btn.textContent = 'Copy blocked'; } };
  if (inArtifact()) {
    const p = document.createElement('div');
    p.textContent = 'Share this page with your friend (they need to be invited and signed in to Claude). When they open it, your duel shows under Duel a friend, or they can type the code.';
    const sh = document.createElement('claude-share');
    const b = document.createElement('button'); b.textContent = 'Copy code'; b.addEventListener('click', () => copy(G.code, b));
    box.append(p, sh, b);
  } else {
    const link = location.origin + location.pathname + location.search + '#' + G.code;
    const code = document.createElement('code'); code.textContent = link;
    const b = document.createElement('button'); b.textContent = 'Copy invite link'; b.addEventListener('click', () => copy(link, b));
    const p = document.createElement('div'); p.textContent = 'Send this link to your friend. Whoever opens it joins your duel.';
    box.append(p, code, b);
  }
  target.appendChild(box);
}
let lobby = null;
function advertise() {
  if (!lobby) return;
  const open = G.mode === 'duel' && G.code && !oppPresent() && G.phase !== 'menu' ? { c: G.code, n: G.name, h: G.hero } : null;
  const key = JSON.stringify(open);
  if (key !== G.adKey) { G.adKey = key; lobby.presence({ open }).catch(() => {}); }
}
function renderOpen(peers) {
  const box = $('open'); box.textContent = '';
  for (const p of peers) {
    if (p.sameTab) continue;
    const o = p.presence && p.presence.open; if (!o || typeof o !== 'object') continue;
    const code = cleanCode(o.c); if (!code) continue;
    const row = document.createElement('div'); row.className = 'od';
    const s = document.createElement('span'); s.textContent = (typeof o.n === 'string' ? o.n.slice(0, 16) : 'Someone') + ' is waiting · ' + (HEROES[o.h] ? HEROES[o.h].name : 'agent');
    const b = document.createElement('button'); b.textContent = 'Join'; b.addEventListener('click', () => startGame('duel', code));
    row.append(s, b); box.appendChild(row);
  }
}
async function startGame(mode, code, creator) {
  AU.init(); AU.setVol(SET.vol);
  const nm = $('name').value.trim().slice(0, 14); if (nm) { SET.name = nm; saveSet(); }
  G.name = SET.name; G.hero = SET.hero; G.mode = mode; G.code = code || null; G.creator = !!creator;
  if (G.net) { try { G.net.close(); } catch (e) { /* ignore */ } }
  G.net = null; G.bot = null;
  G.mi = 0; G.myD = 0; G.myDc = 0; G.lastR = 0; G.opp = null; G.oppSid = null; G.oppPos = null; G.buf.length = 0; G.rematchReq = false;
  G.out = { sh: [], hit: [], u: [], trig: [], bm: [] }; G.stats = { shots: 0, hits: 0, heads: 0, dmg: 0, kills: 0 }; G.revealT = 0; G.stormOn = false;
  clearWorldFx();
  $('menu').hidden = true; $('over').hidden = true; hud.hud.hidden = false; G.paused = false; G.leaving = false;
  buildAbilityHUD();
  resetPlayer(SPAWNS[0]);
  G.phase = 'wait'; enterWait();
  camera.fov = SET.fov; camera.updateProjectionMatrix();
  lock();
  if (mode === 'bot') {
    const bot = new Bot(SET.diff); bot.cb = onNetState; G.bot = bot; G.net = bot; G.delay = 35;
    banner('Practice', 'First to ' + CFG.win + ' rounds', 1.6);
  } else {
    try { if (location.hash.slice(1) !== code) location.hash = code; } catch (e) { /* ignore */ }
    G.delay = 110;
    const net = makeNet(code); net.cb = onNetState; G.net = net;
    banner('Duel ' + code, 'Waiting for your opponent', 2.2);
    try { await net.start(); }
    catch (err) { if (G.net === net) net.status = 'Could not connect: ' + (err && err.message ? err.message : 'network error'); }
    if (G.net !== net) { net.close(); }
  }
}
function leaveGame() {
  G.leaving = true;
  if (document.pointerLockElement) document.exitPointerLock();
  if (G.net) { try { G.net.close(); } catch (e) { /* ignore */ } }
  G.net = null; G.bot = null; G.opp = null; G.oppSid = null; G.oppPos = null; G.phase = 'menu'; G.paused = false; G.mode = null;
  if (OM) { scene.remove(OM.g); disposeTree(OM.g); OM = null; }
  clearWorldFx(); closeBuy();
  hud.hud.hidden = true; $('pause').hidden = true; $('over').hidden = true; $('menu').hidden = false;
  P.dead = false; P.blindT = 0; WORLD.barrier = false; rebuildSolids(); barrierMeshes.forEach(m => { m.visible = false; });
  for (const n of FX.nums) n.el.remove(); FX.nums = [];
  try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ }
  if (MAP_I !== SET.map) loadMap(SET.map);
  advertise(); checkInvite();
}
function showPause() {
  if (G.phase === 'over' || G.paused) return;
  G.paused = true; clearInput();
  $('setPause').appendChild($('settings')); inviteHTML($('inv2'));
  $('pause').hidden = false;
}
function hidePause() { if (!G.paused) return; G.paused = false; $('pause').hidden = true; $('setHome').appendChild($('settings')); }
function resume() { hidePause(); if (!G.fallback) lock(); }
function checkInvite() {
  const code = cleanCode(location.hash.slice(1));
  $('invite').hidden = !code; if (code) { $('invCode').textContent = code; $('code').value = code; }
}
/* ================= armory: gun skins with a 3D preview ================= */
let ARM = null;
function initArmory() {
  const c = $('armC'); let r = null;
  try { r = new THREE.WebGLRenderer({ canvas: c, antialias: true, alpha: true }); } catch (e) { r = null; }
  const a = { r, w: SET.prim, yaw: Math.PI / 2 + 0.35, tilt: 0.12, auto: true, gun: null, mats: [], open: false, drag: null };
  if (!r) return a;
  r.setPixelRatio(previewRatio()); r.outputEncoding = THREE.sRGBEncoding; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.1;
  a.sc = new THREE.Scene();
  a.sc.add(new THREE.HemisphereLight(C('#ffffff'), C('#3a4a48'), 0.85));
  const k = new THREE.DirectionalLight(C('#fff2e0'), 1.4); k.position.set(1.5, 2, 2); a.sc.add(k);
  const rim = new THREE.DirectionalLight(C('#7fe0ff'), 0.8); rim.position.set(-2, 1, -2); a.sc.add(rim);
  a.cam = new THREE.PerspectiveCamera(28, 2, 0.01, 20); a.cam.position.set(0, 0.1, 2.2); a.cam.lookAt(0, 0, 0);
  a.holder = new THREE.Group(); a.sc.add(a.holder);
  c.addEventListener('pointerdown', e => { a.drag = [e.clientX, e.clientY]; a.auto = false; c.setPointerCapture(e.pointerId); });
  c.addEventListener('pointermove', e => { if (!a.drag) return; a.yaw += (e.clientX - a.drag[0]) * 0.01; a.tilt = clamp(a.tilt + (e.clientY - a.drag[1]) * 0.006, -0.8, 0.8); a.drag = [e.clientX, e.clientY]; });
  c.addEventListener('pointerup', () => { a.drag = null; });
  return a;
}
function armShow() {
  if (!ARM.r) return;
  if (ARM.gun) { ARM.holder.remove(ARM.gun.g); disposeTree(ARM.gun.g); }
  ARM.mats.forEach(m => m.dispose()); ARM.mats = [];
  ARM.gun = buildGun(WEAPONS[ARM.w].model, ARM.mats, HEROES[SET.hero].acc, skinOf(ARM.w));
  const box = new THREE.Box3().setFromObject(ARM.gun.g), ctr = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  const sc = 1.75 / Math.max(size.x, size.y, size.z); ARM.gun.g.scale.setScalar(sc); ARM.gun.g.position.copy(ctr).multiplyScalar(-sc);
  ARM.holder.add(ARM.gun.g);
}
function armLoop() {
  if (!ARM || !ARM.open || !ARM.r) return;
  requestAnimationFrame(armLoop);
  const c = ARM.r.domElement, w = c.clientWidth, h = c.clientHeight;
  if (w && h && (c.width !== Math.round(w * ARM.r.getPixelRatio()) || c.height !== Math.round(h * ARM.r.getPixelRatio()))) { ARM.r.setSize(w, h, false); ARM.cam.aspect = w / h; ARM.cam.updateProjectionMatrix(); }
  if (ARM.auto) ARM.yaw += 0.006;
  ARM.holder.rotation.set(ARM.tilt, ARM.yaw, 0);
  ARM.r.render(ARM.sc, ARM.cam);
}
function renderArmory() {
  const tabs = $('armW'); tabs.textContent = '';
  WEAPONS.forEach((W, i) => {
    const b = document.createElement('button'); b.textContent = W.name; b.className = i === ARM.w ? 'on' : ''; b.setAttribute('aria-pressed', i === ARM.w ? 'true' : 'false');
    b.addEventListener('click', () => { ARM.w = i; ARM.auto = true; armShow(); renderArmory(); }); tabs.appendChild(b);
  });
  const sk = $('armS'); sk.textContent = '';
  sk.appendChild(skinRow(ARM.w, i => { setSkin(ARM.w, i); armShow(); renderArmory(); }));
  $('armName').textContent = WEAPONS[ARM.w].name + ' · ' + SKINS[skinOf(ARM.w)].name;
}
function openArmory() {
  if (!ARM) ARM = initArmory();
  if (inGame()) ARM.w = P.weps[P.slot].w;
  ARM.open = true; $('armory').hidden = false; armShow(); renderArmory(); armLoop();
}
function closeArmory() { if (!ARM || !ARM.open) return; ARM.open = false; $('armory').hidden = true; if (G.buyOpen) renderBuy(); }

/* ================= keybind settings ================= */
let capturing = null, captureEnd = 0;
function renderBinds() {
  const box = $('binds'); box.textContent = '';
  for (const [id, label] of ACTIONS) {
    const row = document.createElement('div'); row.className = 'br';
    const l = document.createElement('span'); l.textContent = label;
    const b = document.createElement('button'); b.type = 'button'; b.textContent = kn(id); b.setAttribute('aria-label', label + ': ' + kn(id) + '. Click to change');
    b.addEventListener('click', () => { if (performance.now() - captureEnd < 300) return; startCapture(id, b); });
    row.append(l, b); box.appendChild(row);
  }
}
function startCapture(id, btn) {
  if (capturing) capturing.btn.classList.remove('wait');
  capturing = { id, btn }; btn.textContent = 'Press a key or button…'; btn.classList.add('wait');
}
function finishCapture(code) {
  if (!capturing) return;
  const id = capturing.id; capturing = null; captureEnd = performance.now();
  if (code) {
    const keys = {}; for (const a of ACTIONS) keys[a[0]] = keyOf(a[0]);
    const old = keys[id];
    for (const k in keys) if (k !== id && keys[k] === code) keys[k] = old; // swap with whatever used this key
    keys[id] = code; SET.keys = keys; saveSet(); rebuildBinds();
  }
  refreshKeyHints();
}
function refreshKeyHints() {
  renderBinds(); renderControls();
  if (inGame()) buildAbilityHUD();
  if (G.buyOpen) renderBuy();
}
function renderControls() {
  const ul = $('keysList'); ul.textContent = '';
  const add = (k, t) => { const a = document.createElement('li'), kb = document.createElement('kbd'), b = document.createElement('li'); kb.textContent = k; a.appendChild(kb); b.textContent = t; ul.append(a, b); };
  add([kn('fwd'), kn('left'), kn('back'), kn('right')].join(' '), 'Move');
  for (const [id, label] of ACTIONS) if (!['fwd', 'back', 'left', 'right'].includes(id)) add(kn(id), label);
  add('Wheel', 'Swap weapon'); add('Esc', 'Pause and settings');
}
addEventListener('keydown', e => {
  if (capturing) { e.preventDefault(); e.stopImmediatePropagation(); finishCapture(e.code === 'Escape' ? null : e.code); return; }
  if (e.code === 'Escape' && ARM && ARM.open) { e.preventDefault(); e.stopImmediatePropagation(); closeArmory(); }
}, true);
addEventListener('mousedown', e => {
  if (!capturing) return;
  e.preventDefault(); e.stopImmediatePropagation(); finishCapture('Mouse' + e.button);
}, true);
addEventListener('contextmenu', e => { if (capturing || performance.now() - captureEnd < 400) e.preventDefault(); }, true);

function initMenu() {
  $('name').value = SET.name;
  $('name').addEventListener('change', () => { const v = $('name').value.trim().slice(0, 14); if (v) { SET.name = v; saveSet(); } });
  const segs = $('diff').querySelectorAll('button');
  const paintDiff = () => segs.forEach(b => { b.classList.toggle('on', b.dataset.d === SET.diff); b.setAttribute('aria-pressed', b.dataset.d === SET.diff ? 'true' : 'false'); });
  segs.forEach(b => b.addEventListener('click', () => { SET.diff = b.dataset.d; saveSet(); paintDiff(); })); paintDiff();
  $('playBot').addEventListener('click', () => startGame('bot'));
  $('host').addEventListener('click', () => startGame('duel', makeCode(), true));
  $('join').addEventListener('click', () => { const c = cleanCode($('code').value); if (c) startGame('duel', c); else { $('netNote').textContent = 'That code does not look right. It starts with duel-'; } });
  $('code').addEventListener('keydown', e => { if (e.key === 'Enter') $('join').click(); });
  $('joinInv').addEventListener('click', () => { const c = cleanCode(location.hash.slice(1)); if (c) startGame('duel', c); });
  $('resume').addEventListener('click', resume);
  $('leave').addEventListener('click', leaveGame);
  $('toMenu').addEventListener('click', leaveGame);
  $('rematch').addEventListener('click', () => {
    const accept = G.opp && G.opp.mi > G.mi;
    G.mi = accept ? G.opp.mi : G.mi + 1; G.myD = 0; G.myDc = 0; G.rematchReq = !accept;
    G.stats = { shots: 0, hits: 0, heads: 0, dmg: 0, kills: 0 }; G.lastOppD = 0;
    $('over').hidden = true; G.leaving = false; enterWait(); resetPlayer(SPAWNS[G.net ? G.net.side() : 0]); lock();
  });
  const bind = (id, key, fmt, apply) => {
    const el = $(id), out = $(id + 'V'); el.value = SET[key]; if (out) out.textContent = fmt(SET[key]);
    el.addEventListener('input', () => { SET[key] = el.type === 'range' ? +el.value : el.value; if (out) out.textContent = fmt(SET[key]); if (apply) apply(); saveSet(); });
  };
  bind('sens', 'sens', v => (+v).toFixed(2));
  bind('fov', 'fov', v => v + '°', () => { camera.fov = SET.fov; camera.updateProjectionMatrix(); });
  bind('vol', 'vol', v => Math.round(v * 100) + '%', () => AU.setVol(SET.vol));
  bind('xhc', 'xhc', v => v, () => document.documentElement.style.setProperty('--xh', SET.xhc));
  bind('gfx', 'gfx', v => v, () => { PERF.lvl = null; applyGfx(); });
  document.documentElement.style.setProperty('--xh', SET.xhc);
  makePortraits(); renderHeroes(); checkInvite(); renderBinds(); renderControls();
  $('bindReset').addEventListener('click', () => { SET.keys = {}; saveSet(); rebuildBinds(); refreshKeyHints(); });
  for (const id of ['armOpen', 'armOpen2']) $(id).addEventListener('click', openArmory);
  $('armDone').addEventListener('click', closeArmory);
  $('buyArm').addEventListener('click', openArmory);
  addEventListener('hashchange', () => { if (G.phase === 'menu') checkInvite(); });
  $('netNote').textContent = inArtifact()
    ? 'Your friend needs access to this page and a Claude sign-in. Open duels appear here.'
    : 'Create a duel and send your friend the link it gives you.';
  if (inArtifact()) {
    window.claude.use('room').then(room => {
      if (!room) { $('netNote').textContent = 'Live duels are not available in this view. Open the page on claude.ai to play a friend.'; return; }
      lobby = room; room.onPeers(ch => renderOpen(ch.peers), () => {}); advertise();
    }).catch(() => {});
  }
}
initMenu();

/* ================= main loop ================= */
let menuAng = 0;
function render() {
  renderer.clear();
  renderer.render(scene, camera);
  if (inGame() && VM && VM.root.visible) { renderer.clearDepth(); renderer.render(vmScene, vmCam); }
}
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, Math.max(0.0005, (now - (G.lastT || now)) / 1000)); G.lastT = now; G.time += dt;
  perfTick(dt);
  if (G.phase === 'menu') {
    menuAng += dt * 0.06;
    camera.position.set(Math.sin(menuAng) * 66, 34, Math.cos(menuAng) * 48);
    camera.rotation.set(0, 0, 0); camera.lookAt(0, 1, 0); sky.position.copy(camera.position);
    if (camera.fov !== 55) { camera.fov = 55; camera.updateProjectionMatrix(); }
    updateFX(dt); updateMap(dt); heroPreviewTick(dt); render(); return;
  }
  const frozen = G.paused && G.mode === 'bot';
  if (!frozen) {
    updatePhase(dt);
    updateBomb(dt);
    updatePlayer(dt);
    updateWeapon(dt);
    updateAbilityWeapon(dt);
    updateUtils(dt);
    if (G.bot) G.bot.update(dt);
    updateOpp(dt);
    sendState(dt);
    G.revealT -= dt;
  }
  updateCamera(dt); updateVM(dt); updateFX(dt); updateMap(dt); updateHUD(dt); advertise();
  render();
}
loadMap(SET.map);
requestAnimationFrame(loop);
