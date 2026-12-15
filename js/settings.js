/* 顯示設定：資料卡開關、曙暮光列、天數、雷達。存 localStorage，每台裝置各自記住。 */

const Settings = (function () {
  const T = (zh, en) => (window.FieldBoxUI ? FieldBoxUI.t(zh, en) : zh);
  const KEY = 'gotime.display';

  // 面板上的勾選框；同時決定天氣預報表要出現哪些列
  // weather 為主資料，不可取消
  const CARDS = [
    { id: 'weather', label: '天氣', labelEn: 'Weather', locked: true },
    { id: 'rain', label: '雨量', labelEn: 'Rainfall' },
    { id: 'qpf', label: '定量降水預報', labelEn: 'QPF' },
    { id: 'moon', label: '月相', labelEn: 'Moon phase' },
    { id: 'sun', label: '日出/落', labelEn: 'Sunrise/set' },
    { id: 'tide', label: '潮汐', labelEn: 'Tides' },
  ];
  const LOCKED = CARDS.filter((c) => c.locked).map((c) => c.id);

  // 日出/落卡裡可勾選的曙暮光（各含晨昏兩個時刻）
  const TWILIGHTS = [
    { id: 'twAstro', label: '天文曙暮光', labelEn: 'Astronomical twilight', keys: ['astroDawn', 'astroDusk'] },
    { id: 'twNautical', label: '航海曙暮光', labelEn: 'Nautical twilight', keys: ['nauticalDawn', 'nauticalDusk'] },
    { id: 'twCivil', label: '民用曙暮光', labelEn: 'Civil twilight', keys: ['civilDawn', 'civilDusk'] },
  ];

  const RANGES = [{ id: 3, label: '3 天', labelEn: '3 days' }, { id: 7, label: '1 週', labelEn: '1 week' }];

  const DEFAULTS = {
    cards: { weather: true, rain: true, qpf: true, moon: true, sun: true, tide: true },
    tw: { twAstro: true, twNautical: true, twCivil: true },
    days: 7,
    radar: false,   // 需下載約 700 KB 回波圖，預設不開
  };

  let current = null;

  function available() {
    try { localStorage.setItem('__t', '1'); localStorage.removeItem('__t'); return true; }
    catch (_) { return false; }
  }

  function load() {
    if (current) return current;
    current = JSON.parse(JSON.stringify(DEFAULTS));
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const s = JSON.parse(raw);
        if (s && s.cards) Object.assign(current.cards, s.cards);
        if (s && s.tw) Object.assign(current.tw, s.tw);
        if (s && (s.days === 3 || s.days === 7)) current.days = s.days;
        if (s && typeof s.radar === 'boolean') current.radar = s.radar;
      }
    } catch (_) { /* 壞掉的設定直接用預設 */ }
    for (const id of LOCKED) current.cards[id] = true;   // 主資料強制開啟
    return current;
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(current)); return true; }
    catch (_) { return false; }
  }

  const on = (id) => load().cards[id] !== false;
  const tw = (id) => load().tw[id] !== false;
  const days = () => load().days;
  const radar = () => load().radar === true;

  function set(id, val) {
    if (LOCKED.includes(id)) return false;         // 不可關閉
    load().cards[id] = !!val; return save();
  }
  function setTw(id, val) { load().tw[id] = !!val; return save(); }
  function setDays(n) { load().days = n === 3 ? 3 : 7; return save(); }
  function setRadar(v) { load().radar = !!v; return save(); }

  /** 供「分享本頁面（含所有設定）」序列化／還原 */
  function snapshot() { return JSON.parse(JSON.stringify(load())); }
  function restore(s) {
    if (!s) return;
    current = JSON.parse(JSON.stringify(DEFAULTS));
    if (s.cards) Object.assign(current.cards, s.cards);
    if (s.tw) Object.assign(current.tw, s.tw);
    if (s.days === 3 || s.days === 7) current.days = s.days;
    if (typeof s.radar === 'boolean') current.radar = s.radar;
    for (const id of LOCKED) current.cards[id] = true;
    save();
  }

  return { CARDS, TWILIGHTS, RANGES, load, save, on, tw, days, radar,
    set, setTw, setDays, setRadar, available, snapshot, restore };
})();
