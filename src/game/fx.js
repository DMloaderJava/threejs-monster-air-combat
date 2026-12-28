// ============================================================================
//  fx.js — визуальные эффекты: частицы (огонь/дым/пыль/искры), обломки,
//  ударные кольца и постоянные очаги пожара, которые не гаснут сразу.
// ============================================================================
import * as THREE from 'three';

const rnd = (a, b) => a + Math.random() * (b - a);

// ---------------------------------------------------------------------------
//  Система частиц на THREE.Points с собственным шейдером (мягкие круглые спрайты)
// ---------------------------------------------------------------------------
const PARTICLE_VS = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aAlpha;
  uniform float uScale;
  uniform float uFogDensity;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vFog;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float d = max(1.0, -mv.z);
    gl_PointSize = clamp(aSize * uScale / d, 0.0, 700.0);
    vColor = aColor;
    vAlpha = aAlpha;
    vFog = 1.0 - exp(-uFogDensity * uFogDensity * d * d);
  }
`;
const PARTICLE_FS = /* glsl */ `
  uniform vec3 uFogColor;
  uniform float uAdditive;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vFog;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float d = length(p) * 2.0;
    float a = smoothstep(1.0, 0.15, d) * vAlpha;
    if (a < 0.004) discard;
    vec3 col = vColor;
    if (uAdditive > 0.5) {
      a *= (1.0 - vFog * 0.85);
    } else {
      col = mix(col, uFogColor, vFog);
    }
    gl_FragColor = vec4(col, a);
    #include <colorspace_fragment>
  }
`;

class ParticleSystem {
  constructor(scene, max, additive, fogColor, fogDensity) {
    this.max = max;
    this.head = 0;
    this.used = 0;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.pA = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.cA = new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage);
    this.sA = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    this.aA = new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pA);
    g.setAttribute('aColor', this.cA);
    g.setAttribute('aSize', this.sA);
    g.setAttribute('aAlpha', this.aA);
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uScale: { value: 800 },
        uFogColor: { value: fogColor },
        uFogDensity: { value: fogDensity },
        uAdditive: { value: additive ? 1 : 0 },
      },
      vertexShader: PARTICLE_VS,
      fragmentShader: PARTICLE_FS,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 3 : 2;
    scene.add(this.points);

    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.s0 = new Float32Array(max);
    this.s1 = new Float32Array(max);
    this.c0 = new Float32Array(max * 3);
    this.c1 = new Float32Array(max * 3);
    this.a0 = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.grav = new Float32Array(max);
  }

  spawn(x, y, z, vx, vy, vz, life, s0, s1, c0, c1, a0, drag = 0, grav = 0) {
    const i = this.head;
    this.head = (this.head + 1) % this.max;
    if (i >= this.used) this.used = i + 1;
    const i3 = i * 3;
    this.pos[i3] = x;
    this.pos[i3 + 1] = y;
    this.pos[i3 + 2] = z;
    this.vel[i3] = vx;
    this.vel[i3 + 1] = vy;
    this.vel[i3 + 2] = vz;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.s0[i] = s0;
    this.s1[i] = s1;
    this.c0[i3] = c0[0];
    this.c0[i3 + 1] = c0[1];
    this.c0[i3 + 2] = c0[2];
    this.c1[i3] = c1[0];
    this.c1[i3 + 1] = c1[1];
    this.c1[i3 + 2] = c1[2];
    this.a0[i] = a0;
    this.drag[i] = drag;
    this.grav[i] = grav;
    this.size[i] = s0;
    this.alpha[i] = 0;
  }

  update(dt) {
    const { pos, vel, life, maxLife, s0, s1, c0, c1, a0, drag, grav, size, alpha, col } = this;
    for (let i = 0; i < this.used; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      if (life[i] <= 0) {
        size[i] = 0;
        alpha[i] = 0;
        continue;
      }
      const i3 = i * 3;
      const k = 1 - life[i] / maxLife[i];
      const dr = Math.max(0, 1 - drag[i] * dt);
      vel[i3] *= dr;
      vel[i3 + 1] = vel[i3 + 1] * dr - grav[i] * dt;
      vel[i3 + 2] *= dr;
      pos[i3] += vel[i3] * dt;
      pos[i3 + 1] += vel[i3 + 1] * dt;
      pos[i3 + 2] += vel[i3 + 2] * dt;
      size[i] = s0[i] + (s1[i] - s0[i]) * k;
      col[i3] = c0[i3] + (c1[i3] - c0[i3]) * k;
      col[i3 + 1] = c0[i3 + 1] + (c1[i3 + 1] - c0[i3 + 1]) * k;
      col[i3 + 2] = c0[i3 + 2] + (c1[i3 + 2] - c0[i3 + 2]) * k;
      alpha[i] = a0[i] * (k < 0.08 ? k / 0.08 : 1 - (k - 0.08) / 0.92);
    }
    this.pA.needsUpdate = true;
    this.cA.needsUpdate = true;
    this.sA.needsUpdate = true;
    this.aA.needsUpdate = true;
  }

  clear() {
    this.life.fill(0);
    this.size.fill(0);
    this.alpha.fill(0);
    this.head = 0;
    this.used = 0;
  }
}

// ---------------------------------------------------------------------------
//  Обломки: InstancedMesh из кубиков, которые падают и остаются лежать
// ---------------------------------------------------------------------------
class Debris {
  constructor(scene, max) {
    this.max = max;
    this.head = 0;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0.0 });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.mesh);
    this.p = new Float32Array(max * 3);
    this.v = new Float32Array(max * 3);
    this.r = new Float32Array(max * 3);
    this.w = new Float32Array(max * 3);
    this.s = new Float32Array(max * 3);
    this.state = new Uint8Array(max); // 0 пусто, 1 летит, 2 лежит
    this.dummy = new THREE.Object3D();
    this.tmpColor = new THREE.Color();
    this.reset();
  }

  reset() {
    this.state.fill(0);
    this.dummy.scale.set(0, 0, 0);
    this.dummy.updateMatrix();
    for (let i = 0; i < this.max; i++) {
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.mesh.setColorAt(i, this.tmpColor.setRGB(0.1, 0.1, 0.1));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  spawn(x, y, z, vx, vy, vz, size, shade) {
    const i = this.head;
    this.head = (this.head + 1) % this.max;
    const i3 = i * 3;
    this.p[i3] = x;
    this.p[i3 + 1] = y;
    this.p[i3 + 2] = z;
    this.v[i3] = vx;
    this.v[i3 + 1] = vy;
    this.v[i3 + 2] = vz;
    this.r[i3] = Math.random() * 6;
    this.r[i3 + 1] = Math.random() * 6;
    this.r[i3 + 2] = Math.random() * 6;
    this.w[i3] = rnd(-8, 8);
    this.w[i3 + 1] = rnd(-8, 8);
    this.w[i3 + 2] = rnd(-8, 8);
    this.s[i3] = size * rnd(0.6, 1.6);
    this.s[i3 + 1] = size * rnd(0.4, 1.2);
    this.s[i3 + 2] = size * rnd(0.6, 1.6);
    this.state[i] = 1;
    this.mesh.setColorAt(i, this.tmpColor.setRGB(0.1 * shade, 0.09 * shade, 0.085 * shade));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt) {
    const d = this.dummy;
    let dirty = false;
    for (let i = 0; i < this.max; i++) {
      if (this.state[i] !== 1) continue;
      const i3 = i * 3;
      this.v[i3 + 1] -= 38 * dt;
      this.p[i3] += this.v[i3] * dt;
      this.p[i3 + 1] += this.v[i3 + 1] * dt;
      this.p[i3 + 2] += this.v[i3 + 2] * dt;
      this.r[i3] += this.w[i3] * dt;
      this.r[i3 + 1] += this.w[i3 + 1] * dt;
      this.r[i3 + 2] += this.w[i3 + 2] * dt;
      const half = this.s[i3 + 1] * 0.5;
      if (this.p[i3 + 1] <= half) {
        this.p[i3 + 1] = half;
        if (Math.abs(this.v[i3 + 1]) > 8) {
          this.v[i3 + 1] *= -0.3;
          this.v[i3] *= 0.5;
          this.v[i3 + 2] *= 0.5;
          this.w[i3] *= 0.5;
          this.w[i3 + 1] *= 0.5;
          this.w[i3 + 2] *= 0.5;
        } else {
          this.state[i] = 2; // осел навсегда
          this.r[i3] = Math.round(this.r[i3] / 1.5708) * 1.5708 * 0.2 + this.r[i3] * 0.2;
        }
      }
      d.position.set(this.p[i3], this.p[i3 + 1], this.p[i3 + 2]);
      d.rotation.set(this.r[i3], this.r[i3 + 1], this.r[i3 + 2]);
      d.scale.set(this.s[i3], this.s[i3 + 1], this.s[i3 + 2]);
      d.updateMatrix();
      this.mesh.setMatrixAt(i, d.matrix);
      dirty = true;
    }
    if (dirty) this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------
//  Ударные кольца (взрывная волна, звуковой рёв)
// ---------------------------------------------------------------------------
class Rings {
  constructor(scene, count = 56) {
    this.items = [];
    const geo = new THREE.RingGeometry(0.9, 1, 56);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      m.frustumCulled = false;
      scene.add(m);
      this.items.push({ m, age: 0, life: 0, r0: 1, grow: 0, speed: 0, dir: new THREE.Vector3(), op: 1 });
    }
    this.head = 0;
    this.z = new THREE.Vector3(0, 0, 1);
  }

  spawn(pos, dir, r0, grow, speed, life, color, opacity = 0.6) {
    const it = this.items[this.head];
    this.head = (this.head + 1) % this.items.length;
    it.age = 0;
    it.life = life;
    it.r0 = r0;
    it.grow = grow;
    it.speed = speed;
    it.op = opacity;
    it.dir.copy(dir).normalize();
    it.m.position.copy(pos);
    it.m.quaternion.setFromUnitVectors(this.z, it.dir);
    it.m.material.color.set(color);
    it.m.visible = true;
  }

  update(dt) {
    for (const it of this.items) {
      if (!it.m.visible) continue;
      it.age += dt;
      if (it.age >= it.life) {
        it.m.visible = false;
        continue;
      }
      const k = it.age / it.life;
      const s = it.r0 + it.grow * it.age;
      it.m.scale.set(s, s, s);
      it.m.position.addScaledVector(it.dir, it.speed * dt);
      it.m.material.opacity = it.op * (1 - k) * (1 - k * 0.3);
    }
  }

  clear() {
    for (const it of this.items) it.m.visible = false;
  }
}

// ---------------------------------------------------------------------------
//  Общий менеджер эффектов
// ---------------------------------------------------------------------------
const C = {
  fire0: [1.0, 0.75, 0.3],
  fire1: [0.55, 0.08, 0.01],
  flash: [1, 0.95, 0.8],
  smoke0: [0.22, 0.2, 0.19],
  smoke1: [0.06, 0.06, 0.06],
  dust0: [0.5, 0.42, 0.36],
  dust1: [0.2, 0.18, 0.17],
  spark0: [1, 0.85, 0.35],
  spark1: [1, 0.3, 0.05],
  beam0: [0.7, 0.9, 1],
  beam1: [0.1, 0.4, 1],
  blue0: [0.6, 0.85, 1],
  blue1: [0.1, 0.3, 1],
};

export class FX {
  constructor(scene, fogColor, fogDensity) {
    this.add = new ParticleSystem(scene, 6000, true, fogColor, fogDensity);
    this.smoke = new ParticleSystem(scene, 9000, false, fogColor, fogDensity);
    this.debris = new Debris(scene, 900);
    this.rings = new Rings(scene);
    this.fires = [];
    this.maxFires = 90;
    this.tmpV = new THREE.Vector3();
    this.up = new THREE.Vector3(0, 1, 0);
  }

  setScale(pxHeight, fovDeg) {
    const s = pxHeight / (2 * Math.tan((fovDeg * Math.PI) / 360));
    this.add.mat.uniforms.uScale.value = s;
    this.smoke.mat.uniforms.uScale.value = s;
  }

  reset() {
    this.add.clear();
    this.smoke.clear();
    this.debris.reset();
    this.rings.clear();
    this.fires.length = 0;
  }

  /** Большой взрыв. size ~ 1 (пушка/ракета) … 5 (бомба) */
  explosion(x, y, z, size) {
    const A = this.add;
    const S = this.smoke;
    const nF = Math.floor(12 + size * 9);
    for (let i = 0; i < nF; i++) {
      const th = Math.random() * 6.283;
      const ph = Math.acos(rnd(-0.3, 1));
      const sp = size * rnd(3, 16);
      A.spawn(
        x, y, z,
        Math.sin(ph) * Math.cos(th) * sp, Math.cos(ph) * sp * 0.9 + size, Math.sin(ph) * Math.sin(th) * sp,
        rnd(0.6, 1.4), size * rnd(2, 4), size * rnd(6, 11), C.fire0, C.fire1, 1, 2.2, -2
      );
    }
    A.spawn(x, y, z, 0, 0, 0, 0.28, size * 14, size * 22, C.flash, C.fire0, 1, 0, 0);
    const nS = Math.floor(8 + size * 6);
    for (let i = 0; i < nS; i++) {
      const th = Math.random() * 6.283;
      const sp = size * rnd(1, 7);
      S.spawn(
        x + rnd(-1, 1) * size * 2, y, z + rnd(-1, 1) * size * 2,
        Math.cos(th) * sp, rnd(2, 10) * (0.6 + size * 0.25), Math.sin(th) * sp,
        rnd(3, 7), size * rnd(2.5, 4), size * rnd(10, 18), C.smoke0, C.smoke1, 0.7, 0.8, -1.2
      );
    }
    const nSp = Math.floor(10 + size * 5);
    for (let i = 0; i < nSp; i++) {
      const th = Math.random() * 6.283;
      const ph = Math.acos(rnd(-0.2, 1));
      const sp = rnd(30, 70 + size * 14);
      A.spawn(
        x, y, z,
        Math.sin(ph) * Math.cos(th) * sp, Math.cos(ph) * sp, Math.sin(ph) * Math.sin(th) * sp,
        rnd(0.6, 1.5), 1.6, 0.4, C.spark0, C.spark1, 1, 0.4, 60
      );
    }
    if (y < 50) {
      this.tmpV.set(x, Math.max(y, 0.5), z);
      this.rings.spawn(this.tmpV, this.up, size * 2, size * 55, 0, 0.9, 0xffc080, 0.55);
    }
  }

  /** Облако пыли (обрушение здания, шаг монстра) */
  dust(x, y, z, size, n = 6, spread = 1) {
    const S = this.smoke;
    for (let i = 0; i < n; i++) {
      const th = Math.random() * 6.283;
      const sp = rnd(2, 9) * spread;
      S.spawn(
        x + rnd(-1, 1) * size * 0.5, y + rnd(0, 3), z + rnd(-1, 1) * size * 0.5,
        Math.cos(th) * sp, rnd(1, 6), Math.sin(th) * sp,
        rnd(3, 6), size * rnd(0.4, 0.8), size * rnd(1.6, 2.6), C.dust0, C.dust1, 0.6, 0.9, -0.5
      );
    }
  }

  smokePuff(x, y, z, size, dark = true) {
    this.smoke.spawn(
      x, y, z, rnd(-1, 1), rnd(2, 5), rnd(-1, 1),
      rnd(1.2, 2.4), size, size * 3, dark ? C.smoke0 : C.dust0, dark ? C.smoke1 : C.dust1, 0.5, 0.5, -0.5
    );
  }

  spark(x, y, z, n = 6, speed = 40) {
    for (let i = 0; i < n; i++) {
      const th = Math.random() * 6.283;
      const ph = Math.acos(rnd(-0.3, 1));
      const sp = rnd(speed * 0.4, speed);
      this.add.spawn(
        x, y, z,
        Math.sin(ph) * Math.cos(th) * sp, Math.cos(ph) * sp, Math.sin(ph) * Math.sin(th) * sp,
        rnd(0.3, 0.8), 1.4, 0.3, C.spark0, C.spark1, 1, 0.3, 50
      );
    }
  }

  trailSmoke(x, y, z) {
    this.smoke.spawn(x, y, z, rnd(-1, 1), rnd(-1, 1), rnd(-1, 1), 1.8, 1.6, 6, [0.7, 0.7, 0.7], [0.25, 0.25, 0.25], 0.5, 0.5, 0);
    this.add.spawn(x, y, z, 0, 0, 0, 0.18, 2.4, 0.6, C.fire0, C.fire1, 0.9, 0, 0);
  }

  blueBurst(x, y, z, n, speed) {
    for (let i = 0; i < n; i++) {
      const th = Math.random() * 6.283;
      const ph = Math.acos(rnd(-0.2, 1));
      const sp = rnd(speed * 0.3, speed);
      this.add.spawn(
        x, y, z,
        Math.sin(ph) * Math.cos(th) * sp, Math.cos(ph) * sp, Math.sin(ph) * Math.sin(th) * sp,
        rnd(0.5, 1.2), rnd(5, 12), 1, C.blue0, C.blue1, 1, 1.2, 10
      );
    }
  }

  /** Постоянный очаг пожара: горит и дымит до 'life' секунд */
  addFire(x, y, z, size, life) {
    if (this.fires.length >= this.maxFires) this.fires.shift();
    this.fires.push({ x, y, z, size, t: 0, life, accF: 0, accS: 0 });
  }

  update(dt) {
    const A = this.add;
    const S = this.smoke;
    for (let k = this.fires.length - 1; k >= 0; k--) {
      const f = this.fires[k];
      f.t += dt;
      if (f.t >= f.life) {
        this.fires.splice(k, 1);
        continue;
      }
      const fade = f.life - f.t < 10 ? (f.life - f.t) / 10 : 1;
      f.accF += dt * 9 * f.size * fade;
      f.accS += dt * 3.5 * f.size;
      while (f.accF >= 1) {
        f.accF -= 1;
        A.spawn(
          f.x + rnd(-1, 1) * f.size * 2.5, f.y, f.z + rnd(-1, 1) * f.size * 2.5,
          rnd(-1, 1), rnd(6, 13), rnd(-1, 1),
          rnd(0.6, 1.1), f.size * rnd(3, 5), f.size * 0.6, C.fire0, C.fire1, 0.9, 0.5, -3
        );
      }
      while (f.accS >= 1) {
        f.accS -= 1;
        S.spawn(
          f.x + rnd(-1, 1) * f.size, f.y + f.size * 4, f.z + rnd(-1, 1) * f.size,
          rnd(1, 4), rnd(9, 15), rnd(0, 3),
          rnd(5, 9), f.size * rnd(3, 5), f.size * rnd(16, 26), C.smoke0, C.smoke1, 0.5 * fade + 0.1, 0.2, -0.6
        );
      }
    }
    A.update(dt);
    S.update(dt);
    this.debris.update(dt);
    this.rings.update(dt);
  }
}
