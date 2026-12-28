// ============================================================================
//  ui.js — разметка меню, HUD, рации, экранов победы/поражения.
// ============================================================================

export function buildUI(root) {
  root.innerHTML = `
    <canvas class="gl"></canvas>

    <!-- ================= ГЛАВНОЕ МЕНЮ ================= -->
    <div class="screen menu" data-id="menu">
      <div class="menu-panel">
        <div class="logo-small">ОПЕРАЦИЯ «СУМЕРКИ»</div>
        <h1>НЕБЕСНЫЙ <span>ЩИТ</span></h1>
        <p class="lead">Гигантский ящер вышел на берег и идёт к центру мегаполиса. Командование поднимает авиацию.
          Уничтожьте монстра — и постарайтесь не разрушить город вместе с ним.</p>

        <div class="cards">
          <div class="card sel" data-plane="fighter">
            <div class="card-tag">ИСТРЕБИТЕЛЬ 5-го ПОКОЛЕНИЯ</div>
            <h2>Су-57</h2>
            <p>Скорость и манёвренность. Скорострельная пушка и самонаводящиеся ракеты.</p>
            <div class="stat"><b>Скорость</b><i><u style="width:92%"></u></i></div>
            <div class="stat"><b>Манёвренность</b><i><u style="width:95%"></u></i></div>
            <div class="stat"><b>Броня</b><i><u style="width:40%"></u></i></div>
            <div class="stat"><b>Огневая мощь</b><i><u style="width:55%"></u></i></div>
            <div class="weap">ЛКМ/ПРОБЕЛ — пушка · ПКМ/E — ракета с самонаведением</div>
          </div>
          <div class="card" data-plane="bomber">
            <div class="card-tag">ТЯЖЁЛЫЙ БОМБАРДИРОВЩИК</div>
            <h2>«Гром»</h2>
            <p>Медленный и массивный. Толстая броня, мощные авиабомбы с огромным радиусом и турель.</p>
            <div class="stat"><b>Скорость</b><i><u style="width:42%"></u></i></div>
            <div class="stat"><b>Манёвренность</b><i><u style="width:28%"></u></i></div>
            <div class="stat"><b>Броня</b><i><u style="width:96%"></u></i></div>
            <div class="stat"><b>Огневая мощь</b><i><u style="width:92%"></u></i></div>
            <div class="weap">ЛКМ/ПРОБЕЛ — турель (авто-наводка) · ПКМ/E — бомба</div>
          </div>
        </div>

        <button class="btn-main" data-act="start">▶ ВЗЛЁТ</button>

        <div class="controls">
          <span><kbd>W</kbd><kbd>S</kbd> / <kbd>↑</kbd><kbd>↓</kbd> тангаж</span>
          <span><kbd>A</kbd><kbd>D</kbd> / <kbd>←</kbd><kbd>→</kbd> поворот</span>
          <span><b>Мышь</b> — штурвал (отклонение от центра)</span>
          <span><kbd>Shift</kbd> форсаж</span>
          <span><kbd>ЛКМ</kbd>/<kbd>Пробел</kbd> огонь</span>
          <span><kbd>ПКМ</kbd>/<kbd>E</kbd> ракета/бомба</span>
          <span><kbd>M</kbd> мышь вкл/выкл · <kbd>I</kbd> инверсия · <kbd>P</kbd> пауза · <kbd>U</kbd> звук · <kbd>V</kbd> голос</span>
        </div>
      </div>
    </div>

    <!-- ================= HUD ================= -->
    <div class="hud hidden" data-id="hud">
      <div class="boss">
        <div class="boss-name">ГОДЗИЛЛА <small data-id="bossHp">8000</small></div>
        <div class="boss-bar"><u data-id="bossFill"></u><s data-id="bossGhost"></s></div>
      </div>

      <div class="city">
        <div class="city-title">ЦЕЛОСТНОСТЬ ГОРОДА <b data-id="cityPct">100%</b></div>
        <div class="city-bar"><u data-id="cityFill"></u><i class="limit"></i></div>
        <div class="city-sub" data-id="cityInfo">Разрушено зданий: 0</div>
      </div>

      <div class="radio" data-id="radio">
        <div class="radio-head">
          <svg viewBox="0 0 24 24" class="radio-ico"><path d="M4 8h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2zm0 0L18 3M7 15a3 3 0 1 0 6 0 3 3 0 0 0-6 0zm9-3h3m-3 3h3m-3 3h3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
          <div class="eq"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
          <div class="radio-meta"><span>РАЦИЯ · 148.35 МГц</span><span class="radio-state">ЭФИР СВОБОДЕН</span></div>
        </div>
        <div class="radio-from">—</div>
        <div class="radio-text">...</div>
        <div class="noise"></div>
      </div>

      <div class="radar-wrap">
        <canvas class="radar" width="200" height="200"></canvas>
        <div class="radar-cap">РАДАР · 1200 м</div>
      </div>

      <div class="flight">
        <div class="gauge"><span>СКОРОСТЬ</span><b data-id="spd">0</b><em>км/ч</em></div>
        <div class="gauge"><span>ВЫСОТА</span><b data-id="alt">0</b><em>м</em></div>
        <div class="gauge hull"><span>ПРОЧНОСТЬ <b data-id="hullTxt">100</b>%</span><div class="bar"><u data-id="hullFill"></u></div></div>
        <div class="gauge"><span>ФОРСАЖ</span><div class="bar blue"><u data-id="boostFill"></u></div></div>
      </div>

      <div class="weapons">
        <div class="wpn"><span data-id="w1name">ПУШКА</span><b data-id="w1val">∞</b></div>
        <div class="wpn"><span data-id="w2name">РАКЕТЫ</span><b data-id="w2val">6</b>
          <div class="bar amber"><u data-id="w2bar"></u></div></div>
      </div>

      <div class="reticle" data-id="reticle"><i></i></div>
      <div class="lock hidden" data-id="lock"><span>ЗАХВАТ</span></div>
      <div class="bombsight hidden" data-id="bombsight"><span>ТОЧКА ПАДЕНИЯ</span></div>
      <div class="stick hidden" data-id="stick"></div>
      <div class="warn hidden" data-id="warn"></div>
      <div class="hitflash" data-id="hitflash"></div>
      <div class="lowhp hidden" data-id="lowhp"></div>
    </div>

    <!-- ================= ПАУЗА ================= -->
    <div class="screen pause hidden" data-id="pause">
      <div class="end-panel"><h1>ПАУЗА</h1>
        <p>Нажмите <kbd>P</kbd> или кнопку, чтобы продолжить.</p>
        <button class="btn-main" data-act="resume">▶ ПРОДОЛЖИТЬ</button></div>
    </div>

    <!-- ================= КОНЕЦ ИГРЫ ================= -->
    <div class="screen end hidden" data-id="end">
      <div class="end-panel">
        <div class="end-tag" data-id="endTag"></div>
        <h1 data-id="endTitle"></h1>
        <p data-id="endText"></p>
        <div class="end-stats" data-id="endStats"></div>
        <div class="end-btns">
          <button class="btn-main" data-act="restart">↻ ЕЩЁ РАЗ</button>
          <button class="btn-sec" data-act="menu">В МЕНЮ</button>
        </div>
      </div>
    </div>
  `;
  const q = (s) => root.querySelector(s);
  const ids = {};
  root.querySelectorAll('[data-id]').forEach((el) => (ids[el.dataset.id] = el));
  return {
    canvas: q('canvas.gl'),
    radarCanvas: q('canvas.radar'),
    ids,
    cards: [...root.querySelectorAll('.card')],
    root,
  };
}
