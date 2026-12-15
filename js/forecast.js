/*
 * 天氣預報表：欄＝日期（各再分白天／晚上），列＝項目。
 * 要出現哪些列由「顯示項目」勾選決定；風向風級固定顯示。
 */

const Forecast = (function () {
  const T = (zh, en) => (window.FieldBoxUI ? FieldBoxUI.t(zh, en) : zh);
  const WD = ['日', '一', '二', '三', '四', '五', '六'];
  const WD_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  function weekday(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const i = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    return T(WD[i], WD_EN[i]);
  }

  /** 由天氣現象文字取代表圖示（避開整份 WeatherCode 對照表） */
  function icon(text, night) {
    if (!text) return '';
    if (/雷/.test(text)) return '⛈️';
    if (/雨|雪/.test(text)) return /晴|多雲/.test(text) ? '🌦️' : '🌧️';
    if (/霧/.test(text)) return '🌫️';
    if (/陰/.test(text)) return '☁️';
    if (/多雲/.test(text)) return /晴/.test(text) ? (night ? '☁️' : '⛅') : '☁️';
    if (/晴/.test(text)) return night ? '🌙' : '☀️';
    return '';
  }

  const esc = (s) => String(s).replace(/[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const val = (v, unit) => (v === null || v === undefined ? '—' : v + (unit || ''));

  // 天氣現象常是「多雲午後短暫雷陣雨」這種長句，擠成一列會把欄位撐得很寬。
  // 在這些詞之前斷行讀起來最自然（順序即優先序），都沒有才對半折。
  const BREAK_BEFORE = ['短暫', '午後', '局部', '零星', '陣雨', '有霧'];

  function wrapWeather(text) {
    const t = String(text || '');
    if (t.length <= 5) return esc(t);
    for (const kw of BREAK_BEFORE) {
      const i = t.indexOf(kw);
      // 首行只有一個字也可以（例如「陰／短暫陣雨或雷雨」），
      // 硬要湊字數反而會把「短暫陣雨」這種詞組拆開
      if (i >= 1 && i < t.length - 1) return esc(t.slice(0, i)) + '<br>' + esc(t.slice(i));
    }
    const mid = Math.ceil(t.length / 2);
    return esc(t.slice(0, mid)) + '<br>' + esc(t.slice(mid));
  }

  /**
   * @param {Array} dates 顯示的日期
   * @param {Array} wdays CWA.weatherDays() 結果
   * @param {Object} opt {lat, lon, tideDays, show:{sun,moon,tide}, today, current}
   */
  function render(dates, wdays, opt) {
    const byDate = new Map(wdays.map((g) => [g.date, g]));
    const cols = [];   // [{date, part:'day'|'night', p}]
    for (const d of dates) {
      const g = byDate.get(d);
      cols.push({ date: d, part: 'day', p: g && g.day });
      cols.push({ date: d, part: 'night', p: g && g.night });
    }

    const head1 = dates.map((d) => `
      <th colspan="2" class="fc-date${d === opt.current ? ' cur' : ''}${d === opt.today ? ' today' : ''}">
        <div class="fc-d">${d.slice(5).replace('-', '/')}</div>
        <div class="fc-w">${T('星期' + weekday(d), weekday(d))}</div>
      </th>`).join('');
    const head2 = cols.map((c) =>
      `<th class="fc-part">${c.part === 'day' ? T('白天', 'Day') : T('晚上', 'Night')}</th>`).join('');

    const row = (label, cellFn, cls) =>
      `<tr><th class="fc-rh">${label}</th>${cols.map((c) =>
        `<td class="${cls || ''}">${cellFn(c)}</td>`).join('')}</tr>`;

    /** 每日一格（跨白天晚上），只在白天欄輸出並 colspan=2 */
    const dayRow = (label, cellFn) =>
      `<tr><th class="fc-rh">${label}</th>${dates.map((d) =>
        `<td colspan="2" class="fc-span">${cellFn(d)}</td>`).join('')}</tr>`;

    const rows = [];

    rows.push(row(T('天氣狀況', 'Weather'), (c) => c.p
      ? `<div class="fc-ico">${icon(c.p.weather, c.part === 'night')}</div>
         <div class="fc-wx">${c.p.weather ? wrapWeather(c.p.weather) : '—'}</div>`
      : '—'));

    rows.push(row(T('最高溫', 'High'), (c) => c.p ? val(c.p.tMax, '°C') : '—', 'fc-hi'));
    rows.push(row(T('最低溫', 'Low'), (c) => c.p ? val(c.p.tMin, '°C') : '—', 'fc-lo'));
    rows.push(row(T('降雨機率', 'Rain chance'), (c) => c.p && c.p.pop !== null
      ? `<span class="fc-pop">${c.p.pop}%</span>` : '—'));
    rows.push(row(T('體感溫度', 'Feels like'), (c) => (c.p && c.p.atMin !== null && c.p.atMax !== null)
      ? `${c.p.atMin} - ${c.p.atMax}°C` : '—', 'fc-sm'));
    rows.push(row(T('風向風級', 'Wind'), (c) => c.p
      ? `<div class="fc-sm">${esc(c.p.windDir || '—')}</div>
         <div class="fc-sm">${c.p.beaufort ? c.p.beaufort + T(' 級', ' Bft') : (c.p.wind !== null ? c.p.wind + T(' 級', ' Bft') : '')}</div>`
      : '—'));

    if (opt.show.sun) {
      rows.push(dayRow(T('日出／日落', 'Sunrise / set'), (d) => {
        const s = Astro.sun(d, opt.lat, opt.lon);
        const g = (k) => (s.rows.find((r) => r.key === k) || {}).text || '—';
        // 用區塊元素強制上下兩列，不讓它視欄寬決定要不要換行
        return `<div class="fc-sun">☀️ ${g('sunrise')}</div><div class="fc-set">🌆 ${g('sunset')}</div>`;
      }));
    }
    if (opt.show.moon) {
      rows.push(dayRow(T('月相', 'Moon'), (d) => {
        const m = Astro.moon(d, opt.lat, opt.lon);
        return `<div class="fc-moon">${Astro.moonSVG(m.phase, 26)}
          <span class="fc-sm">${esc(m.phaseName.replace(/（.*）/, ''))} ${m.illumination}%</span></div>`;
      }));
    }
    if (opt.show.tide && opt.tideDays) {
      const byTide = new Map(opt.tideDays.map((t) => [t.date, t]));
      rows.push(dayRow(T('潮汐', 'Tides'), (d) => {
        const t = byTide.get(d);
        if (!t) return '—';
        // 逐潮次一行（橫排會換行難讀）
        const times = t.times.map((x) =>
          `<div class="fc-t ${x.tide === '滿潮' ? 'high' : 'low'}">${T(x.tide[0], x.tide === '滿潮' ? 'H' : 'L')} ${x.hhmm}</div>`).join('');
        return `<div class="fc-tide"><span class="range r${t.range}">${T(t.range, { '大': 'Spring', '中': 'Mid', '小': 'Neap' }[t.range] || t.range)}</span>
          <div class="fc-tlist">${times}</div></div>`;
      }));
    }

    return `<div class="fc-scroll"><table class="fc">
      <thead>
        <tr><th class="fc-rh fc-corner" rowspan="2">${T('項目', 'Item')}</th>${head1}</tr>
        <tr>${head2}</tr>
      </thead>
      <tbody>${rows.join('')}</tbody>
    </table></div>`;
  }

  return { render, weekday, icon };
})();
