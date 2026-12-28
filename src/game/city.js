// ============================================================================
//  city.js — процедурный мегаполис.
//  * Здания — один InstancedMesh с собственным шейдером (окна, неон, копоть).
//  * Земля — canvas-текстура (дороги, тротуары, парки) + динамические воронки.
//  * Разрушение: здание оседает, превращается в дымящиеся руины.
// ============================================================================
import * as THREE from 'three';

export const PITCH = 64; // шаг сетки кварталов, м
export const ROAD = 18; // ширина улицы, м
export const NB = 31; // кварталов по стороне
export const SIZE = PITCH * NB; // размер города, м
export const HALF = SIZE / 2;

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BUILDING_VS = /* glsl */ `
  attribute float aSeed;
  attribute float aDamage;
  attribute vec3 aTint;
  varying vec3 vLocal;
  varying vec3 vLN;
  varying vec3 vNW;
  varying vec3 vSc;
  varying float vSeed;
  varying float vDmg;
  varying vec3 vTint;
  varying float vDepth;
  void main() {
    mat4 im = instanceMatrix;
    vec3 sc = vec3(length(im[0].xyz), length(im[1].xyz), length(im[2].xyz));
    vSc = sc;
    vLocal = position;
    vLN = normal;
    mat3 rot = mat3(im[0].xyz / sc.x, im[1].xyz / sc.y, im[2].xyz / sc.z);
    vNW = normalize(mat3(modelMatrix) * rot * normal);
    vSeed = aSeed;
    vDmg = aDamage;
    vTint = aTint;
    vec4 wp = modelMatrix * im * vec4(position, 1.0);
    vec4 mv = viewMatrix * wp;
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const BUILDING_FS = /* glsl */ `
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uAmbient;
  uniform float uTime;
  varying vec3 vLocal;
  varying vec3 vLN;
  varying vec3 vNW;
  varying vec3 vSc;
  varying float vSeed;
  varying float vDmg;
  varying vec3 vTint;
  varying float vDepth;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  void main() {
    vec3 N = normalize(vNW);
    float diff = max(dot(N, uSunDir), 0.0);
    vec3 col;
    vec3 emis = vec3(0.0);
    float u = 0.0;
    float v = vLocal.y * vSc.y;

    if (vLN.y > 0.5) {
      // крыша
      col = vTint * 0.35;
      u = vLocal.x * vSc.x;
      float vv = vLocal.z * vSc.z;
      v = vv;
      col *= 0.8 + 0.4 * hash(floor(vec2(u, vv) * 0.5));
    } else if (vLN.y < -0.5) {
      col = vec3(0.01);
    } else {
      bool onX = abs(vLN.x) > 0.5;
      u = onX ? (vLocal.z + 0.5) * vSc.z : (vLocal.x + 0.5) * vSc.x;
      float face = onX ? (vLN.x > 0.0 ? 1.0 : 2.0) : (vLN.z > 0.0 ? 3.0 : 4.0);
      vec2 cell = vec2(floor(u / 3.6), floor(v / 4.0));
      vec2 f = vec2(fract(u / 3.6), fract(v / 4.0));
      float win = step(0.17, f.x) * step(f.x, 0.83) * step(0.2, f.y) * step(f.y, 0.8);
      win *= step(4.5, v);
      float r = hash(cell + vec2(vSeed * 57.0 + face * 13.0, vSeed * 91.0));
      float density = 0.38 + 0.4 * fract(vSeed * 7.31);
      float lit = step(1.0 - density, r);
      col = vTint * (0.5 + 0.2 * hash(cell + face));
      // вертикальные колонны
      col *= 0.85 + 0.15 * step(0.12, f.x);
      vec3 glass = mix(vec3(0.02, 0.03, 0.06), vec3(0.14, 0.09, 0.12), diff);
      col = mix(col, glass, win);
      vec3 warm = mix(vec3(1.0, 0.65, 0.28), vec3(0.55, 0.78, 1.0), step(0.82, hash(cell + vSeed)));
      emis = warm * win * lit * (0.6 + 0.6 * hash(cell * 1.7 + 3.0));
      // неоновые полосы / вывески
      if (vSeed > 0.78) {
        vec3 neon = 0.55 + 0.45 * cos(6.2831 * (vSeed * 5.0 + vec3(0.0, 0.33, 0.67)));
        neon = pow(neon, vec3(1.6)) * 2.2;
        float band = step(abs(fract(v / 24.0) - 0.5), 0.018) * step(12.0, v);
        float signB = step(abs(u - vSc.x * 0.5), 0.8 * 1.0) * step(vSc.y * 0.55, v) * step(v, vSc.y * 0.9) * step(3.5, face) ;
        emis += neon * (band + signB * 0.8);
      }
    }

    // повреждения: копоть, обугливание, догорающие окна
    float n = hash(floor(vec2(u, v) * 0.9) + vSeed * 17.0);
    col = mix(col, vec3(0.045, 0.035, 0.03) * (0.6 + 0.8 * n), clamp(vDmg * 1.05, 0.0, 0.92));
    emis *= (1.0 - clamp(vDmg * 1.6, 0.0, 1.0));
    float burn = step(0.9, hash(floor(vec2(u, v) * 0.35) + floor(uTime * 4.0) * 3.1)) * step(0.45, vDmg);
    emis += vec3(1.0, 0.36, 0.06) * burn * 1.8 * (vDmg * 0.8 + 0.2);

    // подсветка: закатное солнце + ambient + затемнение у земли
    float ao = 0.55 + 0.45 * smoothstep(0.0, 45.0, v + (vLN.y > 0.5 ? 100.0 : 0.0));
    vec3 lit2 = col * (uAmbient + uSunColor * diff) * ao;
    vec3 color = lit2 + emis;

    float ff = 1.0 - exp(-uFogDensity * uFogDensity * vDepth * vDepth);
    color = mix(color, uFogColor, clamp(ff, 0.0, 1.0));
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`;

export class City {
  constructor(scene, env) {
    this.scene = scene;
    this.env = env;
    this.rand = mulberry32(20250613);
    this.buildings = [];
    this.grid = new Array(NB * NB).fill(null).map(() => []);
    this.collapsing = [];
    this.totalWeight = 0;
    this.destroyedWeight = 0;
    this.destroyedCount = 0;
    this.dummy = new THREE.Object3D();
    this.tmpV = new THREE.Vector3();
    this.tmpE = new THREE.Euler();
    this.dirty = false;
    this.groundDirty = false;
    this.groundTimer = 0;

    // колбэки в игру
    this.onCollapse = null;
    this.onDust = null;
    this.onRuin = null;

    this._buildGround();
    this._buildBuildings();
  }

  // ---------------------------------------------------------------- ground
  _buildGround() {
    const S = 2048;
    const k = S / SIZE;
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const g = cv.getContext('2d');
    const rand = mulberry32(777);

    g.fillStyle = '#23232c';
    g.fillRect(0, 0, S, S);
    // асфальт: зернистость
    for (let i = 0; i < 26000; i++) {
      const a = 0.04 + rand() * 0.06;
      g.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a * 1.6})`;
      g.fillRect(rand() * S, rand() * S, 2, 2);
    }
    this.parks = new Set();
    const B = PITCH - ROAD;
    for (let j = 0; j < NB; j++) {
      for (let i = 0; i < NB; i++) {
        const bx = (-HALF + i * PITCH + ROAD / 2 + HALF) * k;
        const bz = (-HALF + j * PITCH + ROAD / 2 + HALF) * k;
        const cx = -HALF + (i + 0.5) * PITCH;
        const cz = -HALF + (j + 0.5) * PITCH;
        const dc = Math.hypot(cx, cz);
        const park = dc > 120 && rand() < 0.07;
        if (park) this.parks.add(j * NB + i);
        g.fillStyle = '#3b3a45';
        g.fillRect(bx, bz, B * k, B * k);
        if (park) {
          g.fillStyle = '#16301d';
          g.fillRect(bx + 2 * k, bz + 2 * k, (B - 4) * k, (B - 4) * k);
          for (let t = 0; t < 60; t++) {
            g.fillStyle = `rgba(${20 + rand() * 20},${60 + rand() * 50},${30 + rand() * 20},0.9)`;
            g.beginPath();
            g.arc(bx + rand() * B * k, bz + rand() * B * k, (1.5 + rand() * 2.5) * k, 0, 6.283);
            g.fill();
          }
        } else {
          g.fillStyle = '#2c2b35';
          g.fillRect(bx + 2.5 * k, bz + 2.5 * k, (B - 5) * k, (B - 5) * k);
        }
      }
    }
    // разметка и перекрёстки
    for (let i = 0; i <= NB; i++) {
      const c = i * PITCH * k;
      g.fillStyle = 'rgba(190,160,60,0.75)';
      for (let s = 0; s < S; s += 9) {
        g.fillRect(c - 0.6, s, 1.2, 4.5);
        g.fillRect(s, c - 0.6, 4.5, 1.2);
      }
    }
    for (let j = 0; j <= NB; j++) {
      for (let i = 0; i <= NB; i++) {
        const cx = i * PITCH * k;
        const cz = j * PITCH * k;
        const r = (ROAD / 2) * k;
        g.fillStyle = '#25252e';
        g.fillRect(cx - r, cz - r, r * 2, r * 2);
        g.fillStyle = 'rgba(220,220,220,0.5)';
        for (let s = -r + 1; s < r - 1; s += 2.6) {
          g.fillRect(cx + s, cz - r - 3.2, 1.4, 3);
          g.fillRect(cx + s, cz + r + 0.2, 1.4, 3);
          g.fillRect(cx - r - 3.2, cz + s, 3, 1.4);
          g.fillRect(cx + r + 0.2, cz + s, 3, 1.4);
        }
      }
    }
    // огни уличных фонарей
    g.fillStyle = 'rgba(255,190,100,0.75)';
    for (let i = 0; i <= NB; i++) {
      const c = i * PITCH * k;
      for (let s = 12; s < S; s += 26) {
        g.fillRect(c - ROAD * 0.5 * k + 1, s, 1.8, 1.8);
        g.fillRect(c + ROAD * 0.5 * k - 3, s, 1.8, 1.8);
        g.fillRect(s, c - ROAD * 0.5 * k + 1, 1.8, 1.8);
        g.fillRect(s, c + ROAD * 0.5 * k - 3, 1.8, 1.8);
      }
    }
    // фары машин
    for (let n = 0; n < 900; n++) {
      const line = Math.floor(rand() * (NB + 1)) * PITCH * k;
      const pos = rand() * S;
      const lane = (rand() > 0.5 ? 1 : -1) * 3.2 * k;
      const warm = rand() > 0.5;
      g.fillStyle = warm ? 'rgba(255,60,40,0.9)' : 'rgba(255,245,210,0.9)';
      if (rand() > 0.5) g.fillRect(line + lane, pos, 1.6, 2.4);
      else g.fillRect(pos, line + lane, 2.4, 1.6);
    }

    this.groundCanvas = cv;
    this.groundCtx = g;
    this.baseCanvas = document.createElement('canvas');
    this.baseCanvas.width = this.baseCanvas.height = S;
    this.baseCanvas.getContext('2d').drawImage(cv, 0, 0);

    this.groundTex = new THREE.CanvasTexture(cv);
    this.groundTex.colorSpace = THREE.SRGBColorSpace;
    this.groundTex.anisotropy = 8;
    this.groundTex.generateMipmaps = true;
    this.groundTex.minFilter = THREE.LinearMipmapLinearFilter;
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(SIZE, SIZE),
      new THREE.MeshBasicMaterial({ map: this.groundTex, color: 0xcfc4d0 })
    );
    ground.rotation.x = -Math.PI / 2;
    this.scene.add(ground);

    // окраины за пределами города
    const outer = new THREE.Mesh(
      new THREE.PlaneGeometry(30000, 30000),
      new THREE.MeshBasicMaterial({ color: 0x15121b })
    );
    outer.rotation.x = -Math.PI / 2;
    outer.position.y = -0.6;
    this.scene.add(outer);
  }

  /** Чёрная воронка / обугленное пятно на земле */
  scorch(x, z, r) {
    const k = this.groundCanvas.width / SIZE;
    const g = this.groundCtx;
    const px = (x + HALF) * k;
    const pz = (z + HALF) * k;
    if (px < -50 || pz < -50 || px > this.groundCanvas.width + 50 || pz > this.groundCanvas.height + 50) return;
    const R = r * k;
    // обугленный ореол
    let grd = g.createRadialGradient(px, pz, R * 0.2, px, pz, R * 1.5);
    grd.addColorStop(0, 'rgba(8,6,5,0.85)');
    grd.addColorStop(0.6, 'rgba(25,18,14,0.55)');
    grd.addColorStop(1, 'rgba(25,18,14,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(px, pz, R * 1.5, 0, 6.283);
    g.fill();
    // неровное чёрное ядро воронки
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * 6.283;
      const d = Math.random() * R * 0.5;
      const rr = R * (0.45 + Math.random() * 0.5);
      grd = g.createRadialGradient(px + Math.cos(a) * d, pz + Math.sin(a) * d, 0, px + Math.cos(a) * d, pz + Math.sin(a) * d, rr);
      grd.addColorStop(0, 'rgba(0,0,0,0.95)');
      grd.addColorStop(0.7, 'rgba(0,0,0,0.7)');
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grd;
      g.beginPath();
      g.arc(px + Math.cos(a) * d, pz + Math.sin(a) * d, rr, 0, 6.283);
      g.fill();
    }
    // выброшенная земля / лучи
    g.strokeStyle = 'rgba(12,9,8,0.55)';
    g.lineWidth = 1.2;
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * 6.283;
      g.beginPath();
      g.moveTo(px + Math.cos(a) * R * 0.7, pz + Math.sin(a) * R * 0.7);
      g.lineTo(px + Math.cos(a) * R * (1.2 + Math.random() * 0.9), pz + Math.sin(a) * R * (1.2 + Math.random() * 0.9));
      g.stroke();
    }
    // тлеющие угли
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * 6.283;
      const d = Math.random() * R * 0.8;
      g.fillStyle = 'rgba(255,110,30,0.55)';
      g.fillRect(px + Math.cos(a) * d, pz + Math.sin(a) * d, 1.5, 1.5);
    }
    this.groundDirty = true;
  }

  // ------------------------------------------------------------- buildings
  _buildBuildings() {
    const rand = this.rand;
    const B = PITCH - ROAD;
    const recs = [];
    let instances = 0;
    const col = new THREE.Color();

    for (let j = 0; j < NB; j++) {
      for (let i = 0; i < NB; i++) {
        if (this.parks.has(j * NB + i)) continue;
        const cx = -HALF + (i + 0.5) * PITCH;
        const cz = -HALF + (j + 0.5) * PITCH;
        const dn = Math.hypot(cx, cz) / HALF;
        const core = Math.exp(-Math.pow(dn / 0.36, 2));
        const hMax = 34 + 82 * core;

        // разбиение квартала на участки
        const r = rand();
        let lots;
        if (r < 0.22) lots = [[0, 0, B - 4, B - 4]];
        else if (r < 0.6) {
          lots =
            rand() < 0.5
              ? [[-11.5, 0, 20, B - 4], [11.5, 0, 20, B - 4]]
              : [[0, -11.5, B - 4, 20], [0, 11.5, B - 4, 20]];
        } else {
          lots = [[-11.5, -11.5, 20, 20], [11.5, -11.5, 20, 20], [-11.5, 11.5, 20, 20], [11.5, 11.5, 20, 20]];
        }
        for (const [lx, lz, lw, ld] of lots) {
          if (rand() < 0.04) continue; // пустырь
          const w = lw * (0.72 + rand() * 0.28);
          const d = ld * (0.72 + rand() * 0.28);
          const big = lw * ld > 1200 ? 1 : 0.78;
          let h = 13 + Math.pow(rand(), 1.45) * hMax * big;
          h = Math.min(h, 112);
          const tiers = [{ w, d, y0: 0, h }];
          if (h > 55 && rand() < 0.55) {
            tiers.push({ w: w * 0.62, d: d * 0.62, y0: h, h: h * (0.18 + rand() * 0.18) });
          }
          const H = tiers.reduce((s, t) => s + t.h, 0);
          // оттенок бетона / стекла
          col.setHSL(0.55 + rand() * 0.15, 0.06 + rand() * 0.2, 0.3 + rand() * 0.28);
          const tint = [col.r, col.g, col.b];
          recs.push({
            x: cx + lx + (rand() - 0.5) * 2,
            z: cz + lz + (rand() - 0.5) * 2,
            w,
            d,
            H,
            tiers,
            seed: rand(),
            tint,
            cell: j * NB + i,
          });
          instances += tiers.length;
        }
      }
    }

    // геометрия коробки с основанием в y=0
    const geo = new THREE.BoxGeometry(1, 1, 1);
    geo.translate(0, 0.5, 0);
    const seedA = new Float32Array(instances);
    const dmgA = new Float32Array(instances);
    const tintA = new Float32Array(instances * 3);
    this.seedAttr = new THREE.InstancedBufferAttribute(seedA, 1);
    this.dmgAttr = new THREE.InstancedBufferAttribute(dmgA, 1).setUsage(THREE.DynamicDrawUsage);
    this.tintAttr = new THREE.InstancedBufferAttribute(tintA, 3);
    geo.setAttribute('aSeed', this.seedAttr);
    geo.setAttribute('aDamage', this.dmgAttr);
    geo.setAttribute('aTint', this.tintAttr);

    const env = this.env;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uFogColor: { value: env.fogColor },
        uFogDensity: { value: env.fogDensity },
        uSunDir: { value: env.sunDir },
        uSunColor: { value: env.sunColor },
        uAmbient: { value: env.ambient },
        uTime: { value: 0 },
      },
      vertexShader: BUILDING_VS,
      fragmentShader: BUILDING_FS,
    });
    this.mesh = new THREE.InstancedMesh(geo, this.material, instances);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);

    let idx = 0;
    for (const rec of recs) {
      const b = {
        x: rec.x, z: rec.z, w: rec.w, d: rec.d, H: rec.H,
        tiers: rec.tiers,
        state: 'standing',
        f: 1,
        hp: 0, maxHp: 0,
        dmg: 0,
        weight: 1 + rec.H / 40,
        delay: 0, t: 0, dur: 2.5,
        tiltX: 0, tiltZ: 0, tx: 0, tz: 0,
        ruinF: 0.1,
        burning: false,
        byMonster: false,
      };
      b.maxHp = b.hp = 140 + (rec.w * rec.d * rec.H) / 38;
      for (const t of rec.tiers) {
        t.idx = idx;
        seedA[idx] = rec.seed;
        tintA[idx * 3] = rec.tint[0];
        tintA[idx * 3 + 1] = rec.tint[1];
        tintA[idx * 3 + 2] = rec.tint[2];
        idx++;
      }
      this.grid[rec.cell].push(b);
      this.buildings.push(b);
      this.totalWeight += b.weight;
    }
    this.reset(true);
  }

  _setMatrix(b) {
    const d = this.dummy;
    const e = this.tmpE;
    const jit = b.state === 'collapsing' ? Math.sin(b.t * 38) * 0.5 * (1 - b.t / b.dur) : 0;
    e.set(b.tx, 0, b.tz);
    for (const t of b.tiers) {
      this.tmpV.set(0, t.y0 * b.f, 0).applyEuler(e);
      d.position.set(b.x + this.tmpV.x + jit, this.tmpV.y, b.z + this.tmpV.z + jit * 0.7);
      d.rotation.copy(e);
      d.scale.set(t.w, Math.max(0.5, t.h * b.f), t.d);
      d.updateMatrix();
      this.mesh.setMatrixAt(t.idx, d.matrix);
    }
  }

  /** Полный сброс города (рестарт игры) */
  reset(first = false) {
    this.collapsing.length = 0;
    this.destroyedWeight = 0;
    this.destroyedCount = 0;
    for (const b of this.buildings) {
      b.state = 'standing';
      b.f = 1;
      b.hp = b.maxHp;
      b.dmg = 0;
      b.tx = b.tz = 0;
      b.burning = false;
      b.delay = 0;
      b.t = 0;
      this._setMatrix(b);
      for (const t of b.tiers) this.dmgAttr.array[t.idx] = 0;
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.dmgAttr.needsUpdate = true;
    if (!first) {
      this.groundCtx.drawImage(this.baseCanvas, 0, 0);
      this.groundTex.needsUpdate = true;
    }
  }

  get destroyedPct() {
    return (this.destroyedWeight / this.totalWeight) * 100;
  }

  // ----------------------------------------------------------------- queries
  cellAt(x, z) {
    const i = Math.floor((x + HALF) / PITCH);
    const j = Math.floor((z + HALF) / PITCH);
    if (i < 0 || j < 0 || i >= NB || j >= NB) return null;
    return this.grid[j * NB + i];
  }

  /** Здание над точкой (x,z) или null */
  query(x, z, pad = 0) {
    const cell = this.cellAt(x, z);
    if (!cell) return null;
    for (const b of cell) {
      if (Math.abs(x - b.x) < b.w / 2 + pad && Math.abs(z - b.z) < b.d / 2 + pad) return b;
    }
    return null;
  }

  /** Все здания в радиусе r от точки (по горизонтали) */
  near(x, z, r) {
    const out = [];
    const i0 = Math.max(0, Math.floor((x - r + HALF) / PITCH));
    const i1 = Math.min(NB - 1, Math.floor((x + r + HALF) / PITCH));
    const j0 = Math.max(0, Math.floor((z - r + HALF) / PITCH));
    const j1 = Math.min(NB - 1, Math.floor((z + r + HALF) / PITCH));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        for (const b of this.grid[j * NB + i]) {
          const dd = Math.hypot(b.x - x, b.z - z);
          if (dd < r + Math.max(b.w, b.d) * 0.5) out.push(b);
        }
      }
    }
    return out;
  }

  // ------------------------------------------------------------- destruction
  /** Нанести урон зданию; возвращает true, если оно рухнуло */
  damage(b, amount, byMonster = false) {
    if (b.state !== 'standing') return false;
    b.hp -= amount;
    const dmg = Math.min(0.85, Math.max(0, 1 - b.hp / b.maxHp));
    if (dmg - b.dmg > 0.02) {
      b.dmg = dmg;
      for (const t of b.tiers) this.dmgAttr.array[t.idx] = dmg;
      this.dmgAttr.needsUpdate = true;
    }
    if (b.hp <= 0) {
      this.collapse(b, Math.random() * 0.25, byMonster);
      return true;
    }
    return false;
  }

  collapse(b, delay = 0, byMonster = false) {
    if (b.state !== 'standing') return;
    b.state = 'collapsing';
    b.delay = delay;
    b.t = 0;
    b.dur = 2.0 + b.H / 60;
    b.tiltX = (Math.random() - 0.5) * 0.28;
    b.tiltZ = (Math.random() - 0.5) * 0.28;
    b.ruinF = Math.min(0.16, 7 / b.H);
    b.byMonster = byMonster;
    b.dmg = 1;
    for (const t of b.tiers) this.dmgAttr.array[t.idx] = 0.95;
    this.dmgAttr.needsUpdate = true;
    this.destroyedWeight += b.weight;
    this.destroyedCount++;
    this.collapsing.push(b);
    if (this.onCollapse) this.onCollapse(b, byMonster);
  }

  update(dt, time) {
    this.material.uniforms.uTime.value = time;
    if (this.collapsing.length) {
      for (let k = this.collapsing.length - 1; k >= 0; k--) {
        const b = this.collapsing[k];
        if (b.delay > 0) {
          b.delay -= dt;
          continue;
        }
        b.t += dt;
        const u = Math.min(1, b.t / b.dur);
        const e = u * u * (3 - 2 * u);
        b.f = 1 - (1 - b.ruinF) * e;
        b.tx = b.tiltX * e;
        b.tz = b.tiltZ * e;
        this._setMatrix(b);
        if (this.onDust) this.onDust(b, dt, u);
        if (u >= 1) {
          b.state = 'ruin';
          this.collapsing.splice(k, 1);
          if (this.onRuin) this.onRuin(b);
        }
      }
      this.mesh.instanceMatrix.needsUpdate = true;
    }
    // выгрузка canvas-текстуры не чаще 5 раз/сек
    this.groundTimer += dt;
    if (this.groundDirty && this.groundTimer > 0.2) {
      this.groundTimer = 0;
      this.groundDirty = false;
      this.groundTex.needsUpdate = true;
    }
  }
}
