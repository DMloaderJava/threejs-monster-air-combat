// ============================================================================
//  models.js — процедурные 3D-модели (никаких внешних файлов):
//  истребитель типа Су-57, тяжёлый бомбардировщик и гигантский ящер.
//  Системы координат: самолёт смотрит в -Z, монстр — в +Z.
// ============================================================================
import * as THREE from 'three';

const SPH = new THREE.SphereGeometry(1, 22, 16);
const CONE8 = new THREE.ConeGeometry(1, 1, 8);
const CONE4 = new THREE.ConeGeometry(1, 1, 4);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 16);

function ell(rx, ry, rz, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(SPH, mat);
  m.scale.set(rx, ry, rz);
  m.position.set(x, y, z);
  return m;
}

/** Плоская крыловая пластина из контура (x — вбок, y — вперёд) */
function wingGeo(pts, thick) {
  const s = new THREE.Shape();
  s.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) s.lineTo(pts[i][0], pts[i][1]);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.translate(0, -thick / 2, 0);
  return g;
}
const mirror = (pts) => pts.map(([x, y]) => [-x, y]).reverse();

function glowMat(color, opacity = 0.85) {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
}

// ===========================================================================
//  ИСТРЕБИТЕЛЬ (стиль Су-57)
// ===========================================================================
export function createFighter() {
  const g = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ color: 0x7c8794, roughness: 0.45, metalness: 0.55 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2c3138, roughness: 0.5, metalness: 0.6 });
  const glass = new THREE.MeshStandardMaterial({
    color: 0x0d1b2a, roughness: 0.08, metalness: 0.9, emissive: 0x0a2236, emissiveIntensity: 0.8,
  });

  // фюзеляж + нос
  g.add(ell(1.7, 1.15, 8.6, body, 0, 0, 0.5));
  const nose = new THREE.Mesh(CONE8, body);
  nose.scale.set(1.15, 6.2, 1.15);
  nose.rotation.x = -Math.PI / 2;
  nose.position.set(0, 0, -11.3);
  nose.scale.set(1.1, 6.5, 1.0);
  g.add(nose);
  // фонарь кабины
  g.add(ell(0.78, 0.6, 2.5, glass, 0, 0.95, -4.4));
  // воздухозаборники
  for (const s of [-1, 1]) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.25, 1.1, 6), dark);
    box.position.set(s * 1.9, -0.35, -2);
    g.add(box);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.95, 0.4), new THREE.MeshBasicMaterial({ color: 0x050607 }));
    lip.position.set(s * 1.9, -0.35, -5.1);
    g.add(lip);
  }
  // крылья
  const wingR = [[1.3, 3.2], [9.2, -2.8], [9.2, -4.6], [1.3, -6.8]];
  const wR = new THREE.Mesh(wingGeo(wingR, 0.26), body);
  wR.position.set(0, -0.15, 1.2);
  g.add(wR);
  const wL = new THREE.Mesh(wingGeo(mirror(wingR), 0.26), body);
  wL.position.set(0, -0.15, 1.2);
  g.add(wL);
  // передние наплывы (LERX)
  const lerx = [[1.1, 2.5], [3.2, -2], [1.1, -4]];
  for (const s of [1, -1]) {
    const l = new THREE.Mesh(wingGeo(s > 0 ? lerx : mirror(lerx), 0.18), body);
    l.position.set(0, 0.05, -4.8);
    g.add(l);
  }
  // стабилизаторы
  const stab = [[0.9, 1.8], [4.6, -1.7], [4.6, -3.0], [0.9, -3.3]];
  const sR = new THREE.Mesh(wingGeo(stab, 0.2), dark);
  sR.position.set(0, -0.1, 8);
  g.add(sR);
  const sL = new THREE.Mesh(wingGeo(mirror(stab), 0.2), dark);
  sL.position.set(0, -0.1, 8);
  g.add(sL);
  // двойное вертикальное оперение
  for (const s of [-1, 1]) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.16, 3.6, 2.8), body);
    fin.position.set(s * 1.55, 2.0, 7.3);
    fin.rotation.z = -s * 0.32;
    fin.rotation.x = 0.18;
    g.add(fin);
  }
  // сопла и форсаж
  const flames = [];
  for (const s of [-1, 1]) {
    const noz = new THREE.Mesh(CYL, dark);
    noz.scale.set(0.82, 3.4, 0.82);
    noz.rotation.x = Math.PI / 2;
    noz.position.set(s * 0.95, 0, 9.4);
    g.add(noz);
    const fl = new THREE.Mesh(CONE8, glowMat(0xff7a1a, 0.7));
    fl.rotation.x = Math.PI / 2;
    fl.scale.set(0.7, 5, 0.7);
    fl.position.set(s * 0.95, 0, 13.2);
    const core = new THREE.Mesh(CONE8, glowMat(0xbfe6ff, 0.9));
    core.rotation.x = Math.PI / 2;
    core.scale.set(0.38, 3, 0.38);
    core.position.set(s * 0.95, 0, 11.7);
    g.add(fl, core);
    flames.push(fl, core);
  }
  // бортовые огни
  const navR = new THREE.Mesh(SPH, new THREE.MeshBasicMaterial({ color: 0xff2020 }));
  navR.scale.setScalar(0.22);
  navR.position.set(-9.2, -0.1, -2.8);
  const navG = new THREE.Mesh(SPH, new THREE.MeshBasicMaterial({ color: 0x20ff40 }));
  navG.scale.setScalar(0.22);
  navG.position.set(9.2, -0.1, -2.8);
  g.add(navR, navG);
  // красная звезда на киле (декор)
  for (const s of [-1, 1]) {
    const st = new THREE.Mesh(new THREE.CircleGeometry(0.5, 5), new THREE.MeshBasicMaterial({ color: 0xc01818 }));
    st.position.set(s * 1.73, 2.2, 7.3);
    st.rotation.y = s * Math.PI / 2;
    g.add(st);
  }

  g.userData = {
    flames,
    muzzles: [new THREE.Vector3(-3.4, -0.3, -5), new THREE.Vector3(3.4, -0.3, -5)],
    pylons: [new THREE.Vector3(-4.5, -0.9, 0), new THREE.Vector3(4.5, -0.9, 0)],
    radius: 9,
    camBack: 32,
    camUp: 12,
  };
  return g;
}

// ===========================================================================
//  ТЯЖЁЛЫЙ БОМБАРДИРОВЩИК
// ===========================================================================
export function createBomber() {
  const g = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ color: 0x59604f, roughness: 0.6, metalness: 0.4 });
  const belly = new THREE.MeshStandardMaterial({ color: 0x8a9086, roughness: 0.6, metalness: 0.3 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x25282a, roughness: 0.6, metalness: 0.6 });
  const glass = new THREE.MeshStandardMaterial({
    color: 0x0d1b2a, roughness: 0.1, metalness: 0.9, emissive: 0x0a2236, emissiveIntensity: 0.8,
  });

  // фюзеляж
  const fus = new THREE.Mesh(CYL, body);
  fus.scale.set(3.0, 38, 3.0);
  fus.rotation.x = Math.PI / 2;
  g.add(fus);
  g.add(ell(3.0, 3.0, 6, body, 0, 0, -19));
  g.add(ell(2.5, 1.5, 4, glass, 0, 1.6, -16.5));
  const tail = new THREE.Mesh(CONE8, body);
  tail.scale.set(3.0, 14, 3.0);
  tail.rotation.x = -Math.PI / 2;
  tail.rotation.z = 0;
  tail.rotation.x = Math.PI / 2;
  tail.position.set(0, 0.3, 26);
  g.add(tail);
  // брюхо (светлое) и бомбоотсек
  const bay = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.3, 12), dark);
  bay.position.set(0, -2.9, 2);
  g.add(bay);
  const bel = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.0, 22), belly);
  bel.position.set(0, -2.2, 0);
  g.add(bel);

  // крылья
  const wing = [[2.8, 6.5], [30, -6.5], [30, -10.5], [2.8, -10]];
  const wR = new THREE.Mesh(wingGeo(wing, 0.9), body);
  wR.position.set(0, 0.2, 0.5);
  g.add(wR);
  const wL = new THREE.Mesh(wingGeo(mirror(wing), 0.9), body);
  wL.position.set(0, 0.2, 0.5);
  g.add(wL);
  // оперение
  const stab = [[2, 3.5], [15, -4], [15, -7.5], [2, -7]];
  const sR = new THREE.Mesh(wingGeo(stab, 0.5), body);
  sR.position.set(0, 0.6, 23);
  g.add(sR);
  const sL = new THREE.Mesh(wingGeo(mirror(stab), 0.5), body);
  sL.position.set(0, 0.6, 23);
  g.add(sL);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.8, 12, 8), body);
  fin.position.set(0, 7, 23.5);
  fin.rotation.x = 0.35;
  g.add(fin);

  // 4 двигателя
  const flames = [];
  for (const x of [-18, -9.5, 9.5, 18]) {
    const nac = new THREE.Mesh(CYL, dark);
    nac.scale.set(1.5, 9, 1.5);
    nac.rotation.x = Math.PI / 2;
    nac.position.set(x, -2.1, -2.5 + Math.abs(x) * 0.12);
    g.add(nac);
    const intake = new THREE.Mesh(CYL, new THREE.MeshBasicMaterial({ color: 0x050505 }));
    intake.scale.set(1.2, 0.3, 1.2);
    intake.rotation.x = Math.PI / 2;
    intake.position.set(x, -2.1, -7.1 + Math.abs(x) * 0.12);
    g.add(intake);
    const fl = new THREE.Mesh(CONE8, glowMat(0xff8a2a, 0.65));
    fl.rotation.x = Math.PI / 2;
    fl.scale.set(1.0, 6, 1.0);
    fl.position.set(x, -2.1, 2 + 3 + Math.abs(x) * 0.12);
    g.add(fl);
    flames.push(fl);
  }

  // оборонительная турель (сверху)
  const turretYaw = new THREE.Group();
  turretYaw.position.set(0, 3.4, 10);
  const base = ell(1.5, 0.9, 1.5, dark);
  turretYaw.add(base);
  const turretPitch = new THREE.Group();
  turretPitch.position.set(0, 0.6, 0);
  turretYaw.add(turretPitch);
  turretPitch.add(ell(1.0, 0.8, 1.2, body));
  for (const s of [-0.45, 0.45]) {
    const bar = new THREE.Mesh(CYL, dark);
    bar.scale.set(0.16, 3.4, 0.16);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(s, 0, -2.3);
    turretPitch.add(bar);
  }
  g.add(turretYaw);

  // бортовые огни
  const navR = new THREE.Mesh(SPH, new THREE.MeshBasicMaterial({ color: 0xff2020 }));
  navR.scale.setScalar(0.4);
  navR.position.set(-30, 0.2, -9);
  const navG = navR.clone();
  navG.material = new THREE.MeshBasicMaterial({ color: 0x20ff40 });
  navG.position.set(30, 0.2, -9);
  g.add(navR, navG);

  g.userData = {
    flames,
    turret: { yaw: turretYaw, pitch: turretPitch },
    turretPos: new THREE.Vector3(0, 4.4, 10),
    bombBay: new THREE.Vector3(0, -3.5, 2),
    radius: 17,
    camBack: 62,
    camUp: 16,
  };
  return g;
}

// ===========================================================================
//  ГОДЗИЛЛА
// ===========================================================================
function scaleTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#808080';
  x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1400; i++) {
    const px = Math.random() * 256;
    const py = Math.random() * 256;
    const r = 3 + Math.random() * 6;
    const gr = x.createRadialGradient(px, py, 0, px, py, r);
    gr.addColorStop(0, '#d8d8d8');
    gr.addColorStop(1, '#303030');
    x.fillStyle = gr;
    x.beginPath();
    x.ellipse(px, py, r, r * 0.7, Math.random() * 3, 0, 6.28);
    x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  return t;
}

/** Локальные сферы попаданий монстра (для пуль/ракет/бомб/столкновений) */
export const MONSTER_HIT = [
  { x: 0, y: 124, z: 30, r: 18, mul: 1.6 }, // голова
  { x: 0, y: 106, z: 14, r: 15, mul: 1.2 }, // шея
  { x: 0, y: 88, z: 5, r: 32, mul: 1.0 }, // торс
  { x: 0, y: 62, z: -4, r: 27, mul: 1.0 }, // таз
  { x: -17, y: 30, z: 0, r: 20, mul: 0.7 }, // нога
  { x: 17, y: 30, z: 0, r: 20, mul: 0.7 },
  { x: 0, y: 54, z: -38, r: 15, mul: 0.7 }, // хвост
];
export const MONSTER_MOUTH = new THREE.Vector3(0, 118, 58);

export function createMonster() {
  const root = new THREE.Group();
  const tilt = new THREE.Group();
  const body = new THREE.Group();
  root.add(tilt);
  tilt.add(body);

  const bump = scaleTexture();
  const skin = new THREE.MeshStandardMaterial({
    color: 0x3a4a40, roughness: 0.82, metalness: 0.05, bumpMap: bump, bumpScale: 3, emissive: 0x000000,
  });
  const belly = new THREE.MeshStandardMaterial({
    color: 0x8a8264, roughness: 0.85, metalness: 0.02, bumpMap: bump, bumpScale: 2, emissive: 0x000000,
  });
  const spineMat = new THREE.MeshStandardMaterial({
    color: 0x10151f, roughness: 0.4, metalness: 0.3, emissive: 0x2a8cff, emissiveIntensity: 0.7,
  });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffb020, fog: false });
  const toothMat = new THREE.MeshStandardMaterial({ color: 0xe6e0c8, roughness: 0.5 });
  const mouthMat = new THREE.MeshBasicMaterial({
    color: 0x9fdcff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
  });

  // --- таз, торс, шея
  body.add(ell(25, 23, 25, skin, 0, 62, -4));
  const torso = ell(27, 37, 27, skin, 0, 88, 2);
  torso.rotation.x = 0.32;
  body.add(torso);
  const chest = ell(19, 29, 12, belly, 0, 85, 20);
  chest.rotation.x = 0.32;
  body.add(chest);
  const neck = ell(14, 23, 14, skin, 0, 111, 16);
  neck.rotation.x = 0.6;
  body.add(neck);

  // --- голова
  const head = new THREE.Group();
  head.position.set(0, 124, 28);
  head.rotation.x = 0.08;
  body.add(head);
  head.add(ell(13, 11, 17, skin, 0, 0, 4));
  head.add(ell(9.5, 6.5, 13, skin, 0, -2.5, 19));
  for (const s of [-1, 1]) {
    head.add(ell(3.4, 2.4, 4, skin, s * 7, 6, 12)); // надбровные дуги
    head.add(ell(1.7, 1.7, 1.7, eyeMat, s * 7.6, 4, 14.2));
    // зубы верхней челюсти
    for (let i = 0; i < 6; i++) {
      const t = new THREE.Mesh(CONE4, toothMat);
      t.scale.set(0.9, 3.2, 0.9);
      t.rotation.x = Math.PI;
      t.position.set(s * (6.5 - i * 0.2), -7.2, 12 + i * 3.1);
      head.add(t);
    }
  }
  const jaw = new THREE.Group();
  jaw.position.set(0, -5, 6);
  head.add(jaw);
  jaw.add(ell(8, 3.4, 13, skin, 0, -1.5, 11));
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const t = new THREE.Mesh(CONE4, toothMat);
      t.scale.set(0.8, 2.8, 0.8);
      t.position.set(s * 5.6, 2.2, 6 + i * 3);
      jaw.add(t);
    }
  }
  // светящееся свечение в пасти (заряд луча)
  const mouthGlow = new THREE.Mesh(SPH, mouthMat);
  mouthGlow.position.set(0, -3, 28);
  head.add(mouthGlow);

  // --- руки
  const arms = [];
  for (const s of [-1, 1]) {
    const sh = new THREE.Group();
    sh.position.set(s * 26, 98, 14);
    sh.rotation.z = s * 0.25;
    body.add(sh);
    sh.add(ell(6, 10, 6, skin, 0, -8, 0));
    const el = new THREE.Group();
    el.position.set(0, -16, 0);
    el.rotation.x = -0.9;
    sh.add(el);
    el.add(ell(4.6, 9, 4.6, skin, 0, -7, 0));
    for (let c = -1; c <= 1; c++) {
      const cl = new THREE.Mesh(CONE4, toothMat);
      cl.scale.set(0.8, 4.4, 0.8);
      cl.position.set(c * 2.4, -17, 1);
      cl.rotation.x = Math.PI;
      el.add(cl);
    }
    arms.push(sh);
  }

  // --- ноги
  const legs = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(s * 17, 60, -2);
    body.add(hip);
    hip.add(ell(12.5, 18, 13.5, skin, 0, -14, 0));
    const knee = new THREE.Group();
    knee.position.set(0, -28, 0);
    hip.add(knee);
    knee.add(ell(9, 15, 10, skin, 0, -12, 2));
    const ankle = new THREE.Group();
    ankle.position.set(0, -24, 1);
    knee.add(ankle);
    ankle.add(ell(9.5, 4.6, 15, skin, 0, -4, 8));
    for (let c = -1; c <= 1; c++) {
      const cl = new THREE.Mesh(CONE4, toothMat);
      cl.scale.set(1.6, 6, 1.6);
      cl.rotation.x = Math.PI / 2;
      cl.position.set(c * 4.5, -4, 24);
      ankle.add(cl);
    }
    legs.push({ hip, knee });
  }

  // --- хвост (цепочка сегментов)
  const tailSegs = [];
  let parent = body;
  const tailLen = 15;
  for (let i = 0; i < 7; i++) {
    const seg = new THREE.Group();
    seg.position.set(0, i === 0 ? 55 : 0, i === 0 ? -20 : -tailLen);
    parent.add(seg);
    const r = Math.max(2.2, 15 - i * 2.1);
    const m = ell(r, r * 0.95, tailLen * 0.85, skin, 0, 0, -tailLen * 0.45);
    seg.add(m);
    // пластина на хвосте
    const sp = new THREE.Mesh(CONE4, spineMat);
    sp.scale.set(2.2, Math.max(4, 16 - i * 2), 5);
    sp.position.set(0, r * 0.85, -tailLen * 0.4);
    sp.rotation.x = -0.35;
    seg.add(sp);
    tailSegs.push(seg);
    parent = seg;
  }
  tailSegs[0].rotation.x = -0.1;

  // --- спинные пластины (светящиеся шипы)
  const anchors = [
    [0, 120, 8, 13], [0, 116, -3, 17], [0, 107, -14, 21], [0, 96, -23, 24], [0, 83, -29, 21], [0, 70, -32, 17],
  ];
  for (const [x, y, z, h] of anchors) {
    const mk = (dx, hh, rz, ty) => {
      const sp = new THREE.Mesh(CONE4, spineMat);
      sp.scale.set(2.6, hh, hh * 0.38);
      sp.position.set(x + dx, y + (ty || 0), z);
      sp.rotation.x = -0.55;
      sp.rotation.z = rz;
      body.add(sp);
    };
    mk(0, h, 0, h * 0.35);
    mk(-8, h * 0.62, 0.35, h * 0.1);
    mk(8, h * 0.62, -0.35, h * 0.1);
  }

  // тени/свечение: общий список для вспышки попаданий
  const skins = [skin, belly];

  const api = {
    root, tilt, body,
    spineMat, mouthGlow, jaw, head, legs, arms, tailSegs,
    skins,
    blue: new THREE.Color(0x2a8cff),
    hot: new THREE.Color(0xcff4ff),
    tmpC: new THREE.Color(),
    /**
     * Анимация: s = {phase, walk, t, jaw, glow, flash, roar}
     */
    update(s) {
      const w = s.walk;
      legs.forEach((leg, i) => {
        const p = s.phase + (i ? Math.PI : 0);
        leg.hip.rotation.x = -Math.sin(p) * 0.5 * w;
        leg.knee.rotation.x = 0.05 + (0.15 + 0.95 * Math.max(0, Math.cos(p))) * w;
      });
      body.position.y = Math.cos(s.phase * 2) * 1.8 * w + Math.sin(s.t * 1.3) * 0.5;
      body.rotation.z = Math.sin(s.phase) * 0.035 * w;
      body.rotation.x = -0.14 * s.roar + 0.03 * Math.sin(s.t * 1.3);
      head.rotation.x = 0.08 - 0.4 * s.roar;
      jaw.rotation.x = s.jaw * 0.75;
      arms.forEach((a, i) => {
        const p = s.phase + (i ? 0 : Math.PI);
        a.rotation.x = Math.sin(p) * 0.35 * w - 0.7 * s.roar;
      });
      tailSegs.forEach((seg, i) => {
        seg.rotation.y = Math.sin(s.t * 1.4 - i * 0.7) * (0.07 + 0.05 * w) + Math.sin(s.phase) * 0.05 * w;
      });
      // свечение шипов
      const gl = s.glow;
      spineMat.emissiveIntensity = 0.7 + gl * 5 + 0.25 * Math.sin(s.t * 4);
      spineMat.emissive.copy(api.blue).lerp(api.hot, gl);
      mouthMat.opacity = Math.min(0.9, gl * 1.0);
      const gs = 1 + gl * 7 + (s.roar > 0.5 ? 0 : 0);
      mouthGlow.scale.setScalar(gs);
      mouthGlow.visible = gl > 0.02;
      // вспышка при попадании
      const f = s.flash;
      for (const m of skins) m.emissive.setRGB(f * 0.9, f * 0.12, f * 0.04);
    },
  };
  return api;
}
