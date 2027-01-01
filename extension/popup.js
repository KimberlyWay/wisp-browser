const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
let state = null;
let view = 'home';

// ---------- мелочи ----------

function el(tag, props = {}, ...kids) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
}

function draw(parent, tag, attrs) {
  const node = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  parent.append(node);
  return node;
}

function svg(id) {
  const s = document.createElementNS(SVG, 'svg');
  draw(s, 'use', { href: '#i-' + id });
  return s;
}

// Спидометр собран отдельно, чтобы двигалась только стрелка.
function gauge() {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  draw(s, 'path', { d: 'M3.34 19a10 10 0 1 1 17.32 0' });
  draw(s, 'path', { d: 'm12 14 4-4', class: 'needle' });
  return s;
}

function bars(ms) {
  const level = ms === null ? 0 : ms < 120 ? 4 : ms < 250 ? 3 : ms < 500 ? 2 : 1;
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 20 16');
  s.setAttribute('class', 'bars');
  for (let i = 0; i < 4; i++) draw(s, 'rect', { x: i * 5, y: 12 - i * 4, width: 3.4, height: 4 + i * 4, rx: 1, opacity: i < level ? 1 : 0.22 });
  return s;
}

function iconButton(picture, title, onclick, cls = '') {
  const b = el('button', { className: `icon ${cls}`, title, onclick, type: 'button' }, picture);
  b.setAttribute('aria-label', title);
  return b;
}

// Анимация всегда доигрывает круг до конца, а не обрывается на середине.
function working(button, name, active) {
  button.classList.toggle('work', active);
  const { classList } = button;
  if (active) { classList.add(name); button.stopping = false; return; }
  if (!classList.contains(name) || button.stopping) return;
  button.stopping = true;
  const [motion] = button.getAnimations({ subtree: true }).filter((a) => a.animationName === (name === 'spin' ? 'spin' : 'sweep'));
  if (!motion) { classList.remove(name); button.stopping = false; return; }
  const { duration } = motion.effect.getComputedTiming();
  setTimeout(() => { if (button.stopping) { classList.remove(name); button.stopping = false; } }, duration - (motion.currentTime % duration));
}

const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };

function toast(text, good) {
  const look = good === true ? 'good' : good || '';
  if (!look) Sound.play('nope');
  $('toast').textContent = text;
  $('toast').className = 'show ' + look;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { $('toast').className = look; }, look === 'good' ? 2500 : 5000);
}

async function ask(cmd, args = {}) {
  const res = await chrome.runtime.sendMessage({ cmd, ...args }).catch((e) => ({ error: e.message }));
  if (res?.state) state = res.state;
  if (res?.error && !state?.missing) toast(res.error);
  else if (!$('toast').classList.contains('good')) $('toast').className = '';
  render();
  return res;
}

async function copy(text, done) {
  await navigator.clipboard.writeText(text);
  toast(done, true);
}

const comma = (n, digits) => n.toFixed(digits).replace('.', ',');
const gb = (bytes) => comma(bytes / 2 ** 30, bytes / 2 ** 30 < 10 ? 1 : 0);
const speed = (b) => (b >= 2 ** 20 ? `${comma(b / 2 ** 20, b < 10 * 2 ** 20 ? 1 : 0)} МБ/с` : `${Math.round(b / 1024)} КБ/с`);
const plural = (n, one, few, many) => {
  const a = n % 10, b = n % 100;
  return `${n} ${a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many}`;
};
const inDays = (n) => plural(n, 'день', 'дня', 'дней');
const same = (a, b) => !!a && !!b && a.sub === b.sub && a.name === b.name;
const yes = (v) => v === '1' || v === 'true';
const safeLink = (v) => (/^(https?|tg):\/\//i.test(v || '') ? v : '');
const flag = (code) => (/^[A-Z]{2}$/.test(code) ? String.fromCodePoint(...[...code].map((c) => 127397 + c.charCodeAt())) : '');
const link = (href, textContent, className = '') => el('a', { href, textContent, className, target: '_blank', rel: 'noreferrer' });

function ago(time) {
  const min = Math.floor((Date.now() - time) / 60000);
  if (min < 1) return 'Обновлена только что';
  if (min < 60) return `Обновлена ${min} мин назад`;
  const h = Math.floor(min / 60);
  return `Обновлена ${h < 24 ? h + ' ч' : inDays(Math.floor(h / 24))} назад`;
}

// Сегодня — время, раньше — дата.
function clock(time) {
  const date = new Date(time);
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
}

// ---------- сервер в списке ----------

// Подписка и пинг обновляются и сами, молча. Анимацию показываем, только если человек нажал кнопку.
const asked = { load: {}, ping: {} }; // ping: true — все серверы, имя — один

function measure(id, name) {
  const now = state.pinging[id]; // true — меряются все, имя — один сервер
  const quiet = now === true && asked.ping[id] !== true;
  if (now && name && !quiet) return;
  asked.ping[id] = name || true;
  if (quiet) return render(); // уже меряется само: показываем ход
  ask('ping', { sub: id, name });
}

function makeRow(id, name) {
  const target = { sub: id, name };
  const title = el('span', { className: 'title', textContent: name, title: name });
  const caption = el('small');
  const ms = el('button', { className: 'ms', type: 'button', title: 'Измерить этот сервер' });
  ms.onclick = (e) => {
    e.stopPropagation();
    measure(id, name);
  };
  const node = el('div', { className: 'server', tabIndex: 0 }, el('div', { className: 'name' }, title, caption), ms);
  node.onclick = () => { if (!same(target, state.connected)) ask('select', { target }); };
  node.onkeydown = (e) => { if (e.key === 'Enter' && e.target === node) node.click(); };

  let shown = '';
  return {
    node,
    update(sub) {
      node.classList.toggle('sel', same(target, state.connecting || state.connected || state.selected));
      setText(caption, sub.notes?.[name] || '');
      const value = state.pings[id]?.[name];
      const waits = !!state.pending[id]?.includes(name);
      const icons = state.settings.pingView === 'icon';
      const mark = `${value} ${value === undefined && waits} ${icons}`;
      ms.classList.toggle('wait', waits && [true, name].includes(asked.ping[id]));
      if (mark === shown) return;
      shown = mark;
      ms.classList.remove('good', 'mid', 'bad');
      if (value === undefined) return waits ? ms.replaceChildren('•••') : ms.replaceChildren(gauge());
      ms.classList.add(value === null || value >= 500 ? 'bad' : value < 200 ? 'good' : 'mid');
      ms.replaceChildren(icons ? bars(value) : value === null ? 'нет ответа' : `${value} мс`);
    },
  };
}

// ---------- группа Mihomo в списке ----------

const viaMihomo = (sub) => state.settings.core === 'mihomo' && !!sub?.mihomo?.groups;
const canPick = (group) => group.type === 'Selector';
const chosenIn = (sub, group) => sub.picks?.[group.name] || group.all[0];

// Куда группа ведёт в итоге: выбранный вариант сам может быть группой.
function leadsTo(sub, name) {
  const seen = new Set();
  for (let group; !seen.has(name) && (group = sub.mihomo.groups.find((g) => g.name === name)) && canPick(group); name = chosenIn(sub, group)) seen.add(name);
  return name;
}

function paintPing(ms, value, waits) {
  const mark = `${value} ${waits} ${state.settings.pingView}`;
  if (ms.mark === mark) return;
  ms.mark = mark;
  ms.classList.remove('good', 'mid', 'bad');
  ms.classList.toggle('wait', waits);
  if (waits) return ms.replaceChildren('•••');
  if (value === undefined) return ms.replaceChildren();
  ms.classList.add(value === null || value >= 500 ? 'bad' : value < 200 ? 'good' : 'mid');
  ms.replaceChildren(state.settings.pingView === 'icon' ? bars(value) : value === null ? 'нет ответа' : `${value} мс`);
}

function makePick(id, name) {
  const title = el('span', { className: 'title', textContent: name, title: name });
  const caption = el('small');
  const picture = el('img', { alt: '', hidden: true });
  picture.onload = () => { picture.hidden = false; };
  picture.onerror = () => { picture.hidden = true; };
  const arrow = svg('fold');
  arrow.setAttribute('class', 'go');
  const node = el('div', { className: 'server pick', tabIndex: 0 }, picture, el('div', { className: 'name' }, title, caption), arrow);
  node.onclick = () => openPick(id, name);
  node.onkeydown = (e) => { if (e.key === 'Enter') node.click(); };
  return {
    node,
    update(sub) {
      const group = sub.mihomo.groups.find((g) => g.name === name);
      setText(caption, canPick(group) ? chosenIn(sub, group) : 'Выбирает сервер сама');
      const icon = /^https:\/\//.test(group.icon || '') ? group.icon : '';
      if (icon && picture.src !== icon) picture.src = icon;
    },
  };
}


// Варианты группы, выезжают снизу. Пинг в открытой шторке обновляется на ходу.
let sheetSync = null;
function openPick(id, name) {
  const find = () => {
    const sub = state.subs.find((s) => s.id === id);
    return { sub, group: sub?.mihomo?.groups.find((g) => g.name === name) };
  };
  const { sub, group } = find();
  if (!group) return;
  const now = canPick(group) ? chosenIn(sub, group) : '';
  const ends = group.all.map((option) => leadsTo(sub, option));
  const options = group.all.map((option, i) => {
    const ms = el('span', { className: 'ms' });
    const via = el('small');
    const text = el('span', { className: 'name' }, el('span', { textContent: option }), via);
    const b = el('button', { type: 'button', className: option === now ? 'sel' : '' }, text, ms);
    b.setAttribute('role', 'menuitem');
    if (canPick(group)) b.onclick = () => { closeMenu(); ask('pick', { sub: id, group: name, name: option }); };
    else b.disabled = true;
    return { b, ms, via, option, end: ends[i] };
  });
  const list = el('div', { className: 'options' }, ...options.map((o) => o.b));
  const measureAll = () => ask('pingGroup', { sub: id, group: name, names: ends });
  const sort = iconButton(svg('sort'), 'Сначала быстрые', () => ask('set', { key: 'sort', value: state.settings.sort === 'ping' ? 'without' : 'ping' }));
  const ping = iconButton(gauge(), 'Измерить пинг', measureAll);
  const panel = $('sheet').querySelector('.panel');
  const head = [el('i', { className: 'grip' }), el('div', { className: 'head' }, sort, el('b', { textContent: name, title: name }), ping)];
  if (!canPick(group)) head.push(el('small', { textContent: 'Ядро само выбирает сервер из этого списка' }));
  panel.replaceChildren(...head, list);

  let order = group.all.join();
  sheetSync = () => {
    if (!list.isConnected || $('sheet').hidden) { sheetSync = null; return; }
    const value = (o) => state.pings[id]?.[o.end];
    const { now: nows = {}, notes = {} } = find().sub?.mihomo || {};
    for (const o of options) { // описание от провайдера, а если его нет — через какой сервер вариант идёт сейчас
      const via = nows[o.end] || o.end;
      setText(o.via, notes[o.option] || (via === o.option ? '' : via));
    }
    for (const o of options) paintPing(o.ms, value(o), !!state.pending[id]?.includes(o.end));
    working(ping, 'beat', options.some((o) => state.pending[id]?.includes(o.end)));
    const fast = state.settings.sort === 'ping';
    sort.classList.toggle('active', fast);
    if (state.pinging[id]) return; // строки не прыгают, пока идёт пинг
    const next = fast ? [...options].sort((a, b) => (value(a) ?? 1e9) - (value(b) ?? 1e9) || 0) : options;
    const mark = next.map((o) => o.b.firstChild.firstChild.textContent).join();
    if (mark !== order) { order = mark; list.replaceChildren(...next.map((o) => o.b)); }
  };
  $('sheet').className = '';
  $('sheet').hidden = false;
  sheetSync();
  ask('nows', { sub: id });
  const plain = ['tcp', 'icmp'].includes(state.settings.pingType);
  const isDirect = (end) => end === 'DIRECT' || sub.mihomo.direct.includes(end);
  const unknown = ends.filter((end) => state.pings[id]?.[end] === undefined && !(plain && isDirect(end)) && !state.pending[id]?.includes(end));
  if (unknown.length) measureAll();
  const current = list.querySelector('.sel') || options[0].b;
  current?.scrollIntoView({ block: 'center' });
  current?.focus({ focusVisible: false, preventScroll: true });
}

// ---------- подписка ----------

// Подписки WISP узнаём по адресу, а на запасном адресе — по ссылкам на кабинет.
const isOurs = (sub) => [sub.url, sub.params?.['sub-info-button-link'], sub.params?.['profile-web-page-url']].some((link) => {
  try { return /(^|\.)mywisp\.uk$/.test(new URL(link).hostname); } catch { return false; }
});

// Закрепление: своё решение человека важнее всего. Подписки WISP закреплены сразу, остальные — если просит провайдер.
const isPinned = (sub) => sub.pinned ?? (isOurs(sub) || yes(sub.params?.['subscription-pin']));

function hoursText(sub) {
  const { update: mode } = state.settings;
  const p = sub.params || {};
  const off = mode === '0' || (mode === 'auto' && ['0', 'false'].includes(p['subscription-auto-update-enable']));
  const hours = mode === 'auto' ? Math.max(1, parseInt(p['profile-update-interval'], 10) || 12) : Number(mode);
  return off ? 'вручную' : `авто ${hours} ч`;
}

async function update(id) {
  asked.load[id] = true;
  const res = await ask('refresh', { sub: id });
  asked.load[id] = false;
  if (!res?.error) toast('Подписка обновлена', true);
}

// Полоска на карточке, логика как в Happ: конец подписки важнее сообщения провайдера.
function noticeOf(sub) {
  const p = sub.params || {};
  const rest = sub.expire ? (sub.expire * 1000 - Date.now()) / 86400000 : Infinity;
  if (yes(p['sub-expire']) && rest <= 3) {
    const text = rest <= 0 ? 'Подписка закончилась' : `Закончится ${rest < 1 ? 'меньше чем через сутки' : 'через ' + inDays(Math.floor(rest))}`;
    return { text, color: rest <= 0 ? 'red' : 'amber', button: 'Продлить', href: safeLink(p['sub-expire-button-link']) };
  }
  if (!p['sub-info-text'] || p['sub-info-text'] === '0') return null;
  return {
    text: p['sub-info-text'].slice(0, 200),
    color: ['red', 'green'].includes(p['sub-info-color']) ? p['sub-info-color'] : 'blue',
    button: (p['sub-info-button-text'] || '').slice(0, 25),
    href: safeLink(p['sub-info-button-link']),
  };
}

const letters = (s) => s.replace(/^[^\p{L}\p{N}]+/u, '');

function makeGroup(id) {
  const name = el('span', { className: 'title' });
  const mark = svg('pin');
  mark.setAttribute('class', 'pinned');
  const when = el('small');
  const ping = iconButton(gauge(), 'Пинг всех серверов', () => measure(id));
  const reload = iconButton(svg('refresh'), 'Обновить подписку', () => update(id));
  const dots = iconButton(svg('dots'), 'Ещё', () => openMenu(id));
  let sub = null;
  const fold = iconButton(svg('fold'), 'Свернуть или развернуть', () => ask('fold', { sub: id, closed: !sub.closed }), 'fold');
  const fill = el('i');
  const used = el('b');
  const total = el('span');
  const until = el('span');
  const info = iconButton(svg('info'), 'О подписке', () => openInfo(id));
  const fail = el('div', { className: 'fail', hidden: true });
  const banner = el('div', { className: 'banner', hidden: true });
  const servers = el('div', { className: 'servers' });
  const node = el('div', { className: 'group' },
    el('div', { className: 'card sub' },
      el('div', { className: 'top' }, fold, el('div', { className: 'names' }, el('div', { className: 'label' }, name, mark), when), reload, ping, info, dots),
      el('div', { className: 'bar' }, fill),
      el('div', { className: 'info' }, el('span', {}, used, total), until), fail, banner),
    servers);
  const rows = new Map();
  let kind = false; // строки — группы Mihomo, а не серверы
  let order = [];
  let bannerMark = '';
  let measuring = false;

  function paintBanner() {
    const notice = noticeOf(sub);
    const mark = JSON.stringify(notice);
    if (mark === bannerMark) return;
    bannerMark = mark;
    banner.hidden = !notice;
    if (!notice) return;
    banner.className = 'banner ' + notice.color;
    banner.replaceChildren(el('span', { textContent: notice.text }));
    if (notice.href && notice.button) banner.append(link(notice.href, notice.button, 'pill'));
  }

  return {
    node,
    rows,
    update(next) {
      sub = next;
      const p = sub.params || {};
      const canFold = !['0', 'false'].includes(p['subscriptions-collapse']);
      setText(name, sub.name);
      name.title = sub.name;
      mark.style.display = isPinned(sub) ? '' : 'none';
      setText(when, `Обновлена ${clock(sub.updated)} · ${hoursText(sub)}`);
      fold.hidden = !canFold;
      node.classList.toggle('closed', canFold && !!sub.closed);

      if (measuring && !state.pinging[id]) asked.ping[id] = null;
      measuring = !!state.pinging[id];
      const all = state.pinging[id] === true && asked.ping[id] === true;
      working(ping, 'beat', all);
      ping.title = all ? 'Остановить пинг' : 'Пинг всех серверов';
      working(reload, 'spin', !!(state.loading[id] && asked.load[id]));

      const share = sub.total ? Math.min(1, sub.used / sub.total) : 0;
      fill.style.width = (sub.total ? Math.max(share * 100, 1.5) : 100) + '%';
      fill.classList.toggle('warn', share >= 0.85);
      setText(used, gb(sub.used) + (sub.total ? '' : ' ГБ'));
      setText(total, sub.total ? ` из ${gb(sub.total)} ГБ` : ' без лимита');
      const rest = (sub.expire * 1000 - Date.now()) / 86400000;
      const date = new Date(sub.expire * 1000).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' }).replace(' г.', '');
      setText(until, !sub.expire ? 'без срока' : rest <= 0 ? 'закончилась' : `до ${date} · ${rest < 1 ? 'меньше суток' : inDays(Math.floor(rest))}`);
      until.classList.toggle('end', !!sub.expire && rest <= 3);

      fail.hidden = !sub.error;
      setText(fail, sub.error ? 'Не обновилась: ' + sub.error : '');
      paintBanner();

      // Порядок меняем, только когда пинг закончился: строки не прыгают под рукой.
      const { sort } = state.settings;
      const other = viaMihomo(sub);
      servers.classList.toggle('changing', !!state.core && state.core.step !== 'load' && !other && state.core.to === 'mihomo');
      if (other !== kind) {
        kind = other;
        order = [];
        for (const row of rows.values()) row.node.remove();
        rows.clear();
      }
      if (other) order = sub.mihomo.groups.map((g) => g.name);
      else if (!all || order.length !== sub.servers.length) {
        const ms = (n) => state.pings[id]?.[n] ?? Infinity;
        order = [...sub.servers];
        if (sort === 'ping') order.sort((a, b) => ms(a) - ms(b) || 0);
        if (sort === 'alphabet') order.sort((a, b) => letters(a).localeCompare(letters(b), 'ru'));
      }
      for (const [key, row] of rows) if (!order.includes(key)) { row.node.remove(); rows.delete(key); }
      order.forEach((key, i) => {
        if (!rows.has(key)) rows.set(key, (other ? makePick : makeRow)(id, key));
        const row = rows.get(key);
        row.update(sub);
        if (servers.children[i] !== row.node) servers.insertBefore(row.node, servers.children[i] || null);
      });
    },
  };
}

// ---------- меню подписки, выезжает снизу ----------

function closeMenu() {
  const { hidden } = $('sheet');
  if (hidden || $('sheet').className) return;
  Sound.play('shut');
  $('sheet').className = 'leaving';
  setTimeout(() => { $('sheet').hidden = true; $('sheet').className = ''; }, 180);
}

function openMenu(id) {
  const sub = state.subs.find((s) => s.id === id);
  const panel = $('sheet').querySelector('.panel');
  const item = (icon, text, run, cls = '') => {
    const b = el('button', { type: 'button', className: cls, onclick: () => run(b) }, svg(icon), el('span', { textContent: text }));
    b.setAttribute('role', 'menuitem');
    return b;
  };
  const then = (run) => () => { closeMenu(); run(); };
  const pinned = isPinned(sub);

  const rename = () => {
    const input = el('input', { value: sub.name, maxLength: 40, spellcheck: false });
    input.setAttribute('aria-label', 'Название подписки');
    const form = el('form', { className: 'inline' }, input, el('button', { className: 'pill', textContent: 'Сохранить' }));
    form.onsubmit = (e) => { e.preventDefault(); closeMenu(); ask('rename', { sub: id, name: input.value }); };
    panel.replaceChildren(el('i', { className: 'grip' }), el('b', { textContent: 'Название подписки' }), form);
    input.select();
  };
  const remove = (button) => {
    if (button.classList.contains('sure')) { closeMenu(); return ask('remove', { sub: id }); }
    button.classList.add('sure');
    setText(button.lastChild, 'Точно удалить? Нажмите ещё раз');
  };

  panel.replaceChildren(
    el('i', { className: 'grip' }),
    el('b', { textContent: sub.name }),
    item('refresh', 'Обновить подписку', then(() => update(id))),
    item('gauge', state.pinging[id] === true && asked.ping[id] === true ? 'Остановить пинг' : 'Пинг', then(() => measure(id))),
    item('edit', 'Переименовать', rename),
    item('copy', 'Скопировать ссылку', then(() => copy(sub.url, 'Ссылка скопирована'))),
    item('pin', pinned ? 'Открепить' : 'Закрепить', then(() => ask('pin', { sub: id, pinned: !pinned }))),
    item('trash', 'Удалить', remove, 'danger'));
  $('sheet').className = '';
  $('sheet').hidden = false;
  panel.querySelector('button').focus({ focusVisible: false });
}

// Что прислал провайдер: объявление и ссылки.
function openInfo(id) {
  const sub = state.subs.find((s) => s.id === id);
  const p = sub.params || {};
  const parts = [el('i', { className: 'grip' }), el('b', { textContent: sub.name })];
  if (p.announce) parts.push(el('p', { textContent: p.announce.slice(0, 200) }));

  const reset = Number(p['subscription-refill-date']) * 1000;
  if (reset > Date.now() && !/сброс/i.test(p.announce || '')) {
    parts.push(el('small', { textContent: 'Сброс трафика ' + new Date(reset).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }) }));
  }
  const item = (icon, text, href) => {
    if (!safeLink(href)) return;
    const row = link(href, '');
    row.append(svg(icon), el('span', { textContent: text }));
    row.setAttribute('role', 'menuitem');
    parts.push(row);
  };
  item('card', 'Продлить подписку', p['subscription-renew-url'] || p['sub-expire-button-link']);
  item('chat', 'Поддержка', p['support-url']);
  item('open', 'Страница подписки', p['profile-web-page-url']);
  if (p['announce-url'] !== p['support-url']) item('info', 'Подробнее', p['announce-url']);
  if (parts.length === 2) parts.push(el('small', { textContent: 'Провайдер ничего не прислал' }));

  $('sheet').querySelector('.panel').replaceChildren(...parts);
  $('sheet').className = '';
  $('sheet').hidden = false;
}

$('sheet').querySelector('.shade').onclick = closeMenu;
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('sheet').hidden) { e.preventDefault(); closeMenu(); }
});
$('sheet').onkeydown = (e) => {
  const items = [...$('sheet').querySelectorAll('[role=menuitem]')];
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (step && items.length) {
    e.preventDefault();
    items[(items.indexOf(document.activeElement) + step + items.length) % items.length].focus();
  }
};

// ---------- главный экран ----------

const groups = new Map();
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
Scene.photo($('power'));
let shown = '';

// Длинное имя сервера чуть уменьшаем, чтобы флаг не уезжал на вторую строку.
function setHeading(text) {
  const node = $('where');
  if (node.textContent === text) return;
  node.textContent = text;
  node.style.whiteSpace = 'nowrap';
  for (const size of [28, 26, 24, 22, 20]) {
    node.style.fontSize = size + 'px';
    if (node.scrollWidth <= node.clientWidth) return;
  }
  node.style.whiteSpace = '';
}

function renderHome() {
  const { connected, connecting, blocked, ip } = state;
  const lost = !connecting && blocked;
  const { classList } = document.body;
  classList.toggle('on', !!connected);
  classList.toggle('busy', !!connecting);
  classList.toggle('lost', lost);
  const mode = connecting ? 'busy' : lost ? 'lost' : connected ? 'on' : 'off';
  if (shown && shown !== mode) $('now').animate([{ opacity: 0 }, { opacity: 1 }], { duration: calm ? 0 : 450, easing: 'ease-out' });
  if (mode === 'on' && ['busy', 'off'].includes(shown)) { Scene.burst($('power')); Sound.play('chime'); }
  else if (shown && shown !== mode && mode !== 'busy') Sound.play({ on: 'on', off: 'off', lost: 'nope' }[mode]);
  shown = mode;
  setText($('status').lastChild, connecting ? 'Подключаюсь' : lost ? 'Нет связи' : connected ? 'Подключено' : 'Отключено');
  const act = connecting ? 'Отменить' : connected || lost ? 'Отключить' : 'Подключить';
  setText($('act'), act);
  $('power').title = act;
  $('power').setAttribute('aria-label', act);
  if (connected) tick();
  else setText($('now'), connecting ? 'Подключаю…' : lost ? 'Нет связи' : act);

  const current = connecting || connected || state.selected;
  const twins = state.subs.filter((s) => s.servers.includes(current?.name)).length > 1;
  const owner = twins ? ` · ${state.subs.find((s) => s.id === current.sub)?.name}` : '';
  const sub = state.subs.find((s) => s.id === current?.sub);
  const end = viaMihomo(sub) ? leadsTo(sub, sub.mihomo.main || sub.mihomo.groups[0].name) : '';
  const past = !!end && (end === 'DIRECT' || sub.mihomo.direct.includes(end)); // провайдер по умолчанию пускает сайты напрямую
  setHeading(current ? end || current.name : 'Выберите сервер');
  $('hint').classList.toggle('warn', !state.core && !!connected && past);
  setText($('hint'), state.core ? coreStep() : connected && past ? `Сайты без своей группы идут мимо VPN. Сервер выбирается в «${sub.mihomo.main}»` : lost ? 'Интернет в браузере закрыт, пробую снова' : ip?.lost ? 'Сервер не отвечает, выберите другой' : (connecting ? 'Ещё пара секунд…' : connected ? 'Теперь вы под защитой WISP' : 'Нажмите на снимок, чтобы включить VPN') + owner);
  $('live').hidden = !connected;

  const subs = [...state.subs].sort((a, b) => isPinned(b) - isPinned(a));
  for (const [id, group] of groups) if (!subs.some((s) => s.id === id)) { group.node.remove(); groups.delete(id); }
  subs.forEach((sub, i) => {
    if (!groups.has(sub.id)) groups.set(sub.id, makeGroup(sub.id));
    const group = groups.get(sub.id);
    group.update(sub);
    if ($('list').children[i] !== group.node) $('list').insertBefore(group.node, $('list').children[i] || null);
  });
  if (state.settings.decor) {
    Scene.cap($('power').querySelector('.print'), { k: Scene.PHOTO, seed: 71, t: 13, drip: 9, rad: 3, in0: 0.5, edge: 16, y: 2, sh: 0.3, hi: [253, 251, 255], lo: [176, 160, 214] });
    document.querySelectorAll('.card.sub').forEach((card, i) => Scene.cap(card, { seed: 131 + i * 37, t: 12, drip: 5, rad: 18, in0: 5, edge: 30, y: 1, sh: 0.5, hi: [240, 234, 252], lo: [128, 112, 170] }));
  }
}


// ---------- скорость и время ----------

let before = null;
function tick() {
  const sec = Math.max(0, Math.floor((Date.now() - state.since) / 1000));
  const two = (n) => String(n).padStart(2, '0');
  setText($('now'), `${two(Math.floor(sec / 3600))}:${two(Math.floor(sec / 60) % 60)}:${two(sec % 60)}`);
}

async function pulse() {
  if (!state?.connected || view !== 'home') { before = null; return; }
  tick();
  const res = await chrome.runtime.sendMessage({ cmd: 'stats' }).catch(() => null);
  if (!res?.data) return;
  const now = { ...res.data, at: performance.now() };
  if (before) {
    const rate = (key) => Math.max(0, (now[key] - before[key]) / ((now.at - before.at) / 1000));
    setText($('down'), speed(rate('down')));
    setText($('up'), speed(rate('up')));
  }
  before = now;
}
setInterval(pulse, 1000);

// ---------- настройки ----------

const controls = []; // функции, которые подтягивают вид под текущее состояние

function row(title, note, control, tag = 'label') {
  const caption = el('small', { textContent: note });
  return Object.assign(el(tag, {}, el('div', { className: 'text' }, title, caption), control), { caption });
}

function toggleRow(key, title, note) {
  const box = el('input', { type: 'checkbox', className: 'switch' });
  box.onchange = () => { Sound.play(box.checked ? 'up' : 'down'); ask('set', { key, value: box.checked }); };
  controls.push(() => { box.checked = state.settings[key]; });
  return row(title, note, box);
}

function selectRow(key, title, note, options) {
  const box = el('select', {}, ...options.map(([value, text]) => el('option', { value, textContent: text })));
  box.onchange = () => { Sound.play('tab', { k: box.selectedIndex }); ask('set', { key, value: box.value }); };
  controls.push(() => { box.value = String(state.settings[key]); });
  return row(title, note, box);
}

// Звуки живут в самом окошке, поэтому и настройка хранится в нём.
function soundRows() {
  const box = el('input', { type: 'checkbox', className: 'switch', checked: Sound.on });
  const range = el('input', { type: 'range', min: 0, max: 100, value: Sound.volume });
  const volume = row('Громкость', '', range);
  volume.hidden = !Sound.on;
  box.onchange = () => { Sound.turn(box.checked); volume.hidden = !box.checked; };
  range.oninput = () => Sound.level(Number(range.value));
  return [row('Звуки', 'Как на сайте mywisp.uk', box), volume];
}

const CORES = { xray: 'Xray', mihomo: 'Mihomo' };
function coreStep() {
  const { to, step, percent } = state.core;
  if (step === 'load') return percent === undefined ? `Включаю ${CORES[to]}…` : `Скачиваю ${CORES[to]}: ${percent}%`;
  return step === 'config' ? 'Беру группы из конфига провайдера…' : `Переподключаюсь через ${CORES[to]}…`;
}

function coreRow() {
  const box = el('select', {}, el('option', { value: 'xray', textContent: 'Xray' }), el('option', { value: 'mihomo', textContent: 'Mihomo' }));
  const line = row('Ядро', '', box);
  box.onchange = () => { Sound.play('tab', { k: box.selectedIndex }); ask('set', { key: 'core', value: box.value }); };
  controls.push(() => {
    box.disabled = !!state.core;
    box.value = state.core?.to || state.settings.core;
    setText(line.caption, state.core ? coreStep() : 'Xray показывает серверы, Mihomo — группы');
  });
  return line;
}

function subRow(sub) {
  const name = el('input', { className: 'edit', value: sub.name, title: 'Нажмите, чтобы переименовать', maxLength: 40, spellcheck: false });
  name.setAttribute('aria-label', 'Название подписки');
  name.onchange = () => ask('rename', { sub: sub.id, name: name.value });
  name.onkeydown = (e) => { if (e.key === 'Enter') name.blur(); };
  const remove = iconButton(svg('trash'), 'Удалить подписку', () => {
    if (remove.classList.contains('sure')) return ask('remove', { sub: sub.id });
    remove.classList.add('sure');
    toast(`Нажмите ещё раз, чтобы удалить «${sub.name}»`);
    setTimeout(() => remove.classList.remove('sure'), 4000);
  }, 'danger');
  return el('div', {},
    el('div', { className: 'text' }, name, el('small', { textContent: `${plural(sub.servers.length, 'сервер', 'сервера', 'серверов')}. ${ago(sub.updated)}` })),
    iconButton(svg('copy'), 'Скопировать ссылку', () => copy(sub.url, 'Ссылка скопирована')),
    remove);
}

function sitesCard() {
  const hint = el('small', { textContent: 'Эти сайты открываются мимо VPN. Для остальных действуют маршруты из подписки.' });
  const chips = el('div', { className: 'chips' });
  const input = el('input', { placeholder: 'example.com', spellcheck: false, autocomplete: 'off' });
  input.setAttribute('aria-label', 'Адрес сайта');
  const form = el('form', { className: 'inline' }, input, el('button', { className: 'pill', textContent: 'Добавить' }));
  form.onsubmit = async (e) => {
    e.preventDefault();
    let host = input.value.trim().toLowerCase();
    try { host = new URL(/^https?:\/\//.test(host) ? host : 'http://' + host).hostname.replace(/^www\./, ''); } catch {}
    const res = await ask('site', { host, listed: true });
    if (!res?.error) input.value = '';
  };
  let shown = '';
  controls.push(() => {
    const { sites } = state.settings;
    if (shown === sites.join()) return;
    shown = sites.join();
    chips.replaceChildren(...sites.map((host) => el('span', { className: 'chip' }, host,
      iconButton(svg('close'), 'Убрать из списка', () => ask('site', { host, listed: false }), 'small'))));
  });
  return el('div', { className: 'card pad' }, hint, chips, form);
}

// Mihomo всегда спрашивает одним и тем же запросом (HEAD), поэтому отдельный пункт там лишний.
function pingTypeRow() {
  const line = selectRow('pingType', 'Вид пинга', 'Через VPN — самый честный',
    [['proxy', 'Через VPN'], ['proxy-head', 'Через VPN, HEAD'], ['tcp', 'TCP'], ['icmp', 'ICMP']]);
  const box = line.querySelector('select');
  controls.push(() => {
    const only = state.settings.core === 'mihomo';
    box.options[1].hidden = only;
    if (only && box.value === 'proxy-head') box.value = 'proxy';
  });
  return line;
}

function buildSettings() {
  const subs = el('div', { className: 'card rows' });
  const more = el('button', { className: 'more', type: 'button', onclick: () => go('add') }, svg('plus'), 'Добавить подписку');
  const support = link('', 'Поддержка');
  let shown = '';
  controls.push(() => {
    const mark = JSON.stringify(state.subs.map((s) => [s.id, s.name, s.servers.length, ago(s.updated)]));
    const href = state.subs.map((s) => safeLink(s.params?.['support-url'])).find(Boolean);
    support.hidden = !href;
    if (href) support.href = href;
    if (mark === shown) return;
    shown = mark;
    subs.replaceChildren(...state.subs.map(subRow), more);
  });

  const hotkey = row('Горячая клавиша', '', el('button', {
    className: 'pill', type: 'button', textContent: 'Изменить', onclick: () => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }),
  }), 'div');
  chrome.commands.getAll().then((list) => {
    const key = list.find((c) => c.name === 'toggle')?.shortcut;
    setText(hotkey.caption, key ? `${key} включает и выключает VPN` : 'Не назначена');
  });
  const report = row('Отчёт для поддержки', 'Без ссылок, ключей и посещённых сайтов', el('button', {
    className: 'pill', type: 'button', textContent: 'Скопировать',
    onclick: async () => {
      const res = await ask('report');
      if (res?.data) copy(res.data, 'Отчёт скопирован');
    },
  }), 'div');

  const version = row('Версия ' + chrome.runtime.getManifest().version, '', el('button', {
    className: 'pill', type: 'button', textContent: 'Проверить',
    onclick: async () => {
      const res = await ask('look');
      if (res?.error) return;
      if (state.update) go('home');
      else toast('Это последняя версия', true);
    },
  }), 'div');
  controls.push(() => setText(version.caption, state.update ? `Уже есть ${state.update.version}` : 'Обновления приходят с GitHub'));

  $('settings').append(
    el('h2', { textContent: 'Подписки' }), subs,
    el('h2', { textContent: 'Напрямую' }), sitesCard(),
    el('h2', { textContent: 'Серверы' }),
    el('div', { className: 'card rows' },
      coreRow(),
      selectRow('update', 'Обновлять подписки', 'Обновляются сами, даже если окно закрыто',
        [['auto', 'Как у провайдера'], ['1', 'Каждый час'], ['6', 'Раз в 6 часов'], ['24', 'Раз в сутки'], ['0', 'Вручную']]),
      selectRow('sort', 'Порядок', 'Как расположить серверы',
        [['without', 'Как в подписке'], ['ping', 'Сначала быстрые'], ['alphabet', 'По алфавиту']]),
      pingTypeRow(),
      selectRow('pingView', 'Показывать пинг', 'Число или шкала', [['time', 'Числом'], ['icon', 'Шкалой']]),
      toggleRow('pingOnOpen', 'Пинг при открытии', 'Не чаще раза в пять минут')),
    el('h2', { textContent: 'Защита' }),
    el('div', { className: 'card rows' },
      toggleRow('guard', 'Не выпускать без VPN', 'Если связь оборвётся, сайты не откроются, пока VPN не вернётся'),
      toggleRow('notify', 'Уведомления', 'Конец подписки, трафик, обрыв VPN')),
    el('h2', { textContent: 'Общие' }),
    el('div', { className: 'card rows' },
      toggleRow('autoStart', 'Включать вместе с браузером', 'Если VPN был включён перед закрытием'),
      toggleRow('decor', 'Новогоднее оформление', 'Снег и гирлянда. Без них — ночной лес и звёзды'),
      ...soundRows(),
      toggleRow('selfUpdate', 'Обновлять WISP VPN само', 'Новые версии ставятся, пока VPN выключен'),
      hotkey, report, version),
    el('div', { className: 'foot' }, link('https://cabinet.mywisp.uk', 'Личный кабинет'), support));
}

// ---------- новая версия ----------

function renderUpdate() {
  const { update } = state;
  $('update').hidden = !update || view === 'settings' || (view === 'add' && state.subs.length > 0);
  if (!update) return;
  const { version, step, percent, error } = update;
  const text = {
    load: `Скачиваю версию ${version}: ${percent}%`,
    install: 'Устанавливаю. Окошко закроется само.',
    error: error + '.',
  }[step] || `Вышла версия ${version}.`;
  setText($('update').querySelector('b'), text);
  const page = $('update').querySelector('a');
  page.hidden = step === 'load' || step === 'install';
  page.href = `https://github.com/KimberlyWay/wisp-browser/releases/tag/v${version}`;
  setText(page, step === 'error' ? 'Скачать вручную' : 'Что нового');
  $('upgrade').hidden = page.hidden;
  setText($('upgrade'), step === 'error' ? 'Ещё раз' : 'Обновить');
  $('update').style.setProperty('--done', step === 'load' ? percent + '%' : step === 'install' ? '100%' : '0%');
}

// ---------- переходы ----------

function go(next) {
  view = next;
  render();
  if (view === 'add') { $('url').value = ''; saveText(); $('url').focus(); }
}

function render() {
  if (!state) return;
  const empty = !state.subs.length;
  if (empty) view = 'add';
  for (const id of ['home', 'add', 'settings']) $(id).hidden = id !== view;
  $('back').hidden = empty || view === 'home';
  $('plus').hidden = $('gear').hidden = view !== 'home';
  $('missing').hidden = !state.missing;
  setText($('title'), view === 'settings' ? 'Настройки' : 'WISP VPN');
  setText($('add-title'), empty ? 'Вставьте' : 'Новая');
  setText($('add-word'), empty ? 'конфигурацию' : 'подписка');
  document.body.classList.toggle('plain', !state.settings.decor);
  renderUpdate();
  if (view === 'home') renderHome();
  sheetSync?.();
  if (view === 'settings') {
    if (!controls.length) buildSettings();
    for (const sync of controls) sync();
  }
  decor(state.settings.decor);
}

$('power').onclick = () => ask('toggle').then(pulse);
$('gear').onclick = () => go('settings');
$('plus').onclick = () => go('add');
$('back').onclick = () => go('home');
$('recheck').onclick = () => ask('recheck');
$('upgrade').onclick = () => chrome.runtime.sendMessage({ cmd: 'upgrade' }).catch(() => {}); // ход и ошибка видны в самой полоске
// Одна кнопка: поле пустое — берёт ссылку из буфера, заполнено — добавляет.
const saveText = () => setText($('save'), $('url').value.trim() ? 'Добавить' : 'Вставить из буфера');
$('url').oninput = saveText;
$('add-form').onsubmit = async (e) => {
  e.preventDefault();
  if (!$('url').value.trim()) {
    const text = await navigator.clipboard.readText().catch(() => '');
    if (!/https(:\/\/|%3A)|^\s*happ:\/\//i.test(text)) return toast('В буфере нет ссылки подписки. Скопируйте её и нажмите ещё раз.');
    $('url').value = text.trim();
  }
  $('save').disabled = true;
  setText($('save'), 'Загружаю серверы…');
  const res = await ask('add', { url: $('url').value });
  $('save').disabled = false;
  saveText();
  if (!res?.error) go('home');
};

saveText();

chrome.runtime.onMessage.addListener((m) => {
  if (m.event === 'state') { state = m.state; render(); }
});

addEventListener('keydown', (e) => { if (e.key === 'Tab' || (/^Arrow/.test(e.key) && e.target.closest?.('#sheet'))) document.body.classList.add('keys'); }, true);
addEventListener('pointerdown', () => document.body.classList.remove('keys'), true);

// ---------- звуки ----------

document.addEventListener('click', (e) => {
  const at = (query) => e.target.closest(query);
  if (at('#power, .shade')) return; // у снимка свои звуки
  if (at('.fold')) return Sound.play(at('.group').classList.contains('closed') ? 'up' : 'down');
  if (at('[title="Ещё"], [title="О подписке"]')) return Sound.play('open');
  if (at('a, button')) return Sound.play('click');
  const server = at('.server');
  if (server) Sound.play('tab', { k: [...server.parentNode.children].indexOf(server), x: e.clientX });
}, true);
// ---------- украшения ----------

// Новогоднее оформление или ночной лес со звёздами.
let decorated = null;
function decor(on) {
  if (decorated !== on) {
    decorated = on;
    for (const id of ['forest', 'snow', 'garland']) $(id).toggleAttribute('hidden', !on);
    $('night').hidden = on;
    if (on) Night.hide();
    if (on && !$('garland').childNodes.length) { Scene.forest($('forest')); Scene.garland($('garland')); }
    Scene.snow($('snow'), on);
  }
  if (!on) Night.show($('night'), (text) => toast(text, 'night'));
}

(async () => {
  // Файлы на диске новее загруженного расширения: перезапускаем его само.
  const disk = await fetch('/manifest.json').then((r) => r.json());
  if (disk.version !== chrome.runtime.getManifest().version) return chrome.runtime.reload();
  await ask('open');
  pulse();
})();
