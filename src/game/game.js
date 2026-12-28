// ============================================================================
//  game.js — ядро игры «Небесный щит».
//  Сцена, управление, самолёт, оружие, ИИ Годзиллы, HUD, рация, финалы.
// ============================================================================
import * as THREE from 'three';
import { AudioEngine } from './audio.js';
import { Radio } from './radio.js';
import { FX } from './fx.js';
import { City, HALF } from './city.js';
import { createFighter, createBomber, createMonster, MONSTER_HIT, MONSTER_MOUTH } from './models.js';
import { buildUI } from './ui.js';

// ---------------------------------------------------------------- константы
const FOG_DENSITY = 0.00072;
const FOG_COLOR = new THREE.Color(0x7a4052);
const SUN_DIR = new THREE.Vector3(-0.55, 0.2, -0.8).normalize();
const SUN_COLOR = new THREE.Color(1.0, 0.45, 0.2);
const AMBIENT = new THREE.Color(0.42, 0.32, 0.5);

const LOSE_CITY_PCT = 45; // город считается потерянным при таком проценте разрушений
const BOUND = 1350; // граница зоны операции
const MONSTER_HP = 8000;
const CMD = 'КОМАНДОВАНИЕ «ЦИТАДЕЛЬ»';
const WING = 'ВЕДОМЫЙ «СОКОЛ-2»';

const SPECS = {
  fighter: {
    name: 'Су-57', base: 105, boostMul: 1.75, yawRate: 1.4, pitchRate: 1.15, rollMax: 1.2,
    hp: 120, heavy: false, bodyR: 8, fov: 62,
  },
  bomber: {
    name: 'Бомбардировщик «Гром»', base: 62, boostMul: 1.45, yawRate: 0.55, pitchRate: 0.5, rollMax: 0.5,
    hp: 330, heavy: true, bodyR: 16, fov: 66,
  },
};

const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const angDiff = (a, b) => {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
};

export class Game {
  constructor(container) {
    this.root = container;
    this.ui = buildUI(container);
    this.ids = this.ui.ids;
    this.audio = new AudioEngine();
    this.radio = new Radio(this.ids.radio, this.audio);

    this.mode = 'menu'; // menu | play | ended
    this.paused = false;
    this.selected = 'fighter';
    this.time = 0;
    this.shake = 0;
    this.keys = {};
    this.mouse = { x: 0, y: 0, active: false };
    this.mouseSteer = true;
    this.invertY = false;
    this.fire1 = false;
    this.fire2 = false;
    this._hc = {};
    this.v1 = new THREE.Vector3();
    this.v2 = new THREE.Vector3();
    this.v3 = new THREE.Vector3();
    this.q1 = new THREE.Quaternion();
    this.dummy = new THREE.Object3D();
    this.dustBudget = 0;
    this.rumbleCd = 0;

    this._initThree();
    this._initWorld();
    this._initInput();
    this._resetState('fighter', true);
    this._showMenu();

    this.clock = new THREE.Clock();
    this._loop = this._loop.bind(this);
    this.raf = requestAnimationFrame(this._loop);
  }

  // ===========================================================================
  //  ИНИЦИАЛИЗАЦИЯ
  // ===========================================================================
  _initThree() {
    const canvas = this.ui.canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(FOG_COLOR, FOG_DENSITY);
    this.camera = new THREE.PerspectiveCamera(62, 1, 1, 7000);
    this.camera.position.set(0, 200, 400);

    // свет заката
    const hemi = new THREE.HemisphereLight(0xc98aa8, 0x2a2030, 1.15);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xff9a5a, 2.6);
    sun.position.copy(SUN_DIR).multiplyScalar(500);
    this.scene.add(sun);
    const rim = new THREE.DirectionalLight(0x5a78ff, 0.9);
    rim.position.set(0.6, 0.4, 0.8).multiplyScalar(500);
    this.scene.add(rim);
    this.flash = new THREE.PointLight(0xffa050, 0, 380, 0);
    this.scene.add(this.flash);

    // небо
    const skyMat = new THREE.ShaderMaterial({
      uniforms: { uSun: { value: SUN_DIR }, uFog: { value: FOG_COLOR } },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 uSun; uniform vec3 uFog; varying vec3 vDir;
        float hash(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719))) * 43758.5453); }
        void main(){
          float h = vDir.y;
          vec3 hor = uFog * 1.5;
          vec3 glow = vec3(0.85, 0.28, 0.12);
          vec3 mid = vec3(0.16, 0.05, 0.16);
          vec3 top = vec3(0.004, 0.006, 0.03);
          vec3 col = mix(hor, glow, smoothstep(0.0, 0.05, h));
          col = mix(col, mid, smoothstep(0.03, 0.35, h));
          col = mix(col, top, smoothstep(0.25, 0.9, h));
          col = mix(uFog, col, smoothstep(-0.12, 0.0, h));
          float s = max(dot(normalize(vDir), normalize(uSun)), 0.0);
          col += vec3(1.0, 0.55, 0.2) * (pow(s, 900.0) * 4.0 + pow(s, 14.0) * 0.55 + pow(s, 3.0) * 0.12);
          vec3 sp = floor(vDir * 260.0);
          float st = step(0.9965, hash(sp)) * smoothstep(0.25, 0.7, h);
          col += vec3(st) * 0.9;
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(5000, 32, 20), skyMat);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);

    this._onResize = () => this._resize();
    window.addEventListener('resize', this._onResize);
    this._resize();
  }

  _resize() {
    const w = this.root.clientWidth || window.innerWidth;
    const h = this.root.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.fx) this.fx.setScale(this.renderer.domElement.height, this.camera.fov);
  }

  _initWorld() {
    const env = {
      fogColor: FOG_COLOR, fogDensity: FOG_DENSITY, sunDir: SUN_DIR, sunColor: SUN_COLOR, ambient: AMBIENT,
    };
    this.city = new City(this.scene, env);
    this.fx = new FX(this.scene, FOG_COLOR, FOG_DENSITY);
    this.fx.setScale(this.renderer.domElement.height, this.camera.fov);

    // обратные вызовы разрушений
    this.city.onCollapse = (b, byMonster) => this._onCollapse(b, byMonster);
    this.city.onDust = (b, dt, u) => this._onDust(b, dt, u);
    this.city.onRuin = (b) => this._onRuin(b);

    // самолёты
    this.models = { fighter: createFighter(), bomber: createBomber() };
    for (const k of Object.keys(this.models)) {
      this.models[k].visible = false;
      this.scene.add(this.models[k]);
    }

    // монстр
    this.monModel = createMonster();
    this.scene.add(this.monModel.root);

    // луч монстра
    const beamCoreMat = new THREE.MeshBasicMaterial({
      color: 0xe8fbff, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    });
    const beamGlowMat = new THREE.MeshBasicMaterial({
      color: 0x2a8cff, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    });
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 16, 1, true);
    this.beamCore = new THREE.Mesh(cyl, beamCoreMat);
    this.beamGlow = new THREE.Mesh(cyl, beamGlowMat);
    this.beamCore.frustumCulled = this.beamGlow.frustumCulled = false;
    this.beamCore.visible = this.beamGlow.visible = false;
    this.scene.add(this.beamCore, this.beamGlow);

    // прожекторы
    this.searchlights = [];
    const coneGeo = new THREE.CylinderGeometry(24, 1.6, 1500, 14, 1, true);
    coneGeo.translate(0, 750, 0);
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0xb8d8ff, transparent: true, opacity: 0.055, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide, fog: false,
    });
    for (let i = 0; i < 9; i++) {
      const g = new THREE.Group();
      const a = (i / 9) * Math.PI * 2 + 0.4;
      const r = 280 + (i % 3) * 230;
      g.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
      g.add(new THREE.Mesh(coneGeo, coneMat));
      g.userData = { ph: Math.random() * 6, sp: rnd(0.12, 0.3) * (i % 2 ? 1 : -1), tilt: rnd(0.25, 0.5) };
      this.scene.add(g);
      this.searchlights.push(g);
    }

    this._initBullets();
    this.missiles = [];
    this.bombs = [];
    this.missileGeo = this._makeMissileGeo();
    this.bombMesh = this._makeBombMesh();
    this.spheres = MONSTER_HIT.map((s) => ({ x: 0, y: 0, z: 0, r: s.r, mul: s.mul }));
    this.mouthW = new THREE.Vector3();
    this.beamSnd = null;
    this.roarWave = null;
  }

  _initBullets() {
    const N = 240;
    const geo = new THREE.BoxGeometry(0.4, 0.4, 8);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
    this.bMesh = new THREE.InstancedMesh(geo, mat, N);
    this.bMesh.frustumCulled = false;
    this.bMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const d = new THREE.Object3D();
    d.scale.set(0, 0, 0);
    d.updateMatrix();
    const c = new THREE.Color(1, 0.8, 0.3);
    this.bullets = [];
    for (let i = 0; i < N; i++) {
      this.bMesh.setMatrixAt(i, d.matrix);
      this.bMesh.setColorAt(i, c);
      this.bullets.push({ alive: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, dmg: 0 });
    }
    this.bHead = 0;
    this.scene.add(this.bMesh);
  }

  _makeMissileGeo() {
    const g = new THREE.Group();
    const body = new THREE.MeshStandardMaterial({ color: 0xd8dde4, roughness: 0.4, metalness: 0.6 });
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 4, 10), body);
    cyl.rotation.x = Math.PI / 2;
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.4, 1.4, 10), new THREE.MeshStandardMaterial({ color: 0xcc2a1a }));
    nose.rotation.x = Math.PI / 2;
    nose.position.z = 2.7;
    const fin = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.08, 0.9), body);
    fin.position.z = -1.5;
    const fin2 = fin.clone();
    fin2.rotation.z = Math.PI / 2;
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.5, 4, 8),
      new THREE.MeshBasicMaterial({ color: 0xffb040, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })
    );
    flame.rotation.x = -Math.PI / 2;
    flame.position.z = -4;
    g.add(cyl, nose, fin, fin2, flame);
    return g;
  }

  _makeBombMesh() {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0x3b4036, roughness: 0.5, metalness: 0.5 });
    const b = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), mat);
    b.scale.set(1.4, 1.4, 3.4);
    const fins = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.12, 1.4), mat);
    fins.position.z = -3;
    const fins2 = fins.clone();
    fins2.rotation.z = Math.PI / 2;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.42, 0.5, 12), new THREE.MeshStandardMaterial({ color: 0xd9b43a }));
    band.rotation.x = Math.PI / 2;
    band.position.z = 1;
    g.add(b, fins, fins2, band);
    return g;
  }

  // ===========================================================================
  //  ВВОД
  // ===========================================================================
  _initInput() {
    const root = this.root;
    this._kd = (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys[e.code] = true;
      if (e.code === 'Space') this.fire1 = true;
      if (e.code === 'KeyE') this.fire2 = true;
      if (e.code === 'KeyP' || e.code === 'Escape') this._togglePause();
      if (e.code === 'KeyM') {
        this.mouseSteer = !this.mouseSteer;
        this._toast(this.mouseSteer ? 'Управление мышью: ВКЛ' : 'Управление мышью: ВЫКЛ');
      }
      if (e.code === 'KeyI') {
        this.invertY = !this.invertY;
        this._toast(this.invertY ? 'Инверсия тангажа: ВКЛ' : 'Инверсия тангажа: ВЫКЛ');
      }
      if (e.code === 'KeyU') {
        this.audio.setMuted(!this.audio.muted);
        this._toast(this.audio.muted ? 'Звук: ВЫКЛ' : 'Звук: ВКЛ');
      }
      if (e.code === 'KeyV') {
        this.radio.voiceOn = !this.radio.voiceOn;
        if (!this.radio.voiceOn && 'speechSynthesis' in window) window.speechSynthesis.cancel();
        this._toast(this.radio.voiceOn ? 'Голос рации: ВКЛ' : 'Голос рации: ВЫКЛ');
      }
      if (this.mode === 'menu' && (e.code === 'Enter')) this.startGame(this.selected);
    };
    this._ku = (e) => {
      this.keys[e.code] = false;
      if (e.code === 'Space') this.fire1 = false;
      if (e.code === 'KeyE') this.fire2 = false;
    };
    this._mm = (e) => {
      this.mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
      this.mouse.y = (e.clientY / window.innerHeight) * 2 - 1;
      this.mouse.px = e.clientX;
      this.mouse.py = e.clientY;
      this.mouse.active = true;
    };
    this._md = (e) => {
      if (this.mode !== 'play' || this.paused) return;
      if (e.target.closest && e.target.closest('button')) return;
      if (e.button === 0) this.fire1 = true;
      if (e.button === 2) this.fire2 = true;
    };
    this._mu = (e) => {
      if (e.button === 0) this.fire1 = !!this.keys.Space;
      if (e.button === 2) this.fire2 = !!this.keys.KeyE;
    };
    this._cm = (e) => e.preventDefault();
    this._blur = () => {
      this.keys = {};
      this.fire1 = this.fire2 = false;
      if (this.mode === 'play' && !this.paused) this._togglePause();
    };
    window.addEventListener('keydown', this._kd);
    window.addEventListener('keyup', this._ku);
    window.addEventListener('mousemove', this._mm);
    window.addEventListener('mousedown', this._md);
    window.addEventListener('mouseup', this._mu);
    window.addEventListener('blur', this._blur);
    root.addEventListener('contextmenu', this._cm);

    // клики по меню
    this._click = (e) => {
      const card = e.target.closest && e.target.closest('.card');
      if (card) {
        this.selected = card.dataset.plane;
        this.ui.cards.forEach((c) => c.classList.toggle('sel', c === card));
        this.audio.init();
        this.audio.click();
        return;
      }
      const btn = e.target.closest && e.target.closest('[data-act]');
      if (!btn) return;
      const act = btn.dataset.act;
      this.audio.init();
      if (act === 'start') this.startGame(this.selected);
      if (act === 'restart') this.startGame(this.player.type);
      if (act === 'menu') {
        this.radio.reset();
        this._resetState(this.selected, true);
        this._showMenu();
      }
      if (act === 'resume') this._togglePause();
    };
    root.addEventListener('click', this._click);
  }

  _toast(text) {
    const w = this.ids.warn;
    if (!w || this.mode === 'menu') return;
    this._toastT = 1.6;
    this._toastText = text;
  }

  _togglePause() {
    if (this.mode !== 'play') return;
    this.paused = !this.paused;
    this.ids.pause.classList.toggle('hidden', !this.paused);
    if (this.audio.ctx) this.paused ? this.audio.ctx.suspend() : this.audio.ctx.resume();
    if ('speechSynthesis' in window) this.paused ? window.speechSynthesis.pause() : window.speechSynthesis.resume();
    if (this.paused) {
      this.fire1 = this.fire2 = false;
      if (this.beamSnd) this.beamSnd.setVol(0);
    }
  }

  // ===========================================================================
  //  СОСТОЯНИЯ / СБРОС
  // ===========================================================================
  _showMenu() {
    this.mode = 'menu';
    this.paused = false;
    this.ids.menu.classList.remove('hidden');
    this.ids.hud.classList.add('hidden');
    this.ids.end.classList.add('hidden');
    this.ids.pause.classList.add('hidden');
    this.audio.setEngine(false, 0, 0, false);
    this.audio.setMusic(0.1);
  }

  startGame(type) {
    this.audio.init();
    this.audio.click();
    this._resetState(type, false);
    this.mode = 'play';
    this.paused = false;
    this.mouse.active = false;
    this.ids.menu.classList.add('hidden');
    this.ids.end.classList.add('hidden');
    this.ids.pause.classList.add('hidden');
    this.ids.hud.classList.remove('hidden');
    this.ids.bossFill.style.width = '100%';
    this.ids.bossGhost.style.width = '100%';
    this.radio.reset();
    this.audio.setMusic(0.4);

    // вступительные сообщения
    setTimeout(() => {
      if (this.mode !== 'play') return;
      this.radio.say(
        'start', CMD,
        `Борт один, «Цитадель» на связи. Гигантский ящер идёт к центру города. Ваша задача — уничтожить монстра. Вылет разрешаю!`,
        { prio: 2, cd: 999 }
      );
    }, 900);
    setTimeout(() => {
      if (this.mode !== 'play') return;
      this.radio.say(
        'tip', WING,
        type === 'fighter'
          ? 'Держите монстра в прицеле — ракеты наводятся сами. Форсаж на Шифт, и не лезьте под рёв!'
          : 'Заходите сверху и сбрасывайте бомбы по маркеру точки падения. Турель прикроет вас!',
        { prio: 1, cd: 999 }
      );
    }, 11000);
  }

  _resetState(type, demo) {
    const spec = SPECS[type];
    this.city.reset();
    this.fx.reset();
    this.flash.intensity = 0;
    for (const b of this.bullets) b.alive = false;
    this._clearBullets();
    for (const m of this.missiles) this.scene.remove(m.mesh);
    for (const b of this.bombs) this.scene.remove(b.mesh);
    this.missiles.length = 0;
    this.bombs.length = 0;
    this.beamCore.visible = this.beamGlow.visible = false;
    if (this.beamSnd) {
      this.beamSnd.stop();
      this.beamSnd = null;
    }
    this.roarWave = null;
    this.shake = 0;

    // выбор модели самолёта
    for (const k of Object.keys(this.models)) this.models[k].visible = false;
    this.planeModel = this.models[type];
    this.planeModel.visible = true;
    this.planeModel.scale.setScalar(1);

    this.player = {
      type, spec,
      pos: new THREE.Vector3(0, 270, 600),
      vel: new THREE.Vector3(0, 0, -spec.base),
      yaw: 0, pitch: -0.05, roll: 0, speed: spec.base,
      hp: spec.hp, maxHp: spec.hp, alive: true,
      ctrlT: 0, ctrlP: 0, energy: 100, boosting: false, boostLock: false,
      gunT: 0, missCd: 0, missiles: 8, missMax: 8, missReload: 0,
      bombCd: 0, bombs: 12, bombMax: 12, bombReload: 0,
      invuln: 0, side: 1, auto: false, kick: 0, lowT: 0, boundWarn: false,
    };
    this.camYaw = 0;
    this.camPitch = 0;
    this.camPos = new THREE.Vector3(0, 280, 640);
    this.camera.position.copy(this.camPos);
    this.lockedTarget = false;

    // монстр
    const M = (this.monster = {
      x: -110, z: demo ? -330 : -780, heading: 0.15,
      hp: MONSTER_HP, maxHp: MONSTER_HP, state: 'walk', stateT: 0, atkT: 9,
      phase: 0, walk: 0, speed: 0, glow: 0, jaw: 0, roar: 0, flash: 0, t: 0,
      wp: { x: 0, z: 0 }, attack: 'roar', fired: false, aimPlane: true,
      aim: new THREE.Vector3(), beam: null, stepIdx: 0, deadT: 0, expT: 0, impacted: false,
      fallDir: 1, dead: false, demo,
    });
    this.monModel.root.visible = true;
    this.monModel.tilt.rotation.set(0, 0, 0);
    this.monModel.tilt.position.set(0, 0, 0);
    this.monModel.root.position.set(M.x, 0, M.z);
    this.monModel.root.rotation.y = M.heading;

    this.stats = {
      time: 0, monsterKills: 0, playerKills: 0, hits: 0, shots: 0, firstHit: false,
      thr: { m75: false, m50: false, m25: false, m10: false, c20: false, c35: false, kills: 0 },
      lastHp: 1,
    };
    this._cache = {};
    this._hc = {};
    this._toastT = 0;
    this.endTimer = null;
    this.menuT = 0;
  }

  _clearBullets() {
    const d = this.dummy;
    d.scale.set(0, 0, 0);
    d.updateMatrix();
    for (let i = 0; i < this.bullets.length; i++) this.bMesh.setMatrixAt(i, d.matrix);
    this.bMesh.instanceMatrix.needsUpdate = true;
  }

  // ===========================================================================
  //  ГЛАВНЫЙ ЦИКЛ
  // ===========================================================================
  _loop() {
    this.raf = requestAnimationFrame(this._loop);
    let dt = Math.min(0.05, this.clock.getDelta());
    if (this.paused) dt = 0;
    this._update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  _update(dt) {
    this.time += dt;
    this.sky.position.copy(this.camera.position);

    // прожекторы
    for (const s of this.searchlights) {
      const u = s.userData;
      s.rotation.y += u.sp * dt;
      s.rotation.x = u.tilt + Math.sin(this.time * 0.4 + u.ph) * 0.18;
    }

    if (this.mode === 'menu') {
      this._updateMenu(dt);
    } else {
      this.stats.time += this.mode === 'play' ? dt : 0;
      this._updatePlayer(dt);
      this._updateMonster(dt);
      this._updateWeapons(dt);
      this._updateRoarWave(dt);
      this._updateBeam(dt);
      this._updateCamera(dt);
      if (this.mode === 'play') {
        this._checkEvents(dt);
        this._updateHUD(dt);
      }
    }

    this.dustBudget = 70;
    this.rumbleCd -= dt;
    this.city.update(dt, this.time);
    this.fx.update(dt);
    this.fx.setScale(this.renderer.domElement.height, this.camera.fov);

    // вспышка от взрыва затухает
    this.flash.intensity *= Math.exp(-dt * 7);
    this.shake *= Math.exp(-dt * 3.2);
  }

  // ---------------------------------------------------------------- меню
  _updateMenu(dt) {
    this.menuT += dt;
    const M = this.monster;
    // монстр стоит и дышит
    this._animateMonster(dt, 0);
    this._updateSpheres();
    const a = this.menuT * 0.12;
    const cx = M.x;
    const cz = M.z;
    this.camera.position.set(cx + Math.sin(a) * 520, 250 + Math.sin(a * 1.7) * 30, cz + Math.cos(a) * 520);
    this.camera.lookAt(cx, 70, cz);
    this.camera.fov = 55;
    this.camera.updateProjectionMatrix();
    // витрина самолёта справа от камеры
    const fwd = this.v1.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const right = this.v2.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const heavy = this.selected === 'bomber';
    for (const k of Object.keys(this.models)) this.models[k].visible = k === this.selected;
    const pm = this.models[this.selected];
    pm.position.copy(this.camera.position).addScaledVector(fwd, heavy ? 125 : 62).addScaledVector(right, heavy ? 34 : 17);
    pm.position.y -= heavy ? 5 : 3;
    pm.rotation.set(0.12, this.menuT * 0.6, -0.15, 'YXZ');
    this._animFlames(pm, 0.5);
  }

  // =========================================================================
  //  ИГРОК
  // =========================================================================
  _updatePlayer(dt) {
    const P = this.player;
    const S = P.spec;
    const K = this.keys;
    P.invuln = Math.max(0, P.invuln - dt);
    P.kick = Math.max(0, P.kick - dt);

    if (P.alive) {
      // --- ввод
      let tx = (K.KeyA || K.ArrowLeft ? 1 : 0) - (K.KeyD || K.ArrowRight ? 1 : 0);
      let ty = (K.KeyW || K.ArrowUp ? 1 : 0) - (K.KeyS || K.ArrowDown ? 1 : 0);
      if (this.invertY) ty = -ty;
      if (this.mouseSteer && this.mouse.active && !P.auto) {
        const dz = (v) => Math.sign(v) * Math.max(0, Math.abs(v) - 0.06) / 0.94;
        tx += -dz(this.mouse.x) * 1.35;
        ty += -dz(this.mouse.y) * 1.35 * (this.invertY ? -1 : 1);
      }
      if (P.auto) {
        tx = 0.28;
        ty = -P.pitch * 1.5;
      }
      tx = clamp(tx, -1, 1);
      ty = clamp(ty, -1, 1);
      const resp = Math.min(1, dt * (S.heavy ? 2.4 : 4.2));
      P.ctrlT += (tx - P.ctrlT) * resp;
      P.ctrlP += (ty - P.ctrlP) * resp;

      P.yaw += P.ctrlT * S.yawRate * dt;
      P.pitch += P.ctrlP * S.pitchRate * dt;
      P.pitch -= P.pitch * 0.12 * dt;
      P.pitch = clamp(P.pitch, -1.15, 1.1);
      const rollT = P.ctrlT * S.rollMax + (P.kick > 0 ? Math.sin(this.time * 30) * 0.5 * P.kick : 0);
      P.roll += (rollT - P.roll) * Math.min(1, dt * 3.5);

      // --- форсаж
      const wantBoost = (K.ShiftLeft || K.ShiftRight) && !P.auto;
      if (wantBoost && P.energy > 2 && !P.boostLock) {
        P.boosting = true;
        P.energy -= 26 * dt;
        if (P.energy <= 2) P.boostLock = true;
      } else {
        P.boosting = false;
        P.energy = Math.min(100, P.energy + (wantBoost ? 4 : 15) * dt);
        if (P.energy > 30) P.boostLock = false;
      }
      const target = S.base * (P.boosting ? S.boostMul : 1) - Math.sin(P.pitch) * 28;
      P.speed += (target - P.speed) * Math.min(1, dt * (P.boosting ? 1.4 : 0.8));

      // --- граница зоны
      const r = Math.hypot(P.pos.x, P.pos.z);
      P.boundWarn = r > BOUND;
      if (P.boundWarn) {
        const want = Math.atan2(P.pos.x, P.pos.z);
        const d = angDiff(want, P.yaw);
        P.yaw += clamp(d, -1, 1) * 2.2 * dt;
        P.roll += (clamp(d, -1, 1) * S.rollMax - P.roll) * dt * 2;
      }
    }

    // --- движение
    const cp = Math.cos(P.pitch);
    this.v1.set(-Math.sin(P.yaw) * cp, Math.sin(P.pitch), -Math.cos(P.yaw) * cp);
    P.fwd = this.v1.clone();
    P.vel.copy(P.fwd).multiplyScalar(P.speed);
    if (P.alive) P.pos.addScaledVector(P.vel, dt);
    P.pos.y = Math.min(P.pos.y, 700);

    // --- столкновения
    if (P.alive && this.mode === 'play') this._playerCollisions(dt);

    // --- модель
    const pm = this.planeModel;
    pm.visible = P.alive;
    pm.position.copy(P.pos);
    pm.rotation.set(P.pitch, P.yaw, P.roll, 'YXZ');
    this._animFlames(pm, P.boosting ? 1 : 0.35 + (P.speed / S.base - 1) * 0.3);
    if (this.mode === 'play') this.audio.setEngine(P.alive && !this.paused, P.speed / (S.base * 1.4), P.boosting ? 1 : 0, S.heavy);
  }

  _animFlames(model, level) {
    const fl = model.userData.flames;
    if (!fl) return;
    const f = 0.85 + Math.random() * 0.3;
    for (let i = 0; i < fl.length; i++) {
      const m = fl[i];
      if (!m.userData.s0) m.userData.s0 = m.scale.clone();
      const s0 = m.userData.s0;
      m.scale.set(s0.x * (0.7 + level * 0.3), s0.y * (0.35 + level * 1.1) * f, s0.z * (0.7 + level * 0.3));
      const base = m.userData.baseZ ?? (m.userData.baseZ = m.position.z - s0.y / 2);
      m.position.z = base + (s0.y * (0.35 + level * 1.1) * f) / 2;
    }
  }

  _playerCollisions(dt) {
    const P = this.player;
    // земля
    if (P.pos.y < 6) {
      P.pos.y = 6;
      P.pitch = Math.max(P.pitch, 0.35);
      this._hurtPlayer(25, 'ground');
    }
    // здания
    const b = this.city.query(P.pos.x, P.pos.z, P.spec.bodyR * 0.6);
    if (b && b.state !== 'ruin' && P.pos.y < b.H * b.f + 3) {
      if (P.invuln <= 0) {
        this._hurtPlayer(P.spec.heavy ? 25 : 32, 'building');
        this.city.damage(b, 99999, false);
        this.explode(this.v2.set(P.pos.x, P.pos.y, P.pos.z), { radius: 30, bDmg: 400, mDmg: 0, size: 1.7 });
        this.radio.say('lowalt', WING, 'Осторожнее, вы задели здание! Следите за высотой!', { prio: 2, cd: 15 });
      }
      P.pos.y = b.H * b.f + 14;
      P.pitch = Math.max(P.pitch, 0.4);
    }
    // монстр
    if (this.monster.hp > 0) {
      for (const s of this.spheres) {
        const dx = P.pos.x - s.x;
        const dy = P.pos.y - s.y;
        const dz = P.pos.z - s.z;
        const d = Math.hypot(dx, dy, dz);
        if (d < s.r + P.spec.bodyR) {
          const k = (s.r + P.spec.bodyR - d) / Math.max(d, 0.01);
          P.pos.x += dx * k;
          P.pos.y += dy * k;
          P.pos.z += dz * k;
          if (P.invuln <= 0) {
            this._hurtPlayer(30, 'monster');
            this.explode(this.v2.set(P.pos.x, P.pos.y, P.pos.z), { radius: 20, bDmg: 0, mDmg: 0, size: 1.5 });
            P.yaw += Math.PI * 0.5 * (Math.random() > 0.5 ? 1 : -1) * 0.3;
          }
        }
      }
    }
  }

  _hurtPlayer(dmg, src) {
    const P = this.player;
    if (!P.alive || P.invuln > 0 && src !== 'beam') return;
    P.hp -= dmg;
    if (src !== 'beam') P.invuln = 1.2;
    this.shake = Math.min(3, this.shake + (src === 'beam' ? 0.15 : 1.4));
    this.ids.hitflash.classList.add('on');
    setTimeout(() => this.ids.hitflash.classList.remove('on'), 60);
    if (P.hp <= 0) this._killPlayer();
  }

  _killPlayer() {
    const P = this.player;
    P.hp = 0;
    P.alive = false;
    this.explode(this.v2.copy(P.pos), { radius: 40, bDmg: 600, mDmg: 0, size: 3.2 });
    for (let i = 0; i < 18; i++) {
      this.fx.debris.spawn(P.pos.x, P.pos.y, P.pos.z, rnd(-40, 40), rnd(0, 40), rnd(-40, 40), rnd(0.6, 1.8), 1.4);
    }
    this.fx.addFire(P.pos.x, Math.max(1, P.pos.y * 0.2), P.pos.z, 1.6, 90);
    this.radio.say('pdead', CMD, 'Борт один потерян... Всем постам, самолёт сбит!', { prio: 3, cd: 1 });
    this.mode = 'ended';
    this.audio.setEngine(false, 0, 0, false);
    this.endTimer = setTimeout(() => this._finish(false, 'plane'), 2600);
  }

  // =========================================================================
  //  КАМЕРА
  // =========================================================================
  _updateCamera(dt) {
    const P = this.player;
    const cam = this.camera;
    const model = this.planeModel;
    const back = model.userData.camBack;
    const up = model.userData.camUp;

    if (P.alive) {
      this.camYaw += angDiff(P.yaw, this.camYaw) * Math.min(1, dt * 4.5);
      this.camPitch += (P.pitch * 0.55 - this.camPitch) * Math.min(1, dt * 3);
    }
    const e = new THREE.Euler(this.camPitch, this.camYaw, 0, 'YXZ');
    const off = this.v1.set(0, up, back).applyEuler(e);
    const want = this.v2.copy(P.pos).add(off);
    this.camPos.lerp(want, 1 - Math.exp(-dt * (P.alive ? 11 : 1.5)));
    cam.position.copy(this.camPos);
    if (this.shake > 0.01) {
      cam.position.x += rnd(-1, 1) * this.shake;
      cam.position.y += rnd(-1, 1) * this.shake;
      cam.position.z += rnd(-1, 1) * this.shake;
    }
    cam.position.y = Math.max(cam.position.y, 4);
    const look = this.v3.copy(P.pos).addScaledVector(P.fwd || this.v3.set(0, 0, -1), P.alive ? 45 : 0);
    cam.lookAt(look);
    cam.rotateZ(P.roll * 0.18);
    const targetFov = P.spec.fov + clamp((P.speed / P.spec.base - 1) * 20, -2, 14);
    cam.fov += (targetFov - cam.fov) * Math.min(1, dt * 3);
    cam.updateProjectionMatrix();
  }

  // =========================================================================
  //  ОРУЖИЕ
  // =========================================================================
  _updateWeapons(dt) {
    const P = this.player;
    const heavy = P.spec.heavy;
    const active = P.alive && this.mode === 'play';
    P.gunT -= dt;
    P.missCd -= dt;
    P.bombCd -= dt;
    const q = this.q1.setFromEuler(this.planeModel.rotation);

    // перезарядка боезапаса
    if (P.missiles < P.missMax) {
      P.missReload += dt;
      if (P.missReload > 4.5) {
        P.missReload = 0;
        P.missiles++;
      }
    }
    if (P.bombs < P.bombMax) {
      P.bombReload += dt;
      if (P.bombReload > 5.5) {
        P.bombReload = 0;
        P.bombs++;
      }
    }

    // --- турель бомбардировщика всегда следит за монстром
    if (heavy) this._aimTurret(q);

    if (active) {
      if (!heavy) {
        // пушка
        if (this.fire1 && P.gunT <= 0) {
          P.gunT = 1 / 24;
          for (const m of this.planeModel.userData.muzzles) {
            const o = this.v1.copy(m).applyQuaternion(q).add(P.pos);
            const dir = this.v2.copy(P.fwd);
            dir.x += rnd(-1, 1) * 0.006;
            dir.y += rnd(-1, 1) * 0.006;
            dir.z += rnd(-1, 1) * 0.006;
            dir.normalize();
            this._fireBullet(o, dir, 720, 5, 0.1, [1, 0.85, 0.3]);
          }
          this.stats.shots++;
          this._gunSnd = (this._gunSnd || 0) + 1;
          if (this._gunSnd % 2 === 0) this.audio.gun(0.9);
        }
        // ракета с самонаведением
        if (this.fire2 && P.missCd <= 0 && P.missiles > 0) {
          this._launchMissile(q);
        }
      } else {
        if (this.fire1 && P.gunT <= 0) {
          P.gunT = 1 / 12;
          const tp = this.planeModel.userData.turretPos;
          const o = this.v1.copy(tp).applyQuaternion(q).add(P.pos);
          const dir = this.turretDir ? this.v2.copy(this.turretDir) : this.v2.copy(P.fwd);
          dir.x += rnd(-1, 1) * 0.012;
          dir.y += rnd(-1, 1) * 0.012;
          dir.z += rnd(-1, 1) * 0.012;
          dir.normalize();
          o.addScaledVector(dir, 3.5);
          this._fireBullet(o, dir, 650, 4.5, 0.12, [1, 0.45, 0.3]);
          this.stats.shots++;
          this.audio.gun(0.8);
        }
        if (this.fire2 && P.bombCd <= 0 && P.bombs > 0) this._dropBomb(q);
      }
    }

    // захват цели (для HUD и ракет)
    this.lockedTarget = false;
    if (!heavy && P.alive && this.monster.hp > 0) {
      const c = this._monsterCenter(this.v1);
      const to = this.v2.copy(c).sub(P.pos);
      const dist = to.length();
      to.normalize();
      this.lockedTarget = P.fwd && to.dot(P.fwd) > 0.82 && dist < 2200;
    }

    this._updateBullets(dt);
    this._updateMissiles(dt);
    this._updateBombs(dt);
  }

  _aimTurret(q) {
    const P = this.player;
    const M = this.monster;
    const t = this.planeModel.userData.turret;
    if (!t) return;
    const tp = this.v1.copy(this.planeModel.userData.turretPos).applyQuaternion(q).add(P.pos);
    let dir = null;
    if (M.hp > 0) {
      const c = this._monsterCenter(this.v2);
      const to = this.v3.copy(c).sub(tp);
      if (to.length() < 900) dir = to.normalize();
    }
    if (!dir) dir = this.v3.copy(P.fwd || this.v3.set(0, 0, -1));
    this.turretDir = this.turretDir || new THREE.Vector3();
    this.turretDir.copy(dir);
    // в локальные координаты самолёта
    const inv = this.q2 || (this.q2 = new THREE.Quaternion());
    inv.copy(q).invert();
    const d = this.v2.copy(dir).applyQuaternion(inv);
    const yaw = Math.atan2(-d.x, -d.z);
    const pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
    t.yaw.rotation.y = yaw;
    t.pitch.rotation.x = pitch;
  }

  _fireBullet(o, dir, speed, dmg, life, color) {
    const b = this.bullets[this.bHead];
    this.bHead = (this.bHead + 1) % this.bullets.length;
    const P = this.player;
    b.alive = true;
    b.x = o.x;
    b.y = o.y;
    b.z = o.z;
    b.vx = dir.x * speed + P.vel.x * 0.6;
    b.vy = dir.y * speed + P.vel.y * 0.6;
    b.vz = dir.z * speed + P.vel.z * 0.6;
    b.life = life * 12;
    b.dmg = dmg;
    b.i = this.bullets.indexOf(b);
    this.bMesh.setColorAt(b.i, this._col || (this._col = new THREE.Color()));
    this._col.setRGB(color[0], color[1], color[2]);
    this.bMesh.setColorAt(b.i, this._col);
    this.bMesh.instanceColor.needsUpdate = true;
  }

  _updateBullets(dt) {
    const d = this.dummy;
    let dirty = false;
    const M = this.monster;
    for (let i = 0; i < this.bullets.length; i++) {
      const b = this.bullets[i];
      if (!b.alive) continue;
      b.life -= dt;
      // два подшага для точности
      let hit = false;
      for (let s = 0; s < 2 && !hit; s++) {
        b.x += b.vx * dt * 0.5;
        b.y += b.vy * dt * 0.5;
        b.z += b.vz * dt * 0.5;
        if (b.y < 0) {
          this.fx.spark(b.x, 0.5, b.z, 4, 25);
          this.fx.smokePuff(b.x, 1, b.z, 2, false);
          hit = true;
          break;
        }
        const bl = this.city.query(b.x, b.z);
        if (bl && bl.state === 'standing' && b.y < bl.H * bl.f) {
          this.city.damage(bl, b.dmg * 1.6, false);
          this.fx.spark(b.x, b.y, b.z, 3, 30);
          hit = true;
          break;
        }
        if (M.hp > 0) {
          for (let k = 0; k < this.spheres.length; k++) {
            const sp = this.spheres[k];
            const dx = b.x - sp.x;
            const dy = b.y - sp.y;
            const dz = b.z - sp.z;
            if (dx * dx + dy * dy + dz * dz < sp.r * sp.r) {
              this._damageMonster(b.dmg * sp.mul, b.x, b.y, b.z);
              this.fx.spark(b.x, b.y, b.z, 5, 45);
              this.fx.add.spawn(b.x, b.y, b.z, 0, 0, 0, 0.15, 6, 1, [1, 0.9, 0.6], [1, 0.4, 0.1], 0.9);
              this.stats.hits++;
              this._hitMarker();
              hit = true;
              break;
            }
          }
        }
      }
      if (hit || b.life <= 0) {
        b.alive = false;
        d.scale.set(0, 0, 0);
        d.position.set(0, -100, 0);
        d.updateMatrix();
        this.bMesh.setMatrixAt(i, d.matrix);
        dirty = true;
        continue;
      }
      d.position.set(b.x, b.y, b.z);
      d.scale.set(1, 1, 1);
      d.lookAt(b.x + b.vx, b.y + b.vy, b.z + b.vz);
      d.updateMatrix();
      this.bMesh.setMatrixAt(i, d.matrix);
      dirty = true;
    }
    if (dirty) this.bMesh.instanceMatrix.needsUpdate = true;
  }

  _hitMarker() {
    const r = this.ids.reticle;
    r.classList.add('hit');
    clearTimeout(this._hmT);
    this._hmT = setTimeout(() => r.classList.remove('hit'), 90);
    const bar = this.ids.bossFill.parentElement;
    bar.classList.remove('hit');
    void bar.offsetWidth;
    bar.classList.add('hit');
  }

  // ----------------------------------------------------------- ракеты
  _launchMissile(q) {
    const P = this.player;
    P.missCd = 1.3;
    P.missiles--;
    P.missReload = 0;
    P.side *= -1;
    const pylon = this.planeModel.userData.pylons[P.side > 0 ? 1 : 0];
    const o = pylon.clone().applyQuaternion(q).add(P.pos);
    const mesh = this.missileGeo.clone();
    mesh.position.copy(o);
    this.scene.add(mesh);
    const dir = P.fwd.clone();
    this.missiles.push({
      mesh, pos: o, dir, speed: P.speed + 40, life: 7, homing: this.lockedTarget, t: 0,
    });
    this.audio.whoosh(0.9, 1.4, 300, 2200);
    this.fx.smokePuff(o.x, o.y, o.z, 3, false);
  }

  _updateMissiles(dt) {
    const M = this.monster;
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      m.life -= dt;
      m.t += dt;
      if (m.homing && M.hp > 0 && m.t > 0.25) {
        const c = this._monsterCenter(this.v1);
        const desired = this.v2.copy(c).sub(m.pos).normalize();
        m.dir.lerp(desired, Math.min(1, 3.0 * dt)).normalize();
      }
      m.speed = Math.min(330, m.speed + 150 * dt);
      m.pos.addScaledVector(m.dir, m.speed * dt);
      m.mesh.position.copy(m.pos);
      m.mesh.lookAt(this.v3.copy(m.pos).add(m.dir));
      m.mesh.children[4].scale.y = 0.8 + Math.random() * 0.5;
      this.fx.trailSmoke(m.pos.x - m.dir.x * 3, m.pos.y - m.dir.y * 3, m.pos.z - m.dir.z * 3);

      let boom = m.life <= 0 || m.pos.y < 0;
      if (!boom) {
        const bl = this.city.query(m.pos.x, m.pos.z);
        if (bl && bl.state !== 'ruin' && m.pos.y < bl.H * bl.f) boom = true;
      }
      if (!boom && M.hp > 0) {
        for (const s of this.spheres) {
          const dx = m.pos.x - s.x;
          const dy = m.pos.y - s.y;
          const dz = m.pos.z - s.z;
          if (dx * dx + dy * dy + dz * dz < s.r * s.r) {
            boom = true;
            break;
          }
        }
      }
      if (boom) {
        this.scene.remove(m.mesh);
        this.missiles.splice(i, 1);
        const hitM = this._explode_hitsMonster(m.pos);
        this.explode(m.pos, { radius: 32, bDmg: 520, mDmg: 270, size: 1.8, byPlayer: true });
        if (hitM) this._hitMarker();
      }
    }
  }

  _explode_hitsMonster(p) {
    if (this.monster.hp <= 0) return false;
    for (const s of this.spheres) {
      if (Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z) < s.r + 25) return true;
    }
    return false;
  }

  // ------------------------------------------------------------- бомбы
  _dropBomb(q) {
    const P = this.player;
    P.bombCd = 3.0;
    P.bombs--;
    P.bombReload = 0;
    const o = this.planeModel.userData.bombBay.clone().applyQuaternion(q).add(P.pos);
    const mesh = this.bombMesh.clone();
    mesh.position.copy(o);
    mesh.scale.setScalar(1.3);
    this.scene.add(mesh);
    this.bombs.push({ mesh, pos: o, vel: P.vel.clone().multiplyScalar(0.95), life: 30 });
    this.audio.whistle(0.9);
    this.audio.click();
  }

  _updateBombs(dt) {
    const M = this.monster;
    for (let i = this.bombs.length - 1; i >= 0; i--) {
      const b = this.bombs[i];
      b.life -= dt;
      b.vel.y -= 42 * dt;
      b.pos.addScaledVector(b.vel, dt);
      b.mesh.position.copy(b.pos);
      b.mesh.lookAt(this.v1.copy(b.pos).add(b.vel));
      let boom = b.pos.y < 0 || b.life <= 0;
      if (!boom) {
        const bl = this.city.query(b.pos.x, b.pos.z);
        if (bl && bl.state !== 'ruin' && b.pos.y < bl.H * bl.f) boom = true;
      }
      if (!boom && M.hp > 0) {
        for (const s of this.spheres) {
          if (Math.hypot(b.pos.x - s.x, b.pos.y - s.y, b.pos.z - s.z) < s.r) {
            boom = true;
            break;
          }
        }
      }
      if (boom) {
        this.scene.remove(b.mesh);
        this.bombs.splice(i, 1);
        const hitM = this._explode_hitsMonster(b.pos);
        const before = this.stats.playerKills;
        this.explode(b.pos, { radius: 88, bDmg: 2800, mDmg: 1500, size: 4.6, byPlayer: true });
        if (hitM) this._hitMarker();
        if (this.stats.playerKills - before >= 6) {
          this.radio.say('collat', CMD, 'Борт один, ваша бомба накрыла жилой квартал! Бомбите точнее!', { prio: 2, cd: 30 });
        }
      }
    }
  }

  // =========================================================================
  //  ВЗРЫВЫ
  // =========================================================================
  /**
   * Универсальный взрыв: эффекты + урон зданиям и монстру + воронки/пожары.
   * o = { radius, bDmg, mDmg, size }
   */
  explode(pos, o) {
    const x = pos.x;
    const y = pos.y;
    const z = pos.z;
    const size = o.size;
    this.fx.explosion(x, Math.max(y, 1), z, size);
    this.flash.position.set(x, y + 12, z);
    this.flash.intensity = Math.max(this.flash.intensity, 8 * Math.min(size, 4));

    const camD = this.camera.position.distanceTo(pos);
    this.shake = Math.min(4, this.shake + (size * 6) / (1 + camD / 110));
    this.audio.explosion(size, 1 / (1 + camD / 380));

    const under = this.city.query(x, z);
    const onBuilding = under && under.state === 'standing' && y > 3;
    const gy = onBuilding ? under.H * under.f : 0.4;

    // воронка и обгоревшая земля — остаются навсегда
    if (!onBuilding && y < 70) {
      this.city.scorch(x, z, o.radius * 0.5);
      if (size > 3) {
        for (let i = 0; i < 4; i++) {
          const a = Math.random() * 6.283;
          this.city.scorch(x + Math.cos(a) * o.radius * 0.5, z + Math.sin(a) * o.radius * 0.5, o.radius * 0.28);
        }
      }
    }

    // здания
    if (o.bDmg > 0) {
      const list = this.city.near(x, z, o.radius + 8);
      for (const b of list) {
        if (b.state === 'ruin') continue;
        const top = b.H * b.f;
        const dx = Math.max(Math.abs(x - b.x) - b.w / 2, 0);
        const dz = Math.max(Math.abs(z - b.z) - b.d / 2, 0);
        const dy = y > top ? y - top : 0;
        const d = Math.hypot(dx, dz, dy);
        if (d < o.radius) {
          const dmg = o.bDmg * Math.pow(1 - d / o.radius, 0.6);
          const before = b.state;
          this.city.damage(b, dmg, false);
          if (before === 'standing' && b.state === 'standing' && b.dmg > 0.3 && !b.burning) {
            b.burning = true;
            this.fx.addFire(b.x, top, b.z, 0.8 + b.H / 110, rnd(40, 90));
          }
        }
      }
    }

    // монстр (расстояние до поверхности ближайшей сферы)
    const M = this.monster;
    if (M.hp > 0 && o.mDmg > 0) {
      let best = 1e9;
      let mul = 1;
      for (const s of this.spheres) {
        const d = Math.hypot(x - s.x, y - s.y, z - s.z) - s.r;
        if (d < best) {
          best = d;
          mul = s.mul;
        }
      }
      if (best < o.radius) {
        const k = Math.max(0.15, 1 - Math.max(0, best) / o.radius);
        this._damageMonster(o.mDmg * k * Math.min(1.2, mul), x, y, z);
      }
    }

    // очаги пожара
    const nf = Math.round(size * 0.9) + (Math.random() < 0.5 ? 1 : 0);
    for (let i = 0; i < nf; i++) {
      const a = Math.random() * 6.283;
      const r = Math.random() * o.radius * 0.35;
      this.fx.addFire(x + Math.cos(a) * r, gy, z + Math.sin(a) * r, 0.8 + size * 0.3, rnd(55, 110));
    }
    // обломки
    const nd = Math.floor(5 + size * 4);
    for (let i = 0; i < nd; i++) {
      const a = Math.random() * 6.283;
      const sp = rnd(8, 18 + size * 8);
      this.fx.debris.spawn(
        x, Math.max(y, 2), z, Math.cos(a) * sp, rnd(15, 38 + size * 8), Math.sin(a) * sp,
        rnd(0.7, 1.6 + size * 0.3), rnd(0.8, 1.6)
      );
    }
  }

  // ------------------------------------------------------ коллбэки города
  _onCollapse(b, byMonster) {
    if (byMonster) this.stats.monsterKills++;
    else this.stats.playerKills++;
    if (this.mode === 'menu') return;
    const camD = Math.hypot(b.x - this.camera.position.x, b.z - this.camera.position.z);
    this.fx.dust(b.x, 4, b.z, Math.max(b.w, b.d) * 0.8, 7);
    if (this.rumbleCd <= 0) {
      this.rumbleCd = 0.25;
      this.audio.rumble(0.8 / (1 + camD / 200));
    }
    this.shake = Math.min(4, this.shake + 0.15 / (1 + camD / 150));
    if (this.dustBudget > 0) {
      this.dustBudget -= 2;
      for (let i = 0; i < 3; i++) {
        this.fx.debris.spawn(
          b.x + rnd(-b.w, b.w) * 0.4, b.H * 0.7, b.z + rnd(-b.d, b.d) * 0.4,
          rnd(-10, 10), rnd(-2, 14), rnd(-10, 10), rnd(1.2, 3.2), rnd(0.7, 1.4)
        );
      }
    }
    if (byMonster) {
      const th = this.stats.thr;
      if (this.stats.monsterKills === 4) {
        this.radio.say('mk1', WING, 'Он давит кварталы! Город горит, нужно его остановить!', { prio: 1, cd: 999 });
      }
      if (this.stats.monsterKills - th.kills >= 40) {
        th.kills = this.stats.monsterKills;
        this.radio.say('mkN', CMD, `Монстр уничтожил уже ${this.stats.monsterKills} зданий! Остановите его немедленно!`, { prio: 2, cd: 25 });
      }
    }
  }

  _onDust(b, dt, u) {
    if (this.dustBudget <= 0 || Math.random() > dt * 22) return;
    this.dustBudget--;
    const top = b.H * b.f;
    this.fx.dust(b.x + rnd(-b.w, b.w) * 0.45, Math.max(2, top * rnd(0.1, 0.9)), b.z + rnd(-b.d, b.d) * 0.45, Math.max(b.w, b.d) * 0.55, 2, 0.6);
    if (u < 0.6 && Math.random() < 0.3) {
      this.fx.add.spawn(b.x + rnd(-b.w, b.w) * 0.4, top * rnd(0.2, 0.9), b.z + rnd(-b.d, b.d) * 0.4, 0, 3, 0, 0.5, 6, 2, [1, 0.6, 0.2], [0.6, 0.1, 0], 0.6, 0.5, -2);
    }
  }

  _onRuin(b) {
    const h = b.H * b.ruinF;
    this.city.scorch(b.x, b.z, Math.max(b.w, b.d) * 0.55);
    if (Math.random() < 0.55) this.fx.addFire(b.x + rnd(-b.w, b.w) * 0.3, h * 0.6, b.z + rnd(-b.d, b.d) * 0.3, 0.7 + b.H / 100, rnd(45, 110));
    for (let i = 0; i < 3; i++) {
      this.fx.debris.spawn(b.x + rnd(-b.w, b.w) * 0.5, h, b.z + rnd(-b.d, b.d) * 0.5, rnd(-6, 6), rnd(2, 8), rnd(-6, 6), rnd(1.5, 3.5), rnd(0.7, 1.2));
    }
    this.fx.dust(b.x, 3, b.z, Math.max(b.w, b.d) * 1.1, 5, 0.8);
  }

  // =========================================================================
  //  МОНСТР
  // =========================================================================
  _monsterToWorld(lx, ly, lz, out) {
    const M = this.monster;
    const c = Math.cos(M.heading);
    const s = Math.sin(M.heading);
    return out.set(M.x + lx * c + lz * s, ly, M.z - lx * s + lz * c);
  }

  _monsterCenter(out) {
    return this._monsterToWorld(0, 88, 5, out);
  }

  _updateSpheres() {
    for (let i = 0; i < MONSTER_HIT.length; i++) {
      const h = MONSTER_HIT[i];
      const p = this._monsterToWorld(h.x, h.y, h.z, this.v3);
      const s = this.spheres[i];
      s.x = p.x;
      s.y = p.y;
      s.z = p.z;
    }
  }

  _animateMonster(dt, phaseSpeed) {
    const M = this.monster;
    M.t += dt;
    M.phase += phaseSpeed * dt;
    this.monModel.root.position.set(M.x, 0, M.z);
    this.monModel.root.rotation.y = M.heading;
    this.monModel.update({
      phase: M.phase, walk: M.walk, t: M.t, jaw: M.jaw, glow: M.glow, flash: M.flash, roar: M.roar,
    });
  }

  _updateMonster(dt) {
    const M = this.monster;
    const P = this.player;
    const model = this.monModel;
    M.flash = Math.max(0, M.flash - dt * 3.5);
    if (M.dead) {
      this._updateMonsterDeath(dt);
      return;
    }
    M.stateT += dt;
    const enraged = M.hp < M.maxHp * 0.5;
    const wantSpeed = (enraged ? 14 : 11);
    let moving = false;
    let turnRate = 0.45;
    let targetHeading = M.heading;

    switch (M.state) {
      case 'walk': {
        // путь к центру города, затем случайные точки
        let dx = M.wp.x - M.x;
        let dz = M.wp.z - M.z;
        if (Math.hypot(dx, dz) < 80) {
          const a = Math.random() * 6.283;
          const r = rnd(80, 420);
          M.wp.x = Math.cos(a) * r;
          M.wp.z = Math.sin(a) * r;
          dx = M.wp.x - M.x;
          dz = M.wp.z - M.z;
        }
        targetHeading = Math.atan2(dx, dz);
        moving = true;
        M.atkT -= dt;
        if (M.atkT <= 0 && this.mode === 'play' && P.alive) this._beginAttack();
        break;
      }
      case 'charge': {
        turnRate = 1.0;
        const dur = M.attack === 'beam' ? 2.6 : 1.9;
        // поворачиваемся к цели
        const to = M.aimPlane ? P.pos : M.aim;
        targetHeading = Math.atan2(to.x - M.x, to.z - M.z);
        M.glow = Math.min(1, M.stateT / dur);
        M.roar = Math.min(1, M.stateT / dur) * 0.6;
        M.jaw = M.glow * 0.5;
        if (M.stateT >= dur) {
          M.state = M.attack;
          M.stateT = 0;
          M.fired = false;
          if (M.attack === 'beam') this._startBeam();
        }
        break;
      }
      case 'roar': {
        turnRate = 0.6;
        M.roar = 1;
        M.jaw = 1;
        M.glow = Math.max(0, M.glow - dt * 0.8);
        if (!M.fired && M.stateT > 0.2) {
          M.fired = true;
          this._fireRoar();
        }
        if (M.stateT > 2.3) {
          M.state = 'recover';
          M.stateT = 0;
        }
        break;
      }
      case 'beam': {
        turnRate = 0.25;
        M.roar = 0.9;
        M.jaw = 0.9;
        M.glow = 1;
        if (M.stateT > 3.6) {
          this._endBeam();
          M.state = 'recover';
          M.stateT = 0;
        }
        break;
      }
      case 'recover': {
        M.glow = Math.max(0, M.glow - dt * 1.2);
        M.roar = Math.max(0, M.roar - dt * 1.2);
        M.jaw = Math.max(0, M.jaw - dt * 1.5);
        if (M.stateT > 1.1) {
          M.state = 'walk';
          M.stateT = 0;
          M.atkT = rnd(9, 15) * (enraged ? 0.65 : 1);
        }
        break;
      }
      default:
        break;
    }
    if (M.state === 'walk') {
      M.glow = Math.max(0, M.glow - dt);
      M.roar = Math.max(0, M.roar - dt * 1.5);
      M.jaw = Math.max(0, M.jaw - dt * 2);
    }

    // поворот и ходьба
    M.heading += clamp(angDiff(targetHeading, M.heading), -turnRate * dt, turnRate * dt);
    M.speed += ((moving ? wantSpeed : 0) - M.speed) * Math.min(1, dt * 1.2);
    M.walk += ((moving ? 1 : 0) - M.walk) * Math.min(1, dt * 2.5);
    M.x += Math.sin(M.heading) * M.speed * dt;
    M.z += Math.cos(M.heading) * M.speed * dt;
    const stride = (M.speed / 24) * Math.PI;
    this._animateMonster(dt, stride);
    this._updateSpheres();

    // шаги
    const idx = Math.floor((M.phase - Math.PI / 2) / Math.PI);
    if (idx !== M.stepIdx) {
      M.stepIdx = idx;
      if (M.walk > 0.4) this._monsterStep(((idx % 2) + 2) % 2 === 0 ? -1 : 1);
    }
    // давим здания телом и хвостом
    this._trample();

    // звук/музыка по ходу боя
    this.audio.setMusic(M.state === 'walk' ? 0.35 : 0.8);
  }

  _trample() {
    const M = this.monster;
    const fx = Math.sin(M.heading);
    const fz = Math.cos(M.heading);
    const pts = [
      [M.x, M.z, 30],
      [M.x - fx * 38, M.z - fz * 38, 20],
      [M.x + fx * 22, M.z + fz * 22, 26],
    ];
    for (const [px, pz, r] of pts) {
      for (const b of this.city.near(px, pz, r)) {
        if (b.state !== 'standing') continue;
        const dx = Math.max(Math.abs(px - b.x) - b.w / 2, 0);
        const dz = Math.max(Math.abs(pz - b.z) - b.d / 2, 0);
        if (Math.hypot(dx, dz) < r * 0.9) this.city.collapse(b, Math.random() * 0.5, true);
      }
    }
  }

  _monsterStep(side) {
    const M = this.monster;
    const p = this._monsterToWorld(side * 17, 0, 24, this.v1);
    const camD = this.camera.position.distanceTo(p);
    this.audio.stomp(1 / (1 + camD / 500));
    this.shake = Math.min(4, this.shake + 2.2 / (1 + camD / 250));
    this.fx.dust(p.x, 2, p.z, 30, 8, 1.4);
    this.fx.rings.spawn(this.v2.set(p.x, 1, p.z), new THREE.Vector3(0, 1, 0), 6, 36, 0, 0.8, 0xc9b9a0, 0.35);
    this.city.scorch(p.x, p.z, 9);
    for (const b of this.city.near(p.x, p.z, 34)) {
      if (b.state === 'standing') this.city.collapse(b, Math.random() * 0.3, true);
    }
    if (this.mode === 'menu') return;
    M.x += 0;
  }

  // ------------------------------------------------------------- атаки
  _beginAttack() {
    const M = this.monster;
    const P = this.player;
    const dist = Math.hypot(P.pos.x - M.x, P.pos.z - M.z);
    M.aimPlane = dist < 1100 && Math.random() < 0.7;
    const beamChance = M.hp < M.maxHp * 0.75 ? 0.55 : 0.35;
    M.attack = Math.random() < beamChance ? 'beam' : 'roar';
    if (!M.aimPlane) {
      // метим случайный район города перед монстром
      const a = M.heading + rnd(-0.6, 0.6);
      const r = rnd(220, 420);
      M.aim.set(M.x + Math.sin(a) * r, 0, M.z + Math.cos(a) * r);
    }
    M.state = 'charge';
    M.stateT = 0;
    const dur = M.attack === 'beam' ? 2.6 : 1.9;
    const camD = Math.hypot(this.camera.position.x - M.x, this.camera.position.z - M.z);
    this.audio.charge(dur, 1 / (1 + camD / 900));
    if (M.attack === 'beam') {
      this.radio.say('beamWarn', CMD, 'Шипы светятся! Монстр заряжает энергетический луч! Уходите с линии огня!', { prio: 3, cd: 14 });
    } else {
      this.radio.say('roarWarn', CMD, 'Внимание! Монстр набирает воздух — сейчас будет рёв! Уходите в сторону!', { prio: 3, cd: 14 });
    }
  }

  _mouth(out) {
    return this._monsterToWorld(MONSTER_MOUTH.x, MONSTER_MOUTH.y + 4, MONSTER_MOUTH.z, out);
  }

  _fireRoar() {
    const M = this.monster;
    const P = this.player;
    const o = this._mouth(new THREE.Vector3());
    const tgt = M.aimPlane ? P.pos : M.aim;
    const axis = new THREE.Vector3(tgt.x - o.x, tgt.y - o.y, tgt.z - o.z).normalize();
    axis.y = clamp(axis.y, -0.3, 0.3);
    axis.normalize();
    this.roarWave = {
      o, axis, r: 0, speed: 430, maxR: 620, half: 0.62, hitPlayer: false, ringT: 0,
      axz: new THREE.Vector2(axis.x, axis.z).normalize(),
    };
    const camD = this.camera.position.distanceTo(o);
    this.audio.roar(1 / (1 + camD / 1200), 2.3, 1);
    this.shake = Math.min(4, this.shake + 3 / (1 + camD / 400));
    this.fx.add.spawn(o.x, o.y, o.z, 0, 0, 0, 0.4, 20, 60, [0.8, 0.9, 1], [0.3, 0.5, 1], 0.7);
  }

  _updateRoarWave(dt) {
    const w = this.roarWave;
    if (!w) return;
    const prev = w.r;
    w.r += w.speed * dt;
    w.ringT -= dt;
    if (w.ringT <= 0 && w.r < w.maxR * 0.7) {
      w.ringT = 0.11;
      this.fx.rings.spawn(w.o, w.axis, 6, w.speed * Math.tan(w.half) * 0.92, w.speed, 1.35, 0xcfe8ff, 0.5);
    }
    // здания, которых коснулась волна
    const cosH = Math.cos(w.half);
    for (const b of this.city.buildings) {
      if (b.state !== 'standing') continue;
      const dx = b.x - w.o.x;
      const dz = b.z - w.o.z;
      const d = Math.hypot(dx, dz);
      if (d > prev - 20 && d <= w.r && d < w.maxR) {
        if ((dx * w.axz.x + dz * w.axz.y) / d > cosH) {
          this.city.collapse(b, Math.random() * 0.2, true);
        }
      }
    }
    // самолёт игрока
    const P = this.player;
    if (!w.hitPlayer && P.alive) {
      const to = this.v1.copy(P.pos).sub(w.o);
      const d = to.length();
      if (d <= w.r && d < w.maxR && to.normalize().dot(w.axis) > Math.cos(w.half + 0.1)) {
        w.hitPlayer = true;
        P.kick = 1.2;
        this._hurtPlayer(P.spec.heavy ? 22 : 20, 'roar');
        P.speed *= 0.9;
        this.radio.say('hitRoar', WING, 'Вас зацепило ударной волной! Держитесь, борт один!', { prio: 2, cd: 15 });
      }
    }
    if (w.r > w.maxR + 40) this.roarWave = null;
  }

  _startBeam() {
    const M = this.monster;
    const P = this.player;
    M.beam = { aim: new THREE.Vector3(), t: 0, impT: 0, end: new THREE.Vector3(), dir: new THREE.Vector3(), o: new THREE.Vector3(), len: 0, fireT: 0 };
    const o = this._mouth(M.beam.o);
    const tgt = M.aimPlane ? P.pos : M.aim;
    // начальная точка прицела — немного впереди (луч «подметает» к цели)
    M.beam.aim.set(tgt.x, M.aimPlane ? tgt.y : 0, tgt.z);
    const side = this._monsterToWorld(70, 0, 160, this.v1);
    M.beam.aim.lerp(side, 0.4);
    M.beam.aim.y = M.aimPlane ? M.beam.aim.y : 0;
    M.beam.vel = new THREE.Vector3(rnd(-1, 1), 0, rnd(-1, 1)).normalize().multiplyScalar(55);
    this.beamCore.visible = this.beamGlow.visible = true;
    const camD = this.camera.position.distanceTo(o);
    this.beamSnd = this.audio.beamStart(1 / (1 + camD / 1200));
    this.shake = Math.min(4, this.shake + 1.5);
  }

  _endBeam() {
    const M = this.monster;
    M.beam = null;
    this.beamCore.visible = this.beamGlow.visible = false;
    if (this.beamSnd) {
      this.beamSnd.stop();
      this.beamSnd = null;
    }
  }

  _updateBeam(dt) {
    const M = this.monster;
    const B = M.beam;
    if (!B || M.state !== 'beam') return;
    const P = this.player;
    B.t += dt;
    const o = this._mouth(B.o);
    // цель: самолёт (с запаздыванием) или район города (медленно «заметает»)
    if (M.aimPlane) {
      B.aim.lerp(P.pos, Math.min(1, dt * 1.15));
    } else {
      B.aim.addScaledVector(B.vel, dt);
      B.aim.y = 0;
    }
    const dir = B.dir.copy(B.aim).sub(o).normalize();
    // луч не уходит выше горизонта слишком сильно и не бьёт «внутрь» монстра
    if (dir.y > 0.25) {
      dir.y = 0.25;
      dir.normalize();
    }
    let len = 1500;
    if (dir.y < -0.02) len = Math.min(len, -o.y / dir.y);
    B.len = len;
    const end = B.end.copy(o).addScaledVector(dir, len);

    // визуализация
    const pulse = 1 + Math.sin(B.t * 40) * 0.08;
    const mid = this.v1.copy(o).addScaledVector(dir, len / 2);
    const q = this.q1.setFromUnitVectors(this.v2.set(0, 1, 0), dir);
    this.beamCore.position.copy(mid);
    this.beamGlow.position.copy(mid);
    this.beamCore.quaternion.copy(q);
    this.beamGlow.quaternion.copy(q);
    const fade = Math.min(1, B.t / 0.25) * (M.stateT > 3.2 ? Math.max(0, (3.6 - M.stateT) / 0.4) : 1);
    this.beamCore.scale.set(3 * pulse * fade, len, 3 * pulse * fade);
    this.beamGlow.scale.set(9 * pulse * fade, len, 9 * pulse * fade);
    this.fx.blueBurst(o.x, o.y, o.z, 3, 30);
    this.fx.add.spawn(o.x, o.y, o.z, 0, 0, 0, 0.1, 26 * fade, 30 * fade, [0.8, 0.95, 1], [0.3, 0.6, 1], 0.9);

    // разрушение вдоль луча
    const step = 16;
    for (let t = 20; t < len; t += step) {
      const px = o.x + dir.x * t;
      const py = o.y + dir.y * t;
      const pz = o.z + dir.z * t;
      if (py > 260) continue;
      const b = this.city.query(px, pz, 7);
      if (b && b.state === 'standing' && py < b.H * b.f + 8) this.city.collapse(b, 0, true);
    }
    // точка касания земли
    if (len < 1499) {
      B.impT -= dt;
      this.fx.blueBurst(end.x, 2, end.z, 4, 55);
      for (const bl of this.city.near(end.x, end.z, 30)) {
        if (bl.state === 'standing') this.city.collapse(bl, 0, true);
      }
      if (B.impT <= 0) {
        B.impT = 0.16;
        this.city.scorch(end.x, end.z, 15);
        this.fx.explosion(end.x, 3, end.z, 2.2);
        this.fx.smokePuff(end.x, 3, end.z, 8);
        if (Math.random() < 0.5) this.fx.addFire(end.x + rnd(-8, 8), 0.5, end.z + rnd(-8, 8), 1.3, rnd(40, 80));
        const camD = this.camera.position.distanceTo(end);
        this.shake = Math.min(3, this.shake + 0.35 / (1 + camD / 250));
      }
    }
    if (this.beamSnd) this.beamSnd.setVol(fade / (1 + this.camera.position.distanceTo(o) / 1200));

    // урон самолёту (расстояние от точки до отрезка)
    if (P.alive) {
      const ap = this.v3.copy(P.pos).sub(o);
      const tproj = clamp(ap.dot(dir), 0, len);
      const closest = this.v2.copy(o).addScaledVector(dir, tproj);
      const dd = closest.distanceTo(P.pos);
      if (dd < 28 + P.spec.bodyR) {
        this._hurtPlayer(32 * dt, 'beam');
        this.fx.spark(P.pos.x, P.pos.y, P.pos.z, 3, 40);
        this.fx.blueBurst(P.pos.x, P.pos.y, P.pos.z, 2, 30);
      }
    }
  }

  // --------------------------------------------------------- получение урона
  _damageMonster(amount, x, y, z) {
    const M = this.monster;
    if (M.hp <= 0 || M.demo) return;
    M.hp = Math.max(0, M.hp - amount);
    M.flash = Math.min(1, M.flash + 0.3);
    const st = this.stats;
    if (!st.firstHit) {
      st.firstHit = true;
      this.radio.say('firstHit', WING, 'Есть попадание! Так держать, он чувствует боль!', { prio: 1, cd: 999 });
    }
    const f = M.hp / M.maxHp;
    const th = st.thr;
    if (f < 0.75 && !th.m75) {
      th.m75 = true;
      this.radio.say('m75', WING, 'Три четверти осталось! Он ранен, продолжаем бить!', { prio: 1, cd: 999 });
    }
    if (f < 0.5 && !th.m50) {
      th.m50 = true;
      this.radio.say('m50', CMD, 'Половина здоровья монстра снята! Он в ярости — стал быстрее и опаснее!', { prio: 2, cd: 999 });
    }
    if (f < 0.25 && !th.m25) {
      th.m25 = true;
      this.radio.say('m25', CMD, 'Монстр на последнем издыхании! Добейте его, борт один!', { prio: 2, cd: 999 });
    }
    if (f < 0.1 && !th.m10) {
      th.m10 = true;
      this.radio.say('m10', WING, 'Ещё немного! Давай, добивай!', { prio: 2, cd: 999 });
    }
    if (M.hp <= 0) this._killMonster();
  }

  _killMonster() {
    const M = this.monster;
    M.dead = true;
    M.hp = 0;
    M.deadT = 0;
    M.state = 'dead';
    M.fallDir = Math.random() < 0.5 ? 1 : -1;
    this._endBeam();
    this.roarWave = null;
    M.glow = 1;
    M.roar = 0.8;
    M.jaw = 1;
    M.walk = 0;
    M.speed = 0;
    const camD = this.camera.position.distanceTo(this.v1.set(M.x, 60, M.z));
    this.audio.roar(1 / (1 + camD / 1500), 3.2, 0.7);
    this.radio.say('mdead', CMD, 'Цель уничтожена! Монстр падает! Отличная работа, борт один!', { prio: 3, cd: 1 });
  }

  _updateMonsterDeath(dt) {
    const M = this.monster;
    const model = this.monModel;
    M.deadT += dt;
    const u = Math.min(1, M.deadT / 4.4);
    const e = u * u;
    const ang = e * 1.5 * M.fallDir;
    model.tilt.rotation.z = ang;
    model.tilt.position.y = -9 * e;
    M.glow = M.deadT < 3.5 ? 0.6 + Math.random() * 0.6 : Math.max(0, 1 - (M.deadT - 3.5) * 0.7);
    M.roar = Math.max(0, 0.8 - M.deadT * 0.2);
    M.jaw = Math.max(0.2, 1 - M.deadT * 0.18);
    M.flash = M.deadT < 3 ? 0.4 + Math.random() * 0.4 : 0;
    this._animateMonster(dt, 0);
    this._updateSpheres();

    // каскад взрывов по телу
    M.expT -= dt;
    if (M.deadT < 4.6 && M.expT <= 0) {
      M.expT = 0.13;
      const hy = rnd(15, 125);
      const side = M.fallDir > 0 ? -1 : 1;
      const sx = -Math.cos(M.heading) * side * -1;
      const px = M.x + Math.cos(M.heading) * (-M.fallDir) * Math.sin(Math.abs(ang)) * hy * 1 + Math.sin(M.heading) * rnd(-20, 30) + sx * 0;
      const pz = M.z + Math.sin(M.heading) * M.fallDir * Math.sin(Math.abs(ang)) * hy + Math.cos(M.heading) * rnd(-20, 30);
      const py = Math.max(5, hy * Math.cos(ang) - 9 * e);
      this.fx.explosion(px, py, pz, rnd(1.8, 3.2));
      this.fx.smokePuff(px, py, pz, 12);
      const camD = this.camera.position.distanceTo(this.v1.set(px, py, pz));
      this.audio.explosion(2, 0.8 / (1 + camD / 350));
      this.shake = Math.min(4, this.shake + 0.5 / (1 + camD / 300));
      this.flash.position.set(px, py, pz);
      this.flash.intensity = 14;
      if (Math.random() < 0.35) this.fx.addFire(px, Math.max(1, py * 0.5), pz, 2, rnd(60, 120));
    }
    if (!M.impacted && u >= 1) {
      M.impacted = true;
      const cx = M.x + Math.cos(M.heading) * -M.fallDir * 55;
      const cz = M.z + Math.sin(M.heading) * M.fallDir * 55;
      this.shake = 5;
      this.audio.explosion(5, 1);
      this.audio.stomp(1);
      this.fx.explosion(cx, 5, cz, 5);
      this.fx.dust(cx, 5, cz, 90, 40, 3);
      this.fx.rings.spawn(this.v1.set(cx, 2, cz), new THREE.Vector3(0, 1, 0), 10, 160, 0, 1.6, 0xffd0a0, 0.6);
      this.city.scorch(cx, cz, 50);
      for (const b of this.city.near(cx, cz, 85)) {
        if (b.state === 'standing') this.city.collapse(b, Math.random() * 0.5, true);
      }
      for (let i = 0; i < 6; i++) this.fx.addFire(cx + rnd(-40, 40), 2, cz + rnd(-40, 40), 2.2, rnd(80, 140));
    }
    if (M.deadT > 7.2 && this.mode === 'play') {
      this.mode = 'ended';
      this.player.auto = true;
      this._finish(true);
    }
  }

  // =========================================================================
  //  СОБЫТИЯ / РАЦИЯ
  // =========================================================================
  _checkEvents(dt) {
    const P = this.player;
    const st = this.stats;
    const pct = P.hp / P.maxHp;
    // мало HP
    if (P.alive && pct < 0.35) {
      P.lowT -= dt;
      if (P.lowT <= 0) {
        P.lowT = 1.4;
        this.audio.alarm();
      }
      this.radio.say('lowhp', CMD, 'Борт один, критические повреждения! Прочность падает! Уходите из зоны огня!', { prio: 3, cd: 28 });
      if (pct < 0.15) this.radio.say('lowhp2', WING, 'Командир, дымит правый двигатель! Ещё одно попадание — и конец!', { prio: 3, cd: 30 });
    }
    // потери города
    const dp = this.city.destroyedPct;
    if (dp > LOSE_CITY_PCT * 0.45 && !st.thr.c20) {
      st.thr.c20 = true;
      this.radio.say('c20', CMD, 'Потери среди гражданских растут! Весь район в огне!', { prio: 2, cd: 999 });
    }
    if (dp > LOSE_CITY_PCT * 0.78 && !st.thr.c35) {
      st.thr.c35 = true;
      this.radio.say('c35', CMD, 'Критично! Ещё немного — и город будет потерян! Бейте по монстру!', { prio: 3, cd: 999 });
    }
    if (dp >= LOSE_CITY_PCT && this.mode === 'play') {
      this.mode = 'ended';
      this.player.auto = true;
      this.radio.say('cityLost', CMD, 'Город потерян... Мегаполис разрушен. Операция провалена.', { prio: 3, cd: 1 });
      this.endTimer = setTimeout(() => this._finish(false, 'city'), 2200);
    }
    // граница
    if (P.boundWarn) this.radio.say('bound', CMD, 'Борт один, вы покидаете зону операции. Вернитесь к городу!', { prio: 2, cd: 25 });
  }

  _finish(win, reason) {
    const e = this.ids;
    const st = this.stats;
    const endEl = e.end;
    endEl.classList.remove('hidden', 'win', 'lose');
    endEl.classList.add(win ? 'win' : 'lose');
    e.hud.classList.add('hidden');
    this.fire1 = this.fire2 = false;
    const intact = Math.max(0, 100 - this.city.destroyedPct);
    if (win) {
      e.endTag.textContent = 'ОПЕРАЦИЯ ЗАВЕРШЕНА';
      e.endTitle.textContent = 'ПОБЕДА!';
      e.endText.textContent =
        intact > 75
          ? 'Монстр повержен, а город почти не пострадал. Вы — герой нации!'
          : 'Монстр повержен. Город понёс потери, но выстоял. Операция выполнена.';
    } else {
      e.endTag.textContent = reason === 'city' ? 'ГОРОД ПАЛ' : 'САМОЛЁТ СБИТ';
      e.endTitle.textContent = 'ПОРАЖЕНИЕ';
      e.endText.textContent =
        reason === 'city'
          ? 'Мегаполис разрушен более чем наполовину. Спасать больше нечего.'
          : 'Ваш самолёт сбит. Монстр продолжает путь к центру города.';
    }
    const m = Math.floor(st.time / 60);
    const s = Math.floor(st.time % 60);
    e.endStats.innerHTML = `
      <span>Время боя <b>${m}:${String(s).padStart(2, '0')}</b></span>
      <span>Здоровье монстра <b>${Math.round((this.monster.hp / this.monster.maxHp) * 100)}%</b></span>
      <span>Город цел на <b>${intact.toFixed(0)}%</b></span>
      <span>Разрушено зданий <b>${this.city.destroyedCount}</b></span>
      <span>Попаданий по цели <b>${st.hits}</b></span>
      <span>Прочность самолёта <b>${Math.max(0, Math.round((this.player.hp / this.player.maxHp) * 100))}%</b></span>`;
    this.audio.setMusic(0.1);
  }

  // =========================================================================
  //  HUD
  // =========================================================================
  _set(key, el, prop, val) {
    if (this._hc[key] !== val) {
      this._hc[key] = val;
      if (prop === 'text') el.textContent = val;
      else if (prop === 'w') el.style.width = val;
    }
  }

  _project(v, out) {
    const p = this.v3.copy(v).project(this.camera);
    const w = this.root.clientWidth;
    const h = this.root.clientHeight;
    out.x = (p.x * 0.5 + 0.5) * w;
    out.y = (-p.y * 0.5 + 0.5) * h;
    out.vis = p.z < 1 && p.z > -1;
    return out;
  }

  _updateHUD(dt) {
    const P = this.player;
    const M = this.monster;
    const I = this.ids;
    const spec = P.spec;
    this._set('spd', I.spd, 'text', String(Math.round(P.speed * 3.6)));
    this._set('alt', I.alt, 'text', String(Math.max(0, Math.round(P.pos.y))));
    const hp = Math.max(0, P.hp / P.maxHp);
    this._set('hullTxt', I.hullTxt, 'text', String(Math.round(hp * 100)));
    this._set('hullFill', I.hullFill, 'w', hp * 100 + '%');
    if (!this._hc.hullCol || this._hc.hullCol !== (hp < 0.35 ? 1 : 0)) {
      this._hc.hullCol = hp < 0.35 ? 1 : 0;
      I.hullFill.style.background = hp < 0.35 ? 'linear-gradient(90deg,#ff3a2a,#ff8a4a)' : '';
    }
    I.lowhp.classList.toggle('hidden', !(hp < 0.35 && P.alive));
    this._set('boost', I.boostFill, 'w', P.energy + '%');

    // оружие
    if (!spec.heavy) {
      this._set('w1n', I.w1name, 'text', 'ПУШКА 30 мм');
      this._set('w1v', I.w1val, 'text', '∞');
      this._set('w2n', I.w2name, 'text', 'РАКЕТЫ');
      this._set('w2v', I.w2val, 'text', String(P.missiles));
      const r = P.missCd > 0 ? 1 - P.missCd / 1.3 : 1;
      this._set('w2b', I.w2bar, 'w', (P.missiles > 0 ? r * 100 : (P.missReload / 4.5) * 100) + '%');
    } else {
      this._set('w1n', I.w1name, 'text', 'ТУРЕЛЬ (АВТО-НАВОДКА)');
      this._set('w1v', I.w1val, 'text', '∞');
      this._set('w2n', I.w2name, 'text', 'АВИАБОМБЫ');
      this._set('w2v', I.w2val, 'text', String(P.bombs));
      const r = P.bombCd > 0 ? 1 - P.bombCd / 3.0 : 1;
      this._set('w2b', I.w2bar, 'w', (P.bombs > 0 ? r * 100 : (P.bombReload / 5.5) * 100) + '%');
    }

    // босс
    const bp = (M.hp / M.maxHp) * 100;
    this._set('bossHp', I.bossHp, 'text', `${Math.ceil(M.hp)} / ${M.maxHp}`);
    this._set('bossFill', I.bossFill, 'w', bp + '%');
    this._set('bossGhost', I.bossGhost, 'w', bp + '%');

    // город
    const intact = Math.max(0, 100 - this.city.destroyedPct);
    this._set('cityPct', I.cityPct, 'text', intact.toFixed(0) + '%');
    this._set('cityFill', I.cityFill, 'w', intact + '%');
    this._set('cityInfo', I.cityInfo, 'text', `Разрушено зданий: ${this.city.destroyedCount}`);
    I.cityFill.style.background = intact < 70 ? (intact < 58 ? 'linear-gradient(90deg,#ff3a2a,#ff8a4a)' : 'linear-gradient(90deg,#ffb02a,#ffe06a)') : '';
    const lim = I.cityFill.parentElement.querySelector('.limit');
    lim.style.left = 100 - LOSE_CITY_PCT + '%';

    // прицел: точка впереди самолёта
    const sp = this._sp || (this._sp = { x: 0, y: 0, vis: false });
    const ahead = this.v1.copy(P.pos).addScaledVector(P.fwd, 600);
    this._project(ahead, sp);
    I.reticle.style.display = sp.vis && P.alive ? 'block' : 'none';
    I.reticle.style.left = sp.x + 'px';
    I.reticle.style.top = sp.y + 'px';
    I.reticle.style.margin = '-22px 0 0 -22px';

    // захват цели
    const lk = I.lock;
    if (this.lockedTarget && !spec.heavy && P.alive) {
      const c = this._monsterCenter(this.v2);
      this._project(c, sp);
      lk.classList.toggle('hidden', !sp.vis);
      lk.style.left = sp.x + 'px';
      lk.style.top = sp.y + 'px';
    } else lk.classList.add('hidden');

    // прицел бомбометания
    const bs = I.bombsight;
    if (spec.heavy && P.alive) {
      const g = 42;
      const disc = P.vel.y * P.vel.y + 2 * g * P.pos.y;
      const t = (P.vel.y + Math.sqrt(disc)) / g;
      const ip = this.v2.set(P.pos.x + P.vel.x * 0.95 * t, 0, P.pos.z + P.vel.z * 0.95 * t);
      this._project(ip, sp);
      bs.classList.toggle('hidden', !sp.vis);
      bs.style.left = sp.x + 'px';
      bs.style.top = sp.y + 'px';
    } else bs.classList.add('hidden');

    // курсор-штурвал
    const st = I.stick;
    const showStick = this.mouseSteer && this.mouse.active && P.alive;
    st.classList.toggle('hidden', !showStick);
    if (showStick) {
      st.style.left = this.mouse.px + 'px';
      st.style.top = this.mouse.py + 'px';
    }

    // предупреждения
    let warn = '';
    if (P.alive) {
      if (this._toastT > 0) {
        warn = this._toastText;
        this._toastT -= dt;
      } else if (P.boundWarn) warn = '⚠ ВОЗВРАТ В ЗОНУ ОПЕРАЦИИ';
      else if (M.state === 'charge' && !M.dead) warn = M.attack === 'beam' ? '⚠ ЭНЕРГЕТИЧЕСКИЙ ЛУЧ — УХОДИ!' : '⚠ РЁВ — УХОДИ В СТОРОНУ!';
      else if (M.state === 'beam') warn = '⚠ ЛУЧ!';
      else if (P.pos.y < 40) warn = '⚠ НИЗКАЯ ВЫСОТА';
    }
    I.warn.classList.toggle('hidden', !warn);
    if (warn) this._set('warnT', I.warn, 'text', warn);

    this._drawRadar();
  }

  _drawRadar() {
    const c = this.ui.radarCanvas;
    const g = c.getContext('2d');
    const P = this.player;
    const M = this.monster;
    const W = c.width;
    const cx = W / 2;
    const R = W / 2 - 4;
    const range = 1200;
    const sc = R / range;
    g.clearRect(0, 0, W, W);
    g.save();
    g.beginPath();
    g.arc(cx, cx, R, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = 'rgba(5,22,12,0.88)';
    g.fillRect(0, 0, W, W);

    const fx = -Math.sin(P.yaw);
    const fz = -Math.cos(P.yaw);
    const rx = Math.cos(P.yaw);
    const rz = -Math.sin(P.yaw);
    const tr = (wx, wz) => {
      const dx = wx - P.pos.x;
      const dz = wz - P.pos.z;
      return [cx + (dx * rx + dz * rz) * sc, cx - (dx * fx + dz * fz) * sc];
    };
    // контур города
    g.beginPath();
    [[-HALF, -HALF], [HALF, -HALF], [HALF, HALF], [-HALF, HALF]].forEach(([x, z], i) => {
      const [sx, sy] = tr(x, z);
      i ? g.lineTo(sx, sy) : g.moveTo(sx, sy);
    });
    g.closePath();
    g.fillStyle = 'rgba(70,140,90,0.22)';
    g.fill();
    g.strokeStyle = 'rgba(120,230,150,0.5)';
    g.lineWidth = 1.5;
    g.stroke();
    // улицы
    g.strokeStyle = 'rgba(100,200,130,0.12)';
    g.lineWidth = 1;
    for (let i = -8; i <= 8; i++) {
      const o = i * 128;
      let a = tr(o, -HALF);
      let b = tr(o, HALF);
      g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
      a = tr(-HALF, o);
      b = tr(HALF, o);
      g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
    }
    // очаги пожара
    g.fillStyle = 'rgba(255,140,40,0.85)';
    for (const f of this.fx.fires) {
      const [sx, sy] = tr(f.x, f.z);
      g.fillRect(sx - 1, sy - 1, 2, 2);
    }
    // дальномерные кольца
    g.strokeStyle = 'rgba(120,255,150,0.25)';
    for (let i = 1; i <= 3; i++) {
      g.beginPath();
      g.arc(cx, cx, (R * i) / 3, 0, Math.PI * 2);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(cx, cx - R); g.lineTo(cx, cx + R);
    g.moveTo(cx - R, cx); g.lineTo(cx + R, cx);
    g.stroke();
    // развёртка
    const sw = (this.time * 2) % (Math.PI * 2);
    const grad = g.createConicGradient ? g.createConicGradient(sw, cx, cx) : null;
    if (grad) {
      grad.addColorStop(0, 'rgba(120,255,150,0.0)');
      grad.addColorStop(0.9, 'rgba(120,255,150,0.0)');
      grad.addColorStop(1, 'rgba(120,255,150,0.28)');
      g.fillStyle = grad;
      g.fillRect(0, 0, W, W);
    }
    // луч монстра
    if (M.beam && M.state === 'beam') {
      const a = tr(M.beam.o.x, M.beam.o.z);
      const b = tr(M.beam.end.x, M.beam.end.z);
      g.strokeStyle = 'rgba(120,200,255,0.9)';
      g.lineWidth = 3;
      g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
    }
    // монстр
    if (!M.dead || M.deadT < 6) {
      let [mx, my] = tr(M.x, M.z);
      const dx = mx - cx;
      const dy = my - cx;
      const dd = Math.hypot(dx, dy);
      const out = dd > R - 8;
      if (out) {
        mx = cx + (dx / dd) * (R - 8);
        my = cx + (dy / dd) * (R - 8);
      }
      const pulse = 4 + Math.sin(this.time * 6) * 1.5;
      g.fillStyle = M.dead ? 'rgba(120,120,120,0.9)' : 'rgba(255,60,40,0.95)';
      g.beginPath();
      g.arc(mx, my, out ? 4 : pulse, 0, Math.PI * 2);
      g.fill();
      if (!out) {
        g.strokeStyle = 'rgba(255,80,50,0.5)';
        g.beginPath();
        g.arc(mx, my, pulse + 6, 0, Math.PI * 2);
        g.stroke();
        // направление
        const hx = Math.sin(M.heading);
        const hz = Math.cos(M.heading);
        const ex = (hx * rx + hz * rz) * 14;
        const ey = -(hx * fx + hz * fz) * 14;
        g.strokeStyle = 'rgba(255,200,120,0.9)';
        g.lineWidth = 2;
        g.beginPath(); g.moveTo(mx, my); g.lineTo(mx + ex, my + ey); g.stroke();
      }
    }
    // самолёт
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(cx, cx - 8);
    g.lineTo(cx + 6, cx + 7);
    g.lineTo(cx, cx + 4);
    g.lineTo(cx - 6, cx + 7);
    g.closePath();
    g.fill();
    g.restore();
    g.strokeStyle = 'rgba(140,255,170,0.8)';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(cx, cx, R, 0, Math.PI * 2);
    g.stroke();
  }

  // =========================================================================
  dispose() {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.endTimer);
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('keydown', this._kd);
    window.removeEventListener('keyup', this._ku);
    window.removeEventListener('mousemove', this._mm);
    window.removeEventListener('mousedown', this._md);
    window.removeEventListener('mouseup', this._mu);
    window.removeEventListener('blur', this._blur);
    this.root.removeEventListener('contextmenu', this._cm);
    this.root.removeEventListener('click', this._click);
    if (this.beamSnd) this.beamSnd.stop();
    this.radio.reset();
    this.audio.setEngine(false, 0, 0, false);
    if (this.audio.ctx) this.audio.ctx.close();
    this.renderer.dispose();
    this.root.innerHTML = '';
  }
}
