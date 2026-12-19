// Dwarf Ambitions: a cleaning game on Pluto.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const $ = id => document.getElementById(id);
const V3 = THREE.Vector3;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);
const TAU = Math.PI * 2;

// ---------------------------------------------------------------- world constants
const R = 120;                       // Pluto radius in game units (~meters for the player)
const ESCAPE = 28;                   // escape speed for thrown rocks
const G_ROCK = ESCAPE * ESCAPE / (2 * R);
const G_PLAYER = 5.5;
const GW = 1024, GH = 512;           // terrain grid (matches the sphere mesh segments)
const MW = 8192, MH = 4096;          // dirt mask resolution (equirectangular, row 0 = south pole)
const PPU = MW / (TAU * R);          // mask pixels per world unit at the equator
const SAVE_KEY = 'dwarfAmbitions3d.save.v2';
const CHARON_DIST = 640, CHARON_R = 60;

// ---------------------------------------------------------------- noise
function hash3(x, y, z) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const c = (a, b, d) => hash3(xi + a, yi + b, zi + d);
  return lerp(lerp(lerp(c(0, 0, 0), c(1, 0, 0), u), lerp(c(0, 1, 0), c(1, 1, 0), u), v),
              lerp(lerp(c(0, 0, 1), c(1, 0, 1), u), lerp(c(0, 1, 1), c(1, 1, 1), u), v), w);
}
function fbm(x, y, z, oct) {
  let a = 0.5, f = 1, s = 0;
  for (let i = 0; i < oct; i++) { s += a * (vnoise(x * f, y * f, z * f) * 2 - 1); a *= 0.5; f *= 2.03; }
  return s;
}
function ridged(x, y, z, oct) {
  let a = 0.5, f = 1, s = 0;
  for (let i = 0; i < oct; i++) { const n = 1 - Math.abs(vnoise(x * f, y * f, z * f) * 2 - 1); s += a * n * n; a *= 0.5; f *= 2.1; }
  return s;
}
function worley(x, y, z) { // F2-F1: small near cell borders
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let f1 = 9, f2 = 9;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
    const cx = xi + a, cy = yi + b, cz = zi + c;
    const px = cx + hash3(cx, cy, cz), py = cy + hash3(cy, cz, cx + 7), pz = cz + hash3(cz, cx, cy + 13);
    const d = Math.hypot(px - x, py - y, pz - z);
    if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
  }
  return f2 - f1;
}

// ---------------------------------------------------------------- sphere <-> map coordinates (matches THREE.SphereGeometry)
function dirFromAngles(phi, theta, out = new V3()) {
  return out.set(-Math.cos(phi) * Math.sin(theta), Math.cos(theta), Math.sin(phi) * Math.sin(theta));
}
function anglesOf(d) {
  let phi = Math.atan2(d.z, -d.x); if (phi < 0) phi += TAU;
  return { phi, theta: Math.acos(clamp(d.y, -1, 1)) };
}
const dirLonLat = (lon, lat) => dirFromAngles(lon * Math.PI / 180, (90 - lat) * Math.PI / 180);
function heartF(lonDeg, latDeg) { // Tombaugh Regio. Negative inside.
  const x = (lonDeg - 180) / 38, y = (latDeg - 18) / 32, q = x * x + y * y - 1;
  return { f: q * q * q - x * x * y * y * y, x };
}

// ---------------------------------------------------------------- terrain
const craters = [];
{
  const d = new V3(); let guard = 0;
  while (craters.length < 140 && guard++ < 5000) {
    d.randomDirection(); const a = anglesOf(d), lon = a.phi * 180 / Math.PI, lat = 90 - a.theta * 180 / Math.PI;
    if (heartF(lon, lat).f < 0.3) continue; // the heart is young and uncratered
    const rad = Math.pow(Math.random(), 2.5) * 0.09 + 0.012;
    craters.push({ c: d.clone(), rad, cosOut: Math.cos(rad * 1.6), depth: rad * R * 0.18 });
  }
}
const WRIGHT = dirLonLat(173, -20), TENZING = dirLonLat(150, 0);
function terrainHeight(d) {
  const a = anglesOf(d), lon = a.phi * 180 / Math.PI, lat = 90 - a.theta * 180 / Math.PI;
  let h = R + 4.5 * fbm(d.x * 2.2 + 11, d.y * 2.2, d.z * 2.2, 5) + 1.2 * fbm(d.x * 11, d.y * 11, d.z * 11, 3);
  for (const c of craters) {
    const dot = d.dot(c.c); if (dot < c.cosOut) continue;
    const r = Math.acos(Math.min(1, dot)) / c.rad;
    h += c.depth * (r < 1 ? (r * r - 1) * 0.9 : 0) + c.depth * 0.45 * Math.exp(-(((r - 1) / 0.22) ** 2));
  }
  // Tenzing Montes: jagged water-ice mountains on the heart's southwest edge
  const tz = smooth(0.42, 0.0, d.distanceTo(TENZING)); if (tz > 0) h += tz * 9 * ridged(d.x * 14, d.y * 14, d.z * 14, 4);
  // Wright Mons: a cryovolcano with a deep central pit
  const wd = d.distanceTo(WRIGHT) / 0.14; if (wd < 1.6) h += 10 * Math.max(0, 1 - wd) ** 1.5 - 7 * Math.exp(-((wd / 0.22) ** 2));
  // Tartarus Dorsa: bladed terrain to the east
  const bl = smooth(30, 18, Math.abs(lon - 245)) * smooth(40, 25, Math.abs(lat - 15));
  if (bl > 0) h += bl * 4.5 * ridged(d.x * 30, d.y * 6, d.z * 30, 3);
  // Sputnik Planitia: flat nitrogen-ice basin, the heart's western lobe
  const hf = heartF(lon, lat);
  if (hf.f < 0.1) {
    const s = smooth(0.1, -0.15, hf.f) * smooth(0.4, -0.05, hf.x);
    h = lerp(h, R - 2.4 + 0.15 * fbm(d.x * 6, d.y * 6, d.z * 6, 2), s);
  }
  return h;
}
const heights = new Float32Array((GW + 1) * (GH + 1));
function buildHeights() {
  const d = new V3();
  for (let iy = 0; iy <= GH; iy++) for (let ix = 0; ix <= GW; ix++) {
    dirFromAngles(ix / GW * TAU, iy / GH * Math.PI, d); heights[iy * (GW + 1) + ix] = terrainHeight(d);
  }
}
function heightAt(d) { // bilinear on the same grid the mesh uses
  const a = anglesOf(d), fx = a.phi / TAU * GW, fy = a.theta / Math.PI * GH;
  const x0 = Math.min(GW - 1, Math.floor(fx)), y0 = Math.min(GH - 1, Math.floor(fy)), tx = fx - x0, ty = fy - y0, W1 = GW + 1;
  const h00 = heights[y0 * W1 + x0], h10 = heights[y0 * W1 + x0 + 1], h01 = heights[(y0 + 1) * W1 + x0], h11 = heights[(y0 + 1) * W1 + x0 + 1];
  return lerp(lerp(h00, h10, tx), lerp(h01, h11, tx), ty);
}

// ---------------------------------------------------------------- renderer, post-processing
const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
const PR = Math.min(1.5, window.devicePixelRatio || 1);
renderer.setPixelRatio(PR); renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x010207);
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 12000);
const rt = new THREE.WebGLRenderTarget(innerWidth * PR, innerHeight * PR, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.5, 0.5, 1.0); composer.addPass(bloom);
composer.addPass(new OutputPass());
const vignette = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, amt: { value: 0.42 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float amt; varying vec2 vUv;
    void main(){ vec4 c = texture2D(tDiffuse, vUv); float d = distance(vUv, vec2(0.5));
      c.rgb *= 1.0 - amt * smoothstep(0.3, 0.85, d);
      c.rgb = mix(c.rgb, c.rgb * vec3(1.03, 1.0, 0.96), 0.6); gl_FragColor = c; }`,
});
composer.addPass(vignette);
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
});

// ---------------------------------------------------------------- lights
const SPAWN = dirLonLat(132, 16);
const sunDir = new V3().copy(SPAWN).multiplyScalar(0.7).add(dirLonLat(222, 30).multiplyScalar(0.55)).add(new V3(0, 0.35, 0)).normalize();
const hemi = new THREE.HemisphereLight(0x9cb2e6, 0x4a3628, 0.9); scene.add(hemi);
const amb = new THREE.AmbientLight(0x48506a, 0.35); scene.add(amb);
const sun = new THREE.DirectionalLight(0xfff0dc, 3.4);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 320 });
sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.06;
scene.add(sun, sun.target);

// ---------------------------------------------------------------- canvas helpers
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function radialTex(stops, size = 128) {
  const c = makeCanvas(size, size), x = c.getContext('2d');
  const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  stops.forEach(([o, col]) => g.addColorStop(o, col)); x.fillStyle = g; x.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function detailTexture() { // tileable multi-octave grain
  const N = 512, c = makeCanvas(N, N), x = c.getContext('2d'), img = x.createImageData(N, N), P = 8;
  const tn = (u, v, p) => {
    const xi = Math.floor(u), yi = Math.floor(v), xf = u - xi, yf = v - yi, s = t => t * t * (3 - 2 * t);
    const h = (a, b) => hash3(((a % p) + p) % p, ((b % p) + p) % p, p);
    return lerp(lerp(h(xi, yi), h(xi + 1, yi), s(xf)), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), s(xf)), s(yf));
  };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    let v = 0, a = 0.5;
    for (let o = 0; o < 6; o++) { const p = P << o; v += a * tn(i / N * p, j / N * p, p); a *= 0.5; }
    const k = (j * N + i) * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = clamp((v - 0.5) * 1.6 + 0.5, 0, 1) * 255; img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
const DETAIL = detailTexture();

// shared GLSL: triplanar grain + derivative bump
const GLSL_COMMON = `
varying vec3 vObjPos; varying vec3 vObjN;
uniform sampler2D detailMap;
float triS(vec3 p, vec3 bw, float s){ return texture2D(detailMap, p.yz*s).r*bw.x + texture2D(detailMap, p.zx*s).r*bw.y + texture2D(detailMap, p.xy*s).r*bw.z; }
vec3 daPerturb(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDir){
  vec3 sx = normalize(dFdx(surf_pos)), sy = normalize(dFdy(surf_pos)), n = surf_norm;
  vec3 r1 = cross(sy, n), r2 = cross(n, sx); float det = dot(sx, r1) * faceDir;
  vec3 g = sign(det) * (dHdxy.x * r1 + dHdxy.y * r2); return normalize(abs(det) * surf_norm - g);
}`;
function injectVertex(sh) {
  sh.vertexShader = 'varying vec3 vObjPos; varying vec3 vObjN;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjPos = position; vObjN = normal;');
}

// ---------------------------------------------------------------- sky: Milky Way, stars, Sun, Charon, Neptune, haze
{
  const w = 1024, h = 512, c = makeCanvas(w, h), x = c.getContext('2d'), img = x.createImageData(w, h), d = new V3();
  const gN = new V3(0.35, 0.8, -0.48).normalize();
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    dirFromAngles(i / w * TAU, j / h * Math.PI, d);
    const b = d.dot(gN), band = Math.exp(-b * b / 0.018), n = fbm(d.x * 6, d.y * 6, d.z * 6, 5) * 0.5 + 0.5, lane = smooth(0.45, 0.7, fbm(d.x * 9 + 4, d.y * 9, d.z * 9, 4) * 0.5 + 0.5);
    const glow = band * (0.35 + 0.9 * n) * (1 - lane * 0.75 * Math.exp(-b * b / 0.004)), neb = smooth(0.6, 0.9, fbm(d.x * 3 - 7, d.y * 3, d.z * 3, 4) * 0.5 + 0.5) * 0.25;
    const k = (j * w + i) * 4;
    img.data[k] = clamp(glow * 46 + neb * 40, 0, 255); img.data[k + 1] = clamp(glow * 40 + neb * 14, 0, 255); img.data[k + 2] = clamp(glow * 52 + neb * 46, 0, 255); img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(9000, 64, 32), new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, depthWrite: false })));
  for (const [n, size, minB] of [[9000, 1.4, 0.35], [600, 2.6, 0.75]]) {
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), v = new V3();
    for (let i = 0; i < n; i++) {
      v.randomDirection(); v.multiplyScalar(8500); pos.set([v.x, v.y, v.z], i * 3);
      const k = Math.random(), b = minB + Math.random() * (1 - minB);
      col.set(k < 0.15 ? [b, b * 0.82, b * 0.65] : k < 0.35 ? [b * 0.78, b * 0.88, b] : [b, b, b], i * 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size, sizeAttenuation: false, vertexColors: true, depthWrite: false })));
  }
}
const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTex([[0, 'rgba(255,255,255,1)'], [0.06, 'rgba(255,250,235,1)'], [0.2, 'rgba(255,215,160,0.35)'], [1, 'rgba(255,180,100,0)']]), blending: THREE.AdditiveBlending, depthWrite: false }));
sunSprite.scale.set(900, 900, 1); sunSprite.material.color.setScalar(3); scene.add(sunSprite);
const charonDir = dirLonLat(62, 8);
let charon, neptune;
{
  const c = makeCanvas(1024, 512), x = c.getContext('2d'), img = x.createImageData(1024, 512), d = new V3();
  for (let j = 0; j < 512; j++) for (let i = 0; i < 1024; i++) {
    dirFromAngles(i / 1024 * TAU, j / 512 * Math.PI, d);
    const n = fbm(d.x * 5, d.y * 5, d.z * 5, 5) * 0.5 + 0.5, lat = 90 - j / 512 * 180, cr = worley(d.x * 9, d.y * 9, d.z * 9);
    let r = 112 + n * 80, g = 110 + n * 76, b = 114 + n * 74; const pit = smooth(0.08, 0.0, cr) * 0.25; r *= 1 - pit; g *= 1 - pit; b *= 1 - pit;
    const red = smooth(50, 68, lat + fbm(d.x * 8, d.y * 8, d.z * 8, 3) * 10); // Mordor Macula
    r = lerp(r, 104, red); g = lerp(g, 46, red); b = lerp(b, 34, red);
    const k = (j * 1024 + i) * 4; img.data[k] = r; img.data[k + 1] = g; img.data[k + 2] = b; img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  charon = new THREE.Mesh(new THREE.SphereGeometry(CHARON_R, 96, 48), new THREE.MeshStandardMaterial({ map: t, roughness: 1, envMapIntensity: 0 }));
  charon.position.copy(charonDir).multiplyScalar(CHARON_DIST); charon.lookAt(0, 0, 0); scene.add(charon);
  neptune = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTex([[0, 'rgba(180,210,255,1)'], [0.16, 'rgba(90,130,255,0.9)'], [0.4, 'rgba(60,100,255,0.12)'], [1, 'rgba(60,100,255,0)']]), blending: THREE.AdditiveBlending, depthWrite: false }));
  neptune.scale.set(160, 160, 1); neptune.position.copy(sunDir).multiplyScalar(-1).add(new V3(0.3, 0.5, 0.2)).normalize().multiplyScalar(8000); scene.add(neptune);
}
// Pluto's thin blue haze (seen by New Horizons)
const HAZE_R = R * 1.05;
const hazeMat = new THREE.ShaderMaterial({
  uniforms: { camPos: { value: new V3() }, sunDir: { value: sunDir }, inside: { value: 0 } },
  vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
  fragmentShader: `uniform vec3 camPos; uniform vec3 sunDir; uniform float inside; varying vec3 vW;
    void main(){
      vec3 v = normalize(vW - camPos), n = normalize(vW); float a, day;
      if (inside > 0.5) { vec3 up = normalize(camPos); float h = dot(v, up);
        a = exp(-max(h, 0.0) * 7.0) * smoothstep(-0.35, 0.02, h) * 0.85; day = smoothstep(-0.25, 0.35, dot(up, sunDir)); }
      else { float f = 1.0 - abs(dot(v, n)); a = pow(f, 6.0) * 1.3; day = smoothstep(-0.3, 0.4, dot(n, sunDir)); }
      vec3 col = mix(vec3(0.25, 0.45, 1.0), vec3(0.55, 0.72, 1.0), a);
      gl_FragColor = vec4(col * a * day * 0.55, 1.0);
    }`,
  transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.FrontSide,
});
const haze = new THREE.Mesh(new THREE.SphereGeometry(HAZE_R, 128, 64), hazeMat); haze.renderOrder = 2; scene.add(haze);

// environment map for reflections (visor, metal)
{
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vD; void main(){
      float h = vD.y; vec3 c = mix(vec3(0.20, 0.13, 0.09), vec3(0.01, 0.015, 0.04), smoothstep(-0.2, 0.25, h));
      c += vec3(0.08, 0.12, 0.25) * exp(-abs(h) * 10.0);
      c += vec3(12.0, 10.0, 8.0) * pow(max(dot(vD, normalize(vec3(0.5, 0.6, 0.4))), 0.0), 600.0);
      gl_FragColor = vec4(c, 1.0); }`,
  })));
  const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(envScene, 0.02).texture; pm.dispose();
}

// ---------------------------------------------------------------- Pluto textures
const baseCanvas = makeCanvas(2048, 1024), dirtCanvas = makeCanvas(1024, 512);
const mask = new Uint8Array(MW * MH);
const SW = 256, SH = 128, HEART_CELLS = [];
function generatePlutoTextures() {
  const w = 1024, h = 512, d = new V3();
  const bc = makeCanvas(w, h), bx = bc.getContext('2d'), bimg = bx.createImageData(w, h);
  const dx = dirtCanvas.getContext('2d'), dimg = dx.createImageData(w, h);
  const low = new Float32Array(w * h);
  for (let j = 0; j < h; j++) {
    const theta = (j + 0.5) / h * Math.PI, lat = 90 - theta * 180 / Math.PI;
    for (let i = 0; i < w; i++) {
      const phi = (i + 0.5) / w * TAU, lon = phi * 180 / Math.PI;
      dirFromAngles(phi, theta, d);
      const n = fbm(d.x * 4 + 3, d.y * 4, d.z * 4, 5) * 0.5 + 0.5, n2 = fbm(d.x * 14, d.y * 14, d.z * 14, 2);
      let r = lerp(170, 236, n), g = lerp(118, 198, n), b = lerp(80, 160, n);
      const cth = smooth(0.1, 0.45, (1 - Math.abs(lat + 5) / 22) * (1 - Math.abs(lon - 100) / 60) + fbm(d.x * 6, d.y * 6, d.z * 6, 3) * 0.35);
      r = lerp(r, 88 + n * 32, cth); g = lerp(g, 40 + n * 18, cth); b = lerp(b, 30 + n * 12, cth);
      const pole = smooth(55, 75, Math.abs(lat) + n2 * 8);
      r = lerp(r, 198, pole); g = lerp(g, 194, pole); b = lerp(b, 208, pole);
      let cv = 0; for (const c of craters) { const dot = d.dot(c.c); if (dot < c.cosOut) continue; const rr = Math.acos(Math.min(1, dot)) / c.rad; cv += rr < 1 ? -0.18 * (1 - rr * rr) : 0.12 * Math.exp(-(((rr - 1) / 0.2) ** 2)); }
      r *= 1 + cv; g *= 1 + cv; b *= 1 + cv;
      const bl = smooth(30, 18, Math.abs(lon - 245)) * smooth(40, 25, Math.abs(lat - 15));
      r = lerp(r, 170 + n * 40, bl * 0.7); g = lerp(g, 140 + n * 36, bl * 0.7); b = lerp(b, 140 + n * 36, bl * 0.7);
      const hf = heartF(lon, lat), hm = smooth(0.04, -0.12, hf.f + fbm(d.x * 10, d.y * 10, d.z * 10, 2) * 0.04);
      if (hm > 0) {
        let hr = 228, hg = 214, hb = 198;
        if (hf.x < 0.3) { const line = smooth(0.1, 0.0, worley(d.x * 26, d.y * 26, d.z * 26)); hr -= line * 46; hg -= line * 52; hb -= line * 56; }
        r = lerp(r, hr, hm); g = lerp(g, hg, hm); b = lerp(b, hb, hm);
      }
      const k = (j * w + i) * 4;
      bimg.data[k] = clamp(r, 0, 255); bimg.data[k + 1] = clamp(g, 0, 255); bimg.data[k + 2] = clamp(b, 0, 255); bimg.data[k + 3] = 255;
      const dn = fbm(d.x * 7 + 50, d.y * 7, d.z * 7, 4) * 0.5 + 0.5, sm = smooth(0.55, 0.75, fbm(d.x * 3 - 20, d.y * 3, d.z * 3, 3) * 0.5 + 0.5);
      dimg.data[k] = lerp(66, 102, dn) * (1 - sm * 0.35); dimg.data[k + 1] = lerp(56, 88, dn) * (1 - sm * 0.35); dimg.data[k + 2] = lerp(48, 76, dn) * (1 - sm * 0.3); dimg.data[k + 3] = 255;
      low[j * w + i] = clamp(0.8 + 0.4 * fbm(d.x * 5 + 9, d.y * 5, d.z * 5, 4), 0.62, 1);
    }
  }
  bx.putImageData(bimg, 0, 0); dx.putImageData(dimg, 0, 0);
  const bctx = baseCanvas.getContext('2d'); bctx.imageSmoothingQuality = 'high'; bctx.drawImage(bc, 0, 0, 2048, 1024);
  for (let y = 0; y < MH; y++) { // upscale the dirt amount into the big mask (texture rows run south -> north)
    const ly = (1 - (y + 0.5) / MH) * h - 0.5, y0 = clamp(Math.floor(ly), 0, h - 1), y1 = Math.min(h - 1, y0 + 1), ty = clamp(ly - y0, 0, 1);
    const row = y * MW;
    for (let x = 0; x < MW; x++) {
      const lx = (x + 0.5) / MW * w - 0.5, fl = Math.floor(lx), x0 = (fl + w) % w, x1 = (x0 + 1) % w, tx = lx - fl;
      mask[row + x] = lerp(lerp(low[y0 * w + x0], low[y0 * w + x1], tx), lerp(low[y1 * w + x0], low[y1 * w + x1], tx), ty) * 255;
    }
  }
  for (let j = 0; j < SH; j++) for (let i = 0; i < SW; i++) {
    const lon = (i + 0.5) / SW * 360, lat = -90 + (j + 0.5) / SH * 180;
    if (heartF(lon, lat).f < -0.02) HEART_CELLS.push(j * SW + i);
  }
}

// ---------------------------------------------------------------- Pluto mesh + material
let planet, maskTex;
function buildPlanet() {
  const geo = new THREE.SphereGeometry(1, GW, GH);
  const p = geo.attributes.position, d = new V3(), W1 = GW + 1;
  for (let iy = 0; iy <= GH; iy++) for (let ix = 0; ix <= GW; ix++) {
    const i = iy * W1 + ix; d.fromBufferAttribute(p, i).normalize().multiplyScalar(heights[i]); p.setXYZ(i, d.x, d.y, d.z);
  }
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal, a = new V3(), b = new V3();
  for (let y = 0; y <= GH; y++) { const i0 = y * W1, i1 = y * W1 + GW; a.fromBufferAttribute(nrm, i0).add(b.fromBufferAttribute(nrm, i1)).normalize(); nrm.setXYZ(i0, a.x, a.y, a.z); nrm.setXYZ(i1, a.x, a.y, a.z); }
  for (const y of [0, GH]) for (let x = 0; x <= GW; x++) nrm.setXYZ(y * W1 + x, 0, y ? -1 : 1, 0);
  const baseTex = new THREE.CanvasTexture(baseCanvas); baseTex.colorSpace = THREE.SRGBColorSpace; baseTex.anisotropy = 8; baseTex.wrapS = THREE.RepeatWrapping;
  const dirtTex = new THREE.CanvasTexture(dirtCanvas); dirtTex.colorSpace = THREE.SRGBColorSpace; dirtTex.wrapS = THREE.RepeatWrapping;
  maskTex = new THREE.DataTexture(mask, MW, MH, THREE.RedFormat, THREE.UnsignedByteType);
  maskTex.wrapS = THREE.RepeatWrapping; maskTex.magFilter = maskTex.minFilter = THREE.LinearFilter; maskTex.generateMipmaps = false; maskTex.needsUpdate = true;
  const mat = new THREE.MeshStandardMaterial({ map: baseTex, roughness: 0.9, metalness: 0, envMapIntensity: 0.25 });
  mat.onBeforeCompile = sh => {
    sh.uniforms.dirtMap = { value: dirtTex }; sh.uniforms.maskMap = { value: maskTex }; sh.uniforms.detailMap = { value: DETAIL };
    injectVertex(sh);
    sh.fragmentShader = 'uniform sampler2D dirtMap;\nuniform sampler2D maskMap;\n' + GLSL_COMMON + '\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `
        vec3 bw = pow(abs(normalize(vObjN)), vec3(4.0)); bw /= (bw.x + bw.y + bw.z);
        float d1 = triS(vObjPos, bw, 0.035), d2 = triS(vObjPos, bw, 0.13), d3 = triS(vObjPos, bw, 0.55), d4 = triS(vObjPos, bw, 2.1), d5 = triS(vObjPos, bw, 7.5);
        float det = d1 * 0.3 + d2 * 0.27 + d3 * 0.22 + d4 * 0.13 + d5 * 0.08;
        float mraw = texture2D(maskMap, vMapUv).r;
        float dm = smoothstep(0.14, 0.5, mraw + (d4 - 0.5) * 0.3 + (d5 - 0.5) * 0.18);
        vec3 cleanC = texture2D(map, vMapUv).rgb * mix(0.72, 1.08, det);
        vec3 dirtC = texture2D(dirtMap, vMapUv).rgb * mix(0.62, 1.3, d3 * 0.5 + d4 * 0.3 + d5 * 0.2);
        diffuseColor.rgb *= mix(cleanC, dirtC, dm);
        float daH = det * 0.9 + dm * (0.18 + d5 * 0.4 + d4 * 0.2);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.42 + d4 * 0.25, 0.98, dm);')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = daPerturb(-vViewPosition, normal, vec2(dFdx(daH), dFdy(daH)) * 1.6, faceDirection);');
  };
  planet = new THREE.Mesh(geo, mat); planet.receiveShadow = true; planet.castShadow = true; scene.add(planet);
}

// ---------------------------------------------------------------- dirt painting (CPU mask, partial GPU uploads)
let dirty = null;
function markDirty(x0, x1, y0, y1) {
  if (!dirty) dirty = { x0, x1, y0, y1 };
  else { dirty.x0 = Math.min(dirty.x0, x0); dirty.x1 = Math.max(dirty.x1, x1); dirty.y0 = Math.min(dirty.y0, y0); dirty.y1 = Math.max(dirty.y1, y1); }
}
function paintMask(d, radiusU, amt, add) {
  const a = anglesOf(d), cx = a.phi / TAU * MW, cy = (1 - a.theta / Math.PI) * MH, ry = radiusU * PPU;
  const y0 = Math.max(0, Math.floor(cy - ry)), y1 = Math.min(MH - 1, Math.ceil(cy + ry));
  let wrap = false, minX = MW, maxX = 0;
  for (let y = y0; y <= y1; y++) {
    const dy = (y + 0.5 - cy) / ry; if (Math.abs(dy) >= 1) continue;
    const s = Math.max(0.02, Math.sin((1 - (y + 0.5) / MH) * Math.PI));
    const half = Math.min(MW / 2, ry * Math.sqrt(1 - dy * dy) / s), xs = Math.floor(cx - half), xe = Math.ceil(cx + half), row = y * MW;
    if (xs < 0 || xe >= MW) wrap = true; minX = Math.min(minX, xs); maxX = Math.max(maxX, xe);
    for (let x = xs; x <= xe; x++) {
      const dx = (x + 0.5 - cx) * s / ry, q = Math.sqrt(dx * dx + dy * dy); if (q >= 1) continue;
      const f = q < 0.6 ? 1 : (1 - q) / 0.4, i = row + ((x % MW) + MW) % MW, v = mask[i];
      mask[i] = add ? Math.min(255, Math.ceil(v + (255 - v) * amt * f)) : Math.floor(v * (1 - amt * f));
    }
  }
  if (y1 >= y0) markDirty(wrap ? 0 : Math.max(0, minX), wrap ? MW - 1 : Math.min(MW - 1, maxX), y0, y1);
}
function flushMask() {
  if (!dirty) return;
  const gl = renderer.getContext(), props = renderer.properties.get(maskTex);
  if (!props.__webglTexture) { maskTex.needsUpdate = true; dirty = null; return; }
  const { x0, x1, y0, y1 } = dirty; dirty = null;
  renderer.state.bindTexture(gl.TEXTURE_2D, props.__webglTexture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_ROW_LENGTH, MW); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y0);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1, gl.RED, gl.UNSIGNED_BYTE, mask);
  gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
}
const rowW = Array.from({ length: SH }, (_, j) => Math.sin((j + 0.5) / SH * Math.PI));
function measure() {
  let c = 0, w = 0, hc = 0;
  const cleanAt = (i, j) => 1 - smooth(0.12, 0.5, mask[Math.floor((j + 0.5) / SH * MH) * MW + Math.floor((i + 0.5) / SW * MW)] / 255);
  for (let j = 0; j < SH; j++) for (let i = 0; i < SW; i++) { c += cleanAt(i, j) * rowW[j]; w += rowW[j]; }
  for (const k of HEART_CELLS) hc += cleanAt(k % SW, Math.floor(k / SW));
  return { surface: c / w, heart: hc / HEART_CELLS.length };
}

// ---------------------------------------------------------------- characters
function mat(color, o) { return new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.6 }, o || {})); }
function shadowAll(g) { g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); return g; }
function makeClyde() {
  const g = new THREE.Group();
  const suit = mat(0xff8424, { roughness: 0.72 }), white = mat(0xf0f0ec, { roughness: 0.38 }), dark = mat(0x262a34, { roughness: 0.75 }), grey = mat(0x9aa3ad, { metalness: 0.7, roughness: 0.32 });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.42, 10, 24), suit); torso.position.y = 1.06; g.add(torso);
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.08), white); chest.position.set(0, 1.18, 0.27); g.add(chest);
  const led = (c, x) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 10), mat(c, { emissive: c, emissiveIntensity: 4 })); m.position.set(x, 1.2, 0.315); g.add(m); };
  led(0x44ff88, -0.09); led(0xff4433, -0.02); led(0x44aaff, 0.05);
  const patch = new THREE.Mesh(new THREE.CircleGeometry(0.07, 20), mat(0x2b3a8c)); patch.position.set(-0.2, 1.25, 0.215); patch.rotation.y = -0.6; g.add(patch);
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.315, 0.315, 0.09, 28), dark); belt.position.y = 0.86; g.add(belt);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.03), grey); buckle.position.set(0, 0.86, 0.31); g.add(buckle);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.31, 40, 28), white); helmet.position.y = 1.62; g.add(helmet);
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.325, 48, 28, Math.PI * 0.18, Math.PI * 0.64, Math.PI * 0.28, Math.PI * 0.36),
    mat(0x14284e, { metalness: 1.0, roughness: 0.05, emissive: 0x061224, envMapIntensity: 2.2, side: THREE.DoubleSide }));
  visor.position.y = 1.62; g.add(visor);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.315, 0.03, 10, 48), mat(0xd8d8d2, { roughness: 0.45 })); rim.position.set(0, 1.42, 0); rim.rotation.x = Math.PI / 2; g.add(rim);
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 20), grey); e.rotation.z = Math.PI / 2; e.position.set(s * 0.31, 1.62, 0); g.add(e); }
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.3), dark); ant.position.set(0.17, 1.95, -0.05); g.add(ant);
  const antTip = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 12), mat(0xff5533, { emissive: 0xff3311, emissiveIntensity: 5 })); antTip.position.set(0.17, 2.1, -0.05); g.add(antTip);
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.6, 0.27, 2, 2, 2), white); pack.position.set(0, 1.14, -0.3); g.add(pack);
  for (const s of [-1, 1]) {
    const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.45, 8, 20), mat(0x6ec6ff, { roughness: 0.22, metalness: 0.35 })); tank.position.set(s * 0.13, 1.12, -0.47); g.add(tank);
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.012, 8, 20), grey); band.rotation.x = Math.PI / 2; band.position.set(s * 0.13, 1.25, -0.47); g.add(band);
  }
  const limb = (x, y, len, r, m) => {
    const pivot = new THREE.Group(); pivot.position.set(x, y, 0);
    const l = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 16), m); l.position.y = -len / 2 - r * 0.5; pivot.add(l); g.add(pivot); return pivot;
  };
  const armL = limb(-0.4, 1.34, 0.38, 0.095, suit), armR = limb(0.4, 1.34, 0.38, 0.095, suit);
  for (const a of [armL, armR]) {
    const pad = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12, 0, TAU, 0, Math.PI / 2), white); pad.position.y = 0.02; a.add(pad);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 16), white); cuff.position.y = -0.52; a.add(cuff);
    const h = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), white); h.position.y = -0.62; a.add(h);
  }
  const legL = limb(-0.15, 0.74, 0.42, 0.115, suit), legR = limb(0.15, 0.74, 0.42, 0.115, suit);
  for (const l of [legL, legR]) {
    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), white); knee.position.set(0, -0.32, 0.08); knee.scale.z = 0.6; l.add(knee);
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.34, 2, 2, 2), dark); boot.position.set(0, -0.68, 0.05); l.add(boot);
    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.37), mat(0x8a5a32, { roughness: 0.9 })); sole.position.set(0, -0.77, 0.05); l.add(sole);
  }
  const gun = new THREE.Group(); gun.position.set(0, -0.6, 0.1); armR.add(gun);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.17, 0.3, 2, 2, 2), mat(0xffd23a, { roughness: 0.35 })); body.position.set(0, 0, 0.1); gun.add(body);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.14, 0.08), dark); grip.position.set(0, -0.12, 0.02); gun.add(grip);
  const lance = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.55, 12), grey); lance.rotation.x = Math.PI / 2; lance.position.set(0, 0.02, 0.5); gun.add(lance);
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.03, 0.09, 12), dark); tip.rotation.x = Math.PI / 2; tip.position.set(0, 0.02, 0.78); gun.add(tip);
  const nozzle = new THREE.Object3D(); nozzle.position.set(0, 0.02, 0.84); gun.add(nozzle);
  shadowAll(g);
  const lamp = new THREE.SpotLight(0xfff0d8, 30, 30, 0.5, 0.5, 1.4); lamp.position.set(0, 1.65, 0.25); lamp.target.position.set(0, 0.6, 6); g.add(lamp, lamp.target);
  return { g, armL, armR, legL, legR, nozzle, lamp };
}
function makeVenetia() {
  const g = new THREE.Group();
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.24, 32, 24), mat(0xf4f6fb, { roughness: 0.18, metalness: 0.25 })); g.add(shell);
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.035, 12, 40), mat(0x7a5cff, { roughness: 0.35, emissive: 0x2a1a88, emissiveIntensity: 0.6 })); band.rotation.x = Math.PI / 2; g.add(band);
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.15, 32), mat(0x0b0e1c, { roughness: 0.15, metalness: 0.5 })); face.position.z = 0.215; g.add(face);
  const eyeM = mat(0x7ff3ff, { emissive: 0x44e8ff, emissiveIntensity: 5 });
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.04, 4, 10), eyeM); e.position.set(s * 0.05, 0.015, 0.226); g.add(e); }
  const props = [];
  for (const s of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.2), mat(0x9aa3ad, { metalness: 0.7, roughness: 0.3 })); arm.position.set(s * 0.3, 0.05, 0); arm.rotation.z = s * 0.6; g.add(arm);
    const prop = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.008, 24), mat(0x9d86ff, { transparent: true, opacity: 0.45, emissive: 0x3a2aaa, emissiveIntensity: 0.6 })); prop.position.set(s * 0.36, 0.13, 0); g.add(prop); props.push(prop);
  }
  const glow = new THREE.PointLight(0x66ddff, 2, 5, 2); glow.position.z = 0.3; g.add(glow);
  shadowAll(g); g.userData.props = props; return g;
}

// ---------------------------------------------------------------- rocks
const rockGeos = [];
for (let s = 0; s < 10; s++) {
  const geo = mergeVertices(new THREE.IcosahedronGeometry(1, 4)), p = geo.attributes.position, v = new V3();
  const sq = rnd(0.65, 0.95), seed = s * 17.3;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    let k = 1 + 0.35 * fbm(v.x * 1.3 + seed, v.y * 1.3, v.z * 1.3, 3) + 0.08 * fbm(v.x * 5 + seed, v.y * 5, v.z * 5, 2);
    k += Math.floor(ridged(v.x * 2 + seed, v.y * 2, v.z * 2, 1) * 4) / 4 * 0.12; // chunky facets
    v.multiplyScalar(k); v.y *= sq; if (v.y < -0.45) v.y = -0.45 + (v.y + 0.45) * 0.3; p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals(); rockGeos.push(geo);
}
function rockMaterial(color) {
  const m = new THREE.MeshStandardMaterial({ color, roughness: 0.95, envMapIntensity: 0.3 });
  m.onBeforeCompile = sh => {
    sh.uniforms.detailMap = { value: DETAIL }; injectVertex(sh);
    sh.fragmentShader = GLSL_COMMON + '\n' + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 bw = pow(abs(normalize(vObjN)), vec3(4.0)); bw /= (bw.x + bw.y + bw.z);
        float r1 = triS(vObjPos, bw, 0.6), r2 = triS(vObjPos, bw, 2.2), r3 = triS(vObjPos, bw, 7.0);
        float rk = r1 * 0.45 + r2 * 0.35 + r3 * 0.2;
        diffuseColor.rgb *= mix(0.6, 1.25, rk) * mix(vec3(1.0), vec3(1.08, 0.96, 0.88), smoothstep(0.55, 0.75, r1));
        float daH = rk;`)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = daPerturb(-vViewPosition, normal, vec2(dFdx(daH), dFdy(daH)) * 2.2, faceDirection);');
  };
  return m;
}
const rockMats = [0x80776e, 0x938778, 0x6b635d, 0xa08d7a, 0x5f5651, 0xaaa198, 0x8a7a70].map(rockMaterial);
let rocks = [];
function makeRock(pos, r, state) {
  const m = new THREE.Mesh(rockGeos[Math.random() * rockGeos.length | 0], rockMats[Math.random() * rockMats.length | 0]);
  m.scale.setScalar(r); m.castShadow = m.receiveShadow = true; m.quaternion.random(); m.position.copy(pos); scene.add(m);
  const rock = { mesh: m, pos: m.position, vel: new V3(), r, mass: r * r * r, state: state || 'ground', spin: new V3(), trail: null, escaped: false };
  rocks.push(rock); return rock;
}
function placeRockOnGround(d, r) { return makeRock(d.clone().multiplyScalar(heightAt(d) + r * 0.45), r); }

// ---------------------------------------------------------------- particles
const PMAX = 2400;
const pPos = new Float32Array(PMAX * 3), pCol = new Float32Array(PMAX * 3), parts = [];
const pGeo = new THREE.BufferGeometry(); pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3)); pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
const pMat = new THREE.PointsMaterial({ size: 0.16, vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending,
  map: radialTex([[0, 'rgba(255,255,255,1)'], [0.45, 'rgba(255,255,255,0.5)'], [1, 'rgba(255,255,255,0)']], 32) });
const points = new THREE.Points(pGeo, pMat); points.frustumCulled = false; scene.add(points);
const dMat = pMat.clone(); dMat.blending = THREE.NormalBlending; dMat.size = 0.35; dMat.opacity = 0.7;
const dPos = new Float32Array(PMAX * 3), dCol = new Float32Array(PMAX * 3), dparts = [];
const dGeo = new THREE.BufferGeometry(); dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3)); dGeo.setAttribute('color', new THREE.BufferAttribute(dCol, 3));
const dpoints = new THREE.Points(dGeo, dMat); dpoints.frustumCulled = false; scene.add(dpoints);
function emit(p, v, life, col, grav, dust) { const L = dust ? dparts : parts; if (L.length < PMAX) L.push({ p: p.clone(), v: v.clone(), life, col, grav: grav || 0 }); }
function stepParts(L, pos, col, geo, dt) {
  const up = new V3();
  for (let i = L.length - 1; i >= 0; i--) {
    const q = L[i]; q.life -= dt; if (q.life <= 0) { L.splice(i, 1); continue; }
    if (q.grav) { up.copy(q.p).normalize(); q.v.addScaledVector(up, -q.grav * dt); }
    q.p.addScaledVector(q.v, dt);
  }
  for (let i = 0; i < PMAX; i++) {
    const q = L[i];
    if (q) { pos[i * 3] = q.p.x; pos[i * 3 + 1] = q.p.y; pos[i * 3 + 2] = q.p.z; col[i * 3] = q.col[0]; col[i * 3 + 1] = q.col[1]; col[i * 3 + 2] = q.col[2]; }
    else { pos[i * 3] = pos[i * 3 + 1] = pos[i * 3 + 2] = 0; }
  }
  geo.attributes.position.needsUpdate = true; geo.attributes.color.needsUpdate = true;
}
const SPRAY_C = [0.55, 0.75, 1], SPLASH_C = [0.7, 0.85, 1], DUST_C = [0.42, 0.36, 0.31];

function trailFor(rock, color) {
  const n = 50, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const line = new THREE.Line(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  line.frustumCulled = false; scene.add(line); rock.trail = { line, pts: [], color: new THREE.Color(color).multiplyScalar(2.5) };
}
function updateTrail(rock) {
  const t = rock.trail; if (!t) return;
  t.pts.unshift(rock.pos.clone()); if (t.pts.length > 50) t.pts.pop();
  const pos = t.line.geometry.attributes.position, col = t.line.geometry.attributes.color;
  for (let i = 0; i < 50; i++) { const p = t.pts[Math.min(i, t.pts.length - 1)], k = (1 - i / 50) ** 1.5; pos.setXYZ(i, p.x, p.y, p.z); col.setXYZ(i, t.color.r * k, t.color.g * k, t.color.b * k); }
  pos.needsUpdate = col.needsUpdate = true;
}
function dropTrail(rock) { if (rock.trail) { scene.remove(rock.trail.line); rock.trail.line.geometry.dispose(); rock.trail = null; } }

// tether beam: a glowing tube
const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1, 8, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x7ff3ff).multiplyScalar(3), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
beam.visible = false; scene.add(beam);
function placeBeam(a, b) { beam.position.copy(a).add(b).multiplyScalar(0.5); beam.scale.set(1, a.distanceTo(b), 1); beam.quaternion.setFromUnitVectors(new V3(0, 1, 0), b.clone().sub(a).normalize()); }

// ---------------------------------------------------------------- audio
let AC = null, sprayGain = null;
function initAudio() {
  if (AC) return;
  try {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    const len = AC.sampleRate * 2, buf = AC.createBuffer(1, len, AC.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = AC.createBufferSource(); src.buffer = buf; src.loop = true;
    const f = AC.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 0.6;
    sprayGain = AC.createGain(); sprayGain.gain.value = 0; src.connect(f).connect(sprayGain).connect(AC.destination); src.start();
  } catch (e) { AC = null; }
}
function tone(f1, f2, dur, type, vol) {
  if (!AC) return; const t = AC.currentTime, o = AC.createOscillator(), g = AC.createGain();
  o.type = type || 'sine'; o.frequency.setValueAtTime(f1, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + dur);
  g.gain.setValueAtTime(vol || 0.08, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g).connect(AC.destination); o.start(t); o.stop(t + dur);
}

// ---------------------------------------------------------------- state
const UPG = [
  { id: 'nozzle',   name: 'Wide Nozzle',      desc: 'Bigger spray footprint.',                  base: 40,  k: 1.8,  max: 8 },
  { id: 'pressure', name: 'Pressure Pump',    desc: 'Longer reach, scrubs faster.',             base: 60,  k: 1.8,  max: 6 },
  { id: 'tether',   name: 'Tether Coil',      desc: `Grab heavier rocks, throw harder. Escape speed is ${ESCAPE}.`, base: 80, k: 1.85, max: 6 },
  { id: 'boots',    name: 'Grip Boots',       desc: 'Run faster.',                              base: 50,  k: 1.8,  max: 5 },
  { id: 'jetpack',  name: 'Nitrogen Jetpack', desc: 'Hold Space in the air to hover.',          base: 150, k: 2.0,  max: 4 },
];
const S = { fame: 0, up: { nozzle: 0, pressure: 0, tether: 0, boots: 0, jetpack: 0 }, launched: 0, cleanAcc: 0, lastSurface: 0, won: false, t: 0, nextMeteor: 70, seen: {} };
const stat = () => {
  const u = S.up;
  return {
    brush: 1.1 + 0.45 * u.nozzle, range: 9 + 3 * u.pressure, rate: 4.5 * (1 + 0.3 * u.pressure),
    maxMass: 1.2 * Math.pow(2, u.tether), throwMax: 20 + 4 * u.tether, grab: 10 + 1.5 * u.tether,
    speed: 6.5 + 1.4 * u.boots, jet: u.jetpack ? 4 + 2 * u.jetpack : 0, fuelMax: 1 + 0.6 * u.jetpack,
  };
};
const player = { pos: new V3(), vel: new V3(), face: new V3(), onGround: false, walk: 0, fuel: 1 };
const cam = { fwd: new V3(), pitch: 0.28, mode: 'orbit', orbitT: 0 };
let clyde, venetia, held = null, charge = 0, charging = false, measureT = 0, stats = { surface: 0, heart: 0 };
const input = { keys: {}, lmb: false, rmbEdge: false, locked: false };
let state = 'title';

// ---------------------------------------------------------------- dialogue
const sayQ = []; let sayT = 0;
const WHO = { Venetia: '#7ff3ff', Charon: '#c9c3d6', Eris: '#ff9a8a', Clyde: '#ffb26b' };
function say(who, text, dur) { sayQ.push({ who, text, dur: dur || Math.max(3.5, text.length * 0.06) }); }
function once(key, who, text) { if (S.seen[key]) return; S.seen[key] = 1; say(who, text); }
function updateSay(dt) {
  const el = $('say');
  if (sayT > 0) { sayT -= dt; if (sayT <= 0) el.style.display = 'none'; return; }
  if (!sayQ.length) return;
  const s = sayQ.shift(); sayT = s.dur;
  el.innerHTML = `<b class="who" style="color:${WHO[s.who] || '#fff'}">${s.who.toUpperCase()}</b>${s.text}`; el.style.display = 'block';
  if (s.who === 'Venetia') tone(900, 1300, 0.08, 'sine', 0.04);
}
const CHARON_LINES = ["You missed a spot.", "I'm tidally locked. I see everything you do. Everything.", "Still scrubbing? Admirable. Pointless, but admirable.", "Remember when we were a double planet? Good times."];
const ERIS_LINES = ["Cleaning won't make you a planet, dwarf.", "I'm heavier than you. Scrub THAT off.", "The IAU called. They're laughing."];
let chatT = 40, popT = 0;
function pop(text) { const el = $('pop'); el.textContent = text; el.style.opacity = 1; popT = 1.2; }

// ---------------------------------------------------------------- helpers
const tmp = new V3(), tmp2 = new V3(), up = new V3(), right = new V3(), m4 = new THREE.Matrix4();
function tangent(v, n) { return v.addScaledVector(n, -v.dot(n)); }
function orient(obj, upv, fwd) {
  const z = fwd.clone().normalize(), y = upv.clone().normalize(), x = new V3().crossVectors(y, z).normalize(); z.crossVectors(x, y);
  m4.makeBasis(x, y, z); obj.quaternion.setFromRotationMatrix(m4);
}
function rayTerrain(o, d, maxT) {
  let prev = 0;
  for (let t = 0.25; t <= maxT; t += 0.25) {
    tmp.copy(o).addScaledVector(d, t);
    if (tmp.length() < heightAt(tmp2.copy(tmp).normalize())) {
      let a = prev, b = t;
      for (let i = 0; i < 7; i++) { const m = (a + b) / 2; tmp.copy(o).addScaledVector(d, m); if (tmp.length() < heightAt(tmp2.copy(tmp).normalize())) b = m; else a = m; }
      return b;
    }
    prev = t;
  }
  return -1;
}
function rayRock(o, d, maxT, filter) {
  let best = null, bt = maxT;
  for (const r of rocks) {
    if (filter && !filter(r)) continue;
    tmp.copy(r.pos).sub(o); const tc = tmp.dot(d); if (tc < 0) continue;
    const d2 = tmp.lengthSq() - tc * tc, rr = r.r * 1.05; if (d2 > rr * rr) continue;
    const t = tc - Math.sqrt(rr * rr - d2); if (t < bt) { bt = t; best = r; }
  }
  return best ? { rock: best, t: bt } : null;
}

// ---------------------------------------------------------------- world setup
function newWorld() {
  for (const r of rocks) { scene.remove(r.mesh); dropTrail(r); } rocks = [];
  const d = new V3(); let n = 0;
  while (n < 170) { d.randomDirection(); if (d.angleTo(SPAWN) < 0.08) continue; placeRockOnGround(d, 0.35 + Math.pow(Math.random(), 2.2) * 2.6); n++; }
  for (let i = 0; i < 9; i++) { d.copy(SPAWN).add(tmp.randomDirection().multiplyScalar(rnd(0.07, 0.16))).normalize(); placeRockOnGround(d, rnd(0.4, 1.4)); }
}
function spawnPlayer() {
  player.pos.copy(SPAWN).multiplyScalar(heightAt(SPAWN) + 0.1); player.vel.set(0, 0, 0);
  up.copy(SPAWN); cam.fwd.copy(dirLonLat(170, 18)).sub(SPAWN); tangent(cam.fwd, up).normalize(); player.face.copy(cam.fwd);
}

// ---------------------------------------------------------------- save / load (mask goes to IndexedDB, the rest to localStorage)
function idb() { return new Promise((res, rej) => { const r = indexedDB.open('dwarfAmbitions', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
async function idbSet(k, v) { try { const db = await idb(); await new Promise(res => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k); tx.oncomplete = res; tx.onerror = res; }); } catch (e) {} }
async function idbGet(k) { try { const db = await idb(); return await new Promise(res => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(null); }); } catch (e) { return null; } }
let maskSaveT = 0;
function save(withMask) {
  if (!S.t) return;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ S, p: player.pos.toArray(), f: cam.fwd.toArray(),
      rocks: rocks.filter(r => !r.escaped && r !== held).map(r => [+r.pos.x.toFixed(2), +r.pos.y.toFixed(2), +r.pos.z.toFixed(2), +r.r.toFixed(2)]) }));
  } catch (e) {}
  if (withMask) idbSet('mask', mask.slice());
}
async function load() {
  let data; try { data = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch (e) { data = null; }
  if (!data) return false;
  Object.assign(S, data.S); S.up = Object.assign({ nozzle: 0, pressure: 0, tether: 0, boots: 0, jetpack: 0 }, data.S.up);
  for (const r of rocks) scene.remove(r.mesh); rocks = [];
  for (const [x, y, z, r] of data.rocks) makeRock(new V3(x, y, z), r).state = 'air';
  player.pos.fromArray(data.p); cam.fwd.fromArray(data.f); player.face.copy(cam.fwd);
  const m = await idbGet('mask'); if (m && m.length === mask.length) mask.set(m);
  return true;
}

// ---------------------------------------------------------------- input
const canvas = renderer.domElement;
addEventListener('keydown', e => {
  input.keys[e.code] = true;
  if (e.code === 'Tab') { e.preventDefault(); if (state === 'play' || state === 'shop') toggleShop(); }
  if (e.code === 'Escape' && state === 'shop') toggleShop(false);
});
addEventListener('keyup', e => { input.keys[e.code] = false; });
addEventListener('blur', () => { input.keys = {}; input.lmb = false; });
canvas.addEventListener('mousedown', e => {
  initAudio();
  if (state === 'play' && !input.locked) { canvas.requestPointerLock(); return; }
  if (state !== 'play') return;
  if (e.button === 0) input.lmb = true;
  if (e.button === 2) input.rmbEdge = true;
});
addEventListener('mouseup', e => { if (e.button === 0) input.lmb = false; });
addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('pointerlockchange', () => { input.locked = document.pointerLockElement === canvas; if (!input.locked) input.lmb = false; });
addEventListener('mousemove', e => {
  if (!input.locked || state !== 'play') return;
  up.copy(player.pos).normalize();
  cam.fwd.applyAxisAngle(up, -e.movementX * 0.0025);
  cam.pitch = clamp(cam.pitch + e.movementY * 0.0022, -0.55, 1.25);
});
function toggleShop(force) {
  const open = force != null ? force : state !== 'shop';
  state = open ? 'shop' : 'play'; $('shop').style.display = open ? 'block' : 'none';
  if (open) { document.exitPointerLock?.(); renderShop(); } else canvas.requestPointerLock?.();
}
const cost = u => Math.round(u.base * Math.pow(u.k, S.up[u.id]));
function renderShop() {
  $('shopList').innerHTML = UPG.map(u => {
    const lv = S.up[u.id], c = cost(u), maxed = lv >= u.max;
    return `<div class="up"><div class="n"><b>${u.name} <span>Lv ${lv}/${u.max}</span></b><span>${u.desc}</span></div><button data-id="${u.id}" ${maxed || S.fame < c ? 'disabled' : ''}>${maxed ? 'MAX' : c + ' ★'}</button></div>`;
  }).join('');
  $('shopList').querySelectorAll('button').forEach(b => b.onclick = () => {
    const u = UPG.find(x => x.id === b.dataset.id), c = cost(u);
    if (S.fame >= c && S.up[u.id] < u.max) { S.fame -= c; S.up[u.id]++; tone(500, 1000, 0.2, 'triangle', 0.06); renderShop(); updateHud(); }
  });
}

// ---------------------------------------------------------------- per-frame logic
function updatePlayer(dt) {
  const st = stat();
  up.copy(player.pos).normalize(); tangent(cam.fwd, up).normalize(); right.crossVectors(cam.fwd, up).normalize();
  const k = input.keys;
  const mv = new V3().addScaledVector(cam.fwd, (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0)).addScaledVector(right, (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0));
  const moving = mv.lengthSq() > 0; if (moving) mv.normalize().multiplyScalar(st.speed * (k.ShiftLeft ? 1.5 : 1));
  const vr = player.vel.dot(up), vt = tmp.copy(player.vel).addScaledVector(up, -vr);
  vt.lerp(mv, 1 - Math.exp(-(player.onGround ? 12 : 2.5) * dt));
  let nvr = vr - G_PLAYER * dt;
  if (k.Space && player.onGround) { nvr = 6.2; player.onGround = false; tone(300, 520, 0.12, 'sine', 0.04); }
  else if (k.Space && !player.onGround && st.jet && player.fuel > 0 && vr < 3.5) {
    nvr += (G_PLAYER + st.jet) * dt; player.fuel = Math.max(0, player.fuel - dt);
    emit(tmp2.copy(player.pos).addScaledVector(up, 0.9).addScaledVector(player.face, -0.5), up.clone().multiplyScalar(-6).add(new V3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1))), 0.4, [0.8, 0.95, 1]);
  }
  if (player.onGround) player.fuel = Math.min(st.fuelMax, player.fuel + dt * 0.8);
  player.vel.copy(vt).addScaledVector(up, nvr);
  player.pos.addScaledVector(player.vel, dt);
  up.copy(player.pos).normalize();
  const h = heightAt(up), alt = player.pos.length() - h;
  if (alt <= 0 || (player.onGround && alt < 0.35 && player.vel.dot(up) <= 0.5)) {
    player.pos.copy(up).multiplyScalar(h); const r = player.vel.dot(up); if (r < 0) player.vel.addScaledVector(up, -r); player.onGround = true;
  } else player.onGround = false;
  for (const r of rocks) {
    if (r === held || r.escaped) continue;
    tmp.copy(player.pos).addScaledVector(up, 0.8).sub(r.pos); const d = tmp.length(), min = r.r * 0.9 + 0.38;
    if (d < min && d > 0.001) {
      tmp.multiplyScalar(1 / d); player.pos.addScaledVector(tmp, min - d);
      const vn = player.vel.dot(tmp); if (vn < 0) player.vel.addScaledVector(tmp, -vn);
      if (tmp.dot(up) > 0.6) player.onGround = true;
    }
  }
  const aiming = input.lmb || held;
  const target = aiming ? cam.fwd : (moving ? tmp2.copy(mv).normalize() : player.face);
  player.face.lerp(target, 1 - Math.exp(-10 * dt)); tangent(player.face, up).normalize();
  clyde.g.position.copy(player.pos); orient(clyde.g, up, player.face);
  const sp = moving && player.onGround ? 1 : 0; player.walk += dt * (st.speed * 1.5) * sp;
  const sw = Math.sin(player.walk) * 0.75 * sp;
  clyde.legL.rotation.x = player.onGround ? sw : -0.5; clyde.legR.rotation.x = player.onGround ? -sw : 0.3;
  clyde.armL.rotation.x = player.onGround ? -sw * 0.8 : -0.9;
  clyde.armR.rotation.x = aiming ? lerp(clyde.armR.rotation.x, -1.45 - cam.pitch * 0.15, 0.3) : (player.onGround ? sw * 0.8 : -0.9);
  clyde.armR.rotation.z = aiming ? 0.18 : 0;
}

function updateCamera(dt) {
  up.copy(player.pos).normalize();
  if (camera.view && camera.view.enabled && cam.mode !== 'orbit') camera.clearViewOffset();
  if (cam.mode === 'manual') return;
  if (cam.mode === 'orbit') { // title screen
    cam.orbitT += dt * 0.04;
    const T = window.__titleCam || [0.3, -0.2, -0.9, 3.8, 0.3, -1.0, 0.2, -0.2];
    const side = new V3().crossVectors(sunDir, charonDir).normalize();
    const dir = sunDir.clone().multiplyScalar(T[0]).addScaledVector(charonDir, T[1]).addScaledVector(side, T[2] + Math.sin(cam.orbitT) * 0.05).normalize();
    camera.position.copy(dir).multiplyScalar(T[3] * R); camera.up.set(0, 1, 0);
    camera.lookAt(charonDir.clone().multiplyScalar(CHARON_DIST * T[4])); camera.translateX(T[5] * R);
    camera.setViewOffset(innerWidth, innerHeight, -innerWidth * (T[6] || 0), -innerHeight * (T[7] || 0), innerWidth, innerHeight);
    return;
  }
  if (cam.mode === 'photo') {
    right.crossVectors(player.face, up).normalize();
    camera.position.copy(player.pos).addScaledVector(up, 1.45).addScaledVector(player.face, 3.0).addScaledVector(right, -1.1);
    camera.up.copy(up); camera.lookAt(tmp.copy(player.pos).addScaledVector(up, 1.15)); return;
  }
  right.crossVectors(cam.fwd, up).normalize();
  const dist = 5.2, cp = Math.cos(cam.pitch), spch = Math.sin(cam.pitch);
  const pivot = tmp2.copy(player.pos).addScaledVector(up, 1.7).addScaledVector(right, 0.75);
  camera.position.copy(pivot).addScaledVector(cam.fwd, -dist * cp).addScaledVector(up, dist * spch);
  const cd = tmp.copy(camera.position).normalize(), ch = heightAt(cd) + 0.5;
  if (camera.position.length() < ch) camera.position.copy(cd).multiplyScalar(ch);
  camera.up.copy(up);
  camera.lookAt(tmp.copy(pivot).addScaledVector(cam.fwd, 4).addScaledVector(up, -spch * 2.5));
}

const aimO = new V3(), aimD = new V3();
function updateTools(dt) {
  const st = stat();
  camera.getWorldPosition(aimO); camera.getWorldDirection(aimD);
  const nozzle = clyde.nozzle.getWorldPosition(new V3());
  if (input.rmbEdge) {
    input.rmbEdge = false;
    if (held) { held.state = 'air'; held.vel.copy(player.vel); held = null; beam.visible = false; tone(400, 200, 0.12, 'sine', 0.04); }
    else {
      const hit = rayRock(aimO, aimD, st.grab + 5.2, r => !r.escaped && r.pos.distanceTo(player.pos) < st.grab + r.r);
      if (hit) {
        if (hit.rock.mass > st.maxMass) { pop('Too heavy! Upgrade Tether Coil'); tone(160, 110, 0.25, 'square', 0.04); once('heavy', 'Venetia', "That one's way too heavy for the tether. Upgrade the Tether Coil, or start with smaller squatters."); }
        else { held = hit.rock; held.state = 'held'; dropTrail(held); tone(500, 800, 0.12, 'sine', 0.05); once('grab', 'Venetia', `Got it! Hold Left Mouse to charge, release to throw. Faster than ${ESCAPE} and it never comes back.`); }
      }
    }
  }
  if (sprayGain) sprayGain.gain.value = 0;
  if (held) {
    up.copy(player.pos).normalize(); right.crossVectors(cam.fwd, up).normalize();
    const want = tmp.copy(player.pos).addScaledVector(up, 1.6 + held.r * 0.6).addScaledVector(cam.fwd, 1.6 + held.r * 1.3).addScaledVector(right, 0.3);
    held.pos.lerp(want, 1 - Math.exp(-10 * dt)); held.mesh.rotateY(dt * 1.5);
    beam.visible = true; placeBeam(nozzle, held.pos);
    if (input.lmb) { charging = true; charge = Math.min(1, charge + dt / 0.9); }
    else if (charging) {
      charging = false;
      const speed = lerp(5, st.throwMax, charge);
      held.vel.copy(aimD).multiplyScalar(speed).add(player.vel); held.state = 'air'; held.thrown = true;
      held.spin.set(rnd(-3, 3), rnd(-3, 3), rnd(-3, 3)); trailFor(held, speed >= ESCAPE - 0.5 ? 0x9fdcff : 0xd8c8b0);
      tone(700, 200, 0.25, 'sawtooth', 0.05); held = null; beam.visible = false; charge = 0;
    }
    return;
  }
  charge = 0; charging = false;
  if (!input.lmb) return;
  if (sprayGain) sprayGain.gain.value = 0.05;
  const maxT = st.range + 6;
  const t = rayTerrain(aimO, aimD, maxT);
  const rh = rayRock(aimO, aimD, t > 0 ? t : maxT, r => !r.escaped);
  let hitP = null, hitRock = null;
  if (rh) { hitRock = rh.rock; hitP = aimO.clone().addScaledVector(aimD, rh.t); }
  else if (t > 0) hitP = aimO.clone().addScaledVector(aimD, t);
  const dir = (hitP ? tmp.copy(hitP).sub(nozzle) : tmp.copy(aimD).multiplyScalar(st.range)).normalize().clone();
  const inRange = hitP && hitP.distanceTo(nozzle) <= st.range;
  const life = hitP && inRange ? hitP.distanceTo(nozzle) / 32 : st.range / 32;
  for (let i = 0; i < 24; i++) {
    const v = dir.clone().multiplyScalar(32).add(new V3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(0.8 + st.brush * 0.8));
    emit(nozzle, v, life * rnd(0.85, 1), SPRAY_C);
  }
  if (!hitP || !inRange) return;
  if (hitRock) {
    if (hitRock.state === 'ground' && hitRock.mass < 0.6) { hitRock.state = 'air'; hitRock.vel.addScaledVector(dir, 3 / hitRock.mass); once('push', 'Venetia', "Ha! Small pebbles get pushed around by the spray."); }
    return;
  }
  const n = hitP.clone().normalize();
  paintMask(n, st.brush, 1 - Math.exp(-st.rate * dt), false);
  for (let i = 0; i < 6; i++) emit(hitP.clone().addScaledVector(n, 0.05), n.clone().multiplyScalar(rnd(1, 3.5)).add(new V3(rnd(-2, 2), rnd(-2, 2), rnd(-2, 2))), rnd(0.25, 0.5), SPLASH_C, 6);
  if (Math.random() < 0.5) emit(hitP.clone().addScaledVector(n, 0.2), n.clone().multiplyScalar(rnd(0.5, 1.5)).add(new V3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1))), rnd(0.6, 1.1), [0.55, 0.5, 0.46], 1, true);
}

function updateRocks(dt) {
  for (const r of rocks) {
    if (r.state !== 'air' || r === held) continue;
    const d = r.pos.length(); up.copy(r.pos).multiplyScalar(1 / d);
    const g = G_ROCK * (R / d) * (R / d);
    r.vel.addScaledVector(up, -g * dt); r.pos.addScaledVector(r.vel, dt);
    r.mesh.rotation.x += r.spin.x * dt; r.mesh.rotation.y += r.spin.y * dt;
    updateTrail(r);
    const energy = 0.5 * r.vel.lengthSq() - G_ROCK * R * R / d;
    if (!r.escaped && energy > 0 && d > R * 1.25 && r.vel.dot(up) > 0) {
      r.escaped = true; S.launched++;
      const f = Math.round(15 + r.mass * 12); S.fame += f; pop(`☄️ Escaped! +${f} ★`); tone(600, 1400, 0.5, 'triangle', 0.07);
      if (S.launched === 1) say('Venetia', "Bye bye! That rock just left the neighborhood. One day, someone on Earth will call it a comet.");
      else if (r.meteor) say('Venetia', "Return to sender!");
    }
    if (r.escaped && d > R * 5) { r.dead = true; continue; }
    if (r.escaped) continue;
    const h = heightAt(up) + r.r * 0.45;
    if (d < h) {
      r.pos.copy(up).multiplyScalar(h);
      const vn = r.vel.dot(up), speed = r.vel.length();
      if (speed > 7) {
        paintMask(up, clamp(r.r * (r.meteor ? 4.5 : 1.6), 1, 7), r.meteor ? 0.95 : 0.6, true);
        for (let i = 0; i < 40; i++) emit(r.pos, up.clone().multiplyScalar(rnd(2, 8)).add(new V3(rnd(-5, 5), rnd(-5, 5), rnd(-5, 5))), rnd(0.8, 1.8), DUST_C, 3, true);
        tone(120, 50, 0.35, 'sine', 0.12);
        if (r.thrown && !r.meteor) once('mess', 'Venetia', `Ouch. It fell back and made a mess. Escape speed here is about ${ESCAPE}. The Tether Coil upgrade throws harder.`);
        if (r.meteor) { r.meteor = false; dropTrail(r); }
      }
      r.vel.addScaledVector(up, -vn * 1.35).multiplyScalar(0.55);
      if (r.vel.length() < 1.2) { r.state = 'ground'; r.vel.set(0, 0, 0); r.thrown = false; dropTrail(r); }
    }
  }
  if (rocks.some(r => r.dead)) rocks = rocks.filter(r => { if (r.dead) { scene.remove(r.mesh); dropTrail(r); } return !r.dead; });
}

function updateWorld(dt) {
  S.t += dt;
  S.nextMeteor -= dt;
  if (S.nextMeteor <= 0) {
    S.nextMeteor = rnd(60, 95);
    up.copy(player.pos).normalize();
    const d = up.clone().add(new V3().randomDirection().multiplyScalar(0.18)).normalize();
    const rk = makeRock(d.clone().multiplyScalar(R + 120), rnd(0.5, 1.4), 'air');
    rk.vel.copy(d).multiplyScalar(-30).add(new V3().randomDirection().multiplyScalar(3)); rk.meteor = true; trailFor(rk, 0xffb070);
    say('Venetia', "Incoming! Another neighbor is dropping by. Uninvited, as usual.");
  }
  chatT -= dt;
  if (chatT <= 0) { chatT = rnd(55, 90); Math.random() < 0.55 ? say('Charon', CHARON_LINES[Math.random() * CHARON_LINES.length | 0]) : say('Eris', ERIS_LINES[Math.random() * ERIS_LINES.length | 0] + ' <i>(radio)</i>'); }
  measureT -= dt;
  if (measureT <= 0) {
    measureT = 0.5; stats = measure();
    const gained = stats.surface - S.lastSurface; S.lastSurface = stats.surface;
    if (gained > 0) { S.cleanAcc += gained * 100 * 120; const f = Math.floor(S.cleanAcc); if (f > 0) { S.fame += f; S.cleanAcc -= f; } }
    if (stats.surface > 0.0005) once('clean1', 'Venetia', "Look at that! Pure Pluto under all the Kuiper dust. Every bit you clean earns fame. Press TAB to spend it.");
    if (stats.heart > 0.05) once('heart1', 'Venetia', "Wait... is that... the heart? Keep going, it's huge!");
    if (stats.heart > 0.6) once('heart2', 'Venetia', "THERE it is. Tombaugh Regio. Pluto's heart. The whole Solar System can see it now.");
    if (stats.surface > 0.25) once('c25', 'Charon', "A quarter clean. I'll admit it. I'm a little impressed.");
    updateHud();
  }
  if (state === 'play' && S.t > 14 && !S.seen.grab) { const near = rocks.find(r => r.state === 'ground' && r.pos.distanceTo(player.pos) < 7 && r.mass <= stat().maxMass); if (near) once('rockhint', 'Venetia', "See that rock? It's a squatter. Right Mouse grabs it with the tether."); }
  up.copy(player.pos).normalize(); right.crossVectors(player.face, up).normalize();
  const vt = tmp.copy(player.pos).addScaledVector(up, 2.35 + Math.sin(S.t * 2.2) * 0.12).addScaledVector(right, -0.95).addScaledVector(player.face, -0.3);
  venetia.position.lerp(vt, 1 - Math.exp(-3 * dt));
  orient(venetia, up, tmp2.copy(cam.mode === 'photo' ? camera.position : player.pos).sub(venetia.position).add(player.face.clone().multiplyScalar(cam.mode === 'photo' ? 0 : 6)).normalize());
  for (const p of venetia.userData.props) p.rotation.y += 0.9;
  sun.position.copy(player.pos).addScaledVector(sunDir, 150); sun.target.position.copy(player.pos);
  hemi.position.copy(player.pos).normalize();
  { // sky fill follows the local time of day; the title view gets a real terminator
    const day = state === 'title' ? 0 : smooth(-0.25, 0.35, hemi.position.dot(sunDir));
    hemi.intensity = lerp(0.12, 0.9, day); amb.intensity = lerp(0.06, 0.35, day);
    sun.intensity = state === 'title' ? 4.5 : 2.9;
  }
  sunSprite.position.copy(sunDir).multiplyScalar(8000);
  if (!S.won && clearance() >= 0.97) { S.won = true; save(true); document.exitPointerLock?.(); state = 'win'; $('win').style.display = 'flex'; tone(330, 660, 1, 'triangle', 0.1); }
}

const debrisFrac = () => S.launched / Math.max(1, S.launched + rocks.filter(r => !r.escaped).length);
const clearance = () => 0.65 * stats.surface + 0.35 * debrisFrac();
function updateHud() {
  const c = clearance();
  $('clrPct').textContent = (c * 100).toFixed(1) + '%'; $('clrBar').style.width = (c * 100) + '%';
  $('cSurf').textContent = (stats.surface * 100).toFixed(2) + '%';
  $('cDeb').textContent = `${S.launched} / ${S.launched + rocks.filter(r => !r.escaped).length}`;
  $('cHeart').textContent = (stats.heart * 100).toFixed(0) + '%';
  $('fameN').textContent = S.fame + ' ★';
  $('fuel').style.display = stat().jet ? 'block' : 'none';
}

// ---------------------------------------------------------------- main loop
let last = performance.now();
function frame(now) {
  const dt = Math.min(1 / 30, (now - last) / 1000); last = now;
  if (state === 'play') { updatePlayer(dt); updateTools(dt); }
  if (state === 'play' || state === 'shop') { updateRocks(dt); updateWorld(dt); updateSay(dt); }
  else if (state === 'title') updateWorld(0.0001);
  stepParts(parts, pPos, pCol, pGeo, dt); stepParts(dparts, dPos, dCol, dGeo, dt);
  updateCamera(dt);
  const inside = camera.position.length() < HAZE_R ? 1 : 0;
  hazeMat.uniforms.inside.value = inside; hazeMat.side = inside ? THREE.BackSide : THREE.FrontSide; hazeMat.uniforms.camPos.value.copy(camera.position);
  flushMask();
  $('charge').style.display = held ? 'block' : 'none'; $('chargeI').style.width = (charge * 100) + '%';
  $('chargeI').style.background = lerp(5, stat().throwMax, charge) >= ESCAPE ? '#7dffa8' : '#ffd27d';
  $('fuelI').style.width = (player.fuel / stat().fuelMax * 100) + '%';
  if (popT > 0) { popT -= dt; if (popT <= 0) $('pop').style.opacity = 0; }
  composer.render();
  requestAnimationFrame(frame);
}

function startPlay() {
  $('title').style.display = 'none'; $('hud').style.display = 'block';
  state = 'play'; cam.mode = 'follow'; canvas.requestPointerLock?.(); updateHud();
  if (!S.seen.intro) {
    S.seen.intro = 1;
    say('Venetia', "Morning, Clyde! The IAU says Pluto isn't a planet because it hasn't <b>cleared its neighborhood</b>.");
    say('Clyde', "So... we clean it?");
    say('Venetia', "We clean ALL of it. Hold <b>Left Mouse</b> to spray. Somewhere under this Kuiper dust is Pluto's heart.");
  } else say('Venetia', "Welcome back, Clyde. The dust didn't clean itself.");
}

// ---------------------------------------------------------------- boot
const loadMsg = t => { $('loading').textContent = t; return new Promise(r => setTimeout(r, 20)); };
(async () => {
  await loadMsg('SHAPING PLUTO…'); buildHeights();
  await loadMsg('PAINTING THE SURFACE…'); generatePlutoTextures();
  await loadMsg('BUILDING THE WORLD…'); buildPlanet();
  clyde = makeClyde(); scene.add(clyde.g); venetia = makeVenetia(); scene.add(venetia);
  newWorld(); spawnPlayer();
  if (localStorage.getItem(SAVE_KEY) && await load()) { $('btnPlay').textContent = 'Continue'; $('btnNew').style.display = 'inline-block'; }
  maskTex.needsUpdate = true; renderer.initTexture(maskTex);
  stats = measure(); S.lastSurface = stats.surface;
  up.copy(player.pos).normalize(); clyde.g.position.copy(player.pos); orient(clyde.g, up, player.face);
  venetia.position.copy(player.pos).addScaledVector(up, 2.3);
  $('loading').style.display = 'none';
  requestAnimationFrame(frame);
})();
$('btnPlay').onclick = () => startPlay();
$('btnNew').onclick = async () => { if (!confirm('Start over? Your progress will be lost.')) return; localStorage.removeItem(SAVE_KEY); await idbSet('mask', null); location.reload(); };
$('btnKeep').onclick = () => { $('win').style.display = 'none'; state = 'play'; canvas.requestPointerLock?.(); };
setInterval(() => { if (state === 'play' || state === 'shop') { maskSaveT++; save(maskSaveT % 3 === 0); } }, 10000);
addEventListener('beforeunload', () => save(true));

// debug / screenshot hooks
window.__dbg = {
  S, player, cam, camera, V3, input, stat, measure, paintMask, dirLonLat, heightAt, toggleShop,
  get held() { return held; }, get rocks() { return rocks; }, get stats() { return stats; },
  start: startPlay, setState: s => { state = s; },
  grab(r) { held = r; r.state = 'held'; dropTrail(r); },
  step(n, dt) { for (let i = 0; i < n; i++) { updatePlayer(dt); updateCamera(dt); camera.updateMatrixWorld(); updateTools(dt); updateRocks(dt); updateWorld(dt); updateSay(dt); } },
  teleport(lon, lat, faceLon, faceLat) {
    const d = dirLonLat(lon, lat); player.pos.copy(d).multiplyScalar(heightAt(d) + 0.05); player.vel.set(0, 0, 0);
    cam.fwd.copy(dirLonLat(faceLon, faceLat)).sub(d); tangent(cam.fwd, d).normalize(); player.face.copy(cam.fwd);
  },
};
