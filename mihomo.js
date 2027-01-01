// Второе ядро, Mihomo (сборка Prizrak-Core: умеет группы smart). Конфиг целиком приходит по ссылке подписки.
// Сами его не разбираем: убираем лишнее, а группы и серверы спрашиваем у ядра, оно понимает любой конфиг.
const fs = require('fs');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');

const VERSION = 'v1.19.35-r1';
const OWN = 'https://github.com/KimberlyWay/wisp-browser/releases/download/mihomo-1.19.35-r1/'; // копии лежат у нас: чужие ссылки меняются
const CORE = {
  url: `${OWN}prizrak-core-windows-amd64-compatible-${VERSION}.zip`,
  sha256: 'a5e56949d00b10a69043f18998a4536d655a5c29592d797d20359dca0b0f280b',
};
const MODEL = { // по ней группы smart выбирают сервер
  url: OWN + 'Model.bin',
  sha256: '23633022a815fb34e510befe1c176ba50af3ced48f08b172454f4cd6b8327788',
};

// Чужой конфиг рассчитан на целую систему. Порты, TUN и доступ снаружи задаём только мы.
const OURS = new RegExp('^(port|(socks|redir|tproxy|mixed)-port|allow-lan|bind-address|lan-.*|authentication|skip-auth-prefixes'
  + '|external-.*|secret|listeners|tunnels|tun|tuic-server|ss-config|vmess-config|iptables|ebpf|inbound-.*|interface-name|routing-mark'
  + '|log-level|unified-delay|find-process-mode|enable-process|profile|ntp|lgbm-.*|mode)$');
const RULES = /^(rules|rule-providers|sub-rules|dns|hosts|sniffer)$/;

// Делит текст на куски по ключам верхнего уровня.
function blocks(text) {
  const out = [{ key: '', lines: [] }];
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (/^(---|\.\.\.)/.test(line)) continue;
    const key = line.match(/^(?:"([^"]+)"|'([^']+)'|([^\s#'"\-{[][^:]*?))\s*:(?:\s|$)/);
    if (key) out.push({ key: key[1] || key[2] || key[3], lines: [] });
    out.at(-1).lines.push(line);
  }
  return out;
}

const isConfig = (text) => {
  const keys = blocks(text).map((b) => b.key);
  return keys.includes('proxy-groups') && (keys.includes('proxies') || keys.includes('proxy-providers'));
};

// bare — только серверы и группы: для списка и пинга правила не нужны.
function build(text, { port, meter, secret, iface, bare }) {
  const kept = blocks(text).filter(({ key }) => !OURS.test(key) && !(bare && RULES.test(key)));
  for (const b of kept) if (b.key === 'dns') b.lines = b.lines.filter((line) => !/^\s+["']?listen["']?\s*:/.test(line));
  const own = {
    'mixed-port': port, 'allow-lan': false, 'bind-address': '127.0.0.1',
    'external-controller': '127.0.0.1:' + meter, secret,
    mode: 'rule', 'log-level': 'warning', 'unified-delay': true, 'find-process-mode': 'off',
    tun: { enable: false }, profile: { 'store-selected': false, 'store-fake-ip': false }, 'lgbm-auto-update': false,
    ...(iface && { 'interface-name': iface }),
    ...(bare && { rules: ['MATCH,DIRECT'] }),
    // Включён другой VPN: системный DNS и порт 53 он забирает себе, а мы идём мимо. Свой DNS в конфиге важнее.
    ...(iface && !kept.some((b) => b.key === 'dns') && { dns: { enable: true, ipv6: false, nameserver: ['https://77.88.8.8/dns-query', 'https://8.8.8.8/dns-query'] } }),
  };
  return [...kept.flatMap((b) => b.lines), ...Object.entries(own).map(([k, v]) => `${k}: ${JSON.stringify(v)}`), ''].join('\n');
}

// Ядро не сообщает адреса серверов (нужны для пинга TCP и ICMP) и описания. Берём их из текста,
// обе записи: в строку и столбиком.
function value(item, key) {
  const m = item.match(new RegExp(`(?:^|[{,\\s-])["']?${key}["']?\\s*:\\s*("(?:[^"\\\\]|\\\\.)*"|'(?:[^']|'')*'|[^,}\\n#]+)`));
  if (!m) return '';
  const raw = m[1].trim();
  if (raw[0] === "'") return raw.slice(1, -1).replaceAll("''", "'");
  if (raw[0] !== '"') return raw;
  try { return JSON.parse(raw.replace(/\\U([0-9a-fA-F]{8})/g, (_s, hex) => String.fromCodePoint(parseInt(hex, 16)))); } catch { return raw.slice(1, -1); }
}

// Элементы списка: первый отступ с «- » задаёт уровень.
function items(text, key) {
  const out = [];
  for (const { lines } of blocks(text).filter((b) => b.key === key)) {
    const indent = lines.slice(1).find((line) => /^\s*-\s/.test(line))?.match(/^\s*/)[0];
    let open = false;
    for (const line of lines.slice(1)) {
      if (line.startsWith(indent + '- ')) { out.push(line); open = true; }
      else if (open && (!line.trim() || line.startsWith(indent + ' '))) out[out.length - 1] += '\n' + line;
      else open = false;
    }
  }
  return out;
}

function addresses(text) {
  const out = new Map();
  for (const item of [...items(text, 'proxies'), ...items(text, 'proxy-providers')]) {
    const host = value(item, 'server').replace(/^\[|\]$/g, '');
    if (host) out.set(value(item, 'name'), { host, port: Number(value(item, 'port')) });
  }
  return out;
}

// Описания, которые задал провайдер. Ключи те же, что понимает Prizrak Box.
function notes(text) {
  const out = {};
  const add = (key, names) => {
    for (const item of items(text, key)) {
      const note = names.map((n) => value(item, n)).find(Boolean);
      if (note) out[value(item, 'name')] = note.slice(0, 80);
    }
  };
  add('proxies', ['serverDescription', 'server_description', 'server-description', 'description']);
  add('proxy-groups', ['description']);
  return out;
}

module.exports = (dir, data, { children, portOpen, sleep, fetchFile }) => {
  const bin = path.join(dir, 'bin');
  // Версия в имени файла: новое ядро ложится рядом со старым и не мешает ему работать.
  const exe = path.join(bin, `prizrak-core-${VERSION}.exe`);
  const model = path.join(bin, `model-${MODEL.sha256.slice(0, 8)}.bin`);
  const has = () => fs.existsSync(exe) && fs.existsSync(model);
  const last = (pattern) => { try { return fs.readdirSync(bin).filter((n) => pattern.test(n)).sort().map((n) => path.join(bin, n)).pop(); } catch { return undefined; } };
  const usable = () => {
    if (has()) return { exe, model };
    const old = { exe: last(/^prizrak-core-v.*\.exe$/), model: last(/^model-[0-9a-f]{8}\.bin$/) };
    return old.exe && old.model ? old : null;
  };
  const textFile = (id) => path.join(data, id + '.yaml');
  // Здесь ядро хранит списки правил и опыт smart. У временного ядра папка своя, чтобы не мешать работающему.
  const home = (id, bare) => path.join(data, id + (bare ? '.peek' : '.mihomo'));

  let installing = null;
  const install = (port, progress) => (installing ||= download(port, progress).finally(() => { installing = null; }));

  // Ядра нет (антивирус, сбой) — качаем и ждём. Есть прошлое — работаем на нём, а новое качаем рядом.
  let tidy = false;
  async function ensure(port, progress) {
    if (has()) {
      if (!tidy) clean();
      tidy = true;
      return;
    }
    const ready = install(port, usable() ? () => {} : progress);
    if (usable()) ready.catch(() => {});
    else await ready;
  }

  // Прошлые версии. Занятую другим браузером уберём в следующий раз.
  function clean() {
    for (const old of fs.readdirSync(bin)) {
      if (/^(prizrak-core|model[-.])/i.test(old) && ![exe, model].includes(path.join(bin, old))) try { fs.rmSync(path.join(bin, old)); } catch {}
    }
  }

  async function download(port, progress) {
    if (has()) return;
    fs.mkdirSync(bin, { recursive: true });
    const zip = path.join(bin, `core-${process.pid}.zip`);
    const fresh = path.join(bin, `fresh-${process.pid}.bin`);
    const folder = path.join(bin, `core-${process.pid}`);
    try {
      await fetchFile(CORE.url, zip, CORE.sha256, port, (p) => progress(Math.floor(p * 0.72)));
      await fetchFile(MODEL.url, fresh, MODEL.sha256, port, (p) => progress(72 + Math.floor(p * 0.28)));
      fs.mkdirSync(folder, { recursive: true });
      await new Promise((done, fail) => execFile('C:/Windows/System32/tar.exe', ['-x', '-f', zip, '-C', folder], { windowsHide: true }, (e) => (e ? fail(new Error('архив не открылся')) : done())));
      const name = fs.readdirSync(folder).find((n) => n.endsWith('.exe'));
      // Второй браузер мог успеть раньше: тогда файл уже есть, и он такой же.
      const put = (from, to) => { try { fs.renameSync(from, to); } catch (e) { if (!fs.existsSync(to)) throw e; } };
      put(fresh, model);
      put(path.join(folder, name), exe);
      clean();
    } catch (e) {
      throw new Error('Ядро Mihomo не скачалось: ' + e.message);
    } finally {
      for (const f of [zip, fresh, folder]) fs.rmSync(f, { recursive: true, force: true });
    }
  }

  async function api(core, url, { method = 'GET', body, wait = 3000 } = {}) {
    const res = await fetch(`http://127.0.0.1:${core.meter}${url}`, {
      method, headers: { authorization: 'Bearer ' + core.secret }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(wait),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(JSON.parse(text || '{}').message || 'ядро ответило ' + res.status);
    return text ? JSON.parse(text) : {};
  }

  async function start(id, text, options) {
    const files = usable();
    if (!files) throw new Error('Ядро Mihomo не скачано');
    const place = home(id, options.bare);
    fs.mkdirSync(place, { recursive: true });
    const inside = path.join(place, 'Model.bin');
    const mark = path.join(place, 'model.txt');
    let known = '';
    try { known = fs.existsSync(inside) ? fs.readFileSync(mark, 'utf8') : ''; } catch {}
    if (known !== path.basename(files.model)) {
      fs.rmSync(inside, { force: true });
      try { fs.linkSync(files.model, inside); } catch { fs.copyFileSync(files.model, inside); }
      fs.writeFileSync(mark, path.basename(files.model));
    }
    const secret = crypto.randomBytes(16).toString('hex');
    const child = spawn(files.exe, ['-d', place, '-f', '-'], { windowsHide: true });
    children.add(child);
    child.secret = secret;
    child.meter = options.meter;
    child.gone = new Promise((done) => {
      const end = () => { children.delete(child); done(); };
      child.on('exit', end);
      child.on('error', end);
    });
    let log = '';
    const collect = (d) => { log = (log + d).slice(-3000); };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.stdin.on('error', () => {});
    child.stdin.end(build(text, { ...options, secret }));
    for (let n = 0; n < 500; n++) { // в первый раз ядро ещё скачивает списки правил
      await sleep(40);
      if (!children.has(child)) {
        const reason = log.match(/level=(?:fatal|error) msg="((?:[^"\\]|\\.)*)"/)?.[1] || log.trim().slice(-200);
        throw new Error('Mihomo не принял конфиг: ' + reason.slice(0, 200));
      }
      if (await portOpen(options.port)) {
        // Последнее слово за ядром: если чужой TUN или доступ из сети всё же включились, не работаем.
        const now = await api(child, '/configs');
        if (!now.tun?.enable && !now['allow-lan']) return child;
        child.kill();
        throw new Error('Конфиг провайдера меняет настройки всей системы, такой не запускаю');
      }
    }
    child.kill();
    throw new Error('Mihomo не запустился вовремя');
  }

  // Все серверы и группы. Серверы из вложенных списков ядро держит отдельно, добавляем и их.
  async function catalog(core) {
    const [{ proxies }, { providers }] = await Promise.all([api(core, '/proxies'), api(core, '/providers/proxies')]);
    const all = { ...proxies };
    for (const [provider, { proxies: inside, vehicleType }] of Object.entries(providers || {})) {
      if (vehicleType === 'Compatible') continue;
      for (const p of inside || []) all[p.name] ||= { ...p, provider };
    }
    return all;
  }

  // Группы так, как их видит ядро: вместе с серверами из вложенных списков и фильтров.
  async function groups(core, text) {
    const proxies = await catalog(core);
    const list = (proxies.GLOBAL?.all || Object.keys(proxies)).filter((n) => proxies[n]?.all && n !== 'GLOBAL' && !proxies[n].hidden);
    const main = blocks(text).filter((b) => b.key === 'rules').flatMap((b) => b.lines)
      .map((line) => line.match(/^\s*-\s*["']?MATCH\s*,\s*([^,"']+?)\s*(?:["',]|\s#|$)/)?.[1]).filter(Boolean).pop() || '';
    return {
      main,
      direct: Object.keys(proxies).filter((n) => proxies[n].type === 'Direct'),
      groups: list.map((name) => ({ name, type: proxies[name].type, all: proxies[name].all, icon: proxies[name].icon || '' })),
      notes: notes(text),
    };
  }

  // Кто сейчас работает внутри группы, до самого сервера. Fallback сам переходит на следующий живой, мы только показываем.
  // У smart и распределения одного сервера нет.
  function trace(proxies, name) {
    const seen = new Set();
    while (proxies[name]?.all && !seen.has(name)) {
      seen.add(name);
      name = proxies[name].now;
    }
    return proxies[name] && !proxies[name].all ? name : '';
  }

  async function current(core) {
    const proxies = await catalog(core);
    return Object.fromEntries(Object.keys(proxies).filter((n) => proxies[n].all && n !== 'GLOBAL').map((n) => [n, trace(proxies, n)]).filter(([, n]) => n));
  }

  // Серверы, через которые вариант может пойти: текущий, а если его нет — все внутри.
  function leaves(proxies, name, seen = new Set()) {
    if (seen.has(name) || !proxies[name]) return [];
    seen.add(name);
    const now = trace(proxies, name);
    return now ? [now] : proxies[name].all?.flatMap((m) => leaves(proxies, m, seen)) || [];
  }

  // Вложенные списки ядро скачивает в свою папку.
  function hosts(id, text, bare) {
    const out = addresses(text);
    const place = home(id, bare);
    const files = new Set();
    try { for (const f of fs.readdirSync(path.join(place, 'proxies'))) files.add(path.join(place, 'proxies', f)); } catch {}
    for (const b of blocks(text)) if (b.key === 'proxy-providers') for (const [, f] of b.lines.join('\n').matchAll(/\bpath["']?\s*:\s*["']?([^"'\s,}]+)/g)) files.add(path.resolve(place, f));
    for (const file of files) {
      if (!file.startsWith(place + path.sep)) continue;
      try { for (const [name, at] of addresses(fs.readFileSync(file, 'utf8'))) if (!out.has(name)) out.set(name, at); } catch {}
    }
    return out;
  }

  const point = (name) => '/proxies/' + encodeURIComponent(name);

  async function pick(core, group, name) {
    await api(core, point(group), { method: 'PUT', body: { name } });
  }

  // Открытые соединения остались бы на старом сервере.
  async function cut(core, group) {
    const { connections } = await api(core, '/connections');
    await Promise.all((connections || []).filter((c) => c.chains?.includes(group))
      .map((c) => api(core, '/connections/' + c.id, { method: 'DELETE' }).catch(() => {})));
  }

  // Группу проверяем её же адресом из конфига: «жив или нет» ядро помнит для каждого адреса отдельно,
  // и fallback переходит дальше только по своему.
  async function delay(core, proxies, name, check, limit) {
    const { all, testUrl, provider } = proxies[name] || {};
    const url = (all && testUrl) || check;
    const query = (wait) => `?timeout=${wait}&url=${encodeURIComponent(url)}`;
    const where = provider ? `/providers/proxies/${encodeURIComponent(provider)}/${encodeURIComponent(name)}/healthcheck` : point(name) + '/delay';
    const ask = (wait = limit) => api(core, where + query(wait), { wait: wait + 1000 }).then((r) => r.delay || null, () => null);
    const first = ask();
    if (!all) return first;
    const quick = await Promise.race([first, sleep(1200)]);
    if (quick) return quick;
    // Группа держится за неживой сервер. Не ждём его: проверяем всех, кто в ней, и спрашиваем ещё раз.
    const second = api(core, `/group/${encodeURIComponent(name)}/delay${query(2500)}`, { wait: 4000 }).then(() => ask(2500), () => null);
    return Promise.any([first, second].map((p) => p.then((ms) => ms ?? Promise.reject()))).catch(() => null);
  }

  async function traffic(core) {
    const { uploadTotal: up = 0, downloadTotal: down = 0 } = await api(core, '/connections', { wait: 1500 });
    return { up, down };
  }

  const read = (id) => { try { return fs.readFileSync(textFile(id), 'utf8'); } catch { return ''; } };
  const write = (id, text) => fs.writeFileSync(textFile(id), text);
  const forget = (id) => { for (const f of [textFile(id), home(id), home(id, true)]) fs.rmSync(f, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); };
  const version = () => (has() ? 'Mihomo ' + VERSION : usable() ? 'Mihomo прошлой версии, новая качается' : 'Mihomo не скачан');

  return { install, ensure, start, groups, catalog, current, leaves, hosts, pick, cut, delay, traffic, read, write, forget, isConfig, version };
};
Object.assign(module.exports, { build, blocks, isConfig, addresses, notes });
