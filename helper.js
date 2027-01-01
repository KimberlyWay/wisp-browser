// Фоновый помощник расширения WISP. Chrome запускает его сам (native messaging),
// он берёт подписки, запускает Xray или Mihomo и меряет пинг. Окна нет.
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const tls = require('tls');
const dgram = require('dgram');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const fromLinks = require('./links');

const DIR = __dirname;
const DATA = path.join(DIR, 'data');
const XRAY = path.join(DIR, 'bin', 'xray.exe');
const VERSION = '0.7.1';
const PING_URL = 'http://www.gstatic.com/generate_204';
const PING_LIMIT = 8000;   // сколько ждём ответа от сервера
const PING_RETRY = 700;    // через сколько пробуем ещё одним соединением
const PING_PARALLEL = 5;

fs.mkdirSync(DATA, { recursive: true });
const hwidFile = path.join(DIR, 'hwid.txt');
if (!fs.existsSync(hwidFile)) fs.writeFileSync(hwidFile, crypto.randomBytes(16).toString('hex'));
const HWID = fs.readFileSync(hwidFile, 'utf8').trim();

const children = new Set();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Короткий журнал для отчёта в поддержку. Ссылок, ключей и посещённых сайтов в нём нет.
const journal = [];
function note(text) {
  journal.push(new Date().toLocaleTimeString('ru-RU') + ' ' + text);
  if (journal.length > 60) journal.shift();
}

// ---------- подписки ----------

const subs = new Map(); // id → { fallback, servers: { имя: конфиг } }

function subFile(id) {
  if (!/^[a-z0-9]{6,32}$/.test(id || '')) throw new Error('Неизвестная подписка');
  return path.join(DATA, id + '.json');
}

// Последняя удачная копия лежит на диске: можно подключиться, даже если сервер подписки недоступен.
function getSub(id) {
  if (!subs.has(id)) {
    const file = subFile(id);
    if (!fs.existsSync(file)) return null;
    subs.set(id, JSON.parse(fs.readFileSync(file, 'utf8')));
  }
  return subs.get(id);
}

function getServer(id, name) {
  const profile = getSub(id)?.servers[name];
  if (!profile) throw new Error('Этого сервера больше нет, обновите подписку');
  return profile;
}

const decode = (v) => {
  if (!v) return '';
  return (v.startsWith('base64:') ? Buffer.from(v.slice(7), 'base64').toString('utf8') : v).trim();
};

// Заголовки, которые понимаем (названия как у Happ). Решает, что с ними делать, bg.js.
const PARAMS = [
  'profile-title', 'profile-update-interval', 'subscription-userinfo', 'support-url', 'profile-web-page-url',
  'announce', 'announce-url', 'fallback-url', 'new-url', 'new-domain', 'change-user-agent',
  'sub-info-text', 'sub-info-color', 'sub-info-button-text', 'sub-info-button-link', 'sub-expire', 'sub-expire-button-link',
  'notification-subs-expire', 'notify-expire-days', 'notify-traffic-percent', 'subscription-renew-url', 'subscription-refill-date',
  'subscription-autoconnect', 'subscription-autoconnect-type', 'subscription-ping-onopen-enabled',
  'subscription-auto-update-enable', 'subscription-auto-update-open-enable',
  'ping-type', 'check-url-via-proxy', 'proxy-ping-timeout', 'ping-result', 'subscriptions-sort-type',
  'subscriptions-collapse', 'subscriptions-expand-now', 'subscription-pin', 'exclude-routes', 'exclude-routes-set',
];

async function download(url, agent) {
  let res;
  try {
    res = await fetch(url, {
      headers: {
        'user-agent': agent || `wisp/${VERSION} browser`,
        'x-hwid': HWID,
        'x-device-os': 'Windows',
        'x-ver-os': os.release(),
        'x-device-model': 'WISP Browser',
      },
      signal: AbortSignal.timeout(9000), // как в Happ: дольше 9 секунд — берём запасной адрес
    });
  } catch {
    throw new Error('Сервер подписки не отвечает');
  }
  if (!res.ok) throw new Error('Сервер подписки ответил ' + res.status);
  return { headers: res.headers, text: await res.text() };
}

function readParams(headers, text) {
  const params = {};
  if (!/^\s*[[{]/.test(text) && !text.includes('://')) text = Buffer.from(text, 'base64').toString('utf8');
  // В подписках-списках параметры могут лежать в самом тексте: «#profile-title: Имя».
  for (const [, name, value] of text.matchAll(/^#([a-z-]+):[ \t]*(.+)$/gm)) {
    if (PARAMS.includes(name)) params[name] = decode(value);
  }
  for (const name of PARAMS) {
    const value = headers.get(name);
    if (value) params[name] = decode(value);
  }
  return params;
}

const validRoute = (r) => {
  const [ip, mask] = r.split('/');
  const kind = net.isIP(ip);
  return kind && (mask === undefined || (/^\d+$/.test(mask) && Number(mask) <= (kind === 4 ? 32 : 128)));
};

async function load({ sub: id, url, spare = [], agent }) {
  const file = subFile(id);
  let answer;
  let problem;
  for (const address of [url, ...spare]) {
    if (!/^https:\/\/\S+$/i.test(address || '')) continue;
    try {
      answer = await download(address, agent);
      break;
    } catch (e) {
      problem = problem || e;
    }
  }
  if (!answer) {
    note('подписка не загрузилась: ' + (problem?.message || 'нет адреса'));
    throw problem || new Error('Нужна ссылка, начинающаяся с https://');
  }
  const { headers, text } = answer;
  if (headers.get('x-hwid-max-devices-reached') === 'true' || headers.get('x-hwid-limit') === 'true') {
    throw new Error('Достигнут предел устройств. Удалите лишнее в личном кабинете.');
  }
  let list;
  try { list = [].concat(JSON.parse(text)); } catch { list = fromLinks(text); }
  const servers = {};
  const notes = {};
  for (const p of list) {
    if (!Array.isArray(p?.outbounds)) continue;
    const base = (p.remarks || 'Сервер').trim();
    let name = base;
    for (let n = 2; name in servers; n++) name = `${base} ${n}`;
    servers[name] = p;
    const caption = p.meta?.serverDescription;
    if (typeof caption === 'string' && caption.trim()) notes[name] = caption.trim().slice(0, 30);
  }
  const names = Object.keys(servers);
  if (!names.length) throw new Error('По этой ссылке нет серверов');

  const params = readParams(headers, text);
  const routes = [params['exclude-routes'], params['exclude-routes-set']].join(' ').split(/[\s,]+/).filter((r) => r && validRoute(r));
  const record = { servers, routes };
  subs.set(id, record);
  fs.writeFileSync(file, JSON.stringify(record));
  note(`подписка обновлена, серверов: ${names.length}`);

  // Конфиг включённого сервера изменился — тихо перезапускаем его с новым.
  if (core?.sub === id && !core.text && servers[core.name]
    && JSON.stringify([servers[core.name], routes]) !== JSON.stringify([core.profile, core.routes])) {
    core.profile = servers[core.name];
    core.routes = routes;
    note('настройки сервера изменились, перезапуск');
    restartCore();
  }
  return { servers: names, notes, params };
}

async function forget({ sub: id }) {
  const file = subFile(id);
  subs.delete(id);
  fs.rmSync(file, { force: true });
  runs.delete(id);
  await closePeek(id);
  if (core?.text && core.sub === id) await stop();
  mihomo.forget(id);
  return {};
}

// ---------- сеть ----------

const NO_MAC = '00:00:00:00:00:00';
const ifaceByIp = (ip) => Object.entries(os.networkInterfaces())
  .flatMap(([name, list]) => list.map((a) => ({ name, ...a })))
  .find((a) => a.address === ip);

const sourceIp = () => new Promise((done) => {
  const s = dgram.createSocket('udp4');
  s.on('error', () => { s.close(); done(null); });
  s.connect(53, '1.1.1.1', () => { const { address } = s.address(); s.close(); done(address); });
});

const reachable = (localAddress) => new Promise((done) => {
  const s = net.connect({ host: '77.88.8.8', port: 443, localAddress });
  const end = (ok) => { s.destroy(); done(ok); };
  s.setTimeout(1500, () => end(false));
  s.on('connect', () => end(true));
  s.on('error', () => end(false));
});

// Если на компьютере включён другой VPN, он заворачивает в себя весь трафик, и пинг
// показывает его, а не наши серверы. Находим настоящую сетевую карту и ходим через неё.
// Другого VPN нет — ничего не трогаем (null).
// Сети нет вовсе — undefined.
let ifaceCache = { key: '', name: null, until: 0 };
async function realInterface() {
  const top = ifaceByIp(await sourceIp());
  if (!top) return undefined;
  if (top.mac !== NO_MAC) return null;
  const table = await new Promise((done) => execFile('route', ['print', '-4', '0.0.0.0'], { windowsHide: true }, (_e, out) => done(out || '')));
  const cards = [...table.matchAll(/^\s*0\.0\.0\.0\s+0\.0\.0\.0\s+\d+\.\d+\.\d+\.\d+\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+)\s*$/gm)]
    .map((m) => ({ card: ifaceByIp(m[1]), metric: Number(m[2]) }))
    .filter(({ card }) => card && card.mac !== NO_MAC)
    .sort((a, b) => a.metric - b.metric);
  const key = cards.map(({ card }) => card.address).join();
  if (key !== ifaceCache.key || (!ifaceCache.name && Date.now() > ifaceCache.until)) {
    ifaceCache = { key, name: null, until: Date.now() + 60000 };
    for (const { card } of cards) {
      if (await reachable(card.address)) { ifaceCache.name = card.name; break; }
    }
  }
  return ifaceCache.name;
}

const freePort = () => new Promise((done) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); });
});

const portOpen = (port) => new Promise((done) => {
  const s = net.connect(port, '127.0.0.1', () => { s.destroy(); done(true); });
  s.on('error', () => done(false));
});

// ---------- Xray ----------

// Xray 26.12 убрал settings.vnext и settings.servers: переводим в плоский вид.
function flatten(outbound) {
  const s = outbound.settings;
  const server = s?.vnext?.[0];
  if (server) outbound.settings = { address: server.address, port: server.port, ...server.users[0] };
  else if (s?.servers?.[0]) outbound.settings = { ...s.servers[0] };
}

function buildConfig(profile, { port, iface, forPing, routes, meter }) {
  const cfg = structuredClone(profile);
  delete cfg.remarks;
  delete cfg.meta;
  cfg.log = { loglevel: 'error', access: 'none' };
  cfg.outbounds.forEach(flatten);
  cfg.inbounds = [{
    tag: 'socks', listen: '127.0.0.1', port, protocol: 'socks', settings: { udp: true },
    sniffing: { enabled: !forPing, destOverride: ['http', 'tls', 'quic'] },
  }];
  if (meter) {
    // Счётчики трафика: из них окошко считает скорость.
    cfg.stats = {};
    cfg.policy = { ...cfg.policy, system: { ...cfg.policy?.system, statsInboundUplink: true, statsInboundDownlink: true } };
    cfg.metrics = { tag: 'metrics', listen: '127.0.0.1:' + meter };
  }
  const direct = cfg.outbounds.find((o) => o.protocol === 'freedom')?.tag;
  if (routes?.length && direct && !forPing) {
    cfg.routing = { ...cfg.routing, rules: [{ type: 'field', ip: routes, outboundTag: direct }, ...(cfg.routing?.rules || [])] };
  }
  if (iface) {
    // Только серверы, заданные адресом: имя при включённом чужом VPN он же и подменяет.
    for (const o of cfg.outbounds) {
      if (!net.isIP(o.settings?.address || '')) continue;
      o.streamSettings = { ...o.streamSettings, sockopt: { ...o.streamSettings?.sockopt, interface: iface } };
    }
  }
  if (forPing) {
    // Для пинга нужны только серверы и выбор между ними, без списков сайтов и DNS.
    delete cfg.dns;
    if (cfg.routing) {
      cfg.routing.domainStrategy = 'AsIs';
      cfg.routing.rules = (cfg.routing.rules || []).filter((r) => !r.domain && !r.ip && !r.protocol
        && (!r.port || r.port === '0-65535') && !r.inboundTag?.includes('dns-proxy'));
    }
  }
  return cfg;
}

async function startXray(profile, options) {
  const { port } = options;
  const child = spawn(XRAY, ['run', '-config', 'stdin:'], { windowsHide: true });
  children.add(child);
  child.gone = new Promise((done) => {
    child.on('exit', () => { children.delete(child); done(); });
    child.on('error', () => { children.delete(child); done(); });
  });
  let log = '';
  const collect = (d) => { log = (log + d).slice(-1500); };
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  child.stdin.on('error', () => {});
  child.stdin.end(JSON.stringify(buildConfig(profile, options)));
  for (let n = 0; n < 200; n++) {
    await sleep(40);
    if (!children.has(child)) throw new Error('Xray не запустился: ' + log.trim().slice(-200));
    if (await portOpen(port)) return child;
  }
  child.kill();
  throw new Error('Xray не запустился вовремя');
}

// ---------- пинг ----------

// Соединение с сайтом через SOCKS5. sock.ready — когда можно писать.
function dial(port, host, hostPort) {
  const sock = net.connect(port, '127.0.0.1');
  sock.setNoDelay(true);
  sock.ready = new Promise((done, fail) => {
    let greeted = false;
    const answer = (d) => {
      if (!greeted) {
        greeted = true;
        const name = Buffer.from(host);
        sock.write(Buffer.concat([Buffer.from([5, 1, 0, 3, name.length]), name, Buffer.from([hostPort >> 8, hostPort & 255])]));
        return;
      }
      sock.off('data', answer);
      d[1] === 0 ? done() : fail(new Error('отказ'));
    };
    sock.on('connect', () => sock.write(Buffer.from([5, 1, 0])));
    sock.on('data', answer);
    sock.on('error', fail);
    sock.on('close', () => fail(new Error('закрыто')));
  });
  sock.ready.catch(() => {});
  return sock;
}

// Первый ответ включает установку соединения, следующие два идут по уже открытому —
// это и есть чистая задержка (в Happ режим keepalive).
function attempt(port, { url, head }, onFirst) {
  const { protocol, hostname, port: urlPort, pathname, search } = new URL(url);
  const secure = protocol === 'https:';
  const sock = dial(port, hostname, Number(urlPort) || (secure ? 443 : 80));
  const times = [];
  let started = Date.now();
  let buf = '';
  let finish;
  const result = new Promise((done) => { finish = done; });
  const end = () => { sock.destroy(); finish(times); };
  sock.on('error', end);
  sock.on('close', end);
  sock.ready.then(() => {
    const io = secure ? tls.connect({ socket: sock, servername: hostname }) : sock;
    const ask = () => {
      if (times.length) started = Date.now();
      io.write(`${head ? 'HEAD' : 'GET'} ${pathname}${search} HTTP/1.1\r\nHost: ${hostname}\r\nUser-Agent: Mozilla/5.0\r\n\r\n`);
    };
    io.on('error', end);
    io.on('data', (d) => {
      buf += d.toString('latin1');
      if (!buf.includes('\r\n\r\n')) return;
      const code = Number(buf.match(/^HTTP\/1\.[01] (\d+)/)?.[1]);
      // Страница-заглушка вместо пустого ответа 204 — это не наш сервер.
      if (url === PING_URL ? code !== 204 : !(code >= 200 && code < 400)) return end();
      buf = '';
      times.push(Date.now() - started);
      if (times.length === 1) onFirst();
      // Ответ с телом повторно по тому же соединению не меряем.
      times.length < 3 && (code === 204 || head) ? ask() : end();
    });
    ask();
  }, end);
  return { result, end };
}

// Закрытая страна в первые мгновения молчит: ядро ещё не знает, что прямой путь закрыт.
// Поэтому не ждём одно зависшее соединение, а каждые 0,7 с пробуем новое.
async function measure(port, { url = PING_URL, head = false, limit = PING_LIMIT } = {}) {
  const deadline = Date.now() + limit;
  const tries = [];
  let winner = null;
  while (!winner && Date.now() < deadline) {
    const t = attempt(port, { url, head }, () => { winner = winner || t; });
    tries.push(t);
    for (let n = 0; n < PING_RETRY / 20 && !winner; n++) await sleep(20);
  }
  for (const t of tries) if (t !== winner) t.end();
  if (!winner) return null;
  const cut = setTimeout(winner.end, 3000);
  const [first, ...rest] = await winner.result;
  clearTimeout(cut);
  return rest.length ? Math.min(...rest) : first;
}

// Ядро уже разобралось, какие пути живы? Проверяем: новое соединение отвечает сразу, а не виснет.
async function settled(port) {
  for (let n = 0; n < 4; n++) {
    let quick = false;
    const t = attempt(port, { url: PING_URL, head: true }, () => { quick = true; });
    for (let k = 0; k < 60 && !quick; k++) await sleep(20);
    t.end();
    if (quick) return;
  }
}

const tcpPing = (host, port, localAddress) => new Promise((done) => {
  const started = Date.now();
  const s = net.connect({ host, port, localAddress });
  const end = (ms) => { s.destroy(); done(ms); };
  s.setTimeout(2000, () => end(null));
  s.on('connect', () => end(Date.now() - started));
  s.on('error', () => end(null));
});

const icmpPing = (host, source) => new Promise((done) => {
  execFile('ping', ['-n', '1', '-w', '2000', ...(source ? ['-S', source] : []), host], { windowsHide: true }, (_e, out) => {
    const m = String(out).match(/[=<](\d+)\S*\s+TTL=/i);
    done(m ? Math.max(1, Number(m[1])) : null);
  });
});

// TCP и ICMP меряют дорогу до самого сервера. Прямой адрес закрыт — берём следующий из конфига.
const plainOne = (type, iface, host, port) => {
  const source = iface && os.networkInterfaces()[iface]?.find((a) => a.family === 'IPv4')?.address;
  const from = net.isIP(host) ? source : undefined;
  return type === 'tcp' ? tcpPing(host, port, from) : icmpPing(host, from);
};

async function plainPing(profile, type, iface) {
  const seen = new Set();
  for (const outbound of structuredClone(profile.outbounds)) {
    flatten(outbound);
    const { address, port } = outbound.settings || {};
    if (!address || !port || seen.has(address)) continue;
    if (seen.size >= 3) break;
    seen.add(address);
    const ms = await plainOne(type, iface, address, Number(port));
    if (ms !== null) return ms;
  }
  return null;
}

let pingRun = 0;
async function ping(request) {
  if (request.mihomo) return pingMihomo(request);
  const { sub: id, names, type = 'proxy', url, limit } = request;
  const run = ++pingRun;
  const queue = (names || Object.keys(getSub(id)?.servers || {})).slice();
  const iface = await realInterface();
  const how = { url: /^https?:\/\/\S+$/i.test(url || '') ? url : PING_URL, head: type === 'proxy-head', limit: limit || PING_LIMIT };
  const worker = async () => {
    while (queue.length && run === pingRun) {
      const name = queue.shift();
      let ms = null;
      let child = null;
      try {
        if (type === 'tcp' || type === 'icmp') {
          ms = await plainPing(getServer(id, name), type, iface);
        } else if (core?.child && !core.text && core.sub === id && core.name === name) {
          ms = await measure(core.port, how); // включённый сервер меряем по живому соединению
        } else {
          const port = await freePort();
          child = await startXray(getServer(id, name), { port, iface, forPing: true });
          ms = await measure(port, how);
        }
      } catch {}
      child?.kill();
      if (run === pingRun) send({ event: 'ping', sub: id, name, ms });
    }
  };
  await Promise.all(Array.from({ length: PING_PARALLEL }, worker));
  return { done: run === pingRun };
}

function pingStop({ sub: id, mihomo: other } = {}) {
  if (other) runs.delete(id);
  else pingRun++;
  return {};
}

// ---------- Mihomo ----------

const update = require('./update')(DIR, dial);
const mihomo = require('./mihomo')(DIR, DATA, { children, portOpen, sleep, fetchFile: update.fetchFile });
const AGENTS = [`mihomo/1.19.35 wisp/${VERSION}`, 'clash.meta']; // по ним провайдер понимает, какой конфиг отдать

const showCore = (percent) => send({ event: 'core', percent });
const getCore = async () => {
  await mihomo.install(core?.port, showCore);
  return {};
};
const needCore = () => mihomo.ensure(core?.port, showCore);

// Временное ядро: без правил, только серверы и группы. Живёт ещё 20 секунд, вдруг откроют следующую группу.
const peeks = new Map(); // id → { text, iface, child: Promise, users, timer }
async function glance(id, text, work) {
  await needCore();
  const iface = await realInterface();
  let peek = peeks.get(id);
  if (peek && (peek.text !== text || peek.iface !== iface)) {
    await closePeek(id);
    peek = peeks.get(id);
  }
  if (!peek) {
    peek = { text, iface, users: 0, timer: 0 };
    peek.child = (async () => mihomo.start(id, text, { port: await freePort(), meter: await freePort(), iface, bare: true }))();
    peeks.set(id, peek);
  }
  const mine = peek;
  clearTimeout(mine.timer);
  mine.users++;
  try {
    const child = await mine.child;
    if (!children.has(child)) throw new Error('Временное ядро остановилось');
    return await work(child);
  } catch (e) {
    if (peeks.get(id) === mine) peeks.delete(id);
    mine.child.then((c) => c.kill(), () => {});
    throw e;
  } finally {
    if (!--mine.users && peeks.get(id) === mine) mine.timer = setTimeout(() => closePeek(id), 20000);
  }
}

async function closePeek(id) {
  const peek = peeks.get(id);
  if (!peek) return;
  clearTimeout(peek.timer);
  peeks.delete(id);
  const child = await peek.child.catch(() => null);
  if (child) { child.kill(); await child.gone; }
}

async function loadMihomo({ sub: id, url, spare = [] }) {
  subFile(id);
  let text = '';
  let problem;
  search: for (const address of [url, ...spare]) {
    if (!/^https:\/\/\S+$/i.test(address || '')) continue;
    for (const agent of AGENTS) {
      try {
        const answer = await download(address, agent);
        if (mihomo.isConfig(answer.text)) { text = answer.text; break search; }
      } catch (e) { problem = e; break; }
    }
  }
  if (!text) throw problem || new Error('Провайдер не отдаёт конфиг для Mihomo');
  const found = await glance(id, text, (child) => mihomo.groups(child, text));
  if (!found.groups.length) throw new Error('В конфиге Mihomo нет групп');
  mihomo.write(id, text);
  note(`конфиг Mihomo обновлён, групп: ${found.groups.length}`);
  if (core?.sub === id && core.text && core.text !== text) {
    core.text = text;
    restartCore();
  }
  return found;
}

// Выбор человека. Варианта больше нет в конфиге — остаётся тот, что решил провайдер.
async function applyPicks(child, picks) {
  await Promise.all(Object.entries(picks || {}).map(([group, name]) => mihomo.pick(child, group, name).catch(() => {})));
}

// В первый раз ядро качает списки правил и пока обрывает все соединения сразу. Это не «сервер не отвечает», ждём.
async function prepared(target) {
  for (const until = Date.now() + 30000; Date.now() < until && target === core; await sleep(200)) {
    const sock = dial(target.port, 'www.gstatic.com', 80);
    const started = Date.now();
    await new Promise((done) => {
      sock.ready.then(() => sock.write('HEAD /generate_204 HTTP/1.1\r\nHost: www.gstatic.com\r\n\r\n'), () => {});
      sock.on('close', done);
      sock.on('error', done);
      setTimeout(done, 300);
    });
    sock.destroy();
    if (Date.now() - started >= 250) return;
    if (sock.bytesRead > 20) return; // ответ сайта, а не одно приветствие SOCKS
  }
}

// Ответа нет: вдруг выбранная группа держится за неживой сервер. Проверяем её и пробуем ещё раз.
async function secondTry(target) {
  const child = target.child;
  if (!child || target !== core) return null;
  const all = await mihomo.catalog(child).catch(() => ({}));
  const names = [...new Set(Object.values(target.picks || {}))].filter((n) => all[n]?.all);
  await Promise.all(names.map((n) => mihomo.delay(child, all, n, PING_URL, 5000)));
  return target === core ? measure(target.port) : null;
}

async function pick({ sub: id, group, name }) {
  if (!core?.text || core.sub !== id) return {};
  core.picks = { ...core.picks, [group]: name };
  if (core.child) {
    await mihomo.pick(core.child, group, name);
    await mihomo.cut(core.child, group).catch(() => {});
  }
  return {};
}

// Кто сейчас работает внутри групп.
const isLive = (id) => !!(core?.child && core.text && core.sub === id);
async function nows({ sub: id }) {
  return isLive(id) ? mihomo.current(core.child) : {};
}

const runs = new Map(); // id → номер замера: новый отменяет прежний, но только у своей подписки
async function pingMihomo({ sub: id, names, type, url, limit }) {
  const run = {};
  runs.set(id, run);
  const actual = () => runs.get(id) === run;
  const queue = [...names];
  const live = isLive(id);
  const text = live ? core.text : mihomo.read(id);
  const plain = type === 'tcp' || type === 'icmp';
  const iface = plain ? await realInterface() : null;
  const tried = new Map(); // один сервер стоит во многих группах, меряем его один раз
  const reach = (host, port) => {
    const key = host + ' ' + port;
    if (!tried.has(key)) tried.set(key, plainOne(type, iface, host, port));
    return tried.get(key);
  };
  async function plainDelay(all, name, hosts) {
    const known = mihomo.leaves(all, name).map((n) => hosts.get(n)).filter(Boolean);
    if (!known.length) return undefined; // напрямую или адрес неизвестен: мерить нечего
    const answers = await Promise.all(known.map((at) => reach(at.host, at.port)));
    const good = answers.filter((ms) => ms !== null);
    return good.length ? Math.min(...good) : null;
  }
  const check = /^https?:\/\/\S+$/i.test(url || '') ? url : PING_URL;
  const work = async (child) => {
    const all = await mihomo.catalog(child);
    const hosts = plain ? mihomo.hosts(id, text, !live) : null;
    const one = async () => { // ядро одно на всех, можно шире
      while (queue.length && actual()) {
        const name = queue.shift();
        const ms = await (plain ? plainDelay(all, name, hosts) : mihomo.delay(child, all, name, check, limit || 5000)).catch(() => null);
        if (actual()) send({ event: 'ping', sub: id, name, ms });
      }
    };
    const who = async () => { const now = await mihomo.current(child).catch(() => null); if (now && actual()) send({ event: 'now', sub: id, now }); };
    await Promise.all(Array.from({ length: 20 }, one));
    await who();
  };
  if (live) await work(core.child);
  else await glance(id, text, work);
  return { done: actual() };
}

// ---------- подключение ----------

let core = null;   // { sub, name, profile, routes, port, meter, iface, child, restarts }, у Mihomo вместо profile: text, picks
let turn = 0;      // номер последней команды: старые попытки сами сходят со сцены

async function launch(target) {
  const child = target.text ? await mihomo.start(target.sub, target.text, target) : await startXray(target.profile, target);
  if (target.text) await applyPicks(child, target.picks);
  if (target !== core) return void child.kill(); // пока запускались, выбрали другой
  target.child = child;
  child.gone.then(() => {
    if (target !== core || target.child !== child) return;
    // Ядро упало само: поднимаем, но не бесконечно.
    target.child = null;
    note('ядро остановилось само, перезапуск');
    target.restarts = target.restarts.filter((t) => Date.now() - t < 60000);
    if (target.restarts.push(Date.now()) > 3) { core = null; return send({ event: 'dropped' }); }
    launch(target).catch(() => { if (target === core) { core = null; send({ event: 'dropped' }); } });
  });
}

async function stop() {
  turn++;
  await killCore();
  return {};
}

async function killCore() {
  const old = core;
  core = null;
  if (old?.child) { old.child.kill(); await old.child.gone; }
}

async function restartCore() {
  const target = core;
  if (!target?.child) return;
  const { child } = target;
  target.child = null;
  child.kill();
  await child.gone;
  if (target !== core) return;
  launch(target).catch(() => { if (target === core) { core = null; send({ event: 'dropped' }); } });
}

async function connect({ sub: id, name, mihomo: other, picks }) {
  const text = other ? mihomo.read(id) : '';
  if (other && !text) throw new Error('Конфига Mihomo ещё нет, обновите подписку');
  const profile = text ? null : getServer(id, name);
  const mine = ++turn;
  if (text) await needCore();
  if (mine !== turn) throw new Error('cancelled');
  await killCore();
  const iface = await realInterface();
  // Мимо чужого VPN не вышло — пробуем обычным путём, через него.
  for (const via of iface ? [iface, null] : [null]) {
    if (mine !== turn) throw new Error('cancelled');
    const target = {
      sub: id, name, profile, text, picks, routes: text ? [] : getSub(id).routes || [], port: await freePort(), meter: await freePort(), iface: via,
      refused: via ? null : iface, child: null, restarts: [],
    };
    core = target;
    try {
      await launch(target);
      if (mine !== turn) throw new Error('cancelled');
    } catch (e) {
      if (core === target) core = null;
      throw mine === turn ? e : new Error('cancelled');
    }
    if (text) await prepared(target);
    let ms = mine === turn ? await measure(target.port) : null;
    if (text && ms === null && mine === turn) ms = await secondTry(target);
    if (ms !== null && mine === turn) await settled(target.port);
    if (mine !== turn) { target.child?.kill(); throw new Error('cancelled'); }
    if (ms !== null) {
      note(`подключено: ${name}, ${ms} мс${via ? ', мимо другого VPN' : ''}`);
      return { port: target.port, ms };
    }
    note(`нет ответа: ${name}${via ? ', пробую через другой VPN' : ''}`);
    core = null;
    target.child?.kill();
  }
  throw new Error('Сервер не отвечает, попробуйте другой');
}

// Включили или выключили другой VPN, сменилась сеть — перестраиваемся на ходу.
setInterval(async () => {
  const target = core;
  if (!target?.child) return;
  const iface = await realInterface();
  if (target !== core || !target.child || iface === undefined) return;
  if (iface === target.iface || (iface && iface === target.refused)) return;
  target.iface = iface;
  note(iface ? 'включился другой VPN, идём мимо него' : 'другой VPN выключился');
  await restartCore();
}, 5000).unref();

// Сколько байт прошло через включённый сервер.
async function stats() {
  if (!core?.child) return null;
  if (core.text) return mihomo.traffic(core.child);
  const res = await fetch(`http://127.0.0.1:${core.meter}/debug/vars`, { signal: AbortSignal.timeout(1500) });
  const { up, down } = await res.json().then((v) => ({ up: v.stats?.inbound?.socks?.uplink || 0, down: v.stats?.inbound?.socks?.downlink || 0 }));
  return { up, down };
}

// Какой адрес видят сайты: спрашиваем через сам VPN.
async function whoami() {
  if (!core) return null;
  const { port } = core;
  const tries = [0, 2000, 4000].map((delay) => sleep(delay).then(() => askAddress(port)));
  return Promise.any(tries).catch(() => null);
}

async function askAddress(port) {
  const host = 'www.cloudflare.com';
  const sock = dial(port, host, 443);
  const cut = setTimeout(() => sock.destroy(), 6000);
  try {
    await sock.ready;
    const text = await new Promise((done, fail) => {
      let body = '';
      const io = tls.connect({ socket: sock, servername: host }, () => {
        io.write(`GET /cdn-cgi/trace HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`);
      });
      io.on('data', (d) => { body += d; });
      io.on('end', () => done(body));
      io.on('close', () => done(body));
      io.on('error', fail);
    });
    const ip = text.match(/^ip=(\S+)/m)?.[1];
    if (!ip) throw new Error('пустой ответ');
    return { ip, country: text.match(/^loc=([A-Z]{2})/m)?.[1] || '' };
  } finally {
    clearTimeout(cut);
    sock.destroy();
  }
}

async function report() {
  const run = (file, args) => new Promise((done) => execFile(file, args, { windowsHide: true }, (_e, out) => done(String(out).split('\n')[0].trim())));
  const iface = await realInterface();
  return {
    text: [
      `Помощник ${VERSION}, Node ${process.version}, Windows ${os.release()}`,
      await run(XRAY, ['version']),
      mihomo.version(),
      'Другой VPN на компьютере: ' + (iface === undefined ? 'нет сети' : iface ? 'включён' : 'нет'),
      'Сервер: ' + (core ? (core.text ? 'по группам Mihomo' : core.name) : 'не подключён'),
      '', ...journal,
    ].join('\n'),
  };
}

// ---------- обновление ----------

const latest = () => update.latest(core?.port);
const getUpdate = ({ version }) => update.get(version, core?.port, (percent) => send({ event: 'update', percent }));
const install = ({ version }) => {
  note('ставлю версию ' + version);
  return update.install(version);
};

// ---------- связь с Chrome: 4 байта длины + JSON ----------

function send(message) {
  const body = Buffer.from(JSON.stringify(message));
  const head = Buffer.alloc(4);
  head.writeUInt32LE(body.length);
  process.stdout.write(Buffer.concat([head, body]));
}

const commands = { load, forget, connect, stop, ping, pingStop, stats, whoami, report, latest, getUpdate, install, getCore, loadMihomo, pick, nows };

let input = Buffer.alloc(0);
process.stdin.on('data', (chunk) => {
  input = Buffer.concat([input, chunk]);
  while (input.length >= 4) {
    const size = input.readUInt32LE(0);
    if (size > 1 << 20) quit();
    if (input.length < 4 + size) break;
    const message = JSON.parse(input.subarray(4, 4 + size).toString('utf8'));
    input = input.subarray(4 + size);
    Promise.resolve()
      .then(() => {
        const run = Object.hasOwn(commands, message.cmd) && commands[message.cmd];
        if (!run) throw new Error('Неизвестная команда');
        return run(message);
      })
      .then((data) => send({ id: message.id, ok: true, data }))
      .catch((e) => send({ id: message.id, ok: false, error: e.message }));
  }
});

// Браузер закрылся — гасим всё, что запускали.
function quit() {
  for (const c of children) c.kill();
  process.exit(0);
}
process.stdin.on('end', quit);
process.stdin.on('close', quit);
process.stdout.on('error', quit);
