// The 3D library: one hexagonal gallery repeated up and down an endless well.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { N8AOPass } from 'n8ao';
import { WALLS, SHELVES, VOLUMES, rng, bookSeed } from './babel.js';

// ---------- Dimensions (metres) ----------
const R = 5;                        // hexagon radius
const AP = R * Math.sqrt(3) / 2;    // apothem: centre to wall
const FH = 3.4;                     // floor-to-floor height
const SLAB = 0.3;                   // floor thickness
const WELL = 1.6;                   // radius of the central well
const EYE = 1.6;
const PER_FLOOR = WALLS * SHELVES * VOLUMES; // 640 books per hexagon
const SHELF_WALLS = [0, 1, 3, 4];
const DOOR_WALLS = [2, 5];
const BW = 4.3, BD = 0.34, GAP = 0.56, BOARD0 = 0.1; // bookcase width, depth, shelf pitch, first shelf
const DW = 1.3, DH = 2.45;          // doorway width and height
const ATLAS_COLS = 16, ATLAS_ROWS = 4;

const LOW = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 720;
const NF = LOW ? 7 : 9;             // floors drawn
const MID = (NF - 1) / 2;           // the floor we stand on
const REDUCE = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Leather and cloth colours of old bindings (albedo, so fairly dark).
const BINDINGS = ['#5a1f1b', '#233b2c', '#1f2a44', '#7a4a28', '#4a2e1f', '#1d1915', '#6b2433',
  '#4b4a2a', '#3c4650', '#8a6230', '#b9a882', '#24484a', '#5d3a52', '#2e2a26'];

export function createLibrary(canvas, { onHover = () => {}, onPick = () => {}, onHexChange = () => {}, onProgress = () => {} } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, LOW ? 1.25 : 1.75));
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = !LOW;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const scene = new THREE.Scene();
  const DARK = new THREE.Color(0x0b0908);
  scene.background = DARK;
  scene.fog = new THREE.FogExp2(DARK, 0.06);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.12;

  const camera = new THREE.PerspectiveCamera(58, 1, 0.05, 60);
  camera.rotation.order = 'YXZ';
  camera.position.set(0, EYE, 3.05);

  // ---------- Materials ----------
  const manager = new THREE.LoadingManager();
  manager.onProgress = (_, loaded, total) => onProgress(loaded / total);
  const ready = new Promise(resolve => { manager.onLoad = resolve; });
  const loader = new THREE.TextureLoader(manager);
  const base = import.meta.env.BASE_URL + 'textures/';

  function pbr(name, metresPerTile, params = {}) {
    const tex = (file, srgb) => {
      const t = loader.load(base + file);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.setScalar(1 / metresPerTile);
      t.anisotropy = maxAniso;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      return t;
    };
    const arm = tex(`${name}_arm.jpg`); // ambient occlusion, roughness, metalness
    return new THREE.MeshStandardMaterial({
      map: tex(`${name}_color.jpg`, true), normalMap: tex(`${name}_normal.jpg`),
      aoMap: arm, roughnessMap: arm, metalnessMap: arm, metalness: 1, roughness: 1, ...params,
    });
  }

  const mats = {
    floor: pbr('floor', 2.2, { roughness: 0.8 }),
    wood: pbr('wood', 1.4, { color: 0x8a6a55 }),
    plaster: pbr('plaster', 3.5, { color: 0xcdb89c, normalScale: new THREE.Vector2(0.45, 0.45) }),
    ceiling: pbr('plaster', 3.5, { color: 0xa8957d, normalScale: new THREE.Vector2(0.45, 0.45) }),
    brass: new THREE.MeshStandardMaterial({ color: 0xb08a4a, metalness: 1, roughness: 0.32 }),
    glass: new THREE.MeshStandardMaterial({ color: 0xfff1d6, emissive: 0xffc27a, emissiveIntensity: 9, roughness: 0.2 }),
    void: new THREE.MeshBasicMaterial({ color: 0x050404 }),
  };

  // ---------- Geometry helpers ----------
  // Box whose UVs are in metres, so textures keep their real size on every face.
  function box(w, h, d) {
    const g = new THREE.BoxGeometry(w, h, d);
    const uv = g.attributes.uv;
    const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, uv.getX(k) * dims[f][0], uv.getY(k) * dims[f][1]);
    }
    return g;
  }
  function hexPath(r, Cls = THREE.Shape) {
    const s = new Cls();
    for (let i = 0; i <= 6; i++) {
      const a = i * Math.PI / 3;
      s[i ? 'lineTo' : 'moveTo'](r * Math.cos(a), r * Math.sin(a));
    }
    return s;
  }
  function hexRing(outer, inner, depth) {
    const s = hexPath(outer);
    s.holes.push(hexPath(inner, THREE.Path));
    const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 1 });
    g.rotateX(-Math.PI / 2);
    return g;
  }
  const T = (x = 0, y = 0, z = 0) => new THREE.Matrix4().makeTranslation(x, y, z);
  const phi = k => (30 + 60 * k) * Math.PI / 180;
  const wallFrame = k => new THREE.Matrix4()
    .makeRotationY(Math.atan2(-Math.cos(phi(k)), -Math.sin(phi(k))))
    .setPosition(AP * Math.cos(phi(k)), 0, AP * Math.sin(phi(k)));

  // Static pieces are merged per material: one draw call per material per floor.
  function buildFloor() {
    const buckets = {};
    const add = (geo, mat, m = new THREE.Matrix4()) => {
      const g = geo.index ? geo.toNonIndexed() : geo.clone();
      for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
      g.applyMatrix4(m);
      (buckets[mat] ||= []).push(g);
    };

    // Floor: parquet on top, plaster underneath (the ceiling of the floor below).
    add(hexRing(R + 0.4, WELL, 0.02), 'floor', T(0, -0.02, 0));
    add(hexRing(R + 0.4, WELL, SLAB - 0.02), 'ceiling', T(0, -SLAB, 0));
    add(hexRing(WELL + 0.07, WELL - 0.005, SLAB + 0.03), 'wood', T(0, -SLAB, 0)); // fascia around the well

    // Railing: turned balusters and a wooden handrail.
    const profile = [[0, 0], [0.045, 0], [0.045, 0.05], [0.028, 0.08], [0.02, 0.3], [0.035, 0.38], [0.02, 0.46],
      [0.018, 0.78], [0.03, 0.84], [0.03, 0.88], [0, 0.88]].map(([x, y]) => new THREE.Vector2(x, y));
    const baluster = new THREE.LatheGeometry(profile, 10);
    const post = new THREE.LatheGeometry(profile.map(v => new THREE.Vector2(v.x * 1.7, v.y)), 12);
    const rr = WELL + 0.04;
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3, b = (i + 1) * Math.PI / 3;
      add(post, 'wood', T(rr * Math.cos(a), 0.02, -rr * Math.sin(a)));
      for (let j = 1; j < 8; j++) {
        const t = j / 8;
        add(baluster, 'wood', T(rr * (Math.cos(a) * (1 - t) + Math.cos(b) * t), 0.02, -rr * (Math.sin(a) * (1 - t) + Math.sin(b) * t)));
      }
    }
    add(hexRing(WELL + 0.1, WELL - 0.03, 0.07), 'wood', T(0, 0.9, 0));
    add(hexRing(WELL + 0.115, WELL - 0.045, 0.018), 'wood', T(0, 0.968, 0));

    const wallLen = 2 * (AP + 0.3) * Math.tan(Math.PI / 6);
    for (let k = 0; k < 6; k++) {
      const F = wallFrame(k);
      const at = (x, y, z) => F.clone().multiply(T(x, y, z));
      if (DOOR_WALLS.includes(k)) {
        // Wall with an arched doorway to the vestibule.
        const s = new THREE.Shape();
        s.moveTo(-wallLen / 2, -SLAB); s.lineTo(wallLen / 2, -SLAB); s.lineTo(wallLen / 2, FH - SLAB); s.lineTo(-wallLen / 2, FH - SLAB);
        const hole = new THREE.Path();
        hole.moveTo(-DW / 2, 0); hole.lineTo(-DW / 2, DH - DW / 2);
        hole.absarc(0, DH - DW / 2, DW / 2, Math.PI, 0, true);
        hole.lineTo(DW / 2, 0); hole.lineTo(-DW / 2, 0);
        s.holes.push(hole);
        const wall = new THREE.ExtrudeGeometry(s, { depth: 0.3, bevelEnabled: false, curveSegments: 16 });
        add(wall, 'plaster', at(0, 0, -0.3));
        // Short dark corridor behind the arch.
        add(box(0.06, DH, 1.6), 'plaster', at(-DW / 2 - 0.03, DH / 2, -1.1));
        add(box(0.06, DH, 1.6), 'plaster', at(DW / 2 + 0.03, DH / 2, -1.1));
        add(box(DW, 0.06, 1.6), 'ceiling', at(0, DH - DW / 2 + 0.03 + DW / 2, -1.1));
        add(box(DW + 0.1, 0.02, 1.6), 'floor', at(0, -0.01, -1.1));
        add(box(DW + 0.2, DH + 0.2, 0.05), 'void', at(0, DH / 2, -1.9));
        // Wooden architrave.
        add(box(0.1, DH - DW / 2, 0.05), 'wood', at(-DW / 2 - 0.05, (DH - DW / 2) / 2, 0.025));
        add(box(0.1, DH - DW / 2, 0.05), 'wood', at(DW / 2 + 0.05, (DH - DW / 2) / 2, 0.025));
        // The two lamps of every hexagon: glass spheres hanging on brass rods.
        add(new THREE.SphereGeometry(0.15, 32, 20), 'glass', at(0, 2.5, 1.0));
        add(new THREE.CylinderGeometry(0.035, 0.075, 0.07, 20), 'brass', at(0, 2.66, 1.0));
        add(new THREE.CylinderGeometry(0.008, 0.008, FH - SLAB - 2.66, 6), 'brass', at(0, (FH - SLAB + 2.66) / 2, 1.0));
        add(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 20), 'brass', at(0, FH - SLAB - 0.01, 1.0));
      } else {
        add(box(wallLen, FH, 0.3), 'plaster', at(0, FH / 2 - SLAB, -0.15));
        // Bookcase: back, sides, shelves with front lips, plinth and cornice.
        add(box(BW, 2.98, 0.03), 'wood', at(0, 1.5, 0.015));
        for (const sx of [-1, 1]) {
          add(box(0.07, 3.0, BD + 0.02), 'wood', at(sx * (BW / 2 + 0.035), 1.5, (BD + 0.02) / 2));
          add(box(0.11, 3.0, 0.03), 'wood', at(sx * (BW / 2 + 0.055), 1.5, BD + 0.035));
        }
        for (let r = 0; r <= 5; r++) {
          add(box(BW, 0.04, BD), 'wood', at(0, BOARD0 + r * GAP, BD / 2));
          add(box(BW, 0.05, 0.02), 'wood', at(0, BOARD0 + r * GAP - 0.005, BD + 0.01));
        }
        add(box(BW + 0.26, 0.1, BD + 0.06), 'wood', at(0, 3.0, (BD + 0.06) / 2));
        add(box(BW + 0.34, 0.05, BD + 0.1), 'wood', at(0, 3.07, (BD + 0.1) / 2));
        add(box(BW + 0.24, 0.1, BD + 0.05), 'wood', at(0, 0.05, (BD + 0.05) / 2));
      }
    }

    const group = new THREE.Group();
    for (const [mat, geos] of Object.entries(buckets)) {
      const mesh = new THREE.Mesh(mergeGeometries(geos), mats[mat]);
      mesh.castShadow = !['glass', 'void', 'floor'].includes(mat);
      mesh.receiveShadow = mat !== 'glass' && mat !== 'void';
      group.add(mesh);
    }
    return group;
  }

  const floors = [];
  const proto = buildFloor();
  for (let f = 0; f < NF; f++) {
    const g = f === MID ? proto : proto.clone();
    g.position.y = (f - MID) * FH;
    scene.add(g);
    floors.push(g);
  }

  // ---------- Lights ----------
  scene.add(new THREE.HemisphereLight(0x6d6a80, 0x2a1d14, 0.06));
  const lamps = [];
  for (const df of [-1, 0, 1]) {
    for (const k of DOOR_WALLS) {
      const light = new THREE.PointLight(0xffb469, 7.5, 0, 2);
      const p = new THREE.Vector3(0, 2.5, 1.0).applyMatrix4(wallFrame(k));
      p.y += df * FH;
      light.position.copy(p);
      light.userData.base = p.clone();
      if (df === 0 && !LOW) {
        light.castShadow = true;
        light.shadow.mapSize.setScalar(1024);
        light.shadow.camera.near = 0.2;
        light.shadow.camera.far = 11;
        light.shadow.bias = -0.0008;
        light.shadow.normalBias = 0.02;
        light.shadow.radius = 3;
      }
      scene.add(light);
      lamps.push(light);
    }
  }

  // Dust floating in the lamplight.
  const DUST = 260;
  const dustPos = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST; i++) {
    const a = Math.random() * Math.PI * 2, r = 1.8 + Math.random() * 2.2;
    dustPos.set([r * Math.cos(a), 0.4 + Math.random() * 2.6, r * Math.sin(a)], i * 3);
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dot = document.createElement('canvas');
  dot.width = dot.height = 32;
  const dg = dot.getContext('2d');
  const grad = dg.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,230,190,1)');
  grad.addColorStop(1, 'rgba(255,230,190,0)');
  dg.fillStyle = grad; dg.fillRect(0, 0, 32, 32);
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
    size: 0.012, map: new THREE.CanvasTexture(dot), color: 0xffd9a8, transparent: true, opacity: 0.55,
    depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  scene.add(dust);

  // ---------- Books ----------
  // Spine atlas: 64 bindings drawn once. R = leather shading, G = gold leaf, B = paper label.
  function spineAtlas() {
    const CW = 128, CH = 512, W = CW * ATLAS_COLS, H = CH * ATLAS_ROWS;
    const layer = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c.getContext('2d'); };
    const shade = layer(), gold = layer(), label = layer();
    gold.fillStyle = label.fillStyle = '#000';
    gold.fillRect(0, 0, W, H); label.fillRect(0, 0, W, H);
    const letters = 'abcdefghijklmnopqrstuvwxyz';
    for (let c = 0; c < ATLAS_COLS * ATLAS_ROWS; c++) {
      const r = rng(c * 7919 + 13);
      const x0 = (c % ATLAS_COLS) * CW, y0 = Math.floor(c / ATLAS_COLS) * CH;
      // Rounded spine: darker towards the edges.
      const g = shade.createLinearGradient(x0, 0, x0 + CW, 0);
      g.addColorStop(0, '#5a5a5a'); g.addColorStop(0.18, '#d8d8d8'); g.addColorStop(0.45, '#f2f2f2');
      g.addColorStop(0.8, '#cfcfcf'); g.addColorStop(1, '#4d4d4d');
      shade.fillStyle = g; shade.fillRect(x0, y0, CW, CH);
      // Leather grain.
      for (let i = 0; i < 900; i++) {
        const v = 150 + Math.floor(r() * 105);
        shade.fillStyle = `rgba(${v},${v},${v},0.18)`;
        shade.fillRect(x0 + r() * CW, y0 + r() * CH, 1 + r() * 3, 1 + r() * 3);
      }
      // Wear at head and tail.
      for (const [yy, dir] of [[y0, 1], [y0 + CH, -1]]) {
        const w = shade.createLinearGradient(0, yy, 0, yy + dir * 26);
        w.addColorStop(0, 'rgba(40,40,40,.7)'); w.addColorStop(1, 'rgba(40,40,40,0)');
        shade.fillStyle = w; shade.fillRect(x0, Math.min(yy, yy + dir * 26), CW, 26);
      }
      // Raised bands.
      const bands = 3 + Math.floor(r() * 3);
      const gilt = r() < 0.75;
      for (let b = 0; b < bands; b++) {
        const y = y0 + 60 + (b + 0.5) * ((CH - 120) / bands) + (b === 0 ? -30 : 0);
        shade.fillStyle = 'rgba(30,30,30,.55)'; shade.fillRect(x0, y - 7, CW, 3);
        shade.fillStyle = 'rgba(255,255,255,.35)'; shade.fillRect(x0, y - 4, CW, 5);
        shade.fillStyle = 'rgba(30,30,30,.5)'; shade.fillRect(x0, y + 1, CW, 3);
        if (gilt) { gold.fillStyle = '#fff'; gold.fillRect(x0, y - 10, CW, 2); gold.fillRect(x0, y + 5, CW, 2); }
      }
      // Title: gold letters, or a small paper label with dark ink.
      const ty = y0 + 92 + r() * 30;
      const word = () => Array.from({ length: 2 + Math.floor(r() * 3) }, () => letters[Math.floor(r() * 26)]).join('');
      if (r() < 0.28) {
        label.fillStyle = '#fff'; label.fillRect(x0 + 18, ty, CW - 36, 74);
        shade.fillStyle = 'rgba(20,20,20,.9)';
        shade.font = 'italic 26px Georgia, serif'; shade.textAlign = 'center';
        shade.fillText(word(), x0 + CW / 2, ty + 32); shade.fillText(word(), x0 + CW / 2, ty + 62);
      } else {
        gold.fillStyle = '#fff'; gold.font = '600 28px Georgia, serif'; gold.textAlign = 'center';
        gold.fillText(word(), x0 + CW / 2, ty + 30); gold.fillText(word(), x0 + CW / 2, ty + 64);
        gold.fillRect(x0 + 30, ty + 76, CW - 60, 2);
      }
      if (r() < 0.6) { // volume number near the tail
        gold.fillStyle = '#fff'; gold.font = '600 24px Georgia, serif'; gold.textAlign = 'center';
        gold.fillText(String(1 + Math.floor(r() * 12)), x0 + CW / 2, y0 + CH - 52);
      }
    }
    const out = shade.getImageData(0, 0, W, H);
    const gd = gold.getImageData(0, 0, W, H).data, ld = label.getImageData(0, 0, W, H).data;
    for (let i = 0; i < out.data.length; i += 4) { out.data[i + 1] = gd[i]; out.data[i + 2] = ld[i]; out.data[i + 3] = 255; }
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    c.getContext('2d').putImageData(out, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = maxAniso;
    return t;
  }
  function noiseTexture(size, draw) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const g = c.getContext('2d');
    draw(g, size);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }
  const leather = noiseTexture(256, (g, s) => {
    g.fillStyle = '#808080'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 6000; i++) {
      const v = 90 + Math.floor(Math.random() * 80);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(Math.random() * s, Math.random() * s, 1 + Math.random() * 2, 1 + Math.random() * 2);
    }
  });
  const pageEdges = noiseTexture(256, (g, s) => {
    g.fillStyle = '#e8dcc2'; g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 2) {
      const v = 200 + Math.floor(Math.random() * 40);
      g.fillStyle = `rgb(${v},${v - 10},${v - 30})`;
      g.fillRect(0, y, s, 1);
    }
  });

  const atlas = spineAtlas();
  const cover = new THREE.MeshStandardMaterial({ roughness: 0.62, bumpMap: leather, bumpScale: 0.6 });
  const spine = new THREE.MeshStandardMaterial({ roughness: 0.55, bumpMap: leather, bumpScale: 0.6 });
  spine.onBeforeCompile = sh => {
    sh.uniforms.atlas = { value: atlas };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aCell;\nvarying vec2 vSpineUv;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        float cx = mod(aCell, ${ATLAS_COLS}.0), cy = floor(aCell / ${ATLAS_COLS}.0);
        vSpineUv = vec2((uv.x + cx) / ${ATLAS_COLS}.0, 1.0 - (cy + 1.0 - uv.y) / ${ATLAS_ROWS}.0);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D atlas;\nvarying vec2 vSpineUv;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 sp = texture2D(atlas, vSpineUv).rgb;
        float goldMask = sp.g;
        diffuseColor.rgb = mix(diffuseColor.rgb * sp.r, vec3(0.72, 0.64, 0.5) * sp.r, sp.b);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.66, 0.34), goldMask);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.28, goldMask);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 1.0, goldMask);');
  };
  const pages = new THREE.MeshStandardMaterial({ map: pageEdges, roughness: 0.95 });
  pages.onBeforeCompile = sh => { // paper keeps its own colour, not the binding's
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '');
  };

  // Box faces: +x, -x covers; +y, -y page edges; +z spine (faces the room); -z fore-edge.
  const bookGeo = new THREE.BoxGeometry(1, 1, 1);
  const cells = new THREE.InstancedBufferAttribute(new Float32Array(PER_FLOOR * NF), 1);
  bookGeo.setAttribute('aCell', cells);
  const books = new THREE.InstancedMesh(bookGeo, [cover, cover, pages, pages, spine, pages], PER_FLOOR * NF);
  books.castShadow = books.receiveShadow = true;
  scene.add(books);
  const baseColors = new Float32Array(PER_FLOOR * NF * 3);
  const frames = SHELF_WALLS.map(wallFrame);

  let H = 0n;
  let marked = null;
  const m4 = new THREE.Matrix4(), tm = new THREE.Matrix4(), rot = new THREE.Matrix4(), col = new THREE.Color();
  const highlight = new THREE.Color(0xfff2d0);

  function rebuild() {
    const slot = (BW - 0.08) / VOLUMES;
    for (let f = 0; f < NF; f++) {
      const hex = H + BigInt(f - MID);
      for (let w = 0; w < WALLS; w++) for (let s = 0; s < SHELVES; s++) {
        for (let v = 0; v < VOLUMES; v++) {
          const id = (w * SHELVES + s) * VOLUMES + v, i = f * PER_FLOOR + id;
          const r = rng(bookSeed(hex, id));
          const t = slot * (0.8 + 0.17 * r()), h = 0.38 + 0.08 * r(), d = 0.25 + 0.04 * r();
          const lean = v === VOLUMES - 1 && r() < 0.5 ? 0 : (r() - 0.5) * 0.025;
          const x = -BW / 2 + 0.04 + (v + 0.5) * slot;
          const y = (f - MID) * FH + BOARD0 + s * GAP + 0.02 + h / 2;
          const z = BD - d / 2 - 0.015 - r() * 0.025;
          m4.copy(frames[w]).multiply(tm.makeTranslation(x, 0, z)).multiply(rot.makeRotationZ(lean));
          m4.elements[13] += y;
          books.setMatrixAt(i, m4.multiply(tm.makeScale(t, h, d)));
          col.set(BINDINGS[Math.floor(r() * BINDINGS.length)]).offsetHSL((r() - 0.5) * 0.03, (r() - 0.5) * 0.08, (r() - 0.5) * 0.06);
          col.toArray(baseColors, i * 3);
          books.setColorAt(i, col);
          cells.setX(i, Math.floor(r() * ATLAS_COLS * ATLAS_ROWS));
        }
      }
    }
    books.instanceMatrix.needsUpdate = true;
    books.instanceColor.needsUpdate = true;
    cells.needsUpdate = true;
    books.computeBoundingSphere();
    hovered = -1; seen = null;
    onHexChange(H);
  }

  function paintMarked(now) {
    if (!marked || marked.hex !== H) return;
    const i = MID * PER_FLOOR + marked.id;
    col.fromArray(baseColors, i * 3).lerp(highlight, 0.25 + 0.2 * Math.sin(now * 0.004));
    books.setColorAt(i, col);
    books.instanceColor.needsUpdate = true;
  }

  // ---------- Post-processing ----------
  const composer = new EffectComposer(renderer);
  const ao = new N8AOPass(scene, camera, 1, 1);
  ao.configuration.gammaCorrection = false;
  ao.configuration.aoRadius = 0.55;
  ao.configuration.distanceFalloff = 1;
  ao.configuration.intensity = 3;
  ao.configuration.halfRes = LOW;
  ao.setQualityMode(LOW ? 'Low' : 'Medium');
  composer.addPass(ao);
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.38, 0.5, 1.8);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  if (!LOW) composer.addPass(new SMAAPass(1, 1));
  const grade = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uTime: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; varying vec2 vUv;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){
        vec4 c = texture2D(tDiffuse, vUv);
        float v = smoothstep(0.95, 0.3, length((vUv - 0.5) * vec2(1.15, 1.0)));
        c.rgb *= mix(0.42, 1.0, v);
        c.rgb = mix(c.rgb, c.rgb * c.rgb * (3.0 - 2.0 * c.rgb), 0.35); // gentle S-curve
        c.rgb += (hash(vUv * 917.0 + fract(uTime)) - 0.5) * 0.03;
        gl_FragColor = c;
      }`,
  });
  composer.addPass(grade);

  function resize() {
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    renderer.setSize(w, h, false);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  addEventListener('resize', resize);

  // ---------- Looking around ----------
  let yaw = 0, pitch = -0.04, vYaw = 0, vPitch = 0;
  const ptrs = new Map();
  let down = null, pinch = null, mouse = null;
  const clampPitch = () => { pitch = Math.max(-1.35, Math.min(1.35, pitch)); };
  const setFov = f => { camera.fov = Math.max(25, Math.min(70, f)); camera.updateProjectionMatrix(); };

  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    vYaw = vPitch = 0;
    if (ptrs.size === 1) down = { x: e.clientX, y: e.clientY, t: performance.now() };
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), fov: camera.fov };
      down = null;
    }
  });
  canvas.addEventListener('pointermove', e => {
    mouse = { x: e.clientX, y: e.clientY };
    const p = ptrs.get(e.pointerId);
    if (!p) return;
    if (ptrs.size === 1) {
      const k = 0.0042 * camera.fov / 58;
      vYaw = (e.clientX - p.x) * k; vPitch = (e.clientY - p.y) * k;
      yaw += vYaw; pitch += vPitch; clampPitch();
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) canvas.classList.add('drag');
    }
    p.x = e.clientX; p.y = e.clientY;
    if (ptrs.size === 2 && pinch) {
      const [a, b] = [...ptrs.values()];
      setFov(pinch.fov * pinch.d / Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)));
    }
  });
  const endPtr = e => {
    ptrs.delete(e.pointerId);
    if (ptrs.size < 2) pinch = null;
    canvas.classList.remove('drag');
    if (e.type === 'pointerup' && down && ptrs.size === 0 &&
        Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6 && performance.now() - down.t < 500 && !move) {
      const id = bookAt(e.clientX, e.clientY);
      if (id >= 0) onPick(id);
    }
    if (ptrs.size === 0) down = null;
  };
  canvas.addEventListener('pointerup', endPtr);
  canvas.addEventListener('pointercancel', endPtr);
  canvas.addEventListener('pointerleave', () => { mouse = null; });
  canvas.addEventListener('wheel', e => { e.preventDefault(); setFov(camera.fov + e.deltaY * 0.03); }, { passive: false });

  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function bookAt(x, y) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObject(books)[0];
    if (!hit) return -1;
    const id = hit.instanceId - MID * PER_FLOOR;
    return id >= 0 && id < PER_FLOOR ? id : -1;
  }

  let hovered = -1, seen = null;
  function hover() {
    if (mouse === seen && !move) return;
    seen = mouse;
    const id = mouse && !move && ptrs.size === 0 ? bookAt(mouse.x, mouse.y) : -1;
    if (id === hovered) return;
    const restore = i => books.setColorAt(MID * PER_FLOOR + i, col.fromArray(baseColors, (MID * PER_FLOOR + i) * 3));
    if (hovered >= 0) restore(hovered);
    hovered = id;
    if (id >= 0) books.setColorAt(MID * PER_FLOOR + id, col.fromArray(baseColors, (MID * PER_FLOOR + id) * 3).lerp(highlight, 0.3));
    books.instanceColor.needsUpdate = true;
    canvas.style.cursor = id >= 0 ? 'pointer' : '';
    onHover(id, mouse?.x ?? 0, mouse?.y ?? 0);
  }

  // ---------- Moving between floors ----------
  let move = null, off = 0;
  function go(dir) {
    if (move) return;
    if (REDUCE) { H += BigInt(dir); rebuild(); return; }
    move = { dir, t0: performance.now() };
  }

  function faceBook(id) {
    books.getMatrixAt(MID * PER_FLOOR + id, m4);
    const p = new THREE.Vector3().setFromMatrixPosition(m4), c = camera.position;
    yaw = Math.atan2(-(p.x - c.x), -(p.z - c.z));
    pitch = Math.atan2(p.y - EYE, Math.hypot(p.x - c.x, p.z - c.z));
    clampPitch();
    vYaw = vPitch = 0;
  }

  // ---------- Loop ----------
  function frame(now) {
    if (move) {
      const k = Math.min(1, (now - move.t0) / 1800);
      const e = k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
      off = e * move.dir * FH;
      if (k === 1) { H += BigInt(move.dir); off = 0; move = null; rebuild(); }
    }
    if (!ptrs.size && !REDUCE && (vYaw || vPitch)) {
      yaw += vYaw; pitch += vPitch; clampPitch();
      vYaw *= 0.9; vPitch *= 0.9;
      if (Math.abs(vYaw) + Math.abs(vPitch) < 1e-4) vYaw = vPitch = 0;
    }
    const breath = REDUCE ? 0 : Math.sin(now * 0.0011) * 0.006;
    camera.position.y = EYE + off + breath;
    camera.rotation.set(pitch + (REDUCE ? 0 : Math.sin(now * 0.0007) * 0.0015), yaw, 0);
    for (const l of lamps) l.position.y = l.userData.base.y + off;
    dust.position.y = off;
    if (!REDUCE) { dust.rotation.y = now * 0.000015; dust.position.y += Math.sin(now * 0.0003) * 0.05; }
    grade.uniforms.uTime.value = now * 0.001;
    hover();
    paintMarked(now);
    composer.render();
    requestAnimationFrame(frame);
  }

  return {
    ready,
    start(hex) {
      H = hex;
      resize();
      rebuild();
      requestAnimationFrame(frame);
    },
    setHex(hex) { H = hex; rebuild(); },
    go,
    mark(hex, id) { marked = { hex, id }; },
    faceBook,
    get hex() { return H; },
  };
}
