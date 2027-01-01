// Ночной лес с mywisp.uk: звёзды, звездопад и огонёк между ёлками. Стоит вместо новогоднего оформления.
// Огонёк и падающую звезду можно поймать.
const Night = (() => {
  const { rng, noise, sized, clamp, row, still } = Scene;
  const PAD = 14; // запас по бокам: слои леса сдвигаются за мышью
  const LAYERS = [
    { seed: 11, y: 46, amp: 6, lo: 34, hi: 82, step: 0.27, gap: 0, thick: 0.15, dark: '#251a40', shade: '#1f1637', light: '112,92,170', la: 0.15, land: '#211739', deep: '#1a1230', move: 3, mist: 0.12 },
    { seed: 29, y: 30, amp: 6, lo: 30, hi: 96, step: 0.42, gap: 0.14, thick: 0.15, dark: '#1f1537', shade: '#170f2a', light: '122,102,186', la: 0.3, land: '#271c41', deep: '#171029', move: 6, mist: 0.08, grass: 'rgba(132,112,196,.3)', blade: 0.55 },
    { seed: 53, y: 12, amp: 5, lo: 26, hi: 104, step: 0.66, gap: 0.34, thick: 0.15, dark: '#1a122d', shade: '#110a1e', light: '156,134,224', la: 0.56, land: '#2f2350', deep: '#160f28', rim: 'rgba(156,134,222,.16)', move: 11, grass: 'rgba(160,138,226,.42)', blade: 0.85 },
  ];

  let host, sky, c, W, H, trees, wisp, frame = 0, last = 0;
  let say = () => {};
  const found = new Set();

  // ---------- лес ----------

  // Трава по гребню холма: пучками, стебли разной высоты и наклона.
  function grass(g, width, { base, f }, o) {
    const r = rng(o.seed + 9), n = noise(o.seed + 12);
    g.lineCap = 'round';
    for (let x = 0; x < width; x += 1.6 + r() * 3.2) {
      const k = n(x / 34), h = (2 + 9 * k * k + r() * 3) * o.blade, lean = (r() - 0.45) * h * 0.9, y = base + f(x) + 1.5;
      if (r() > 0.35 + k * 0.6) continue;
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + lean * 0.2, y - h * 0.6, x + lean, y - h);
      g.strokeStyle = r() > 0.72 ? o.grass : o.land; g.lineWidth = 0.6 + r() * 0.5; g.stroke();
    }
  }

  function plant(canvas, o) {
    const width = canvas.clientWidth, height = canvas.clientHeight, g = sized(canvas, width, height);
    const hill = row(g, width, height, o);
    if (o.grass) grass(g, width, hill, o);
    if (!o.mist) return;
    const haze = g.createLinearGradient(0, hill.base - 46, 0, hill.base + 12); // дымка между рядами
    haze.addColorStop(0, 'rgba(96,72,150,0)'); haze.addColorStop(1, `rgba(96,72,150,${o.mist})`);
    g.fillStyle = haze; g.fillRect(0, hill.base - 46, width, height);
  }

  // ---------- небо ----------

  function sprite(size, paint) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    paint(canvas.getContext('2d'), size / 2);
    return canvas;
  }
  const glow = (stops) => (g, h) => {
    const fill = g.createRadialGradient(h, h, 0, h, h, h);
    for (const [at, color] of stops) fill.addColorStop(at, color);
    g.fillStyle = fill; g.fillRect(0, 0, h * 2, h * 2);
  };
  const DOT = sprite(32, glow([[0, '#fff'], [0.3, 'rgba(252,249,255,.95)'], [0.55, 'rgba(236,228,255,.3)'], [1, 'rgba(226,214,255,0)']]));
  const HALO = sprite(64, glow([[0, 'rgba(255,255,255,.85)'], [0.16, 'rgba(240,233,255,.36)'], [0.45, 'rgba(206,190,255,.1)'], [1, 'rgba(190,170,255,0)']]));
  const RAYS = sprite(96, (g, h) => { // тонкие лучи у самых ярких
    const fill = g.createLinearGradient(0, 0, h, 0);
    fill.addColorStop(0, 'rgba(255,255,255,.95)'); fill.addColorStop(0.3, 'rgba(240,233,255,.35)'); fill.addColorStop(1, 'rgba(226,214,255,0)');
    g.fillStyle = fill; g.translate(h, h);
    for (let i = 0; i < 4; i++) { g.rotate(Math.PI / 2); g.beginPath(); g.moveTo(0, -1.5); g.lineTo(h, 0); g.lineTo(0, 1.5); g.closePath(); g.fill(); }
  });
  const put = (image, x, y, r, alpha) => { c.globalAlpha = alpha; c.drawImage(image, x - r, y - r, r * 2, r * 2); };

  let stars = [], comets = [], dust = [], embers = [];
  let text = [], solid = [], looked = -1e9;
  const inside = (zones, x, y) => zones.some((z) => x > z.left - 8 && x < z.right + 8 && y > z.top - 6 && y < z.bottom + 6);

  // За текстом звёзды гаснут, чтобы не читались как мусор между буквами. Карточки закрывают небо сами.
  function look(now) {
    if (now - looked < 250) return;
    looked = now;
    const range = document.createRange();
    const seen = (list) => list.filter((z) => z.width > 4 && z.height > 4);
    text = seen([...document.querySelectorAll('.tag, #where, #hint, #live, #add h1, #add p, #add-form, #settings h2, .foot')].map((node) => { range.selectNodeContents(node); return range.getBoundingClientRect(); }));
    solid = seen([...document.querySelectorAll('header, .photo, .card, .server, .offer')].map((node) => node.getBoundingClientRect()));
  }

  function star() {
    const q = Math.random() ** 3.4; // ярких мало, мелких много
    return { x: Math.random() * W, y: Math.random() * H, q, r: 1.5 + q * 2.1, a: 0.3 + q * 0.5 + Math.random() * 0.16, p: Math.random() * 6.28, w: 0.4 + Math.random() * 1.3, k: 1 };
  }

  function drawStar(s, now, dt) {
    s.k += ((inside(text, s.x, s.y) ? 0.05 : 1) - s.k) * (still ? 1 : Math.min(1, dt * 7));
    const twinkle = still ? 0.85 : 0.72 + 0.28 * Math.sin(now / 1000 * s.w + s.p);
    const near = lamp ? clamp(1 - Math.hypot(s.x - lamp.x, s.y - lamp.y) / 150, 0, 1) : 0; // огонёк рядом: звёзды разгораются
    const a = Math.min(1, s.a * twinkle * s.k * (1 + near * 1.5));
    if (s.q > 0.5) {
      const g = (6 + s.q * 9) * (0.8 + 0.2 * twinkle);
      put(RAYS, s.x, s.y, g, a * (s.q - 0.2) * 0.9); put(HALO, s.x, s.y, g * 0.8, a * 0.5);
    }
    put(DOT, s.x, s.y, s.r * (1 + near * 0.4), a);
  }

  // Все летят в одну сторону, как настоящий поток, и выбирают путь, где их видно.
  function fall() {
    const z = Math.random(), angle = 2.1 + (Math.random() - 0.5) * 0.12, dx = Math.cos(angle), dy = Math.sin(angle), len = (0.36 + Math.random() * 0.4) * H * (0.78 + z * 0.45);
    let best = null, low = 1e9;
    for (let i = 0; i < 16; i++) {
      const x = W * (0.03 + Math.random() * 1.17), y = Math.random() < 0.3 ? -24 : Math.random() * H * 0.5;
      let cost = Math.random() * 2.2;
      for (let j = 1; j < 9; j++) { const u = x + dx * len * j / 9, v = y + dy * len * j / 9; cost += u < 0 || u > W ? 0.8 : inside(text, u, v) || inside(solid, u, v) ? 1 : 0; }
      for (const m of comets) if (Math.abs((x - m.x0) * dy - (y - m.y0) * dx) < 50) cost += 2.5; // не по одному следу
      if (cost < low) { low = cost; best = [x, y]; }
    }
    comets.push({ x0: best[0], y0: best[1], x: best[0], y: best[1], dx, dy, len, tail: (120 + z * 190) * 0.68, life: 1.25 + (1 - z) * 0.85 + Math.random() * 0.35, t: 0, w: 0.75 + z * 1.05, a: 0.5 + z * 0.5, z, k: 1, e: 0 });
  }

  function drawComet(m, dt) {
    m.t += dt;
    const q = m.t / m.life;
    if (q >= 1) return false;
    const gone = m.len * (1 - (1 - q) ** 1.4), ease = clamp(q / 0.16, 0, 1) * clamp((1 - q) / 0.46, 0, 1);
    m.e = ease * ease * (3 - 2 * ease);
    m.x = m.x0 + m.dx * gone; m.y = m.y0 + m.dy * gone;
    m.k += ((inside(text, m.x, m.y) ? 0.14 : 1) - m.k) * Math.min(1, dt * 10);
    const a = m.e * m.a * m.k, tail = Math.min(gone + 6, m.tail) * (q > 0.55 ? 1 - (q - 0.55) * 0.9 : 1), tx = m.x - m.dx * tail, ty = m.y - m.dy * tail;
    if (a > 0.01) {
      const g = c.createLinearGradient(m.x, m.y, tx, ty);
      for (const [at, color, part] of [[0, '255,255,255', 1], [0.22, '240,234,255', 0.5], [0.6, '214,200,255', 0.14], [1, '200,182,255', 0]]) g.addColorStop(at, `rgba(${color},${(a * part).toFixed(3)})`);
      c.globalAlpha = 1; c.fillStyle = g;
      c.beginPath(); c.moveTo(tx, ty); c.lineTo(m.x - m.dy * m.w, m.y + m.dx * m.w); c.lineTo(m.x + m.dy * m.w, m.y - m.dx * m.w); c.closePath(); c.fill();
      put(HALO, m.x, m.y, 7 + m.w * 7, a * 0.75); put(DOT, m.x, m.y, m.w * 2.1, a);
    }
    if (dust.length < 90 && Math.random() < dt * (8 + 30 * m.z) * m.e) speck(m.x - m.dx * Math.random() * 26, m.y - m.dy * Math.random() * 26, m.dx * 26, m.dy * 26, 9, m.k);
    return true;
  }

  // Звёздная пыль остаётся за хвостом, искры сыплются с огонька.
  function speck(x, y, vx, vy, v, k) {
    const a = Math.random() * 6.283, q = v * Math.random();
    dust.push({ x, y, vx: vx + Math.cos(a) * q, vy: vy + Math.sin(a) * q, t: 0, life: 0.55 + Math.random() * 1.1, r: 0.9 + Math.random() * 1.3, s: Math.random() * 6, k });
  }
  function sparks(x, y, n, v) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, q = v * (0.35 + Math.random() * 0.75);
      embers.push({ x, y, vx: Math.cos(a) * q, vy: Math.sin(a) * q - v * 0.25, t: 0, life: 0.6 + Math.random() * 0.9, r: 0.7 + Math.random() * 1.1, s: Math.random() * 6 });
    }
  }
  const alive = (p, dt, drag, pull) => {
    p.t += dt;
    p.vx *= drag ** dt; p.vy = p.vy * drag ** dt + pull * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    return p.t < p.life;
  };
  function drawBits(dt) {
    dust = dust.filter((p) => alive(p, dt, 0.2, 10));
    for (const p of dust) put(DOT, p.x, p.y, p.r, (1 - p.t / p.life) * p.k * (0.6 + 0.4 * Math.sin(p.t * 15 + p.s)));
    embers = embers.filter((p) => alive(p, dt, 0.12, 16));
    for (const p of embers) {
      const k = 1 - p.t / p.life;
      c.globalAlpha = k * (0.6 + 0.4 * Math.sin(p.t * 16 + p.s)); c.fillStyle = k > 0.6 ? '#ffe9c4' : '#f0ad66';
      c.beginPath(); c.arc(p.x, p.y, p.r * (0.45 + 0.55 * k), 0, 6.29); c.fill();
    }
  }

  // Обычно звёзды падают по одной, а раз в полминуты идёт короткий густой поток.
  let next = 0.5, rush = 4, rushIn = 24;
  function rain(dt) {
    next -= dt; rushIn -= dt;
    if (rushIn < 0) { rush = 7 + Math.round(Math.random() * 4); rushIn = 24 + Math.random() * 14; next = Math.min(next, 0.2); }
    if (next > 0 || comets.length > 24) return;
    fall();
    if (rush > 0) { rush--; next = 0.1 + Math.random() * 0.26; } else next = 1.15 * (0.35 + Math.random() * 1.3);
  }

  // ---------- огонёк ----------

  // Бродит между деревьями и прячется за ближними. Два раза увернётся, на третий полетит за мышью.
  const at = { x: 0, y: 0, mx: 0, my: 0 }; // где он и насколько его отнесло
  let lamp = null, dash = null, tries = 0, tried = 0, turn = 0, calm = false, aim = 0, lean = 0;
  const spot = () => [at.x + at.mx, at.y + at.my];
  const way = (s) => 0.07 * Math.sin(s / 5.3 + 1);

  function stray(now, dt) {
    const s = now / 1000;
    at.x = (0.5 + 0.4 * Math.sin(s / 17 + turn) + way(s)) * W;
    at.y = H - 44 - Math.sin(s / 3.7) * 8 - Math.sin(s / 1.9 + 2) * 4;
    if (dash) {
      dash.t += dt;
      const q = Math.min(1, dash.t / 0.42), ease = 1 - (1 - q) ** 3;
      at.mx = dash.x0 + (dash.x1 - dash.x0) * ease; at.my = dash.y0 + (dash.y1 - dash.y0) * ease;
      if (q >= 1) dash = null;
    } else { at.mx *= 0.35 ** dt; at.my *= 0.35 ** dt; }
    const [x, y] = spot(), flicker = 0.78 + 0.14 * Math.sin(s * 2.1) + 0.08 * Math.sin(s * 5.7 + 1);
    wisp.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) scale(.74)`;
    wisp.style.opacity = (flicker * (lamp ? lamp.mix : 1)).toFixed(3);
  }

  function slip(x) {
    const [wx, wy] = spot(), far = 96 + Math.random() * 40;
    let side = wx >= x ? 1 : -1;
    if (wx + side * far > W - 34 || wx + side * far < 34) side = -side;
    dash = { t: 0, x0: at.mx, y0: at.my, x1: at.mx + side * far, y1: clamp(at.my - 10 - Math.random() * 18, -40, 10) };
    sparks(wx, wy, 9, 60);
    Sound.play('slip', { k: tries + 1, x, v: 1.5 });
  }

  function caught() {
    const [x, y] = spot(), node = document.createElement('div');
    node.className = 'lamp';
    document.body.append(node);
    lamp = { node, x, y, vx: 0, vy: -160, t: 0, home: 0, mix: 0, hx: x, hy: y, px: x, py: y };
    dash = null; tries = 0;
    document.body.classList.remove('near');
    sparks(x, y, 22, 120);
    Sound.play('loose', { c: 0, n: 4, x });
    find('wisp', 'Огонёк пойман. Нажмите на лес, чтобы его отпустить');
  }

  // Домой он летит туда, куда нажали: подгоняем под это место его дорогу.
  function release(x) {
    const s = performance.now() / 1000, goal = clamp(x / W, 0.1, 0.9), a = Math.asin(clamp((goal - 0.5 - way(s)) / 0.4, -1, 1));
    turn = (goal > 0.5 ? Math.PI - a : a) - s / 17;
    at.mx = at.my = 0; dash = null; calm = true;
    lamp.home = 0.001;
    Sound.play('tap', { c: 0, x });
  }

  function lead(now, dt) {
    const s = now / 1000, L = lamp;
    L.t += dt;
    let x = L.hx + 26 + Math.sin(s * 1.1) * 10, y = L.hy - 24 + Math.cos(s * 1.5) * 8;
    if (L.home) {
      L.home += dt;
      [x, y] = spot();
      if (!L.mix && L.home > 0.9 && (Math.hypot(x - L.x, y - L.y) < 46 || L.home > 4)) { at.mx = L.x - x; at.my = L.y - y; L.mix = 0.001; }
      if (L.mix) { // уже среди деревьев: тот же огонёк, только теперь за ближними ёлками
        if (L.mix >= 1) { L.node.remove(); lamp = null; return; }
        [L.x, L.y] = spot();
        L.mix = Math.min(1, L.mix + dt / 1.1);
      }
    }
    if (!L.mix) {
      x = clamp(x, 14, W - 14); y = clamp(y, 14, H - 14);
      const pull = L.home ? 7 * Math.min(1, L.home / 0.5) : 30, drag = L.home ? 5.2 : 7.6, h = dt / 3;
      for (let i = 0; i < 3; i++) { L.vx += ((x - L.x) * pull - L.vx * drag) * h; L.vy += ((y - L.y) * pull - L.vy * drag) * h; L.x += L.vx * h; L.y += L.vy * h; }
    }
    if (Math.hypot(L.x - L.px, L.y - L.py) > 7) { L.px = L.x; L.py = L.y; if (embers.length < 60) sparks(L.x, L.y, 1, 16); }
    L.node.style.transform = `translate(${L.x.toFixed(1)}px,${L.y.toFixed(1)}px)`;
    L.node.style.opacity = (Math.min(1, L.t * 4) * (1 - L.mix) * (0.88 + 0.08 * Math.sin(s * 2.1) + 0.04 * Math.sin(s * 5.7))).toFixed(3);
  }

  // ---------- мышь ----------

  // Нажатия по кнопкам и карточкам остаются нажатиями, огонёк и звёзды ловятся на свободном месте.
  const open = (e) => !e.target.closest('a, button, input, select, label, header, .card, .server, .offer, #sheet, #missing, #update');

  function find(id, words) {
    const all = found.size === 2;
    found.add(id);
    say(words);
    if (all || found.size < 2) return;
    setTimeout(() => { // нашли обоих: звёздный ливень
      if (!frame) return;
      rush = 34; next = 0; rushIn = 40;
      Sound.play('chime');
      say('Вы нашли огонёк и звезду. Смотрите на небо');
    }, 5200);
  }

  addEventListener('pointermove', (e) => {
    if (!frame) return;
    aim = -(e.clientX / W - 0.5) * 2;
    if (lamp) { lamp.hx = e.clientX; lamp.hy = e.clientY; return; }
    const [x, y] = spot(), dx = x - e.clientX, dy = y - e.clientY, far = Math.hypot(dx, dy);
    document.body.classList.toggle('near', far < 46 && open(e));
    if (calm && far > 130) calm = false; // только что отпустили: рядом с рукой не шарахается
    if (far > 80 || far < 0.1 || dash || calm) return;
    const shy = 1 - tries * 0.3;
    at.mx = clamp(at.mx + dx / far * (80 - far) * 0.12 * shy, -90, 90); at.my = clamp(at.my + dy / far * (80 - far) * 0.06 * shy, -24, 14);
  }, { passive: true });

  addEventListener('pointerdown', (e) => {
    if (!frame || e.button || !open(e)) return;
    let best = null, near = 40;
    for (const m of comets) {
      if (m.e < 0.12 || m.k < 0.3) continue;
      const along = clamp((e.clientX - m.x) * m.dx + (e.clientY - m.y) * m.dy, -80, 34), far = Math.hypot(e.clientX - m.x - m.dx * along, e.clientY - m.y - m.dy * along);
      if (far < near) { near = far; best = m; }
    }
    if (!best) return;
    comets = comets.filter((m) => m !== best);
    for (let i = 0; i < 30; i++) speck(best.x, best.y, 0, 0, 120, 1);
    stars.push({ x: best.x, y: best.y, q: 1, r: 4, a: 1, p: 1.5, w: 1.2, k: 1 });
    Sound.play('loose', { c: 2, n: 4, x: best.x });
    find('star', 'Звезда поймана и останется в небе. Загадайте желание');
  }, { passive: true });

  addEventListener('click', (e) => {
    if (!frame || !e.detail || !open(e)) return;
    const [x, y] = spot();
    if (lamp) {
      if (lamp.home || lamp.t < 1.2 || e.clientY < H * 0.72) return;
      release(e.clientX);
    } else {
      if (Math.hypot(x - e.clientX, y - e.clientY) > 50) return;
      const now = performance.now();
      if (now - tried > 8000) tries = 0;
      tried = now;
      if (++tries < 3) slip(e.clientX); else caught();
    }
  });

  // ---------- показ ----------

  function paint(now) {
    const dt = clamp((now - last) / 1000, 0, 0.05);
    last = now;
    look(now);
    c.clearRect(0, 0, W, H);
    for (const s of stars) drawStar(s, now, dt);
    if (still) return;
    rain(dt);
    comets = comets.filter((m) => drawComet(m, dt));
    drawBits(dt);
    stray(now, dt);
    if (lamp) lead(now, dt);
    lean += (aim - lean) * Math.min(1, dt * 3.2);
    trees.forEach((canvas, i) => { canvas.style.transform = `translateX(${(lean * LAYERS[i].move).toFixed(2)}px)`; });
  }
  function loop(now) {
    frame = requestAnimationFrame(loop);
    if (now - last >= 14 || now < last) paint(now); // на экранах 144–300 Гц чаще 60 раз в секунду рисовать незачем
  }

  function show(node, tell) {
    if (frame) return;
    if (!host) {
      host = node; say = tell;
      host.innerHTML = '<canvas class="sky"></canvas><canvas class="trees"></canvas><canvas class="trees"></canvas><i class="wisp"></i><canvas class="trees"></canvas>';
      sky = host.querySelector('.sky'); wisp = host.querySelector('.wisp'); trees = [...host.querySelectorAll('.trees')];
      for (const canvas of trees) { canvas.style.left = -PAD + 'px'; canvas.style.width = `calc(100% + ${PAD * 2}px)`; }
      trees.forEach((canvas, i) => plant(canvas, LAYERS[i]));
      W = host.clientWidth; H = host.clientHeight; c = sized(sky, W, H);
      stars = Array.from({ length: 60 }, star);
    }
    last = performance.now();
    if (!still) { frame = requestAnimationFrame(loop); return; }
    looked = -1e9; // без анимации рисуем заново при каждой смене экрана
    stray(23000, 1);
    paint(last);
  }
  function hide() {
    cancelAnimationFrame(frame); frame = 0;
    lamp?.node.remove(); lamp = null;
    document.body.classList.remove('near');
  }

  return { show, hide };
})();
