// Держит связь с помощником, хранит подписки и управляет прокси браузера.
const HOST = 'com.wisp.browser';
const MINUTE = 60000;
const HOUR = 60 * MINUTE;
const PING_FRESH = 5 * MINUTE; // при открытии не мерим заново, если мерили только что
const VERSION = chrome.runtime.getManifest().version;

// Настройки: сначала выбор человека, потом то, что прислал провайдер, потом эти значения.
const DEFAULTS = {
  pingOnOpen: true,
  pingType: 'proxy',      // proxy | proxy-head | tcp | icmp
  pingView: 'time',       // time | icon
  sort: 'without',        // without | ping | alphabet
  update: 'auto',         // auto | часы | 0 — вручную
  autoStart: true,
  selfUpdate: true,       // новые версии ставить самому, когда VPN выключен
  core: 'xray',           // или mihomo: группы и правила из конфига провайдера
  guard: false,           // VPN оборвался — не пускать сайты напрямую
  notify: true,
  decor: true,
  sites: [],              // открывать напрямую, в дополнение к маршрутам из подписки
};

const state = {
  subs: [],          // { id, url, name, renamed, servers, notes, params, used, total, expire, updated, tried, error, closed, pinned }
  selected: null,    // { sub, name } — выбранный сервер
  connected: null,
  connecting: null,
  blocked: false,    // VPN оборвался, сайты через него закрыты, пробуем снова
  since: 0,
  ip: null,          // { ip, country } | { lost: true }
  pings: {},         // { подписка: { сервер: мс | null } }
  pinging: {},       // { подписка: true | имя сервера }
  pending: {},       // { подписка: [серверы, по которым ждём ответ] }
  loading: {},       // { подписка: true }
  settings: { ...DEFAULTS },
  missing: false,    // помощник не установлен
  core: null,        // меняется ядро: { to, step: load | config | connect, percent }
  update: null,      // { version, step: undefined | load | install | error, percent, error }
};
let chosen = {};     // что человек выбрал сам
let on = false;      // должен ли VPN работать
let pinged = {};     // когда мерили
let socks = 0;       // порт включённого сервера
let checked = 0;     // когда спрашивали GitHub о новой версии

const tell = () => chrome.runtime.sendMessage({ event: 'state', state }).catch(() => {});
const save = () => chrome.storage.local.set({
  version: 4, subs: state.subs, selected: state.selected, pings: state.pings, chosen, pinged, on,
  checked, latest: state.update?.version || '',
});
const findSub = (id) => state.subs.find((s) => s.id === id);
const same = (a, b) => !!a && !!b && a.sub === b.sub && a.name === b.name;
const yes = (v) => v === '1' || v === 'true';
// Подписка работает через Mihomo, если он выбран и провайдер отдал для него конфиг. Иначе через Xray.
const viaMihomo = (sub) => state.settings.core === 'mihomo' && !!sub?.mihomo?.groups;

// ---------- помощник ----------

let port = null;
let seq = 0;
let restTimer = 0;
const waiting = new Map();

function helper() {
  if (port) return port;
  port = chrome.runtime.connectNative(HOST);
  port.onMessage.addListener((m) => {
    state.missing = false;
    if (m.event === 'ping') {
      if (!findSub(m.sub)) return;
      (state.pings[m.sub] ||= {})[m.name] = m.ms;
      state.pending[m.sub] = state.pending[m.sub]?.filter((n) => n !== m.name);
      return tell();
    }
    if (m.event === 'now') {
      const sub = findSub(m.sub);
      if (sub?.mihomo) sub.mihomo.now = m.now;
      return tell();
    }
    if (m.event === 'update') {
      if (state.update?.step === 'load') state.update.percent = m.percent;
      return tell();
    }
    if (m.event === 'core') {
      // Ядро может докачиваться и само: вышла новая версия или файл удалил антивирус.
      state.core ||= { to: 'mihomo', step: 'load', self: true };
      state.core.percent = m.percent;
      if (state.core.self && m.percent >= 100) state.core = null;
      return tell();
    }
    if (m.event === 'dropped') return void restore();
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    if (!m.ok && state.core?.self) state.core = null; // ядро само не докачалось
    m.ok ? w.resolve(m.data) : w.reject(new Error(m.error));
    rest();
  });
  port.onDisconnect.addListener(() => {
    state.missing = /not found|forbidden/i.test(chrome.runtime.lastError?.message || '');
    port = null;
    for (const w of waiting.values()) {
      w.reject(new Error(state.missing ? 'Не установлен помощник' : 'Помощник остановился'));
    }
    waiting.clear();
    tell();
    if (state.connected && state.update?.step !== 'install') setTimeout(restore, 1000);
  });
  return port;
}

function call(cmd, args = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    waiting.set(id, { resolve, reject });
    helper().postMessage({ id, cmd, ...args });
  });
}

// Минуту ничего не происходит и VPN выключен — отпускаем помощника, чтобы не занимал память.
function rest() {
  clearTimeout(restTimer);
  restTimer = setTimeout(() => {
    if (!port || on || waiting.size) return;
    port.disconnect();
    port = null;
  }, MINUTE);
}

// ---------- значок на панели ----------

let picture = null;
async function paint() {
  const color = state.connecting ? '#fbbf24' : state.blocked ? '#fb7185' : state.connected ? '#4ade80' : '';
  picture ||= fetch('img/icon32.png').then((r) => r.blob()).then(createImageBitmap);
  const image = await picture;
  const imageData = {};
  for (const size of [16, 32]) {
    const ctx = new OffscreenCanvas(size, size).getContext('2d');
    ctx.drawImage(image, 0, 0, size, size);
    if (color) {
      const dot = (r) => { ctx.beginPath(); ctx.arc(size * 0.78, size * 0.78, r, 0, 7); ctx.fill(); };
      ctx.globalCompositeOperation = 'destination-out';
      dot(size * 0.29);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = color;
      dot(size * 0.21);
    }
    imageData[size] = ctx.getImageData(0, 0, size, size);
  }
  const text = state.connecting ? 'подключаюсь' : state.blocked ? 'нет связи, пробую снова' : state.connected?.name || 'выключен';
  await chrome.action.setIcon({ imageData });
  await chrome.action.setTitle({ title: 'WISP VPN: ' + text });
}

function show() {
  paint().catch(() => {});
  tell();
}

// ---------- прокси браузера ----------

// Сайты из списка открываются напрямую, всё остальное уходит в Xray, а там решают маршруты подписки.
function pac(address, sites) {
  return `var direct = ${JSON.stringify(sites)};
function FindProxyForURL(url, host) {
  host = host.toLowerCase();
  if (isPlainHostName(host) || host === '127.0.0.1') return 'DIRECT';
  var listed = direct.some(function (s) { return host === s || host.slice(-s.length - 1) === '.' + s; });
  return listed ? 'DIRECT' : 'SOCKS5 ${address}';
}`;
}

async function takeProxy() {
  const { sites } = state.settings;
  const value = sites.length
    ? { mode: 'pac_script', pacScript: { data: pac('127.0.0.1:' + socks, sites), mandatory: true } }
    : { mode: 'fixed_servers', rules: { singleProxy: { scheme: 'socks5', host: '127.0.0.1', port: socks }, bypassList: ['<local>'] } };
  await chrome.proxy.settings.set({ scope: 'regular', value });
  const { levelOfControl } = await chrome.proxy.settings.get({});
  if (levelOfControl !== 'controlled_by_this_extension') {
    throw new Error('Прокси браузера занят другим расширением. Отключите его и попробуйте снова.');
  }
  // WebRTC иначе показывает настоящий адрес в обход прокси.
  await chrome.privacy.network.webRTCIPHandlingPolicy.set({ value: 'disable_non_proxied_udp' });
}

async function freeProxy() {
  await chrome.proxy.settings.clear({ scope: 'regular' });
  await chrome.privacy.network.webRTCIPHandlingPolicy.clear({});
}

// ---------- подключение ----------

let turn = 0; // номер последней команды: ответы на старые не учитываем
let retryTimer = 0;

async function connect(target) {
  if (!target) throw new Error('Сначала добавьте подписку');
  const mine = ++turn;
  const wasOn = on;
  if (state.core?.self) state.core = null; // осталось от прерванной загрузки
  clearTimeout(retryTimer);
  Object.assign(state, { selected: target, connected: null, connecting: target, ip: null });
  show();
  try {
    const sub = findSub(target.sub);
    const other = viaMihomo(sub);
    const answer = await call('connect', { ...target, mihomo: other, picks: sub?.picks });
    if (mine !== turn) return;
    socks = answer.port;
    await takeProxy();
    if (mine !== turn) return void (state.connecting || await freeProxy());
    if (!other) (state.pings[target.sub] ||= {})[target.name] = answer.ms;
    Object.assign(state, { connected: target, blocked: false, since: Date.now() });
    on = true;
    lookup();
  } catch (e) {
    if (mine !== turn) return;
    if (wasOn && state.settings.guard && !state.missing) await block();
    else await disconnect();
    throw e;
  } finally {
    if (state.core?.self) state.core = null;
    if (mine === turn) state.connecting = null;
    await save();
    show();
  }
}

async function disconnect() {
  turn++;
  on = false;
  clearTimeout(retryTimer);
  Object.assign(state, { connected: null, connecting: null, blocked: false, ip: null });
  await freeProxy();
  if (port) await call('stop').catch(() => {});
  await save();
  show();
}

// Защита от утечки: прокси указывает в никуда, сайты не открываются, пока VPN не вернётся.
async function block() {
  Object.assign(state, { connected: null, connecting: null, ip: null });
  if (!state.blocked) notify('guard', 'Интернет в браузере закрыт', 'VPN не отвечает. Пробую подключиться снова.');
  state.blocked = true;
  socks = 9;
  await takeProxy();
  retryTimer = setTimeout(restore, 15000);
}

// Браузер перезапустился или ядро упало: поднимаем тот же сервер.
async function restore() {
  if (!state.selected) return disconnect();
  const guarded = state.settings.guard;
  try {
    await connect(state.selected);
  } catch {
    const mine = turn;
    clearTimeout(retryTimer);
    await refresh(state.selected.sub).catch(() => {});
    if (mine !== turn) return;
    await connect(state.selected).catch((e) => {
      if (!guarded) notify('drop', 'VPN отключился', e.message);
    });
  }
}

async function lookup() {
  const target = state.connected;
  const seen = await call('whoami').catch(() => null);
  if (!same(target, state.connected)) return;
  state.ip = seen || { lost: true };
  tell();
}

// ---------- подписки ----------

// Разбираем всё, что могут вставить: обычную ссылку, happ://add/…, ссылку с запасным адресом.
function cleanLink(text) {
  let link = (text || '').trim();
  if (/^happ:\/\/crypt/i.test(link)) throw new Error('Это зашифрованная ссылка только для Happ. Нужна обычная, из личного кабинета.');
  const start = link.search(/https(:\/\/|%3A%2F%2F)/i);
  if (start > 0) link = link.slice(start);
  if (/^https%3A/i.test(link)) link = decodeURIComponent(link.split('&')[0]);
  if (!/^https:\/\/[^\s/]+\.\S+$/i.test(link)) throw new Error('Нужна ссылка, начинающаяся с https://');
  const url = new URL(link);
  const [name, options] = url.hash.slice(1).split('?');
  url.hash = '';
  return { url: url.href, name: decodeURIComponent(name || ''), spare: new URLSearchParams(options || '').get('fallback-url') || '' };
}

function freeName(title, url, self) {
  const base = (title || new URL(url).hostname).slice(0, 40);
  let name = base;
  for (let n = 2; state.subs.some((s) => s !== self && s.name === name); n++) name = `${base} ${n}`;
  return name;
}

// Ответ помощника → данные подписки, вместе с командами провайдера.
function absorb(sub, { servers, notes, params }) {
  const usage = {};
  for (const part of (params['subscription-userinfo'] || '').split(';')) {
    const [k, v] = part.split('=').map((x) => x.trim());
    if (k) usage[k] = Number(v) || 0;
  }
  Object.assign(sub, {
    servers, notes, params,
    used: (usage.upload || 0) + (usage.download || 0),
    total: usage.total || 0,
    expire: usage.expire || 0,
    updated: Date.now(),
    error: '',
  });
  if (sub.old) { // из версии 0.3: имя, данное человеком, не трогаем
    sub.renamed = !sub.name.startsWith((params['profile-title'] || '').slice(0, 25));
    delete sub.old;
  }
  if (!sub.renamed) sub.name = freeName((params['profile-title'] || sub.name || '').slice(0, 25), sub.url, sub);
  if (yes(params['subscriptions-expand-now']) || ['0', 'false'].includes(params['subscriptions-collapse'])) sub.closed = false;

  // Провайдер переехал: новый адрес запоминаем, старый оставляем запасным.
  let moved = '';
  try {
    if (params['new-url']) moved = new URL(params['new-url']).href;
    else if (params['new-domain']) {
      const next = new URL(sub.url);
      next.host = params['new-domain'];
      moved = next.href;
    }
  } catch {}
  if (moved.startsWith('https://') && moved !== sub.url) {
    sub.oldUrl = sub.url;
    sub.url = moved;
  }
}

const loadArgs = (sub) => ({
  sub: sub.id,
  url: sub.url,
  spare: [sub.params?.['fallback-url'] || sub.spare, sub.oldUrl].filter(Boolean),
  agent: /^[\x20-\x7e]{1,300}$/.test(sub.params?.['change-user-agent'] || '') ? sub.params['change-user-agent'] : undefined,
});

// Конфиг Mihomo той же подписки. Не вышло: работаем по прошлому, а если его не было — через Xray.
async function learn(sub) {
  if (state.settings.core !== 'mihomo') return;
  try {
    const { groups, main, direct, notes } = await call('loadMihomo', loadArgs(sub));
    sub.mihomo = { groups, main, direct, notes, now: sub.mihomo?.now };
    const picks = {};
    for (const { name, all } of groups) if (all.includes(sub.picks?.[name])) picks[name] = sub.picks[name];
    sub.picks = picks;
  } catch (e) {
    sub.mihomo = { ...sub.mihomo, error: e.message };
  }
}

// Меняем ядро. Каждый шаг виден в окошке. Известные группы показываем сразу, а свежий конфиг берём следом.
async function changeCore(value) {
  if ((state.core && !state.core.self) || value === state.settings.core) return;
  const step = (name) => { state.core = { to: value, step: name }; tell(); };
  const learning = new Map();
  try {
    step('load');
    if (value === 'mihomo') await call('getCore');
    for (const { id } of state.subs) pingStop(id);
    chosen.core = value;
    settle();
    step('config');
    if (value === 'mihomo') for (const sub of state.subs) learning.set(sub.id, learn(sub).then(tell));
    const active = findSub(state.selected?.sub);
    if (!active?.mihomo?.groups) await learning.get(active?.id); // остальные подписки не ждём
    await save();
    if (on && state.selected) {
      step('connect');
      await connect(state.selected);
    }
  } finally {
    state.core = null;
    await save();
    tell();
  }
  await Promise.all(learning.values());
  await save();
  for (const sub of state.subs) if (!viaMihomo(sub)) ping(sub.id);
  const refused = state.subs.find((sub) => value === 'mihomo' && !viaMihomo(sub));
  if (refused) throw new Error(`${refused.name}: ${refused.mihomo?.error || 'нет конфига'}. Эта подписка пойдёт через Xray.`);
}

const loads = {}; // обновления, которые уже идут: нажатие во время фонового дожидается его же
const refresh = (id) => (loads[id] ||= reload(id).finally(() => { delete loads[id]; }));

async function reload(id) {
  const sub = findSub(id);
  if (!sub) return;
  state.loading[id] = true;
  sub.tried = Date.now();
  tell();
  try {
    const before = sub.servers;
    absorb(sub, await call('load', loadArgs(sub)));
    await learn(sub);
    const { selected } = state;
    if (selected?.sub === id && !sub.servers.includes(selected.name) && !same(selected, state.connected)) {
      const place = Math.max(0, Math.min(before.indexOf(selected.name), sub.servers.length - 1));
      state.selected = { sub: id, name: sub.servers[place] };
    }
    remind(sub);
  } catch (e) {
    sub.error = e.message;
    throw e;
  } finally {
    delete state.loading[id];
    settle();
    await save();
    tell();
  }
}

async function add(text) {
  const { url, name, spare } = cleanLink(text);
  if (state.subs.some((s) => s.url === url)) throw new Error('Эта подписка уже добавлена');
  const sub = { id: crypto.randomUUID().replaceAll('-', '').slice(0, 12), url, spare, name };
  absorb(sub, await call('load', loadArgs(sub)));
  await learn(sub);
  state.subs.push(sub);
  state.selected ||= { sub: sub.id, name: sub.servers[0] };
  settle();
  await save();
  remind(sub);
  ping(sub.id);
}

// Раз в сколько часов обновлять: 0 — только вручную.
function hoursOf(sub) {
  const { update } = state.settings;
  if (update !== 'auto') return Number(update);
  if (['0', 'false'].includes(sub.params?.['subscription-auto-update-enable'])) return 0;
  return Math.max(1, parseInt(sub.params?.['profile-update-interval'], 10) || 12);
}

function isDue(sub) {
  const hours = hoursOf(sub);
  if (!hours) return false;
  if (sub.error) return Date.now() - (sub.tried || 0) > 10 * MINUTE;
  return Date.now() - (sub.updated || 0) >= hours * HOUR - MINUTE;
}

// ---------- настройки ----------

const oneOf = (value, list) => (list.includes(value) ? value : undefined);

// Собираем действующие настройки: свои важнее присланных провайдером.
function settle() {
  const sent = {};
  for (const { params = {} } of [...state.subs].reverse()) {
    const wish = {
      pingType: oneOf(params['ping-type'], ['proxy', 'proxy-head', 'tcp', 'icmp']),
      pingView: oneOf(params['ping-result'], ['time', 'icon']),
      sort: oneOf(params['subscriptions-sort-type'], ['without', 'ping', 'alphabet']),
      pingOnOpen: params['subscription-ping-onopen-enabled'] && yes(params['subscription-ping-onopen-enabled']),
    };
    for (const [key, value] of Object.entries(wish)) if (value !== undefined) sent[key] = value;
  }
  state.settings = { ...DEFAULTS, ...sent, ...chosen };
}

// ---------- уведомления ----------

function notify(id, title, message, link) {
  if (!state.settings.notify) return;
  chrome.notifications.create(id + (link ? '|' + link : ''), { type: 'basic', iconUrl: 'img/icon128.png', title, message });
}

const numbers = (text) => (text || '').split(',').map(Number).filter((n) => n > 0);
const plural = (n, one, few, many) => {
  const a = n % 10, b = n % 100;
  return `${n} ${a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many}`;
};

// Срок и трафик: о каждом пороге говорим один раз.
function remind(sub) {
  const { params } = sub;
  const link = params['subscription-renew-url'] || params['sub-expire-button-link'] || '';
  const days = numbers(params['notify-expire-days']);
  if (!days.length && yes(params['notification-subs-expire'])) days.push(3, 2, 1);
  if (days.length && sub.expire) {
    const left = sub.expire * 1000 - Date.now();
    const rest = Math.floor(left / (24 * HOUR)); // полных дней, как считает кабинет
    const step = left <= 0 ? 0 : Math.min(...days.filter((d) => rest <= d));
    const mark = `${sub.expire}:${step}`;
    if (Number.isFinite(step) && sub.toldExpire !== mark) {
      sub.toldExpire = mark;
      notify('expire-' + sub.id, sub.name, step === 0 ? 'Подписка закончилась.' : `Подписка закончится ${rest ? 'через ' + plural(rest, 'день', 'дня', 'дней') : 'меньше чем через сутки'}.`, link);
    }
  }
  const share = sub.total ? (sub.used / sub.total) * 100 : 0;
  const passed = Math.max(0, ...numbers(params['notify-traffic-percent']).filter((p) => share >= p));
  if (passed > (sub.toldTraffic || 0)) {
    notify('traffic-' + sub.id, sub.name, passed >= 100 ? 'Трафик закончился.' : `Израсходовано больше ${passed}% трафика.`, link);
  }
  sub.toldTraffic = passed;
}

chrome.notifications.onClicked.addListener((id) => {
  chrome.notifications.clear(id);
  const link = id.split('|')[1];
  if (/^https:\/\//.test(link || '')) chrome.tabs.create({ url: link });
});

// ---------- пинг ----------

let chain = Promise.resolve(); // подписки мерим по очереди, чтобы не мешали друг другу
let running = null;

// Сколько ждать ответа и какой адрес спрашивать, решает провайдер.
function pingArgs(sub) {
  const limit = Number(sub.params?.['proxy-ping-timeout']);
  return {
    sub: sub.id,
    type: state.settings.pingType,
    url: sub.params?.['check-url-via-proxy'],
    limit: limit >= 5 && limit <= 15 ? limit * 1000 : undefined,
  };
}

// Mihomo меряет одним ядром, очередь не нужна. Открыли другую группу — новый замер сменяет прежний.
const measuring = {};
async function pingMihomo(sub, tag, list) {
  const { id } = sub;
  const { groups } = sub.mihomo;
  const pickers = new Set(groups.filter((g) => g.type === 'Selector').map((g) => g.name));
  const names = list || [...new Set(groups.flatMap((g) => [g.name, ...g.all]))].filter((n) => !pickers.has(n));
  const mine = measuring[id] = {};
  state.pinging[id] = tag;
  state.pending[id] = [...names];
  tell();
  await call('ping', { ...pingArgs(sub), names, mihomo: true }).catch(() => {});
  if (measuring[id] !== mine) return;
  delete measuring[id];
  if (tag === true) pinged[id] = Date.now();
  pingEnd(id);
  await save();
  tell();
}

function ping(id, name) {
  const sub = findSub(id);
  if (!sub || state.pinging[id]) return;
  if (viaMihomo(sub)) return void pingMihomo(sub, true);
  const names = name ? [name] : undefined;
  state.pinging[id] = name || true;
  state.pending[id] = names || [...sub.servers];
  tell();
  chain = chain.then(async () => {
    if (!state.pinging[id]) return;
    running = id;
    await call('ping', { ...pingArgs(sub), names }).catch(() => {});
    running = null;
    if (state.pinging[id] && !name) pinged[id] = Date.now();
    pingEnd(id);
    await save();
    tell();
  });
}

function pingEnd(id) {
  delete state.pinging[id];
  delete state.pending[id];
}

function pingStop(id) {
  pingEnd(id);
  if (measuring[id]) {
    delete measuring[id];
    call('pingStop', { sub: id, mihomo: true }).catch(() => {});
  }
  if (running === id) call('pingStop').catch(() => {});
}

// ---------- новые версии ----------

function newer(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}

const busy = () => ['load', 'install'].includes(state.update?.step);

async function look(pause) {
  if (busy() || Date.now() - checked < pause) return;
  const { version } = await call('latest');
  checked = Date.now();
  state.update = newer(version, VERSION) ? { version } : null;
  await save();
  tell();
}

// Установщик меняет manifest.json последним: новая версия на диске значит, что всё готово.
const onDisk = () => fetch('/manifest.json').then((r) => r.json()).then((m) => m.version).catch(() => VERSION);

async function upgrade(byHand) {
  if (!state.update || busy()) return;
  const { version } = state.update;
  const step = (name, more) => { state.update = { version, step: name, ...more }; tell(); };
  try {
    step('load', { percent: 0 });
    await call('getUpdate', { version });
    step('install');
    await chrome.storage.local.set({ upgraded: { on, byHand } });
    let problem = null;
    // Помощника могут остановить на середине, это не ошибка.
    call('install', { version }).catch((e) => { if (port) problem = e; });
    for (let i = 0; i < 120 && !problem; i++) {
      if (await onDisk() !== VERSION) return chrome.runtime.reload();
      await chrome.runtime.getPlatformInfo(); // не даёт браузеру усыпить этот файл
      await new Promise((r) => setTimeout(r, 1000));
    }
    throw problem || new Error('Установщик не закончил за две минуты');
  } catch (e) {
    await chrome.storage.local.remove('upgraded');
    step('error', { error: e.message });
    if (on && !port) restore();
    throw e;
  }
}

// Само ставится, только если этим никому не помешать: VPN выключен, окошко закрыто.
async function selfUpdate() {
  if (await onDisk() !== VERSION) return on || busy() ? undefined : chrome.runtime.reload(); // обновил соседний браузер
  await look(6 * HOUR).catch(() => {});
  if (!state.update || state.update.step || !state.settings.selfUpdate || on || state.connecting) return;
  if ((await chrome.runtime.getContexts({ contextTypes: ['POPUP'] })).length) return;
  await upgrade(false).catch(() => {});
}

// ---------- команды из окошка ----------

const SITE = /^(?=.{1,253}$)([a-z0-9_]([a-z0-9_-]*[a-z0-9])?\.)+[a-z0-9][a-z0-9-]*$/;

const actions = {
  open() {
    for (const sub of state.subs) {
      const always = yes(sub.params?.['subscription-auto-update-open-enable']) && state.settings.update === 'auto';
      const measure = () => {
        if (state.settings.pingOnOpen && Date.now() - (pinged[sub.id] || 0) > PING_FRESH) ping(sub.id);
      };
      if (isDue(sub) || (always && Date.now() - Math.max(sub.updated || 0, sub.tried || 0) > MINUTE)) {
        refresh(sub.id).catch(() => {}).then(measure);
      } else measure();
    }
    if (state.connected) lookup();
    look(HOUR).catch(() => {});
  },
  add: ({ url }) => add(url),
  refresh: ({ sub }) => refresh(sub),
  async remove({ sub: id }) {
    pingStop(id);
    if (state.selected?.sub === id && on) await disconnect();
    state.subs = state.subs.filter((s) => s.id !== id);
    delete state.pings[id];
    delete pinged[id];
    if (state.selected?.sub === id) {
      const [first] = state.subs;
      state.selected = first ? { sub: first.id, name: first.servers[0] } : null;
    }
    settle();
    await save();
    await call('forget', { sub: id }).catch(() => {});
  },
  async rename({ sub: id, name }) {
    const sub = findSub(id);
    if (sub && name.trim() && name.trim() !== sub.name) {
      sub.name = freeName(name.trim(), sub.url, sub);
      sub.renamed = true;
    }
    await save();
  },
  async fold({ sub: id, closed }) {
    const sub = findSub(id);
    if (sub) sub.closed = closed;
    await save();
  },
  async pin({ sub: id, pinned }) {
    const sub = findSub(id);
    if (sub) sub.pinned = pinned;
    await save();
  },
  async select({ target }) {
    if (on || state.connecting) return connect(target);
    state.selected = target;
    await save();
  },
  // Пинг одной группы Mihomo: names — серверы, к которым ведут её варианты.
  pingGroup({ sub: id, group, names }) {
    const tag = 'group:' + group;
    const sub = findSub(id);
    if (!viaMihomo(sub) || state.pinging[id] === tag) return; // уже меряется, не обрываем
    pingMihomo(sub, tag, [...new Set(names)]);
  },
  // Открыли группу: узнаём, какие серверы в ней работают прямо сейчас.
  async nows({ sub: id }) {
    const sub = findSub(id);
    const now = await call('nows', { sub: id });
    if (sub?.mihomo && Object.keys(now).length) { sub.mihomo.now = now; tell(); }
  },
  async pick({ sub: id, group, name }) {
    const sub = findSub(id);
    if (!sub?.mihomo?.groups?.some((g) => g.name === group && g.all.includes(name))) return;
    (sub.picks ||= {})[group] = name;
    await save();
    tell();
    const live = state.connected?.sub === id;
    if (live) {
      await call('pick', { sub: id, group, name });
      state.ip = null;
      lookup();
    } else if (state.connecting?.sub === id) await connect(state.connecting);
  },
  toggle: () => (on || state.connecting ? disconnect() : connect(state.selected)),
  ping: ({ sub, name }) => (state.pinging[sub] ? pingStop(sub) : ping(sub, name)),
  async set({ key, value }) {
    if (!Object.hasOwn(DEFAULTS, key)) return;
    if (key === 'core') return changeCore(value === 'mihomo' ? 'mihomo' : 'xray');
    chosen[key] = value;
    settle();
    if (key === 'pingType') { // старые числа с новыми сравнивать нельзя
      pinged = {};
      state.pings = {};
      for (const { id } of state.subs) { pingStop(id); ping(id); }
    }
    await save();
  },
  async site({ host, listed }) {
    if (!SITE.test(host)) throw new Error('Нужен адрес сайта, например example.com');
    const sites = state.settings.sites.filter((s) => s !== host);
    if (listed) sites.push(host);
    chosen.sites = sites.sort();
    settle();
    await save();
    if (state.connected || state.blocked) await takeProxy();
  },
  stats: () => call('stats'),
  look: () => look(0),
  upgrade: () => upgrade(true),
  async report() {
    const { text } = await call('report');
    return [
      `WISP VPN ${VERSION}, ${navigator.userAgent.match(/(Edg|Chrome)\/[\d.]+/g)?.pop() || ''}`,
      `Состояние: ${state.blocked ? 'интернет закрыт' : state.connected ? 'подключено' : 'отключено'}, пинг ${state.settings.pingType}, ядро ${state.settings.core}`,
      ...state.subs.map((s) => `Подписка: серверов ${s.servers.length}, обновлена ${new Date(s.updated).toLocaleString('ru-RU')}${s.error ? ', ошибка: ' + s.error : ''}`),
      text,
    ].join('\n');
  },
  async recheck() {
    state.missing = false;
    await call('stats');
  },
};

chrome.runtime.onMessage.addListener((m, _sender, reply) => {
  if (!Object.hasOwn(actions, m.cmd)) return false;
  ready
    .then(() => actions[m.cmd](m))
    .then((data) => reply(m.cmd === 'stats' ? { data } : { state, data }))
    .catch((e) => reply({ state, error: e.message }));
  return true;
});

chrome.commands.onCommand.addListener(async (name) => {
  await ready;
  if (name === 'toggle') await actions.toggle().catch((e) => notify('hotkey', 'VPN не включился', e.message));
});

// ---------- запуск ----------

async function init() {
  const saved = await chrome.storage.local.get();
  const { alive } = await chrome.storage.session.get('alive');
  await chrome.storage.session.set({ alive: true });

  if (saved.url) { // версия 0.2: одна ссылка
    const sub = { id: crypto.randomUUID().replaceAll('-', '').slice(0, 12), url: saved.url };
    try {
      absorb(sub, await call('load', loadArgs(sub)));
    } catch {
      return; // ссылка остаётся на месте, попробуем в следующий раз
    }
    state.subs = [sub];
    state.selected = { sub: sub.id, name: sub.servers[saved.index] || sub.servers[0] };
    await chrome.storage.local.clear();
  } else {
    state.subs = saved.subs || [];
    state.selected = saved.selected || null;
    state.pings = saved.pings || {};
    pinged = saved.pinged || {};
    chosen = saved.chosen || {};
    checked = saved.checked || 0;
    if (saved.latest && newer(saved.latest, VERSION)) state.update = { version: saved.latest };
    if (saved.settings) { // версия 0.3: переносим только то, что человек менял
      const old = saved.settings;
      if (old.sortByPing) chosen.sort = 'ping';
      for (const key of ['pingOnOpen', 'autoStart', 'decor']) if (old[key] === false) chosen[key] = false;
      for (const sub of state.subs) Object.assign(sub, { params: {}, updated: 0, old: true });
      await chrome.storage.local.remove('settings');
    }
  }
  if (chosen.sitesMode) { // в 0.4 список мог означать обратное: «только эти через VPN»
    if (chosen.sitesMode === 'only') delete chosen.sites;
    delete chosen.sitesMode;
  }
  settle();
  await save();
  await chrome.storage.local.remove('upgraded');
  if (saved.upgraded?.byHand) notify('updated', 'WISP VPN обновлён', 'Теперь у вас версия ' + VERSION + '.');

  chrome.alarms.create('tick', { periodInMinutes: 5 });
  paint().catch(() => {});

  // alive нет — значит, браузер только что открыли, и решают настройки.
  if (saved.on && state.selected && (alive || saved.upgraded?.on || state.settings.autoStart)) {
    on = true;
    if (state.settings.guard) { // пока подключаемся, мимо VPN ничего не выпускаем
      socks = 9;
      await takeProxy().catch(() => {});
    }
    restore();
  } else if (saved.on) {
    disconnect();
  } else if (!alive && chosen.autoStart !== false) {
    autoconnect();
  }
}

// Провайдер попросил подключаться при запуске (subscription-autoconnect).
function autoconnect() {
  const sub = state.subs.find((s) => yes(s.params?.['subscription-autoconnect']));
  if (!sub) return;
  const type = sub.params['subscription-autoconnect-type'];
  const pings = Object.entries(state.pings[sub.id] || {}).filter(([name, ms]) => ms !== null && sub.servers.includes(name));
  let { selected } = state;
  if (type === 'random') selected = { sub: sub.id, name: sub.servers[Math.floor(Math.random() * sub.servers.length)] };
  if (type === 'lowestdelay' && pings.length) selected = { sub: sub.id, name: pings.sort((a, b) => a[1] - b[1])[0][0] };
  connect(selected).catch(() => {});
}

const ready = init();

chrome.alarms.onAlarm.addListener(async () => {
  await ready;
  for (const sub of state.subs) if (isDue(sub)) await refresh(sub.id).catch(() => {});
  await selfUpdate();
});
chrome.runtime.onStartup.addListener(() => {}); // будит этот файл при запуске браузера
chrome.runtime.onInstalled.addListener(() => {});
