// ============================================================================
//  radio.js — «Рация»: текстовые сообщения + озвучка через Web Speech API
//  (русский синтезатор речи). Перед фразой — щелчок тангенты и радиопомехи.
// ============================================================================

export class Radio {
  /**
   * @param {HTMLElement} el  корневой элемент блока рации
   * @param {import('./audio.js').AudioEngine} audio
   */
  constructor(el, audio) {
    this.el = el;
    this.audio = audio;
    this.fromEl = el.querySelector('.radio-from');
    this.textEl = el.querySelector('.radio-text');
    this.stateEl = el.querySelector('.radio-state');
    this.queue = [];
    this.speaking = false;
    this.current = null;
    this.token = 0;
    this.last = {};
    this.voiceOn = true;
    this._typeTimer = null;
    this._voice = null;
    if ('speechSynthesis' in window) {
      // голоса загружаются асинхронно
      window.speechSynthesis.onvoiceschanged = () => this._pickVoice();
      this._pickVoice();
    }
  }

  _pickVoice() {
    try {
      const vs = window.speechSynthesis.getVoices();
      this._voice = vs.find((v) => v.lang && v.lang.toLowerCase().startsWith('ru')) || null;
    } catch (e) {
      this._voice = null;
    }
  }

  reset() {
    this.queue.length = 0;
    this.token++;
    this.speaking = false;
    this.current = null;
    clearInterval(this._typeTimer);
    this.audio.staticOn(false);
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    this.el.classList.remove('active');
    this.stateEl.textContent = 'ЭФИР СВОБОДЕН';
    this.fromEl.textContent = '—';
    this.textEl.textContent = '...';
    this.last = {};
  }

  /**
   * Поставить сообщение в очередь.
   * id — ключ для защиты от спама (cd — перерыв в секундах),
   * prio: 1 — обычное, 2 — важное, 3 — срочное (прерывает текущее).
   */
  say(id, from, text, { prio = 1, cd = 20 } = {}) {
    const now = performance.now() / 1000;
    if (this.last[id] !== undefined && now - this.last[id] < cd) return;
    this.last[id] = now;
    if (prio >= 3) {
      this.queue.length = 0;
      if (this.speaking && this.current && this.current.prio < 3) this._interrupt();
    } else if (this.queue.length >= 3) {
      if (prio < 2) return;
      this.queue.shift();
    }
    this.queue.push({ from, text, prio });
    if (!this.speaking) this._next();
  }

  _interrupt() {
    this.token++;
    clearInterval(this._typeTimer);
    this.audio.staticOn(false);
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    this.speaking = false;
    this.current = null;
  }

  _next() {
    const item = this.queue.shift();
    if (!item) {
      this.el.classList.remove('active');
      this.stateEl.textContent = 'ЭФИР СВОБОДЕН';
      return;
    }
    this.speaking = true;
    this.current = item;
    const token = ++this.token;
    this.el.classList.add('active');
    this.stateEl.textContent = 'ПРИЁМ';
    this.fromEl.textContent = item.from;
    this.textEl.textContent = '';
    this.audio.squelch('open');
    this.audio.staticOn(true);

    // печатная машинка
    const dur = Math.max(2000, item.text.length * 70 + 700);
    let i = 0;
    clearInterval(this._typeTimer);
    const step = Math.max(1, Math.ceil(item.text.length / (dur / 45)));
    this._typeTimer = setInterval(() => {
      i = Math.min(item.text.length, i + step);
      this.textEl.textContent = item.text.slice(0, i);
      if (i >= item.text.length) clearInterval(this._typeTimer);
    }, 45);

    let finished = false;
    const finish = () => {
      if (finished || token !== this.token) return;
      finished = true;
      clearTimeout(fallback);
      clearInterval(this._typeTimer);
      this.textEl.textContent = item.text;
      this.audio.staticOn(false);
      this.audio.squelch('close');
      setTimeout(() => {
        if (token !== this.token) return;
        this.speaking = false;
        this.current = null;
        this._next();
      }, 450);
    };
    const fallback = setTimeout(finish, dur + 3500);

    setTimeout(() => {
      if (token !== this.token) return;
      if (this.voiceOn && 'speechSynthesis' in window && !this.audio.muted) {
        try {
          const u = new SpeechSynthesisUtterance(item.text);
          u.lang = 'ru-RU';
          if (this._voice) u.voice = this._voice;
          u.rate = 1.12;
          u.pitch = /Командование/.test(item.from) ? 0.8 : 1.05;
          u.volume = 0.95;
          u.onend = finish;
          u.onerror = finish;
          window.speechSynthesis.speak(u);
        } catch (e) {
          setTimeout(finish, dur);
        }
      } else {
        setTimeout(finish, dur);
      }
    }, 260);
  }
}
