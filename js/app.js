/* GoTime 主程式：狀態、URL、渲染、搜尋、常用地點、調查規劃 */

const App = (function () {
  const T = (zh, en) => (window.FieldBoxUI ? FieldBoxUI.t(zh, en) : zh);
  const FAV_KEY = 'gotime.favs';
  const COUNTER_URL = 'https://abacus.jasoncameron.dev/hit/gotime-awen-9/live-visits';
  const RADAR_OPACITY = 0.5;    // 固定，不提供調整
  const LINKS = {
    'lnk-qpf': 'https://www.cwa.gov.tw/V8/C/P/QPF.html',
    'lnk-radar': 'https://www.cwa.gov.tw/V8/C/W/OBS_Radar.html',
    'lnk-rain': 'https://watchapp.ncdr.nat.gov.tw/appv2',   // 落雨小幫手（NCDR）
    // 兩個網址皆實測 200：颱風消息、天氣警特報（後者取自 CAP 警報自帶的 web 欄位）
    'lnk-ty': 'https://www.cwa.gov.tw/V8/C/P/Typhoon/TY_NEWS.html',
    'lnk-warn': 'https://www.cwa.gov.tw/V8/C/P/Warning/FIFOWS.html',
  };

  const state = {
    lat: CONFIG.DEFAULT_LAT,
    lon: CONFIG.DEFAULT_LON,
    date: Astro.todayStr(),
  };
  let tidePoint = null, town = null, tideDays = null, tideDay = null;
  let rules = [], lastWindows = [];
  let reqSeq = 0, radarInfo = null;

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const hhmm = (d) => Astro.fmtTime.format(d);
  const WD = ['日', '一', '二', '三', '四', '五', '六'];
  const WD_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const weekdayOf = (ds) => {
    const [y, m, d] = ds.split('-').map(Number);
    const i = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    return T(WD[i], WD_EN[i]);
  };
  // Tide range / point-kind display labels (data values stay zh for classes/matching)
  const rangeLabel = (r) => T(r + '潮', { '大': 'Spring tide', '中': 'Mid tide', '小': 'Neap tide' }[r] || r);
  const rangeShort = (r) => T(r, { '大': 'Spring', '中': 'Mid', '小': 'Neap' }[r] || r);
  const kindLabel = (k) => T(k, { '鄉鎮': 'Township', '漁港': 'Fishing port', '海釣': 'Shore fishing',
    '海水浴場': 'Beach', '潛點': 'Dive site', '衝浪': 'Surf spot' }[k] || k);
  const tideLabel = (t) => T(t, t === '滿潮' ? 'High tide' : 'Low tide');

  function toast(msg, isError) {
    const el = $('toast');
    el.textContent = msg;
    el.className = 'toast show' + (isError ? ' error' : '');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.className = 'toast'; }, 3200);
  }

  let scrollLock = 0;
  let overlayOpener = null;

  function openOverlay(title, html) {
    $('overlay-title').textContent = title;
    $('overlay-body').innerHTML = html;
    if (!$('overlay').classList.contains('show')) {
      overlayOpener = document.activeElement;
      // 鎖住背景捲動，否則在對話框內滾到底會帶動後面的頁面
      scrollLock = window.scrollY;
      document.body.style.top = `-${scrollLock}px`;
      document.body.classList.add('locked');
    }
    $('overlay').classList.add('show');
    $('overlay-close').focus();
  }

  function closeOverlay() {
    if (!$('overlay').classList.contains('show')) return;
    $('overlay').classList.remove('show');
    document.body.classList.remove('locked');
    document.body.style.top = '';
    window.scrollTo(0, scrollLock);
    if (overlayOpener && overlayOpener.focus) overlayOpener.focus();
    overlayOpener = null;
  }

  /* ---------- 造訪次數（沿用 Field-Box 家族的 abacus 計數器） ---------- */

  async function countVisit() {
    try {
      const r = await fetch(COUNTER_URL);
      const j = await r.json();
      const v = Number(j.value);
      $('visits').textContent = isFinite(v) ? v.toLocaleString('en-US') : '—';
    } catch (_) { $('visits').textContent = '—'; }
  }

  /* ---------- URL（可含完整設定） ---------- */

  const b64e = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const b64d = (s) => new TextDecoder().decode(Uint8Array.from(
    atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

  function readURL() {
    const q = new URLSearchParams(location.search);
    const lat = parseFloat(q.get('lat')), lon = parseFloat(q.get('lon'));
    const date = q.get('date');
    if (isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      state.lat = lat; state.lon = lon;
    }
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) state.date = date;
    const s = q.get('s');
    if (s) {
      try {
        const cfg = JSON.parse(b64d(s));
        if (cfg.display) Settings.restore(cfg.display);
        if (Array.isArray(cfg.rules) && cfg.rules.length) { rules = cfg.rules; Plan.save(rules); }
      } catch (_) { /* 連結裡的設定壞掉就忽略，其餘照常 */ }
    }
  }
  const baseParams = () => new URLSearchParams({
    lat: state.lat.toFixed(5), lon: state.lon.toFixed(5), date: state.date,
  });
  const syncURL = () => history.replaceState(null, '', location.pathname + '?' + baseParams());

  function fullShareURL() {
    const q = baseParams();
    q.set('s', b64e(JSON.stringify({ display: Settings.snapshot(), rules })));
    return location.origin + location.pathname + '?' + q;
  }

  /* ---------- 日出/落 ---------- */

  function renderSun() {
    const s = Astro.sun(state.date, state.lat, state.lon);
    const shown = s.rows.filter((r) => {
      if (r.group === 'rise' || r.group === 'set') return true;
      const tw = Settings.TWILIGHTS.find((t) => t.keys.includes(r.key));
      return !tw || Settings.tw(tw.id);
    });
    const row = (r) => {
      const hl = (r.group === 'rise' || r.group === 'set') ? ` hl ${r.group}` : '';
      return `<div class="tr ${r.group}${hl}">
        <span class="lbl"><span class="em">${r.em}</span>${r.label}</span>
        <span class="val">${r.text}${r.note ? `<em>${r.note}</em>` : ''}</span>
      </div>`;
    };
    const cks = Settings.TWILIGHTS.map((t) =>
      `<label class="ck"><input type="checkbox" class="tw-ck" data-id="${t.id}"${Settings.tw(t.id) ? ' checked' : ''}> ${T(t.label, t.labelEn)}</label>`).join('');
    $('sun-body').innerHTML = `
      <div class="tw-row">${cks}</div>
      <div class="table">${shown.map(row).join('')}</div>
      <div class="foot daylen">${T('日長', 'Day length')} ${s.dayLength}</div>`;
    $('sun-body').querySelectorAll('.tw-ck').forEach((ck) => ck.addEventListener('change', () => {
      Settings.setTw(ck.dataset.id, ck.checked);
      renderSun();
    }));
  }

  /* ---------- 月相 ---------- */

  function renderMoon() {
    const m = Astro.moon(state.date, state.lat, state.lon);
    let times;
    if (m.alwaysUp) times = `<div class="tr"><span class="lbl">${T('整日在地平線上', 'Above horizon all day')}</span><span class="val">—</span></div>`;
    else if (m.alwaysDown) times = `<div class="tr"><span class="lbl">${T('整日在地平線下', 'Below horizon all day')}</span><span class="val">—</span></div>`;
    else times = `
      <div class="tr"><span class="lbl"><span class="em">🌘</span>${T('月出', 'Moonrise')}</span><span class="val">${m.rise.text}${m.rise.note ? `<em>${m.rise.note}</em>` : ''}</span></div>
      <div class="tr"><span class="lbl"><span class="em">🌒</span>${T('月落', 'Moonset')}</span><span class="val">${m.set.text}${m.set.note ? `<em>${m.set.note}</em>` : ''}</span></div>`;

    $('moon-body').innerHTML = `
      <div class="moon-row">
        ${Astro.moonSVG(m.phase, 76)}
        <div class="moon-info">
          <div class="phase-name">${m.phaseName}</div>
          <div class="phase-sub">${T(`照度 ${m.illumination}%・${m.waxing ? '盈（漸圓）' : '虧（漸缺）'}`,
            `${m.illumination}% illuminated · ${m.waxing ? 'waxing' : 'waning'}`)}</div>
        </div>
      </div>
      <div class="table">${times}</div>`;
  }

  /** 整月月相：本機計算，年月不受資料範圍限制 */
  function showMoonMonth(ym) {
    const cur = ym || state.date.slice(0, 7);
    const [y, m] = cur.split('-').map(Number);
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    const head = WD.map((w, i) => `<div class="mm-head">${T(w, WD_EN[i])}</div>`).join('');
    let cells = '';
    for (let i = 0; i < lead; i++) cells += '<div class="mm-cell blank"></div>';
    for (let d = 1; d <= daysInMonth; d++) {
      const date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const mo = Astro.moon(date, state.lat, state.lon);
      cells += `<div class="mm-cell${date === state.date ? ' cur' : ''}">
        <div class="mm-d">${d}</div>${Astro.moonSVG(mo.phase, 34)}
        <div class="mm-i">${mo.illumination}%</div>
        <div class="mm-p">${esc(mo.phaseName.replace(/（.*）/, ''))}</div></div>`;
    }
    const thisYear = +Astro.todayStr().slice(0, 4);
    const years = [];
    for (let v = thisYear - 20; v <= thisYear + 20; v++) years.push(v);
    const yOpts = years.map((v) => `<option value="${v}"${v === y ? ' selected' : ''}>${T(v + ' 年', v)}</option>`).join('');
    const mOpts = Array.from({ length: 12 }, (_, i) => i + 1)
      .map((v) => `<option value="${v}"${v === m ? ' selected' : ''}>${T(v + ' 月', ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][v - 1])}</option>`).join('');

    openOverlay(T('月相表', 'Moon calendar'), `
      <div class="mon-bar">
        <button type="button" class="md-btn-out icon-only" id="mm-prev" title="${T('上個月', 'Previous month')}" aria-label="${T('上個月', 'Previous month')}">◀</button>
        <label class="visually-hidden" for="mm-year">${T('年', 'Year')}</label>
        <select id="mm-year">${yOpts}</select>
        <label class="visually-hidden" for="mm-month">${T('月', 'Month')}</label>
        <select id="mm-month">${mOpts}</select>
        <button type="button" class="md-btn-out icon-only" id="mm-next" title="${T('下個月', 'Next month')}" aria-label="${T('下個月', 'Next month')}">▶</button>
        <button type="button" class="md-btn-out" id="mm-today">${T('回到本月', 'Back to this month')}</button>
        <span class="mon-note">${T('月相為本機天文計算，任意年月皆可查詢', 'Computed locally — any month/year works')}</span>
      </div>
      <div class="rule-help">${T('照度為當日正午（臺灣時間）之值；亮面方向依北半球視角，盈相在右、虧相在左。',
        'Illumination is the value at noon Taiwan time; lit side follows the northern-hemisphere view (right while waxing, left while waning).')}</div>
      <div class="moon-month">${head}${cells}</div>`);

    const go = (delta) => {
      const d = new Date(Date.UTC(y, m - 1 + delta, 1));
      showMoonMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
    };
    const pick = () => showMoonMonth(`${$('mm-year').value}-${String($('mm-month').value).padStart(2, '0')}`);
    $('mm-prev').addEventListener('click', () => go(-1));
    $('mm-next').addEventListener('click', () => go(1));
    $('mm-year').addEventListener('change', pick);
    $('mm-month').addEventListener('change', pick);
    $('mm-today').addEventListener('click', () => showMoonMonth(state.date.slice(0, 7)));
  }

  const loadingHTML = () => `<div class="state">${T('載入中…', 'Loading…')}</div>`;
  const errorHTML = (msg, id) =>
    `<div class="state err">${esc(msg)}<br><button type="button" class="md-btn-out" id="${id}" style="margin-top:10px">${T('重試', 'Retry')}</button></div>`;

  /* ---------- 潮汐 ---------- */

  async function renderTide(seq) {
    const body = $('tide-body');
    tidePoint = Geo.nearestTide(state.lat, state.lon);
    if (Settings.on('tide')) body.innerHTML = loadingHTML();
    try {
      tideDays = await CWA.tide(tidePoint.name);
      if (seq !== reqSeq) return;
      tideDay = tideDays.find((d) => d.date === state.date) || null;
      if (!Settings.on('tide')) return;
      const first = tideDays[0].date, last = tideDays[tideDays.length - 1].date;
      const head = `<div class="src">${T('最近潮汐點：', 'Nearest tide point: ')}<b>${esc(tidePoint.name)}</b>
        <span class="kind">${esc(kindLabel(tidePoint.kind))}</span>
        <span class="dist">${T('距', '')} ${tidePoint.dist.toFixed(1)} km${T('', ' away')}</span></div>`;

      if (!tideDay) {
        body.innerHTML = head
          + `<div class="state">${T('此日期無潮汐預報', 'No tide forecast for this date')}<br><small>${T('預報範圍', 'Forecast range')} ${first} ～ ${last}</small></div>`;
      } else {
        const rows = tideDay.times.map((t) => `
          <div class="tr ${t.tide === '滿潮' ? 'high' : 'low'}">
            <span class="lbl"><span class="em">${t.tide === '滿潮' ? '🌊' : '🏖️'}</span>${tideLabel(t.tide)}</span>
            <span class="val">${t.hhmm}<em>${t.cm} cm</em></span></div>`).join('');
        body.innerHTML = head + `
          <div class="tide-meta">
            <span class="range r${tideDay.range}">${rangeLabel(tideDay.range)}</span>
            <span class="lunar">${T('農曆', 'Lunar')} ${esc(tideDay.lunarDate.slice(5))}</span></div>
          <div class="table">${rows}</div>`;
      }
    } catch (e) {
      if (seq !== reqSeq) return;
      tideDay = null; tideDays = null;
      if (Settings.on('tide')) {
        body.innerHTML = errorHTML(e.message, 'tide-retry');
        $('tide-retry').addEventListener('click', () => { const s = ++reqSeq; renderTide(s).then(() => afterTide(s)); });
      }
    }
  }

  /** 整月潮汐：氣象署只提供未來約一個月，全部列出即可，不需選月份 */
  function showTideMonth() {
    if (!tideDays || !tideDays.length) { toast(T('潮汐資料尚未載入', 'Tide data not loaded yet'), true); return; }
    const first = tideDays[0].date, last = tideDays[tideDays.length - 1].date;
    const rows = tideDays.map((d) => {
      const cells = d.times.map((t) =>
        `<span class="t ${t.tide === '滿潮' ? 'high' : 'low'}">${T(t.tide[0], t.tide === '滿潮' ? 'H' : 'L')} ${t.hhmm}<em>${t.cm}</em></span>`).join('');
      return `<tr class="${d.date === state.date ? 'cur' : ''}">
        <td class="d">${d.date.slice(5)}<small>${esc(d.lunarDate.slice(5))}</small></td>
        <td><span class="range r${d.range}">${rangeShort(d.range)}</span></td>
        <td class="times">${cells}</td></tr>`;
    }).join('');
    openOverlay(T(`潮汐表　${tidePoint.name}`, `Tide table — ${tidePoint.name}`), `
      <div class="mon-bar">
        <span class="mon-note">${T(`氣象署潮汐預報涵蓋 ${first} ～ ${last}（共 ${tideDays.length} 天），以下為全部資料`,
          `CWA tide forecast covers ${first} – ${last} (${tideDays.length} days); all data below. Point name is in Chinese as published.`)}</span>
      </div>
      <table class="tide-month">
        <thead><tr><th>${T('日期', 'Date')}</th><th>${T('潮差', 'Range')}</th><th>${T('滿(高)／乾(低)潮時刻與潮高 cm', 'High (H) / low (L) tide times & heights (cm)')}</th></tr></thead>
        <tbody>${rows}</tbody></table>`);
  }

  /* ---------- 雨量與降雨機率 ---------- */

  async function renderRain(seq) {
    if (!Settings.on('rain')) return;
    const body = $('rain-body');
    body.innerHTML = loadingHTML();
    const days = Settings.days();

    // 兩家分開等：Open-Meteo 掛掉只掉雨量層，氣象署機率仍照畫，反之亦然
    const [om, pop] = await Promise.all([
      OpenMeteo.hourly(state.lat, state.lon, state.date, Astro.shiftDate(state.date, days - 1))
        .catch((e) => ({ err: e.message })),
      CWA.popSeries(town, state.date, days).catch((e) => ({ err: e.message })),
    ]);
    if (seq !== reqSeq) return;

    const rainData = om.err ? null : om;
    const popPts = pop.err ? [] : pop;

    if (!rainData && !popPts.length) {
      body.innerHTML = errorHTML(om.err || pop.err || T('雨量資料取得失敗', 'Failed to load rainfall data'), 'rain-retry');
      $('rain-retry').addEventListener('click', () => { const s = ++reqSeq; renderRain(s); });
      return;
    }

    body.innerHTML = `
      <div class="src">${T('雨量座標：', 'Rainfall coordinates: ')}<b>${state.lat.toFixed(4)}, ${state.lon.toFixed(4)}</b>
        <span class="kind">${T('機率預報鄉鎮：', 'Rain-chance township: ')}${esc(town.county)}${esc(town.name)}</span></div>`
      + RainChart.render(rainData, popPts, state.date, days)
      + (rainData ? '' : `<p class="rc-note warn">${T(`雨量層載入失敗（${esc(om.err)}），目前僅顯示氣象署降雨機率。`,
          `Rainfall layer failed to load (${esc(om.err)}); showing CWA rain chance only.`)}</p>`)
      + (popPts.length ? '' : `<p class="rc-note warn">${T(`降雨機率載入失敗（${esc(pop.err || '此日期超出預報範圍')}），目前僅顯示雨量。`,
          `Rain chance failed to load (${esc(pop.err || 'date outside forecast range')}); showing rainfall only.`)}</p>`);
  }

  /* ---------- 天氣預報表 ---------- */

  async function renderForecast(seq) {
    const body = $('multi-body');
    body.innerHTML = loadingHTML();
    const days = Settings.days();
    const dates = [];
    for (let i = 0; i < days; i++) dates.push(Astro.shiftDate(state.date, i));
    try {
      const wdays = await CWA.weatherDays(town, state.date, days);
      if (seq !== reqSeq) return;
      const missing = wdays.length < days;
      body.innerHTML = Forecast.render(dates, wdays, {
        lat: state.lat, lon: state.lon, tideDays,
        show: { sun: Settings.on('sun'), moon: Settings.on('moon'), tide: Settings.on('tide') },
        today: Astro.todayStr(), current: state.date,
      }) + (missing ? `<div class="mx-note">${T('天氣預報僅涵蓋約一週，超出範圍的日期留白；日月與潮汐仍可顯示。',
          'The weather forecast covers about one week; later dates are blank, but sun/moon and tides still show.')}</div>` : '')
        + (window.FieldBoxUI && FieldBoxUI.lang === 'en'
          ? '<div class="mx-note">Weather text, wind direction and place names are CWA source data, shown in Chinese as published.</div>' : '');
    } catch (e) {
      if (seq !== reqSeq) return;
      body.innerHTML = errorHTML(e.message, 'multi-retry');
      $('multi-retry').addEventListener('click', () => { const s = ++reqSeq; renderForecast(s); });
    }
  }

  /* ---------- 雷達回波 ---------- */

  /** 開關的外觀與 aria 狀態一起更新，避免只改了顏色卻沒改語意 */
  function setRadarUI(on, label) {
    const btn = $('radar-btn');
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-checked', on ? 'true' : 'false');
    $('radar-label').textContent = label;
  }

  async function toggleRadar() {
    const btn = $('radar-btn');
    if (Settings.radar()) {
      Settings.setRadar(false);
      GMap.clearRadar(); Radar.dispose(); radarInfo = null;
      setRadarUI(false, T('雷達回波', 'Radar'));
      return;
    }
    btn.disabled = true;
    setRadarUI(false, T('雷達回波（載入中…）', 'Radar (loading…)'));
    try {
      const m = await Radar.meta();
      radarInfo = await Radar.buildOverlay(m);
      GMap.setRadar(radarInfo.url, radarInfo.bounds, RADAR_OPACITY);
      Settings.setRadar(true);
      setRadarUI(true, T(`雷達回波 ${radarInfo.time.slice(11, 16)}`, `Radar ${radarInfo.time.slice(11, 16)}`));
      toast(T('回波圖 ' + radarInfo.time.slice(11, 16) + ' 已疊上地圖（透明度 50%）',
        'Radar image ' + radarInfo.time.slice(11, 16) + ' overlaid on the map (50% opacity)'));
    } catch (e) {
      toast(e.message || T('雷達回波載入失敗', 'Failed to load radar'), true);
      setRadarUI(false, T('雷達回波', 'Radar'));
    } finally { btn.disabled = false; }
  }

  /* ---------- 定量降水預報（氣象署 QPF 圖） ---------- */

  // 氣象署官方 QPF 圖，逐 12 小時涵蓋未來 48 小時。
  // 直接引用原圖不做影像處理 —— 純 <img> 不碰 canvas，所以不需要 CORS
  // （雷達回波要重投影與去背才必須走 fetch→blob，兩者情況不同）。
  const QPF_BASE = 'https://www.cwa.gov.tw/Data/fcst_img/QPF_ChFcstPrecip_12_';
  const QPF_PANELS = [
    { h: 12, label: '0～12 小時', labelEn: '0–12 h' }, { h: 24, label: '12～24 小時', labelEn: '12–24 h' },
    { h: 36, label: '24～36 小時', labelEn: '24–36 h' }, { h: 48, label: '36～48 小時', labelEn: '36–48 h' },
  ];
  const qpfLabel = (p) => T(p.label, p.labelEn);

  function renderQpf(force) {
    if (!Settings.on('qpf')) return;
    const body = $('qpf-body');
    // 全臺共用的圖，與所選日期／地點無關；每張約 400 KB，不該隨每次重繪重新下載
    if (!force && body.dataset.loaded) return;
    body.dataset.loaded = '1';
    // 氣象署一天更新數次，不加參數會拿到快取的舊圖；force 時換新參數，
    // 語言切換重繪則沿用同一參數（走快取，不重抓約 400 KB/張的圖）
    const bust = force === 'lang' && body.dataset.bust ? body.dataset.bust : Date.now();
    body.dataset.bust = bust;
    body.innerHTML = `
      <div class="qpf-grid">${QPF_PANELS.map((p) => `
        <figure class="qpf-item">
          <img src="${QPF_BASE}${p.h}.png?t=${bust}" alt="${T('定量降水預報', 'QPF forecast')} ${qpfLabel(p)}" loading="lazy">
          <figcaption>${qpfLabel(p)}</figcaption>
        </figure>`).join('')}</div>
      <p class="rc-note">${T('中央氣象署定量降水預報原圖，圖上已標示發布時間與有效時間，單位毫米。點圖可放大。',
        'Original CWA QPF images (text on the images is in Chinese as published); issue/valid times are printed on each image, units mm. Tap an image to enlarge.')}</p>`;
    body.querySelectorAll('.qpf-item img').forEach((img, i) => {
      img.addEventListener('click', () => openOverlay(
        T('定量降水預報　', 'QPF forecast — ') + qpfLabel(QPF_PANELS[i]),
        `<img class="qpf-full" src="${img.src}" alt="${T('定量降水預報', 'QPF forecast')} ${qpfLabel(QPF_PANELS[i])}">`));
    });
  }

  /* ---------- 警特報與颱風 ---------- */

  let shownCyclone = null;

  const fmtDT = (s) => String(s || '').replace('T', ' ').slice(0, 16);

  async function renderAlerts(seq) {
    const card = $('card-alert'), banner = $('alert-banner'), body = $('alert-body');
    let warnings = [], hazards = [], relevant = [];
    try {
      const [w, h, cy] = await Promise.all([
        Alerts.typhoonWarning().catch(() => []),
        town ? Alerts.countyHazards(town.county).catch(() => []) : Promise.resolve([]),
        Alerts.cyclones(state.lat, state.lon).catch(() => []),
      ]);
      if (seq !== reqSeq) return;
      warnings = w; hazards = h;
      relevant = cy.filter((c) => Alerts.isRelevant(c));
    } catch (_) {
      if (seq !== reqSeq) return;
    }

    // 沒有任何值得示警的事就整個收起來，平常畫面不受干擾
    if (!warnings.length && !hazards.length && !relevant.length) {
      card.hidden = true; banner.hidden = true;
      GMap.clearTyphoon(); shownCyclone = null;
      return;
    }

    // ---- 紅色橫幅 ----
    const bits = [];
    for (const w of warnings) bits.push(`<b>${esc(w.headline || w.event)}</b>`);
    for (const h of hazards) bits.push(`${esc(town.county)}${esc(h.phenomena)}${esc(h.significance)}`);
    for (const c of relevant) {
      bits.push(c.hit
        ? T(`<b>${esc(c.grade)}${esc(c.name)}</b> 暴風圈${c.hit.hour ? ` ${c.hit.hour} 小時後` : '目前'}可能影響此地`,
            `<b>${esc(c.grade)} ${esc(c.name)}</b> storm circle may affect this place ${c.hit.hour ? `in ${c.hit.hour} h` : 'now'}`)
        : T(`<b>${esc(c.grade)}${esc(c.name)}</b> 預報最近 ${Math.round(c.nearest.dist)} km（${c.nearest.hour} 小時後）`,
            `<b>${esc(c.grade)} ${esc(c.name)}</b> forecast closest ${Math.round(c.nearest.dist)} km (in ${c.nearest.hour} h)`));
    }
    $('alert-banner-text').innerHTML = bits.join('　｜　');
    banner.hidden = false;

    // ---- 卡片 ----
    const parts = [];

    if (warnings.length) {
      parts.push(warnings.map((w) => `
        <div class="al-block warn">
          <div class="al-h">${esc(w.headline || w.event)}
            <span class="al-time">${fmtDT(w.effective)} ${T('發布', 'issued')}</span></div>
          ${w.sections.map((s) => `<div class="al-sec"><b>${esc(s.title)}</b>${esc(s.value)}</div>`).join('')}
        </div>`).join(''));
    }

    if (hazards.length) {
      parts.push(`<div class="al-block hazard">
        <div class="al-h">${T(`${esc(town.county)} 生效中特報`, `Active advisories — ${esc(town.county)}`)}</div>
        ${hazards.map((h) => `<div class="al-haz">
          <span class="al-tag">${esc(h.phenomena)}${esc(h.significance)}</span>
          <span class="al-time">${fmtDT(h.start)} ～ ${fmtDT(h.end)}</span></div>`).join('')}
      </div>`);
    }

    for (const c of relevant) {
      const n = c.now;
      const rows = c.forecast.map((f) => `
        <tr><td class="ty-h">${f.hour}h</td>
          <td>${f.lat}N ${f.lon}E</td>
          <td>${f.wind !== null ? f.wind + ' m/s' : '—'}</td>
          <td>${f.pressure !== null ? f.pressure : '—'}</td>
          <td>${f.r15 !== null ? f.r15 + ' km' : '—'}</td>
          <td class="ty-r70">${f.r70 !== null ? '±' + f.r70 + ' km' : '—'}</td>
          <td class="ty-d">${Math.round(Geo.distance(state.lat, state.lon, f.lat, f.lon))} km</td>
        </tr>`).join('');

      parts.push(`<div class="al-block typhoon">
        <div class="al-h">${esc(c.grade)}　${esc(c.name)}
          <span class="al-sub">${esc(c.intlName)}${c.no ? T('・第 ' + esc(c.no) + ' 號', ' · No. ' + esc(c.no)) : ''}</span>
          <button type="button" class="md-chip ty-focus" data-name="${esc(c.name)}">${T('在地圖上顯示', 'Show on map')}</button></div>
        <div class="ty-now">
          <span>${T('中心', 'Centre')} ${n.lat}N ${n.lon}E</span>
          <span>${T('氣壓', 'Pressure')} ${n.pressure !== null ? n.pressure + ' hPa' : '—'}</span>
          <span>${T('近中心最大風速', 'Max wind near centre')} ${n.wind !== null ? n.wind + ' m/s' : '—'}</span>
          <span>${T('陣風', 'Gusts')} ${n.gust !== null ? n.gust + ' m/s' : '—'}</span>
          <span>${T('七級風半徑', 'Beaufort-7 radius')} ${n.r15 !== null ? n.r15 + ' km' : '—'}</span>
          <span>${T('十級風半徑', 'Beaufort-10 radius')} ${n.r25 !== null ? n.r25 + ' km' : '—'}</span>
        </div>
        ${n.movePred ? `<div class="ty-move">${esc(n.movePred)}</div>` : ''}
        <div class="ty-impact${c.hit ? ' hit' : ''}">
          ${c.hit
            ? T(`⚠ 七級風暴風圈${c.hit.hour ? ` 約 ${c.hit.hour} 小時後` : '目前'}可能涵蓋此地點（中心距 ${Math.round(c.hit.dist)} km、半徑 ${c.hit.r15} km）`,
                `⚠ The Beaufort-7 storm circle may cover this place ${c.hit.hour ? `in about ${c.hit.hour} h` : 'now'} (centre ${Math.round(c.hit.dist)} km away, radius ${c.hit.r15} km)`)
            : T(`目前距此地點 ${Math.round(c.nowDist)} km；預報最近 ${Math.round(c.nearest.dist)} km，發生在 ${c.nearest.hour} 小時後`,
                `Currently ${Math.round(c.nowDist)} km from this place; forecast closest ${Math.round(c.nearest.dist)} km in ${c.nearest.hour} h`)}
        </div>
        <div class="ty-scroll"><table class="ty-tab">
          <thead><tr><th>${T('時距', 'Lead')}</th><th>${T('中心位置', 'Centre')}</th><th>${T('風速', 'Wind')}</th><th>${T('氣壓 hPa', 'Pressure hPa')}</th>
            <th>${T('七級風半徑', 'Bft-7 radius')}</th><th>${T('70% 機率半徑', '70% prob. radius')}</th><th>${T('距此地', 'Distance')}</th></tr></thead>
          <tbody>${rows}</tbody></table></div>
      </div>`);
    }

    parts.push(`<div class="al-note">${T(
      '路徑與暴風圈為預報值，時間越遠誤差越大；「70% 機率半徑」表示中心有 70% 機率落在該範圍內，中心線只是最可能位置。實際請以中央氣象署發布為準。',
      'Track and storm circles are forecasts; error grows with lead time. The 70% probability radius means a 70% chance the centre falls inside it — the centre line is only the most likely position. Follow CWA releases for authoritative information. Warning/advisory text above is CWA source data in Chinese as published.')}</div>`);

    body.innerHTML = parts.join('');
    card.hidden = false;

    // 地圖上畫最接近的那個颱風
    const first = relevant[0] || null;
    if (first) { GMap.setTyphoon(first); shownCyclone = first; }
    else { GMap.clearTyphoon(); shownCyclone = null; }

    body.querySelectorAll('.ty-focus').forEach((b) => b.addEventListener('click', () => {
      const c = relevant.find((x) => x.name === b.dataset.name);
      if (!c) return;
      GMap.setTyphoon(c); shownCyclone = c; GMap.fitTyphoon(c);
      document.getElementById('map').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }));
  }

  /* ---------- 調查規劃 ---------- */

  function planContext() {
    return {
      date: state.date, lat: state.lat, lon: state.lon,
      sun: Astro.sun(state.date, state.lat, state.lon),
      moon: Astro.moon(state.date, state.lat, state.lon),
      tideDay,
    };
  }

  /** 算出目前日期的所有時段（同時填入 lastWindows 供匯出） */
  function computeWindows() {
    const ctx = planContext();
    lastWindows = [];
    return rules.map((rule) => {
      const { windows, reason } = Plan.apply(rule, ctx);
      const items = windows.map((w) => {
        const idx = lastWindows.length;
        lastWindows.push({ rule, start: w.start, end: w.end });
        return { idx, start: w.start, end: w.end };
      });
      return { rule, items, reason };
    });
  }

  const durText = (a, b) => {
    const mins = Math.round((b - a) / 60000);
    return `${Math.floor(mins / 60)}h${String(mins % 60).padStart(2, '0')}`;
  };

  /** 右上面板的摘要 */
  function renderPlanSummary() {
    const blocks = computeWindows().map(({ rule, items, reason }) => {
      if (!items.length) {
        return `<div class="ps-rule"><span class="ps-name">${esc(rule.name)}</span>
          <span class="ps-def">${esc(Plan.ruleText(rule))}</span>
          <div class="ps-none err">⚠ ${esc(reason || T('無可用時段', 'No usable window'))}</div></div>`;
      }
      const lines = items.map((w) => {
        const cross = Astro.fmtDate.format(w.end) !== Astro.fmtDate.format(w.start);
        return `<div><span class="ps-time">${hhmm(w.start)} – ${hhmm(w.end)}</span>${cross ? `<span class="ps-dur">${T('翌日', 'next day')}</span>` : ''}
          <span class="ps-dur">${durText(w.start, w.end)}</span></div>`;
      }).join('');
      return `<div class="ps-rule"><span class="ps-name">${esc(rule.name)}</span>
        <span class="ps-def">${esc(Plan.ruleText(rule))}</span>${lines}
        ${reason ? `<div class="ps-warn">${esc(reason)}</div>` : ''}</div>`;
    }).join('');
    $('plan-summary').innerHTML =
      `<div class="ps-title">${T(`${state.date.replace(/-/g, '/')}〈週${weekdayOf(state.date)}〉開工吉時：`,
        `${state.date.replace(/-/g, '/')} (${weekdayOf(state.date)}) survey windows:`)}</div>${blocks}`;
  }

  /* ---------- 規則編輯器 ---------- */

  function resultHTML() {
    const ctx = planContext();
    const place = town ? town.county + town.name : `${state.lat.toFixed(4)}, ${state.lon.toFixed(4)}`;
    const sunRow = (k) => (ctx.sun.rows.find((r) => r.key === k) || {}).text || '—';
    const tideTxt = ctx.tideDay
      ? ctx.tideDay.times.map((t) => `${tideLabel(t.tide)} ${t.hhmm}(${t.cm}cm)`).join(T('、', ', '))
      : T('無潮汐資料', 'No tide data');
    const desc = [
      T(`日出 ${sunRow('sunrise')}　日落 ${sunRow('sunset')}`, `Sunrise ${sunRow('sunrise')}  Sunset ${sunRow('sunset')}`),
      T(`月相 ${ctx.moon.phaseName}（照度 ${ctx.moon.illumination}%）`,
        `Moon: ${ctx.moon.phaseName} (${ctx.moon.illumination}% illuminated)`),
      T(`潮汐（${tidePoint ? tidePoint.name : '—'}）：${tideTxt}`,
        `Tides (${tidePoint ? tidePoint.name : '—'}): ${tideTxt}`),
      T(`座標 ${state.lat.toFixed(5)}, ${state.lon.toFixed(5)}`,
        `Coordinates ${state.lat.toFixed(5)}, ${state.lon.toFixed(5)}`),
      T('— 由 GoTime 開工吉時產生', '— Generated by GoTime'),
    ].join('\n');

    const blocks = computeWindows().map(({ rule, items, reason }) => {
      if (!items.length) {
        return `<div class="plan-rule"><div class="plan-head"><b>${esc(rule.name)}</b>
          <span class="plan-def">${esc(Plan.ruleText(rule))}</span></div>
          <div class="plan-none err">⚠ ${esc(reason || T('無可用時段', 'No usable window'))}</div></div>`;
      }
      const lines = items.map((w) => {
        const cross = Astro.fmtDate.format(w.end) !== Astro.fmtDate.format(w.start);
        const url = Plan.gcalURL(
          { title: `${rule.name}　${place}`, start: w.start, end: w.end, desc },
          { lat: state.lat, lon: state.lon, place });
        return `<div class="plan-win">
          <span class="win-time">${hhmm(w.start)} – ${hhmm(w.end)}${cross ? `<em>${T('翌日', 'next day')}</em>` : ''}</span>
          <span class="win-dur">${durText(w.start, w.end)}</span>
          <span style="flex:1"></span>
          <a class="md-btn-out gcal" href="${esc(url)}" target="_blank" rel="noopener">${T('加入 Google 日曆', 'Add to Google Calendar')}</a>
        </div>`;
      }).join('');
      return `<div class="plan-rule"><div class="plan-head"><b>${esc(rule.name)}</b>
        <span class="plan-def">${esc(Plan.ruleText(rule))}</span></div>${lines}
        ${reason ? `<div class="plan-none err">⚠ ${esc(reason)}</div>` : ''}</div>`;
    }).join('');

    return `<div class="src">${T(`${state.date.replace(/-/g, '/')}〈週${weekdayOf(state.date)}〉${esc(place)} 的開工時間`,
      `Survey windows for ${esc(place)} on ${state.date.replace(/-/g, '/')} (${weekdayOf(state.date)})`)}</div>
      <div id="plan-result">${blocks}</div>`;
  }

  /** 正負號改用下拉，數字欄只填絕對值 */
  function sideEditor(side, r) {
    const opts = Plan.ANCHORS.map((a) =>
      `<option value="${a.id}"${a.id === r.anchor ? ' selected' : ''}>${Plan.anchorLabel(a.id)}</option>`).join('');
    const timeInput = Plan.isFixed(r.anchor)
      ? `<input type="time" class="r-${side}t" value="${esc(r.time || '06:00')}">` : '';
    const neg = r.offset < 0;
    return `<select class="r-${side}a">${opts}</select>${timeInput}
      <select class="r-${side}s sign-in">
        <option value="1"${neg ? '' : ' selected'}>＋</option>
        <option value="-1"${neg ? ' selected' : ''}>－</option>
      </select>
      <input type="number" min="0" step="5" class="r-${side}o off-in" value="${Math.abs(r.offset)}"><span>${T('分', 'min')}</span>`;
  }

  function showRuleEditor() {
    const rows = rules.map((r, i) => `
      <div class="rule-row" data-i="${i}">
        <input type="text" class="r-name" value="${esc(r.name)}" placeholder="${T('規則名稱', 'Rule name')}" aria-label="${T('規則名稱', 'Rule name')}">
        <div class="r-line"><span>${T('起', 'From')}</span>${sideEditor('s', r.start)}</div>
        <div class="r-line"><span>${T('訖', 'To')}</span>${sideEditor('e', r.end)}</div>
        <button type="button" class="r-del" data-i="${i}" title="${T('刪除', 'Delete')}" aria-label="${T('刪除', 'Delete')}">✕</button>
      </div>`).join('');

    openOverlay(T('調查規劃', 'Plan surveys'), `
      <h4 class="ov-h">${T('開工時間', 'Survey windows')}</h4>
      <div id="result-area">${resultHTML()}</div>

      <h4 class="ov-h">${T('規則設定', 'Rules')}</h4>
      <div class="rule-help">
        ${T('錨點選「指定時刻」可直接設定幾點到幾點，仍可再 ± 分鐘微調；其餘錨點以分鐘偏移，負數代表提前。起訖選同一個潮汐錨點時，會依當日各潮次分別產生時段。',
          'Choose “Fixed time” as an anchor to set exact clock times (still adjustable by ± minutes); other anchors take a minute offset, negative meaning earlier. If start and end use the same tide anchor, one window is generated per tide that day.')}
        ${Plan.storageOK() ? '' : `<br><b>${T('目前無法使用瀏覽器儲存（隱私模式？），修改不會保留。',
          'Browser storage is unavailable (private mode?); changes will not be kept.')}</b>`}
      </div>
      <div class="preset-row">
        <button type="button" class="md-btn-out fav-toggle" id="set-toggle">
          <span>${T('規劃方案', 'Saved plans')}</span><svg viewBox="0 0 24 24"><path d="M7 10l5 5 5-5z"/></svg>
        </button>
        <button type="button" class="md-btn-out" id="set-add">${T('★ 存成方案', '★ Save as plan')}</button>
      </div>
      <div class="preset-menu" id="set-menu"></div>
      <div id="rule-list">${rows}</div>
      <div class="rule-foot">
        <button type="button" class="md-btn-out" id="rule-add">${T('新增規則', 'Add rule')}</button><span style="flex:1"></span>
        <button type="button" class="md-btn-out" id="rule-reset">${T('回復預設', 'Restore defaults')}</button>
        <button type="button" class="md-btn-fill" id="rule-save">${T('計算開工時間', 'Compute windows')}</button>
      </div>`);
    bindRuleEditor();
  }

  function bindRuleEditor() {
    const box = $('overlay-body');
    box.querySelectorAll('.r-sa, .r-ea').forEach((sel) => {
      sel.addEventListener('change', () => { collectRules(); refreshRuleRows(); });
    });
    box.querySelectorAll('.r-del').forEach((b) => b.addEventListener('click', () => {
      collectRules(); rules.splice(+b.dataset.i, 1); refreshRuleRows();
    }));
    $('rule-add').addEventListener('click', () => {
      collectRules();
      rules.push({ id: 'r' + Date.now(), name: T('新規則', 'New rule'),
        start: { anchor: 'sunrise', offset: 0 }, end: { anchor: 'sunset', offset: 0 } });
      refreshRuleRows();
    });
    $('rule-reset').addEventListener('click', () => {
      rules = Plan.clone(Plan.DEFAULTS); refreshRuleRows(); recalc();
    });
    $('rule-save').addEventListener('click', () => {
      collectRules();
      if (!rules.length) rules = Plan.clone(Plan.DEFAULTS);
      Plan.save(rules);
      recalc();
      toast(T('已重新計算開工時間', 'Survey windows recomputed'));
    });
    $('set-toggle').addEventListener('click', (e) => {
      e.stopPropagation(); $('set-menu').classList.toggle('show');
    });
    $('set-add').addEventListener('click', saveRuleSet);
    renderRuleSets();
  }

  /** 只重繪規則列與方案（不動結果區），保留覆蓋層開著 */
  function refreshRuleRows() {
    const rows = rules.map((r, i) => `
      <div class="rule-row" data-i="${i}">
        <input type="text" class="r-name" value="${esc(r.name)}" placeholder="${T('規則名稱', 'Rule name')}" aria-label="${T('規則名稱', 'Rule name')}">
        <div class="r-line"><span>${T('起', 'From')}</span>${sideEditor('s', r.start)}</div>
        <div class="r-line"><span>${T('訖', 'To')}</span>${sideEditor('e', r.end)}</div>
        <button type="button" class="r-del" data-i="${i}" title="${T('刪除', 'Delete')}" aria-label="${T('刪除', 'Delete')}">✕</button>
      </div>`).join('');
    $('rule-list').innerHTML = rows;
    const box = $('overlay-body');
    box.querySelectorAll('.r-sa, .r-ea').forEach((sel) => {
      sel.addEventListener('change', () => { collectRules(); refreshRuleRows(); });
    });
    box.querySelectorAll('.r-del').forEach((b) => b.addEventListener('click', () => {
      collectRules(); rules.splice(+b.dataset.i, 1); refreshRuleRows();
    }));
  }

  /** 重新計算並就地更新「開工時間」與右上摘要（不關閉畫面） */
  function recalc() {
    const area = $('result-area');
    if (area) area.innerHTML = resultHTML();
    renderPlanSummary();
  }

  function collectRules() {
    const out = [];
    document.querySelectorAll('.rule-row').forEach((row, i) => {
      const q = (c) => row.querySelector(c);
      const side = (a, t, o, sg) => {
        const anchor = q(a).value;
        const mag = Math.abs(parseInt(q(o) ? q(o).value : '0', 10) || 0);
        const sign = q(sg) && q(sg).value === '-1' ? -1 : 1;
        const s = { anchor, offset: mag * sign };
        if (Plan.isFixed(anchor)) s.time = (q(t) && q(t).value) || '06:00';
        return s;
      };
      out.push({
        id: rules[i] ? rules[i].id : 'r' + Date.now() + i,
        name: q('.r-name').value.trim() || T('未命名規則', 'Untitled rule'),
        start: side('.r-sa', '.r-st', '.r-so', '.r-ss'),
        end: side('.r-ea', '.r-et', '.r-eo', '.r-es'),
      });
    });
    rules = out;
  }

  /* ---------- 規劃方案（整組規則的最愛） ---------- */

  function renderRuleSets() {
    const sets = Plan.loadSets();
    const menu = $('set-menu');
    if (!menu) return;
    menu.innerHTML = sets.length
      ? sets.map((s, i) => `
        <div class="fav-item">
          <button type="button" class="fav-pick" data-i="${i}">${esc(s.name)}<small>${T(`${s.rules.length} 條規則`, `${s.rules.length} rules`)}</small></button>
          <button type="button" class="fav-x" data-i="${i}" title="${T('刪除', 'Delete')}" aria-label="${T('刪除', 'Delete')}">✕</button>
        </div>`).join('')
      : `<div class="fav-empty">${T('尚無方案，按「★ 存成方案」把目前這組規則存起來。',
          'No saved plans yet — use “★ Save as plan” to store this rule set.')}</div>`;

    menu.querySelectorAll('.fav-pick').forEach((b) => b.addEventListener('click', () => {
      const s = Plan.loadSets()[+b.dataset.i];
      menu.classList.remove('show');
      if (!s) return;
      rules = Plan.clone(s.rules);
      Plan.save(rules);
      refreshRuleRows(); recalc();
      toast(T(`已套用方案「${s.name}」`, `Applied plan “${s.name}”`));
    }));
    menu.querySelectorAll('.fav-x').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      const list = Plan.loadSets();
      const [rm] = list.splice(+b.dataset.i, 1);
      Plan.saveSets(list); renderRuleSets();
      toast(T(`已刪除方案「${rm.name}」`, `Deleted plan “${rm.name}”`));
    }));
  }

  /**
   * 就地輸入名稱的小浮層。
   * 不用 window.prompt——部分瀏覽器（尤其對話框內或已封鎖彈出視窗時）會直接無視它，
   * 導致「★ 存成方案」按了沒反應。
   */
  function askName(hostEl, defVal, onOk) {
    document.querySelectorAll('.name-pop').forEach((e) => e.remove());
    const pop = document.createElement('div');
    pop.className = 'name-pop';
    pop.innerHTML = `<input type="text" class="np-in" value="${esc(defVal)}" maxlength="30">
      <button type="button" class="md-btn-fill np-ok">${T('確定', 'OK')}</button>
      <button type="button" class="md-btn-out np-cancel">${T('取消', 'Cancel')}</button>`;
    const host = hostEl.closest('.preset-row') || hostEl.closest('.loc-row') || hostEl.parentNode;
    host.parentNode.insertBefore(pop, host.nextSibling);
    const input = pop.querySelector('.np-in');
    input.focus(); input.select();
    const close = () => pop.remove();
    const ok = () => { const v = input.value.trim(); close(); onOk(v || defVal); };
    pop.querySelector('.np-ok').addEventListener('click', ok);
    pop.querySelector('.np-cancel').addEventListener('click', close);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); ok(); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
    });
    pop.addEventListener('click', (e) => e.stopPropagation());
  }

  function saveRuleSet() {
    collectRules();
    askName($('set-add'), T('我的調查方案', 'My survey plan'), (name) => {
      const list = Plan.loadSets();
      list.push({ name, rules: Plan.clone(rules) });
      if (!Plan.saveSets(list)) { toast(T('無法寫入瀏覽器儲存', 'Could not write to browser storage'), true); return; }
      renderRuleSets();
      toast(T(`已存成方案「${name}」`, `Saved as plan “${name}”`));
    });
  }

  /* ---------- 分享 ---------- */

  /** 給 Share 模組的統一資料包 */
  function shareData() {
    const ctx = planContext();
    const sunRow = (k) => (ctx.sun.rows.find((r) => r.key === k) || {}).text || '—';
    return {
      date: state.date, weekday: weekdayOf(state.date),
      place: town ? town.county + town.name : `${state.lat.toFixed(4)}, ${state.lon.toFixed(4)}`,
      lat: state.lat, lon: state.lon,
      blocks: computeWindows(),
      sunrise: sunRow('sunrise'), sunset: sunRow('sunset'),
      moonName: ctx.moon.phaseName, moonIllum: ctx.moon.illumination,
      tide: ctx.tideDay, tideName: tidePoint ? tidePoint.name : '—',
      hhmm, dur: durText,
    };
  }

  function exportICS() {
    const d = shareData();
    const events = [];
    for (const b of d.blocks) {
      for (const w of b.items) {
        events.push({
          title: `${b.rule.name}　${d.place}`, start: w.start, end: w.end,
          desc: [T(`日出 ${d.sunrise}　日落 ${d.sunset}`, `Sunrise ${d.sunrise}  Sunset ${d.sunset}`),
            T(`月相 ${d.moonName}（照度 ${d.moonIllum}%）`, `Moon: ${d.moonName} (${d.moonIllum}% illuminated)`),
            T(`座標 ${d.lat.toFixed(5)}, ${d.lon.toFixed(5)}`, `Coordinates ${d.lat.toFixed(5)}, ${d.lon.toFixed(5)}`),
            T('— 由 GoTime 開工吉時產生', '— Generated by GoTime')].join('\n'),
        });
      }
    }
    if (!events.length) { toast(T('目前沒有可匯出的時段', 'No windows to export right now'), true); return; }
    Share.downloadText(Share.buildICS(events, { lat: d.lat, lon: d.lon, place: d.place }),
      `gotime-${state.date}-${d.place}.ics`);
    toast(T(`已匯出 ${events.length} 個時段，到 Google 日曆「設定 → 匯入」即可一次加入`,
      `Exported ${events.length} windows — import them in Google Calendar via Settings → Import`));
  }

  async function copyText(txt, okMsg) {
    try { await navigator.clipboard.writeText(txt); toast(okMsg); }
    catch (_) {
      openOverlay(T('複製內容', 'Copy manually'), `<div class="rule-help">${T('瀏覽器不允許自動複製，請手動選取複製：',
        'The browser blocked automatic copying — select and copy manually:')}</div>
        <textarea class="share-box" rows="14" readonly>${esc(txt)}</textarea>`);
      const ta = document.querySelector('.share-box');
      if (ta) { ta.focus(); ta.select(); }
    }
  }

  /* ---------- 常用地點 ---------- */

  const loadFavs = () => { try { return JSON.parse(localStorage.getItem(FAV_KEY)) || []; } catch (_) { return []; } };
  const saveFavs = (f) => { try { localStorage.setItem(FAV_KEY, JSON.stringify(f)); return true; } catch (_) { return false; } };

  function renderFavs() {
    const favs = loadFavs();
    const menu = $('fav-menu');
    menu.innerHTML = favs.length
      ? favs.map((f, i) => `
        <div class="fav-item">
          <button type="button" class="fav-pick" data-i="${i}">${esc(f.name)}</button>
          <button type="button" class="fav-x" data-i="${i}" title="${T('刪除', 'Delete')}" aria-label="${T('刪除', 'Delete')}">✕</button>
        </div>`).join('')
      : `<div class="fav-empty">${T('尚無常用地點，按「★ 加入」把目前位置存起來。',
          'No saved places yet — use “★ Save” to store the current location.')}</div>`;

    menu.querySelectorAll('.fav-pick').forEach((b) => b.addEventListener('click', () => {
      const f = loadFavs()[+b.dataset.i];
      menu.classList.remove('show');
      if (f) { $('fav-current').textContent = f.name; setLocation(f.lat, f.lon, true); }
    }));
    menu.querySelectorAll('.fav-x').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      const list = loadFavs();
      const [removed] = list.splice(+b.dataset.i, 1);
      saveFavs(list); renderFavs();
      if ($('fav-current').textContent === removed.name) $('fav-current').textContent = T('常用地點', 'Saved places');
      toast(T(`已刪除「${removed.name}」`, `Deleted “${removed.name}”`));
    }));
  }

  function addFav() {
    const suggested = town ? town.county + town.name : `${state.lat.toFixed(3)}, ${state.lon.toFixed(3)}`;
    askName($('fav-add'), suggested, (name) => {
      const favs = loadFavs();
      favs.push({ name, lat: state.lat, lon: state.lon });
      if (!saveFavs(favs)) { toast(T('無法寫入瀏覽器儲存', 'Could not write to browser storage'), true); return; }
      renderFavs();
      $('fav-current').textContent = name;
      toast(T(`已加入常用「${name}」`, `Saved place “${name}”`));
    });
  }

  /* ---------- 搜尋 ---------- */

  let sugItems = [], sugActive = -1;

  function showSuggest(items, note) {
    sugItems = items; sugActive = -1;
    const box = $('suggest');
    if (!items.length && !note) { hideSuggest(); return; }
    box.innerHTML = (note ? `<div class="sug-note">${esc(note)}</div>` : '')
      + items.map((it, i) => `<div class="sug-item" role="option" data-i="${i}">
          <span class="sug-label">${esc(it.label)}</span>
          <span class="sug-sub">${esc(it.sub || '')}</span></div>`).join('');
    box.classList.add('show');
    $('coord-input').setAttribute('aria-expanded', 'true');
    box.querySelectorAll('.sug-item').forEach((el) => {
      el.addEventListener('mousedown', (e) => { e.preventDefault(); pickSuggest(+el.dataset.i); });
    });
  }

  function hideSuggest() {
    $('suggest').classList.remove('show');
    $('coord-input').setAttribute('aria-expanded', 'false');
    sugItems = []; sugActive = -1;
  }

  function pickSuggest(i) {
    const it = sugItems[i];
    if (!it) return;
    $('coord-input').value = '';
    hideSuggest();
    setLocation(it.lat, it.lon, true);
    toast(T(`已移至 ${it.label}${it.sub ? '（' + it.sub + '）' : ''}`,
      `Moved to ${it.label}${it.sub ? ' (' + it.sub + ')' : ''}`));
  }

  function moveSuggest(delta) {
    if (!sugItems.length) return;
    sugActive = (sugActive + delta + sugItems.length) % sugItems.length;
    $('suggest').querySelectorAll('.sug-item').forEach((el, i) => el.classList.toggle('on', i === sugActive));
  }

  const COORD_RE = /^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*$/;

  async function submitSearch() {
    const q = $('coord-input').value.trim();
    if (!q) return;
    if (sugActive >= 0) { pickSuggest(sugActive); return; }
    const m = q.match(COORD_RE);
    if (m) {
      const lat = parseFloat(m[1]), lon = parseFloat(m[2]);
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) { toast(T('座標超出範圍', 'Coordinates out of range'), true); return; }
      hideSuggest(); $('coord-input').value = '';
      setLocation(lat, lon, true);
      return;
    }
    const local = Geo.suggest(q, 5);
    if (local.length && local[0].label === q) { sugItems = local; pickSuggest(0); return; }
    showSuggest([], T('搜尋中…', 'Searching…'));
    try {
      const res = await Geo.search(q, 5);
      if (!res.length) {
        showSuggest(local, local.length
          ? T(`找不到「${q}」，以下為相近地名`, `No match for “${q}” — similar place names below`)
          : T('查無此地名，可改用點地圖或輸入座標', 'Place not found — tap the map or enter coordinates instead'));
        return;
      }
      showSuggest(res);
    } catch (_) {
      showSuggest(local, T('地名搜尋服務連線失敗', 'Place search service unreachable')
        + (local.length ? T('，以下為本機相近地名', ' — similar local names below') : ''));
    }
  }

  /* ---------- 總渲染 ---------- */

  function applyCardVisibility() {
    for (const c of Settings.CARDS) {
      const el = $('card-' + c.id);
      if (el) el.hidden = !Settings.on(c.id);
    }
    document.querySelectorAll('.card-ck').forEach((ck) => {
      const locked = (Settings.CARDS.find((c) => c.id === ck.dataset.id) || {}).locked;
      ck.checked = Settings.on(ck.dataset.id);
      ck.disabled = !!locked;
      ck.closest('.ck').classList.toggle('locked', !!locked);
    });
  }

  function afterTide(seq) {
    if (seq !== reqSeq) return;
    renderPlanSummary();
    renderForecast(seq);
  }

  function renderAll() {
    town = Geo.nearestTown(state.lat, state.lon);
    $('coord-label').innerHTML = (town ? `<b>${esc(town.county)}${esc(town.name)}</b>　` : '')
      + `<span class="co">${state.lat.toFixed(5)}, ${state.lon.toFixed(5)}</span>`;
    $('date-input').value = state.date;
    if (Settings.on('sun')) renderSun();
    if (Settings.on('moon')) renderMoon();
    renderPlanSummary();
    const seq = ++reqSeq;
    renderTide(seq).then(() => afterTide(seq));
    renderRain(seq);
    renderQpf();
    renderAlerts(seq);
    syncURL();
  }

  function setLocation(lat, lon, panMap) {
    state.lat = lat; state.lon = lon;
    GMap.setMarker(lat, lon, panMap);
    renderAll();
  }
  const setDate = (d) => { state.date = d; renderAll(); };

  /** 面板與天氣預報卡各有一組 3天／1週切換，兩邊同步 */
  function renderRangeSeg() {
    const html = Settings.RANGES.map((r) =>
      `<button type="button" class="seg-btn${Settings.days() === r.id ? ' on' : ''}" data-d="${r.id}" aria-pressed="${Settings.days() === r.id}">${T(r.label, r.labelEn)}</button>`).join('');
    for (const id of ['range-seg', 'range-seg2', 'range-seg3']) {
      const box = $(id);
      if (!box) continue;
      box.innerHTML = html;
      box.querySelectorAll('.seg-btn').forEach((b) => b.addEventListener('click', () => {
        Settings.setDays(+b.dataset.d);
        renderRangeSeg();
        const s = ++reqSeq; renderForecast(s); renderRain(s);
      }));
    }
  }

  /* ---------- 事件 ---------- */

  function bind() {
    $('date-input').addEventListener('change', (e) => { if (e.target.value) setDate(e.target.value); });
    $('prev-day').addEventListener('click', () => setDate(Astro.shiftDate(state.date, -1)));
    $('next-day').addEventListener('click', () => setDate(Astro.shiftDate(state.date, 1)));
    $('today-btn').addEventListener('click', () => setDate(Astro.todayStr()));

    const input = $('coord-input');
    input.addEventListener('input', () => {
      const q = input.value.trim();
      if (!q || COORD_RE.test(q)) { hideSuggest(); return; }
      showSuggest(Geo.suggest(q, 5));
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); moveSuggest(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); moveSuggest(-1); }
      else if (e.key === 'Escape') hideSuggest();
    });
    input.addEventListener('blur', () => setTimeout(hideSuggest, 120));
    $('coord-form').addEventListener('submit', (e) => { e.preventDefault(); submitSearch(); });

    $('locate-btn').addEventListener('click', () => {
      if (!navigator.geolocation) { toast(T('此瀏覽器不支援定位', 'This browser does not support geolocation'), true); return; }
      $('locate-btn').disabled = true;
      navigator.geolocation.getCurrentPosition(
        (p) => {
          $('locate-btn').disabled = false;
          const [[s, w], [n, e]] = CONFIG.BOUNDS;
          if (p.coords.latitude < s || p.coords.latitude > n
            || p.coords.longitude < w || p.coords.longitude > e) {
            toast(T('目前位置不在臺灣範圍內，請改用點地圖或搜尋', 'Current position is outside Taiwan — tap the map or search instead'), true); return;
          }
          setLocation(p.coords.latitude, p.coords.longitude, true);
          toast(T('已定位至目前位置', 'Located your current position'));
        },
        () => { $('locate-btn').disabled = false; toast(T('定位失敗，請改用點地圖或輸入座標', 'Location failed — tap the map or enter coordinates'), true); },
        { timeout: 10000 }
      );
    });

    $('fav-toggle').addEventListener('click', (e) => { e.stopPropagation(); $('fav-menu').classList.toggle('show'); });
    $('fav-add').addEventListener('click', addFav);
    $('share-btn').addEventListener('click', (e) => { e.stopPropagation(); $('share-menu').classList.toggle('show'); });
    document.addEventListener('click', (e) => {
      if (!$('fav-menu').contains(e.target)) $('fav-menu').classList.remove('show');
      if (!$('share-menu').contains(e.target)) $('share-menu').classList.remove('show');
      const sm = $('set-menu');
      if (sm && !sm.contains(e.target)) sm.classList.remove('show');
    });
    $('share-menu').querySelectorAll('.share-item').forEach((b) => b.addEventListener('click', () => {
      $('share-menu').classList.remove('show');
      const m = b.dataset.m;
      if (m === 'text') copyText(Share.buildText(shareData()), T('純文字已複製，可直接貼上', 'Text copied — ready to paste'));
      else if (m === 'link') copyText(fullShareURL(), T('連結已複製（含所有設定）', 'Link copied (includes all settings)'));
      else if (m === 'ics') exportICS();
      else if (m === 'image') {
        const d = shareData();
        Share.copyCanvas(Share.buildImage(d), `gotime-${state.date}-${d.place}.png`)
          .then((r) => toast(r === 'copied'
            ? T('分享圖已複製，可直接貼到對話框', 'Share image copied — ready to paste')
            : T('此瀏覽器不支援複製圖片，已改為下載', 'This browser cannot copy images — downloaded instead'), r !== 'copied'));
      }
    }));

    $('moon-month-btn').addEventListener('click', () => showMoonMonth());
    $('tide-month-btn').addEventListener('click', () => showTideMonth());
    $('alert-banner-more').addEventListener('click', () => {
      $('card-alert').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    for (const [id, url] of Object.entries(LINKS)) $(id).href = url;

    document.querySelectorAll('.card-ck').forEach((ck) => ck.addEventListener('change', () => {
      Settings.set(ck.dataset.id, ck.checked);
      applyCardVisibility();
      renderAll();
      const s = reqSeq; renderForecast(s);
    }));

    $('radar-btn').addEventListener('click', toggleRadar);
    $('qpf-refresh').addEventListener('click', () => renderQpf(true));
    $('rules-btn').addEventListener('click', showRuleEditor);

    document.addEventListener('fb:langchange', () => {
      // Static strings are handled by field-box-ui.js; dynamic ones re-render.
      for (const id of ['prev-day', 'next-day', 'overlay-close']) {
        const el = $(id); if (el) el.setAttribute('aria-label', el.title);
      }
      const favCur = $('fav-current');
      if (favCur.textContent === '常用地點' || favCur.textContent === 'Saved places') {
        favCur.textContent = T('常用地點', 'Saved places');
      }
      renderFavs();
      renderRangeSeg();
      setRadarUI(Settings.radar(), Settings.radar() && radarInfo
        ? T(`雷達回波 ${radarInfo.time.slice(11, 16)}`, `Radar ${radarInfo.time.slice(11, 16)}`)
        : T('雷達回波', 'Radar'));
      if (shownCyclone) GMap.setTyphoon(shownCyclone);
      if ($('overlay').classList.contains('show')) {
        if (document.querySelector('.rule-row')) collectRules();
        closeOverlay();
      }
      hideSuggest();
      if (!town) return;   // Geo data not loaded yet; start() renders in current language
      renderQpf('lang');
      renderAll();
    });

    $('overlay-close').addEventListener('click', closeOverlay);
    $('overlay').addEventListener('click', (e) => { if (e.target === $('overlay')) closeOverlay(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeOverlay(); });
  }

  async function start() {
    rules = Plan.load();
    readURL();                 // 連結中的設定可覆寫上面兩者
    Settings.load();
    countVisit();
    GMap.init(state.lat, state.lon, (lat, lon) => setLocation(lat, lon, false));
    bind();
    $('fav-current').textContent = T('常用地點', 'Saved places');
    setRadarUI(false, T('雷達回波', 'Radar'));
    for (const id of ['prev-day', 'next-day', 'overlay-close']) {
      const el = $(id); if (el) el.setAttribute('aria-label', el.title);
    }
    renderFavs();
    CardOrder.init($('card-stack'));
    applyCardVisibility();
    renderRangeSeg();
    if (Settings.on('sun')) renderSun();
    if (Settings.on('moon')) renderMoon();
    renderPlanSummary();
    try {
      await Geo.load();
    } catch (_) {
      for (const id of ['tide-body', 'rain-body', 'multi-body']) {
        const el = $(id);
        if (el) el.innerHTML = `<div class="state err">${T('地點對照檔載入失敗', 'Failed to load place index')}</div>`;
      }
      syncURL();
      return;
    }
    renderAll();
    if (Settings.radar()) { Settings.setRadar(false); toggleRadar(); }
  }

  return { start, toast, state };
})();

document.addEventListener('DOMContentLoaded', App.start);
