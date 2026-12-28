// ============================================================================
//  audio.js — процедурный звуковой движок (Web Audio API).
//  Ни одного внешнего файла: все звуки синтезируются осцилляторами и шумом.
// ============================================================================

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.eng = null;
    this.music = null;
    this.staticNode = null;
    this._staticTimer = null;
  }

  /** Инициализация (вызывается по клику пользователя — требование браузеров). */
  init() {
    if (this.ctx) {
      this.ctx.resume && this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());

    this.master = c.createGain();
    this.master.gain.value = 0.9;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 6;
    this.master.connect(comp);
    comp.connect(c.destination);

    this.sfx = c.createGain();
    this.sfx.gain.value = 0.85;
    this.sfx.connect(this.master);

    this.white = this._makeNoise('white');
    this.brown = this._makeNoise('brown');
    this.distCurve = this._makeCurve(5);

    this._startEngine();
    this._startMusic();
    this._startStatic();
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.9;
  }

  // ---------------------------------------------------------------- helpers
  _makeNoise(type) {
    const c = this.ctx;
    const len = c.sampleRate * 3;
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (type === 'brown') {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else d[i] = w;
    }
    return buf;
  }

  _makeCurve(k) {
    const n = 1024;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = Math.tanh(x * k);
    }
    return curve;
  }

  _src(buf, loop = false) {
    const s = this.ctx.createBufferSource();
    s.buffer = buf;
    s.loop = loop;
    return s;
  }

  _ok(vol = 1) {
    return this.ctx && !this.muted && vol > 0.01;
  }

  // ----------------------------------------------------------------- engine
  _startEngine() {
    const c = this.ctx;
    const g = c.createGain();
    g.gain.value = 0;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 500;
    const o1 = c.createOscillator();
    o1.type = 'sawtooth';
    o1.frequency.value = 70;
    const o2 = c.createOscillator();
    o2.type = 'square';
    o2.frequency.value = 35;
    o1.connect(lp);
    o2.connect(lp);
    lp.connect(g);
    g.connect(this.sfx);

    const n = this._src(this.white, true);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900;
    bp.Q.value = 0.6;
    const ng = c.createGain();
    ng.gain.value = 0;
    n.connect(bp);
    bp.connect(ng);
    ng.connect(this.sfx);

    o1.start();
    o2.start();
    n.start();
    this.eng = { g, lp, o1, o2, ng, bp };
  }

  /** Обновление звука двигателя: throttle 0..1, boost 0..1 */
  setEngine(on, throttle, boost, heavy) {
    if (!this.eng || !this.ctx) return;
    const t = this.ctx.currentTime;
    const e = this.eng;
    const base = heavy ? 46 : 68;
    const f = base * (1 + throttle * 0.5 + boost * 0.55);
    e.o1.frequency.setTargetAtTime(f, t, 0.12);
    e.o2.frequency.setTargetAtTime(f / 2, t, 0.12);
    e.lp.frequency.setTargetAtTime(280 + throttle * 600 + boost * 900, t, 0.12);
    e.bp.frequency.setTargetAtTime(700 + boost * 900, t, 0.12);
    e.g.gain.setTargetAtTime(on ? 0.1 + boost * 0.05 : 0, t, 0.25);
    e.ng.gain.setTargetAtTime(on ? 0.04 + throttle * 0.04 + boost * 0.12 : 0, t, 0.25);
  }

  // ------------------------------------------------------------------ music
  _startMusic() {
    const c = this.ctx;
    const g = c.createGain();
    g.gain.value = 0.0;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 260;
    lp.connect(g);
    g.connect(this.master);
    const notes = [55, 82.4, 110, 130.8];
    const oscs = notes.map((f, i) => {
      const o = c.createOscillator();
      o.type = i % 2 ? 'sawtooth' : 'triangle';
      o.frequency.value = f * (1 + (Math.random() - 0.5) * 0.004);
      o.connect(lp);
      o.start();
      return o;
    });
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.07;
    const lg = c.createGain();
    lg.gain.value = 120;
    lfo.connect(lg);
    lg.connect(lp.frequency);
    lfo.start();
    this.music = { g, lp, oscs };
    g.gain.setTargetAtTime(0.06, c.currentTime, 2);
  }

  /** Напряжение музыки (0..1) */
  setMusic(level) {
    if (!this.music) return;
    const t = this.ctx.currentTime;
    this.music.lp.frequency.setTargetAtTime(220 + level * 700, t, 1);
    this.music.g.gain.setTargetAtTime(0.05 + level * 0.06, t, 1);
  }

  // ------------------------------------------------------------------ radio
  _startStatic() {
    const c = this.ctx;
    const n = this._src(this.white, true);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1800;
    bp.Q.value = 1.1;
    const g = c.createGain();
    g.gain.value = 0;
    n.connect(bp);
    bp.connect(g);
    g.connect(this.master);
    n.start();
    this.staticNode = { g, bp };
  }

  /** Радиопомехи на время речи */
  staticOn(on) {
    if (!this.staticNode) return;
    clearInterval(this._staticTimer);
    const c = this.ctx;
    const s = this.staticNode;
    if (!on) {
      s.g.gain.setTargetAtTime(0, c.currentTime, 0.05);
      return;
    }
    this._staticTimer = setInterval(() => {
      const t = c.currentTime;
      s.g.gain.setTargetAtTime(0.015 + Math.random() * 0.045, t, 0.02);
      s.bp.frequency.setTargetAtTime(1200 + Math.random() * 2200, t, 0.03);
    }, 70);
  }

  /** Щелчок тангенты: 'open' / 'close' */
  squelch(kind = 'open') {
    if (!this._ok()) return;
    const c = this.ctx;
    const t = c.currentTime;
    const n = this._src(this.white);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2600;
    bp.Q.value = 0.9;
    const g = c.createGain();
    g.gain.setValueAtTime(0.28, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    n.connect(bp);
    bp.connect(g);
    g.connect(this.master);
    n.start(t, Math.random());
    n.stop(t + 0.2);
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.value = kind === 'open' ? 1250 : 820;
    const og = c.createGain();
    og.gain.setValueAtTime(0.1, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    o.connect(og);
    og.connect(this.master);
    o.start(t);
    o.stop(t + 0.1);
  }

  // -------------------------------------------------------------------- sfx
  gun(vol = 1) {
    if (!this._ok(vol)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const n = this._src(this.white);
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1500 + Math.random() * 900;
    f.Q.value = 0.7;
    const g = c.createGain();
    g.gain.setValueAtTime(0.3 * vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    n.connect(f);
    f.connect(g);
    g.connect(this.sfx);
    n.start(t, Math.random() * 2);
    n.stop(t + 0.09);
    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(170, t);
    o.frequency.exponentialRampToValueAtTime(48, t + 0.07);
    const g2 = c.createGain();
    g2.gain.setValueAtTime(0.35 * vol, t);
    g2.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    o.connect(g2);
    g2.connect(this.sfx);
    o.start(t);
    o.stop(t + 0.1);
  }

  whoosh(vol = 1, dur = 1.2, f0 = 400, f1 = 2400) {
    if (!this._ok(vol)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const n = this._src(this.white);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(f0, t);
    bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35 * vol, t + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    n.connect(bp);
    bp.connect(g);
    g.connect(this.sfx);
    n.start(t, Math.random());
    n.stop(t + dur + 0.1);
  }

  /** Свист падающей бомбы */
  whistle(vol = 1) {
    if (!this._ok(vol)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(1500, t);
    o.frequency.exponentialRampToValueAtTime(420, t + 2.2);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.09 * vol, t + 0.3);
    g.gain.exponentialRampToValueAtTime(0.001, t + 2.3);
    o.connect(g);
    g.connect(this.sfx);
    o.start(t);
    o.stop(t + 2.4);
  }

  explosion(size = 1, vol = 1) {
    if (!this._ok(vol)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const dur = 0.7 + size * 0.7;
    const n = this._src(this.brown, true);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(3200, t);
    lp.frequency.exponentialRampToValueAtTime(110, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.min(1.4, 0.8 * vol * (0.6 + size * 0.3)), t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    n.connect(lp);
    lp.connect(g);
    g.connect(this.sfx);
    n.start(t, Math.random());
    n.stop(t + dur + 0.1);

    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(95, t);
    o.frequency.exponentialRampToValueAtTime(24, t + dur);
    const og = c.createGain();
    og.gain.setValueAtTime(0.9 * vol, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(og);
    og.connect(this.sfx);
    o.start(t);
    o.stop(t + dur + 0.1);
  }

  /** Тяжёлый шаг монстра */
  stomp(vol = 1) {
    if (!this._ok(vol)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(62, t);
    o.frequency.exponentialRampToValueAtTime(20, t + 0.5);
    const g = c.createGain();
    g.gain.setValueAtTime(0.95 * vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    o.connect(g);
    g.connect(this.sfx);
    o.start(t);
    o.stop(t + 0.6);
    const n = this._src(this.brown);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 280;
    const ng = c.createGain();
    ng.gain.setValueAtTime(0.7 * vol, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    n.connect(lp);
    lp.connect(ng);
    ng.connect(this.sfx);
    n.start(t, Math.random());
    n.stop(t + 0.8);
  }

  /** Обвал здания */
  rumble(vol = 1) {
    if (!this._ok(vol)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const n = this._src(this.brown);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 400;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5 * vol, t + 0.3);
    g.gain.exponentialRampToValueAtTime(0.001, t + 2.2);
    n.connect(lp);
    lp.connect(g);
    g.connect(this.sfx);
    n.start(t, Math.random());
    n.stop(t + 2.3);
  }

  /** Рёв монстра */
  roar(vol = 1, dur = 2.4, pitch = 1) {
    if (!this._ok(vol)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const out = c.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(0.9 * vol, t + 0.25);
    out.gain.setValueAtTime(0.9 * vol, t + dur * 0.55);
    out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    out.connect(this.sfx);

    const sh = c.createWaveShaper();
    sh.curve = this.distCurve;
    sh.oversample = '2x';

    const mk = (type, f0, f1, f2) => {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f0 * pitch, t);
      o.frequency.linearRampToValueAtTime(f1 * pitch, t + dur * 0.4);
      o.frequency.linearRampToValueAtTime(f2 * pitch, t + dur);
      return o;
    };
    const o1 = mk('sawtooth', 60, 125, 46);
    const o2 = mk('sawtooth', 61.8, 127, 45);
    const o3 = mk('square', 30, 62, 23);
    const lfo = c.createOscillator();
    lfo.frequency.value = 17;
    const lg = c.createGain();
    lg.gain.value = 11;
    lfo.connect(lg);
    lg.connect(o1.frequency);
    lg.connect(o2.frequency);

    const pre = c.createGain();
    pre.gain.value = 0.5;
    o1.connect(pre);
    o2.connect(pre);
    o3.connect(pre);
    pre.connect(sh);

    // формантные фильтры придают «пасть»
    [[450, 5], [1100, 6], [2300, 4]].forEach(([f, q], i) => {
      const b = c.createBiquadFilter();
      b.type = 'bandpass';
      b.frequency.setValueAtTime(f, t);
      b.frequency.linearRampToValueAtTime(f * (i % 2 ? 0.7 : 1.5), t + dur * 0.5);
      b.frequency.linearRampToValueAtTime(f * 0.8, t + dur);
      b.Q.value = q;
      const bg = c.createGain();
      bg.gain.value = [1, 0.7, 0.3][i];
      sh.connect(b);
      b.connect(bg);
      bg.connect(out);
    });
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 240;
    const lg2 = c.createGain();
    lg2.gain.value = 0.9;
    sh.connect(lp);
    lp.connect(lg2);
    lg2.connect(out);

    const n = this._src(this.brown, true);
    const nf = c.createBiquadFilter();
    nf.type = 'bandpass';
    nf.frequency.value = 380;
    nf.Q.value = 0.8;
    const ng = c.createGain();
    ng.gain.value = 2.2;
    n.connect(nf);
    nf.connect(ng);
    ng.connect(out);

    [o1, o2, o3, lfo, n].forEach((s) => {
      s.start(t);
      s.stop(t + dur + 0.1);
    });
  }

  /** Зарядка луча: нарастающий вой */
  charge(dur = 2.4, vol = 1) {
    if (!this._ok(vol)) return;
    const c = this.ctx;
    const t = c.currentTime;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(70, t);
    o.frequency.exponentialRampToValueAtTime(1100, t + dur);
    const o2 = c.createOscillator();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(140, t);
    o2.frequency.exponentialRampToValueAtTime(2200, t + dur);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(300, t);
    lp.frequency.exponentialRampToValueAtTime(5000, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35 * vol, t + dur * 0.95);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.1);
    o.connect(lp);
    o2.connect(lp);
    lp.connect(g);
    g.connect(this.sfx);
    o.start(t);
    o2.start(t);
    o.stop(t + dur + 0.2);
    o2.stop(t + dur + 0.2);
  }

  /** Непрерывный луч. Возвращает объект с методами setVol/stop */
  beamStart(vol = 1) {
    if (!this._ok(vol)) return { setVol() {}, stop() {} };
    const c = this.ctx;
    const t = c.currentTime;
    const out = c.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(0.5 * vol, t + 0.2);
    out.connect(this.sfx);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1400;
    lp.connect(out);
    const a = c.createOscillator();
    a.type = 'sawtooth';
    a.frequency.value = 55;
    const b = c.createOscillator();
    b.type = 'sawtooth';
    b.frequency.value = 83;
    const trem = c.createOscillator();
    trem.frequency.value = 28;
    const tg = c.createGain();
    tg.gain.value = 0.25;
    const mod = c.createGain();
    mod.gain.value = 0.7;
    trem.connect(tg);
    tg.connect(mod.gain);
    a.connect(mod);
    b.connect(mod);
    mod.connect(lp);
    const n = this._src(this.white, true);
    const nb = c.createBiquadFilter();
    nb.type = 'bandpass';
    nb.frequency.value = 900;
    const ng = c.createGain();
    ng.gain.value = 0.5;
    n.connect(nb);
    nb.connect(ng);
    ng.connect(lp);
    [a, b, trem, n].forEach((s) => s.start(t));
    return {
      setVol: (v) => out.gain.setTargetAtTime(0.5 * v, c.currentTime, 0.1),
      stop: () => {
        const tt = c.currentTime;
        out.gain.cancelScheduledValues(tt);
        out.gain.setTargetAtTime(0.0001, tt, 0.15);
        [a, b, trem, n].forEach((s) => s.stop(tt + 0.8));
      },
    };
  }

  /** Сигнал тревоги (мало HP / предупреждение) */
  alarm() {
    if (!this._ok()) return;
    const c = this.ctx;
    const t = c.currentTime;
    for (let i = 0; i < 2; i++) {
      const o = c.createOscillator();
      o.type = 'square';
      o.frequency.value = i ? 740 : 980;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t + i * 0.16);
      g.gain.exponentialRampToValueAtTime(0.09, t + i * 0.16 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.16 + 0.13);
      o.connect(g);
      g.connect(this.master);
      o.start(t + i * 0.16);
      o.stop(t + i * 0.16 + 0.15);
    }
  }

  click() {
    if (!this._ok()) return;
    const c = this.ctx;
    const t = c.currentTime;
    const o = c.createOscillator();
    o.type = 'square';
    o.frequency.value = 520;
    const g = c.createGain();
    g.gain.setValueAtTime(0.06, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + 0.07);
  }
}
