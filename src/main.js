// Dwarf Ambitions: a cleaning game on Pluto.
import * as THREE from 'three';

const $ = id => document.getElementById(id);
const V3 = THREE.Vector3;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);

// ---------------------------------------------------------------- world constants
const R = 40;              // Pluto radius (game units ~ meters, scaled down a lot)
const G_ROCK = 5;          // surface gravity for rocks; escape speed = sqrt(2*G*R) = 20
const G_PLAYER = 5.5;
const MW = 2048, MH = 1024; // dirt mask resolution (equirectangular)
const PPU = MW / (2 * Math.PI * R); // mask pixels per world unit
const SAVE_KEY = 'dwarfAmbitions3d.save.v1';
const ESCAPE = Math.sqrt(2 * G_ROCK * R);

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
function worley(x, y, z) { // returns F2-F1 (small near cell borders)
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
  let phi = Math.atan2(d.z, -d.x); if (phi < 0) phi += Math.PI * 2;
  return { phi, theta: Math.acos(clamp(d.y, -1, 1)) };
}
const dirLonLat = (lon, lat) => dirFromAngles(lon * Math.PI / 180, (90 - lat) * Math.PI / 180);
// Pluto's heart (Tombaugh Regio). Negative inside.
function heartF(lonDeg, latDeg) {
  const x = (lonDeg - 180) / 38, y = (latDeg - 18) / 32, q = x * x + y * y - 1;
  return { f: q * q * q - x * x * y * y * y, x };
}

// ---------------------------------------------------------------- terrain height
function heightAt(d) {
  let h = R + 1.5 * fbm(d.x * 2.2 + 11, d.y * 2.2, d.z * 2.2, 4) + 0.3 * fbm(d.x * 9, d.y * 9, d.z * 9, 2);
  const a = anglesOf(d), lon = a.phi * 180 / Math.PI, lat = 90 - a.theta * 180 / Math.PI;
  const hf = heartF(lon, lat);
  if (hf.f < 0.05) { // Sputnik Planitia: the flat icy western lobe of the heart
    const s = smooth(0.05, -0.2, hf.f) * smooth(0.35, -0.05, hf.x);
    h = lerp(h, R - 0.7 + 0.06 * fbm(d.x * 6, d.y * 6, d.z * 6, 2), s);
  }
  return h;
}

// ---------------------------------------------------------------- renderer / scene
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x020309);
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 6000);
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });

const SPAWN = dirLonLat(132, 16);
const sunDir = new V3().copy(SPAWN).multiplyScalar(0.7).add(dirLonLat(222, 30).multiplyScalar(0.55)).add(new V3(0, 0.35, 0)).normalize();
const hemi = new THREE.HemisphereLight(0xaab8e0, 0x5a4232, 1.25); scene.add(hemi);
scene.add(new THREE.AmbientLight(0x505a78, 0.6));
const sun = new THREE.DirectionalLight(0xfff1e0, 3.2);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 160 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);

// ---------------------------------------------------------------- sky: stars, Sun, Charon, Neptune
function radialTex(stops, size = 128) {
  const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d');
  const g = x.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  stops.forEach(([o, col]) => g.addColorStop(o, col)); x.fillStyle = g; x.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
{
  const n = 5000, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), v = new V3();
  for (let i = 0; i < n; i++) {
    v.randomDirection().multiplyScalar(2500); pos.set([v.x, v.y, v.z], i * 3);
    const k = Math.random(), b = 0.4 + Math.random() * 0.6;
    col.set(k < 0.15 ? [b, b * 0.85, b * 0.7] : k < 0.3 ? [b * 0.8, b * 0.9, b] : [b, b, b], i * 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, depthWrite: false })));
  // milky band
  const band = new THREE.Mesh(new THREE.SphereGeometry(2400, 32, 16), new THREE.MeshBasicMaterial({ side: THREE.BackSide, transparent: true, opacity: 0.0 }));
  scene.add(band);
}
const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTex([[0, 'rgba(255,255,255,1)'], [0.08, 'rgba(255,245,220,1)'], [0.25, 'rgba(255,210,150,0.35)'], [1, 'rgba(255,180,100,0)']]), blending: THREE.AdditiveBlending, depthWrite: false }));
sunSprite.scale.set(260, 260, 1); scene.add(sunSprite);
const charonDir = dirLonLat(62, 8);
let charon, neptune;
{
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const x = c.getContext('2d'), img = x.createImageData(512, 256), d = new V3();
  for (let j = 0; j < 256; j++) for (let i = 0; i < 512; i++) {
    dirFromAngles(i / 512 * Math.PI * 2, j / 256 * Math.PI, d);
    const n = fbm(d.x * 5, d.y * 5, d.z * 5, 4) * 0.5 + 0.5, lat = 90 - j / 256 * 180;
    let r = 120 + n * 70, g = 118 + n * 66, b = 120 + n * 64;
    const red = smooth(52, 70, lat + fbm(d.x * 8, d.y * 8, d.z * 8, 2) * 10); // Mordor Macula, Charon's red north pole
    r = lerp(r, 110, red); g = lerp(g, 52, red); b = lerp(b, 40, red);
    const k = (j * 512 + i) * 4; img.data[k] = r; img.data[k + 1] = g; img.data[k + 2] = b; img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  charon = new THREE.Mesh(new THREE.SphereGeometry(20, 64, 32), new THREE.MeshStandardMaterial({ map: t, roughness: 1 }));
  charon.position.copy(charonDir).multiplyScalar(175); charon.lookAt(0, 0, 0); scene.add(charon);
  neptune = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTex([[0, 'rgba(170,200,255,1)'], [0.18, 'rgba(90,130,255,0.9)'], [0.4, 'rgba(60,100,255,0.15)'], [1, 'rgba(60,100,255,0)']]), blending: THREE.AdditiveBlending, depthWrite: false }));
  neptune.scale.set(40, 40, 1); neptune.position.copy(sunDir).multiplyScalar(-1).add(new V3(0.3, 0.5, 0.2)).normalize().multiplyScalar(2000); scene.add(neptune);
}

// ---------------------------------------------------------------- Pluto textures: base (clean), dirt colour, dirt mask
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
const baseCanvas = makeCanvas(MW, MH), dirtCanvas = makeCanvas(1024, 512), maskCanvas = makeCanvas(MW, MH);
const mctx = maskCanvas.getContext('2d');
const HEART_CELLS = []; // sample-grid cells inside the heart
const SW = 128, SH = 64; // stats sampling grid

function generatePlutoTextures() {
  const w = 1024, h = 512, d = new V3();
  const bc = makeCanvas(w, h), bx = bc.getContext('2d'), bimg = bx.createImageData(w, h);
  const dx = dirtCanvas.getContext('2d'), dimg = dx.createImageData(w, h);
  const mc = makeCanvas(512, 256), mx = mc.getContext('2d'), mimg = mx.createImageData(512, 256);
  for (let j = 0; j < h; j++) {
    const theta = (j + 0.5) / h * Math.PI, lat = 90 - theta * 180 / Math.PI;
    for (let i = 0; i < w; i++) {
      const phi = (i + 0.5) / w * Math.PI * 2, lon = phi * 180 / Math.PI;
      dirFromAngles(phi, theta, d);
      const n = fbm(d.x * 4 + 3, d.y * 4, d.z * 4, 5) * 0.5 + 0.5, n2 = fbm(d.x * 14, d.y * 14, d.z * 14, 2);
      // tan / peach plains
      let r = lerp(176, 232, n), g = lerp(124, 196, n), b = lerp(86, 158, n);
      // Cthulhu Macula: dark red-brown tholin band west of the heart
      const cth = smooth(0.1, 0.45, (1 - Math.abs(lat + 5) / 22) * (1 - Math.abs(lon - 100) / 60) + fbm(d.x * 6, d.y * 6, d.z * 6, 3) * 0.35);
      r = lerp(r, 92 + n * 30, cth); g = lerp(g, 44 + n * 16, cth); b = lerp(b, 32 + n * 12, cth);
      // bluish methane frost at the poles
      const pole = smooth(55, 75, Math.abs(lat) + n2 * 8);
      r = lerp(r, 196, pole); g = lerp(g, 192, pole); b = lerp(b, 204, pole);
      // craters / speckle
      if (n2 > 0.42) { r *= 0.86; g *= 0.86; b *= 0.86; }
      // the heart: bright nitrogen ice, with convection cells in Sputnik Planitia
      const hf = heartF(lon, lat), hm = smooth(0.04, -0.12, hf.f + fbm(d.x * 10, d.y * 10, d.z * 10, 2) * 0.04);
      if (hm > 0) {
        let hr = 246, hg = 236, hb = 220;
        if (hf.x < 0.3) { const cell = worley(d.x * 22, d.y * 22, d.z * 22); const line = smooth(0.12, 0.0, cell); hr -= line * 40; hg -= line * 46; hb -= line * 50; }
        r = lerp(r, hr, hm); g = lerp(g, hg, hm); b = lerp(b, hb, hm);
      }
      const k = (j * w + i) * 4;
      bimg.data[k] = r; bimg.data[k + 1] = g; bimg.data[k + 2] = b; bimg.data[k + 3] = 255;
      // Kuiper dust: grey-brown grime with darker smudges
      const dn = fbm(d.x * 7 + 50, d.y * 7, d.z * 7, 4) * 0.5 + 0.5, sm = smooth(0.55, 0.75, fbm(d.x * 3 - 20, d.y * 3, d.z * 3, 3) * 0.5 + 0.5);
      dimg.data[k] = lerp(70, 104, dn) * (1 - sm * 0.35); dimg.data[k + 1] = lerp(60, 90, dn) * (1 - sm * 0.35); dimg.data[k + 2] = lerp(52, 78, dn) * (1 - sm * 0.3); dimg.data[k + 3] = 255;
    }
  }
  bx.putImageData(bimg, 0, 0); dx.putImageData(dimg, 0, 0);
  const bctx = baseCanvas.getContext('2d'); bctx.imageSmoothingQuality = 'high'; bctx.drawImage(bc, 0, 0, MW, MH);
  // initial dirt: almost everything is filthy
  for (let j = 0; j < 256; j++) for (let i = 0; i < 512; i++) {
    dirFromAngles((i + 0.5) / 512 * Math.PI * 2, (j + 0.5) / 256 * Math.PI, d);
    const a = clamp(0.8 + 0.4 * fbm(d.x * 5 + 9, d.y * 5, d.z * 5, 3), 0.6, 1);
    const k = (j * 512 + i) * 4; mimg.data[k] = mimg.data[k + 1] = mimg.data[k + 2] = 255; mimg.data[k + 3] = a * 255;
  }
  mx.putImageData(mimg, 0, 0); mctx.imageSmoothingQuality = 'high'; mctx.drawImage(mc, 0, 0, MW, MH);
  for (let j = 0; j < SH; j++) for (let i = 0; i < SW; i++) {
    const lon = (i + 0.5) / SW * 360, lat = 90 - (j + 0.5) / SH * 180;
    if (heartF(lon, lat).f < -0.02) HEART_CELLS.push(j * SW + i);
  }
}

// ---------------------------------------------------------------- Pluto mesh
let planet, maskTex;
function detailTexture() { // tileable grain so the ground has texture up close
  const N = 256, c = makeCanvas(N, N), x = c.getContext('2d'), img = x.createImageData(N, N), P = 16;
  const tn = (u, v, p) => { // periodic value noise
    const xi = Math.floor(u), yi = Math.floor(v), xf = u - xi, yf = v - yi, s = t => t * t * (3 - 2 * t);
    const h = (a, b) => hash3(((a % p) + p) % p, ((b % p) + p) % p, p);
    return lerp(lerp(h(xi, yi), h(xi + 1, yi), s(xf)), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), s(xf)), s(yf));
  };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    let v = 0, a = 0.5;
    for (let o = 0; o < 4; o++) { const p = P << o; v += a * tn(i / N * p, j / N * p, p); a *= 0.5; }
    const k = (j * N + i) * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = v * 255; img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
function buildPlanet() {
  const geo = new THREE.SphereGeometry(1, 512, 256);
  const p = geo.attributes.position, d = new V3();
  for (let i = 0; i < p.count; i++) { d.fromBufferAttribute(p, i).normalize(); d.multiplyScalar(heightAt(d)); p.setXYZ(i, d.x, d.y, d.z); }
  geo.computeVertexNormals();
  // fix seam & pole normals (duplicated vertices)
  const nrm = geo.attributes.normal, ws = 513;
  for (let y = 0; y <= 256; y++) {
    const a = y * ws, b = y * ws + 512, n = new V3().fromBufferAttribute(nrm, a).add(new V3().fromBufferAttribute(nrm, b)).normalize();
    nrm.setXYZ(a, n.x, n.y, n.z); nrm.setXYZ(b, n.x, n.y, n.z);
  }
  for (const y of [0, 256]) { const n = new V3(0, y ? -1 : 1, 0); for (let x = 0; x <= 512; x++) nrm.setXYZ(y * ws + x, n.x, n.y, n.z); }
  const baseTex = new THREE.CanvasTexture(baseCanvas); baseTex.colorSpace = THREE.SRGBColorSpace; baseTex.anisotropy = 8; baseTex.wrapS = THREE.RepeatWrapping;
  const dirtTex = new THREE.CanvasTexture(dirtCanvas); dirtTex.colorSpace = THREE.SRGBColorSpace; dirtTex.wrapS = THREE.RepeatWrapping;
  maskTex = new THREE.CanvasTexture(maskCanvas); maskTex.wrapS = THREE.RepeatWrapping; maskTex.generateMipmaps = false; maskTex.minFilter = THREE.LinearFilter;
  const mat = new THREE.MeshStandardMaterial({ map: baseTex, roughness: 0.92, metalness: 0 });
  mat.onBeforeCompile = sh => {
    sh.uniforms.dirtMap = { value: dirtTex }; sh.uniforms.maskMap = { value: maskTex }; sh.uniforms.detailMap = { value: detailTexture() };
    sh.fragmentShader = 'uniform sampler2D dirtMap;\nuniform sampler2D maskMap;\nuniform sampler2D detailMap;\n' + sh.fragmentShader
      .replace('#include <map_fragment>', `
        vec3 cleanC = texture2D( map, vMapUv ).rgb;
        vec3 dirtC = texture2D( dirtMap, vMapUv ).rgb;
        float dm = texture2D( maskMap, vMapUv ).a;
        float det = texture2D( detailMap, vMapUv * vec2( 96.0, 48.0 ) ).r * 0.6 + texture2D( detailMap, vMapUv * vec2( 384.0, 192.0 ) ).r * 0.4;
        vec3 col = mix( cleanC, dirtC, dm );
        col *= mix( 0.78, 1.18, det ) * mix( 1.0, 0.92 + 0.16 * det, dm );
        diffuseColor.rgb *= col;`)
      .replace('#include <roughnessmap_fragment>', `
        float roughnessFactor = mix( 0.55, 1.0, texture2D( maskMap, vMapUv ).a );`);
  };
  planet = new THREE.Mesh(geo, mat); planet.receiveShadow = true; scene.add(planet);
}

// ---------------------------------------------------------------- dirt painting
let maskDirty = false, maskUploadT = 0;
function paintMask(d, radiusU, alpha, add) {
  const a = anglesOf(d), x = a.phi / (Math.PI * 2) * MW, y = a.theta / Math.PI * MH;
  const ry = radiusU * PPU, sx = Math.min(30, 1 / Math.max(0.03, Math.sin(a.theta))), rx = ry * sx;
  mctx.save(); mctx.globalCompositeOperation = add ? 'source-over' : 'destination-out';
  for (const ox of [0, -MW, MW]) {
    if (x + ox + rx < 0 || x + ox - rx > MW) continue;
    mctx.setTransform(sx, 0, 0, 1, x + ox, y);
    const g = mctx.createRadialGradient(0, 0, 0, 0, 0, ry);
    g.addColorStop(0, `rgba(255,255,255,${alpha})`); g.addColorStop(0.55, `rgba(255,255,255,${alpha * 0.8})`); g.addColorStop(1, 'rgba(255,255,255,0)');
    mctx.fillStyle = g; mctx.beginPath(); mctx.arc(0, 0, ry, 0, Math.PI * 2); mctx.fill();
  }
  mctx.restore(); maskDirty = true;
}
const statCanvas = makeCanvas(SW, SH), sctx = statCanvas.getContext('2d', { willReadFrequently: true });
const rowW = Array.from({ length: SH }, (_, j) => Math.sin((j + 0.5) / SH * Math.PI));
function measure() {
  sctx.clearRect(0, 0, SW, SH); sctx.drawImage(maskCanvas, 0, 0, SW, SH);
  const px = sctx.getImageData(0, 0, SW, SH).data; let c = 0, w = 0;
  const cleanOf = k => 1 - smooth(0.1, 0.5, px[k * 4 + 3] / 255);
  for (let j = 0; j < SH; j++) for (let i = 0; i < SW; i++) { c += cleanOf(j * SW + i) * rowW[j]; w += rowW[j]; }
  let hc = 0; for (const k of HEART_CELLS) hc += cleanOf(k);
  return { surface: c / w, heart: hc / HEART_CELLS.length };
}

// ---------------------------------------------------------------- characters
function mat(color, o) { return new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.6 }, o || {})); }
function shadowAll(g) { g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); return g; }
function makeClyde() {
  const g = new THREE.Group(), suit = mat(0xff8a2a, { roughness: 0.75 }), white = mat(0xf1f1ee, { roughness: 0.45 }), dark = mat(0x2a2e38, { roughness: 0.8 });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.42, 6, 16), suit); torso.position.y = 1.06; g.add(torso);
  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.08), white); chest.position.set(0, 1.18, 0.27); g.add(chest);
  const light1 = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 8), mat(0x44ff88, { emissive: 0x22ff66, emissiveIntensity: 2 })); light1.position.set(-0.08, 1.2, 0.315); g.add(light1);
  const light2 = light1.clone(); light2.material = mat(0xff4444, { emissive: 0xff2222, emissiveIntensity: 2 }); light2.position.x = 0.0; g.add(light2);
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.315, 0.315, 0.08, 20), dark); belt.position.y = 0.86; g.add(belt);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.31, 24, 18), white); helmet.position.y = 1.62; g.add(helmet);
  // visor: a front cap of a slightly larger sphere, so it sits cleanly on the helmet
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.325, 32, 20, Math.PI * 0.18, Math.PI * 0.64, Math.PI * 0.28, Math.PI * 0.36),
    mat(0x16305c, { metalness: 0.85, roughness: 0.07, emissive: 0x0a1c3a, side: THREE.DoubleSide }));
  visor.position.y = 1.62; g.add(visor);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.315, 0.025, 8, 40), mat(0xd8d8d2, { roughness: 0.5 })); rim.position.set(0, 1.42, 0); rim.rotation.x = Math.PI / 2; g.add(rim);
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.3), dark); ant.position.set(0.17, 1.95, -0.05); g.add(ant);
  const antTip = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 10), mat(0xff5533, { emissive: 0xff3311, emissiveIntensity: 1.5 })); antTip.position.set(0.17, 2.1, -0.05); g.add(antTip);
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.58, 0.26), white); pack.position.set(0, 1.14, -0.3); g.add(pack);
  for (const s of [-1, 1]) { const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.6, 14), mat(0x6ec6ff, { roughness: 0.3, metalness: 0.3 })); tank.position.set(s * 0.13, 1.12, -0.47); g.add(tank); }
  const limb = (x, y, len, r, m) => {
    const pivot = new THREE.Group(); pivot.position.set(x, y, 0);
    const l = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 10), m); l.position.y = -len / 2 - r * 0.5; pivot.add(l); g.add(pivot); return pivot;
  };
  const armL = limb(-0.4, 1.34, 0.38, 0.095, suit), armR = limb(0.4, 1.34, 0.38, 0.095, suit);
  for (const a of [armL, armR]) { const h = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), white); h.position.y = -0.62; a.add(h); }
  const legL = limb(-0.15, 0.74, 0.42, 0.115, suit), legR = limb(0.15, 0.74, 0.42, 0.115, suit);
  for (const l of [legL, legR]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.32), dark); b.position.set(0, -0.68, 0.05); l.add(b); }
  // pressure washer in the right hand
  const gun = new THREE.Group(); gun.position.set(0, -0.6, 0.1); armR.add(gun);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.3), mat(0xffd23a, { roughness: 0.4 })); body.position.set(0, 0, 0.1); gun.add(body);
  const lance = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.55, 10), mat(0x9aa3ad, { metalness: 0.8, roughness: 0.3 })); lance.rotation.x = Math.PI / 2; lance.position.set(0, 0.02, 0.5); gun.add(lance);
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.03, 0.08, 10), dark); tip.rotation.x = Math.PI / 2; tip.position.set(0, 0.02, 0.78); gun.add(tip);
  const nozzle = new THREE.Object3D(); nozzle.position.set(0, 0.02, 0.84); gun.add(nozzle);
  // hose from backpack to gun is implied; keep it simple
  shadowAll(g);
  const lamp = new THREE.SpotLight(0xfff0d8, 60, 30, 0.55, 0.5, 1.4); lamp.position.set(0, 1.65, 0.25); lamp.target.position.set(0, 0.6, 6); g.add(lamp, lamp.target);
  return { g, armL, armR, legL, legR, nozzle, lamp };
}
function makeVenetia() {
  const g = new THREE.Group();
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.24, 24, 18), mat(0xf4f6fb, { roughness: 0.25, metalness: 0.2 })); g.add(shell);
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.035, 10, 32), mat(0x7a5cff, { roughness: 0.4 })); band.rotation.x = Math.PI / 2; g.add(band);
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.15, 24), mat(0x0d1020, { roughness: 0.2 })); face.position.z = 0.215; g.add(face);
  const eyeM = mat(0x7ff3ff, { emissive: 0x44e8ff, emissiveIntensity: 2.5 });
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.CapsuleGeometry(0.025, 0.04, 4, 8), eyeM); e.position.set(s * 0.05, 0.015, 0.225); g.add(e); }
  for (const s of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.2), mat(0x9aa3ad)); arm.position.set(s * 0.3, 0.05, 0); arm.rotation.z = s * 0.6; g.add(arm);
    const prop = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.01, 16), mat(0x7a5cff, { transparent: true, opacity: 0.55 })); prop.position.set(s * 0.36, 0.13, 0); g.add(prop);
  }
  const glow = new THREE.PointLight(0x66ddff, 1.5, 4, 2); glow.position.z = 0.3; g.add(glow);
  shadowAll(g); return g;
}

// ---------------------------------------------------------------- rocks
const rockGeos = [];
for (let s = 0; s < 8; s++) {
  const geo = new THREE.IcosahedronGeometry(1, 1), p = geo.attributes.position, v = new V3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const k = 1 + 0.32 * (vnoise(v.x * 1.7 + s * 10, v.y * 1.7, v.z * 1.7) - 0.5) * 2; v.multiplyScalar(k); v.y *= 0.82; p.setXYZ(i, v.x, v.y, v.z); }
  geo.computeVertexNormals(); rockGeos.push(geo);
}
const rockMats = [0x7d746c, 0x8e8478, 0x6a625d, 0x9c8b7a, 0x5f5651, 0xa59c95].map(c => mat(c, { roughness: 0.95, flatShading: true }));
let rocks = [];
function makeRock(pos, r, state) {
  const m = new THREE.Mesh(rockGeos[Math.random() * rockGeos.length | 0], rockMats[Math.random() * rockMats.length | 0]);
  m.scale.setScalar(r); m.castShadow = m.receiveShadow = true; m.quaternion.random(); m.position.copy(pos); scene.add(m);
  const rock = { mesh: m, pos: m.position, vel: new V3(), r, mass: r * r * r, state: state || 'ground', spin: new V3(), trail: null, escaped: false };
  rocks.push(rock); return rock;
}
function placeRockOnGround(d, r) { return makeRock(d.clone().multiplyScalar(heightAt(d) + r * 0.5), r); }

// ---------------------------------------------------------------- particles (spray + splash + dust)
const PMAX = 1400;
const pPos = new Float32Array(PMAX * 3), pCol = new Float32Array(PMAX * 3), parts = [];
const pGeo = new THREE.BufferGeometry(); pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3)); pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
const pMat = new THREE.PointsMaterial({ size: 0.17, vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false, map: radialTex([[0, 'rgba(255,255,255,1)'], [0.5, 'rgba(255,255,255,0.6)'], [1, 'rgba(255,255,255,0)']], 32) });
const points = new THREE.Points(pGeo, pMat); points.frustumCulled = false; scene.add(points);
function emit(p, v, life, col, grav) { if (parts.length < PMAX) parts.push({ p: p.clone(), v: v.clone(), life, col, grav: grav || 0 }); }
function updateParts(dt) {
  const up = new V3();
  for (let i = parts.length - 1; i >= 0; i--) {
    const q = parts[i]; q.life -= dt; if (q.life <= 0) { parts.splice(i, 1); continue; }
    if (q.grav) { up.copy(q.p).normalize(); q.v.addScaledVector(up, -q.grav * dt); }
    q.p.addScaledVector(q.v, dt);
  }
  for (let i = 0; i < PMAX; i++) {
    const q = parts[i];
    if (q) { pPos[i * 3] = q.p.x; pPos[i * 3 + 1] = q.p.y; pPos[i * 3 + 2] = q.p.z; pCol[i * 3] = q.col[0]; pCol[i * 3 + 1] = q.col[1]; pCol[i * 3 + 2] = q.col[2]; }
    else { pPos[i * 3] = pPos[i * 3 + 1] = pPos[i * 3 + 2] = 0; }
  }
  pGeo.attributes.position.needsUpdate = true; pGeo.attributes.color.needsUpdate = true;
}
const SPRAY_C = [0.75, 0.9, 1], SPLASH_C = [0.9, 0.97, 1], DUST_C = [0.42, 0.36, 0.31];

// trails for flying rocks / meteors
function trailFor(rock, color) {
  const n = 40, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const line = new THREE.Line(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  line.frustumCulled = false; scene.add(line);
  rock.trail = { line, pts: [], color: new THREE.Color(color) };
}
function updateTrail(rock) {
  const t = rock.trail; if (!t) return;
  t.pts.unshift(rock.pos.clone()); if (t.pts.length > 40) t.pts.pop();
  const pos = t.line.geometry.attributes.position, col = t.line.geometry.attributes.color;
  for (let i = 0; i < 40; i++) {
    const p = t.pts[Math.min(i, t.pts.length - 1)], k = 1 - i / 40;
    pos.setXYZ(i, p.x, p.y, p.z); col.setXYZ(i, t.color.r * k, t.color.g * k, t.color.b * k);
  }
  pos.needsUpdate = col.needsUpdate = true;
}
function dropTrail(rock) { if (rock.trail) { scene.remove(rock.trail.line); rock.trail.line.geometry.dispose(); rock.trail = null; } }

// ---------------------------------------------------------------- tether beam
const beamGeo = new THREE.BufferGeometry().setFromPoints([new V3(), new V3()]);
const beam = new THREE.Line(beamGeo, new THREE.LineBasicMaterial({ color: 0x7ff3ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending }));
beam.frustumCulled = false; beam.visible = false; scene.add(beam);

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
  { id: 'nozzle',   name: 'Wide Nozzle',    desc: 'Bigger spray footprint.',                 base: 40,  k: 1.8,  max: 6 },
  { id: 'pressure', name: 'Pressure Pump',  desc: 'Longer reach, scrubs faster.',            base: 60,  k: 1.8,  max: 5 },
  { id: 'tether',   name: 'Tether Coil',    desc: 'Grab heavier rocks, throw harder. Escape speed is 20.', base: 80, k: 1.85, max: 6 },
  { id: 'boots',    name: 'Grip Boots',     desc: 'Run faster.',                             base: 50,  k: 1.8,  max: 4 },
  { id: 'jetpack',  name: 'Nitrogen Jetpack', desc: 'Hold Space in the air to hover.',       base: 150, k: 2.0,  max: 4 },
];
const S = { fame: 0, up: { nozzle: 0, pressure: 0, tether: 0, boots: 0, jetpack: 0 }, launched: 0, cleanAcc: 0, lastSurface: 0, won: false, t: 0, nextMeteor: 70, seen: {} };
const stat = () => {
  const u = S.up;
  return {
    brush: 0.85 + 0.32 * u.nozzle, range: 8 + 2.5 * u.pressure, rate: 4.5 * (1 + 0.3 * u.pressure),
    maxMass: 1.2 * Math.pow(2, u.tether), throwMax: 15 + 3.2 * u.tether, grab: 9 + 1.5 * u.tether,
    speed: 6 + 1.2 * u.boots, jet: u.jetpack ? 4 + 2 * u.jetpack : 0, fuelMax: 1 + 0.6 * u.jetpack,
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
let chatT = 40;

let popT = 0;
function pop(text) { const el = $('pop'); el.textContent = text; el.style.opacity = 1; popT = 1.2; }

// ---------------------------------------------------------------- frame helpers
const tmp = new V3(), tmp2 = new V3(), up = new V3(), right = new V3(), m4 = new THREE.Matrix4();
function tangent(v, n) { return v.addScaledVector(n, -v.dot(n)); }
function orient(obj, upv, fwd) {
  const z = fwd.clone().normalize(), y = upv.clone().normalize(), x = new V3().crossVectors(y, z).normalize(); z.crossVectors(x, y);
  m4.makeBasis(x, y, z); obj.quaternion.setFromRotationMatrix(m4);
}
// march a ray against the terrain
function rayTerrain(o, d, maxT) {
  let prev = 0;
  for (let t = 0.3; t <= maxT; t += 0.3) {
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
    const d2 = tmp.lengthSq() - tc * tc, rr = r.r * 1.05;
    if (d2 > rr * rr) continue; const t = tc - Math.sqrt(rr * rr - d2);
    if (t < bt) { bt = t; best = r; }
  }
  return best ? { rock: best, t: bt } : null;
}

// ---------------------------------------------------------------- game setup
function newWorld() {
  for (const r of rocks) { scene.remove(r.mesh); dropTrail(r); } rocks = [];
  const d = new V3();
  let n = 0;
  while (n < 46) {
    d.randomDirection(); if (d.angleTo(SPAWN) < 0.22) continue;
    const r = 0.35 + Math.pow(Math.random(), 2.2) * 2.4;
    placeRockOnGround(d, r); n++;
  }
  // a few guaranteed starter pebbles right next to the spawn
  for (let i = 0; i < 4; i++) { d.copy(SPAWN).add(tmp.randomDirection().multiplyScalar(0.06)).normalize(); placeRockOnGround(d, rnd(0.4, 0.7)); }
}
function spawnPlayer() {
  player.pos.copy(SPAWN).multiplyScalar(heightAt(SPAWN) + 0.1); player.vel.set(0, 0, 0);
  up.copy(SPAWN); cam.fwd.copy(dirLonLat(170, 18)).sub(SPAWN); tangent(cam.fwd, up).normalize(); player.face.copy(cam.fwd);
}

// ---------------------------------------------------------------- save / load
function save() {
  if (state === 'title' && !S.t) return;
  try {
    const c = makeCanvas(1024, 512), x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, 1024, 512); x.drawImage(maskCanvas, 0, 0, 1024, 512);
    const data = {
      S, p: player.pos.toArray(), f: cam.fwd.toArray(),
      rocks: rocks.filter(r => !r.escaped && r !== held).map(r => [r.pos.x, r.pos.y, r.pos.z, r.r]),
      mask: c.toDataURL('image/jpeg', 0.85),
    };
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
  } catch (e) { /* storage full or unavailable */ }
}
function load() {
  return new Promise(res => {
    let data; try { data = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch (e) { data = null; }
    if (!data) return res(false);
    Object.assign(S, data.S); S.up = Object.assign({ nozzle: 0, pressure: 0, tether: 0, boots: 0, jetpack: 0 }, data.S.up);
    for (const r of rocks) scene.remove(r.mesh); rocks = [];
    for (const [x, y, z, r] of data.rocks) { const rk = makeRock(new V3(x, y, z), r); rk.state = 'air'; }
    player.pos.fromArray(data.p); cam.fwd.fromArray(data.f); player.face.copy(cam.fwd);
    const img = new Image();
    img.onload = () => {
      const c = makeCanvas(1024, 512), x = c.getContext('2d'); x.drawImage(img, 0, 0);
      const id = x.getImageData(0, 0, 1024, 512), p = id.data;
      for (let i = 0; i < p.length; i += 4) { p[i + 3] = p[i]; p[i] = p[i + 1] = p[i + 2] = 255; }
      x.putImageData(id, 0, 0);
      mctx.save(); mctx.globalCompositeOperation = 'copy'; mctx.drawImage(c, 0, 0, MW, MH); mctx.restore(); maskDirty = true;
      stats = measure(); S.lastSurface = stats.surface; res(true);
    };
    img.onerror = () => res(true); img.src = data.mask;
  });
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

// ---------------------------------------------------------------- per-frame game logic
function updatePlayer(dt) {
  const st = stat();
  up.copy(player.pos).normalize();
  tangent(cam.fwd, up).normalize();
  right.crossVectors(cam.fwd, up).normalize();
  const k = input.keys;
  const mv = new V3().addScaledVector(cam.fwd, (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0)).addScaledVector(right, (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0));
  const moving = mv.lengthSq() > 0; if (moving) mv.normalize().multiplyScalar(st.speed);
  // split velocity into radial + tangential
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
  // ground
  up.copy(player.pos).normalize();
  const h = heightAt(up), alt = player.pos.length() - h;
  if (alt <= 0 || (player.onGround && alt < 0.3 && player.vel.dot(up) <= 0.5)) {
    player.pos.copy(up).multiplyScalar(h);
    const r = player.vel.dot(up); if (r < 0) player.vel.addScaledVector(up, -r);
    player.onGround = true;
  } else player.onGround = false;
  // rocks are solid
  for (const r of rocks) {
    if (r === held || r.escaped) continue;
    tmp.copy(player.pos).addScaledVector(up, 0.8).sub(r.pos); const d = tmp.length(), min = r.r * 0.9 + 0.38;
    if (d < min && d > 0.001) {
      tmp.multiplyScalar(1 / d); player.pos.addScaledVector(tmp, min - d);
      const vn = player.vel.dot(tmp); if (vn < 0) player.vel.addScaledVector(tmp, -vn);
      if (tmp.dot(up) > 0.6) player.onGround = true;
    }
  }
  // facing + animation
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
  if (cam.mode === 'manual') return;
  if (cam.mode === 'orbit') { // title screen fly-around
    cam.orbitT += dt * 0.04;
    const T = window.__titleCam || [0.8, -0.55, 0.25, 150, 0.45, -36];
    const side = new V3().crossVectors(sunDir, charonDir).normalize();
    const dir = sunDir.clone().multiplyScalar(T[0]).addScaledVector(charonDir, T[1]).addScaledVector(side, T[2] + Math.sin(cam.orbitT) * 0.05).normalize();
    camera.position.copy(dir).multiplyScalar(T[3]);
    camera.up.set(0, 1, 0);
    camera.lookAt(charonDir.clone().multiplyScalar(175 * T[4])); camera.translateX(T[5]);
    return;
  }
  if (cam.mode === 'photo') { // character portrait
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
  // tether: grab / drop
  if (input.rmbEdge) {
    input.rmbEdge = false;
    if (held) { held.state = 'air'; held.vel.copy(player.vel); held = null; beam.visible = false; tone(400, 200, 0.12, 'sine', 0.04); }
    else {
      const hit = rayRock(aimO, aimD, st.grab + 5.2, r => !r.escaped && r.pos.distanceTo(player.pos) < st.grab + r.r);
      if (hit) {
        if (hit.rock.mass > st.maxMass) { pop('Too heavy! Upgrade Tether Coil'); tone(160, 110, 0.25, 'square', 0.04); once('heavy', 'Venetia', "That one's way too heavy for the tether. Upgrade the Tether Coil, or start with smaller squatters."); }
        else { held = hit.rock; held.state = 'held'; dropTrail(held); tone(500, 800, 0.12, 'sine', 0.05); once('grab', 'Venetia', "Got it! Hold Left Mouse to charge, release to throw. Throw it fast enough, about 20, and it never comes back."); }
      }
    }
  }
  sprayGain && (sprayGain.gain.value = 0);
  if (held) {
    up.copy(player.pos).normalize(); right.crossVectors(cam.fwd, up).normalize();
    const want = tmp.copy(player.pos).addScaledVector(up, 1.6 + held.r * 0.6).addScaledVector(cam.fwd, 1.6 + held.r * 1.3).addScaledVector(right, 0.3);
    held.pos.lerp(want, 1 - Math.exp(-10 * dt)); held.mesh.rotateY(dt * 1.5);
    beam.visible = true; beamGeo.attributes.position.setXYZ(0, nozzle.x, nozzle.y, nozzle.z); beamGeo.attributes.position.setXYZ(1, held.pos.x, held.pos.y, held.pos.z); beamGeo.attributes.position.needsUpdate = true;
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
  // spraying
  if (sprayGain) sprayGain.gain.value = 0.05;
  const maxT = st.range + 6;
  let t = rayTerrain(aimO, aimD, maxT);
  const rh = rayRock(aimO, aimD, t > 0 ? t : maxT, r => !r.escaped);
  let hitP = null, hitRock = null;
  if (rh) { hitRock = rh.rock; hitP = aimO.clone().addScaledVector(aimD, rh.t); }
  else if (t > 0) hitP = aimO.clone().addScaledVector(aimD, t);
  const dir = (hitP ? tmp.copy(hitP).sub(nozzle) : tmp.copy(aimD).multiplyScalar(st.range)).normalize();
  const inRange = hitP && hitP.distanceTo(nozzle) <= st.range;
  for (let i = 0; i < 18; i++) {
    const v = dir.clone().multiplyScalar(30).add(new V3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(1.2 + st.brush));
    emit(nozzle, v, hitP && inRange ? hitP.distanceTo(nozzle) / 30 : st.range / 30, SPRAY_C);
  }
  if (!hitP || !inRange) return;
  if (hitRock) {
    if (hitRock.state === 'ground' && hitRock.mass < 0.6) { hitRock.state = 'air'; hitRock.vel.addScaledVector(dir, 3 / hitRock.mass); once('push', 'Venetia', "Ha! Small pebbles get pushed around by the spray."); }
    return;
  }
  const n = hitP.clone().normalize();
  paintMask(n, st.brush, 1 - Math.exp(-st.rate * dt), false);
  for (let i = 0; i < 3; i++) emit(hitP.clone().addScaledVector(n, 0.05), n.clone().multiplyScalar(rnd(1, 3)).add(new V3(rnd(-1.5, 1.5), rnd(-1.5, 1.5), rnd(-1.5, 1.5))), 0.35, SPLASH_C, 6);
}

function updateRocks(dt) {
  for (const r of rocks) {
    if (r.state !== 'air' || r === held) continue;
    const d = r.pos.length(); up.copy(r.pos).multiplyScalar(1 / d);
    const g = G_ROCK * (R / d) * (R / d);
    r.vel.addScaledVector(up, -g * dt); r.pos.addScaledVector(r.vel, dt);
    r.mesh.rotation.x += r.spin.x * dt; r.mesh.rotation.y += r.spin.y * dt;
    updateTrail(r);
    // escaped?
    const energy = 0.5 * r.vel.lengthSq() - G_ROCK * R * R / d;
    if (!r.escaped && energy > 0 && d > R * 1.6 && r.vel.dot(up) > 0) {
      r.escaped = true; S.launched++;
      const f = Math.round(15 + r.mass * 12); S.fame += f; pop(`☄️ Escaped! +${f} ★`); tone(600, 1400, 0.5, 'triangle', 0.07);
      if (S.launched === 1) say('Venetia', "Bye bye! That rock just left the neighborhood. One day, someone on Earth will call it a comet.");
      else if (r.meteor) say('Venetia', "Return to sender!");
    }
    if (r.escaped && d > R * 7) { r.dead = true; continue; }
    if (r.escaped) continue;
    const h = heightAt(up) + r.r * 0.5;
    if (d < h) {
      r.pos.copy(up).multiplyScalar(h);
      const vn = r.vel.dot(up), speed = r.vel.length();
      if (speed > 7) { // hard landings make a mess
        paintMask(up, clamp(r.r * (r.meteor ? 4.5 : 1.6), 1, 6), r.meteor ? 0.95 : 0.6, true);
        for (let i = 0; i < 26; i++) emit(r.pos, up.clone().multiplyScalar(rnd(2, 7)).add(new V3(rnd(-4, 4), rnd(-4, 4), rnd(-4, 4))), rnd(0.6, 1.4), DUST_C, 4);
        tone(120, 50, 0.35, 'sine', 0.12);
        if (r.thrown && !r.meteor) once('mess', 'Venetia', "Ouch. It fell back and made a mess. Escape speed here is about 20. The Tether Coil upgrade throws harder.");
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
  // meteors: the neighbors keep dropping by
  S.nextMeteor -= dt;
  if (S.nextMeteor <= 0) {
    S.nextMeteor = rnd(60, 95);
    up.copy(player.pos).normalize();
    const d = up.clone().add(new V3().randomDirection().multiplyScalar(0.5)).normalize();
    const rk = makeRock(d.clone().multiplyScalar(R + 90), rnd(0.5, 1.4), 'air');
    rk.vel.copy(d).multiplyScalar(-24).add(new V3().randomDirection().multiplyScalar(3)); rk.meteor = true; trailFor(rk, 0xffb070);
    say('Venetia', "Incoming! Another neighbor is dropping by. Uninvited, as usual.");
  }
  chatT -= dt;
  if (chatT <= 0) { chatT = rnd(55, 90); Math.random() < 0.55 ? say('Charon', CHARON_LINES[Math.random() * CHARON_LINES.length | 0]) : say('Eris', ERIS_LINES[Math.random() * ERIS_LINES.length | 0] + ' <i>(radio)</i>'); }
  measureT -= dt;
  if (measureT <= 0) {
    measureT = 0.4; stats = measure();
    const gained = stats.surface - S.lastSurface; S.lastSurface = stats.surface;
    if (gained > 0) { S.cleanAcc += gained * 100 * 30; const f = Math.floor(S.cleanAcc); if (f > 0) { S.fame += f; S.cleanAcc -= f; } }
    if (stats.surface > 0.004) once('clean1', 'Venetia', "Look at that! Pure Pluto under all the Kuiper dust. Every bit you clean earns fame. Press TAB to spend it.");
    if (stats.heart > 0.08) once('heart1', 'Venetia', "Wait... is that... the heart? Keep going, it's huge!");
    if (stats.heart > 0.6) once('heart2', 'Venetia', "THERE it is. Tombaugh Regio. Pluto's heart. The whole Solar System can see it now.");
    if (stats.surface > 0.25) once('c25', 'Charon', "A quarter clean. I'll admit it. I'm a little impressed.");
    updateHud();
  }
  // nearest rock hint
  if (state === 'play' && S.t > 14 && !S.seen.grab) { const near = rocks.find(r => r.state === 'ground' && r.pos.distanceTo(player.pos) < 6 && r.mass <= stat().maxMass); if (near) once('rockhint', 'Venetia', "See that rock? It's a squatter. Right Mouse grabs it with the tether."); }
  // Venetia follows Clyde's shoulder
  up.copy(player.pos).normalize(); right.crossVectors(player.face, up).normalize();
  const vt = tmp.copy(player.pos).addScaledVector(up, 2.35 + Math.sin(S.t * 2.2) * 0.12).addScaledVector(right, -0.95).addScaledVector(player.face, -0.3);
  venetia.position.lerp(vt, 1 - Math.exp(-3 * dt));
  orient(venetia, up, tmp2.copy(cam.mode === 'photo' ? camera.position : player.pos).sub(venetia.position).add(player.face.clone().multiplyScalar(cam.mode === 'photo' ? 0 : 6)).normalize());
  // sun follows the player for crisp local shadows
  sun.position.copy(player.pos).addScaledVector(sunDir, 70); sun.target.position.copy(player.pos);
  hemi.position.copy(player.pos).normalize(); // 'sky' is wherever up is on a round planet
  sunSprite.position.copy(sunDir).multiplyScalar(2200);
  if (!S.won && clearance() >= 0.97) { S.won = true; save(); document.exitPointerLock?.(); state = 'win'; $('win').style.display = 'flex'; tone(330, 660, 1, 'triangle', 0.1); }
}

const debrisFrac = () => S.launched / Math.max(1, S.launched + rocks.filter(r => !r.escaped).length);
const clearance = () => 0.65 * stats.surface + 0.35 * debrisFrac();
function updateHud() {
  const c = clearance();
  $('clrPct').textContent = (c * 100).toFixed(1) + '%'; $('clrBar').style.width = (c * 100) + '%';
  $('cSurf').textContent = (stats.surface * 100).toFixed(1) + '%';
  $('cDeb').textContent = `${S.launched} / ${S.launched + rocks.filter(r => !r.escaped).length}`;
  $('cHeart').textContent = (stats.heart * 100).toFixed(0) + '%';
  $('fameN').textContent = S.fame + ' ★';
  const st = stat(); $('fuel').style.display = st.jet ? 'block' : 'none';
}

// ---------------------------------------------------------------- main loop
let last = performance.now();
function frame(now) {
  const dt = Math.min(1 / 30, (now - last) / 1000); last = now;
  if (state === 'play') { updatePlayer(dt); updateTools(dt); }
  if (state === 'play' || state === 'shop') { updateRocks(dt); updateWorld(dt); updateSay(dt); }
  else if (state === 'title' || state === 'photo') updateWorld(0.0001);
  updateParts(dt); updateCamera(dt);
  if (maskDirty && now - maskUploadT > 50) { maskTex.needsUpdate = true; maskDirty = false; maskUploadT = now; }
  $('charge').style.display = held ? 'block' : 'none'; $('chargeI').style.width = (charge * 100) + '%';
  $('chargeI').style.background = lerp(5, stat().throwMax, charge) >= ESCAPE ? '#7dffa8' : '#ffd27d';
  $('fuelI').style.width = (player.fuel / stat().fuelMax * 100) + '%';
  if (popT > 0) { popT -= dt; if (popT <= 0) $('pop').style.opacity = 0; }
  renderer.render(scene, camera);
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
setTimeout(async () => {
  generatePlutoTextures(); buildPlanet();
  clyde = makeClyde(); scene.add(clyde.g); venetia = makeVenetia(); scene.add(venetia);
  newWorld(); spawnPlayer();
  const hasSave = !!localStorage.getItem(SAVE_KEY);
  if (hasSave) { await load(); $('btnPlay').textContent = 'Continue'; $('btnNew').style.display = 'inline-block'; }
  stats = measure(); S.lastSurface = stats.surface;
  up.copy(player.pos).normalize(); clyde.g.position.copy(player.pos); orient(clyde.g, up, player.face);
  venetia.position.copy(player.pos).addScaledVector(up, 2.3);
  $('loading').style.display = 'none';
  requestAnimationFrame(frame);
}, 30);
$('btnPlay').onclick = () => startPlay();
$('btnNew').onclick = () => { if (!confirm('Start over? Your progress will be lost.')) return; localStorage.removeItem(SAVE_KEY); location.reload(); };
$('btnKeep').onclick = () => { $('win').style.display = 'none'; state = 'play'; canvas.requestPointerLock?.(); };
setInterval(() => { if (state === 'play' || state === 'shop') save(); }, 10000);
addEventListener('beforeunload', save);

// debug / screenshot hooks
window.__dbg = {
  S, player, cam, camera, V3, get held() { return held; }, get rocks() { return rocks; }, get stats() { return stats; }, input, stat, measure, paintMask, dirLonLat, heightAt,
  start: startPlay, setState: s => { state = s; }, toggleShop,
  grab(r) { held = r; r.state = 'held'; dropTrail(r); },
  step(n, dt) { for (let i = 0; i < n; i++) { updatePlayer(dt); updateCamera(dt); camera.updateMatrixWorld(); updateTools(dt); updateRocks(dt); updateWorld(dt); updateSay(dt); } },
  cleanLonLat(lon, lat, rad) { paintMask(dirLonLat(lon, lat), rad, 1, false); stats = measure(); },
  teleport(lon, lat, faceLon, faceLat) {
    const d = dirLonLat(lon, lat); player.pos.copy(d).multiplyScalar(heightAt(d) + 0.05); player.vel.set(0, 0, 0);
    cam.fwd.copy(dirLonLat(faceLon, faceLat)).sub(d); tangent(cam.fwd, d).normalize(); player.face.copy(cam.fwd);
  },
};
